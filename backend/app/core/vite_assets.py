"""
vite_assets.py
==============
Resolves the content-hashed bundles Vite writes to backend/static/dist/ so the
thin Jinja2 dashboard shells can link them.

Vite build (backend/vite.config.ts) → static/dist/.vite/manifest.json
FastAPI                              → reads the manifest here, never hard-codes a hash

Usage (main.py):
    from vite_assets import ViteAssets, ImmutableStaticFiles
    vite_assets = ViteAssets(_STATIC_DIR)
    html = vite_assets.render_shell(_TEMPLATES_DIR, "player")
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi.staticfiles import StaticFiles
from jinja2 import Environment, FileSystemLoader, select_autoescape
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
logger = logging.getLogger(__name__)

BUILD_HINT = "cd backend && npm install && npm run build"
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class DashboardBuildMissing(RuntimeError):
    """Raised when a dashboard is requested before its bundle has been built."""


class ImmutableStaticFiles(StaticFiles):
    """Static mount for hashed build output: safe to cache for a year."""

    async def get_response(self, path: str, scope):  # type: ignore[override]
        response = await super().get_response(path, scope)
        if response.status_code == 200 and not path.startswith(".vite"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


class ViteAssets:
    """Reads the Vite manifest (reloaded when the file changes) and renders dashboard shells."""

    def __init__(self, static_dir: Path, public_base: str = "/static/dist/",
                 source_root: str = "frontend-src/dashboards") -> None:
        self.dist_dir = Path(static_dir) / "dist"
        self.manifest_path = self.dist_dir / ".vite" / "manifest.json"
        self.public_base = public_base.rstrip("/") + "/"
        self.source_root = source_root.strip("/")
        self._manifest: Dict[str, Any] = {}
        self._mtime: Optional[float] = None
        self._env: Optional[Environment] = None

    # ── manifest ──────────────────────────────────────────────
    def _load(self) -> Dict[str, Any]:
        try:
            mtime = self.manifest_path.stat().st_mtime
        except OSError:
            self._manifest, self._mtime = {}, None
            return self._manifest
        if mtime != self._mtime:
            try:
                self._manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
                self._mtime = mtime
            except (OSError, ValueError) as exc:
                logger.error("Vite manifest could not be read: %s", exc)
                self._manifest, self._mtime = {}, None
        return self._manifest

    def _url(self, file_name: str) -> str:
        return self.public_base + file_name.lstrip("/")

    #: Entries that do not live under frontend-src/dashboards/<name>/index.tsx.
    ENTRY_OVERRIDES = {"site": "frontend-src/site/index.ts"}

    def entry_key(self, dashboard: str) -> str:
        return self.ENTRY_OVERRIDES.get(dashboard) or f"{self.source_root}/{dashboard}/index.tsx"

    def site_page_assets(self, page: str) -> Dict[str, List[str]]:
        """Assets of one public page: the shared site entry plus that page's own lazy chunk.

        The page chunk is loaded with import() by the entry, so its stylesheet and
        script are linked from the HTML as well: styles arrive with the first paint
        and the script is fetched in parallel instead of after the entry has run.
        """
        assets = self.assets("site")
        manifest = self._load()
        key = f"frontend-src/site/pages/{page}/{page}.page.ts"
        seen: set = set()

        def walk(chunk_key: str) -> None:
            if chunk_key in seen:
                return
            seen.add(chunk_key)
            chunk = manifest.get(chunk_key) or {}
            for imported in chunk.get("imports", []):
                walk(imported)
            for css in chunk.get("css", []):
                url = self._url(css)
                if url not in assets["styles"]:
                    assets["styles"].append(url)
            if chunk.get("file"):
                url = self._url(chunk["file"])
                if url not in assets["preloads"] and url not in assets["scripts"]:
                    assets["preloads"].append(url)

        if key in manifest:
            walk(key)
        return assets

    def assets(self, dashboard: str) -> Dict[str, List[str]]:
        """Return {"scripts": [...], "styles": [...], "preloads": [...]} for one dashboard entry."""
        manifest = self._load()
        entry = manifest.get(self.entry_key(dashboard))
        if not entry or not entry.get("file"):
            raise DashboardBuildMissing(
                f"The {dashboard} dashboard bundle was not found in {self.manifest_path}. Build it with: {BUILD_HINT}"
            )
        styles: List[str] = []
        preloads: List[str] = []
        seen: set = set()

        def walk(key: str, is_entry: bool) -> None:
            if key in seen:
                return
            seen.add(key)
            chunk = manifest.get(key) or {}
            for imported in chunk.get("imports", []):   # static imports only; tabs stay lazy
                walk(imported, False)
            for css in chunk.get("css", []):
                if css not in styles:
                    styles.append(css)
            if not is_entry and chunk.get("file") and chunk["file"] not in preloads:
                preloads.append(chunk["file"])

        walk(self.entry_key(dashboard), True)
        return {
            "scripts": [self._url(entry["file"])],
            "styles": [self._url(name) for name in styles],
            "preloads": [self._url(name) for name in preloads],
        }

    # ── shell rendering ───────────────────────────────────────
    def _environment(self, templates_dir: Path) -> Environment:
        if self._env is None:
            self._env = Environment(
                loader=FileSystemLoader(str(templates_dir)),
                autoescape=select_autoescape(["html", "xml"]),
                auto_reload=True,
            )
        return self._env

    def render_shell(self, templates_dir: Path, dashboard: str, template_name: Optional[str] = None,
                     bootstrap: Optional[Dict[str, Any]] = None) -> str:
        """Render the thin HTML shell for a dashboard with its hashed asset tags."""
        context = {
            "dashboard": dashboard,
            "assets": self.assets(dashboard),
            # Only non-sensitive values belong here; identity and permissions always come from the API.
            "bootstrap": {
                "dashboard": dashboard,
                "apiBase": "/api",
                "loginUrl": "/login",
                "brandLogo": "/static/images/eneji-stats-branding.png",
                **(bootstrap or {}),
            },
        }
        template = self._environment(templates_dir).get_template(template_name or f"{dashboard}-dashboard.html")
        return template.render(**context)


def build_missing_page(dashboard: str) -> str:
    """Honest 503 page shown when the frontend bundle has not been built on this deployment."""
    return (
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\"/>"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>"
        "<title>Dashboard unavailable | EnejiStats</title></head>"
        "<body style=\"font-family:'Segoe UI',Tahoma,sans-serif;background:#f0f4f8;color:#1e293b;"
        "display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:1.5rem;\">"
        "<main style=\"max-width:520px;background:#fff;border-radius:12px;padding:2rem;"
        "box-shadow:0 4px 20px rgba(0,0,0,.08);text-align:center;\">"
        "<h1 style=\"font-size:1.25rem;margin:0 0 .5rem;\">Dashboard temporarily unavailable</h1>"
        f"<p style=\"margin:0 0 1rem;color:#475569;\">The {dashboard} dashboard has not been built on this server yet.</p>"
        f"<p style=\"margin:0;font-size:.85rem;color:#64748b;\">Deployment step: <code>{BUILD_HINT}</code></p>"
        "</main></body></html>"
    )
# SECTION END: MODELS AND CLASSES

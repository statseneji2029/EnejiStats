"""HTML delivery: dashboard shells built by Vite and the self-contained templates."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from typing import Dict

from fastapi.responses import HTMLResponse

from core.config import _STATIC_DIR, _TEMPLATES_DIR, logger
from core.vite_assets import build_missing_page, DashboardBuildMissing, ViteAssets
from services import site_pages
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
# Vite build output (backend/static/dist) for the self-contained Preact dashboards.
# Hashed file names are resolved from static/dist/.vite/manifest.json.
vite_assets = ViteAssets(_STATIC_DIR)


# Page addresses that are still linked from the site (footers, older
# bookmarks) but whose own template was merged into another page.  Each one is
# served by the page that replaced it instead of returning "Template not found".
_TEMPLATE_FALLBACKS: Dict[str, str] = {
    "terms.html":                     "terms-privacy.html",
    "privacy.html":                   "privacy-terms.html",
    "auth.html":                      "login.html",
    "player.html":                    "player-profile.html",
    "search.html":                    "browse.html",
    "stats_area.html":                "browse.html",
    "player-stats.html":              "browse.html",
    "club-dashboard-squad.html":      "club-dashboard.html",
    "club-dashboard-stats.html":      "club-dashboard.html",
    "club-dashboard-operations.html": "club-dashboard.html",
}


def serve_dashboard_shell(dashboard: str) -> HTMLResponse:
    """Serve a thin Jinja2 shell that mounts a Vite-built Preact dashboard.

    The shell carries no user data: the bundle restores the session through
    /api/auth/me and every API route enforces its own authorization.
    """
    headers = {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
    }
    try:
        html = vite_assets.render_shell(_TEMPLATES_DIR, dashboard)
    except DashboardBuildMissing as exc:
        logger.error(str(exc))
        return HTMLResponse(build_missing_page(dashboard), status_code=503, headers=headers)
    except Exception as exc:
        logger.exception("Dashboard shell '%s' could not be rendered: %s", dashboard, exc)
        return HTMLResponse(build_missing_page(dashboard), status_code=503, headers=headers)
    return HTMLResponse(html, headers=headers)


site_pages.setup(vite_assets, _TEMPLATES_DIR)


def serve_html(template_name: str) -> HTMLResponse:
    """Serve a self-contained template (livescore, match report, payment confirmation)."""
    html_file = _TEMPLATES_DIR / template_name
    if not html_file.exists() and template_name in _TEMPLATE_FALLBACKS:
        html_file = _TEMPLATES_DIR / _TEMPLATE_FALLBACKS[template_name]

    # Failures are logged in full and answered with a plain page: no paths, file lists or error text.
    if not html_file.is_file():
        logger.error("Template not found: %s", html_file)
        return HTMLResponse("<h1>Page not found</h1><p><a href=\"/\">Back to EnejiStats</a></p>", status_code=404)
    try:
        html = html_file.read_text(encoding="utf-8")
    except Exception:
        logger.exception("Error reading template %s", template_name)
        return HTMLResponse(
            "<h1>This page is temporarily unavailable</h1><p>Please try again in a moment.</p>", status_code=500
        )
    # Templates carry the default site address in their canonical / sharing tags.
    return HTMLResponse(html.replace("https://enejistats.onrender.com", site_pages.site_url()))
# SECTION END: CONFIGURATION AND CONSTANTS

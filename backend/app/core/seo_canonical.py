"""
seo_canonical.py
================
One address per public page.

Search engines report "alternate version of a canonical page" when the same
page answers on more than one address (``/about`` and ``/about.html``, a
trailing slash, ``www.`` and the bare domain, the hosting sub-domain and the
real domain).  This pure-ASGI layer answers every such duplicate with a
permanent redirect to the one canonical address, and tells site_pages.py which
origin the current request was made on so canonical tags, Open Graph tags,
sitemaps and robots.txt always name the address visitors really use.

    import seo_canonical
    app.add_middleware(seo_canonical.CanonicalAddressMiddleware)

Settings (host environment variables, all optional):
    PUBLIC_SITE_URL          canonical origin, e.g. https://enejistats.com.
                             When set, requests on any other host are
                             redirected to it.  When not set, the origin of
                             the request is used.
    CANONICAL_HOST_REDIRECT  "false" turns the host redirect off.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import os
from contextvars import ContextVar
from typing import Optional
from urllib.parse import urlsplit
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
#: Origin (scheme://host) of the request being answered; read by site_pages.site_url().
request_origin: ContextVar[Optional[str]] = ContextVar("eneji_request_origin", default=None)

#: Last public (non-local) origin a visitor used; read by background work such as seo_indexnow.py.
last_public_origin: str = ""

#: Old public addresses → the one address that is served and indexed.
LEGACY_PATHS = {
    "/index": "/", "/index.html": "/", "/home": "/", "/home.html": "/",
    "/privacy": "/privacy-terms", "/privacy.html": "/privacy-terms",
    "/terms": "/terms-privacy", "/terms.html": "/terms-privacy",
    "/player": "/player-profile", "/player.html": "/player-profile",
    "/auth": "/login", "/auth.html": "/login",
    "/search": "/browse", "/search.html": "/browse",
    "/stats-area": "/browse", "/stats-area.html": "/browse",
    "/player-stats": "/browse", "/player-stats.html": "/browse",
}

#: Never redirected: machine endpoints, uploads, sockets and health checks.
_SKIP_PREFIXES = ("/api/", "/static/", "/uploads/", "/ws", "/socket", "/health", "/ping", "/docs", "/openapi", "/redoc")
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "testserver", "::1"}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def configured_origin() -> str:
    """PUBLIC_SITE_URL without a trailing slash, or '' when it is not set."""
    return os.getenv("PUBLIC_SITE_URL", "").strip().rstrip("/")


def _header(scope: dict, name: bytes) -> str:
    for key, value in scope.get("headers") or []:
        if key.lower() == name:
            return value.decode("latin-1").split(",")[0].strip()
    return ""


def origin_of(scope: dict) -> str:
    """scheme://host as the visitor typed it (the proxy's forwarded headers win)."""
    host = _header(scope, b"x-forwarded-host") or _header(scope, b"host")
    if not host:
        return ""
    scheme = _header(scope, b"x-forwarded-proto") or scope.get("scheme") or "https"
    bare = host.split(":")[0].lower()
    if bare not in _LOCAL_HOSTS and not bare.endswith(".local"):
        scheme = "https"                     # public traffic is always served over TLS
    return f"{scheme}://{host.lower()}"


def canonical_path(path: str) -> str:
    """The single path a public page is served on."""
    if path in LEGACY_PATHS:
        return LEGACY_PATHS[path]
    clean = path
    if clean.endswith(".html"):
        clean = clean[: -len(".html")] or "/"
    if len(clean) > 1 and clean.endswith("/"):
        clean = clean.rstrip("/") or "/"
    return LEGACY_PATHS.get(clean, clean)


class CanonicalAddressMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        origin = origin_of(scope)
        token = request_origin.set(origin or None)
        if origin and (urlsplit(origin).hostname or "") not in _LOCAL_HOSTS:
            global last_public_origin
            last_public_origin = origin
        try:
            path = scope.get("path") or "/"
            if scope.get("method") in ("GET", "HEAD") and not path.startswith(_SKIP_PREFIXES):
                target_path = canonical_path(path)
                target_origin = ""
                wanted = configured_origin()
                if wanted and origin and os.getenv("CANONICAL_HOST_REDIRECT", "true").strip().lower() != "false":
                    host = urlsplit(origin).hostname or ""
                    if host not in _LOCAL_HOSTS and origin != wanted:
                        target_origin = wanted
                if target_path != path or target_origin:
                    query = (scope.get("query_string") or b"").decode("latin-1")
                    location = f"{target_origin}{target_path}" + (f"?{query}" if query else "")
                    await send({
                        "type": "http.response.start", "status": 301,
                        "headers": [
                            (b"location", location.encode("latin-1")),
                            (b"cache-control", b"public, max-age=86400"),
                            (b"content-length", b"0"),
                        ],
                    })
                    await send({"type": "http.response.body", "body": b""})
                    return
            await self.app(scope, receive, send)
        finally:
            request_origin.reset(token)
# SECTION END: HELPERS

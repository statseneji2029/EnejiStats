"""Response safety net: never send a password hash to a browser."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import json
import re
from typing import Any, List, Optional

from core.config import logger
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
_BCRYPT_MARKER_RE = re.compile(rb"\$2[aby]\$\d\d\$")
_BCRYPT_VALUE_RE = re.compile(r"^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$")


def _strip_password_hashes(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            key: _strip_password_hashes(item)
            for key, item in value.items()
            if not (isinstance(item, str) and _BCRYPT_VALUE_RE.match(item.strip()))
        }
    if isinstance(value, list):
        return [_strip_password_hashes(item) for item in value]
    return value
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class PasswordHashScrubMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        start_message: Optional[dict] = None
        chunks: List[bytes] = []
        passthrough = False

        async def _send(message):
            nonlocal start_message, passthrough
            if message["type"] == "http.response.start":
                content_type = b""
                for key, val in message.get("headers") or []:
                    if key.lower() == b"content-type":
                        content_type = val
                        break
                if b"application/json" not in content_type.lower():
                    passthrough = True
                    await send(message)
                else:
                    start_message = message
                return

            if message["type"] == "http.response.body" and not passthrough and start_message is not None:
                chunks.append(message.get("body", b""))
                if message.get("more_body"):
                    return
                body = b"".join(chunks)
                if _BCRYPT_MARKER_RE.search(body):
                    try:
                        body = json.dumps(
                            _strip_password_hashes(json.loads(body)),
                            ensure_ascii=False,
                            separators=(",", ":"),
                        ).encode("utf-8")
                    except Exception as exc:  # leave the response untouched if unparsable
                        logger.warning("[hash-scrub] could not sanitise response: %s", exc)
                headers = [
                    (key, val) for key, val in (start_message.get("headers") or [])
                    if key.lower() != b"content-length"
                ]
                headers.append((b"content-length", str(len(body)).encode("latin-1")))
                start_message["headers"] = headers
                await send(start_message)
                await send({"type": "http.response.body", "body": body, "more_body": False})
                return

            await send(message)

        await self.app(scope, receive, _send)


class SecurityHeadersMiddleware:
    """Adds the standard browser security headers to every HTTP response.

    A header already set by a route (the dashboard shells set their own cache and
    referrer policy) is left untouched. HSTS is sent only for requests that arrived
    over HTTPS, directly or through the hosting proxy.
    """

    _HEADERS = (
        (b"x-content-type-options", b"nosniff"),
        (b"x-frame-options", b"SAMEORIGIN"),
        (b"referrer-policy", b"strict-origin-when-cross-origin"),
        (b"permissions-policy", b"camera=(self), microphone=(self), geolocation=(self)"),
        (b"cross-origin-opener-policy", b"same-origin-allow-popups"),
    )
    _HSTS = (b"strict-transport-security", b"max-age=31536000; includeSubDomains")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_headers = dict(scope.get("headers") or [])
        secure = scope.get("scheme") == "https" or request_headers.get(b"x-forwarded-proto", b"").split(b",")[0].strip() == b"https"

        async def _send(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers") or [])
                present = {name.lower() for name, _ in headers}
                for name, value in self._HEADERS + ((self._HSTS,) if secure else ()):
                    if name not in present:
                        headers.append((name, value))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, _send)


class CrossSiteRequestGuard:
    """Refuses state-changing requests that another website makes with a member's cookie.

    The sign-in cookie is sent by the browser on cross-site requests too, so a hostile page
    could otherwise submit a form to this API in a signed-in member's name. For POST / PUT /
    PATCH / DELETE requests that carry the sign-in cookie, the ``Origin`` (or ``Referer``)
    header must be this site or one of the configured CORS origins. Requests without the
    cookie (payment gateways, server-to-server calls, token-only API clients) are not
    affected, and neither are requests that send no Origin at all (non-browser clients).
    """

    _UNSAFE = frozenset({"POST", "PUT", "PATCH", "DELETE"})

    def __init__(self, app, allowed_origins=()):
        self.app = app
        self.allowed_hosts = {self._host(origin) for origin in allowed_origins} - {""}

    @staticmethod
    def _host(value: str) -> str:
        value = (value or "").strip().lower()
        if "://" in value:
            value = value.split("://", 1)[1]
        return value.split("/", 1)[0]

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") not in self._UNSAFE:
            await self.app(scope, receive, send)
            return
        headers = {name.lower(): value.decode("latin-1") for name, value in scope.get("headers") or []}
        if "auth_token=" not in headers.get(b"cookie", ""):
            await self.app(scope, receive, send)
            return
        source = headers.get(b"origin") or ""
        if not source or source == "null":
            source = headers.get(b"referer") or source
        if not source:
            # No origin information at all: not a browser request made by another website.
            await self.app(scope, receive, send)
            return
        own_hosts = {self._host(headers.get(b"host", "")), self._host(headers.get(b"x-forwarded-host", "").split(",")[0])} - {""}
        if self._host(source) in own_hosts | self.allowed_hosts:
            await self.app(scope, receive, send)
            return
        logger.warning("Cross-site %s %s refused (origin %s)", scope.get("method"), scope.get("path"), source[:120])
        body = b'{"detail":"This request came from another website and was refused."}'
        await send({"type": "http.response.start", "status": 403,
                    "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})
# SECTION END: MODELS AND CLASSES

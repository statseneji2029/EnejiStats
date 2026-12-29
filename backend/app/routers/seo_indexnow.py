"""
seo_indexnow.py
===============
Tells Bing, Yandex and the other IndexNow search engines which public pages are
new or have changed, so they are fetched within minutes instead of waiting for
the next crawl of the sitemap.  (Google does not take part in IndexNow; it reads
/sitemap.xml, which lists the same addresses.)

How it works
    * The site proves it owns its address with a key file: /indexnow-key.txt
      (and /<key>.txt).  Nothing has to be uploaded or configured by hand.
    * Every 30 minutes the pages that changed since the last run are sent:
      player profiles, club profiles and match pages.  The first run sends
      every public page once.
    * Admins can send everything again with POST /api/admin/seo/indexnow and
      read the last result with GET /api/admin/seo/indexnow.

Settings (host environment variables, all optional)
    INDEXNOW_KEY        8–128 characters, a–z A–Z 0–9 and "-".  When it is not
                        set a stable key is derived from SECRET_KEY.
    INDEXNOW_ENABLED    "false" turns the submissions off.
    PUBLIC_SITE_URL     the address that is submitted.  On Render the service
                        address (RENDER_EXTERNAL_URL) is used when this is not set.

    import seo_indexnow
    seo_indexnow.setup(globals())
    app.include_router(seo_indexnow.router)
    asyncio.create_task(seo_indexnow.run_forever())      # in the lifespan
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
logger = logging.getLogger(__name__)
router = APIRouter(tags=["public-seo-indexnow"])

ENDPOINT = "https://api.indexnow.org/indexnow"
INTERVAL_SECONDS = 30 * 60
BATCH = 10000                     # the protocol's limit per request
STATE_ID = "indexnow"
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "testserver", "::1"}

_database = None
_get_admin_user = None
_key = ""
_lock = asyncio.Lock()
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS (PART 1)
# ==============================================================================
def _derive_key(secret: str) -> str:
    return hashlib.sha256(f"enejistats-indexnow:{secret}".encode("utf-8")).hexdigest()[:32]


def key() -> str:
    configured = os.getenv("INDEXNOW_KEY", "").strip()
    return configured if re.fullmatch(r"[A-Za-z0-9-]{8,128}", configured) else _key


def enabled() -> bool:
    return os.getenv("INDEXNOW_ENABLED", "true").strip().lower() not in ("0", "false", "no", "off")


def origin() -> str:
    """The public address pages are submitted under, or '' when it is not known or is a local one."""
    from core import seo_canonical
    for candidate in (os.getenv("PUBLIC_SITE_URL", ""), os.getenv("RENDER_EXTERNAL_URL", ""), seo_canonical.last_public_origin):
        candidate = (candidate or "").strip().rstrip("/")
        host = urlsplit(candidate).hostname or ""
        if candidate.startswith("http") and host and host not in _LOCAL_HOSTS and not host.endswith(".local"):
            return candidate
    return ""


def setup(main_globals: dict) -> None:
    global _database, _get_admin_user, _key
    _database = main_globals.get("database")
    _get_admin_user = main_globals.get("get_admin_user")
    _key = _derive_key(str(main_globals.get("SECRET_KEY") or "enejistats"))
    # The key file is also served at /<key>.txt, the address IndexNow looks for by default.
    router.add_api_route(f"/{key()}.txt", key_file, methods=["GET"], include_in_schema=False,
                         response_class=PlainTextResponse)
# SECTION END: HELPERS (PART 1)


# ==============================================================================
# SECTION START: ROUTES (PART 1)
# ==============================================================================
@router.get("/indexnow-key.txt", response_class=PlainTextResponse, include_in_schema=False)
async def key_file() -> PlainTextResponse:
    return PlainTextResponse(key(), headers={"Cache-Control": "public, max-age=3600"})
# SECTION END: ROUTES (PART 1)


# ==============================================================================
# SECTION START: HELPERS (PART 2)
# ==============================================================================
async def submit(urls: List[str]) -> Dict[str, Any]:
    """Send addresses to IndexNow. Returns {"sent": n, "status": HTTP status or 0, "detail": text}."""
    site = origin()
    wanted = list(dict.fromkeys(url for url in urls if site and url.startswith(site)))
    if not enabled():
        return {"sent": 0, "status": 0, "detail": "IndexNow is switched off (INDEXNOW_ENABLED=false)."}
    if not site:
        return {"sent": 0, "status": 0, "detail": "The public address of the site is not known yet. Set PUBLIC_SITE_URL."}
    if not wanted:
        return {"sent": 0, "status": 0, "detail": "No changed pages to send."}
    host = urlsplit(site).netloc
    sent, status, detail = 0, 0, ""
    async with httpx.AsyncClient(timeout=20) as client:
        for start in range(0, len(wanted), BATCH):
            chunk = wanted[start:start + BATCH]
            try:
                response = await client.post(ENDPOINT, json={
                    "host": host, "key": key(), "keyLocation": f"{site}/indexnow-key.txt", "urlList": chunk,
                }, headers={"Content-Type": "application/json; charset=utf-8"})
                status = response.status_code
                if status in (200, 202):
                    sent += len(chunk)
                else:
                    detail = f"IndexNow answered {status}: {response.text[:200]}"
                    break
            except Exception as exc:
                detail = f"IndexNow could not be reached: {exc}"
                break
    return {"sent": sent, "status": status, "detail": detail or f"{sent} page(s) accepted."}


def _as_datetime(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except Exception:
        return None


async def changed_urls(since: Optional[datetime]) -> List[str]:
    """Public addresses changed after `since` (every public address when it is None)."""
    from routers import seo_matches
    from routers import seo_routes
    from services import site_pages

    site = origin()
    urls: List[str] = []
    if since is None:
        urls += [f"{site}{meta['path']}" for meta in site_pages.PAGES.values() if meta.get("index")]
        urls += [f"{site}/players", f"{site}/clubs", f"{site}/matches"]

    def is_new(doc: dict) -> bool:
        if since is None:
            return True
        stamp = _as_datetime(doc.get("updated_at") or doc.get("updatedAt") or doc.get("created_at") or doc.get("createdAt"))
        return stamp is None or stamp > since

    for collection, to_path in ((seo_routes.players_collection, seo_routes._profile_path),
                                (seo_routes.clubs_collection, seo_routes._club_path)):
        if collection is None:
            continue
        cursor = collection.find(seo_routes._PUBLIC_FILTER).sort("_id", -1).limit(50000)
        async for doc in cursor:
            if seo_routes._is_public(doc) and is_new(doc):
                urls.append(f"{site}{to_path(doc)}")
    day = since.date().isoformat() if since else ""
    for row in await seo_matches.all_matches():
        if not day or (row.get("modified") or row.get("date") or "") >= day:
            urls.append(f"{site}{row['url']}")
    return urls


async def run_once(everything: bool = False) -> Dict[str, Any]:
    """Send what changed since the last successful run and remember the result."""
    if _database is None:
        return {"sent": 0, "status": 0, "detail": "The database is not ready."}
    async with _lock:
        state = await _database["seo_state"].find_one({"_id": STATE_ID}) or {}
        started = datetime.now(timezone.utc)
        since = None if everything else _as_datetime(state.get("last_success_at"))
        if since is not None:
            since -= timedelta(minutes=5)          # overlap: a page saved during the last run is not missed
        try:
            result = await submit(await changed_urls(since)) if origin() and enabled() else await submit([])
        except Exception as exc:
            logger.exception("IndexNow run failed")
            result = {"sent": 0, "status": 0, "detail": f"The run failed: {exc}"}
        update: Dict[str, Any] = {"last_run_at": started, "last_result": result, "origin": origin()}
        if result.get("status") in (200, 202) or (origin() and enabled() and result.get("detail") == "No changed pages to send."):
            update["last_success_at"] = started
        await _database["seo_state"].update_one({"_id": STATE_ID}, {"$set": update}, upsert=True)
        if result.get("sent"):
            logger.info("IndexNow: %s page(s) sent to Bing/Yandex", result["sent"])
        elif result.get("status") not in (0, 200, 202):
            logger.warning("IndexNow: %s", result.get("detail"))
        return result


async def run_forever() -> None:
    await asyncio.sleep(90)                    # let start-up and the first requests finish
    while True:
        try:
            if enabled():
                await run_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("IndexNow loop error")
        await asyncio.sleep(INTERVAL_SECONDS)


async def _admin(request: Request) -> None:
    if _get_admin_user is None:
        raise HTTPException(status_code=503, detail="Service unavailable")
    await _get_admin_user(request)
# SECTION END: HELPERS (PART 2)


# ==============================================================================
# SECTION START: ROUTES (PART 2)
# ==============================================================================
@router.get("/api/admin/seo/indexnow")
async def indexnow_status(request: Request) -> JSONResponse:
    await _admin(request)
    state = (await _database["seo_state"].find_one({"_id": STATE_ID}) or {}) if _database is not None else {}
    iso = lambda value: value.isoformat() if hasattr(value, "isoformat") else value
    return JSONResponse({
        "enabled": enabled(), "origin": origin(),
        "key_location": f"{origin()}/indexnow-key.txt" if origin() else "",
        "last_run_at": iso(state.get("last_run_at")), "last_success_at": iso(state.get("last_success_at")),
        "last_result": state.get("last_result") or None,
    })


@router.post("/api/admin/seo/indexnow")
async def indexnow_send(request: Request) -> JSONResponse:
    """Send every public page again (after a domain change or a large import)."""
    await _admin(request)
    return JSONResponse(await run_once(everything=True))
# SECTION END: ROUTES (PART 2)

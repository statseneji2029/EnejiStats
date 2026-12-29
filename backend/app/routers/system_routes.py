"""Service worker, health / ping, registration configuration and public reference data."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import re
from typing import Any, Dict

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from core.config import SECRET_KEY_CONFIGURED, _STATIC_DIR, cloudinary_url, FLUTTERWAVE_PUBLIC_KEY, logger, openai_api_key
from core.database import clubs_collection, database
from core.serialization import MongoJSONResponse, MongoSerializer
from services import positions as _positions
from services.email_helper_updated import BREVO_API_KEY
from services.pricing_module import PLAYER_LEVELS_CONFIG, POSITIONS_CONFIG
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
router = APIRouter()
last_ping_time = None
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: ROUTES
# ==============================================================================
@router.get("/sw.js")
async def serve_service_worker(response: Response):
    """Serve the service worker with correct headers so it can control the full origin."""
    sw_path = _STATIC_DIR / "sw.js"
    if sw_path.exists():
        content = sw_path.read_text(encoding="utf-8")
    else:
        content = """
const CACHE = 'enejistats-v1';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== 'GET' ||
    u.pathname.startsWith('/api/') ||
    u.pathname.startsWith('/ws/')
  ) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r && r.ok) {
          const c = r.clone();
          caches.open(CACHE).then(cache => cache.put(e.request, c));
        }
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});
"""
    return Response(
        content=content,
        media_type="application/javascript",
        headers={
            "Service-Worker-Allowed": "/",
            "Cache-Control": "no-store, no-cache, must-revalidate",
        },
    )


@router.get("/health")
async def health_check():
    try:
        await database.command("ping")
        db_status = "connected"
    except Exception as e:
        db_status = f"error: {str(e)}"
    return MongoJSONResponse({
        "status": "healthy" if db_status == "connected" else "unhealthy",
        "database": db_status,
        "timestamp": MongoSerializer.now_utc().isoformat(),
        "environment": {
            "mongo_uri_set":    bool(os.getenv("MONGO_URI")),
            "secret_key_set":   SECRET_KEY_CONFIGURED,
            "cloudinary_set":   bool(cloudinary_url),
            "openai_set":       bool(openai_api_key),
            "flutterwave_set":  bool(FLUTTERWAVE_PUBLIC_KEY),
            "opay_set": bool(os.getenv("OPAY_MERCHANT_ID") and os.getenv("OPAY_PUBLIC_KEY") and os.getenv("OPAY_SECRET_KEY")),
            "brevo_set":        bool(BREVO_API_KEY),
        },
    })


@router.get("/ping")
async def ping(request: Request, platform: str = None):
    global last_ping_time
    now = MongoSerializer.now_utc()
    last_ping_time = now
    msg = "Enejistats backend alive"
    if platform:
        msg += f" (pinged by {platform})"
    logger.info(f"Ping received from {platform or 'unknown'} at {now.isoformat()} UTC")
    return JSONResponse({"status": msg, "timestamp": now.isoformat() + "Z", "message": "Ping received successfully"})


@router.get("/ping-status")
async def ping_status():
    if last_ping_time:
        return JSONResponse({"status": "alive", "last_ping": last_ping_time.isoformat() + "Z"})
    return JSONResponse({"status": "no pings yet"})


@router.get("/api/config/positions")
async def get_positions_config():
    """Return position categories and their sub-positions."""
    return JSONResponse({
        "positions": POSITIONS_CONFIG,
        "catalogue": [{"code": code, "label": name, "category": category}
                      for code, (name, category) in _positions.POSITION_CATALOGUE.items()],
        "rules": {"primary": 1, "secondary": "multiple", "format": "PRIMARY (SECONDARY, SECONDARY)"},
    })


@router.get("/api/config/player-levels")
async def get_player_levels_config():
    """Return valid player level options (the admin's level catalogue)."""
    from routers import catalogue_routes as _catalogue
    return JSONResponse(await _catalogue.fresh_level_names("player") or PLAYER_LEVELS_CONFIG)


@router.get("/api/public/clubs")
async def get_clubs_public(
    q: str = "",
    level: str = "",
    category: str = "",
    country: str = "",
    country_code: str = "",
    state: str = "",
    lga: str = "",
    city: str = "",
    mixed: bool = False,
    limit: int = 20,
):
    """Search clubs created by the canonical registration flow.

    Supports the Match Centre's category and geographic filters while keeping
    the older player-registration ``level`` parameter backwards compatible.
    """
    try:
        limit = max(1, min(int(limit or 20), 100))
        terms = []
        query_str = str(q or "").strip()
        if len(query_str) >= 2:
            search_patterns = []
            if query_str.upper().startswith("CL-"):
                search_patterns.append({"club_id": query_str.upper()})
            else:
                safe = re.escape(query_str)
                search_patterns.extend([
                    {"club_name": {"$regex": safe, "$options": "i"}},
                    {"club_nickname": {"$regex": safe, "$options": "i"}},
                    {"team_name": {"$regex": safe, "$options": "i"}},
                    {"name": {"$regex": safe, "$options": "i"}},
                    {"address": {"$regex": safe, "$options": "i"}},
                    {"country": {"$regex": safe, "$options": "i"}},
                ])
            terms.append({"$or": search_patterns})

        requested_level = "" if mixed else str(category or level or "").strip()
        if requested_level:
            safe_level = "^" + r"[-_ ]+".join(
                re.escape(part) for part in re.split(r"[-_ ]+", requested_level) if part
            ) + "$"
            terms.append({"$or": [
                {"club_level": {"$regex": safe_level, "$options": "i"}},
                {"club_category": {"$regex": safe_level, "$options": "i"}},
                {"category": {"$regex": safe_level, "$options": "i"}},
                {"level": {"$regex": safe_level, "$options": "i"}},
                {"competition_level": {"$regex": safe_level, "$options": "i"}},
            ]})

        if country_code:
            terms.append({"$or": [
                {"country_code": {"$regex": "^" + re.escape(country_code.strip()) + "$", "$options": "i"}},
                {"venue_country_code": {"$regex": "^" + re.escape(country_code.strip()) + "$", "$options": "i"}},
            ]})
        elif country:
            safe_country = re.escape(country.strip())
            terms.append({"$or": [
                {"country": {"$regex": safe_country, "$options": "i"}},
                {"country_name": {"$regex": safe_country, "$options": "i"}},
            ]})
        if state:
            safe_state = re.escape(state.strip())
            terms.append({"$or": [
                {"state": {"$regex": safe_state, "$options": "i"}},
                {"region": {"$regex": safe_state, "$options": "i"}},
                {"province": {"$regex": safe_state, "$options": "i"}},
            ]})
        if lga:
            safe_lga = re.escape(lga.strip())
            terms.append({"$or": [
                {"lga": {"$regex": safe_lga, "$options": "i"}},
                {"local_area": {"$regex": safe_lga, "$options": "i"}},
                {"district": {"$regex": safe_lga, "$options": "i"}},
            ]})
        if city:
            safe_city = re.escape(city.strip())
            terms.append({"$or": [
                {"city": {"$regex": safe_city, "$options": "i"}},
                {"town": {"$regex": safe_city, "$options": "i"}},
            ]})

        mongo_query: Dict[str, Any] = {"$and": terms} if terms else {}
        clubs = await clubs_collection.find(mongo_query).sort("club_name", 1).limit(limit).to_list(length=limit)
        results = []
        seen = set()
        for c in clubs:
            name = c.get("club_name") or c.get("team_name") or c.get("name") or ""
            club_id = c.get("club_id") or c.get("user_id") or str(c.get("_id", ""))
            key = str(club_id or name).casefold()
            if not name or key in seen:
                continue
            seen.add(key)
            level_value = c.get("club_level") or c.get("club_category") or c.get("category") or c.get("level") or ""
            results.append({
                "id": str(c.get("_id", "")),
                "club_id": c.get("club_id", ""),
                "user_id": c.get("user_id", ""),
                "name": name,
                "team_name": c.get("team_name") or name,
                "club_name": name,
                "club_nickname": c.get("club_nickname", ""),
                "level": level_value,
                "category": c.get("category") or level_value,
                "club_category": c.get("club_category") or level_value,
                "club_level": c.get("club_level") or level_value,
                "country": c.get("country") or c.get("country_name") or "",
                "country_code": c.get("country_code") or c.get("venue_country_code") or "",
                "state": c.get("state") or c.get("region") or c.get("province") or "",
                "lga": c.get("lga") or c.get("local_area") or c.get("district") or "",
                "city": c.get("city") or c.get("town") or "",
                "home_ground": c.get("home_ground") or c.get("stadium") or "",
                "stadium": c.get("stadium") or c.get("home_ground") or "",
                "venue_id": c.get("primary_ground_id") or "",
                "logo_url": c.get("logo_url") or c.get("logo") or c.get("avatar") or "",
                "photo_url": c.get("photo_url") or c.get("logo_url") or c.get("logo") or "",
            })
        return JSONResponse({"clubs": results, "results": results, "total": len(results)})
    except Exception as e:
        logger.error(f"Error searching clubs: {e}")
        return JSONResponse({"clubs": [], "results": [], "error": "Club search is temporarily unavailable"}, status_code=500)


@router.get("/api/public/terms")
async def get_terms():
    """Return Terms of Service content for the registration overlay."""
    year = MongoSerializer.now_utc().year
    content = f"""
<h4>1. Terms of Service</h4>
<p>By registering on Enejistats you agree to use the platform solely for lawful football-related purposes.
You must provide accurate information and keep your credentials secure.
Misrepresentation of identity, role, or football statistics will result in immediate account suspension.</p>
<h4>2. Data Usage</h4>
<p>Your personal data is collected to power the Enejistats intelligence platform. We use your data to match
players with scouts, provide clubs with verified statistics, and facilitate legitimate agent-player
relationships across Africa. We do not sell your personal data to third parties.</p>
<h4>3. Liveness Video Policy</h4>
<p>Your liveness verification video is encrypted at rest using AES-256 and is automatically deleted after
14 days. It is processed algorithmically solely to confirm you are a real person and is never shared with
any third party.</p>
<h4>4. GPS Data</h4>
<p>GPS coordinates captured during registration are used to facilitate location-based matching. Location
data is stored securely and is only visible to authorised platform operators.</p>
<h4>5. Subscriptions &amp; Tokens</h4>
<p>Certain platform features require active subscriptions or token expenditure. Token costs are determined
by the Enejistats admin team and may change with notice. Tokens are non-refundable once consumed.</p>
<h4>6. Data Scout / DCO Programme</h4>
<p>DCOs and Supervisors are independent contractors, not employees of Enejistats. Falsified match data
will result in immediate termination and forfeiture of pending payments.</p>
<h4>7. Governing Law</h4>
<p>These Terms are governed by the laws of the Federal Republic of Nigeria. Disputes shall be resolved
through arbitration in Lagos, Nigeria.</p>
<p style="color:#475569;font-size:.78rem;margin-top:24px">Last updated: {year}. These terms supersede all previous versions.</p>
"""
    return JSONResponse({"content": content})


@router.get("/api/public/privacy")
async def get_privacy():
    """Return Privacy Policy content for the registration overlay."""
    year = MongoSerializer.now_utc().year
    content = f"""
<h4>Privacy Policy</h4>
<p>We are committed to protecting your privacy. All data transmission uses TLS 1.3 encryption.
You have the right to request access, correction, or deletion of your personal data by contacting
<a href="mailto:enejistats@gmail.com" style="color:#ffd700">enejistats@gmail.com</a>. We comply with
the Nigeria Data Protection Regulation (NDPR) and applicable international data protection laws.</p>
<h4>Data We Collect</h4>
<p>Your personal data is collected to power the Enejistats intelligence platform. We use your data to
match players with scouts, provide clubs with verified statistics, and facilitate legitimate agent-player
relationships across Africa. We do not sell your personal data to third parties.</p>
<h4>GPS &amp; Location Data</h4>
<p>GPS coordinates captured during registration are used to facilitate location-based matching. Location
data is stored securely and is only visible to authorised platform operators.</p>
<h4>Liveness Video Policy</h4>
<p>Your liveness verification video is encrypted at rest using AES-256 and is automatically deleted after
14 days. It is processed algorithmically solely to confirm you are a real person and is never shared with
any third party.</p>
<h4>Cookies</h4>
<p>We use essential cookies for session management and authentication. We do not use tracking or
advertising cookies without your consent.</p>
<p style="color:#475569;font-size:.78rem;margin-top:24px">Last updated: {year}. This policy supersedes all previous versions.</p>
"""
    return JSONResponse({"content": content})
# SECTION END: ROUTES

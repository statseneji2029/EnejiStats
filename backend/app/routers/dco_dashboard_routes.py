"""
EnejiStats DCO dashboard routes.

This module is intentionally limited to requests made by the supplied
``dco-dashboard.html`` file.  Match tracking, widget persistence, assignment
accept/decline, and liveness routes live in ``stats_tracker_routes.py``.

Registration from the application's main.py:

    import dco_dashboard_routes as _dco_dashboard
    _dco_dashboard._setup_dependencies(globals())
    app.include_router(_dco_dashboard.router)

The module uses the same dependency-injection convention as the supplied
backend.  It does not import main.py, which prevents circular imports.
"""

# Integration contract: this router owns the main DCO dashboard endpoints.
# Register exactly once alongside stats_tracker_routes_aligned.router.
# This module owns the shared GET /api/dco/user-info endpoint; do not register
# another handler for that path in the Stats Tracker router.


# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from services import pay_rules
from services import positions as _positions
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from services import payment_lifecycle as _payment_lifecycle


router = APIRouter(tags=["DCO dashboard"])

_READY = False
_database = None
dco_collection = None
dco_tokens_collection = None
players_collection = None
clubs_collection = None
player_stats_collection = None
activity_history_collection = None
support_tickets_collection = None
support_messages_collection = None
payment_intents_collection = None

get_current_user = None
get_dco_user = None
normalize_role = None
MongoSerializer = None
logger = None
upload_to_cloudinary = None
deduct_tokens = None
credit_tokens = None
pricing_service = None
DEFAULT_DCO_RATES: Dict[str, Any] = {}
BANK_TRANSFER_DETAILS: Any = None


def _setup_dependencies(main_globals: dict) -> None:
    """Inject shared application state from main.py exactly once."""
    global _READY, _database, dco_collection, dco_tokens_collection
    global players_collection, clubs_collection, player_stats_collection, activity_history_collection
    global support_tickets_collection, support_messages_collection
    global payment_intents_collection
    global get_current_user, get_dco_user, normalize_role
    global MongoSerializer, logger, upload_to_cloudinary, deduct_tokens, credit_tokens
    global pricing_service, DEFAULT_DCO_RATES, BANK_TRANSFER_DETAILS

    if _READY:
        return

    _database = main_globals["database"]

    def collection(name: str, global_name: str) -> Any:
        value = main_globals.get(global_name)
        return value if value is not None else _database[name]

    dco_collection = collection("dco", "dco_collection")
    dco_tokens_collection = collection("dco_tokens", "dco_tokens_collection")
    players_collection = collection("players", "players_collection")
    clubs_collection = collection("clubs", "clubs_collection")
    player_stats_collection = collection("player_stats", "player_stats_collection")
    activity_history_collection = collection("activity_history", "activity_history_collection")
    support_tickets_collection = collection("support_tickets", "support_tickets_collection")
    support_messages_collection = collection("support_messages", "support_messages_collection")
    payment_intents_collection = collection("payment_intents", "payment_intents_collection")

    get_current_user = main_globals["get_current_user"]
    get_dco_user = main_globals.get("get_dco_user", get_current_user)
    normalize_role = main_globals["normalize_role"]
    MongoSerializer = main_globals.get("MongoSerializer")
    logger = main_globals.get("logger")
    upload_to_cloudinary = main_globals.get("upload_to_cloudinary")
    deduct_tokens = main_globals.get("deduct_tokens")
    credit_tokens = main_globals.get("credit_tokens")
    pricing_service = main_globals.get("pricing_service")
    DEFAULT_DCO_RATES = main_globals.get("DEFAULT_DCO_RATES", {}) or {}
    BANK_TRANSFER_DETAILS = main_globals.get("BANK_TRANSFER_DETAILS")
    _READY = True


def _now() -> Any:
    if MongoSerializer is not None and hasattr(MongoSerializer, "now_utc"):
        return MongoSerializer.now_utc()
    return MongoSerializer.now_utc()


def _serialize(value: Any) -> Any:
    return MongoSerializer.serialize_value(value)


def _dco_id(document: dict) -> str:
    return str(
        document.get("dco_id")
        or document.get("data_scout_id")
        or document.get("user_id")
        or document.get("_id")
        or ""
    )


def _id_filter(identifier: str) -> Dict[str, Any]:
    clauses: List[Dict[str, Any]] = [
        {"dco_id": identifier},
        {"data_scout_id": identifier},
        {"user_id": identifier},
    ]
    if ObjectId.is_valid(str(identifier)):
        clauses.append({"_id": ObjectId(str(identifier))})
    return {"$or": clauses}


async def _get_dco(identifier: str) -> dict:
    document = await dco_collection.find_one(_id_filter(identifier))
    if not document:
        raise HTTPException(status_code=404, detail="DCO not found")
    return document


def _authorize(current_user: dict, identifier: str) -> None:
    try:
        role = normalize_role(current_user.get("role") or current_user.get("user_type") or "")
    except (ValueError, TypeError):
        role = ""
    # An officer's finances are private to the officer and the administrators.
    if role == "admin":
        return
    if role != "dco":
        raise HTTPException(status_code=403, detail="DCO access required")
    owner_ids = {
        str(current_user.get("dco_id") or ""),
        str(current_user.get("data_scout_id") or ""),
        str(current_user.get("user_id") or ""),
        str(current_user.get("_id") or ""),
    }
    if str(identifier) not in owner_ids:
        raise HTTPException(status_code=403, detail="Access denied")


async def _token_balance(identifier: str) -> int:
    wallet = await dco_tokens_collection.find_one(
        {"$or": [{"dco_id": identifier}, {"user_id": identifier}]}
    )
    return int((wallet or {}).get("balance", 0))


async def _upload(file: UploadFile, user_type: str, category: str) -> str:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")
    if upload_to_cloudinary is None:
        raise HTTPException(status_code=503, detail="File storage is not configured")
    return await upload_to_cloudinary(
        content,
        filename=file.filename or "upload.bin",
        user_type=user_type,
        file_category=category,
    )


def _log_warning(message: str, *args: Any) -> None:
    if logger is not None and hasattr(logger, "warning"):
        logger.warning(message, *args)


class SupportTicketRequest(BaseModel):
    user_id: Optional[str] = None
    user_name: Optional[str] = None
    reason: Optional[str] = None
    message: Optional[str] = None
    role: Optional[str] = "dco"

    class Config:
        extra = "allow"


class SupportMessageRequest(BaseModel):
    sender: Optional[str] = "user"
    message: Optional[str] = None
    text: Optional[str] = None

    class Config:
        extra = "allow"


class PayoutRequest(BaseModel):
    amount: float
    bank_name: Optional[str] = None
    account_number: Optional[str] = None
    account_name: Optional[str] = None
    idempotency_key: Optional[str] = None


@router.get("/api/dco/user-info")
async def dco_user_info(request: Request):
    """Shared identity endpoint used by both supplied dashboard pages."""
    user = await get_dco_user(request)
    return JSONResponse(_serialize(user))


@router.get("/api/dco/registration-stats")
async def dco_registration_stats(request: Request):
    identifier = _dco_id(await get_dco_user(request))
    levels = ["Professional", "Semi-professional", "Academy", "Local", "University"]

    async def count(collection: Any, level: str, level_keys: List[str]) -> int:
        # Exact matching prevents "Professional" from also matching
        # "Semi-professional" in the Dashboard registration snapshot.
        exact_level = {"$regex": f"^{re.escape(level)}$", "$options": "i"}
        return await collection.count_documents(
            {
                "$and": [
                    {"$or": [{"registered_by": identifier}, {"registered_by_dco_id": identifier}]},
                    {"$or": [{key: exact_level} for key in level_keys]},
                ]
            }
        )

    player_counts = [await count(players_collection, level, ["category", "player_level"]) for level in levels]
    club_counts = [await count(clubs_collection, level, ["category", "club_level"]) for level in levels]
    return JSONResponse(
        {
            "players": dict(zip(levels, player_counts)),
            "clubs": dict(zip(levels, club_counts)),
            "totalClubs": sum(club_counts),
        }
    )


@router.get("/api/dco/dashboard/venues")
async def dco_venues(request: Request, count_only: bool = False):
    identifier = _dco_id(await get_dco_user(request))
    venues = _database["venues"]
    query = {"$or": [{"registered_by": identifier}, {"registered_by_dco_id": identifier}, {"dco_id": identifier}]}
    total = await venues.count_documents(query)
    if count_only:
        return JSONResponse({"count": total, "total": total})
    rows = await venues.find(query).sort("created_at", -1).limit(100).to_list(length=100)
    return JSONResponse({"venues": _serialize(rows), "count": total, "total": total})
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Bio & achievements update (players and clubs)
# ==============================================================================
# One flow for both: quote → charge the officer's wallet → save → refund if the save fails.
# The price comes from the central pricing service (admin: Settings › Token costs › Bio update).

BIO_MIN_LENGTH, BIO_MAX_LENGTH = 20, 1500
ACHIEVEMENT_LIMIT, ACHIEVEMENT_TITLE_MAX = 30, 160
_BIO_TARGETS = {
    "player": {"id_field": "player_id", "level_keys": ("player_level", "playerLevel", "category", "playing_category"), "label": "Player"},
    "club": {"id_field": "club_id", "level_keys": ("club_level", "clubLevel", "category", "level"), "label": "Club"},
}


def _bio_collection(kind: str) -> Any:
    return clubs_collection if kind == "club" else players_collection


def _bio_kind(value: Any) -> str:
    kind = str(value or "player").strip().lower()
    if kind not in _BIO_TARGETS:
        raise HTTPException(status_code=422, detail="target_type must be player or club")
    return kind


async def _bio_target(kind: str, target: str) -> Dict[str, Any]:
    target = str(target or "").strip()
    if not target:
        raise HTTPException(status_code=422, detail=f"Choose the {kind} first")
    clauses: List[Dict[str, Any]] = [{_BIO_TARGETS[kind]["id_field"]: target}, {"user_id": target}]
    if ObjectId.is_valid(target):
        clauses.append({"_id": ObjectId(target)})
    doc = await _bio_collection(kind).find_one({"$or": clauses})
    if not doc:
        raise HTTPException(status_code=404, detail=f"{_BIO_TARGETS[kind]['label']} not found")
    return doc


def _bio_name(kind: str, doc: Dict[str, Any]) -> str:
    if kind == "club":
        return str(doc.get("club_name") or doc.get("name") or doc.get("full_name") or "").strip()
    parts = [doc.get("first_name") or doc.get("firstName"), doc.get("middle_name") or doc.get("middleName"),
             doc.get("last_name") or doc.get("lastName")]
    return str(doc.get("full_name") or " ".join(str(p).strip() for p in parts if p) or "").strip()


def _bio_level(kind: str, doc: Dict[str, Any]) -> str:
    return next((str(doc.get(key)).strip() for key in _BIO_TARGETS[kind]["level_keys"] if str(doc.get(key) or "").strip()), "")


def _bio_cost(kind: str, doc: Dict[str, Any]) -> float:
    if pricing_service is None or not hasattr(pricing_service, "get_bio_update_cost"):
        raise HTTPException(status_code=503, detail="Central pricing service is unavailable")
    try:
        return float(pricing_service.get_bio_update_cost(kind, _bio_level(kind, doc) or "other"))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _achievement_view(raw: Any) -> List[Dict[str, Any]]:
    """Stored achievements (plain strings or objects, old or new) in one card-ready shape."""
    if isinstance(raw, str):
        raw = [part.strip() for part in raw.split(",")]
    items: List[Dict[str, Any]] = []
    for index, item in enumerate(raw if isinstance(raw, list) else []):
        if isinstance(item, dict):
            title = str(item.get("title") or item.get("name") or item.get("achievement") or item.get("award") or "").strip()
            year = str(item.get("year") or str(item.get("date") or "")[:4] or "").strip()
            row = {"id": str(item.get("id") or item.get("_id") or f"achievement-{index}"), "title": title, "year": year,
                   "category": str(item.get("category") or item.get("type") or "Achievement").strip(),
                   "organizer": str(item.get("organizer") or item.get("issuer") or item.get("awarded_by") or "").strip(),
                   "description": str(item.get("description") or item.get("details") or "").strip()}
        else:
            row = {"id": f"achievement-{index}", "title": str(item or "").strip(), "year": "", "category": "Achievement",
                   "organizer": "", "description": ""}
        if row["title"]:
            items.append(row)
    return items


def _clean_achievements(raw: str, actor_id: str, existing: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Validate the submitted list. Accepts a JSON array of strings or objects; one line per title is also accepted."""
    text = str(raw or "").strip()
    if not text:
        return []
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        parsed = [line.strip() for line in re.split(r"[\n\r]+", text)]
    if not isinstance(parsed, list):
        parsed = [parsed]
    if len(parsed) > ACHIEVEMENT_LIMIT:
        raise HTTPException(status_code=422, detail=f"A maximum of {ACHIEVEMENT_LIMIT} achievements can be saved")
    known = {(row["title"].casefold(), row["year"]): row for row in existing}
    cleaned: List[Dict[str, Any]] = []
    seen: set = set()
    this_year = datetime.now(timezone.utc).year
    for entry in _achievement_view(parsed):
        title = " ".join(entry["title"].split())
        if len(title) > ACHIEVEMENT_TITLE_MAX:
            raise HTTPException(status_code=422, detail=f"An achievement title cannot exceed {ACHIEVEMENT_TITLE_MAX} characters")
        year = entry["year"]
        if year and not (year.isdigit() and 1900 <= int(year) <= this_year):
            raise HTTPException(status_code=422, detail=f"'{title}': the year must be between 1900 and {this_year}")
        key = (title.casefold(), year)
        if key in seen:
            continue   # the same achievement entered twice is saved once
        seen.add(key)
        previous = known.get(key) or {}
        cleaned.append({
            "id": previous.get("id") if str(previous.get("id") or "").startswith("ach_") else f"ach_{uuid.uuid4().hex[:12]}",
            "title": title, "name": title, "year": year, "date": f"{year}-01-01" if year else None,
            "category": entry["category"][:60] or "Achievement", "organizer": entry["organizer"][:120],
            "description": entry["description"][:400], "icon": "fa-trophy",
            "added_by": actor_id, "added_by_role": "dco",
        })
    return cleaned


def _comparable(items: List[Dict[str, Any]]) -> List[tuple]:
    return [(i.get("title", "").casefold(), str(i.get("year") or ""), i.get("category", ""), i.get("organizer", ""), i.get("description", ""))
            for i in items]


async def _dco_balance(identifier: str) -> float:
    try:
        wallet = await dco_tokens_collection.find_one({"$or": [{"dco_id": identifier}, {"user_id": identifier}, {"unique_id": identifier}]})
        return float((wallet or {}).get("balance") or 0)
    except Exception:
        return 0.0


@router.get("/api/dco/bio-update/quote")
async def dco_bio_update_quote(request: Request, target_id: str = "", target_type: str = "player"):
    """What the officer will be charged, their balance, and the bio and achievements saved today."""
    identifier = _dco_id(await get_dco_user(request))
    kind = _bio_kind(target_type)
    doc = await _bio_target(kind, target_id)
    cost = _bio_cost(kind, doc)
    balance = await _dco_balance(identifier)
    return JSONResponse(_serialize({
        "target_type": kind, "target_id": doc.get(_BIO_TARGETS[kind]["id_field"]) or str(doc.get("_id")),
        "name": _bio_name(kind, doc), "level": _bio_level(kind, doc),
        "bio": str(doc.get("bio") or ""), "achievements": _achievement_view(doc.get("achievements")),
        "bio_updated_at": doc.get("bio_updated_at"),
        "cost": cost, "balance": balance, "sufficient": balance >= cost,
        "limits": {"bio_min": BIO_MIN_LENGTH, "bio_max": BIO_MAX_LENGTH,
                   "achievements_max": ACHIEVEMENT_LIMIT, "achievement_title_max": ACHIEVEMENT_TITLE_MAX},
    }))


@router.post("/api/dco/update-bio")
async def dco_update_bio(
    request: Request,
    playerId: Optional[str] = Form(None),
    target_id: Optional[str] = Form(None),
    target_type: str = Form("player"),
    bio: str = Form(""),
    achievements: str = Form(""),
    idempotency_key: str = Form(""),
):
    """Save a player's or a club's bio and achievements. The officer is charged once, before the
    save; an unchanged submission is refused without a charge and a failed save is refunded."""
    identifier = _dco_id(await get_dco_user(request))
    kind = _bio_kind(target_type)
    doc = await _bio_target(kind, playerId or target_id or "")
    target = str(doc.get(_BIO_TARGETS[kind]["id_field"]) or doc.get("_id"))
    key = str(idempotency_key or "").strip()[:80]

    if key:   # a retried or double-tapped save returns the first result and is never charged twice
        done = await activity_history_collection.find_one({"actor_id": identifier, "type": "bio_updated", "idempotency_key": key})
        if done:
            return JSONResponse(_serialize({"success": True, "duplicate": True, "target_type": kind, "target_id": target,
                                            "player_id": target if kind == "player" else None,
                                            "tokens_charged": done.get("tokens_charged", 0)}))

    text = " ".join(str(bio or "").split())
    if len(text) < BIO_MIN_LENGTH:
        raise HTTPException(status_code=422, detail=f"Write at least {BIO_MIN_LENGTH} characters for the bio")
    if len(text) > BIO_MAX_LENGTH:
        raise HTTPException(status_code=422, detail=f"The bio cannot exceed {BIO_MAX_LENGTH} characters")
    current = _achievement_view(doc.get("achievements"))
    cleaned = _clean_achievements(achievements, identifier, current)
    if text == " ".join(str(doc.get("bio") or "").split()) and _comparable(cleaned) == _comparable(current):
        raise HTTPException(status_code=409, detail="Nothing has changed, so nothing was saved and no token was used")

    cost = _bio_cost(kind, doc)
    name = _bio_name(kind, doc) or target
    if cost > 0:
        if deduct_tokens is None:
            raise HTTPException(status_code=503, detail="The token wallet service is unavailable")
        try:
            await deduct_tokens(user_id=identifier, user_type="dco", amount=cost, admin_id="system",
                                reason=f"{_BIO_TARGETS[kind]['label']} bio update for {name} ({target})")
        except ValueError as exc:   # not enough tokens
            raise HTTPException(status_code=402, detail=str(exc) or "Not enough tokens for this bio update") from exc
        except HTTPException:
            raise
        except Exception as exc:
            _log_warning("DCO bio token deduction failed: %s", exc)
            raise HTTPException(status_code=503, detail="The token wallet service is unavailable") from exc

    now = _now()
    for item in cleaned:
        item.setdefault("added_at", now)
    update = {"bio": text, "achievements": cleaned, "bio_updated_at": now, "bio_updated_by": identifier,
              "bio_updated_by_role": "dco", "updated_at": now}
    try:
        await _bio_collection(kind).update_one({"_id": doc["_id"]}, {"$set": update})
    except Exception as exc:
        if cost > 0 and credit_tokens is not None:
            try:
                await credit_tokens(identifier, "dco", cost, "system", f"Refund: bio update for {name} could not be saved")
            except Exception as refund_error:
                _log_warning("DCO bio refund failed: %s", refund_error)
        _log_warning("DCO bio update failed: %s", exc)
        raise HTTPException(status_code=500, detail="The bio could not be saved. No token was used.") from exc

    await activity_history_collection.insert_one({
        "actor_id": identifier, "actor_role": "dco", "type": "bio_updated", "target_type": kind, "target_id": target,
        "target_name": name, "tokens_charged": cost, "idempotency_key": key or None,
        "achievement_count": len(cleaned), "previous_bio": str(doc.get("bio") or "")[:BIO_MAX_LENGTH], "created_at": now,
    })
    return JSONResponse(_serialize({
        "success": True, "target_type": kind, "target_id": target, "player_id": target if kind == "player" else None,
        "name": name, "bio": text, "achievements": _achievement_view(cleaned),
        "tokens_charged": cost, "balance": await _dco_balance(identifier),
    }))


@router.post("/api/dco/update-availability")
async def dco_update_availability(
    request: Request,
    available: Optional[str] = Form(None),
    is_available: Optional[str] = Form(None),
):
    identifier = _dco_id(await get_dco_user(request))
    raw = str(available if available is not None else is_available if is_available is not None else "true").lower()
    flag = raw in {"true", "1", "yes", "on"}
    await dco_collection.update_one(_id_filter(identifier), {"$set": {"is_available": flag, "updated_at": _now()}})
    return JSONResponse({"success": True, "is_available": flag})


@router.get("/api/dco/search-players")
async def dco_search_players(request: Request, q: str = "", type: str = "player"):
    await get_dco_user(request)
    query = q.strip()
    entity_type = type.strip().lower()
    if not query:
        return JSONResponse({"results": []})
    collection = players_collection
    id_field = "player_id"
    search_fields = ["firstName", "lastName", "middleName", "first_name", "last_name", "middle_name", "email", "club", "current_club", "full_name"]
    if entity_type == "club":
        collection = _database["clubs"]
        id_field = "club_id"
        search_fields = ["club_name", "club_nickname", "email", "address", "city"]
    clauses = [{field: {"$regex": re.escape(query), "$options": "i"}} for field in search_fields]
    clauses.append({id_field: query})
    rows = await collection.find({"$or": clauses}).limit(20).to_list(length=20)
    results = []
    for row in rows:
        item = _serialize(row)
        name = _bio_name(entity_type if entity_type == "club" else "player", item)
        registered = _positions.profile_positions(item) if entity_type != "club" else {}
        # Only what the officer's forms show. The stored record (credentials, contacts,
        # verification artefacts) never leaves the server.
        public = {
            "bio": item.get("bio") or "",
            "achievements": _achievement_view(item.get("achievements")),
            "level": item.get("player_level") or item.get("club_level") or item.get("category") or "",
            "club": item.get("current_club") or item.get("club") or "",
            "position": registered.get("position_display", ""),
            "city": item.get("city") or "", "state": item.get("state") or "", "country": item.get("country") or "",
        }
        results.append(
            {
                "_id": item.get("_id", ""),
                "id": item.get(id_field, ""),
                id_field: item.get(id_field, ""),
                "name": name,
                "email": item.get("email", ""),
                "category": public["level"],
                "position": public["position"],
                "photo": item.get("photo_url") or item.get("profile_photo") or item.get("photo") or item.get("profileImage") or item.get("logo") or "",
                "type": entity_type,
                "data": public,
            }
        )
    return JSONResponse({"results": results})


@router.post("/api/dco/update-profile")
async def dco_update_profile(
    request: Request,
    full_name: Optional[str] = Form(None),
    phone: Optional[str] = Form(None),
    state: Optional[str] = Form(None),
    lga: Optional[str] = Form(None),
    languages: Optional[str] = Form(None),
    bio: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
):
    identifier = _dco_id(await get_dco_user(request))
    update: Dict[str, Any] = {}
    for key, value in {"full_name": full_name, "phone": phone, "state": state, "lga": lga, "bio": bio}.items():
        if value is not None:
            update[key] = value.strip()
    if languages is not None:
        update["languages"] = [part.strip() for part in languages.split(",") if part.strip()]
    if photo is not None and photo.filename:
        # Enforce the same contract as the unified Dashboard editor on the API
        # itself; client-side validation must never be the security boundary.
        filename = (photo.filename or "").lower()
        content_type = str(photo.content_type or "").lower()
        allowed_types = {"image/jpeg", "image/png", "image/webp", "image/gif"}
        if content_type not in allowed_types and not filename.endswith((".jpg", ".jpeg", ".png", ".webp", ".gif")):
            raise HTTPException(status_code=400, detail="Profile photo must be JPG, PNG, WEBP or GIF")
        content = await photo.read()
        if not content:
            raise HTTPException(status_code=400, detail="Empty profile photo")
        if len(content) > 5 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Profile photo must not exceed 5 MB")
        if upload_to_cloudinary is None:
            raise HTTPException(status_code=503, detail="File storage is not configured")
        url = await upload_to_cloudinary(
            content,
            filename=photo.filename or "profile-photo",
            user_type="dco",
            file_category="profiles",
        )
        update.update({"photo": url, "profileImage": url, "avatar": url})
    if not update:
        raise HTTPException(status_code=400, detail="No fields to update")
    update["updated_at"] = _now()
    await dco_collection.update_one(_id_filter(identifier), {"$set": update})
    return JSONResponse({"success": True, "updated": list(update.keys())})



async def _token_packages() -> List[Dict[str, Any]]:
    """Return the authoritative DCO token package catalog from pricing_service."""
    if pricing_service is None or not hasattr(pricing_service, "get_token_packages"):
        return []
    raw = pricing_service.get_token_packages("dco")
    if hasattr(raw, "__await__"):
        raw = await raw
    packages: List[Dict[str, Any]] = []
    for index, item in enumerate(raw or []):
        if not isinstance(item, dict):
            continue
        package = dict(item)
        key = str(package.get("key") or package.get("id") or package.get("plan_id") or package.get("_id") or package.get("name") or f"package_{index}")
        base_tokens = int(package.get("tokens") or package.get("token_quantity") or package.get("quantity") or 0)
        bonus_tokens = int(package.get("bonus_tokens") or package.get("bonus") or 0)
        price = package.get("price")
        if price is None:
            price = package.get("amount", 0)
        try:
            price = float(price or 0)
        except (TypeError, ValueError):
            price = 0.0
        package.update({
            "key": key,
            "id": package.get("id") or key,
            "plan_id": package.get("plan_id") or key,
            "price": price,
            "amount": price,
            "tokens": base_tokens,
            "bonus_tokens": bonus_tokens,
            "total_tokens": base_tokens + bonus_tokens,
            "label": package.get("label") or package.get("name") or f"{base_tokens} Tokens",
        })
        packages.append(package)
    return packages


async def _find_token_package(plan_id: str) -> Optional[Dict[str, Any]]:
    wanted = str(plan_id or "").strip()
    if not wanted:
        return None
    for package in await _token_packages():
        keys = {
            str(package.get("key") or ""),
            str(package.get("id") or ""),
            str(package.get("plan_id") or ""),
            str(package.get("_id") or ""),
            str(package.get("name") or ""),
        }
        if wanted in keys:
            return package
    return None


async def _token_wallet_document(identifier: str) -> Dict[str, Any]:
    wallet = await dco_tokens_collection.find_one(
        {"$or": [{"dco_id": identifier}, {"user_id": identifier}]}
    )
    return wallet or {}


_PAID_WORK = {"approved", "verified", "completed", "paid"}


async def _work_rows(identifier: str, limit: int = 2000) -> List[Dict[str, Any]]:
    """Every piece of work this DCO has handed in, newest first.

    The stats tracker stores submissions in ``stat_submissions``; records created before
    the tracker was normalised live in ``player_stats``. Finance and activity read both,
    in one shape, so earnings and the submission history match what was actually tracked."""
    rows: List[Dict[str, Any]] = []
    tracker = _database["stat_submissions"]
    for row in await tracker.find({"dco_id": identifier}).sort("submitted_at", -1).limit(limit).to_list(length=limit):
        item = _serialize(row)
        match = item.get("match") if isinstance(item.get("match"), dict) else {}
        home = item.get("home_team") or match.get("home_team_name") or match.get("home_team") or ""
        away = item.get("away_team") or match.get("away_team_name") or match.get("away_team") or ""
        kind = str(item.get("tracking_type") or "full").lower()
        is_club = kind == "club" or item.get("entity_type") == "club"
        players = [p.get("player_name") for p in item.get("players") or [] if isinstance(p, dict) and p.get("player_name")]
        rows.append({
            "_id": item.get("_id"), "id": item.get("_id"), "submission_id": item.get("_id"), "source": "tracker",
            "status": str(item.get("status") or "submitted").lower(),
            "submitted_at": item.get("submitted_at") or item.get("created_at") or "",
            "entity_type": "club" if is_club else "player", "tracking_type": kind,
            "player_name": "" if is_club else (", ".join(players) or item.get("player_name") or ""),
            "club_name": f"{home} vs {away}".strip() if is_club else "",
            "match": {"homeTeam": home, "awayTeam": away},
            "home_team": home, "away_team": away,
            "home_score": match.get("home_score", item.get("home_score")),
            "away_score": match.get("away_score", item.get("away_score")),
            "match_date": item.get("match_date") or match.get("match_date") or "",
            "competition": item.get("competition") or match.get("competition") or "",
            "match_category": match.get("match_category") or item.get("player_level") or match.get("player_level") or "",
            "player_level": item.get("player_level") or "",
            "event_count": item.get("event_count") or 0, "player_count": item.get("player_count") or 0,
            "reason": item.get("reason") or "", "rejection_reason": item.get("rejection_reason") or item.get("review_notes") or "",
            "supervisor_id": item.get("supervisor_id") or "", "assignment_ids": item.get("assignment_ids") or [],
            "players": item.get("players") or [],
        })
    for row in await player_stats_collection.find({"dco_id": identifier}).sort("submitted_at", -1).limit(limit).to_list(length=limit):
        item = _serialize(row)
        item.setdefault("source", "legacy")
        item["status"] = str(item.get("status") or "submitted").lower()
        item.setdefault("entity_type", "club" if item.get("club_name") and not item.get("player_name") else "player")
        rows.append(item)
    rows.sort(key=lambda r: str(r.get("submitted_at") or r.get("created_at") or ""), reverse=True)
    return rows


async def _earnings_snapshot(identifier: str) -> Dict[str, Any]:
    rows = [r for r in await _work_rows(identifier, 1000)
            if r["status"] in _PAID_WORK | {"submitted"} and r.get("tracking_type") != "reason"]
    doc = await _get_dco(identifier)
    tier = str(doc.get("tier", "1"))
    rates = pay_rules.rate_table(pricing_service, "dco", tier)     # the admin's saved rates
    activities: List[Dict[str, Any]] = []
    total = 0.0
    for item in rows:
        levels = pay_rules.payable_levels(item)
        category = "club" if levels == ["club"] else levels[0]
        amount = pay_rules.amount_for(item, rates)
        total += amount
        match = item.get("match") or {}
        activities.append({
            "match": f"{match.get('homeTeam', '')} vs {match.get('awayTeam', '')}".strip(),
            "entity": item.get("player_name") or item.get("club_name") or "—",
            "category": category,
            "amount": amount,
            "status": item.get("status", "submitted"),
            "date": item.get("submitted_at") or item.get("created_at") or "",
        })
    payouts = await _database["dco_payout_requests"].find({"dco_id": identifier}).to_list(length=2000)
    totals = pay_rules.balance(total, payouts)    # money already requested cannot be requested again
    return {
        "total_earnings": total,
        "total_earned": total,
        "paid_amount": totals["paid_amount"],
        "requested_amount": totals["requested_amount"],
        "pending_amount": totals["available_amount"],
        "available_amount": totals["available_amount"],
        "activities": activities,
        "rates": rates,
        "tier": tier,
    }


class TokenPurchaseIntentRequest(BaseModel):
    plan_id: str
    role: Optional[str] = "DCO"


@router.get("/api/dco/token-info")
async def dco_token_info(request: Request):
    identifier = _dco_id(await get_dco_user(request))
    wallet = await dco_tokens_collection.find_one({"$or": [{"dco_id": identifier}, {"user_id": identifier}]})
    packages = await _token_packages()
    return JSONResponse(
        {
            "balance": int((wallet or {}).get("balance", 0)),
            "expiry": _serialize((wallet or {}).get("expiry_date")) or "",
            "packages": packages,
            "bank_details": BANK_TRANSFER_DETAILS,
        }
    )



@router.post("/api/dco/token-purchase/intent")
async def dco_token_purchase_intent(request: Request, payload: TokenPurchaseIntentRequest):
    identifier = _dco_id(await get_dco_user(request))
    package = await _find_token_package(payload.plan_id)
    if not package:
        raise HTTPException(status_code=400, detail="Invalid or unavailable token package")
    now = _now()
    # One open purchase per package: opening the dialog again continues the purchase already
    # started instead of leaving a second, abandoned intent on the administrators' register.
    async for existing in payment_intents_collection.find({"$and": [
            {"dco_id": identifier, "plan_id": package["key"]}, _payment_lifecycle.abandonable_filter()]}).sort("created_at", -1).limit(5):
        if _payment_lifecycle.can_resume(existing, now) and float(existing.get("amount") or 0) == float(package.get("price") or 0):
            return JSONResponse(_serialize({
                "success": True, "intent_id": str(existing["_id"]), "intentId": str(existing["_id"]),
                "reference": existing.get("reference"), "status": "intent_created", "resumed": True,
                "plan": package, "bank_details": BANK_TRANSFER_DETAILS,
            }))
    reference = f"TKN-{MongoSerializer.now_utc().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}"
    record = {
        "dco_id": identifier,
        # The same identity and payment fields every other role's intent carries, so the
        # administrators' register can review, approve and credit an officer's purchase.
        "user_id": identifier, "unique_id": identifier, "role": "dco", "public_id_field": "dco_id",
        "user_type": "dco",
        "payment_type": "TOKEN_PURCHASE", "paymentType": "TOKEN_PURCHASE",
        "method": "bank_transfer",
        "plan_id": package["key"],
        "plan": package,
        "amount": float(package.get("price") or 0),
        "tokens": int(package.get("tokens") or 0) + int(package.get("bonus_tokens") or 0),
        "reference": reference, "tx_ref": reference,
        "status": "intent_created",
        "created_at": now,
        "updated_at": now,
        "expires_at": now + _payment_lifecycle.bank_ttl(),
    }
    result = await payment_intents_collection.insert_one(record)
    record["_id"] = result.inserted_id
    await _payment_lifecycle.announce_started(record)
    return JSONResponse(_serialize({
        "success": True,
        "intent_id": str(result.inserted_id),
        "intentId": str(result.inserted_id),
        "reference": reference,
        "status": "intent_created",
        "plan": package,
        "bank_details": BANK_TRANSFER_DETAILS,
    }))


@router.post("/api/dco/token-purchase")
async def dco_token_purchase(
    request: Request,
    proof: UploadFile = File(...),
    plan_id: str = Form(...),
    tx_ref: str = Form(...),
    role: str = Form("DCO"),
    intent_id: Optional[str] = Form(None),
):
    identifier = _dco_id(await get_dco_user(request))
    tx_ref = str(tx_ref or "").strip()
    plan_id = str(plan_id or "").strip()
    if not tx_ref:
        raise HTTPException(status_code=400, detail="Transfer reference is required")
    package = await _find_token_package(plan_id)
    if not package:
        raise HTTPException(status_code=400, detail="Invalid or unavailable token package")

    filename = (proof.filename or "").lower()
    content_type = str(proof.content_type or "").lower()
    allowed_types = {"image/jpeg", "image/png", "application/pdf"}
    if content_type not in allowed_types and not filename.endswith((".jpg", ".jpeg", ".png", ".pdf")):
        raise HTTPException(status_code=400, detail="Only JPG, PNG and PDF payment proofs are allowed")

    content = await proof.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty payment proof")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Payment proof must not exceed 10 MB")

    if upload_to_cloudinary is None:
        raise HTTPException(status_code=503, detail="File storage is not configured")
    proof_url = await upload_to_cloudinary(
        content,
        filename=proof.filename or "payment-proof",
        user_type="dco",
        file_category="payment-proofs",
    )

    now = _now()
    existing = None
    if intent_id and ObjectId.is_valid(intent_id):
        existing = await payment_intents_collection.find_one(
            {"_id": ObjectId(intent_id), "dco_id": identifier}
        )

    if existing:
        if str(existing.get("plan_id") or "") != str(package.get("key") or ""):
            raise HTTPException(status_code=400, detail="The payment intent does not match the selected token package")
        if str(existing.get("status") or "").lower() in {"approved", "paid", "completed", "success"}:
            raise HTTPException(status_code=409, detail="This payment intent has already been processed")
        if _payment_lifecycle.stage_of(existing) != "awaiting_payment":
            raise HTTPException(status_code=409, detail="A receipt has already been submitted for this purchase")
        # The intent belongs to the authenticated DCO. Preserve its generated
        # reference when the wizard supplies the same reference, but store the
        # actual transfer reference for reconciliation.
        await payment_intents_collection.update_one(
            {"_id": existing["_id"]},
            {"$set": {
                "plan_id": package["key"],
                "plan": package,
                "amount": float(package.get("price") or 0),
                "tokens": int(package.get("tokens") or 0) + int(package.get("bonus_tokens") or 0),
                "reference": tx_ref.strip(),
                "intent_reference": existing.get("intent_reference") or existing.get("reference"),
                "tx_ref": existing.get("tx_ref") or existing.get("reference"),
                "transfer_reference": tx_ref.strip(),
                "user_id": identifier, "unique_id": identifier, "role": "dco", "user_type": "dco",
                "payment_type": "TOKEN_PURCHASE", "method": "bank_transfer",
                "proof_url": proof_url, "receipt_url": proof_url,
                "status": "pending_review",
                "submitted_at": now, "uploaded_at": now,
                "updated_at": now,
            }},
        )
        # A receipt is on file: no longer "not completed", and exempt from automatic ageing.
        await _payment_lifecycle.clear_open_notice(existing)
        intent_identifier = str(existing["_id"])
    else:
        # Backwards-compatible direct submission path.
        record = {
            "dco_id": identifier,
            "user_id": identifier, "unique_id": identifier, "role": "dco", "public_id_field": "dco_id",
            "user_type": "dco",
            "payment_type": "TOKEN_PURCHASE", "paymentType": "TOKEN_PURCHASE", "method": "bank_transfer",
            "plan_id": package["key"],
            "plan": package,
            "amount": float(package.get("price") or 0),
            "tokens": int(package.get("tokens") or 0) + int(package.get("bonus_tokens") or 0),
            "reference": tx_ref.strip(),
            "tx_ref": f"TKN-{MongoSerializer.now_utc().strftime('%Y%m%d%H%M%S')}-{uuid.uuid4().hex[:6].upper()}",
            "transfer_reference": tx_ref.strip(),
            "proof_url": proof_url, "receipt_url": proof_url,
            "status": "pending_review",
            "submitted_at": now, "uploaded_at": now,
            "created_at": now,
            "updated_at": now,
        }
        result = await payment_intents_collection.insert_one(record)
        intent_identifier = str(result.inserted_id)

    return JSONResponse({
        "success": True,
        "intent_id": intent_identifier,
        "intentId": intent_identifier,
        "status": "pending_review",
        "tx_ref": tx_ref.strip(),
        "reference": tx_ref.strip(),
    })



@router.get("/api/dco/token-packages")
async def dco_token_packages(request: Request):
    await get_dco_user(request)
    return JSONResponse({"packages": await _token_packages()})


@router.get("/api/dco/token-purchases/{purchase_id}")
async def dco_token_purchase_detail(purchase_id: str, request: Request):
    identifier = _dco_id(await get_dco_user(request))
    query: Dict[str, Any] = {"dco_id": identifier}
    if ObjectId.is_valid(purchase_id):
        query["_id"] = ObjectId(purchase_id)
    else:
        query["reference"] = purchase_id
    row = await payment_intents_collection.find_one(query)
    if not row:
        raise HTTPException(status_code=404, detail="Token purchase not found")
    return JSONResponse({"purchase": _serialize(row)})


@router.get("/api/dco/{id}/token-wallet")
async def dco_token_wallet(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    wallet = await _token_wallet_document(id)
    safe_wallet = {
        "balance": int(wallet.get("balance", 0)),
        "available_tokens": int(wallet.get("balance", 0)),
        "expiry_date": _serialize(wallet.get("expiry_date")) or "",
        "used_this_month": int(wallet.get("used_this_month") or wallet.get("used_tokens_this_month") or wallet.get("used") or 0),
        "pending_tokens": int(wallet.get("pending_tokens") or wallet.get("pending_credit") or wallet.get("pending") or 0),
        "purchased_tokens": int(wallet.get("purchased_tokens") or wallet.get("tokens_purchased") or wallet.get("purchased") or 0),
        "transactions": wallet.get("transactions") if isinstance(wallet.get("transactions"), list) else [],
        "status": wallet.get("status") or "active",
        "last_transaction_at": wallet.get("last_transaction_at") or wallet.get("lastTransactionAt"),
    }
    return JSONResponse({"wallet": _serialize(safe_wallet), **_serialize(safe_wallet)})


@router.get("/api/dco/{id}/token-transactions")
async def dco_token_transactions(
    id: str,
    request: Request,
    page: int = 1,
    limit: int = 10,
    search: str = "",
    type: str = "",
):
    user = await get_current_user(request)
    _authorize(user, id)
    page = max(1, page)
    limit = min(100, max(1, limit))
    rows = await payment_intents_collection.find({"dco_id": id}).sort("created_at", -1).limit(2000).to_list(length=2000)
    wallet = await _token_wallet_document(id)
    txs: List[Dict[str, Any]] = []
    for row in rows:
        item = _serialize(row)
        status = str(item.get("status") or "pending").lower()
        requested = int(item.get("tokens") or 0)
        txs.append({
            "id": item.get("_id"),
            "reference": item.get("reference") or item.get("tx_ref"),
            "date": item.get("created_at"),
            "activity": "Token Purchase",
            "type": "purchase",
            "tokens": requested if status in {"approved", "completed", "paid", "success"} else 0,
            "requested_tokens": requested,
            "status": status,
            "amount": item.get("amount", 0),
            "plan_id": item.get("plan_id"),
        })
    native = wallet.get("transactions")
    if isinstance(native, list):
        for item in native:
            if isinstance(item, dict):
                txs.append(_serialize(item))
    q = search.strip().lower()
    if q:
        txs = [x for x in txs if q in str(x).lower()]
    if type:
        type_l = type.lower()
        txs = [x for x in txs if str(x.get("type") or "").lower() == type_l]
    total = len(txs)
    start = (page - 1) * limit
    return JSONResponse({
        "items": txs[start:start + limit],
        "transactions": txs[start:start + limit],
        "page": page,
        "limit": limit,
        "total": total,
        "totalPages": max(1, (total + limit - 1) // limit),
    })


@router.get("/api/dco/{id}/earnings/summary")
async def dco_earnings_summary(id: str, request: Request, range: str = "month"):
    user = await get_current_user(request)
    _authorize(user, id)
    snap = await _earnings_snapshot(id)
    return JSONResponse({
        "range": range,
        "total_earnings": snap["total_earnings"],
        "total_earned": snap["total_earned"],
        "paid_amount": snap["paid_amount"],
        "pending_amount": snap["pending_amount"],
        "available_amount": snap["available_amount"],
        "activity_count": len(snap["activities"]),
    })


@router.get("/api/dco/{id}/earnings/activities")
async def dco_earnings_activities(id: str, request: Request, range: str = "month"):
    user = await get_current_user(request)
    _authorize(user, id)
    snap = await _earnings_snapshot(id)
    return JSONResponse({"range": range, "activities": snap["activities"]})


@router.get("/api/dco/{id}/earnings/rates")
async def dco_earnings_rates(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    snap = await _earnings_snapshot(id)
    return JSONResponse({"tier": snap["tier"], "rates": snap["rates"]})


@router.get("/api/dco/{id}/payout-requests/{payout_id}")
async def dco_payout_detail(id: str, payout_id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    query: Dict[str, Any] = {"dco_id": id}
    if ObjectId.is_valid(payout_id):
        query["_id"] = ObjectId(payout_id)
    else:
        query["reference"] = payout_id
    row = await _database["dco_payout_requests"].find_one(query)
    if not row:
        raise HTTPException(status_code=404, detail="Payout request not found")
    return JSONResponse({"request": _serialize(row), "payout": _serialize(row)})


@router.get("/api/dco/{id}/submissions")
async def dco_submissions(
    id: str,
    request: Request,
    page: int = 1,
    limit: int = 20,
    status: str = "",
    entity: str = "",
    search: str = "",
):
    user = await get_current_user(request)
    _authorize(user, id)
    page = max(1, page)
    limit = min(100, max(1, limit))
    serialized = await _work_rows(id)
    if status:
        serialized = [row for row in serialized if row["status"] == status.lower()]
    if entity:
        serialized = [row for row in serialized if row.get("entity_type") == entity.lower()]
    q = search.strip().lower()
    if q:
        serialized = [row for row in serialized if q in str(row).lower()]
    total = len(serialized)
    start = (page - 1) * limit
    items = serialized[start:start + limit]
    return JSONResponse({
        "submissions": items,
        "items": items,
        "page": page,
        "limit": limit,
        "total": total,
        "totalPages": max(1, (total + limit - 1) // limit),
    })


@router.get("/api/dco/{id}/submissions/summary")
async def dco_submission_summary(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    rows = await _work_rows(id, 5000)
    total = len(rows)
    approved = sum(1 for r in rows if str(r.get("status") or "").lower() in {"approved", "verified", "completed", "paid"})
    rejected = sum(1 for r in rows if str(r.get("status") or "").lower() in {"rejected", "declined"})
    action = sum(1 for r in rows if str(r.get("status") or "").lower() in {"resubmit_required", "needs_action", "rejected", "revision_required"})
    pending = sum(1 for r in rows if str(r.get("status") or "").lower() in {"submitted", "pending", "under_review", "pending_approval"})
    saved = sum(1 for r in rows if r.get("saved_directly") is True or str(r.get("status") or "").lower() == "saved")
    return JSONResponse({
        "total": total,
        "approved": approved,
        "rejected": rejected,
        "needs_action": action,
        "resubmit_required": action,
        "pending": pending,
        "saved_directly": saved,
        "approval_rate": round((approved / total) * 100, 1) if total else 0,
    })


@router.get("/api/dco/{id}/submissions/{submission_id}")
async def dco_submission_detail(id: str, submission_id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    clauses: List[Dict[str, Any]] = [{"submission_id": submission_id}, {"id": submission_id}]
    if ObjectId.is_valid(submission_id):
        clauses.append({"_id": ObjectId(submission_id)})
    row = await player_stats_collection.find_one({"$and": [{"dco_id": id}, {"$or": clauses}]})
    if not row:
        row = next((r for r in await _work_rows(id) if str(r.get("_id")) == submission_id), None)
    if not row:
        raise HTTPException(status_code=404, detail="Submission not found")
    return JSONResponse({"submission": _serialize(row)})


@router.get("/api/dco/{id}/earnings")
async def dco_earnings(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    snap = await _earnings_snapshot(id)
    return JSONResponse({
        "pending_amount": snap["pending_amount"], "paid_amount": snap["paid_amount"],
        "total_earnings": snap["total_earnings"], "available_amount": snap["available_amount"],
        "activities": snap["activities"], "rates": snap["rates"], "tier": snap["tier"],
    })


@router.get("/api/dco/{id}/payout-requests")
async def dco_payout_requests(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    rows = await _database["dco_payout_requests"].find({"dco_id": id}).sort("created_at", -1).limit(100).to_list(length=100)
    return JSONResponse({"requests": _serialize(rows)})


@router.post("/api/dco/{id}/payout-requests")
async def create_dco_payout_request(id: str, request: Request, payload: PayoutRequest):
    user = await get_current_user(request)
    _authorize(user, id)
    if payload.amount <= 0:
        raise HTTPException(status_code=400, detail="A positive amount is required")

    # Idempotency protects against double-clicks/retries from the finance UI.
    idem = (payload.idempotency_key or request.headers.get("Idempotency-Key") or "").strip()
    payout_col = _database["dco_payout_requests"]
    if idem:
        existing = await payout_col.find_one({"dco_id": id, "idempotency_key": idem})
        if existing:
            return JSONResponse({
                "success": True,
                "request_id": str(existing.get("_id")),
                "reference": existing.get("reference"),
                "status": existing.get("status", "pending"),
                "idempotent_replay": True,
            })

    # Recalculate the amount server-side from authoritative submission records.
    snap = await _earnings_snapshot(id)
    available = float(snap.get("available_amount") or 0)
    if payload.amount > available:
        raise HTTPException(
            status_code=400,
            detail=f"Payout amount exceeds the currently available balance ({available:.2f})",
        )

    dco = await _get_dco(id)
    bank_name = payload.bank_name or dco.get("bank_name", "")
    account_number = payload.account_number or dco.get("account_number", "")
    account_name = payload.account_name or dco.get("account_name", "")
    if not account_number:
        raise HTTPException(status_code=400, detail="Withdrawal account is not configured")

    now = _now()
    reference = f"DCO-PAY-{uuid.uuid4().hex[:8].upper()}"
    record = {
        "dco_id": id,
        "dco_name": dco.get("full_name") or dco.get("name", ""),
        "amount": float(payload.amount),
        "bank_name": bank_name,
        "account_number": account_number,
        "account_name": account_name,
        "reference": reference,
        "status": "pending",
        "created_at": now,
        "updated_at": now,
    }
    if idem:
        record["idempotency_key"] = idem

    result = await payout_col.insert_one(record)
    return JSONResponse({
        "success": True,
        "request_id": str(result.inserted_id),
        "reference": reference,
        "status": "pending",
    })


@router.get("/api/dco/{id}/withdrawal-account")
async def dco_withdrawal_account(id: str, request: Request):
    user = await get_current_user(request)
    _authorize(user, id)
    dco = await _get_dco(id)
    return JSONResponse(
        {
            "bank_name": dco.get("bank_name", ""),
            "account_number": dco.get("account_number", ""),
            "account_name": dco.get("account_name", ""),
            "bank_code": dco.get("bank_code", ""),
        }
    )


class WithdrawalAccountUpdate(BaseModel):
    bank_name: str = Field(min_length=2, max_length=120)
    account_number: str = Field(min_length=6, max_length=34)
    account_name: str = Field(min_length=2, max_length=120)


@router.patch("/api/dco/{id}/withdrawal-account")
async def update_dco_withdrawal_account(id: str, request: Request, body: WithdrawalAccountUpdate):
    """The officer's own bank account for payouts."""
    _authorize(await get_current_user(request), id)
    account = {key: value.strip() for key, value in body.dict().items()}
    if not account["account_number"].replace(" ", "").isalnum():
        raise HTTPException(status_code=422, detail="Enter a valid account number")
    if min(len(account["bank_name"]), len(account["account_name"])) < 2:
        raise HTTPException(status_code=422, detail="Enter the bank name and the account name")
    dco = await _get_dco(id)
    # A code saved for another bank must not travel with the new account.
    cleared = {"bank_code": ""} if account["bank_name"] != dco.get("bank_name", "") else {}
    await dco_collection.update_one({"_id": dco["_id"]}, {"$set": {**account, **cleared, "updated_at": _now()}})
    return JSONResponse({"message": "Bank account saved", **account})


async def _dco_aliases(identifier: str) -> List[str]:
    dco = await _get_dco(identifier)
    return list({str(dco[k]) for k in ("dco_id", "data_scout_id", "user_id", "_id") if dco.get(k)})


@router.get("/api/dco/{id}/subscription")
async def dco_subscription(id: str, request: Request):
    _authorize(await get_current_user(request), id)
    row = await _database["subscriptions"].find_one({"user_id": {"$in": await _dco_aliases(id)}}, sort=[("created_at", -1)])
    return JSONResponse(_serialize(row) if row else {"subscription_status": "NOT_REQUIRED"})


@router.get("/api/dco/{id}/subscription/history")
async def dco_subscription_history(id: str, request: Request):
    _authorize(await get_current_user(request), id)
    ids = await _dco_aliases(id)
    rows = await _database["subscriptions"].find({"user_id": {"$in": ids}}).to_list(length=100)
    known = {row.get("reference") for row in rows}
    intents = await _database["payment_intents"].find(
        {"user_id": {"$in": ids}, "paymentType": "SUBSCRIPTION",
         "status": {"$in": ["approved", "completed", "pending"]}}).to_list(length=100)
    rows += [row for row in intents if row.get("reference") not in known]
    rows.sort(key=lambda row: str(row.get("created_at") or row.get("date") or ""), reverse=True)
    return JSONResponse(_serialize(rows))


@router.get("/api/dco/support/tickets")
async def support_tickets(request: Request, userId: Optional[str] = None):
    user = await get_current_user(request)
    identifier = userId or _dco_id(user)
    rows = await support_tickets_collection.find(
        {"$or": [{"user_id": identifier}, {"dco_id": identifier}, {"unique_id": identifier}]}
    ).sort("created_at", -1).limit(100).to_list(length=100)
    return JSONResponse({"tickets": _serialize(rows)})


@router.post("/api/dco/support/tickets")
async def create_support_ticket(request: Request, payload: SupportTicketRequest):
    user = await get_current_user(request)
    identifier = _dco_id(user)
    now = _now()
    record = {
        "ticket_id": f"TICK-{uuid.uuid4().hex[:8].upper()}",
        "user_id": payload.user_id or identifier,
        "user_name": payload.user_name or user.get("full_name") or user.get("name", ""),
        "role": payload.role or "dco",
        "reason": payload.reason or "",
        "message": payload.message or "",
        "status": "open",
        "created_at": now,
        "updated_at": now,
    }
    result = await support_tickets_collection.insert_one(record)
    try:
        await _database["notifications"].insert_one({
            "user_id": "admin", "unique_id": "admin", "user_type": "admin", "title": "New Support Ticket",
            "message": f"An officer opened ticket {record['ticket_id']}: {record['reason']}", "type": "support_ticket",
            "ticket_id": record["ticket_id"], "read": False, "created_at": _now()})
    except Exception as exc:
        if logger:
            logger.warning("Support ticket notification failed %s: %s", record["ticket_id"], exc)
    return JSONResponse({"success": True, "ticket_id": record["ticket_id"], "_id": str(result.inserted_id), "status": "open"})


@router.get("/api/dco/support/chat/{tid}")
async def support_chat(tid: str, request: Request):
    await get_current_user(request)
    query: Dict[str, Any] = {"ticket_id": tid}
    if ObjectId.is_valid(tid):
        query = {"$or": [{"ticket_id": tid}, {"_id": ObjectId(tid)}]}
    rows = await support_messages_collection.find(query).sort("created_at", 1).limit(500).to_list(length=500)
    return JSONResponse({"messages": _serialize(rows)})


@router.post("/api/dco/support/chat/{tid}")
async def create_support_message(tid: str, request: Request, payload: SupportMessageRequest):
    user = await get_current_user(request)
    message = (payload.message or payload.text or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="message is required")
    record = {
        "ticket_id": tid,
        "sender": payload.sender or "user",
        "sender_id": _dco_id(user),
        "message": message,
        "created_at": _now(),
    }
    result = await support_messages_collection.insert_one(record)
    return JSONResponse({"success": True, "_id": str(result.inserted_id), **_serialize(record)})
# SECTION END: Bio & achievements update (players and clubs)

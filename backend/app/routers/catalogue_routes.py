"""
catalogue_routes.py
===================
The platform's two shared catalogues — competitions and player / club levels —
with one canonical identity per entry.

Why
---
Every dashboard used to keep its own list of levels and let people type a
competition's name freely, so "NPFL", "N.P.F.L." and "npfl " became three
competitions.  Here each entry has

* ``canonical_key``  the name with case, accents, punctuation and filler
                     words removed ("the n.p.f.l." → "npfl"), and
* ``canonical_id``   derived from that key (``CMP-…`` / ``LVL-…``), so the
                     same name always resolves to the same ID.

Creating an entry whose key already exists is refused (HTTP 409) and the
existing entry is returned; a name that is only *similar* to an existing one
is refused until the creator confirms it is a different entry.

Who may do what
---------------
* Competitions are created by the Communications Officer when a competition
  is registered (``/api/co/competitions``) and by the admin.
* Levels are created by the admin only.
* Only the admin can delete an entry of either catalogue.
* Everyone reads them (``/api/catalogue/…``): every competition and level
  field in the dashboards and on the registration page is a search over
  these two lists.

Levels and pricing
------------------
Prices are stored per pricing tier (pricing_module.CANONICAL_LEVELS).  Every
level names the tier it is charged at (``pricing_level``), and is registered
as an alias of that tier, so prices, token costs and ID prefixes keep working
for levels the admin adds later.

    import catalogue_routes as _catalogue
    _catalogue.setup(globals())
    app.include_router(_catalogue.router)
    await _catalogue.ensure_catalogue()        # at start-up
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import difflib
import hashlib
import re
import time
import unicodedata
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

router = APIRouter(tags=["catalogue"])

competitions_collection = None
levels_collection = None
players_collection = None
clubs_collection = None
matches_collection = None
stats_requests_collection = None
get_admin_user = None
logger = None
_pricing = None
_level_lists: List[List[str]] = []          # lists owned by other modules, refreshed in place

SIMILARITY_THRESHOLD = 0.86
_FILLER = {"the", "of", "de", "la", "le"}
_LEVEL_USES = ("player", "club")
_COMPETITION_STATUSES = ("Draft", "Published", "Ongoing", "Completed", "Cancelled")

#: Level cards in display order, refreshed whenever the catalogue changes (used by synchronous callers).
_level_cache: List[Dict[str, Any]] = []
_level_cache_at: float = 0.0
#: Another server process may have changed the catalogue: the cache is re-read at most this often.
LEVEL_CACHE_SECONDS = 30.0


def setup(main_globals: Dict[str, Any]) -> None:
    global competitions_collection, levels_collection, players_collection, clubs_collection
    global matches_collection, stats_requests_collection, get_admin_user, logger, _pricing
    database = main_globals["database"]
    competitions_collection = main_globals.get("competitions_collection")
    if competitions_collection is None:
        competitions_collection = database["competitions"]
    levels_collection = database["level_catalogue"]
    players_collection = main_globals.get("players_collection")
    clubs_collection = main_globals.get("clubs_collection")
    matches_collection = main_globals.get("matches_collection")
    if matches_collection is None:
        matches_collection = database["matches"]
    stats_requests_collection = main_globals.get("stats_requests_collection")
    get_admin_user = main_globals.get("get_admin_user")
    logger = main_globals.get("logger")
    from services import pricing_module
    _pricing = pricing_module
    _level_lists.clear()
    if isinstance(main_globals.get("PLAYER_LEVELS_CONFIG"), list):
        _level_lists.append(main_globals["PLAYER_LEVELS_CONFIG"])
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Canonical identity
# ==============================================================================

def canonical_key(name: Any) -> str:
    text = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode("ascii").lower()
    text = text.replace("&", " and ")
    text = re.sub(r"(?<=\b[a-z])\.(?=[a-z]\b|\s|$)", "", text)      # n.p.f.l. → npfl
    tokens = [token for token in re.sub(r"[^a-z0-9]+", " ", text).split() if token not in _FILLER]
    return " ".join(tokens)


def canonical_id(prefix: str, key: str) -> str:
    return f"{prefix}-{hashlib.sha1(key.encode('utf-8')).hexdigest()[:10].upper()}"


def clean_name(name: Any, limit: int = 140) -> str:
    return " ".join(str(name or "").split())[:limit]


def _similar(key: str, other: str) -> bool:
    if not key or not other or key == other:
        return False
    if sorted(key.split()) == sorted(other.split()):
        return True
    if key.replace(" ", "") == other.replace(" ", ""):
        return True
    return difflib.SequenceMatcher(None, key, other).ratio() >= SIMILARITY_THRESHOLD


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: Any) -> Any:
    return value.isoformat() if isinstance(value, datetime) else value


async def _admin(request: Request) -> dict:
    if get_admin_user is None:
        raise HTTPException(status_code=503, detail="Service temporarily unavailable")
    return await get_admin_user(request)


def _actor(user: dict) -> str:
    return str(user.get("user_id") or user.get("sub") or user.get("unique_id") or user.get("email") or "admin")


def _oid(value: str) -> Optional[ObjectId]:
    try:
        return ObjectId(str(value))
    except Exception:
        return None


def _id_filter(entry_id: str) -> Dict[str, Any]:
    clauses: List[Dict[str, Any]] = [{"canonical_id": entry_id}, {"id": entry_id}]
    oid = _oid(entry_id)
    if oid is not None:
        clauses.append({"_id": oid})
    return {"$or": clauses}
# SECTION END: Canonical identity


# ==============================================================================
# SECTION START: Competitions
# ==============================================================================

def competition_card(doc: Dict[str, Any]) -> Dict[str, Any]:
    """What a competition picker shows, and nothing private."""
    place = ", ".join(str(part) for part in (doc.get("city"), doc.get("state") or doc.get("region"), doc.get("country")) if part)
    return {
        "id": doc.get("canonical_id") or str(doc.get("_id")),
        "canonical_id": doc.get("canonical_id") or "",
        "record_id": str(doc.get("_id")),
        "name": doc.get("name") or "",
        "category": doc.get("category") or "",
        "age_group": doc.get("ageGroup") or doc.get("age_group") or "",
        "status": doc.get("status") or "",
        "country": doc.get("country") or "", "state": doc.get("state") or doc.get("region") or "",
        "city": doc.get("city") or "", "place": place,
        "start_date": doc.get("startDate") or doc.get("start_date") or "",
        "end_date": doc.get("endDate") or doc.get("end_date") or "",
        "organiser": doc.get("organiserName") or "",
        "source": doc.get("catalogue_source") or "communications_officer",
        "created_at": _iso(doc.get("created_at")), "updated_at": _iso(doc.get("updated_at")),
    }


async def find_competition_duplicates(name: str, exclude_id: Any = None) -> Dict[str, Any]:
    """{"exact": card | None, "similar": [cards]} for a proposed competition name."""
    key = canonical_key(name)
    exact, similar = None, []
    if not key:
        return {"exact": None, "similar": [], "canonical_key": key}
    docs = await competitions_collection.find(
        {}, {"name": 1, "canonical_key": 1, "canonical_id": 1, "category": 1, "ageGroup": 1, "status": 1, "country": 1,
             "state": 1, "region": 1, "city": 1, "startDate": 1, "endDate": 1, "organiserName": 1, "duplicate_of": 1,
             "catalogue_source": 1, "created_at": 1, "updated_at": 1}
    ).to_list(length=20000)
    for doc in docs:
        if exclude_id is not None and str(doc.get("_id")) == str(exclude_id):
            continue
        if doc.get("duplicate_of"):
            continue
        other = doc.get("canonical_key") or canonical_key(doc.get("name"))
        if other == key:
            exact = exact or competition_card(doc)
        elif _similar(key, other):
            similar.append(competition_card(doc))
    return {"exact": exact, "similar": similar[:8], "canonical_key": key}


async def competition_identity(name: str, *, exclude_id: Any = None, confirm_distinct: bool = False) -> Dict[str, str]:
    """Canonical fields for a competition being created or renamed; raises 409 on a duplicate."""
    name = clean_name(name)
    key = canonical_key(name)
    if len(key) < 2:
        raise HTTPException(status_code=422, detail="Enter the competition's name.")
    found = await find_competition_duplicates(name, exclude_id)
    if found["exact"]:
        raise HTTPException(status_code=409, detail={
            "code": "duplicate", "existing": found["exact"],
            "message": f"“{found['exact']['name']}” is already registered ({found['exact']['canonical_id']}). Use the existing competition instead of creating it again.",
        })
    if found["similar"] and not confirm_distinct:
        names = ", ".join(f"“{item['name']}”" for item in found["similar"][:3])
        raise HTTPException(status_code=409, detail={
            "code": "similar", "similar": found["similar"],
            "message": f"This looks like a competition that already exists: {names}. Confirm that it is a different competition to continue.",
        })
    return {"name": name, "canonical_key": key, "canonical_unique": key, "canonical_id": canonical_id("CMP", key)}


async def resolve_competition(value: Any) -> Optional[Dict[str, Any]]:
    """The catalogue entry behind a canonical ID or a name, or None."""
    text = clean_name(value)
    if not text or competitions_collection is None:
        return None
    doc = await competitions_collection.find_one(_id_filter(text))
    if doc is None:
        key = canonical_key(text)
        doc = await competitions_collection.find_one({"canonical_unique": key}) if key else None
    return competition_card(doc) if doc else None


async def competition_fields(name: Any = None, competition_id: Any = None, *, required: bool = False) -> Dict[str, Any]:
    """Fields to store on a match or stats request: the catalogue's name and canonical ID.

    A blank value is allowed unless ``required``; a value that is not in the
    catalogue is refused, so free-typed competitions can no longer be created.
    """
    wanted = clean_name(competition_id) or clean_name(name)
    if not wanted:
        if required:
            raise HTTPException(status_code=422, detail="Choose the competition from the list.")
        return {}
    entry = await resolve_competition(clean_name(competition_id)) if competition_id else None
    entry = entry or await resolve_competition(clean_name(name))
    if entry is None:
        raise HTTPException(status_code=422, detail=(
            f"“{clean_name(name) or wanted}” is not a registered competition. Choose one from the list; "
            "new competitions are registered by the Communications Officer or the admin."))
    return {"competition": entry["name"], "competition_id": entry["canonical_id"]}


@router.get("/api/catalogue/competitions")
async def list_competitions(q: str = "", limit: int = 20, status: str = ""):
    """Search the competitions catalogue (names and public details only)."""
    limit = max(1, min(int(limit), 50))
    query: Dict[str, Any] = {"duplicate_of": {"$exists": False}}
    text = clean_name(q, 80)
    if text:
        pattern = re.escape(text)
        key_pattern = re.escape(canonical_key(text)) or pattern
        query["$or"] = [{"name": {"$regex": pattern, "$options": "i"}}, {"canonical_key": {"$regex": key_pattern}},
                        {"canonical_id": {"$regex": f"^{pattern}", "$options": "i"}},
                        {"category": {"$regex": pattern, "$options": "i"}}, {"state": {"$regex": pattern, "$options": "i"}},
                        {"country": {"$regex": pattern, "$options": "i"}}]
    if status:
        query["status"] = status
    docs = await competitions_collection.find(query).sort("name", 1).limit(limit).to_list(length=limit)
    total = await competitions_collection.count_documents({"duplicate_of": {"$exists": False}})
    return {"competitions": [competition_card(doc) for doc in docs], "total": total}


class CompetitionBody(BaseModel):
    name: str
    category: Optional[str] = ""
    ageGroup: Optional[str] = ""
    status: Optional[str] = "Draft"
    country: Optional[str] = ""
    state: Optional[str] = ""
    city: Optional[str] = ""
    startDate: Optional[str] = ""
    endDate: Optional[str] = ""
    organiserName: Optional[str] = ""
    description: Optional[str] = ""
    confirm_distinct: Optional[bool] = False


def _competition_values(body: CompetitionBody) -> Dict[str, Any]:
    status = body.status if body.status in _COMPETITION_STATUSES else "Draft"
    return {
        "category": clean_name(body.category, 80), "ageGroup": clean_name(body.ageGroup, 40), "status": status,
        "country": clean_name(body.country, 80), "state": clean_name(body.state, 80), "region": clean_name(body.state, 80),
        "city": clean_name(body.city, 80), "startDate": clean_name(body.startDate, 20), "endDate": clean_name(body.endDate, 20),
        "organiserName": clean_name(body.organiserName, 120), "description": str(body.description or "").strip()[:2000],
    }


async def _competition_usage(card: Dict[str, Any]) -> int:
    used = 0
    name = f"^{re.escape(card['name'])}$"
    for collection in (matches_collection, stats_requests_collection):
        if collection is not None:
            used += await collection.count_documents({"$or": [
                {"competition_id": card["canonical_id"]}, {"competition": {"$regex": name, "$options": "i"}}]})
    return used


@router.get("/api/admin/catalogue/competitions")
async def admin_list_competitions(request: Request, q: str = ""):
    await _admin(request)
    query: Dict[str, Any] = {}
    text = clean_name(q, 80)
    if text:
        query["$or"] = [{"name": {"$regex": re.escape(text), "$options": "i"}},
                        {"canonical_id": {"$regex": re.escape(text), "$options": "i"}}]
    docs = await competitions_collection.find(query).sort("name", 1).limit(1000).to_list(length=1000)
    rows = []
    for doc in docs:
        card = competition_card(doc)
        card["duplicate_of"] = doc.get("duplicate_of") or ""
        card["registrations"] = int(doc.get("registration_count") or doc.get("registeredTeams") or 0)
        card["description"] = doc.get("description") or ""
        rows.append(card)
    return {"competitions": rows, "statuses": list(_COMPETITION_STATUSES)}


@router.post("/api/admin/catalogue/competitions")
async def admin_create_competition(request: Request, body: CompetitionBody):
    user = await _admin(request)
    identity = await competition_identity(body.name, confirm_distinct=bool(body.confirm_distinct))
    now = _now()
    doc = {
        **identity, **_competition_values(body),
        "participants": 0, "maxTeams": 0, "registeredTeams": 0, "registration_count": 0, "maxBookingSlots": 0,
        "bookedTeams": 0, "reservedTeams": 0, "registration_fee": 0, "customFields": [], "custom_fields": [],
        "eligibleTypes": "Both", "eligibleClubs": "All",
        "catalogue_source": "admin", "created_by": _actor(user), "created_at": now, "updated_at": now,
    }
    try:
        result = await competitions_collection.insert_one(doc)
    except DuplicateKeyError:
        found = await find_competition_duplicates(body.name)
        raise HTTPException(status_code=409, detail={"code": "duplicate", "existing": found["exact"],
                                                     "message": "This competition is already registered."})
    doc["_id"] = result.inserted_id
    return {"created": True, "competition": competition_card(doc)}


@router.put("/api/admin/catalogue/competitions/{entry_id}")
async def admin_update_competition(entry_id: str, request: Request, body: CompetitionBody):
    user = await _admin(request)
    doc = await competitions_collection.find_one(_id_filter(entry_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Competition not found.")
    update: Dict[str, Any] = {**_competition_values(body), "updated_at": _now(), "last_edited_by": _actor(user)}
    if canonical_key(body.name) != (doc.get("canonical_key") or canonical_key(doc.get("name"))):
        update.update(await competition_identity(body.name, exclude_id=doc["_id"], confirm_distinct=bool(body.confirm_distinct)))
    else:
        update["name"] = clean_name(body.name)
    try:
        await competitions_collection.update_one({"_id": doc["_id"]}, {"$set": update, "$unset": {"duplicate_of": ""}})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail={"code": "duplicate", "message": "Another competition already has this name."})
    return {"updated": True, "competition": competition_card({**doc, **update})}


@router.delete("/api/admin/catalogue/competitions/{entry_id}")
async def admin_delete_competition(entry_id: str, request: Request, force: bool = False):
    """Only the admin can delete a competition. One that is in use needs `force=true`."""
    await _admin(request)
    doc = await competitions_collection.find_one(_id_filter(entry_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Competition not found.")
    card = competition_card(doc)
    used = await _competition_usage(card) if not doc.get("duplicate_of") else 0
    registrations = int(doc.get("registration_count") or doc.get("registeredTeams") or 0)
    if (used or registrations) and not force:
        raise HTTPException(status_code=409, detail={
            "code": "in_use", "matches": used, "registrations": registrations,
            "message": f"“{card['name']}” is used by {used} match or stats record(s) and has {registrations} registration(s). "
                       "Those records keep the competition's name; delete it anyway?",
        })
    await competitions_collection.delete_one({"_id": doc["_id"]})
    if logger:
        logger.info("[catalogue] competition %s deleted by admin", card["canonical_id"] or card["record_id"])
    return {"deleted": True, "id": entry_id}
# SECTION END: Competitions


# ==============================================================================
# SECTION START: Levels
# ==============================================================================

def level_card(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": doc.get("canonical_id") or str(doc.get("_id")),
        "canonical_id": doc.get("canonical_id") or "",
        "name": doc.get("name") or "",
        "key": doc.get("canonical_key") or "",
        "applies_to": list(doc.get("applies_to") or _LEVEL_USES),
        "pricing_level": doc.get("pricing_level") or "other",
        "description": doc.get("description") or "",
        "order": int(doc.get("order") or 0),
        "created_at": _iso(doc.get("created_at")), "updated_at": _iso(doc.get("updated_at")),
    }


def level_names(applies_to: str = "") -> List[str]:
    """Names of the catalogue's levels, in display order (synchronous: reads the cache)."""
    return [row["name"] for row in _level_cache if not applies_to or applies_to in row["applies_to"]]


def _level_aliases(name: str) -> List[str]:
    lowered = name.strip().lower()
    key = canonical_key(name)
    return sorted({lowered, key, key.replace(" ", "_"), key.replace(" ", "-"), key.replace(" ", "")} - {""})


async def fresh_levels() -> List[Dict[str, Any]]:
    """The level cards, re-read from the database when the cache is older than LEVEL_CACHE_SECONDS."""
    if not _level_cache or time.monotonic() - _level_cache_at > LEVEL_CACHE_SECONDS:
        try:
            await refresh_levels()
        except Exception as exc:  # the last known list is better than none
            if logger:
                logger.warning("[catalogue] levels could not be refreshed: %s", exc)
    return _level_cache


async def fresh_level_names(applies_to: str = "") -> List[str]:
    await fresh_levels()
    return level_names(applies_to)


async def refresh_levels() -> List[Dict[str, Any]]:
    """Reload the cache, the shared name lists and the pricing aliases from the database."""
    docs = await levels_collection.find({}).sort([("order", 1), ("name", 1)]).to_list(length=1000)
    global _level_cache_at
    cards = [level_card(doc) for doc in docs]
    _level_cache[:] = cards
    _level_cache_at = time.monotonic()
    player_names = level_names("player")
    if player_names:
        for names in _level_lists:
            names[:] = player_names
    if _pricing is not None:
        for card in cards:
            tier = card["pricing_level"] if card["pricing_level"] in _pricing.CANONICAL_LEVELS else "other"
            for alias in _level_aliases(card["name"]):
                if alias not in _BUILT_IN_ALIASES:      # built-in spellings keep their own tier
                    _pricing.LEVEL_ALIAS_MAP[alias] = tier
    return cards


_BUILT_IN_ALIASES: set = set()


async def find_level_duplicates(name: str, exclude_id: Any = None) -> Dict[str, Any]:
    key = canonical_key(name)
    exact, similar = None, []
    for doc in await levels_collection.find({}).to_list(length=1000):
        if exclude_id is not None and str(doc.get("_id")) == str(exclude_id):
            continue
        other = doc.get("canonical_key") or canonical_key(doc.get("name"))
        if other == key:
            exact = level_card(doc)
        elif _similar(key, other):
            similar.append(level_card(doc))
    if exact is None and _pricing is not None and key:
        # A built-in spelling of an existing tier ("semi-pro", "amateur") is that level, not a new one.
        tier = _pricing.LEVEL_ALIAS_MAP.get(key) or _pricing.LEVEL_ALIAS_MAP.get(key.replace(" ", "_"))
        if tier and key in _BUILT_IN_ALIASES | {alias.replace("_", " ").replace("-", " ") for alias in _BUILT_IN_ALIASES}:
            for card in _level_cache:
                if card["pricing_level"] == tier and card["key"] == canonical_key(tier.replace("_", " ")):
                    if exclude_id is None or card["id"] != str(exclude_id):
                        similar.insert(0, card)
                    break
    return {"exact": exact, "similar": similar[:8], "canonical_key": key}


async def level_identity(name: str, *, exclude_id: Any = None, confirm_distinct: bool = False) -> Dict[str, str]:
    name = clean_name(name, 60)
    key = canonical_key(name)
    if len(key) < 2:
        raise HTTPException(status_code=422, detail="Enter the level's name.")
    found = await find_level_duplicates(name, exclude_id)
    if found["exact"]:
        raise HTTPException(status_code=409, detail={
            "code": "duplicate", "existing": found["exact"],
            "message": f"The level “{found['exact']['name']}” already exists ({found['exact']['canonical_id']}).",
        })
    if found["similar"] and not confirm_distinct:
        names = ", ".join(f"“{item['name']}”" for item in found["similar"][:3])
        raise HTTPException(status_code=409, detail={
            "code": "similar", "similar": found["similar"],
            "message": f"This looks like a level that already exists: {names}. Confirm that it is a different level to continue.",
        })
    return {"name": name, "canonical_key": key, "canonical_id": canonical_id("LVL", key)}


async def level_entry(name: Any, applies_to: str) -> Dict[str, str]:
    """The catalogue level a player or club is being registered at: {"name", "level_id"}.

    A level that is not in the catalogue (or not offered to that role) is refused.
    """
    cards = await fresh_levels()
    text = clean_name(name, 60)
    if not cards:                              # catalogue not loaded yet: nothing to check against
        return {"name": text, "level_id": ""}
    key = canonical_key(text)
    for card in cards:
        if card["key"] == key and applies_to in card["applies_to"]:
            return {"name": card["name"], "level_id": card["canonical_id"]}
    offered = ", ".join(card["name"] for card in cards if applies_to in card["applies_to"])
    raise HTTPException(status_code=422, detail=f"“{text}” is not an available {applies_to} level. Choose one of: {offered}.")


@router.get("/api/catalogue/levels")
async def list_levels(q: str = "", applies_to: str = ""):
    """Levels a player or a club can be registered at."""
    cards = await fresh_levels()
    use = applies_to.strip().lower()
    key = canonical_key(q)
    rows = [card for card in cards
            if (use not in _LEVEL_USES or use in card["applies_to"])
            and (not key or key in card["key"] or key in canonical_key(card["description"]))]
    return {"levels": rows, "total": len(cards)}


class LevelBody(BaseModel):
    name: str
    applies_to: Optional[List[str]] = None
    pricing_level: str
    description: Optional[str] = ""
    order: Optional[int] = None
    confirm_distinct: Optional[bool] = False


def _level_values(body: LevelBody) -> Dict[str, Any]:
    uses = [use for use in _LEVEL_USES if use in [str(item).lower() for item in (body.applies_to or _LEVEL_USES)]]
    if not uses:
        raise HTTPException(status_code=422, detail="Choose whether the level applies to players, clubs or both.")
    tier = str(body.pricing_level or "").strip().lower()
    if tier not in _pricing.CANONICAL_LEVELS:
        raise HTTPException(status_code=422, detail="Choose the pricing tier this level is charged at.")
    return {"applies_to": uses, "pricing_level": tier, "description": str(body.description or "").strip()[:300]}


async def _level_usage(card: Dict[str, Any]) -> Dict[str, int]:
    pattern = {"$regex": f"^{re.escape(card['name'])}$", "$options": "i"}
    usage = {"players": 0, "clubs": 0}
    if players_collection is not None:
        usage["players"] = await players_collection.count_documents({"$or": [
            {"player_level": pattern}, {"playerLevel": pattern}, {"level": pattern}, {"category": pattern}, {"level_id": card["canonical_id"]}]})
    if clubs_collection is not None:
        usage["clubs"] = await clubs_collection.count_documents({"$or": [
            {"club_level": pattern}, {"clubLevel": pattern}, {"level": pattern}, {"category": pattern}, {"level_id": card["canonical_id"]}]})
    return usage


@router.get("/api/admin/catalogue/levels")
async def admin_list_levels(request: Request):
    await _admin(request)
    cards = await refresh_levels()
    rows = []
    for card in cards:
        rows.append({**card, "usage": await _level_usage(card)})
    return {"levels": rows, "pricing_levels": list(_pricing.CANONICAL_LEVELS)}


@router.post("/api/admin/catalogue/levels")
async def admin_create_level(request: Request, body: LevelBody):
    user = await _admin(request)
    values = _level_values(body)
    identity = await level_identity(body.name, confirm_distinct=bool(body.confirm_distinct))
    now = _now()
    order = body.order if body.order is not None else (max([card["order"] for card in _level_cache], default=0) + 10)
    doc = {**identity, **values, "order": int(order), "created_by": _actor(user), "created_at": now, "updated_at": now}
    try:
        result = await levels_collection.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail={"code": "duplicate", "message": "This level already exists."})
    doc["_id"] = result.inserted_id
    await refresh_levels()
    return {"created": True, "level": level_card(doc)}


@router.put("/api/admin/catalogue/levels/{entry_id}")
async def admin_update_level(entry_id: str, request: Request, body: LevelBody):
    user = await _admin(request)
    doc = await levels_collection.find_one(_id_filter(entry_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Level not found.")
    update: Dict[str, Any] = {**_level_values(body), "updated_at": _now(), "last_edited_by": _actor(user)}
    if body.order is not None:
        update["order"] = int(body.order)
    renamed = canonical_key(body.name) != doc.get("canonical_key")
    if renamed:
        usage = await _level_usage(level_card(doc))
        if usage["players"] or usage["clubs"]:
            raise HTTPException(status_code=409, detail={
                "code": "in_use",
                "message": f"{usage['players']} player(s) and {usage['clubs']} club(s) are registered at “{doc.get('name')}”. "
                           "A level in use cannot be renamed; create the new level and move the accounts instead."})
        update.update(await level_identity(body.name, exclude_id=doc["_id"], confirm_distinct=bool(body.confirm_distinct)))
    else:
        update["name"] = clean_name(body.name, 60)
    try:
        await levels_collection.update_one({"_id": doc["_id"]}, {"$set": update})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail={"code": "duplicate", "message": "Another level already has this name."})
    await refresh_levels()
    return {"updated": True, "level": level_card({**doc, **update})}


@router.delete("/api/admin/catalogue/levels/{entry_id}")
async def admin_delete_level(entry_id: str, request: Request):
    """Only the admin can delete a level, and only one no player or club is registered at."""
    await _admin(request)
    doc = await levels_collection.find_one(_id_filter(entry_id))
    if not doc:
        raise HTTPException(status_code=404, detail="Level not found.")
    card = level_card(doc)
    usage = await _level_usage(card)
    if usage["players"] or usage["clubs"]:
        raise HTTPException(status_code=409, detail={
            "code": "in_use", **usage,
            "message": f"{usage['players']} player(s) and {usage['clubs']} club(s) are registered at “{card['name']}”. "
                       "Move them to another level before deleting it."})
    if await levels_collection.count_documents({}) <= 1:
        raise HTTPException(status_code=409, detail={"code": "last", "message": "At least one level must remain."})
    await levels_collection.delete_one({"_id": doc["_id"]})
    if _pricing is not None:
        for alias in _level_aliases(card["name"]):
            if alias not in _BUILT_IN_ALIASES:
                _pricing.LEVEL_ALIAS_MAP.pop(alias, None)
    await refresh_levels()
    return {"deleted": True, "id": entry_id}


@router.get("/api/admin/catalogue/check")
async def admin_check(request: Request, kind: str, name: str, exclude: str = ""):
    """Duplicate check while the admin types a name."""
    await _admin(request)
    excluded = None
    if exclude:
        collection = levels_collection if kind == "level" else competitions_collection
        found = await collection.find_one(_id_filter(exclude), {"_id": 1})
        excluded = found["_id"] if found else None
    if kind == "level":
        result = await find_level_duplicates(name, excluded)
        prefix = "LVL"
    else:
        result = await find_competition_duplicates(name, excluded)
        prefix = "CMP"
    key = result["canonical_key"]
    return {**result, "canonical_id": canonical_id(prefix, key) if key else ""}
# SECTION END: Levels


# ==============================================================================
# SECTION START: Start-up: identities for existing records, levels from the platform configuration
# ==============================================================================

async def ensure_catalogue() -> None:
    """Idempotent. Gives every existing competition its canonical identity and loads the levels."""
    global _BUILT_IN_ALIASES
    if _pricing is not None and not _BUILT_IN_ALIASES:
        _BUILT_IN_ALIASES = set(_pricing.LEVEL_ALIAS_MAP)

    # Competitions registered before canonical identities existed.
    taken: Dict[str, str] = {}
    async for doc in competitions_collection.find({"canonical_unique": {"$exists": True}}, {"canonical_unique": 1, "canonical_id": 1}):
        taken[doc["canonical_unique"]] = doc.get("canonical_id") or ""
    pending = await competitions_collection.find({"canonical_unique": {"$exists": False}}).sort("created_at", 1).to_list(length=20000)
    for doc in pending:
        key = canonical_key(doc.get("name")) or f"unnamed {doc['_id']}"
        fields: Dict[str, Any] = {"canonical_key": key}
        if key in taken:                    # an older duplicate: kept for its registrations, hidden from pickers
            fields.update({"canonical_unique": f"{key}#{doc['_id']}", "canonical_id": canonical_id("CMP", f"{key}#{doc['_id']}"),
                           "duplicate_of": taken[key]})
        else:
            fields.update({"canonical_unique": key, "canonical_id": canonical_id("CMP", key)})
            taken[key] = fields["canonical_id"]
        await competitions_collection.update_one({"_id": doc["_id"]}, {"$set": fields})
    await competitions_collection.create_index("canonical_unique", unique=True, sparse=True, name="uniq_competition_canonical")
    await competitions_collection.create_index("canonical_id", name="competition_canonical_id")

    # Levels: the platform's existing levels become catalogue entries the admin manages.
    await levels_collection.create_index("canonical_key", unique=True, name="uniq_level_canonical")
    if await levels_collection.count_documents({}) == 0 and _pricing is not None:
        now = _now()
        for position, name in enumerate(list(_pricing.PLAYER_LEVELS_CONFIG), start=1):
            key = canonical_key(name)
            try:
                tier = _pricing.normalize_level(name)
            except ValueError:
                tier = "other"
            try:
                await levels_collection.insert_one({
                    "name": name, "canonical_key": key, "canonical_id": canonical_id("LVL", key),
                    "applies_to": list(_LEVEL_USES), "pricing_level": tier, "description": "",
                    "order": position * 10, "created_by": "platform", "created_at": now, "updated_at": now,
                })
            except DuplicateKeyError:
                pass
    await refresh_levels()
    if logger:
        logger.info("[catalogue] %d level(s), %d competition identities added", len(_level_cache), len(pending))
# SECTION END: Start-up: identities for existing records, levels from the platform configuration

"""
EnejiStats Content Manager Dashboard API
=========================================
Modular FastAPI router for the content-manager role.

Integration in main.py (same dependency-injection pattern as the player router):
    import content_manager_dashboard_routes as _cmdr
    _cmdr._setup_dependencies(globals())
    app.include_router(_cmdr.router)

Core contract
-------------
* A content manager only operates on players explicitly associated with that
  manager (an accepted content management agreement), and on the registered
  clubs with an active agreement with that manager (club_agreement_routes.py).
* Stats requests are NOT implemented here. A request for a managed player goes
  through ``player_dashboard_routes.submit_player_stats_request`` and a request
  for a club goes through ``club_dashboard_routes.submit_club_stats_request`` —
  the same functions the player and club dashboards call. That gives every
  dashboard one canonical match ID, one request window, one duplicate claim
  (``claim_keys``), one wallet rule and one cancel/refund rule.
* A request submitted here is stored as the player's (or the club's) own
  request with the manager on record (``manager_id``, ``submitted_via``), so
  the player, club, admin, supervisor and DCO dashboards treat it as usual.
* Tokens always come from the player's wallet (player requests) or the club's
  wallet (club requests). A content manager has no wallet.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import json
from services import positions as _positions
from services import privacy as _privacy
import secrets
import string
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError
from services.supervisor_stats_grants import VISIBLE as STATS_VISIBLE
from services.stats_request_alignment import hydrate_stats_rows, sweep_expired_requests

# Dependency placeholders; populated by _setup_dependencies().
database = None
players_collection = None
player_tokens_collection = None
stats_requests_collection = None
notifications_collection = None
stat_submissions_collection = None
stat_submission_players_collection = None
stat_events_collection = None
content_manager_contracts_collection = None
clubs_collection = None
venues_collection = None

get_current_user = None
MongoSerializer = None
logger = None

_DEPS_READY = False

router = APIRouter(prefix="/api", tags=["content-manager-dashboard"])

UNATTACHED_CLUB_NAMES = {"", "unattached", "none", "n/a", "free agent", "free-agent"}
OPEN_CONTRACT_STATUSES = ["Pending", "pending", "Active", "active"]
MAX_PLAYERS_PER_SUBMISSION = 30
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Dependency injection
# ==============================================================================

def _setup_dependencies(main_globals: dict) -> None:
    global _DEPS_READY
    global database, players_collection, player_tokens_collection
    global stats_requests_collection
    global notifications_collection, stat_submissions_collection
    global stat_submission_players_collection, stat_events_collection, content_manager_contracts_collection
    global clubs_collection, venues_collection
    global get_current_user, MongoSerializer, logger

    if _DEPS_READY:
        return

    g = main_globals
    database = g.get("database")
    if database is None:
        raise RuntimeError("Database dependency was not injected into content_manager_dashboard_routes")

    # IMPORTANT: PyMongo Collection objects deliberately do not implement
    # truth-value testing. Never use ``collection_a or collection_b`` here;
    # compare explicitly with None when selecting an injected collection.
    def _collection(name: str, fallback: str):
        value = g.get(name)
        return value if value is not None else database.get_collection(fallback)

    players_collection = _collection("players_collection", "players")
    player_tokens_collection = _collection("player_tokens_collection", "player_tokens")
    stats_requests_collection = _collection("stats_requests_collection", "stats_requests")
    notifications_collection = _collection("notifications_collection", "notifications")
    stat_submissions_collection = _collection("stat_submissions_collection", "stat_submissions")
    stat_submission_players_collection = _collection("stat_submission_players_collection", "stat_submission_players")
    stat_events_collection = _collection("stat_events_collection", "stat_events")
    content_manager_contracts_collection = _collection("content_manager_contracts_collection", "content_manager_contracts")
    clubs_collection = _collection("clubs_collection", "clubs")
    venues_collection = _collection("venues_collection", "venues")

    get_current_user = g.get("get_current_user")
    MongoSerializer = g.get("MongoSerializer")
    logger = g.get("logger")
    _DEPS_READY = True


def _player_channel():
    """The player dashboard module: the single owner of player stats-request rules."""
    from routers import player_dashboard_routes
    return player_dashboard_routes


def _club_channel():
    """The club dashboard module: the single owner of club stats-request rules."""
    from routers import club_dashboard_routes
    return club_dashboard_routes
# SECTION END: Dependency injection


# ==============================================================================
# SECTION START: Models
# ==============================================================================

class ContentManagerContractCreateBody(BaseModel):
    player_id: str
    title: str = "Content Management Agreement"
    start_date: str = ""
    end_date: str = ""
    responsibilities: str = ""
    notes: str = ""
    message: str = ""


class ContentManagerContractTerminateBody(BaseModel):
    reason: str = ""


class ManagedPlayerRequestItem(BaseModel):
    """What differs per player on one fixture."""
    player_id: str
    jersey_number: str = ""
    player_position: str = ""
    squad_role: str = ""
    heatmap: bool = False


class BulkStatsRequestBody(BaseModel):
    """One fixture, one or more managed players of the same registered club.
    Fixture fields are passed unchanged to the player stats-request channel."""
    players: List[ManagedPlayerRequestItem] = Field(default_factory=list)
    # Accepted from older clients; merged into ``players``.
    player_ids: List[str] = Field(default_factory=list)
    heatmap_player_ids: List[str] = Field(default_factory=list)
    jersey_numbers: Dict[str, str] = Field(default_factory=dict)

    match_date: str = ""
    match_time: str = ""
    match_id: Optional[str] = None
    match_timezone: Optional[str] = None
    match_type: str = "League"
    competition: str = ""
    player_represents: str = "home"
    home_team: str = ""
    away_team: str = ""
    home_club_id: Optional[str] = None
    away_club_id: Optional[str] = None
    venue_id: Optional[str] = None
    venue_name: str = ""
    venue_address: str = ""
    venue_detailed_address: str = ""
    venue_country: str = ""
    venue_country_code: str = ""
    venue_state: str = ""
    venue_region: str = ""
    venue_province: str = ""
    venue_county: str = ""
    venue_lga: str = ""
    venue_subregion: str = ""
    venue_city: str = ""
    venue_type: str = ""
    venue_capacity: Optional[int] = None
    venue_gps_lat: Optional[float] = None
    venue_gps_lng: Optional[float] = None
    contact_phone: str = ""
    notes: str = ""

    class Config:
        extra = "ignore"


_FIXTURE_FIELDS = (
    "match_date", "match_time", "match_id", "match_timezone", "match_type", "competition",
    "player_represents", "home_team", "away_team", "home_club_id", "away_club_id",
    "venue_id", "venue_name", "venue_address", "venue_detailed_address", "venue_country",
    "venue_country_code", "venue_state", "venue_region", "venue_province", "venue_county",
    "venue_lga", "venue_subregion", "venue_city", "venue_type", "venue_capacity",
    "venue_gps_lat", "venue_gps_lng", "contact_phone", "notes",
)
# SECTION END: Models


# ==============================================================================
# SECTION START: Helpers
# ==============================================================================

def _now() -> datetime:
    if MongoSerializer is not None:
        try:
            return MongoSerializer.now_utc()
        except Exception:
            pass
    return datetime.now(timezone.utc)


def _ser(value: Any) -> Any:
    if MongoSerializer is not None:
        try:
            if isinstance(value, dict):
                return MongoSerializer.serialize_document(value)
            return MongoSerializer.serialize_value(value)
        except Exception:
            pass
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, list):
        return [_ser(v) for v in value]
    if isinstance(value, dict):
        return {k: _ser(v) for k, v in value.items()}
    return value


def _pid(player: dict) -> str:
    return str(player.get("player_id") or player.get("user_id") or player.get("unique_id") or player.get("_id") or "")


def _player_ids(player: dict) -> Set[str]:
    """Every identifier one player may be stored under."""
    values = {player.get("player_id"), player.get("user_id"), player.get("unique_id"), player.get("_id")}
    return {str(v) for v in values if v not in (None, "", "None")}


def _object_ids(values: Set[str]) -> List[ObjectId]:
    """Return only valid Mongo ObjectIds from a set of external identifiers."""
    out = []
    for value in values:
        try:
            out.append(ObjectId(value))
        except Exception:
            continue
    return out


def _name(player: dict) -> str:
    full = player.get("name") or player.get("full_name") or player.get("player_name")
    if full:
        return str(full).strip()
    return " ".join(str(v or "").strip() for v in [
        player.get("first_name") or player.get("firstName"),
        player.get("middle_name") or player.get("middleName"),
        player.get("last_name") or player.get("lastName"),
    ] if v).strip()


def _photo(player: dict) -> str:
    return str(player.get("photo_url") or player.get("photoUrl") or player.get("profile_photo")
               or player.get("profileImage") or player.get("avatar") or player.get("photo") or "")


def _club_name_of(player: dict) -> str:
    name = str(player.get("current_club") or player.get("club_name") or player.get("club")
               or player.get("team_name") or player.get("teamName") or "").strip()
    return "" if name.casefold() in UNATTACHED_CLUB_NAMES else name


def _club_id_of(player: dict) -> str:
    return str(player.get("club_id") or player.get("current_club_id") or "").strip()


def _manager_identity(user: dict) -> Set[str]:
    values = {
        user.get("id"), user.get("user_id"), user.get("manager_id"),
        user.get("content_manager_id"), user.get("cm_id"), user.get("unique_id"),
        str(user.get("_id", "")),
    }
    return {str(v) for v in values if v not in (None, "", "None")}


def _manager_role(user: dict) -> str:
    return str(user.get("role") or user.get("user_type") or "").strip().lower().replace("-", "_").replace(" ", "_")


def _manager_id(user: dict) -> str:
    """The one manager identity written to agreements, players and requests.

    It is derived exactly as it always has been, so agreements and player links
    saved earlier keep matching. ``_manager_identity`` is the wider set used to
    recognise the manager when reading."""
    values = {
        user.get("id"), user.get("user_id"), user.get("manager_id"),
        user.get("content_manager_id"), user.get("unique_id"),
        str(user.get("_id", "")),
    }
    ids = sorted(str(v) for v in values if v not in (None, "", "None"))
    return ids[0] if ids else ""


def _manager_name(user: dict) -> str:
    return str(user.get("name") or user.get("full_name")
               or " ".join(filter(None, [user.get("first_name"), user.get("last_name")]))
               or user.get("email") or "Content Manager").strip()


def _is_manager(user: dict) -> bool:
    role = _manager_role(user)
    sub_role = str(user.get("sub_role") or "").strip().lower().replace("-", "_").replace(" ", "_")
    return role in {"content_manager", "contentmanager", "admin"} or sub_role == "content_manager"


async def _auth(request: Request) -> dict:
    if get_current_user is None:
        raise HTTPException(status_code=503, detail="Authentication dependency is unavailable")
    user = await get_current_user(request)
    if not _is_manager(user):
        raise HTTPException(status_code=403, detail="Content manager access required")
    return user


def _actor(user: dict) -> dict:
    """Who is acting, as recorded on every request submitted or cancelled here."""
    return {"id": _manager_id(user), "name": _manager_name(user),
            "role": "content_manager", "via": "content_manager_dashboard"}


def _payload(response: Any) -> dict:
    """The JSON body of a response returned by the player or club channel."""
    try:
        return json.loads(bytes(response.body).decode("utf-8"))
    except Exception:
        return {}


def _error_text(exc: HTTPException) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        return str(detail.get("message") or detail.get("detail") or "The request was refused.")
    return str(detail or "The request was refused.")


def _error_code(exc: HTTPException) -> str:
    return str(exc.detail.get("code") or "") if isinstance(exc.detail, dict) else ""


def _player_fields_for_manager(manager_ids: Set[str]) -> List[dict]:
    mids = list(manager_ids)
    if not mids:
        return [{"_id": {"$exists": False}}]
    return [
        {"content_manager_id": {"$in": mids}},
        {"content_manager_ids": {"$in": mids}},
        {"manager_id": {"$in": mids}},
        {"manager_ids": {"$in": mids}},
        {"managed_by": {"$in": mids}},
        {"managed_by_ids": {"$in": mids}},
        {"content_managers": {"$in": mids}},
    ]


async def _managed_players(user: dict) -> List[dict]:
    manager_ids = _manager_identity(user)
    docs: Dict[str, dict] = {}

    if players_collection is not None:
        cursor = players_collection.find({"$or": _player_fields_for_manager(manager_ids)})
        for doc in await cursor.limit(1000).to_list(length=1000):
            docs[_pid(doc)] = doc

    # Dedicated relation collection, if present. It is intentionally optional.
    try:
        rel_col = database.get_collection("content_manager_players")
        rels = await rel_col.find({
            "manager_id": {"$in": list(manager_ids)},
            "status": {"$nin": ["revoked", "inactive", "removed"]},
        }).limit(1000).to_list(length=1000)
        rel_ids = {str(r.get("player_id") or r.get("uid") or "") for r in rels}
        rel_ids.discard("")
        if rel_ids and players_collection is not None:
            object_ids = _object_ids(rel_ids)
            identity_queries = [
                {"player_id": {"$in": list(rel_ids)}},
                {"user_id": {"$in": list(rel_ids)}},
            ]
            if object_ids:
                identity_queries.append({"_id": {"$in": object_ids}})
            for doc in await players_collection.find({
                "$or": identity_queries
            }).limit(1000).to_list(length=1000):
                docs[_pid(doc)] = doc
    except Exception:
        # The dedicated collection is optional; do not make a deployment fail
        # merely because it has not been created yet.
        pass

    return list(docs.values())


async def _get_managed_player(user: dict, uid: str, managed: Optional[List[dict]] = None) -> dict:
    uid = str(uid)
    for p in (managed if managed is not None else await _managed_players(user)):
        if uid in _player_ids(p):
            return p
    raise HTTPException(status_code=404, detail="Player is not in your managed portfolio")


async def _find_player(uid: str) -> dict:
    """Resolve any registered player (discovery and read-only statistics)."""
    uid = str(uid).strip()
    if not uid:
        raise HTTPException(status_code=400, detail="Player ID is required")
    query = {"$or": [{"player_id": uid}, {"user_id": uid}]}
    try:
        query["$or"].append({"_id": ObjectId(uid)})
    except Exception:
        pass
    player = await players_collection.find_one(query)
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    return player


def _pricing_level(player: dict) -> str:
    """The level a player's stats request is priced at — the player channel's own rule."""
    return _player_channel()._player_pricing_level(player)


async def _wallet(player: dict) -> dict:
    """Balance and spendable tokens, counted the way the player channel counts them."""
    ids = [v for v in {_pid(player), str(player.get("user_id") or "")} if v]
    token_doc = await player_tokens_collection.find_one({"player_id": {"$in": ids}}, {"balance": 1})
    balance = int((token_doc or {}).get("balance", 0) or 0)
    pending = await stats_requests_collection.find({
        "player_id": {"$in": ids},
        "status": {"$in": ["Pending", "Assigned", "pending", "assigned"]},
        "token_deducted": {"$ne": True},
        "submitted_by_role": {"$ne": "club"},     # paid from the club's wallet
    }, {"token_cost": 1}).to_list(length=200)
    locked = sum(int(r.get("token_cost", 0) or 0) for r in pending)
    return {"balance": balance, "locked": locked, "available": max(0, balance - locked)}


def _portfolio_card(player: dict, wallet: Optional[dict] = None, contract: Optional[dict] = None) -> dict:
    pid = _pid(player)
    wallet = wallet or {}
    contract = contract or {}
    # Registered positions: one primary, any number of secondary; the category comes from the primary.
    _registered = _positions.profile_positions(player)
    position = _registered["primary_position"] or ""
    return {
        "player_id": pid,
        "user_id": str(player.get("user_id") or pid),
        "name": _name(player) or "Unnamed Player",
        "first_name": player.get("first_name") or player.get("firstName") or "",
        "last_name": player.get("last_name") or player.get("lastName") or "",
        "photo_url": _photo(player),
        "club": _club_name_of(player) or "Unattached",
        "club_name": _club_name_of(player),
        "club_id": _club_id_of(player),
        "position": position,
        "secondary_positions": _registered["secondary_positions"],
        "position_display": _registered["position_display"],
        "position_category": _registered["position_category"] or "",
        "playing_category": _pricing_level(player),
        "pricing_level": _pricing_level(player),
        "level": player.get("playing_level") or player.get("playingLevel") or player.get("level") or "",
        "nationality": player.get("nationality") or player.get("country") or "",
        "jersey_number": str(player.get("jersey_number") or player.get("jerseyNumber") or ""),
        "phone": str(player.get("phone") or player.get("contact_phone") or ""),
        "is_verified": bool(player.get("is_verified")),
        "token_balance": int(wallet.get("balance", 0) or 0),
        "token_locked": int(wallet.get("locked", 0) or 0),
        "token_available": int(wallet.get("available", 0) or 0),
        "contract_id": contract.get("contract_id") or player.get("content_manager_contract_id") or "",
        "contract_status": str(contract.get("status") or player.get("content_manager_contract_status") or "active").lower(),
        "contract_start_date": contract.get("start_date") or "",
        "contract_end_date": contract.get("end_date") or "",
        "managed": True,
    }


async def _active_contracts_by_player(user: dict) -> Dict[str, dict]:
    docs = await content_manager_contracts_collection.find({
        "manager_id": {"$in": list(_manager_identity(user))}, "status": {"$in": ["Active", "active"]},
    }).sort("updated_at", -1).limit(1000).to_list(length=1000)
    out: Dict[str, dict] = {}
    for doc in docs:
        for key in (doc.get("player_id"), doc.get("player_user_id")):
            if key:
                out.setdefault(str(key), doc)
    return out
# SECTION END: Helpers


# ==============================================================================
# SECTION START: Portfolio
# ==============================================================================

@router.get("/content-manager/me")
async def content_manager_me(request: Request):
    user = await _auth(request)
    players = await _managed_players(user)
    return JSONResponse({
        "success": True,
        "manager": _ser({
            "id": _manager_id(user),
            "name": _manager_name(user),
            "email": user.get("email") or "",
            "phone": user.get("phone") or user.get("contact_phone") or "",
            "role": user.get("role") or "content_manager",
            "avatar": user.get("avatar") or user.get("photo") or user.get("profile_picture") or "",
        }),
        "portfolio_count": len(players),
    })


@router.get("/content-manager/players")
async def content_manager_players(request: Request, q: str = "", limit: int = 200):
    user = await _auth(request)
    players = await _managed_players(user)
    qn = (q or "").strip().lower()
    if qn:
        players = [p for p in players if qn in " ".join([
            _name(p), _club_name_of(p), str(p.get("position") or p.get("preferred_position") or ""), _pid(p),
        ]).lower()]
    players.sort(key=lambda p: _name(p).lower())
    contracts = await _active_contracts_by_player(user)
    cards = []
    for p in players[:max(1, min(limit, 500))]:
        contract = next((contracts[i] for i in _player_ids(p) if i in contracts), None)
        cards.append(_portfolio_card(p, await _wallet(p), contract))
    return JSONResponse({"success": True, "players": _ser(cards), "count": len(cards)})


@router.get("/content-manager/players/{uid}/tokens")
async def content_manager_player_tokens(uid: str, request: Request):
    user = await _auth(request)
    wallet = await _wallet(await _get_managed_player(user, uid))
    return JSONResponse({"success": True, "balance": wallet["balance"], "locked_legacy": wallet["locked"],
                         "locked": wallet["locked"], "available": wallet["available"]})
# SECTION END: Portfolio


# ==============================================================================
# SECTION START: Read-only player statistics (report and social cards)
# ==============================================================================

@router.get("/content-manager/players/{uid}/stats")
async def content_manager_player_stats(uid: str, request: Request, limit: int = 50):
    await _auth(request)
    player = await _find_player(uid)
    pid = _pid(player)
    ids = [v for v in {pid, str(player.get("user_id") or "")} if v]

    # The same persisted collections the player dashboard reads.
    rows = []
    if stat_submission_players_collection is not None and stat_submissions_collection is not None:
        player_rows = await stat_submission_players_collection.find({"player_id": {"$in": ids}, **STATS_VISIBLE}).sort("created_at", -1).limit(max(1, min(limit * 2, 200))).to_list(length=200)
        sub_ids = [r.get("submission_id") for r in player_rows if r.get("submission_id") is not None]
        if sub_ids:
            submissions = await stat_submissions_collection.find({
                "_id": {"$in": sub_ids},
                "status": {"$in": ["approved", "verified", "completed", "pending_approval", "pending_validation", "submitted"]},
            }).sort("submitted_at", -1).limit(max(1, min(limit, 100))).to_list(length=max(1, min(limit, 100)))
            by_sub = {str(r.get("submission_id")): r for r in player_rows}
            for sub in submissions:
                pr = by_sub.get(str(sub.get("_id")), {})
                events = []
                if stat_events_collection is not None and pr.get("_id") is not None:
                    events = await stat_events_collection.find({"submission_player_id": pr.get("_id")}).sort("event_order", 1).limit(1000).to_list(length=1000)
                rows.append({
                    "submission_id": str(sub.get("_id")),
                    "status": sub.get("status", ""),
                    "submitted_at": sub.get("submitted_at"),
                    "match": sub.get("match") or sub.get("match_details") or {},
                    "player": pr,
                    "events": events,
                    "stats": sub.get("stats") or pr.get("stats") or {},
                    "performance_score": pr.get("performance_score") or sub.get("performance_score"),
                })

    # Older deployments keep one document per match in player_stats.
    if not rows and database is not None:
        legacy = database.get_collection("player_stats")
        legacy_rows = await legacy.find({"player_id": {"$in": ids}}).sort("match_date", -1).limit(max(1, min(limit, 100))).to_list(length=100)
        rows = [{
            "submission_id": str(r.get("_id", "")),
            "status": r.get("status", "completed"),
            "submitted_at": r.get("created_at") or r.get("match_date"),
            "match": r,
            "player": r,
            "events": r.get("events") or [],
            "stats": r.get("stats") or r,
            "performance_score": r.get("performance_score"),
        } for r in legacy_rows]

    # A score is shown only for matches in which 11 players of each team were tracked.
    from services import performance_engine
    await performance_engine.apply_match_gate(rows)
    for row in rows:
        if row.get("performance_score_status") == "withheld" and isinstance(row.get("player"), dict):
            row["player"] = {**row["player"], "performance_score": None}
        if (row.get("performance_score_status") == "withheld" and isinstance(row.get("match"), dict)
                and "performance_score" in row["match"]):
            row["match"] = {**row["match"], "performance_score": None}

    card = _portfolio_card(player)
    card.pop("phone", None)     # read-only statistics never carry a player's contact details
    return JSONResponse({
        "success": True,
        "player": _ser(card),
        "matches": _ser(rows),
        "count": len(rows),
        "source": "validated_player_visible_stats",
    })
# SECTION END: Read-only player statistics (report and social cards)


# ==============================================================================
# SECTION START: Content manager ↔ player relationship contracts
# ==============================================================================

def _contract_manager_id(user: dict) -> str:
    return _manager_id(user)


def _verification_code() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(12))


def _discover_player_name(p: dict) -> str:
    return _name(p) or str(p.get("full_name") or p.get("display_name") or p.get("name") or "Player")


def _discover_player_stats(p: dict) -> dict:
    raw = p.get("stats") or p.get("season_stats") or p.get("seasonStats") or {}
    if not isinstance(raw, dict):
        raw = {}
    def num(*keys, default=0):
        for k in keys:
            v = raw.get(k)
            if v is not None and v != "":
                try: return float(v)
                except Exception: pass
        return default
    return {
        "matchesPlayed": int(num("matchesPlayed", "matches_played", "appearances")),
        "totalGoals": int(num("totalGoals", "goals", "goals_total")),
        "totalAssists": int(num("totalAssists", "assists", "assists_total")),
        "avgRating": num("avgRating", "avg_rating", "averageRating", "performance_score"),
        "avgPassAcc": num("avgPassAcc", "avg_pass_accuracy", "pass_accuracy"),
        "cleanSheets": int(num("cleanSheets", "clean_sheets")),
        "tackles": int(num("tackles", "tackles_won")),
        "interceptions": int(num("interceptions")),
    }


def _discover_contract_status_map(docs: list[dict]) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for d in docs:
        pid = str(d.get("player_id") or d.get("player_user_id") or "")
        if pid:
            out.setdefault(pid, []).append(d)
    return out


@router.get("/content-manager/search-players")
async def content_manager_search_players(
    request: Request,
    q: str = "",
    continents: List[str] = Query(default=[]),
    africa_regions: List[str] = Query(default=[]),
    countries: List[str] = Query(default=[]),
    states: List[str] = Query(default=[]),
    lgas: List[str] = Query(default=[]),
    levels: List[str] = Query(default=[]),
    position_categories: List[str] = Query(default=[]),
    positions: List[str] = Query(default=[]),
    preferred_foot: str = "",
    age_min: Optional[float] = None,
    age_max: Optional[float] = None,
    height_min: Optional[float] = None,
    height_max: Optional[float] = None,
    weight_min: Optional[float] = None,
    weight_max: Optional[float] = None,
    goals_min: Optional[float] = None,
    goals_max: Optional[float] = None,
    assists_min: Optional[float] = None,
    assists_max: Optional[float] = None,
    matches_min: Optional[float] = None,
    matches_max: Optional[float] = None,
    rating_min: Optional[float] = None,
    rating_max: Optional[float] = None,
    pass_accuracy_min: Optional[float] = None,
    pass_accuracy_max: Optional[float] = None,
    clean_sheets_min: Optional[float] = None,
    clean_sheets_max: Optional[float] = None,
    tackles_min: Optional[float] = None,
    tackles_max: Optional[float] = None,
    interceptions_min: Optional[float] = None,
    interceptions_max: Optional[float] = None,
    sort_by: str = "name",
    sort_order: str = "asc",
    page: int = 1,
    page_size: int = 20,
):
    user = await _auth(request)
    manager_id = _contract_manager_id(user)
    docs = await players_collection.find({}).limit(5000).to_list(length=5000)
    contract_docs = await content_manager_contracts_collection.find({
        "status": {"$in": ["Pending", "pending", "Active", "active"]}
    }).limit(10000).to_list(length=10000)
    status_map = _discover_contract_status_map(contract_docs)

    now = _now()
    def age_of(p):
        dob = p.get("dob") or p.get("date_of_birth") or p.get("dateOfBirth")
        if not dob: return None
        try:
            from datetime import date
            if isinstance(dob, datetime): d = dob.date()
            else: d = datetime.fromisoformat(str(dob).replace("Z", "+00:00")).date()
            today = now.date() if hasattr(now, "date") else date.today()
            return today.year - d.year - ((today.month, today.day) < (d.month, d.day))
        except Exception: return None
    _registered_of = _positions.profile_positions
    def vals(p):
        # Primary position code, and the category that position belongs to (never a separately stored guess).
        _registered = _positions.profile_positions(p)
        pos = str(_registered["primary_position"] or "")
        cat = str(_registered["position_category"] or "")
        level = str(p.get("level") or p.get("playing_level") or p.get("playingLevel") or p.get("playing_category") or "")
        country = str(p.get("country") or p.get("nationality") or "")
        continent = str(p.get("continent") or "")
        region = str(p.get("africa_region") or p.get("africaRegion") or "")
        state = str(p.get("state") or p.get("region") or p.get("current_state") or "")
        lga = str(p.get("lga") or p.get("city") or p.get("subregion") or "")
        foot = str(p.get("preferred_foot") or p.get("preferredFoot") or "")
        height = p.get("height") or p.get("height_cm")
        weight = p.get("weight") or p.get("weight_kg")
        stats = _discover_player_stats(p)
        return pos,cat,level,country,continent,region,state,lga,foot,height,weight,stats
    def in_set(value, choices):
        if not choices: return True
        lv=value.lower()
        return any(lv==str(x).lower() for x in choices)
    def between(v, lo, hi):
        if v is None: return lo is None and hi is None
        try: v=float(v)
        except Exception: return False if lo is not None or hi is not None else True
        return (lo is None or v>=lo) and (hi is None or v<=hi)
    needle=q.strip().lower()
    rows=[]
    for p in docs:
        pid=_pid(p)
        rels=status_map.get(pid, [])
        own_pending=next((d for d in rels if str(d.get("manager_id") or "") == manager_id and str(d.get("status","")).lower()=="pending"), None)
        own_active=next((d for d in rels if str(d.get("manager_id") or "") == manager_id and str(d.get("status","")).lower()=="active"), None)
        other_active=any(str(d.get("manager_id") or "") != manager_id and str(d.get("status","")).lower()=="active" for d in rels)
        other_pending=any(str(d.get("manager_id") or "") != manager_id and str(d.get("status","")).lower()=="pending" for d in rels)
        if other_active or other_pending: continue
        if own_active: continue
        name=_discover_player_name(p); club=str(p.get("current_club") or p.get("club") or "Free Agent")
        pos,cat,level,country,continent,region,state,lga,foot,height,weight,stats=vals(p)
        hay=" ".join([name,club,pos,cat,level,country,state,lga,pid]).lower()
        if needle and needle not in hay: continue
        # The country filter accepts a country name or its ISO code, whichever the player record stores.
        country_code=str(p.get("country_code") or p.get("nationality_code") or "")
        country_ok=not countries or in_set(country,countries) or bool(country_code and in_set(country_code,countries)) or bool(p.get("nationality") and in_set(str(p.get("nationality")),countries))
        if not in_set(continent,continents) or not in_set(region,africa_regions) or not country_ok or not in_set(state,states) or not in_set(lga,lgas): continue
        if not in_set(level,levels) or not in_set(cat,[_positions.category_of(c) or c for c in (position_categories or [])]) or not in_set(pos,[_positions.code_or_raw(c) for c in (positions or [])]): continue
        if preferred_foot and foot.lower()!=preferred_foot.lower(): continue
        age=age_of(p)
        if age_min is not None or age_max is not None:
            # A hidden date of birth never answers an age search.
            if age is None or not _privacy.dob_visible(p) or not between(age,age_min,age_max): continue
        if height_min is not None or height_max is not None:
            if height is None or not between(height,height_min,height_max): continue
        if weight_min is not None or weight_max is not None:
            if weight is None or not between(weight,weight_min,weight_max): continue
        checks=[(stats["totalGoals"],goals_min,goals_max),(stats["totalAssists"],assists_min,assists_max),(stats["matchesPlayed"],matches_min,matches_max),(stats["avgRating"],rating_min,rating_max),(stats["avgPassAcc"],pass_accuracy_min,pass_accuracy_max),(stats["cleanSheets"],clean_sheets_min,clean_sheets_max),(stats["tackles"],tackles_min,tackles_max),(stats["interceptions"],interceptions_min,interceptions_max)]
        if any((lo is not None or hi is not None) and not between(v,lo,hi) for v,lo,hi in checks): continue
        pending_id=str(own_pending.get("contract_id")) if own_pending else ""
        rows.append({
            "id":pid,"player_id":pid,"user_id":str(p.get("user_id") or pid),"name":name,
            "full_name":p.get("full_name") or name,
            "first_name":p.get("first_name") or p.get("firstName") or "",
            "middle_name":p.get("middle_name") or p.get("middleName") or "",
            "last_name":p.get("last_name") or p.get("lastName") or "",
            "photoUrl":p.get("photo_url") or p.get("photoUrl") or p.get("photo") or "",
            "club":club,"current_club":club,"position":pos,"position_category":cat,
            "secondary_positions":_registered_of(p)["secondary_positions"],"position_display":_registered_of(p)["position_display"],
            "category":cat or level or p.get("playing_category") or "local",
            "playing_category":p.get("playing_category") or p.get("playingCategory") or "",
            "level":level,"nationality":country,"country":country,"continent":continent,"africa_region":region,
            "state":state,"region":state,"lga":lga,"city":p.get("city") or lga,
            "preferredFoot":foot,"preferred_foot":foot,"height":height,"weight":weight,
            # Date of birth and exact age only when the player shows them (privacy.py).
            "age":age if _privacy.dob_visible(p) else None,
            "age_range":_privacy.age_range(age),"dob_visible":_privacy.dob_visible(p),
            "dob":_ser(p.get("dob") or p.get("date_of_birth") or p.get("dateOfBirth")) if _privacy.dob_visible(p) else "",
            "jersey_number":p.get("jersey_number") or p.get("jerseyNumber") or "",
            "stats":stats,"contractStatus":"pending" if own_pending else "none","pendingProposalId":pending_id,
            "eligible":True,"contentManagerEligible":True,
        })
    reverse=str(sort_order).lower()=="desc"
    keymap={"name":lambda x:x["name"].lower(),"nationality":lambda x:x["nationality"].lower(),"position":lambda x:x["position"].lower(),"category":lambda x:x["category"].lower()}
    rows.sort(key=keymap.get(str(sort_by).lower(),keymap["name"]),reverse=reverse)
    total=len(rows); ps=max(1,min(int(page_size or 20),100)); pg=max(1,int(page or 1)); start=(pg-1)*ps
    return JSONResponse({"success":True,"players":_ser(rows[start:start+ps]),"total":total,"page":pg,"pageSize":ps,"hasMore":start+ps<total})


@router.get("/content-manager/contracts")
async def content_manager_contracts(request: Request, status: str = "", limit: int = 100):
    user = await _auth(request)
    query: Dict[str, Any] = {"manager_id": {"$in": list(_manager_identity(user))}}
    if status.strip():
        query["status"] = status.strip()
    docs = await content_manager_contracts_collection.find(query).sort("created_at", -1).limit(max(1, min(limit, 300))).to_list(length=max(1, min(limit, 300)))
    managed = {i: p for p in await _managed_players(user) for i in _player_ids(p)}
    out = []
    for doc in docs:
        pid = str(doc.get("player_id") or "")
        p = managed.get(pid, {})
        item = _ser(doc)
        # The verification code is the player's proof of consent: it is never sent back to the manager.
        item.pop("verification_code", None)
        item["player_name"] = _name(p) or doc.get("player_name") or pid
        item["player_photo"] = _photo(p) or doc.get("player_photo") or ""
        item["player_club"] = _club_name_of(p) or doc.get("player_club") or ""
        item["player_position"] = p.get("position") or p.get("preferred_position") or doc.get("player_position") or ""
        out.append(item)
    return JSONResponse({"success": True, "contracts": out, "count": len(out)})


@router.post("/content-manager/contracts")
async def create_content_manager_contract(body: ContentManagerContractCreateBody, request: Request):
    user = await _auth(request)
    # Discovery proposals may target any eligible player, not only an existing portfolio member.
    player = await _find_player(body.player_id)
    manager_id = _contract_manager_id(user)
    existing_any = await content_manager_contracts_collection.find_one({
        "player_id": {"$in": list(_player_ids(player))},
        "status": {"$in": OPEN_CONTRACT_STATUSES},
    })
    if existing_any:
        if str(existing_any.get("manager_id") or "") in _manager_identity(user):
            raise HTTPException(status_code=409, detail="You already have a pending or active content management relationship with this player")
        raise HTTPException(status_code=409, detail="This player already has a pending or active content management relationship")
    if not body.title.strip():
        raise HTTPException(status_code=422, detail="Contract title is required")
    if not body.start_date.strip() or not body.end_date.strip():
        raise HTTPException(status_code=422, detail="Start date and end date are required")
    try:
        s = datetime.fromisoformat(body.start_date.strip())
        e = datetime.fromisoformat(body.end_date.strip())
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid contract date")
    if e <= s:
        raise HTTPException(status_code=422, detail="End date must be after start date")
    try:
        max_end = s.replace(year=s.year + 1)
    except ValueError:
        # February 29 has no matching date in a non-leap year.
        max_end = s.replace(year=s.year + 1, month=2, day=28)
    if e > max_end:
        raise HTTPException(status_code=422, detail="Contract duration cannot exceed 1 year")

    now = _now()
    ref = f"CM-{now.strftime('%Y%m%d')}-{secrets.token_hex(4).upper()}"
    code = _verification_code()
    manager_name = _manager_name(user)
    pid = _pid(player)
    doc = {
        "contract_id": ref, "manager_id": manager_id, "manager_name": manager_name,
        "player_id": pid, "player_user_id": str(player.get("user_id") or pid),
        "player_name": _name(player) or pid, "player_photo": _photo(player),
        "player_club": _club_name_of(player),
        "player_position": player.get("position") or player.get("preferred_position") or "",
        "title": body.title.strip(), "start_date": body.start_date.strip(), "end_date": body.end_date.strip(),
        "responsibilities": body.responsibilities.strip(), "notes": body.notes.strip(), "message": body.message.strip(),
        "verification_code": code, "status": "Pending", "relationship_type": "content_manager",
        "created_at": now, "updated_at": now,
    }
    await content_manager_contracts_collection.insert_one(doc)
    if notifications_collection is not None:
        await notifications_collection.insert_one({
            "unique_id": pid, "player_id": pid, "user_type": "player", "type": "content_manager_contract",
            "title": "Content Management Agreement",
            "message": f"{manager_name} sent you a content management agreement for review. Verification code: {code}",
            "reference_id": ref, "read": False, "created_at": now,
        })
    public = _ser(doc)
    public.pop("verification_code", None)
    return JSONResponse({"success": True, "contract": public, "message": "Content management agreement sent to the player"})


@router.post("/content-manager/contracts/{contract_id}/terminate")
async def terminate_content_manager_contract(contract_id: str, body: ContentManagerContractTerminateBody, request: Request):
    user = await _auth(request)
    manager_ids = list(_manager_identity(user))
    doc = await content_manager_contracts_collection.find_one({"manager_id": {"$in": manager_ids}, "contract_id": contract_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Content management agreement not found")
    if str(doc.get("status", "")).lower() not in {"active", "pending"}:
        raise HTTPException(status_code=400, detail="Only active or pending agreements can be terminated")
    now = _now()
    status = "Terminated" if str(doc.get("status", "")).lower() == "active" else "Withdrawn"
    await content_manager_contracts_collection.update_one({"_id": doc["_id"]}, {"$set": {
        "status": status, "terminated_by": "content_manager", "termination_reason": body.reason.strip(),
        "terminated_at": now, "updated_at": now}})
    if status == "Terminated":
        # Only this player's link to this manager is removed.
        player_keys = [v for v in {str(doc.get("player_id") or ""), str(doc.get("player_user_id") or "")} if v]
        try:
            await players_collection.update_many(
                {"$and": [{"$or": [{"player_id": {"$in": player_keys}}, {"user_id": {"$in": player_keys}}]},
                          {"content_manager_id": {"$in": manager_ids}}]},
                {"$unset": {"content_manager_id": "", "content_manager_assigned_at": "",
                            "content_manager_contract_id": "", "content_manager_contract_status": ""},
                 "$set": {"updated_at": now}})
        except Exception:
            if logger:
                logger.exception("content manager link could not be removed for contract %s", contract_id)
    if notifications_collection is not None:
        await notifications_collection.insert_one({
            "unique_id": str(doc.get("player_id") or ""), "player_id": str(doc.get("player_id") or ""), "user_type": "player",
            "type": "content_manager_contract_terminated", "title": "Content Management Agreement Updated",
            "message": f"The content management agreement {contract_id} was {status.lower()} by the content manager.",
            "reference_id": contract_id, "read": False, "created_at": now,
        })
    updated = _ser(await content_manager_contracts_collection.find_one({"_id": doc["_id"]}))
    updated.pop("verification_code", None)
    return JSONResponse({"success": True, "contract": updated})
# SECTION END: Content manager ↔ player relationship contracts


# ==============================================================================
# SECTION START: Content manager notifications
# ==============================================================================

async def _ensure_manager_stats_status_notifications(user: dict) -> None:
    """Create one manager notification for each status change of a request the manager submitted."""
    if stats_requests_collection is None or notifications_collection is None:
        return
    manager_ids = list(_manager_identity(user))
    manager_id = _manager_id(user)
    if not manager_ids or not manager_id:
        return
    reqs = await stats_requests_collection.find({
        "manager_id": {"$in": manager_ids},
        "status": {"$in": [
            "Assigned", "assigned", "In Progress", "in_progress", "Completed", "completed",
            "Verified", "verified", "Approved", "approved", "Rejected", "rejected", "Cancelled", "cancelled",
        ]},
    }).sort("updated_at", -1).limit(100).to_list(length=100)
    labels = {
        "assigned": ("Stats Request Assigned", "has been assigned to a data collection officer."),
        "in_progress": ("Stats Tracking In Progress", "is now being tracked."),
        "completed": ("Stats Tracking Completed", "has been completed; the match result and statistics are available."),
        "verified": ("Match Statistics Verified", "has been verified; the statistics are available."),
        "approved": ("Match Statistics Approved", "has been approved; the statistics are available."),
        "rejected": ("Stats Request Rejected", "was rejected. Any tokens due back have been returned to the wallet that paid."),
        "cancelled": ("Stats Request Cancelled", "was cancelled. Any tokens due back have been returned to the wallet that paid."),
    }
    for req in reqs:
        status = str(req.get("status") or "").strip().lower().replace(" ", "_")
        ref = str(req.get("reference_id") or req.get("request_id") or req.get("_id") or "")
        if not status or not ref:
            continue
        event_key = f"manager_stats_request_status:{manager_id}:{ref}:{status}"
        if await notifications_collection.find_one({"type": "stats_request_status", "event_key": event_key}):
            continue
        title, ending = labels.get(status, ("Stats Request Updated", f"changed to {req.get('status')}."))
        fixture = f"{req.get('home_team') or 'Home'} vs {req.get('away_team') or 'Away'}"
        await notifications_collection.insert_one({
            "unique_id": manager_id, "manager_id": manager_id, "user_id": manager_id,
            "user_type": "content_manager", "type": "stats_request_status", "title": title,
            "message": f"Stats request {ref} ({fixture}) {ending}", "reference_id": ref,
            "match_id": str(req.get("match_id") or ""), "player_id": str(req.get("player_id") or ""),
            "request_status": req.get("status"), "event_key": event_key, "read": False, "created_at": _now(),
        })


def _manager_notification_filter(user: dict) -> dict:
    ids = list(_manager_identity(user))
    if not ids:
        return {"_id": {"$exists": False}}
    return {"$or": [
        {"unique_id": {"$in": ids}},
        {"manager_id": {"$in": ids}},
        {"content_manager_id": {"$in": ids}},
        {"user_id": {"$in": ids}},
    ]}


@router.get("/content-manager/notifications")
async def content_manager_notifications(request: Request, limit: int = 100):
    user = await _auth(request)
    try:
        await _ensure_manager_stats_status_notifications(user)
    except Exception:
        if logger:
            logger.exception("content manager status notifications could not be prepared")
    docs = await notifications_collection.find(_manager_notification_filter(user)).sort("created_at", -1).limit(max(1, min(limit, 200))).to_list(length=200)
    return JSONResponse({"success": True, "notifications": _ser(docs)})


@router.patch("/content-manager/notifications/read-all")
async def content_manager_notifications_read_all(request: Request):
    user = await _auth(request)
    await notifications_collection.update_many(_manager_notification_filter(user), {"$set": {"read": True, "read_at": _now()}})
    return JSONResponse({"success": True})


@router.patch("/content-manager/notifications/{notif_id}/read")
async def content_manager_notification_read(notif_id: str, request: Request):
    user = await _auth(request)
    try:
        ident_filter = {"_id": ObjectId(notif_id)}
    except Exception:
        ident_filter = {"$or": [{"_id": notif_id}, {"id": notif_id}]}
    result = await notifications_collection.update_one(
        {"$and": [_manager_notification_filter(user), ident_filter]},
        {"$set": {"read": True, "read_at": _now()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return JSONResponse({"success": True})
# SECTION END: Content manager notifications


# ==============================================================================
# SECTION START: Matches linked to managed players
# ==============================================================================

@router.get("/content-manager/linked-matches")
async def content_manager_linked_matches(request: Request):
    """Upcoming matches the clubs have linked to the manager's players (matchday squad or
    submitted lineup), read through the player channel so the match ID, side, venue and
    "already requested" flag are exactly what the player sees."""
    user = await _auth(request)
    players = await _managed_players(user)
    channel = _player_channel()
    rows: List[dict] = []
    for player in players:
        pid = _pid(player)
        try:
            selections = await channel.player_matchday_selections(pid, player, 30)
        except HTTPException:
            selections = []
        for selection in selections:
            rows.append({
                **selection,
                "source": "matchday_selection",
                "player_id": pid,
                "player_name": _name(player) or pid,
                "player_photo": _photo(player),
                "player_position": player.get("position") or player.get("preferred_position") or "",
                "player_club": _club_name_of(player),
                "pricing_level": _pricing_level(player),
            })
    rows.sort(key=lambda r: (str(r.get("match_date") or "9999"), str(r.get("match_time") or "99:99"), str(r.get("player_name") or "")))
    return JSONResponse({"success": True, "matches": _ser(rows), "count": len(rows)})
# SECTION END: Matches linked to managed players


# ==============================================================================
# SECTION START: Request history
# ==============================================================================

def _request_kind(row: dict) -> str:
    """'club' for a club's request (team and/or its players); 'player' for a player's own request."""
    if row.get("source") == "match_centre":
        return "club"
    if str(row.get("submitted_by_role") or "").lower() == "club":
        return "club"
    return "player"


@router.get("/content-manager/stats/requests")
async def content_manager_requests(request: Request, limit: int = 200):
    user = await _auth(request)
    manager_ids = _manager_identity(user)
    managed = await _managed_players(user)
    by_id = {i: p for p in managed for i in _player_ids(p)}
    cap = max(1, min(limit, 500))
    try:
        await sweep_expired_requests()
    except Exception:
        if logger:
            logger.exception("expired stats requests could not be swept")

    rows: Dict[str, dict] = {}
    if by_id:
        for r in await stats_requests_collection.find({"player_id": {"$in": list(by_id)}}).sort("submitted_at", -1).limit(cap).to_list(length=cap):
            rows[str(r.get("_id"))] = r
    # Club requests this manager submitted.
    for r in await stats_requests_collection.find({"manager_id": {"$in": list(manager_ids)}}).sort("submitted_at", -1).limit(cap).to_list(length=cap):
        rows.setdefault(str(r.get("_id")), r)
    docs = sorted(rows.values(), key=lambda r: str(r.get("submitted_at") or r.get("created_at") or ""), reverse=True)[:cap]

    try:
        await hydrate_stats_rows(
            docs, players=players_collection, clubs=clubs_collection,
            matches=database["matches"], venues=venues_collection,
            dcos=database["dcos"], supervisors=database["supervisors"],
            squads=database["matchday_squads"], lineups=database["matchday_lineups"])
    except Exception:
        if logger:
            logger.exception("content manager request rows could not be hydrated")

    out = []
    for r in docs:
        p = by_id.get(str(r.get("player_id") or ""), {})
        kind = _request_kind(r)
        item = _ser(r)
        item.pop("claim_keys", None)
        if kind == "club" and str(r.get("manager_id") or "") not in manager_ids:
            # A club's own request that happens to cover a managed player: the club's contact stays private.
            item.pop("contact_phone", None)
            item.pop("opponent_contact_phone", None)
        dco_id = r.get("assigned_dco_id") or r.get("dco_id")
        if dco_id and not isinstance(r.get("dco"), dict):
            item["dco"] = _ser({"id": dco_id, "name": r.get("assigned_dco_name") or dco_id, "assigned_at": r.get("assigned_at")})
        item.update({
            "request_kind": kind,
            "submitted_by_manager": str(r.get("manager_id") or "") in manager_ids,
            "player_name": item.get("player_name") or _name(p),
            "player_photo": _photo(p),
            "player_club": _club_name_of(p) or item.get("club_name") or "",
            "player_position": item.get("player_position") or p.get("position") or p.get("preferred_position") or "",
        })
        out.append(item)
    return JSONResponse({"success": True, "requests": out, "count": len(out)})
# SECTION END: Request history


# ==============================================================================
# SECTION START: Player stats requests — submitted through the player channel
# ==============================================================================

def _merge_items(body: BulkStatsRequestBody) -> List[ManagedPlayerRequestItem]:
    """One entry per player; the older player_ids / heatmap_player_ids / jersey_numbers shape is folded in."""
    items: Dict[str, ManagedPlayerRequestItem] = {}
    for item in body.players:
        pid = str(item.player_id or "").strip()
        if pid and pid not in items:
            items[pid] = item
    heat = {str(v) for v in body.heatmap_player_ids}
    for raw in body.player_ids:
        pid = str(raw or "").strip()
        if pid and pid not in items:
            items[pid] = ManagedPlayerRequestItem(player_id=pid, heatmap=pid in heat,
                                                 jersey_number=str(body.jersey_numbers.get(pid) or ""))
    return list(items.values())


@router.post("/content-manager/stats/requests/bulk")
async def submit_bulk_stats_requests(body: BulkStatsRequestBody, request: Request):
    """Request match statistics for one or more managed players on one fixture.

    Every player is first checked through the player channel without charging anyone
    (club, venue, request window, canonical match, wallet, duplicates). Only when every
    player passes are the requests created — each one by the same function the player
    dashboard uses, so nothing about a request differs by who typed it in."""
    user = await _auth(request)
    items = _merge_items(body)
    if not items:
        raise HTTPException(status_code=400, detail="Select at least one managed player")
    if len(items) > MAX_PLAYERS_PER_SUBMISSION:
        raise HTTPException(status_code=400, detail=f"A maximum of {MAX_PLAYERS_PER_SUBMISSION} players can be submitted at once")

    managed = await _managed_players(user)
    players = [(item, await _get_managed_player(user, item.player_id, managed)) for item in items]
    # One fixture has one "own" side, so every player must belong to the same registered club.
    clubs = {(_club_id_of(p) or _club_name_of(p).casefold()) for _, p in players}
    if len(clubs) > 1:
        raise HTTPException(status_code=422, detail="The selected players belong to different clubs. Submit one request per club so each player's own club sits on the correct side of the fixture.")

    channel = _player_channel()
    actor = _actor(user)
    fixture = {key: getattr(body, key) for key in _FIXTURE_FIELDS}

    def player_body(item: ManagedPlayerRequestItem):
        return channel.StatsRequestBody(
            **fixture, heatmap=bool(item.heatmap), jersey_number=str(item.jersey_number or "").strip(),
            player_position=str(item.player_position or "").strip(), squad_role=str(item.squad_role or "").strip())

    # Phase 1 — check everyone, change nothing.
    failed, total_cost = [], 0
    for item, player in players:
        pid = _pid(player)
        try:
            checked = _payload(await channel.submit_player_stats_request(pid, player_body(item), actor=actor, dry_run=True))
            total_cost += int(checked.get("token_cost") or 0)
        except HTTPException as exc:
            failed.append({"player_id": pid, "player_name": _name(player) or pid, "status": exc.status_code,
                           "code": _error_code(exc), "message": _error_text(exc)})
    if failed:
        status = failed[0]["status"] if len({f["status"] for f in failed}) == 1 else 409
        summary = "; ".join(f"{f['player_name']}: {f['message']}" for f in failed)
        raise HTTPException(status_code=status, detail={
            "code": "STATS_REQUEST_NOT_SUBMITTED",
            "message": f"Nothing was submitted. {summary}",
            "failed": failed,
        })

    # Phase 2 — create each request through the player channel.
    created, failed = [], []
    for item, player in players:
        pid = _pid(player)
        try:
            result = _payload(await channel.submit_player_stats_request(pid, player_body(item), actor=actor))
            created.append({"player_id": pid, "player_name": _name(player) or pid,
                            "reference_id": result.get("reference_id"), "request_id": result.get("reference_id"),
                            "match_id": result.get("match_id"), "token_cost": int(result.get("token_cost") or 0),
                            "status": result.get("status") or "Pending"})
        except HTTPException as exc:
            # Something changed between the check and the save (for example another dashboard
            # requested the same player). The requests already created stay valid.
            failed.append({"player_id": pid, "player_name": _name(player) or pid, "status": exc.status_code,
                           "code": _error_code(exc), "message": _error_text(exc)})
    if not created:
        raise HTTPException(status_code=failed[0]["status"], detail={
            "code": "STATS_REQUEST_NOT_SUBMITTED",
            "message": "Nothing was submitted. " + "; ".join(f"{f['player_name']}: {f['message']}" for f in failed),
            "failed": failed,
        })
    spent = sum(c["token_cost"] for c in created)
    message = f"{len(created)} stats request(s) submitted. {spent} token(s) deducted from the players' own wallets."
    if failed:
        message += f" {len(failed)} could not be submitted."
    return JSONResponse({
        "success": not failed, "count": len(created), "total_token_cost": spent,
        "match_id": created[0].get("match_id"), "requests": created, "failed": failed, "message": message,
    })


@router.delete("/content-manager/stats/requests/{ref_id}")
async def cancel_manager_request(ref_id: str, request: Request):
    """Cancel a pending request: a managed player's own request (player channel), or a club
    request this manager submitted (club channel). Refunds follow that channel's rule."""
    user = await _auth(request)
    req = await stats_requests_collection.find_one({"$or": [{"reference_id": ref_id}, {"request_id": ref_id}]})
    if not req:
        raise HTTPException(status_code=404, detail="Stats request not found")
    actor = _actor(user)
    if _request_kind(req) == "club":
        if str(req.get("manager_id") or "") not in _manager_identity(user):
            raise HTTPException(status_code=403, detail="This request belongs to the club; only the club can cancel it")
        club_uid = str(req.get("club_id") or req.get("user_id") or "")
        await _require_manager_club(user, club_uid)
        result = _payload(await _club_channel().cancel_club_stats_request_for(club_uid, ref_id, actor=actor))
        return JSONResponse({"success": True, "refunded": int(result.get("tokens_refunded") or 0),
                             "reference_id": result.get("reference_id") or ref_id, "request_kind": "club"})
    player = await _get_managed_player(user, str(req.get("player_id") or ""))
    result = _payload(await _player_channel().cancel_player_stats_request(_pid(player), ref_id, actor=actor))
    return JSONResponse({"success": True, "refunded": int(result.get("refunded") or 0),
                         "reference_id": ref_id, "request_kind": "player"})
# SECTION END: Player stats requests — submitted through the player channel


# ==============================================================================
# SECTION START: Club stats requests — submitted through the club channel
# ==============================================================================

async def _club_squad(club: dict, club_ids: List[str], managed_ids: Set[str]) -> List[dict]:
    """The club's registered players, the managed ones first. The club pays for whoever is picked."""
    squad = await _club_channel().club_squads_collection.find_one(
        {"$or": [{"club_id": {"$in": club_ids}}, {"user_id": {"$in": club_ids}}]}) or {}
    listed = [str(p.get("player_id")) for p in squad.get("players") or squad.get("squad") or [] if p.get("player_id")]
    docs = await players_collection.find({"$or": [
        {"club_id": {"$in": club_ids}}, {"current_club_id": {"$in": club_ids}}, {"player_id": {"$in": listed}},
    ]}).limit(500).to_list(length=500)
    rows = [{"player_id": _pid(p), "name": _name(p) or _pid(p), "photo_url": _photo(p),
             "position": p.get("position") or p.get("preferred_position") or "", "managed": _pid(p) in managed_ids} for p in docs]
    return sorted(rows, key=lambda p: (not p["managed"], p["name"].lower()))


async def _manager_clubs(user: dict) -> Dict[str, dict]:
    """The registered clubs a manager may act for: those with an active agreement with the manager."""
    from routers import club_agreement_routes
    clubs: Dict[str, dict] = {}
    agreements = await club_agreement_routes.active_agreements(list(_manager_identity(user)))
    managed_ids = {_pid(p) for p in await _managed_players(user)} if agreements else set()
    for agreement in agreements:
        doc = await _club_channel()._resolve_club(str(agreement["club_id"]))
        if not doc:
            continue
        uid = str(doc.get("club_id") or doc.get("user_id") or doc.get("_id"))
        ids = [str(doc[k]) for k in ("club_id", "user_id", "unique_id", "_id") if doc.get(k)]
        clubs[uid] = {
            "club_id": uid,
            "club_name": str(doc.get("club_name") or doc.get("full_name") or doc.get("name") or ""),
            "logo_url": str(doc.get("logo_url") or doc.get("logo") or doc.get("photo_url") or ""),
            "category": str(doc.get("club_category") or doc.get("club_level") or doc.get("category") or doc.get("level") or ""),
            "country": doc.get("country") or "", "state": doc.get("state") or doc.get("region") or "",
            "city": doc.get("city") or doc.get("town") or "",
            "jersey_color": str(doc.get("jersey_color") or ""),
            "home_ground": str(doc.get("home_ground") or doc.get("stadium_name") or ""),
            "contract_id": agreement["contract_id"], "contract_end_date": agreement["end_date"],
            "players": await _club_squad(doc, ids, managed_ids),
        }
    return clubs


async def _require_manager_club(user: dict, club_id: str) -> dict:
    club = (await _manager_clubs(user)).get(str(club_id))
    if not club:
        raise HTTPException(status_code=403, detail="You need an active agreement with this club before you can request its statistics")
    return club


@router.get("/content-manager/clubs")
async def content_manager_clubs(request: Request):
    user = await _auth(request)
    clubs = sorted((await _manager_clubs(user)).values(), key=lambda c: c["club_name"].lower())
    return JSONResponse({"success": True, "clubs": _ser(clubs), "count": len(clubs)})


@router.get("/content-manager/clubs/{club_id}/stats-request-matches")
async def content_manager_club_matches(club_id: str, request: Request):
    """The club's upcoming registered matches, exactly as the club's own request form lists them."""
    club = await _require_manager_club(await _auth(request), club_id)
    return await _club_channel().club_stats_request_matches(club["club_id"])


@router.get("/content-manager/clubs/{club_id}/tracking-quote")
async def content_manager_club_quote(club_id: str, request: Request, tracking_type: str, player_ids: str = "",
                                     player_count: int = 0, heatmap: bool = False, match_id: str = ""):
    """The club price and wallet check, from the club channel's own quote."""
    club = await _require_manager_club(await _auth(request), club_id)
    return await _club_channel().club_tracking_quote(club["club_id"], tracking_type, player_ids, player_count, heatmap, match_id)


@router.post("/content-manager/clubs/{club_id}/stats-request")
async def content_manager_club_stats_request(club_id: str, request: Request):
    """Request team (and player) statistics for a club, through the club channel."""
    user = await _auth(request)
    club = await _require_manager_club(user, club_id)
    channel = _club_channel()
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="A JSON request body is required")
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="A JSON request body is required")
    try:
        body = channel.StatsRequestBody(**payload)
    except ValidationError as exc:
        fields = ", ".join(sorted({".".join(str(p) for p in err.get("loc", ())) for err in exc.errors()}))
        raise HTTPException(status_code=422, detail=f"Please check: {fields or 'the request details'}")
    return await channel.submit_club_stats_request(club["club_id"], body, actor=_actor(user))
# SECTION END: Club stats requests — submitted through the club channel

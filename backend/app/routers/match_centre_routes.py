"""EnejiStats — standalone Match Centre backend router.

This module owns the complete Match Centre route/logic surface extracted from
admin_dashboard_routes_aligned.py.  It is deliberately independent of the
admin dashboard module: the dashboard injects the application's shared
dependencies and mounts this APIRouter.  No import of the admin dashboard is
performed here, preventing circular imports.

Match lifecycle
---------------
* ``matches`` is the canonical fixture collection.  GET requests never write.
* An accepted club request becomes a match in the club ACCEPT route
  (club_dashboard_routes.py).  Admins cannot convert requests here.
* Manual creation is only for fixtures arranged outside club requests and is
  refused when the fixture or an accepted request already exists.
* Personnel dispatch requires a persisted tracking agreement.
* Squad/lineup data is read-only here (see matchday_lineup_routes.py).

Retired behaviour: ``.../match-requests/{id}/create-match`` returns the linked
match (200) when there is one, otherwise 410.  It never creates a match.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import re
import secrets
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Any, Dict, List, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from services.stats_request_alignment import canonical_match_id, configure_expiry, cancel_requests_for_match
from locations.location_module import build_venue_location_filter, get_country_name
from services.pricing_module import adjust_token_wallet
from services.match_lifecycle_service import MatchLifecycle, LifecycleError, TRACKED

logger = None
database = None
players_collection = clubs_collection = scouts_collection = agents_collection = None
dco_collection = supervisors_collection = admins_collection = None
notifications_collection = activity_history_collection = None
stats_requests_collection = dco_assignments_collection = None
matches_collection = match_requests_collection = venues_collection = None
MongoSerializer = verify_token = None
get_current_user = club_tokens_collection = None
get_admin_user = None
ROLE_REGISTRY = None
role_collection = None
_DEPS_READY = False
_ROUTER_MOUNTED = False
_LOOKUP_VALUES_CACHE = {}
_LOOKUP_VALUES_CACHE_TTL = 30.0
_match_lifecycle = None

router = APIRouter()


def _setup_dependencies(main_globals: dict) -> None:
    """Inject shared application objects; callable directly from main.py or admin routes."""
    global logger, database, players_collection, clubs_collection, scouts_collection, agents_collection
    global dco_collection, supervisors_collection, admins_collection, notifications_collection, activity_history_collection, stats_requests_collection
    global dco_assignments_collection, matches_collection, match_requests_collection, venues_collection
    global MongoSerializer, verify_token, get_admin_user, ROLE_REGISTRY, role_collection, _DEPS_READY, _match_lifecycle
    g = main_globals or {}
    logger = g.get("logger")
    database = g.get("database")
    MongoSerializer = g.get("MongoSerializer")
    global get_current_user, club_tokens_collection
    get_current_user = g.get("get_current_user")
    club_tokens_collection = g.get("club_tokens_collection")
    if club_tokens_collection is None and database is not None:
        club_tokens_collection = database["club_tokens"]
    verify_token = g.get("verify_token")
    get_admin_user = g.get("get_admin_user")
    ROLE_REGISTRY = g.get("ROLE_REGISTRY")
    role_collection = g.get("role_collection")
    players_collection = g.get("players_collection")
    clubs_collection = g.get("clubs_collection")
    if clubs_collection is None and database is not None:
        clubs_collection = database["clubs"]
    scouts_collection = g.get("scouts_collection")
    agents_collection = g.get("agents_collection")
    dco_collection = g.get("dco_collection")
    supervisors_collection = g.get("supervisors_collection")
    admins_collection = g.get("admins_collection")
    notifications_collection = g.get("notifications_collection")
    if notifications_collection is None and database is not None:
        notifications_collection = database["notifications"]
    activity_history_collection = g.get("activity_history_collection")
    if activity_history_collection is None and database is not None:
        activity_history_collection = database["activity_history"]
    stats_requests_collection = g.get("stats_requests_collection")
    if stats_requests_collection is None and database is not None:
        stats_requests_collection = database["stats_requests"]
    dco_assignments_collection = g.get("dco_assignments_collection")
    matches_collection = g.get("matches_collection")
    if matches_collection is None and database is not None:
        matches_collection = database["matches"]
    match_requests_collection = g.get("match_requests_collection")
    if match_requests_collection is None and database is not None:
        match_requests_collection = database["match_requests"]
    venues_collection = g.get("venues_collection")
    if venues_collection is None and database is not None:
        venues_collection = database["venues"]
    _match_lifecycle = MatchLifecycle(matches=matches_collection, clubs=clubs_collection,
                                      requests=match_requests_collection, notifications=notifications_collection, logger=logger)
    # Match cancellation settles requests, so this router must work without the admin
    # dashboard. Only known values are passed, so nothing already configured is cleared.
    fallback = (lambda name: database[name]) if database is not None else (lambda name: None)
    player_tokens = g.get("player_tokens_collection")
    expiry = {
        "requests": stats_requests_collection, "assignments": dco_assignments_collection,
        "matches": matches_collection, "club_tokens": club_tokens_collection,
        "player_tokens": player_tokens if player_tokens is not None else fallback("player_tokens"),
        "adjust": adjust_token_wallet, "ledger": g.get("transactions_collection"),
        "player_ledger": g.get("token_transactions_collection"),
    }
    configure_expiry(**{k: v for k, v in expiry.items() if v is not None})
    _DEPS_READY = True


def _try_oid(value):
    try: return ObjectId(str(value))
    except (InvalidId, TypeError, ValueError): return None


def _s(doc: Optional[dict]) -> dict:
    return MongoSerializer.serialize_document(doc) if doc else {}


def _ss(docs: List[dict]) -> List[dict]:
    return MongoSerializer.serialize_documents(docs)


def _now_utc() -> datetime:
    return MongoSerializer.now_utc()

def _log(actor_id: str, actor_role: str, atype: str, desc: str) -> None:
    async def _inner():
        try:
            if activity_history_collection is not None:
                await activity_history_collection.insert_one({
                    "actor_id": actor_id,
                    "actor_role": actor_role,
                    "type": atype,
                    "description": desc,
                    "created_at": _now_utc(),
                })
        except Exception:
            pass
    try:
        import asyncio
        asyncio.ensure_future(_inner())
    except Exception:
        pass


async def _send_notification(user_id: str, user_type: str,
                             title: str, message: str, notif_type: str) -> None:
    try:
        if notifications_collection is None:
            return
        await notifications_collection.insert_one({
            "user_id": user_id,
            "user_type": user_type,
            "title": title,
            "message": message,
            "type": notif_type,
            "read": False,
            "created_at": _now_utc(),
        })
    except Exception:
        pass



async def _send_notification_once(user_id: str, user_type: str, title: str, message: str,
                                  notif_type: str, event_key: str) -> None:
    if notifications_collection is None:
        return
    oid = ObjectId(__import__("hashlib").sha256(event_key.encode("utf-8")).hexdigest()[:24])
    try:
        await notifications_collection.update_one({"_id": oid}, {"$setOnInsert": {
            "user_id": user_id, "user_type": user_type, "title": title, "message": message,
            "type": notif_type, "event_key": event_key, "read": False, "created_at": _now_utc(),
        }}, upsert=True)
    except Exception as exc:
        if logger: logger.warning("Idempotent match notification failed %s: %s", event_key, exc)

async def _write_match_audit(actor_id: str, event_type: str, match_id: str,
                             description: str, old_status=None, new_status=None, revision: int = 0) -> None:
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable")
    key = f"match-audit:{event_type}:{match_id}:{revision}:{description}"
    oid = ObjectId(__import__("hashlib").sha256(key.encode("utf-8")).hexdigest()[:24])
    await activity_history_collection.update_one({"_id": oid}, {"$setOnInsert": {
        "actor_id": actor_id, "actor_role": "admin", "type": event_type,
        "match_id": match_id, "description": description,
        "old_status": old_status, "new_status": new_status,
        "created_at": _now_utc(),
    }}, upsert=True)

def _coerce_heatmap_admin(value):
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return bool(value)
    if isinstance(value, str):
        n = value.strip().lower()
        if n in ("true", "yes", "1", "on"):
            return True
        if n in ("false", "no", "0", "off", ""):
            return False
    return None


def _display_name(doc: dict) -> str:
    return (doc.get("full_name") or doc.get("name") or doc.get("club_name") or
            " ".join(filter(None, [doc.get("first_name", "") or doc.get("firstName", ""),
                                    doc.get("last_name", "") or doc.get("lastName", "")])).strip() or
            doc.get("email", ""))


def _require_collection(col, name: str):
    if col is None:
        raise HTTPException(status_code=503, detail=f"Service unavailable: collection '{name}' not initialised.")
    return col


async def _cached_match_lookup_values(cache_key: str, collections, field_names) -> List[str]:
    """Short-lived cache for selector values derived from large collections."""
    now = time.monotonic()
    cached = _LOOKUP_VALUES_CACHE.get(cache_key)
    if cached and now - cached[0] < _LOOKUP_VALUES_CACHE_TTL:
        return list(cached[1])
    values = set()
    for col in collections:
        if col is None:
            continue
        try:
            docs = await col.find({}).limit(2000).to_list(2000)
            for doc in docs:
                for field in field_names:
                    value = doc.get(field)
                    if value:
                        values.add(str(value).strip())
        except Exception:
            continue
    result = sorted(value for value in values if value)
    _LOOKUP_VALUES_CACHE[cache_key] = (now, result)
    return result


def _role_col_map() -> Dict[str, tuple]:
    """Resolve profile collections and public IDs from main.py's role registry."""
    if not isinstance(ROLE_REGISTRY, dict) or not callable(role_collection):
        return {}
    result = {}
    for role, metadata in ROLE_REGISTRY.items():
        try:
            result[role] = (role_collection(role), metadata["id_field"])
        except (KeyError, TypeError, ValueError):
            continue
    return result


async def _find_user(uid: str) -> Optional[tuple]:
    for role, (col, id_field) in _role_col_map().items():
        if col is None: continue
        doc = await col.find_one({id_field: uid}) or await col.find_one({"user_id": uid})
        if not doc and len(str(uid)) == 24:
            oid = _try_oid(uid)
            if oid: doc = await col.find_one({"_id": oid})
        if doc: return doc, role, id_field
    return None


async def _get_admin_from_request(request: Request) -> dict:
    """Resolve admin identity through main.py's canonical guard."""
    if not callable(get_admin_user):
        raise HTTPException(status_code=503, detail="Admin auth service not ready")
    return await get_admin_user(request)


async def _require_admin(request: Request) -> dict:
    return await _get_admin_from_request(request)


def _db_collection_candidates(*names):
    if database is None: return []
    out=[]
    for name in names:
        try:
            col=database[name]
            if col is not None: out.append(col)
        except Exception: pass
    return out


async def _geo_documents(kind: str, country_code: str = "", region: str = "") -> List[dict]:
    """Build selector options from the location data already present in Mongo.

    The extracted router previously called this helper without defining it,
    making all three public geography endpoints fail at runtime.  Deriving
    values from the same clubs, venues, matches and request records used by
    Match Centre keeps the selectors useful without introducing another
    required collection or changing the application's schema.
    """
    kind = str(kind or "").strip().lower()
    field_groups = {
        "country": (
            ("country", "venue_country", "country_name"),
            ("country_code", "venue_country_code"),
        ),
        "region": (
            ("state", "venue_state", "region", "province", "county"),
            (),
        ),
        "subregion": (
            ("lga", "venue_lga", "local_area", "subregion", "district"),
            (),
        ),
    }
    if kind not in field_groups:
        return []

    name_fields, code_fields = field_groups[kind]
    sources = [
        clubs_collection, venues_collection, matches_collection,
        stats_requests_collection,
    ]
    # Support deployments which maintain dedicated location collections.
    if kind == "country":
        sources.extend(_db_collection_candidates("countries", "country"))
    elif kind == "region":
        sources.extend(_db_collection_candidates("states", "regions"))
    else:
        sources.extend(_db_collection_candidates("lgas", "subregions"))

    country_code = str(country_code or "").strip()
    country_name = str(get_country_name(country_code) or "").strip() if country_code else ""
    region = str(region or "").strip()
    country_ors = []
    region_ors = []
    if country_code:
        for field in ("country_code", "venue_country_code", "code", "iso2"):
            country_ors.append({field: {"$regex": f"^{re.escape(country_code)}$", "$options": "i"}})
        for field in ("country", "venue_country", "country_name"):
            for value in (country_code, country_name):
                if value:
                    country_ors.append({field: {"$regex": f"^{re.escape(value)}$", "$options": "i"}})
    if region:
        for field in ("state", "venue_state", "region", "province", "county"):
            region_ors.append({field: {"$regex": f"^{re.escape(region)}$", "$options": "i"}})
    clauses = []
    if country_ors:
        clauses.append({"$or": country_ors})
    if region_ors:
        clauses.append({"$or": region_ors})
    query = {"$and": clauses} if clauses else {}

    names, codes, seen_sources = set(), set(), set()
    for col in sources:
        if col is None:
            continue
        source_name = str(getattr(col, "name", "") or "").lower()
        # De-duplicate the same collection when it is exposed both through an
        # injected dependency and the database handle.
        identity = source_name or str(id(col))
        if identity in seen_sources:
            continue
        seen_sources.add(identity)

        source_name_fields = name_fields
        source_code_fields = code_fields
        if kind == "country" and source_name in {"countries", "country"}:
            source_name_fields = source_name_fields + ("name", "label")
            source_code_fields = source_code_fields + ("code", "iso2", "iso_code")
        elif kind == "region" and source_name in {"states", "regions"}:
            source_name_fields = source_name_fields + ("name", "label")
        elif kind == "subregion" and source_name in {"lgas", "subregions"}:
            source_name_fields = source_name_fields + ("name", "label")

        for field in source_name_fields:
            try:
                values = await col.distinct(field, query)
            except Exception:
                try:
                    values = await col.distinct(field)
                except Exception:
                    continue
            for value in values or []:
                if isinstance(value, dict):
                    value = value.get("name") or value.get("label") or value.get("value")
                if value not in (None, "") and not isinstance(value, (list, dict)):
                    names.add(str(value).strip())
        for field in source_code_fields:
            try:
                values = await col.distinct(field, query)
            except Exception:
                try:
                    values = await col.distinct(field)
                except Exception:
                    continue
            for value in values or []:
                if value not in (None, "") and not isinstance(value, (list, dict)):
                    codes.add(str(value).strip())

    if kind == "country":
        rows = {}
        for name in names:
            if not name:
                continue
            resolved = str(get_country_name(name) or "").strip()
            display = resolved or name
            rows.setdefault(display.casefold(), {
                "name": display, "country": display, "label": display,
                "value": display, "code": "", "country_code": "",
            })
        for code in codes:
            if not code:
                continue
            display = str(get_country_name(code) or code).strip()
            key = display.casefold()
            row = rows.setdefault(key, {
                "name": display, "country": display, "label": display,
                "value": code, "code": code, "country_code": code,
            })
            if not row.get("country_code"):
                row.update({"value": code, "code": code, "country_code": code})
        return sorted(rows.values(), key=lambda item: item["name"].casefold())

    values = sorted((value for value in names if value), key=str.casefold)
    key = "state" if kind == "region" else "lga"
    return [{"name": value, "label": value, "value": value, key: value} for value in values]


def _doc_value(doc: dict, *keys, default=""):
    for key in keys:
        value=doc.get(key)
        if value not in (None, ""): return value
    return default


class MatchCreateBody(BaseModel):
    category: str
    home_team: str
    away_team: str
    match_date: str
    match_time: str
    venue: str
    competition: Optional[str] = None
    competition_id: Optional[str] = None
    home_team_id: Optional[str] = None
    away_team_id: Optional[str] = None
    venue_id: Optional[str] = None
    gps: Optional[dict] = None
    gps_lat: Optional[float] = None
    gps_lng: Optional[float] = None
    tracking_requirement: Optional[str] = "optional"
    tracking: Optional[bool] = False
    country_name: Optional[str] = None
    local_area: Optional[str] = None
    country: Optional[str] = None
    country_code: Optional[str] = None
    state: Optional[str] = None
    region: Optional[str] = None
    lga: Optional[str] = None
    city: Optional[str] = None
    venue_country: Optional[str] = None
    venue_country_code: Optional[str] = None
    venue_state: Optional[str] = None
    venue_lga: Optional[str] = None
    venue_city: Optional[str] = None
    venue_detailed_address: Optional[str] = None
    notes: Optional[str] = None
    supervisor_ids: List[str] = Field(default_factory=list)
    # Sent by the Match Centre form. The lineup API needs match_timezone (kickoff
    # lock) and match_type (substitute limit), so these must not be dropped.
    match_timezone: Optional[str] = None
    match_type: Optional[str] = None
    venue_name: Optional[str] = None
    venue_type: Optional[str] = None
    venue_capacity: Optional[int] = None
    province: Optional[str] = None
    county: Optional[str] = None
    subregion: Optional[str] = None
    region_label: Optional[str] = None
    subregion_label: Optional[str] = None


class MatchSupervisorsBody(BaseModel):
    supervisor_ids: List[str] = Field(default_factory=list)


class MatchStatusBody(BaseModel):
    status: str
    match_date: Optional[str] = None
    match_time: Optional[str] = None
    match_timezone: Optional[str] = None
    reason: Optional[str] = Field(default=None, max_length=1000)
# SECTION END: IMPORTS AND SETUP



# ============================================================
# MATCH CENTRE ROUTES
# ============================================================

# MATCH CENTRE
# ============================================================



# ==============================================================================
# SECTION START: Shared constants (kept in step with the lineup router and the frontend)
# ==============================================================================
DEFAULT_TZ = "Africa/Lagos"
MAX_SUPERVISORS = 3
# Same order as matchday_lineup_routes, so both resolve the same canonical ID.
_CANONICAL_ID_FIELDS = ("match_id", "fixture_id", "fixtureId", "matchId", "reference_id",
                        "referenceId", "request_id", "requestId", "id", "_id")
_ALIAS_FIELDS = ("match_id", "matchId", "fixture_id", "fixtureId", "reference_id",
                 "referenceId", "request_id", "requestId", "id", "source_request_id")
_ACCEPTED_QUERY = {"$regex": "^(accepted|approved|confirmed)$", "$options": "i"}
_VOID_STATUSES = {"cancelled", "canceled", "abandoned", "declined", "rejected"}
_DISPATCH_CLOSED = _VOID_STATUSES | {"completed", "finished", "played", "postponed", "suspended", "live", "in_progress"}
_LINEUP_CLOSED = _DISPATCH_CLOSED | {"postponed", "suspended", "live", "in_progress"}
_CLOSED_REQUEST = {"rejected", "declined", "cancelled", "canceled", "completed", "finished", "played", "closed"}
_PRIVATE_KEYS = ("lineups", "home_lineup", "away_lineup", "home_squad", "away_squad")
_LOCK_STALE_SECONDS = 60


def _text(value) -> str:
    return "" if value is None else str(value).strip()


def _token(value) -> str:
    return re.sub(r"[\s-]+", "_", _text(value).lower())


def _norm_team(value) -> str:
    """Same normalisation as the frontend's dirNorm()."""
    spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", _text(value))
    return re.sub(r"[^a-z0-9]+", " ", spaced.lower()).strip()


def _id_variants(values) -> list:
    """String and ObjectId forms of each ID."""
    out = []
    for value in sorted({_text(v) for v in values} - {""}):
        out.append(value)
        oid = _try_oid(value)
        if oid is not None:
            out.append(oid)
    return out


def _canonical_of(doc: dict) -> str:
    return next((_text(doc.get(f)) for f in _CANONICAL_ID_FIELDS if _text(doc.get(f))), "")


def _match_keys(doc: dict) -> set:
    return {_text(doc.get(f)) for f in _ALIAS_FIELDS + ("_id",)} - {""}


def _date_of(doc: dict) -> str:
    return _text(doc.get("match_date") or doc.get("date") or doc.get("event_date")
                 or doc.get("proposed_date"))[:10]


def _team_of(doc: dict, side: str) -> str:
    return _text(doc.get(f"{side}_team") or doc.get(side) or doc.get(f"{side}_team_name")
                 or doc.get(f"{side}_club_name"))


def _team_id_of(doc: dict, side: str) -> str:
    return _text(doc.get(f"{side}_club_id") or doc.get(f"{side}_team_id"))


def _zone(name) -> ZoneInfo:
    try:
        return ZoneInfo(_text(name) or DEFAULT_TZ)
    except Exception:
        return ZoneInfo(DEFAULT_TZ)


def _kickoff(doc: dict) -> Optional[datetime]:
    """Kickoff exactly as the lineup API computes it (missing time means 00:00)."""
    clock = _text(doc.get("match_time") or doc.get("kickoff_time") or doc.get("time") or "00:00")[:5]
    try:
        local = datetime.fromisoformat(f"{_date_of(doc)}T{clock}")
    except ValueError:
        return None
    return local.replace(tzinfo=_zone(doc.get("match_timezone") or doc.get("timezone")))


def _tracking_agreement(doc: Optional[dict]) -> str:
    """A scope, 'required', 'none' or 'unknown' (parsed by the shared service)."""
    return MatchLifecycle.parse_tracking(doc)


def _is_player_row(doc: dict) -> bool:
    return bool(doc.get("parent_request_id")) or _request_entity_type(doc) == "player"


def _dco_of(doc: dict) -> str:
    return _text(doc.get("assigned_dco_id") or doc.get("assigned_scout_id")
                 or doc.get("assignee_id") or doc.get("dco_id"))


async def _find_match(match_id: str):
    """Canonical match_id first, then any other stored alias."""
    col = _require_collection(matches_collection, "matches_collection")
    wanted = _id_variants([match_id])
    if not wanted:
        return col, None
    match = await col.find_one({"match_id": {"$in": wanted}})
    if not match:
        fields = _ALIAS_FIELDS + ("_id",)
        match = await col.find_one({"$or": [{f: {"$in": wanted}} for f in fields]})
    return col, match


@asynccontextmanager
async def _locked(key: str):
    """Cross-process lock. Relies only on MongoDB's built-in unique _id."""
    if database is None:
        raise HTTPException(status_code=503, detail="Service unavailable: database not initialised.")
    locks = database["match_centre_locks"]
    owner = secrets.token_hex(8)
    now = datetime.now(timezone.utc)
    await locks.delete_one({"_id": key, "at": {"$lt": now - timedelta(seconds=_LOCK_STALE_SECONDS)}})
    try:
        await locks.insert_one({"_id": key, "owner": owner, "at": now})
    except Exception as exc:
        if getattr(exc, "code", None) == 11000:
            raise HTTPException(status_code=409, detail="This is already being saved. Refresh and try again.")
        raise
    try:
        yield
    finally:
        await locks.delete_one({"_id": key, "owner": owner})


async def _supervisor_directory() -> Dict[str, dict]:
    """Every known supervisor identifier -> {id, active, name}."""
    if supervisors_collection is None:
        return {}
    directory = {}
    for doc in await supervisors_collection.find({}).limit(2000).to_list(2000):
        ids = [_text(doc.get(k)) for k in ("supervisor_id", "user_id", "id", "_id")]
        ids = [i for i in ids if i]
        entry = {"id": ids[0], "name": _display_name(doc),
                 "active": doc.get("is_active") is not False
                 and _token(doc.get("status")) not in {"inactive", "suspended", "disabled", "rejected"}}
        for alias in ids:
            directory.setdefault(alias, entry)
    return directory


def _canonical_supervisors(ids, directory: Dict[str, dict]) -> List[str]:
    out = [directory[i]["id"] if i in directory else i for i in (_text(x) for x in (ids or [])) if i]
    return list(dict.fromkeys(out))
# SECTION END: Shared constants (kept in step with the lineup router and the frontend)


# ==============================================================================
# SECTION START: Fixture creation and duplicate protection
# ==============================================================================
def _same_pair(a: dict, b: dict) -> bool:
    ids_a = sorted(filter(None, (_team_id_of(a, "home"), _team_id_of(a, "away"))))
    ids_b = sorted(filter(None, (_team_id_of(b, "home"), _team_id_of(b, "away"))))
    if ids_a or ids_b:
        return len(ids_a) == 2 and len(ids_b) == 2 and ids_a == ids_b
    names_a = sorted((_norm_team(_team_of(a, "home")), _norm_team(_team_of(a, "away"))))
    names_b = sorted((_norm_team(_team_of(b, "home")), _norm_team(_team_of(b, "away"))))
    return all(names_a) and names_a == names_b


def _on_date(date: str) -> list:
    """Clauses matching a day stored either as a string or as a datetime."""
    clauses = []
    for field in ("match_date", "date", "event_date", "proposed_date"):
        clauses.append({field: {"$regex": f"^{re.escape(date)}"}})
        try:
            day = datetime.fromisoformat(date)
            clauses.append({field: {"$gte": day, "$lt": day + timedelta(days=1)}})
        except ValueError:
            pass
    return clauses



def _request_sides(doc: dict) -> dict:
    """Home/away for a request, using the lineup router's team_position rule."""
    requester = (_text(doc.get("requesting_club_id") or doc.get("club_id")),
                 _text(doc.get("requesting_club_name") or doc.get("club_name")))
    opponent = (_text(doc.get("requested_club_id")),
                _text(doc.get("requested_club_name") or doc.get("opponent_club_name")))
    if _token(doc.get("team_position")) == "away":
        requester, opponent = opponent, requester
    home = _team_of(doc, "home") or requester[1]
    away = _team_of(doc, "away") or opponent[1]
    return {"home_team": home, "away_team": away,
            "home_club_id": _team_id_of(doc, "home") or requester[0],
            "away_club_id": _team_id_of(doc, "away") or opponent[0]}


async def _find_accepted_request(fixture: dict) -> Optional[dict]:
    """An accepted club request that already covers this fixture (same rule as the frontend)."""
    if match_requests_collection is None:
        return None
    date = _date_of(fixture)
    undated = {"match_date": None, "date": None, "event_date": None, "proposed_date": None}
    query = {"$and": [{"status": _ACCEPTED_QUERY}, {"$or": _on_date(date) + [undated]}]}
    for row in await match_requests_collection.find(query).limit(1000).to_list(1000):
        due = _date_of(row) == date if _date_of(row) else not (row.get("created") or row.get("match_id"))
        request_fixture = {**row, **_request_sides(row)}
        if (due and _same_pair(request_fixture, fixture)
                and _text(row.get("match_time") or row.get("time") or row.get("kickoff_time"))[:5] == _text(fixture.get("match_time") or fixture.get("time"))[:5]
                and (not _text(row.get("competition")) or not _text(fixture.get("competition")) or _text(row.get("competition")).casefold() == _text(fixture.get("competition")).casefold())
                and (not _text(row.get("category")) or not _text(fixture.get("category")) or _text(row.get("category")).casefold() == _text(fixture.get("category")).casefold())):
            return row
    return None
# SECTION END: Fixture creation and duplicate protection


# ==============================================================================
# SECTION START: Read-side enrichment (batched; no writes)
# ==============================================================================
def _submission_side(record: dict, match: dict) -> Optional[str]:
    # Registered club IDs are authoritative. Persisted side is only a legacy
    # fallback for records created before club ownership IDs were stored.
    club = _text(record.get("club_id"))
    if club:
        return next((s for s in ("home", "away") if club == _team_id_of(match, s)), None)
    side = _token(record.get("side"))
    return side if side in ("home", "away") else None


async def _submission_records(name: str, wanted: list, size: int) -> list:
    """Status metadata only; squad and lineup content is never returned."""
    if database is None or not wanted:
        return []
    fields = {k: 1 for k in ("club_id", "match_id", "fixture_id", "side", "status", "revision",
                             "updated_at", "submitted_at", "starters.player_id",
                             "lineup.starters.player_id")}
    query = {"$or": [{"match_id": {"$in": wanted}}, {"fixture_id": {"$in": wanted}}]}
    limit = size * 8 + 100
    return await database[name].find(query, fields).sort("updated_at", -1).limit(limit).to_list(limit)


def _submission_states(match: dict, lineups: list, squads: list) -> dict:
    keys, canonical = _match_keys(match), _canonical_of(match)

    def mine(rows):
        found = [r for r in rows if {_text(r.get("match_id")), _text(r.get("fixture_id"))} & keys]
        found.sort(key=lambda r: _text(r.get("match_id")) != canonical)   # canonical record first
        return found

    lineups, squads = mine(lineups), mine(squads)
    kickoff = _kickoff(match)
    closed = _token(match.get("status")) in _LINEUP_CLOSED or (
        kickoff is not None and datetime.now(kickoff.tzinfo) >= kickoff)
    unattributed = any(_submission_side(r, match) is None for r in squads)
    states = {}
    for side in ("home", "away"):
        lineup = next((r for r in lineups if _submission_side(r, match) == side), None)
        squad = next((r for r in squads if _submission_side(r, match) == side), None)
        squad_status = _token((squad or {}).get("status"))
        squad_sent = squad_status in {"submitted", "accepted", "published"}
        lineup_sent = bool(lineup) and _token(lineup.get("status")) in {
            "submitted", "accepted", "published"}
        legacy_xi = bool(squad) and bool(squad.get("starters") or (squad.get("lineup") or {}).get("starters"))

        record = lineup if lineup_sent else squad if (squad_sent and legacy_xi) else None
        if closed:
            state = "locked"
        elif record:
            state = "updated" if int(record.get("revision") or 0) > 1 else "submitted"
        else:
            state = "draft" if lineup or (legacy_xi and squad_status in {"draft", "saved"}) else "not_submitted"
        entry = {"lineup": {"status": state, "revision": int((record or {}).get("revision") or 0),
                            "submitted_at": (record or {}).get("submitted_at") or (record or {}).get("updated_at")}}

        if closed:
            squad_state = "locked"
        elif squad:
            squad_state = "submitted" if squad_sent else "updated" if squad_status == "updated" else "draft" if squad_status in {"draft", "saved"} else None
        elif lineup_sent:
            squad_state = "submitted"          # a submitted lineup carries the matchday squad
        else:
            squad_state = None if unattributed else "not_submitted"
        if squad_state:                        # otherwise the UI shows "Not available"
            entry["squad"] = {"status": squad_state}
        states[side] = entry
    return states


async def _present_matches(docs: List[dict]) -> List[dict]:
    """Shape stored matches into the contract admin-match-centre.html reads."""
    if not docs:
        return []
    wanted = _id_variants(set().union(*(_match_keys(d) for d in docs)))
    lineups = await _submission_records("matchday_lineups", wanted, len(docs))
    squads = await _submission_records("matchday_squads", wanted, len(docs))
    supervisors = await _supervisor_directory()
    tracking_ids = [d["tracking_request_id"] for d in docs if d.get("tracking_request_id")]
    tracked = {}
    if tracking_ids and stats_requests_collection is not None:
        rows = await stats_requests_collection.find(
            {"request_id": {"$in": tracking_ids}},
            {"request_id": 1, "status": 1, "assigned_dco_id": 1,
             "assignment_id": 1, "assigned_supervisor_id": 1},
        ).to_list(len(tracking_ids))
        tracked = {r.get("request_id"): r for r in rows}

    out = []
    for raw, item in zip(docs, _ss([dict(d) for d in docs])):
        for key in _PRIVATE_KEYS:
            item.pop(key, None)
        canonical = _canonical_of(raw)
        # The frontend reads `id` before `_id` and `match_id`.
        item["id"] = item["match_id"] = canonical
        for side in ("home", "away"):
            item[f"{side}_team"] = _team_of(raw, side)
            item[f"{side}_club_id"] = _team_id_of(raw, side)
        item["match_date"] = item["date"] = _date_of(raw)
        item["match_time"] = item["time"] = _text(raw.get("match_time") or raw.get("kickoff_time")
                                                  or raw.get("time"))[:5]
        item["match_timezone"] = _text(raw.get("match_timezone") or raw.get("timezone")) or DEFAULT_TZ
        kickoff = _kickoff(raw)
        item["kickoff_at"] = kickoff.isoformat() if kickoff and item["match_time"] else None
        item["status"] = _token(raw.get("status")) or "scheduled"
        item["venue"] = _text(raw.get("venue") or raw.get("venue_name"))
        item["competition"] = _text(raw.get("competition") or raw.get("competition_name"))
        item["source_request_id"] = _text(raw.get("source_request_id"))

        roster = _canonical_supervisors(raw.get("supervisor_ids"), supervisors)
        item["supervisor_ids"] = item["supervisorIds"] = item["supervisors"] = roster

        agreement = _tracking_agreement(raw)
        item["tracking_agreement"] = ("no_tracking" if agreement == "none" else agreement if agreement in {"club_only", "club_and_players", "player_only"} else "required" if agreement == "required" else "unknown")

        # A declined or deleted tracking request must not leave the match looking assigned.
        if raw.get("tracking_request_id"):
            request = tracked.get(raw["tracking_request_id"])
            status = _stats_status((request or {}).get("status"))
            if not request or status in _CLOSED_REQUEST or not request.get("assigned_dco_id"):
                for key in ("assigned_dco_id", "dco_id", "tracking_status", "dco_assignment_id"):
                    item.pop(key, None)
            else:
                # stats_requests is the authoritative assignment record. Never
                # display a stale DCO copied onto the match document.
                item["assigned_dco_id"] = request.get("assigned_dco_id")
                item["dco_id"] = request.get("assigned_dco_id")
                item["dco_assignment_id"] = request.get("assignment_id")
                item["assignment_id"] = request.get("assignment_id")
                item["assigned_supervisor_id"] = request.get("assigned_supervisor_id")
                item["tracking_status"] = status or item.get("tracking_status")

        states = _submission_states(raw, lineups, squads)
        item["submissions"] = MongoSerializer.serialize_document(states)
        for side, entry in states.items():
            for kind, value in entry.items():
                item[f"{side}_{kind}_status"] = value["status"]
        out.append(item)
    return out


def _request_entity_type(doc: Optional[dict]) -> str:
    """Return the canonical entity type for a stats-request document."""
    item = doc or {}
    value = (item.get("entity_type") or item.get("entityType")
             or item.get("requester_type") or item.get("request_type")
             or item.get("requestType") or item.get("scope") or "")
    value = str(value).strip().lower()
    if value in {"club", "player", "match"}:
        return value
    return "player" if item.get("player_id") or item.get("playerId") else "club"


def _stats_status(value: Any) -> str:
    """Normalize stats-request status values before state comparisons."""
    return str(value or "pending").strip().lower().replace(" ", "_")


async def public_registered_clubs(
    q: str = "", level: str = "", country: str = "",
    state: str = "", lga: str = "", city: str = "", limit: int = 100,
) -> dict:
    """Search registered clubs for Match Centre team selectors."""
    if clubs_collection is None:
        return {"clubs": [], "total": 0}
    clauses = []
    if q:
        regex = {"$regex": re.escape(str(q).strip()), "$options": "i"}
        clauses.append({"$or": [
            {"club_name": regex}, {"name": regex}, {"team_name": regex},
            {"club_id": regex}, {"registration_number": regex},
        ]})
    for fields, value in (
        (("level", "club_level", "category"), level),
        (("country", "country_name"), country),
        (("state", "province", "region"), state),
        (("lga", "county", "district"), lga),
        (("city", "town"), city),
    ):
        if value:
            clauses.append({"$or": [
                {field: {"$regex": re.escape(str(value).strip()), "$options": "i"}}
                for field in fields
            ]})
    query = {"$and": clauses} if clauses else {}
    page_limit = max(1, min(int(limit or 100), 250))
    docs = await clubs_collection.find(query).limit(page_limit).to_list(length=page_limit)
    clubs = []
    for doc in docs:
        item = _s(doc)
        club_id = str(item.get("club_id") or item.get("user_id") or item.get("id") or item.get("_id") or "")
        name = str(item.get("club_name") or item.get("name") or item.get("team_name") or "")
        if not name:
            continue
        item.update({"id": club_id, "club_id": club_id, "name": name, "club_name": name})
        clubs.append(item)
    return {"clubs": clubs, "total": len(clubs)}


@router.get("/api/admin/match-centre/teams")
async def match_centre_teams(request: Request, category: Optional[str] = None,
                             q: Optional[str] = None, country: Optional[str] = None,
                             state: Optional[str] = None, lga: Optional[str] = None,
                             city: Optional[str] = None):
    """Admin compatibility wrapper over registration-backed clubs."""
    await _require_admin(request)
    result = await public_registered_clubs(
        q=q or "", level=category or "", country=country or "",
        state=state or "", lga=lga or "", city=city or "", limit=100
    )
    return {"teams": result.get("clubs", []), "clubs": result.get("clubs", []), "results": result.get("clubs", [])}


@router.get("/api/admin/match-centre/venues")
async def match_centre_venues(request: Request, q: Optional[str] = None,
                              team: Optional[str] = None):
    await _require_admin(request)
    docs = []
    if database is not None:
        try:
            vc = database["venues"]
            query = {"$or": [{"name": {"$exists": True}}, {"venue_name": {"$exists": True}}]}
            if q:
                query = {"$and": [query, {"$or": [
                    {"name": {"$regex": re.escape(q), "$options": "i"}},
                    {"venue_name": {"$regex": re.escape(q), "$options": "i"}},
                    {"address": {"$regex": re.escape(q), "$options": "i"}}]}]}
            docs = await vc.find(query).limit(80).to_list(80)
        except Exception:
            docs = []
    if team and clubs_collection is not None:
        club = await clubs_collection.find_one({"$or": [{"club_name": team}, {"team_name": team}, {"name": team}]})
        if club:
            docs.append({"name": club.get("venue_name") or club.get("stadium") or club.get("home_ground") or club.get("venue"),
                         "address": club.get("venue_address") or club.get("stadium_address"), "state": club.get("state")})
    seen, result = set(), []
    for d in docs:
        name = d.get("name") or d.get("venue_name") or d.get("stadium")
        if name and name not in seen:
            seen.add(name)
            result.append({"name": name, "address": d.get("address") or d.get("venue_address") or "",
                           "state": d.get("state") or d.get("venue_state") or ""})
    return {"venues": result[:100]}


@router.get("/api/admin/match-centre/supervisors")
async def match_centre_supervisors(request: Request):
    await _require_admin(request)
    col = _require_collection(supervisors_collection, "supervisors_collection")
    docs = await col.find({"is_active": {"$ne": False}}).limit(500).to_list(500)
    rows = []
    for doc in docs:
        item = _s(doc) | {"name": _display_name(doc)}
        # The frontend stores `id` in match rosters, so it must be the canonical ID.
        item["id"] = next((_text(doc.get(k)) for k in ("supervisor_id", "user_id", "id", "_id")
                           if _text(doc.get(k))), "")
        rows.append(item)
    return {"supervisors": rows}


@router.get("/api/admin/match-centre/matches")
async def match_centre_matches(request: Request, status: Optional[str] = None,
                               q: Optional[str] = None, limit: int = 500, offset: int = 0):
    """Read-only register of canonical matches, newest match date first."""
    await _require_admin(request)
    col = _require_collection(matches_collection, "matches_collection")
    query: Dict[str, Any] = {"status": status} if status else {}
    if q:
        regex = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{f: regex} for f in ("home_team", "away_team", "venue", "category",
                                            "competition", "match_id")]
    limit, offset = min(1000, max(1, limit)), max(0, offset)
    total = await col.count_documents(query)
    docs = await (col.find(query).sort([("match_date", -1), ("_id", -1)])
                  .skip(offset).limit(limit).to_list(limit))
    return {"matches": await _present_matches(docs), "total": total, "limit": limit, "offset": offset}


async def _create_manual_match(body: MatchCreateBody, admin: dict) -> dict:
    """Create/get a canonical admin-origin match using the shared lifecycle."""
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable; match creation is disabled")
    payload = body.model_dump() if hasattr(body, "model_dump") else body.dict()
    # A competition is chosen from the catalogue (catalogue_routes.py), never typed freely.
    from routers import catalogue_routes
    payload.pop("competition_id", None)
    payload.update(await catalogue_routes.competition_fields(body.competition, getattr(body, "competition_id", None)))
    payload.update({
        "home_club_id": _text(body.home_team_id), "away_club_id": _text(body.away_team_id),
        "home_team": _text(body.home_team), "away_team": _text(body.away_team),
        "venue": _text(body.venue or body.venue_name),
        "tracking_agreement": _tracking_agreement({
            "tracking_requirement": body.tracking_requirement, "tracking": body.tracking,
        }),
    })
    try:
        normalized = await _match_lifecycle.normalize_fixture(payload)
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))
    accepted_request = await _find_accepted_request(normalized)
    if accepted_request:
        linked_id = _text(accepted_request.get("match_id"))
        raise HTTPException(status_code=409, detail=(
            f"An accepted club request already covers this fixture{f' (Match ID {linked_id})' if linked_id else '; retry its acceptance/reconciliation'}"))
    supervisors = await _supervisor_directory()
    ids = _canonical_supervisors(body.supervisor_ids, supervisors)
    if len(ids) > MAX_SUPERVISORS:
        raise HTTPException(status_code=400, detail="Assign between 0 and 3 supervisors")
    if ids and normalized["tracking_agreement"] == "no_tracking":
        raise HTTPException(status_code=409, detail="Tracking is not requested for this match, so no personnel can be assigned")
    if any(i not in supervisors or not supervisors[i]["active"] for i in ids):
        raise HTTPException(status_code=400, detail="A selected supervisor was not found or is not active")
    normalized["supervisor_ids"] = ids
    admin_id = _text(admin.get("admin_id") or admin.get("_id"))
    try:
        match = await _match_lifecycle.create_admin_scheduled_match(normalized, admin_id)
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))
    # Agreed tracking opens an unassigned request; assigning people stays a separate action.
    await _match_lifecycle.get_or_create_tracking_request(match, stats_requests_collection, admin_id)
    match = await matches_collection.find_one({"_id": match["_id"]})
    await _match_lifecycle.notify_match_participants_once(match, event="admin_match_scheduled", actor_id=admin_id)
    await _write_match_audit(admin_id, "match_created", match["match_id"],
                             f"Created canonical match {match['match_id']}: {match['home_team']} vs {match['away_team']}")
    return {"ok": True, "success": True, "match_id": match["match_id"],
            "match": _s(match)}


@router.post("/api/admin/match-centre/matches")
async def create_match_centre_match(body: MatchCreateBody, request: Request):
    admin = await _require_admin(request)
    return await _create_manual_match(body, admin)


@router.patch("/api/admin/match-centre/matches/{match_id}/supervisors")
async def update_match_supervisors(match_id: str, body: MatchSupervisorsBody, request: Request):
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    col, match = await _find_match(match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    mid = _canonical_of(match)
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable; supervisor changes are disabled")
    async with _locked(f"match-lifecycle:{mid}"):
        match = await col.find_one({"_id": match["_id"]})
        supervisors = await _supervisor_directory()
        ids = _canonical_supervisors(body.supervisor_ids, supervisors)
        if len(ids) > MAX_SUPERVISORS:
            raise HTTPException(status_code=400, detail="A match can have at most 3 supervisors")
        current = _canonical_supervisors(match.get("supervisor_ids"), supervisors)
        added = [i for i in ids if i not in current]
        if added:   # removing supervisors stays possible on any match
            reason = None
            if _tracking_agreement(match) not in {"required", "club_only", "club_and_players", "player_only"}:
                reason = "Tracking is not requested for this match, so no personnel can be assigned"
            elif _token(match.get("status")) in _DISPATCH_CLOSED:
                reason = "This match is closed and can no longer be assigned"
            elif _kickoff(match) is not None and datetime.now(timezone.utc) >= _kickoff(match):
                reason = "Personnel cannot be newly assigned after the scheduled kickoff"
            if reason:
                _log(admin_id, "admin", "match_dispatch_rejected", f"Supervisors for {mid}: {reason}")
                raise HTTPException(status_code=409, detail=reason)
            if any(i not in supervisors or not supervisors[i]["active"] for i in added):
                raise HTTPException(status_code=400, detail="A selected supervisor was not found or is not active")
        removed = [i for i in current if i not in ids]
        revision = int(match.get("supervisor_revision") or 0) + 1
        updates = {"supervisor_ids": ids, "supervisor_revision": revision, "updated_at": _now_utc()}
        assigned_supervisor = _text(match.get("assigned_supervisor_id"))
        if assigned_supervisor and assigned_supervisor not in ids:
            updates["assigned_supervisor_id"] = None
        await col.update_one({"_id": match["_id"]}, {"$set": updates})
        if removed and stats_requests_collection is not None:
            await stats_requests_collection.update_many(
                {"match_id": mid, "assigned_supervisor_id": {"$in": removed}},
                {"$set": {"assigned_supervisor_id": None, "supervisor_id": None,
                          "approval_mode": "direct", "requires_supervisor_approval": False,
                          "supervisor_removed_at": _now_utc(), "updated_at": _now_utc()}})
    for sup_id in added:
        await _send_notification_once(sup_id, "supervisor", "New Match Assignment",
                                      f"You have been added to the supervisor roster for {_team_of(match, 'home')} vs {_team_of(match, 'away')}.",
                                      "match_supervisor_assigned", f"match-supervisor-roster:{mid}:{revision}:{sup_id}")
    await _write_match_audit(admin_id, "match_supervisors_updated", mid,
                             f"Match {mid}: {', '.join(ids) or 'none'}", revision=revision)
    for sup_id in removed:
        await _send_notification_once(sup_id, "supervisor", "Match Assignment Updated",
                                      f"You have been removed from the supervisor roster for match {mid}.",
                                      "match_supervisor_removed", f"match-supervisor-removed:{mid}:{revision}:{sup_id}")
    return {"message": "Supervisors updated", "supervisor_ids": ids}



@router.get("/api/admin/match-centre/matches/{match_id}/audit")
async def get_match_lifecycle_audit(match_id: str, request: Request, limit: int = 100):
    await _require_admin(request)
    _, match = await _find_match(match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    mid = _canonical_of(match)
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable")
    rows = await activity_history_collection.find({"match_id": mid}).sort("created_at", -1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
    data = _ss(rows)
    return {"match_id": mid, "events": data, "total": len(data)}


async def _settle_cancelled_fixture(match: dict) -> Dict[str, str]:
    """Settle every open request of a cancelled match, at once. Safe to repeat.
    Returns {reference_id: result} for those that still need attention."""
    ids = [_canonical_of(match)]
    date, home, away = _date_of(match), _team_of(match, "home"), _team_of(match, "away")
    if date and home and away:
        # Requests filed before the fixture was registered carry the shared date-and-teams
        # ID. Skip it if another live match has the same date and teams.
        twin = await matches_collection.find_one({
            "_id": {"$ne": match["_id"]}, "status": {"$nin": ["cancelled", "canceled"]}, "match_date": date,
            "home_team": {"$in": [home, away]}, "away_team": {"$in": [home, away]}})
        if not twin:
            ids.append(canonical_match_id(date, home, away))
    unsettled: Dict[str, str] = {}
    for match_id in dict.fromkeys(ids):
        results = await cancel_requests_for_match(match_id)
        unsettled.update({ref: result for ref, result in results.items()
                          if result not in ("closed", "already_closed")})
    # Keep the token fields this router has always written on the shared record.
    for row in await stats_requests_collection.find(
            {"match_id": ids[0], "source": "match_centre", "token_settled": True,
             "status": "Cancelled", "tokens_released_at": None}).to_list(100):
        await stats_requests_collection.update_one(
            {"_id": row["_id"]},
            {"$set": {"tokens_locked": 0, "tokens_unlocked": int(row.get("tokens_refunded") or 0)}})
    if unsettled and logger:
        logger.error("Cancelled match %s still has unsettled stats requests: %s", ids[0], unsettled)
    return unsettled


async def _apply_status_effects(match: dict, status: str, rescheduled: bool) -> Dict[str, str]:
    """Carry a status change into lineups and tracking work. Safe to repeat.
    Returns the requests a cancellation could not settle."""
    mid = _canonical_of(match)
    revision = int(match.get("status_revision") or 0)
    if rescheduled and database is not None:
        await database["matchday_lineups"].update_many(
            {"match_id": mid, "status": {"$in": ["submitted", "published", "accepted"]}},
            {"$set": {"status": "resubmission_required", "updated_at": _now_utc()}})
    if stats_requests_collection is None or not (rescheduled or status in {"postponed", "cancelled"}):
        return {}
    if dco_assignments_collection is not None:
        word = "Rescheduled" if rescheduled else status.title()
        for row in await dco_assignments_collection.find(
                {"match_id": mid, "status": {"$nin": list(_CLOSED_REQUEST)}}).limit(500).to_list(500):
            for user_id, user_type in ((_dco_of(row), "dco"), (_text(row.get("assigned_supervisor_id")), "supervisor")):
                if user_id:
                    await _send_notification_once(
                        user_id, user_type, f"Match {word}",
                        f"{_team_of(match, 'home')} vs {_team_of(match, 'away')} was {word.lower()}.",
                        "match_status_changed", f"match-status:{mid}:{revision}:{user_id}")
    rows = await stats_requests_collection.find({"match_id": mid}).limit(500).to_list(500)
    for row in rows:
        if _stats_status(row.get("status")) in {"completed", "finished", "played", "rejected", "declined", "closed"}:
            continue
        fields = {"match_status": status, "match_date": match.get("match_date"),
                  "match_time": match.get("match_time"), "match_timezone": match.get("match_timezone"),
                  "updated_at": _now_utc()}
        # Status and tokens are changed only by settlement, after this loop.
        if status == "cancelled" and row.get("source") == "match_centre":
            fields["cancelled_at"] = row.get("cancelled_at") or _now_utc()
        await stats_requests_collection.update_one({"_id": row["_id"]}, {"$set": fields})
        word = "rescheduled" if rescheduled else status
        note = (f"{_team_of(match, 'home')} vs {_team_of(match, 'away')} was {word}"
                + (f" to {match.get('match_date')} {match.get('match_time')}." if rescheduled else "."))
        for user_id, user_type in ((_dco_of(row), "dco"), (_text(row.get("assigned_supervisor_id")), "supervisor")):
            if user_id:
                await _send_notification_once(user_id, user_type, f"Match {word.title()}", note,
                                              "match_status_changed", f"match-status:{mid}:{revision}:{user_id}")
    return await _settle_cancelled_fixture(match) if status == "cancelled" else {}


@router.patch("/api/admin/match-centre/matches/{match_id}/status")
async def transition_match_status(match_id: str, body: MatchStatusBody, request: Request):
    """Audited canonical status transition; postponed matches require explicit rescheduling."""
    admin = await _require_admin(request)
    admin_id = _text(admin.get("admin_id") or admin.get("_id"))
    col, match = await _find_match(match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    mid = _canonical_of(match)
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable; status changes are disabled")
    schedule = {k: v for k, v in (("match_date", body.match_date), ("match_time", body.match_time),
                                  ("match_timezone", body.match_timezone)) if v}
    async with _locked(f"match-lifecycle:{mid}"):
        match = await col.find_one({"_id": match["_id"]})
        try:
            updated, old, changed = await _match_lifecycle.transition_match_status(
                match, body.status, actor_id=admin_id, reason=_text(body.reason), schedule=schedule)
        except LifecycleError as exc:
            raise HTTPException(exc.status_code, str(exc))
        status = _token(updated.get("status"))
        revision = int(updated.get("status_revision") or 0)
        rescheduled = changed and old == "postponed" and status == "scheduled"
        unsettled = await _apply_status_effects(updated, status, rescheduled)
        if changed:
            note = (f" Rescheduled to {body.match_date} {body.match_time} {body.match_timezone}."
                    if rescheduled else "")
            await _write_match_audit(admin_id, "match_status_transition", mid,
                                     f"Match {mid}: {old} -> {status}.{note} {_text(body.reason)}",
                                     old, status, revision=revision)
        if changed or revision:
            await _match_lifecycle.notify_match_participants_once(
                updated, event=f"match_status_{status}:{revision}", actor_id=admin_id)
        response = {"ok": True, "match_id": mid, "status": status, "idempotent": not changed, "match": _s(updated)}
        if unsettled:
            response["unsettled_stats_requests"] = unsettled
        return response


@router.get("/api/supervisor/match-centre/matches")
async def supervisor_match_queue(request: Request, limit: int = 200):
    """The signed-in supervisor's own roster and review work."""
    if not callable(get_current_user):
        raise HTTPException(status_code=503, detail="Supervisor auth service not ready")
    user = await get_current_user(request)
    if _token((user or {}).get("role") or (user or {}).get("user_type")) != "supervisor":
        raise HTTPException(status_code=403, detail="Supervisor access required")
    ids = [_text(user.get(k)) for k in ("supervisor_id", "user_id", "_id", "id") if _text(user.get(k))]
    if not ids:
        raise HTTPException(status_code=403, detail="Supervisor identity could not be verified")
    limit = min(500, max(1, limit))
    reviews = []
    if stats_requests_collection is not None:
        reviews = await stats_requests_collection.find(
            {"assigned_supervisor_id": {"$in": ids},
             "status": {"$nin": ["cancelled", "Cancelled", "rejected", "Rejected"]}}
        ).limit(limit).to_list(limit)
    review_ids = [r.get("match_id") for r in reviews if r.get("match_id")]
    docs = await _require_collection(matches_collection, "matches_collection").find(
        {"$or": [{"supervisor_ids": {"$in": ids}}, {"match_id": {"$in": review_ids}}]}
    ).sort("match_date", 1).limit(limit).to_list(limit)
    fields = ("match_id", "home_team", "away_team", "match_date", "match_time", "match_timezone",
              "venue", "status", "tracking_agreement")
    matches = [{k: m.get(k) for k in fields} for m in docs]
    assignments = [{k: r.get(k) for k in ("match_id", "request_id", "assignment_id", "status",
                                          "assigned_dco_id", "approval_mode")} for r in reviews]
    return {"matches": matches, "reviews": assignments, "total": len(matches)}
# SECTION END: Read-side enrichment (batched; no writes)


# ==============================================================================
# SECTION START: MATCH CENTRE API ALIASES
# ==============================================================================

@router.get("/api/admin/matches")
async def admin_matches_alias(request: Request, status: Optional[str]=None, q: Optional[str]=None,
                              limit: int = 500, offset: int = 0):
    return await match_centre_matches(request=request,status=status,q=q,limit=limit,offset=offset)

@router.get("/api/admin/supervisors")
async def admin_supervisors_alias(request: Request):
    return await match_centre_supervisors(request=request)

@router.patch("/api/admin/matches/{match_id}/supervisors")
async def admin_match_supervisors_alias(match_id: str, body: MatchSupervisorsBody, request: Request):
    return await update_match_supervisors(match_id=match_id,body=body,request=request)

@router.post("/api/admin/matches")
async def admin_matches_create_alias(request: Request):
    """Legacy field names accepted; same checks as the canonical create route."""
    admin = await _require_admin(request)
    try: data = dict(await request.json())
    except Exception: raise HTTPException(status_code=400, detail="Invalid JSON body")
    for target, sources in (("home_team", ("home", "home_team_name")), ("away_team", ("away", "away_team_name")),
                            ("match_date", ("date",)), ("match_time", ("time",)), ("venue", ("venue_name",)),
                            ("category", ("match_category",)), ("competition", ("competition_name",)),
                            ("supervisor_ids", ("supervisorIds",))):
        if data.get(target) in (None, ""):
            data[target] = next((data[k] for k in sources if data.get(k) not in (None, "")), None)
    data["category"] = data.get("category") or ""
    data["supervisor_ids"] = [str(x) for x in (data.get("supervisor_ids") or []) if x not in (None, "")]
    try: body = MatchCreateBody(**{k: v for k, v in data.items() if v is not None})
    except ValueError:
        raise HTTPException(status_code=400, detail="home_team, away_team, match_date, match_time and venue are required")
    return await _create_manual_match(body, admin)
# SECTION END: MATCH CENTRE API ALIASES


# ==============================================================================
# SECTION START: MATCH CENTRE FRONTEND-COMPATIBILITY ALIASES
# ==============================================================================

@router.get("/api/admin/match-centre/match-categories")
async def match_centre_match_categories_alias(request: Request, q: Optional[str] = None):
    return await admin_match_categories(request=request, q=q)


@router.get("/api/admin/match-centre/competitions")
async def match_centre_competitions_alias(request: Request, q: Optional[str] = None):
    return await admin_competitions(request=request, q=q)


@router.get("/api/admin/match-centre/match-requests/accepted")
async def match_centre_accepted_requests_alias(request: Request, limit: int = 250):
    return await admin_accepted_match_requests_standalone(request=request, limit=limit)


@router.post("/api/admin/match-centre/match-requests/{request_id}/create-match")
async def match_centre_create_match_from_request_alias(request_id: str, request: Request):
    return await admin_create_match_from_request_standalone(request_id=request_id, request=request)


@router.get("/api/admin/teams")
async def admin_teams_alias(request: Request, category: Optional[str] = None, q: Optional[str] = None):
    return await match_centre_teams(request=request, category=category, q=q)

@router.get("/api/admin/venues")
async def admin_venues_alias(request: Request, q: Optional[str] = None, team: Optional[str] = None):
    return await match_centre_venues(request=request, q=q, team=team)

@router.get("/api/admin/match-categories")
async def admin_match_categories(request: Request, q: Optional[str] = None):
    await _require_admin(request)
    result = await _cached_match_lookup_values(
        "categories", (matches_collection, stats_requests_collection, clubs_collection),
        ("category", "match_category", "category_name", "age_category", "team_category", "player_level"),
    )
    # Levels of the catalogue come first; values found only on older records follow them.
    from routers import catalogue_routes
    levels = catalogue_routes.level_names()
    known = {catalogue_routes.canonical_key(name) for name in levels}
    result = levels + [v for v in result if catalogue_routes.canonical_key(v) not in known]
    if q: result = [v for v in result if q.strip().lower() in v.lower()]
    return {"categories": [{"name": v, "value": v} for v in result]}

@router.get("/api/admin/competitions")
async def admin_competitions(request: Request, q: Optional[str] = None):
    await _require_admin(request)
    result = await _cached_match_lookup_values(
        "competitions", (matches_collection, stats_requests_collection),
        ("competition", "competition_name", "league"),
    )
    # The catalogue is the source of competitions; names found only on older records follow it.
    from routers import catalogue_routes
    listed = (await catalogue_routes.list_competitions(q=q or "", limit=50))["competitions"]
    known = {catalogue_routes.canonical_key(item["name"]) for item in listed}
    if q: result = [v for v in result if q.strip().lower() in v.lower()]
    legacy = [v for v in result if catalogue_routes.canonical_key(v) not in known]
    return {"competitions": [{"name": item["name"], "value": item["name"], "id": item["canonical_id"], "registered": True} for item in listed]
                            + [{"name": v, "value": v, "registered": False} for v in legacy]}

@router.get("/api/admin/match-requests/accepted")
async def admin_accepted_match_requests_standalone(request: Request, limit: int = 250):
    """Read-only. Club match requests only; the frontend uses it to block duplicates."""
    await _require_admin(request)
    limit = min(500, max(1, limit)); result = []
    if match_requests_collection is not None:
        rows = await match_requests_collection.find(
            {"status": _ACCEPTED_QUERY, "created": {"$nin": [True, "true", "True"]}}
        ).sort("created_at", -1).limit(limit).to_list(limit)
        for d in rows:
            item = _s(d)
            item.update(_request_sides(d))
            item["match_date"] = _date_of(d)
            item.setdefault("match_time", d.get("match_time") or d.get("time") or "")
            item.setdefault("venue", d.get("venue_name") or d.get("venue_address") or d.get("venue") or "")
            item.setdefault("reference_id", d.get("reference_id") or "")
            result.append(item)
    return {"requests": result, "results": result, "data": result}

@router.post("/api/admin/match-requests/{request_id}/create-match")
async def admin_create_match_from_request_standalone(request_id: str, request: Request):
    """Retired conversion: returns the linked match if there is one, never creates."""
    await _require_admin(request)
    col = _require_collection(matches_collection, "matches_collection")
    parent_id = request_id.split(":player:", 1)[0]
    wanted = _id_variants([parent_id])
    source = None
    for src in (match_requests_collection, stats_requests_collection):
        if src is None or not wanted: continue
        source = await src.find_one({"$or": [{f: {"$in": wanted}} for f in ("request_id", "reference_id", "_id")]})
        if source: break
    if not source:
        raise HTTPException(status_code=404, detail="Match request not found")
    clauses = [{"source_request_id": parent_id}, {"request_id": parent_id}]
    linked = _text(source.get("match_id") or source.get("converted_match_id"))
    if linked:
        clauses.append({"match_id": linked})
    existing = await col.find_one({"$or": clauses})
    if existing:
        return {"message": "Request already has a match", "match": _s(existing), "duplicate": True}
    raise HTTPException(status_code=410, detail=(
        "Manual conversion has been retired. Accepted club requests create matches automatically."))
# SECTION END: MATCH CENTRE FRONTEND-COMPATIBILITY ALIASES


# ==============================================================================
# SECTION START: MATCH CENTRE FRONTEND CONTRACT BRIDGE
# ==============================================================================

@router.get("/api/admin/match-centre/session")
async def match_centre_auth_me(request: Request):
    """Compatibility auth check used by Match Centre page-show handling."""
    user = await _get_admin_from_request(request)
    return JSONResponse({
        "authenticated": True,
        "user": _s(user),
        "admin": _s(user),
        **_s(user),
    })


@router.post("/api/admin/match-centre/logout")
async def match_centre_auth_logout(request: Request):
    """Invalidate the browser auth cookie used by the Match Centre."""
    response = JSONResponse({"success": True, "message": "Logged out"})
    response.delete_cookie("auth_token", httponly=True, samesite="lax", path="/")
    return response


@router.get("/api/public/countries/")
async def match_centre_public_countries():
    countries = await _geo_documents("country")
    return JSONResponse(countries)


@router.get("/api/public/states")
async def match_centre_public_states(country_code: str = ""):
    """Compatibility endpoint for frontend state/region selectors."""
    items = await _geo_documents("region", country_code=country_code)
    return JSONResponse({"states": items, "regions": items, "data": items})


@router.get("/api/public/lgas")
async def match_centre_public_lgas(state: str = "", country_code: str = ""):
    """Compatibility endpoint for frontend LGA/subregion selectors."""
    items = await _geo_documents("subregion", country_code=country_code, region=state)
    return JSONResponse({"lgas": items, "subregions": items, "data": items})


@router.get("/api/admin/match-centre/public-venues")
async def match_centre_public_venues(limit: int = 100, q: str = ""):
    """Public venue catalogue consumed by the Match Centre searchable venue field."""
    limit = min(500, max(1, limit))
    docs = []
    for col in _db_collection_candidates("venues", "stadiums", "grounds"):
        try:
            query = {}
            if q:
                query = {"$or": [
                    {"name": {"$regex": re.escape(q), "$options": "i"}},
                    {"venue_name": {"$regex": re.escape(q), "$options": "i"}},
                    {"address": {"$regex": re.escape(q), "$options": "i"}},
                ]}
            docs = await col.find(query).limit(limit).to_list(limit)
            if docs: break
        except Exception:
            continue
    result=[]; seen=set()
    for d in docs:
        x = _s(d)
        name = _doc_value(x, "name", "venue_name", "stadium", "ground")
        if not name or name.casefold() in seen: continue
        seen.add(name.casefold())
        lat = _doc_value(x, "gps_lat", "venue_gps_lat", "latitude", "lat")
        lng = _doc_value(x, "gps_lng", "venue_gps_lng", "longitude", "lng")
        gps = _doc_value(x, "gps", "venue_gps")
        if gps is None and lat is not None and lng is not None:
            gps = {"lat": lat, "lng": lng}
        result.append({
            **x, "name": name,
            "address": _doc_value(x, "address", "venue_address", "detailed_address", "full_address"),
            "full_address": _doc_value(x, "full_address", "venue_full_address", "address", "venue_address", "detailed_address"),
            "country": _doc_value(x, "country", "venue_country"),
            "country_code": str(_doc_value(x, "country_code", "venue_country_code", default="")).upper(),
            "state": _doc_value(x, "state", "venue_state", "region"),
            "lga": _doc_value(x, "lga", "venue_lga", "subregion"),
            "city": _doc_value(x, "city", "venue_city"),
            "gps_lat": lat, "gps_lng": lng, "gps": gps,
        })
    return JSONResponse({"venues": result})


@router.post("/api/admin/matches/{match_id}/supervisors")
async def admin_match_supervisors_post_alias(match_id: str, body: MatchSupervisorsBody, request: Request):
    """Exact POST variant emitted by match-centre.html; canonical operation remains PATCH."""
    return await update_match_supervisors(match_id=match_id, body=body, request=request)


@router.post("/api/admin/matches/")
async def admin_matches_create_trailing_slash(body: MatchCreateBody, request: Request):
    """Exact trailing-slash variant emitted by the Match Centre."""
    return await create_match_centre_match(body=body, request=request)


@router.get("/api/admin/match-centre/dco/assignments")
async def match_centre_dco_assignments(request: Request, limit: int = 200):
    """Admin-only read bridge, kept off the DCO-authenticated API namespace."""
    await _require_admin(request)
    col = _require_collection(stats_requests_collection, "stats_requests_collection")
    docs = await col.find({"source": {"$in": ["match_centre", "Match Centre", "admin_match_centre"]},
                           "assigned_dco_id": {"$nin": [None, ""]},
                           "status": {"$nin": list(_CLOSED_REQUEST) + ["completed", "finished", "played", "rejected"]}})\
        .sort("assigned_at", -1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
    return JSONResponse({"assignments": _ss(docs), "results": _ss(docs), "data": _ss(docs), "total": len(docs)})


@router.get("/api/admin/dco/submissions")
async def admin_match_centre_dco_submissions(request: Request, limit: int = 200):
    """Admin-scoped submissions bridge; avoids collisions with the DCO-only route."""
    await _require_admin(request)
    docs=[]
    for col in _db_collection_candidates("dco_submissions", "stats_submissions", "submissions", "match_submissions"):
        try:
            docs = await col.find({}).sort("created_at", -1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
            if docs: break
        except Exception:
            continue
    data=_ss(docs)
    return JSONResponse({"submissions": data, "results": data, "data": data, "total": len(data)})


@router.get("/api/admin/match-centre/dco/submissions")
async def match_centre_dco_submissions(request: Request, limit: int = 200):
    """Admin-only read bridge, kept off the DCO-authenticated API namespace."""
    await _require_admin(request)
    docs=[]
    for col in _db_collection_candidates("dco_submissions", "stats_submissions", "submissions", "match_submissions"):
        try:
            docs = await col.find({}).sort("created_at", -1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
            if docs: break
        except Exception:
            continue
    data=_ss(docs)
    return JSONResponse({"submissions": data, "results": data, "data": data, "total": len(data)})


@router.get("/api/admin/match-centre/supervisor/matches")
async def match_centre_supervisor_matches(request: Request, limit: int = 200):
    """Read bridge for supervisor-visible matches used by ecosystem synchronisation."""
    await _require_admin(request)
    col = _require_collection(matches_collection, "matches_collection")
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    sup = await _find_user(admin_id)
    sup_id = admin_id
    if sup:
        doc, role, id_field = sup
        if role == "supervisor":
            sup_id = doc.get("supervisor_id") or doc.get("user_id") or admin_id
    query = {"$or": [
        {"supervisor_ids": sup_id}, {"assigned_supervisor_id": sup_id},
        {"supervisor_id": sup_id},
    ]}
    docs = await col.find(query).sort("match_date", 1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
    return JSONResponse({"matches": _ss(docs), "results": _ss(docs), "data": _ss(docs), "total": len(docs)})


@router.get("/api/admin/match-centre/supervisor/available-dcos")
async def match_centre_supervisor_available_dcos(request: Request, limit: int = 200, country: str = "Nigeria", state: str = "", lga: str = "", city: str = ""):
    """Admin-compatible availability bridge for the Match Centre synchroniser."""
    await _require_admin(request)
    col = _require_collection(dco_collection, "dco_collection")
    filt = build_venue_location_filter(country=get_country_name(country) or country, state=state, lga=lga, city=city)
    docs = await col.find(filt or {}).sort("created_at", -1).limit(min(500, max(1, limit))).to_list(min(500, max(1, limit)))
    data=_ss(docs)
    return JSONResponse({"dcos": data, "users": data, "results": data, "data": data, "total": len(data)})
# SECTION END: MATCH CENTRE FRONTEND CONTRACT BRIDGE


# ==============================================================================
# SECTION START: MATCH CENTRE — DIRECT MATCH → DCO / SUPERVISOR DISPATCH
# ==============================================================================
# A match with a persisted tracking agreement can be dispatched to a DCO and/or
# a supervisor.
#
#   * DCO only          -> approval_mode "direct": the DCO tracks and submits the
#                          match stats with no supervisor validation.
#   * DCO + supervisor  -> approval_mode "supervisor_review": the supervisor is
#                          attached to the assignment, so submissions follow the
#                          supervisor approval chain.
#   * Supervisor only   -> the supervisor joins the match roster (max 3).
#
# The DCO side is recorded on a club-level stats request (source "match_centre"),
# the document the Stats Requests console and the DCO lineup routes read. An
# existing request for the match is reused before another is created.

class MatchDispatchBody(BaseModel):
    dco_id: Optional[str] = None
    supervisor_id: Optional[str] = None
    supervisor_roster_id: Optional[str] = None
    notes: Optional[str] = None
    add_supervisor_to_roster: bool = True


async def _match_stats_rows(match: dict) -> List[dict]:
    """Stats requests linked by match ID, or by date and teams (as the frontend links them)."""
    sr_col = _require_collection(stats_requests_collection, "stats_requests_collection")
    clauses = [{"match_id": {"$in": _id_variants(_match_keys(match))}}]
    date, home, away = _date_of(match), _team_of(match, "home"), _team_of(match, "away")
    if date and home and away:
        clauses.append({"match_id": {"$in": [None, ""]}, "match_date": date,
                        "home_team": {"$in": [home, away]}, "away_team": {"$in": [home, away]}})
    return await sr_col.find({"$or": clauses}).limit(500).to_list(500)


async def _resolve_dco(dco_id: str) -> dict:
    wanted = _id_variants([dco_id])
    dco = None
    if dco_collection is not None:
        dco = await dco_collection.find_one(
            {"$or": [{f: {"$in": wanted}} for f in ("dco_id", "user_id", "id", "_id", "email")]})
    if not dco:
        raise HTTPException(status_code=404, detail="Selected DCO was not found")
    if dco.get("is_active") is False or _token(dco.get("status")) in {"inactive", "suspended", "disabled", "rejected"}:
        raise HTTPException(status_code=409, detail="Selected DCO is not active")
    return dco


async def _dispatch_locked(col, match: dict, body: MatchDispatchBody, admin_id: str) -> dict:
    dco_ref, sup_ref = _text(body.dco_id), _text(body.supervisor_id)
    mid = _canonical_of(match)
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable; personnel dispatch is disabled")
    if _token(match.get("status")) in _DISPATCH_CLOSED:
        raise HTTPException(status_code=409, detail="This match is closed and can no longer be assigned")
    kickoff = _kickoff(match)
    if kickoff is not None and datetime.now(kickoff.tzinfo) >= kickoff:
        raise HTTPException(status_code=409, detail="Personnel cannot be newly assigned after the scheduled kickoff")
    if _tracking_agreement(match) not in TRACKED:
        raise HTTPException(status_code=409, detail="Tracking is not requested for this match, so no personnel can be assigned")

    # ── Validate everything before anything is written ──
    supervisors = await _supervisor_directory()
    roster = _canonical_supervisors(match.get("supervisor_ids"), supervisors)
    sup = None
    roster_added = roster_skipped = False
    if sup_ref:
        sup = supervisors.get(sup_ref) or supervisors.get(_text(body.supervisor_roster_id))
        if not sup:
            raise HTTPException(status_code=404, detail="Selected supervisor was not found")
        if not sup["active"]:
            raise HTTPException(status_code=409, detail="Selected supervisor is not active")
        if sup["id"] not in roster and (body.add_supervisor_to_roster or not dco_ref):
            if len(roster) >= MAX_SUPERVISORS:
                if not dco_ref:
                    raise HTTPException(status_code=409, detail="This match already has 3 supervisors")
                roster_skipped = True
            else:
                roster.append(sup["id"])
                roster_added = True

    dco_id = request_id = assignment_id = approval_mode = None
    created_request = duplicate = False
    match_updates: Dict[str, Any] = {}
    if dco_ref:
        dco = await _resolve_dco(dco_ref)
        aliases = {_text(dco.get(k)) for k in ("dco_id", "user_id", "id", "_id", "email")} - {""} | {dco_ref}
        dco_id = next((_text(dco.get(k)) for k in ("dco_id", "user_id", "_id") if _text(dco.get(k))), dco_ref)
        rows = await _match_stats_rows(match)
        closed_club_rows = [r for r in rows if r.get("source") == "match_centre" and not _is_player_row(r)
                            and _stats_status(r.get("status")) in _CLOSED_REQUEST]
        if closed_club_rows:
            raise HTTPException(status_code=409, detail="The linked tracking request is closed and cannot be reopened or reassigned")
        live = [r for r in rows if _stats_status(r.get("status")) not in _CLOSED_REQUEST]

        # Workload rule: never the club request and a player request of one match.
        conflict = any(_is_player_row(r) and _dco_of(r) in aliases for r in live)
        if not conflict and dco_assignments_collection is not None:
            conflict = bool(await dco_assignments_collection.find_one({"$and": [
                {"match_id": {"$in": _id_variants(_match_keys(match))}},
                {"$or": [{"assignee_id": {"$in": list(aliases)}}, {"assigned_dco_id": {"$in": list(aliases)}}]},
                {"$or": [{"entity_type": "player"}, {"request_type": "player"}]},
                {"status": {"$nin": list(_CLOSED_REQUEST)}},
            ]}))
        if conflict:
            raise HTTPException(status_code=409, detail="This DCO is already assigned to a player in this match")

        club_rows = [r for r in live if not _is_player_row(r)]
        # Each team may hold its own request; dispatch acts on the match record only.
        match_rows = [r for r in club_rows if r.get("source") == "match_centre"]
        club_rows = match_rows or (club_rows if len(club_rows) == 1 else [])
        if len(club_rows) > 1:
            raise HTTPException(status_code=409, detail="Multiple active club tracking requests exist for this match; reconcile them before dispatch")
        if any(_dco_of(r) and _dco_of(r) not in aliases for r in club_rows):
            raise HTTPException(status_code=409, detail="This match request is already assigned to another DCO")

        sr_col = stats_requests_collection
        req_doc = next((r for r in club_rows if _dco_of(r)), None) or (club_rows[0] if club_rows else None)
        if req_doc is None:
            req_doc, created_request = await _match_lifecycle.get_or_create_tracking_request(
                match, sr_col, admin_id, notes=body.notes or "")
            if not req_doc:
                raise HTTPException(status_code=503, detail="Tracking request could not be confirmed; retry dispatch")
        if database is not None:
            await _match_lifecycle.sync_tracking_players(match, sr_col, database["matchday_squads"])
        duplicate = bool(_dco_of(req_doc))
        request_id = _text(req_doc.get("request_id") or req_doc.get("_id"))
        assignment_id = _text(req_doc.get("assignment_id")) or f"MCA-{__import__('hashlib').sha256(mid.encode()).hexdigest()[:16].upper()}"
        sup_id = sup["id"] if sup else _text(req_doc.get("assigned_supervisor_id"))
        approval_mode = "supervisor_review" if sup_id else "direct"
        status = _stats_status(req_doc.get("status"))
        if not duplicate or status in {"pending", "submitted"}:
            status = "assigned"            # a repeat click never rewinds accepted / in progress
        now = _now_utc()
        fields = {
            "assigned_dco_id": dco_id, "assigned_scout_id": dco_id,
            "assignee_id": dco_id, "dco_id": dco_id,
            "assignment_id": assignment_id,
            "assigned_at": req_doc.get("assigned_at") or now,
            "assigned_by": req_doc.get("assigned_by") or admin_id,
            "assigned_supervisor_id": sup_id, "supervisor_id": sup_id,
            "approval_mode": approval_mode,
            "requires_supervisor_approval": bool(sup_id),
            "status": status,
            "match_id": mid,
            "notes": body.notes or req_doc.get("notes") or "",
            "updated_at": now,
        }
        if req_doc.get("source") == "match_centre":
            # The DCO covers the whole match, so the clubs' prepaid player places are used up.
            # Same write as the assignment: a club cannot move a place in between.
            fields["players_dispatched_at"] = req_doc.get("players_dispatched_at") or now
        # Conditional write: loses cleanly if another route assigned someone meanwhile.
        result = await sr_col.update_one(
            {"_id": req_doc["_id"], "assigned_dco_id": {"$in": [None, "", _dco_of(req_doc), dco_id]},
             "token_settled": {"$ne": True}},
            {"$set": fields})
        if not result.matched_count:
            raise HTTPException(status_code=409, detail="This match request was just assigned to another DCO")
        match_updates = {
            "assigned_dco_id": dco_id, "tracking_request_id": request_id,
            "dco_assignment_id": assignment_id, "approval_mode": approval_mode,
            "requires_supervisor_approval": bool(sup_id),
            "tracking_status": status if status in {"in_progress", "completed"} else "assigned",
        }

    # ── Persist the dispatch state on the match (the agreement is never changed) ──
    match_updates.update({"supervisor_ids": roster, "updated_at": _now_utc()})
    if sup and dco_id:
        match_updates["assigned_supervisor_id"] = sup["id"]
    await col.update_one({"_id": match["_id"]}, {"$set": match_updates})

    fixture = f"{_team_of(match, 'home')} vs {_team_of(match, 'away')}" + (
        f" on {_date_of(match)}" if _date_of(match) else "")
    if sup:
        await _send_notification_once(sup["id"], "supervisor", "New Match Assignment",
                                      f"You have been assigned to supervise {fixture}.", "match_supervisor_assigned",
                                      f"match-supervisor:{mid}:{sup['id']}:{assignment_id or 'roster'}")
    if dco_id:
        await _send_notification_once(dco_id, "dco", "New Match Assignment",
                                      f"You have been assigned to track {fixture}. Accept or decline at least 2 hours before kickoff.", "match_dco_assigned",
                                      f"match-dco:{mid}:{dco_id}:{assignment_id}")
    await _write_match_audit(admin_id, "match_dispatched", mid,
         f"Dispatched match {mid} · dco={dco_id or '-'} · supervisor={sup['id'] if sup else '-'}"
         f" · mode={approval_mode or 'roster_only'}")

    return {
        "success": True, "match_id": mid, "request_id": request_id,
        "created_request": created_request, "assignment_id": assignment_id,
        "duplicate": duplicate, "dco_id": dco_id, "supervisor_id": sup["id"] if sup else None,
        "approval_mode": approval_mode, "supervisor_ids": roster,
        "roster_added": roster_added, "roster_skipped": roster_skipped,
    }


@router.post("/api/admin/match-centre/matches/{match_id}/assign")
@router.post("/api/admin/matches/{match_id}/assign")
async def match_centre_assign_match(match_id: str, body: MatchDispatchBody, request: Request):
    """Dispatch a tracked match straight to a DCO and/or a supervisor."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if not _text(body.dco_id) and not _text(body.supervisor_id):
        raise HTTPException(status_code=400, detail="Select a DCO and/or a supervisor")
    col, match = await _find_match(match_id)
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    mid = _canonical_of(match)
    try:
        async with _locked(f"match-lifecycle:{mid}"):
            match = await col.find_one({"_id": match["_id"]})      # re-read under the lock
            payload = await _dispatch_locked(col, match, body, admin_id)
    except HTTPException as exc:
        _log(admin_id, "admin", "match_dispatch_rejected", f"Match {mid}: {exc.detail}")
        raise
    except Exception:
        if logger: logger.exception("Match dispatch failed for %s", mid)
        _log(admin_id, "admin", "match_dispatch_failed", f"Match {mid}: unexpected error")
        raise
    return JSONResponse(payload)
# SECTION END: MATCH CENTRE — DIRECT MATCH → DCO / SUPERVISOR DISPATCH

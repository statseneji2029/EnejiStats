"""
Match-day lineup management API.
Persists club-owned tactical lineups independently from match/stat request submission.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import hashlib
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ConfigDict
from bson import ObjectId
from services.stats_request_alignment import canonical_match_id
from services import positions as _positions
from services.match_lifecycle_service import MatchLifecycle, LifecycleError
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
router = APIRouter(prefix="/api", tags=["matchday-lineups"])
database = clubs_collection = players_collection = club_squads_collection = None
match_fixtures_collection = match_requests_collection = stats_requests_collection = matches_collection = notifications_collection = None
get_current_user = normalize_role = MongoJSONResponse = MongoSerializer = logger = None
_DEPS_READY = False
_LINEUP_INDEXES_READY = False
_match_lifecycle = None
FORMATION_SLOTS = {
    "4-3-3": ["LW","ST","RW","LCM","CM","RCM","LB","LCB","RCB","RB","GK"],
    "4-4-2": ["LS","RS","LM","LCM","RCM","RM","LB","LCB","RCB","RB","GK"],
    "4-2-3-1": ["ST","LW","CAM","RW","LDM","RDM","LB","LCB","RCB","RB","GK"],
    "3-5-2": ["LS","RS","LWB","LCM","CDM","RCM","RWB","LCB","CB","RCB","GK"],
    "3-4-3": ["LW","ST","RW","LM","LCM","RCM","RM","LCB","CB","RCB","GK"],
    "4-1-4-1": ["ST","LM","LCM","RCM","RM","CDM","LB","LCB","RCB","RB","GK"],
    "5-3-2": ["LS","RS","LCM","CM","RCM","LWB","LCB","CB","RCB","RWB","GK"],
    "4-5-1": ["ST","LM","LCM","CM","RCM","RM","LB","LCB","RCB","RB","GK"],
}

DEFAULT_TZ = "Africa/Lagos"
ALIAS_FIELDS = ("match_id", "matchId", "fixture_id", "fixtureId", "reference_id", "referenceId", "request_id", "requestId", "id")
CANONICAL_ID_FIELDS = ("match_id", "fixture_id", "fixtureId", "matchId", "reference_id", "referenceId", "request_id", "requestId", "id", "_id")
ACCEPTED_REQUEST = ("accepted", "approved", "confirmed")
HIDDEN_STATUSES = {"cancelled", "canceled", "declined", "rejected"}
CLOSED_STATUSES = HIDDEN_STATUSES | {"postponed", "abandoned", "suspended", "completed", "finished", "played", "live", "in_progress"}
SUBMITTED_STATUSES = ["submitted", "accepted", "published"]
DCO_ACTIVE_STATUSES = {"assigned", "accepted", "mounted", "in_progress", "tracking"}
DCO_OWNER_FIELDS = ("assigned_dco_id", "assignedDcoId", "dco_id", "dcoId", "data_scout_id", "dataScoutId", "assignee_id", "assigneeId")
NAME_COLLATION = {"locale": "en", "strength": 2}
RECENT_DAYS = 7          # kicked-off fixtures stay listed (locked) for this long
PRIVATE_FIXTURE_KEYS = ("lineups", "home_lineup", "away_lineup", "home_squad", "away_squad")
# SECTION END: CONFIGURATION AND CONSTANTS

# ==============================================================================
# SECTION START: HELPERS (PART 1)
# ==============================================================================
def _setup_dependencies(g):
    global database, clubs_collection, players_collection, club_squads_collection
    global match_fixtures_collection, match_requests_collection, stats_requests_collection, matches_collection
    global get_current_user, normalize_role, MongoJSONResponse, MongoSerializer, logger, _DEPS_READY, _match_lifecycle
    global notifications_collection
    database = g.get("database")
    if database is None: raise RuntimeError("Database not injected into matchday_lineup_routes")
    clubs_collection = g.get("clubs_collection")
    if clubs_collection is None: clubs_collection = database["clubs"]
    players_collection = g.get("players_collection")
    if players_collection is None: players_collection = database["players"]
    club_squads_collection = g.get("club_squads_collection")
    if club_squads_collection is None: club_squads_collection = database["club_squads"]
    match_fixtures_collection = g.get("match_fixtures_collection")
    if match_fixtures_collection is None: match_fixtures_collection = database["match_fixtures"]
    match_requests_collection = g.get("match_requests_collection")
    if match_requests_collection is None: match_requests_collection = database["match_requests"]
    stats_requests_collection = g.get("stats_requests_collection")
    if stats_requests_collection is None: stats_requests_collection = database["stats_requests"]
    # The admin Match Centre writes canonical fixtures to `matches`; older
    # club workflows may still use `match_fixtures`. Read both without
    # requiring a duplicate mirror write.
    matches_collection = g.get("matches_collection")
    if matches_collection is None: matches_collection = database["matches"]
    get_current_user = g.get("get_current_user")
    normalize_role = g.get("normalize_role")
    MongoJSONResponse = g.get("MongoJSONResponse")
    MongoSerializer = g.get("MongoSerializer")
    logger = g.get("logger")
    notifications = g.get("notifications_collection")
    if notifications is None: notifications = database["notifications"]
    notifications_collection = notifications
    _match_lifecycle = MatchLifecycle(matches=matches_collection, clubs=clubs_collection,
                                      requests=match_requests_collection, legacy_fixtures=match_fixtures_collection,
                                      notifications=notifications, logger=logger)
    _DEPS_READY = True

async def _index(collection, keys, **options):
    """Unique constraints are mandatory; never mark them ready after failure."""
    try:
        await collection.create_index(keys, **options)
    except Exception as exc:
        if options.get("unique"):
            raise RuntimeError(f"Required unique index {options.get('name', keys)} failed; run the matchday duplicate migration first: {exc}") from exc
        if logger: logger.warning(f"Non-unique matchday index {keys} was not created: {exc}")

async def _ensure_lineup_indexes():
    global _LINEUP_INDEXES_READY
    if _LINEUP_INDEXES_READY:
        return
    lineups = database["matchday_lineups"]
    await _index(lineups, [("club_id", 1), ("match_id", 1)], unique=True,
                 partialFilterExpression={"club_id": {"$type": "string"}, "match_id": {"$type": "string"}},
                 name="uniq_matchday_lineup_club_match")
    await _index(lineups, [("club_id", 1), ("updated_at", -1)], name="idx_matchday_lineups_club_updated")
    await _index(lineups, [("club_id", 1), ("fixture_id", 1)])
    await _index(database["matchday_squads"], [("club_id", 1), ("match_id", 1)], unique=True,
                 partialFilterExpression={"club_id": {"$type": "string"}, "match_id": {"$type": "string"}},
                 name="uniq_matchday_squad_club_match")
    await _index(database["matchday_squads"], [("club_id", 1), ("updated_at", -1)], name="idx_matchday_squads_club_updated")
    for collection in (matches_collection, match_fixtures_collection, match_requests_collection):
        for field in ALIAS_FIELDS:
            await _index(collection, [(field, 1)])
    for collection in (matches_collection, match_fixtures_collection):
        for side in ("home", "away"):
            await _index(collection, [(f"{side}_club_id", 1), ("match_date", 1)])
            await _index(collection, [(f"{side}_team_id", 1), ("match_date", 1)])
            await _index(collection, [(f"{side}_team", 1)], collation=NAME_COLLATION, name=f"idx_{side}_team_ci")
    for field in ("requesting_club_id", "requested_club_id", "club_id"):
        await _index(match_requests_collection, [(field, 1), ("status", 1)])
    _LINEUP_INDEXES_READY = True


def _id(value):
    return str(value or "").strip()

def _role(user):
    role = (user or {}).get("role") or (user or {}).get("user_type") or ""
    try: return normalize_role(role) if normalize_role else str(role).lower()
    except Exception: return str(role).lower()

def _status(doc):
    return str((doc or {}).get("status") or "").strip().lower().replace("-", "_")

def _variants(values):
    """String and ObjectId forms of each ID, so either storage type matches."""
    out = []
    for value in sorted({_id(v) for v in values} - {""}):
        out.append(value)
        if ObjectId.is_valid(value): out.append(ObjectId(value))
    return out

def _any_of(fields, values):
    wanted = _variants(values)
    return {"$or": [{field: {"$in": wanted}} for field in fields]}

def _keys(doc):
    return {_id(doc.get(f)) for f in ALIAS_FIELDS + ("_id",)} - {""}

def _canonical_id(doc):
    return next((_id(doc.get(f)) for f in CANONICAL_ID_FIELDS if _id(doc.get(f))), "")


def _auth_club(user, uid):
    role = _role(user)
    if role in ("admin", "supervisor"): return
    if role != "club": raise HTTPException(403, "Club access required")
    if not any(_id(user.get(k)) == uid for k in ("club_id", "user_id", "unique_id", "_id")):
        raise HTTPException(403, "Access denied")

async def _club(uid):
    doc = await clubs_collection.find_one(_any_of(("club_id", "user_id", "_id"), [uid]))
    if not doc: raise HTTPException(404, "Club not found")
    return doc

def _club_identity(uid, club):
    ids = {_id(v) for v in (uid, club.get("club_id"), club.get("user_id"), club.get("_id"))} - {""}
    return ids, str(club.get("club_name") or club.get("name") or "").strip()


def _canonical_club_id(uid, club):
    return _id((club or {}).get("club_id") or (club or {}).get("user_id") or
               (club or {}).get("unique_id") or (club or {}).get("_id") or uid)

def _side_of(fixture, own_ids, name):
    return MatchLifecycle.side_for(fixture, own_ids, [name])

def _team_side(fixture, uid, club):
    side = _side_of(fixture, *_club_identity(uid, club))
    if not side: raise HTTPException(403, "This club is not a participant in the selected fixture")
    return side

def _legacy_request_alias(doc):
    """Read-only adapter: the ID old records may have been saved under. Never a fixture."""
    mine, other = doc.get("requesting_club_name") or "", doc.get("requested_club_name") or ""
    if str(doc.get("team_position") or "").lower() == "away":
        mine, other = other, mine
    return _id(canonical_match_id(doc.get("match_date") or doc.get("date"), mine, other))

async def _resolve(match_id, own_ids=()):
    """Shared canonical match resolver; tracking requests are never fixtures."""
    try:
        doc, _side = await _match_lifecycle.resolve_canonical_match_for_club(list(own_ids), match_id)
        return doc, "matches"
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))

async def _aliases(fixture, requested=""):
    """Every ID under which records for this match may have been saved."""
    keys = _keys(fixture) | ({_id(requested)} - {""})
    query = _any_of(("match_id", "reference_id", "request_id", "_id"), keys)
    for collection in (match_fixtures_collection, match_requests_collection):
        for row in await collection.find(query).limit(10).to_list(length=10):
            keys |= _keys(row)
            if collection is match_requests_collection:
                keys.add(_legacy_request_alias(row))
    return keys - {""}

def _shape(doc, source, side=None):
    """The fixture fields the club dashboard Matchday Lineup view consumes."""
    # Public fixture metadata only. Never expose internal personnel assignments,
    # request references, actors, or either club's private squad/lineup payload.
    public_fields = ("_id", "venue_id", "venue_name", "venue_address", "venue_detailed_address",
                     "venue_city", "venue_state", "venue_country", "location", "competition_id",
                     "competition_type", "match_type", "notes", "created_at")
    item = {k: doc.get(k) for k in public_fields if doc.get(k) is not None}
    for team in ("home", "away"):
        item[f"{team}_team"] = doc.get(f"{team}_team") or doc.get(f"{team}_club_name") or ""
        item[f"{team}_club_id"] = _id(doc.get(f"{team}_club_id") or doc.get(f"{team}_team_id"))
    date = str(doc.get("match_date") or doc.get("date") or "")[:10]
    time = str(doc.get("match_time") or doc.get("kickoff_time") or doc.get("time") or "")[:5]
    zone = doc.get("match_timezone") or doc.get("timezone") or DEFAULT_TZ
    competition = doc.get("competition") or doc.get("competition_name") or ""
    kickoff = _kickoff_datetime(doc)
    status = _status(doc)
    kickoff_passed = kickoff is not None and datetime.now(kickoff.tzinfo) >= kickoff
    editable = status not in CLOSED_STATUSES and kickoff is not None and not kickoff_passed
    reason = (f"Match is {status}" if status in CLOSED_STATUSES else
              "Scheduled kickoff has passed" if kickoff_passed else
              "A valid scheduled kickoff is required" if kickoff is None else "")
    item.update({
        "match_id": _canonical_id(doc), "match_date": date, "match_time": time,
        "match_timezone": zone, "timezone": zone,
        "kickoff_at": kickoff.isoformat() if kickoff and time else None,
        "venue": doc.get("venue") or doc.get("venue_name") or "",
        "category": doc.get("category") or "", "competition": competition,
        "competition_type": doc.get("competition_type") or "", "match_type": doc.get("match_type") or "",
        "tracking_agreement": doc.get("tracking_agreement") or doc.get("tracking_type") or doc.get("tracking_requirement") or "no_tracking",
        "source_type": doc.get("source_type") or doc.get("lifecycle_source") or "legacy",
        "fixture_source": source,
        "status": status or "scheduled", "editable": editable, "editability_reason": reason,
    })
    if side: item["side"] = side
    return item
# SECTION END: HELPERS (PART 1)

# ==============================================================================
# SECTION START: ROUTES (PART 1)
# ==============================================================================
@router.get("/club/{uid}/matchday-fixtures")
async def list_matchday_fixtures(uid: str, request: Request):
    user = await get_current_user(request); _auth_club(user, uid)
    club = await _club(uid)
    own_ids, name = _club_identity(uid, club)
    await _ensure_lineup_indexes()
    seen, result = set(), []

    def emit(doc, source):
        keys = _keys(doc) | {_canonical_id(doc)}
        if keys & seen: return
        seen.update(keys)   # hidden records still shadow older copies of themselves
        side = _side_of(doc, own_ids, name)
        if side and _status(doc) not in HIDDEN_STATUSES:
            result.append(_shape(doc, source, side))

    for doc in await _match_lifecycle.matches_for_club(own_ids, name, since_days=RECENT_DAYS):
        emit(doc, "matches")
    result.sort(key=lambda f: (f["match_date"], f["match_time"]))
    return MongoJSONResponse(MongoSerializer.serialize_value(result))
# SECTION END: ROUTES (PART 1)

# ==============================================================================
# SECTION START: HELPERS (PART 2)
# ==============================================================================
async def _allowed_players(uid, club_ids=None):
    ids, records = set(), {}
    club_ids = list(club_ids or [uid])
    doc = await club_squads_collection.find_one({"$or":[{"club_id":{"$in":club_ids}},{"user_id":{"$in":club_ids}}]})
    for p in ((doc or {}).get("players") or (doc or {}).get("squad") or []):
        if isinstance(p, dict):
            pid = _id(p.get("player_id") or p.get("user_id") or p.get("_id") or p.get("id"))
            state = str(p.get("status") or "active").strip().lower()
            if pid and state not in {"inactive", "suspended", "released", "deleted", "blocked", "archived"}:
                ids.add(pid); records[pid] = p
        elif p: ids.add(_id(p))
    cursor = players_collection.find({"$or":[{"club_id":{"$in":club_ids}},{"current_club_id":{"$in":club_ids}}]})
    for p in await cursor.limit(1500).to_list(length=1500):
        pid = _id(p.get("player_id") or p.get("user_id") or p.get("_id"))
        state = str(p.get("status") or "active").strip().lower()
        if pid and state not in {"inactive", "suspended", "released", "deleted", "blocked", "archived"}:
            ids.add(pid); records[pid] = p
    return ids, records

def _kickoff_datetime(fixture):
    date = str(fixture.get("match_date") or fixture.get("date") or "")[:10]
    time = str(fixture.get("match_time") or fixture.get("kickoff_time") or fixture.get("time") or "00:00")[:5]
    try: tz = ZoneInfo(fixture.get("match_timezone") or fixture.get("timezone") or DEFAULT_TZ)
    except Exception: return None
    try: return datetime.fromisoformat(f"{date}T{time}").replace(tzinfo=tz)
    except Exception: return None

def _ensure_before_kickoff(fixture):
    kickoff = _kickoff_datetime(fixture)
    if kickoff is None:
        raise HTTPException(422, "This match has no valid scheduled date and kickoff time")
    if datetime.now(kickoff.tzinfo) >= kickoff:
        raise HTTPException(409, "Lineup editing is closed because the scheduled kickoff time has passed")

class LineupPayload(BaseModel):
    formation: str = "4-3-3"
    starters: List[Dict[str, Any]] = Field(default_factory=list)
    substitutes: List[Dict[str, Any]] = Field(default_factory=list)
    captain_id: Optional[str] = None
    goalkeeper_id: Optional[str] = None
    notes: Optional[str] = None
    status: str = "submitted"
    expected_revision: Optional[int] = None
    model_config = ConfigDict(extra="allow")

def _fixture_substitute_limit(fixture):
    """Named-substitute limit: friendlies are open-ended; official competitions allow up to 9."""
    parts = [
        fixture.get("match_type"), fixture.get("fixture_type"), fixture.get("competition_type"),
        fixture.get("type"), fixture.get("competition_name"), fixture.get("competition"),
        fixture.get("stage"), fixture.get("round"),
    ]
    label = " ".join(str(value) for value in parts if value).lower()
    return None if "friendl" in label else 9


def _validate_payload(payload, allowed, submitting, max_substitutes=15):
    formation = str(payload.formation or "").strip()
    if formation not in FORMATION_SLOTS:
        raise HTTPException(422, "Select one of the supported football formations")
    starters, bench = payload.starters or [], payload.substitutes or []
    if submitting and len(starters) != 11:
        raise HTTPException(422, "A submitted starting lineup must contain exactly 11 players")
    if len(starters) > 11: raise HTTPException(422, "A starting lineup cannot exceed 11 players")
    if max_substitutes is not None and len(bench) > max_substitutes:
        raise HTTPException(422, f"A maximum of {max_substitutes} substitutes can be selected for this competition")
    ids = []
    for p in starters + bench:
        pid = _id(p.get("player_id") or p.get("id"))
        if not pid: raise HTTPException(422, "Every selected player must have a player ID")
        if pid not in allowed: raise HTTPException(403, "A selected player is not registered with this club")
        ids.append(pid)
    if len(ids) != len(set(ids)): raise HTTPException(422, "A player cannot appear more than once in the matchday squad")
    if submitting:
        if any(not _id(p.get("position") or p.get("slot")) for p in starters):
            raise HTTPException(422, "Every starting player must occupy a named pitch position")
        slots = [_id(p.get("slot_id") or p.get("position_slot")) for p in starters]
        if any(not s for s in slots) or len(slots) != len(set(slots)):
            raise HTTPException(422, "Every starting player must occupy a unique formation slot")
        if any(not slot.startswith(position + "-") for slot, position in zip(slots, [_id(p.get("position")).upper() for p in starters])):
            raise HTTPException(422, "Player positions must match their selected formation slots")
        positions = [_id(p.get("position")).upper() for p in starters]
        if sorted(positions) != sorted(FORMATION_SLOTS[formation]):
            raise HTTPException(422, "Starting player positions do not match the selected formation")
        starter_ids = {_id(p.get("player_id") or p.get("id")) for p in starters}
        if not payload.captain_id or payload.captain_id not in starter_ids:
            raise HTTPException(422, "The captain must be one of the starting XI")
        goalkeeper_starters = {_id(p.get("player_id") or p.get("id")) for p in starters if _id(p.get("position")).upper() == "GK"}
        if len(goalkeeper_starters) != 1 or not payload.goalkeeper_id or payload.goalkeeper_id not in goalkeeper_starters:
            raise HTTPException(422, "Select exactly one goalkeeper in the starting XI")
    return ids

async def _get_owned_record(collection_name, own_ids, canonical_id, aliases):
    """The club's record under the canonical ID, else under a legacy alias."""
    collection, club_ids = database[collection_name], {"club_id": {"$in": _variants(own_ids)}}
    for wanted in (_any_of(("match_id",), [canonical_id]), _any_of(("match_id", "fixture_id"), aliases)):
        rows = await collection.find({"$and": [club_ids, wanted]}).sort("updated_at", -1).limit(1).to_list(length=1)
        if rows: return rows[0]
    return None

async def _rekey(collection_name, record, canonical_id):
    """Move an alias-keyed record onto the canonical ID in place (never copies)."""
    if not record or record.get("match_id") == canonical_id: return record
    changes = {"match_id": canonical_id, "fixture_id": canonical_id}
    try:
        await database[collection_name].update_one({"_id": record["_id"]}, {"$set": changes})
    except Exception as exc:
        if getattr(exc, "code", None) == 11000:
            raise HTTPException(409, f"Conflicting legacy {collection_name} records require migration before editing")
        raise
    return {**record, **changes}

async def _club_context(uid, match_id, request):
    """Shared by lineup GET and PUT: authorise, resolve and load this club's own records."""
    user = await get_current_user(request); _auth_club(user, uid)
    if not _id(match_id): raise HTTPException(422, "A match identifier is required")
    club = await _club(uid)
    own_ids, _ = _club_identity(uid, club)
    await _ensure_lineup_indexes()
    doc, source = await _resolve(match_id, own_ids)
    if not doc: raise HTTPException(404, "Registered fixture or accepted match request not found")
    side = _team_side(doc, uid, club)
    fixture = _shape(doc, source, side)
    canonical_id = fixture["match_id"]
    if not canonical_id: raise HTTPException(422, "This match has no canonical match ID")
    aliases = await _aliases(doc, match_id)
    records = {}
    for name in ("matchday_lineups", "matchday_squads"):
        records[name] = await _rekey(name, await _get_owned_record(name, own_ids, canonical_id, aliases), canonical_id)
    return user, club, fixture, side, canonical_id, records
# SECTION END: HELPERS (PART 2)

# ==============================================================================
# SECTION START: ROUTES (PART 2)
# ==============================================================================
@router.get("/club/{uid}/matchday-lineups/{match_id}")
async def get_matchday_lineup(uid: str, match_id: str, request: Request):
    _, _, fixture, side, canonical_id, records = await _club_context(uid, match_id, request)
    doc = records["matchday_lineups"]
    if not doc:
        # Old published squads that hold an XI are shown as an unsaved lineup (revision 0).
        squad = records["matchday_squads"] or {}
        data = squad.get("lineup") or squad
        if data.get("starters") or data.get("substitutes"):
            doc = {**squad, "revision": 0, "revision_history": []}
    return MongoJSONResponse({"success": True, "match_id": canonical_id, "club_id": uid, "side": side,
                              "editable": fixture["editable"], "fixture": MongoSerializer.serialize_value(fixture),
                              "lineup": MongoSerializer.serialize_value(doc or {})})

@router.put("/club/{uid}/matchday-lineups/{match_id}")
async def save_matchday_lineup(uid: str, match_id: str, request: Request, payload: LineupPayload):
    """Create or replace the single submitted lineup document for this club/match.

    Draft payloads are deliberately rejected: unsent UI state must remain client-side.
    Updates use revision matching so stale tabs cannot silently overwrite newer data.
    """
    if str(payload.status or "submitted").strip().lower() not in {"submitted", "published"}:
        # Authorise before reporting anything about the request.
        _auth_club(await get_current_user(request), uid)
        raise HTTPException(422, "Drafts are not saved to the backend. Submit the completed matchday lineup.")

    user, club, fixture, side, canonical_id, records = await _club_context(uid, match_id, request)
    if _status(fixture) in CLOSED_STATUSES:
        raise HTTPException(409, f"This match is {_status(fixture)}; lineup editing is closed")
    _ensure_before_kickoff(fixture)

    own_ids, _ = _club_identity(uid, club)
    allowed, player_records = await _allowed_players(uid, list(own_ids))
    substitute_limit = _fixture_substitute_limit(fixture)
    _validate_payload(payload, allowed, True, substitute_limit)

    now = datetime.now(timezone.utc)
    existing = records["matchday_lineups"]
    current_revision = int((existing or {}).get("revision") or 0)
    expected_revision = payload.expected_revision

    def enrich(item, role):
        pid = _id(item.get("player_id") or item.get("id"))
        source = player_records.get(pid, {})
        registered = _positions.profile_positions(source)
        # A starter's match position is the formation slot the club placed them in (LCB, RM, ST …),
        # whatever position they are registered in. A substitute has no pitch position yet.
        match_position = _positions.canonical(item.get("position") or item.get("slot_id")) if role == "starter" else ""
        return {
            **item,
            "player_id": pid,
            "player_name": item.get("player_name") or item.get("name") or source.get("full_name") or source.get("name") or "",
            "role": role,
            "match_position": match_position,
            "position_category": _positions.category_of(match_position) if match_position else "",
            "registered_position": registered["primary_position"],
            "registered_position_display": registered["position_display"],
            "out_of_position": bool(match_position and registered["primary_position"]
                                    and match_position not in [registered["primary_position"], *registered["secondary_positions"]]),
        }

    normalized = {
        "formation": payload.formation,
        "starters": [enrich(player, "starter") for player in payload.starters],
        "substitutes": [enrich(player, "substitute") for player in payload.substitutes],
        "captain_id": payload.captain_id,
        "goalkeeper_id": payload.goalkeeper_id,
        "notes": payload.notes or "",
    }
    def saved(revision):
        return MongoJSONResponse({"success": True, "match_id": canonical_id, "status": "submitted", "revision": revision,
                                  "lineup": MongoSerializer.serialize_value(normalized), "message": "Lineup submitted successfully"})

    def unchanged(record):
        return bool(record) and record.get("status") == "submitted" and record.get("lineup") == normalized

    # A retried or double-clicked request returns the stored result without a new revision.
    if unchanged(existing) and expected_revision in (None, current_revision, current_revision - 1):
        return saved(current_revision)
    if existing and expected_revision is None:
        raise HTTPException(409, "expected_revision is required when updating a submitted lineup")
    if expected_revision is not None and expected_revision != current_revision:
        raise HTTPException(409, "The lineup has changed. Reload the latest version before submitting.")
    revision = current_revision + 1
    record = {
        "club_id": _canonical_club_id(uid, club),
        "club_name": club.get("club_name") or club.get("name") or "",
        "match_id": canonical_id,
        "fixture_id": canonical_id,
        "side": side,
        "home_team": fixture["home_team"],
        "away_team": fixture["away_team"],
        "match_date": fixture["match_date"],
        "match_time": fixture["match_time"],
        "match_timezone": fixture["match_timezone"],
        "lineup": normalized,
        "formation": payload.formation,
        "player_ids": [p["player_id"] for p in normalized["starters"] + normalized["substitutes"]],
        "starting_player_ids": [p["player_id"] for p in normalized["starters"]],
        "substitute_player_ids": [p["player_id"] for p in normalized["substitutes"]],
        "status": "submitted",
        "revision": revision,
        "updated_at": now,
        "updated_by": _id(user.get("user_id") or user.get("club_id") or uid),
        "submitted_at": now,
        "published_at": now,
        "revision_history": list((existing or {}).get("revision_history") or []),
    }
    if existing:
        history = record["revision_history"]
        history.append({
            "revision": current_revision,
            "status": existing.get("status", "draft"),
            "lineup": existing.get("lineup") or {},
            "saved_at": existing.get("updated_at") or existing.get("published_at"),
        })
        record["revision_history"] = history[-30:]
        result = await database["matchday_lineups"].update_one(
            {"_id": existing["_id"], "revision": existing.get("revision")},
            {"$set": record},
            upsert=False,
        )
        if result.modified_count != 1:
            raise HTTPException(409, "The lineup was updated by another user. Reload before submitting again.")
    else:
        record["revision_history"] = []
        try:
            await database["matchday_lineups"].insert_one(record)
        except Exception as exc:
            if getattr(exc, "code", None) == 11000:
                current = await database["matchday_lineups"].find_one({"club_id": uid, "match_id": canonical_id})
                if unchanged(current): return saved(int(current.get("revision") or 1))
                raise HTTPException(409, "A lineup already exists for this match. Reload it before submitting changes.")
            raise

    # Do not mirror this lineup into matchday_squads: the submitted lineup has
    # one authoritative document in matchday_lineups. The separate matchday
    # squad-list endpoint remains responsible for roster-pool management.
    await _sync_match_positions(canonical_id, records, normalized)
    await _notify_lineup_players(fixture, side, record["player_ids"], player_records)
    return saved(revision)
# SECTION END: ROUTES (PART 2)

# ==============================================================================
# SECTION START: HELPERS (PART 3)
# ==============================================================================
async def _sync_match_positions(canonical_id, records, normalized):
    """Carry each selected player's lineup position onto their open stats request and DCO assignment.

    The lineup stays the single authority (the tracker reads it again when it mounts); this copy
    only keeps request cards and assignment cards showing the same position without a join.
    Best effort: a failure here never fails the lineup submission.
    """
    match_ids = sorted({canonical_id} | {_id((records.get(name) or {}).get("match_id")) for name in records} - {""})
    closed = ["completed", "Completed", "cancelled", "Cancelled", "rejected", "Rejected", "declined", "Declined"]
    now = datetime.now(timezone.utc)
    for role, rows in (("starter", normalized["starters"]), ("substitute", normalized["substitutes"])):
        for row in rows:
            pid = row["player_id"]
            fields = {"match_position": row.get("match_position") or "", "lineup_role": role,
                      "match_position_source": "lineup", "match_position_updated_at": now}
            for name in ("stats_requests", "dco_assignments"):
                try:
                    await database[name].update_many(
                        {"match_id": {"$in": match_ids}, "player_id": pid, "status": {"$nin": closed}}, {"$set": fields})
                except Exception as exc:
                    if logger: logger.warning(f"Lineup position sync failed {name} match={canonical_id} player={pid}: {exc}")

async def _notify_lineup_players(fixture, side, player_ids, player_records):
    """One selection notice per player and match.

    Uses the same _id and event_key as the squad-pool route, so a player who
    was already notified there is not notified twice. Best effort only.
    """
    if notifications_collection is None:
        return
    match_id, home, away = fixture["match_id"], fixture["home_team"], fixture["away_team"]
    payload = {
        "match_id": match_id, "match_date": fixture["match_date"], "match_time": fixture["match_time"],
        "match_timezone": fixture["match_timezone"], "home_team": home, "away_team": away,
        "match_type": fixture.get("match_type") or fixture.get("competition") or "League",
        "venue_id": _id(fixture.get("venue_id")),
        "venue_name": fixture.get("venue_name") or fixture.get("venue") or "",
        "venue_address": fixture.get("venue_detailed_address") or fixture.get("venue") or "",
        "player_represents": side,
    }
    for pid in player_ids:
        player = player_records.get(pid) or {}
        event_key = f"matchday_squad_selected:{match_id}:{pid}"
        oid = ObjectId(hashlib.sha256(("player-notification:" + event_key).encode("utf-8")).hexdigest()[:24])
        try:
            await notifications_collection.update_one({"_id": oid}, {"$setOnInsert": {
                "player_id": pid, "unique_id": pid, "user_id": _id(player.get("user_id")) or pid,
                "user_type": "player", "type": "matchday_squad_selected",
                "title": "Selected for Matchday Squad",
                "message": f"You have been selected for {home} vs {away} on {fixture['match_date']} at {fixture['match_time']}. Open the Match Centre to request your match statistics.",
                "match_id": match_id, "action": "prefill_player_stats_request",
                "action_url": "/match-centre",
                "action_payload": {**payload, "jersey_number": str(player.get("jersey_number") or player.get("jerseyNumber") or "")},
                "event_key": event_key, "read": False, "created_at": datetime.now(timezone.utc),
            }}, upsert=True)
        except Exception as exc:
            if logger: logger.warning(f"Lineup notification failed match={match_id} player={pid}: {exc}")

def _dco_user(user):
    role = _role(user)
    if role not in ("dco", "admin", "supervisor"):
        raise HTTPException(403, "DCO access required")
    identifier = next((_id((user or {}).get(k)) for k in ("dco_id", "data_scout_id", "user_id", "_id", "id") if _id((user or {}).get(k))), "")
    if not identifier and role == "dco":
        raise HTTPException(403, "DCO identity could not be verified")
    return role, identifier

async def _find_assignment(*clauses):
    # stats_requests is the sole authoritative assignment/request record.
    return await database["stats_requests"].find_one({"$and": list(clauses)})

async def _match_aliases(match_id):
    doc = await _match_lifecycle.find_canonical_match(match_id)
    if not doc: return _id(match_id), {_id(match_id)}
    return _canonical_id(doc), await _aliases(doc, match_id)

async def _submitted_lineups(canonical_id, aliases):
    """Submitted lineups only, one per side, preferring the canonical record."""
    query = {"$and": [_any_of(("match_id",), aliases), {"status": {"$in": SUBMITTED_STATUSES}}]}
    rows = await database["matchday_lineups"].find(query).sort("updated_at", -1).limit(20).to_list(length=20)
    rows.sort(key=lambda row: row.get("match_id") != canonical_id)
    by_side = {}
    for row in rows:
        by_side.setdefault(row.get("side") or _id(row.get("club_id")), row)
    return list(by_side.values())
# SECTION END: HELPERS (PART 3)

# ==============================================================================
# SECTION START: ROUTES (PART 3)
# ==============================================================================
@router.get("/dco/assignments/{assignment_id}/matchday-lineups")
async def dco_assignment_matchday_lineups(assignment_id: str, request: Request):
    """Return only submitted club lineups for an accepted assignment owned by this DCO."""
    role, identifier = _dco_user(await get_current_user(request))
    linked = _any_of(("assignment_id", "assignmentId", "request_id", "requestId", "stats_request_id",
                      "statsRequestId", "reference_id", "referenceId", "id", "_id"), [assignment_id])
    assignment = await _find_assignment(linked, _any_of(DCO_OWNER_FIELDS, [identifier])) if identifier else None
    if role in ("admin", "supervisor") and assignment is None:
        # Elevated roles may inspect a known assignment, but still cannot request
        # arbitrary match lineups without a concrete assignment record.
        assignment = await _find_assignment(linked)
    if not assignment:
        raise HTTPException(404, "Assignment not found or not assigned to this DCO")
    if role == "dco" and _status(assignment) not in DCO_ACTIVE_STATUSES:
        raise HTTPException(409, "Accept this assignment before loading its club lineup")

    match = assignment.get("match") or assignment.get("fixture") or {}
    match_id = _id(assignment.get("match_id") or assignment.get("matchId") or
                   assignment.get("fixture_id") or assignment.get("fixtureId") or
                   assignment.get("reference_id") or assignment.get("referenceId") or
                   match.get("match_id") or match.get("id") or assignment.get("request_id"))
    if not match_id:
        raise HTTPException(422, "The assignment does not contain a linked match ID")

    canonical_id, aliases = await _match_aliases(match_id)
    rows = await _submitted_lineups(canonical_id, aliases)
    return MongoJSONResponse({"success": True, "assignment_id": assignment_id, "match_id": canonical_id,
                              "lineups": MongoSerializer.serialize_value(rows)})

@router.get("/dco/matchday-lineups/{match_id}")
async def dco_matchday_lineups(match_id: str, request: Request):
    role, identifier = _dco_user(await get_current_user(request))
    canonical_id, aliases = await _match_aliases(match_id)
    if role == "dco":
        linked = _any_of(("match_id", "matchId", "fixture_id", "fixtureId", "reference_id", "referenceId"), aliases)
        assignment = await _find_assignment(linked, _any_of(DCO_OWNER_FIELDS, [identifier]))
        if not assignment:
            raise HTTPException(403, "This match is not linked to an assignment owned by this DCO")
        if _status(assignment) not in DCO_ACTIVE_STATUSES:
            raise HTTPException(409, "Accept this assignment before viewing its submitted lineups")
    rows = await _submitted_lineups(canonical_id, aliases)
    return MongoJSONResponse({"success": True, "match_id": canonical_id, "lineups": MongoSerializer.serialize_value(rows)})
# SECTION END: ROUTES (PART 3)

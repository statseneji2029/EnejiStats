"""
ENEJISTATS -- Agent Dashboard Routes
=====================================
Standalone FastAPI router module covering every API endpoint consumed by
the Agent Dashboard HTML interface.

ROUTES COVERED
--------------
  GET    /api/agent/available-players                 -- free/expiring players for scouting
  GET    /api/agent/search-players                    -- owned by agent_discovery_routes.py (single registration)
  GET    /api/agent/{agent_id}/players                -- agent roster + summary stats
  POST   /api/agent/{agent_id}/players                -- add player to roster
  GET    /api/agent/{agent_id}/notifications          -- notification list + unread count
  PATCH  /api/agent/{agent_id}/notifications/read-all -- mark all notifications read
  GET    /api/agent/{agent_id}/profile                -- full agent profile object
  GET    /api/agent/{agent_id}/reports                -- agent report list
  POST   /api/agent/{agent_id}/reports                -- generate a new report
  GET    /api/agent/{agent_id}/contracts              -- player contract history
  POST   /api/agent/{agent_id}/proposals              -- send proposal to a player
  GET    /api/agent/{agent_id}/proposals              -- list of sent proposals
  DELETE /api/agent/{agent_id}/proposals/{request_id} -- cancel a pending proposal
  GET    /api/agent/{agent_id}/subscription           -- current subscription status
  GET    /api/agent/{agent_id}/subscription/history   -- subscription history (payment APIs live in pricing_module.py)
  PATCH  /api/agent/{agent_id}/settings               -- update editable profile fields
  GET    /api/agent/{agent_id}/tokens                 -- agent token balance
  POST   /api/agent/{agent_id}/tokens/credit          -- credit tokens from agent to contracted player

HOW TO INTEGRATE IN main.py
----------------------------
    import agent_dashboard_routes as _agent_dash
    _agent_dash._setup_dependencies(globals())
    app.include_router(_agent_dash.router)

WHY THIS PATTERN -- CIRCULAR IMPORT EXPLAINED
---------------------------------------------
No import from main at module-level -- avoids circular imports.
All shared state (collections, helpers, pricing constants) is injected
by _setup_dependencies() which is called by main.py AFTER main.py has
fully executed and all symbols are bound in its namespace.

ROUTE ORDER MATTERS
--------------------
Static path segments (e.g. /api/agent/available-players) are always
declared BEFORE parameterised routes (/api/agent/{agent_id}/...) so
FastAPI does not mistakenly capture the literal string "available-players"
as an agent_id value.

AGENT-ID SEMANTICS
-------------------
The {agent_id} path parameter is the human-readable business ID stored
in agents_collection["agent_id"] (e.g. "AG-202506-A3F9C1").  It is NOT
the MongoDB ObjectId.  The JWT "sub" field holds the ObjectId string,
which _resolve_agent() uses to fetch the document; the business agent_id
is then compared to guard cross-agent access.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
# ============================================================
# STANDARD-LIBRARY & THIRD-PARTY IMPORTS ONLY
from services.pricing_module import adjust_token_wallet
# (No import from main -- circular import avoided)
# ============================================================

from services import positions as _positions
from services import privacy as _privacy
import secrets
from datetime import datetime
from typing import Any, Dict, List, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
# SECTION END: IMPORTS AND SETUP

# ============================================================
# END: IMPORTS
# ============================================================

# ============================================================
# START: MODULE CONFIGURATION / CANONICAL DEPENDENCY CONTRACT
# ============================================================
# MODULE-LEVEL PLACEHOLDERS  (all filled by _setup_dependencies)
# ============================================================

# ==============================================================================
# SECTION START: Database handle
# ==============================================================================
database = None
# SECTION END: Database handle

# ==============================================================================
# SECTION START: Collections
# ==============================================================================
agents_collection            = None
players_collection           = None
notifications_collection     = None
reports_collection           = None
proposals_collection         = None
agent_contracts_collection   = None  # written-to when a proposal is sent; read by player contracts endpoint
subscriptions_collection     = None
transactions_collection      = None
payment_intents_collection   = None
subscription_audit_collection = None
# SECTION END: Collections

# ==============================================================================
# SECTION START: Token collections (agent token ledger + player token ledger)
# ==============================================================================
# Used by GET /api/agent/{id}/tokens and POST /api/agent/{id}/tokens/credit
agent_tokens_collection       = None
player_tokens_collection      = None   # player-side token balances (same coll as player_dashboard)
token_transactions_collection = None   # unified token transaction log
# SECTION END: Token collections (agent token ledger + player token ledger)

# ==============================================================================
# SECTION START: Canonical authentication / authorization services
# ==============================================================================
get_current_user = None
get_agent_user = None
generate_user_id = None
normalize_role = None
role_collection = None
ROLE_COLLECTION_MAP = None
CANONICAL_ROLES = None
TOKEN_ELIGIBLE_ROLES = None
# SECTION END: Canonical authentication / authorization services

# ==============================================================================
# SECTION START: Business-logic helpers
# ==============================================================================
MongoSerializer      = None
logger               = None
# SECTION END: Business-logic helpers

# ==============================================================================
# SECTION START: Pricing data
# ==============================================================================

_DEPS_READY = False
# SECTION END: Pricing data


# ==============================================================================
# SECTION START: START: CANONICAL DEPENDENCY INJECTION
# ==============================================================================
# DEPENDENCY INJECTION -- called once by main.py
# ============================================================

def _setup_dependencies(main_globals: dict) -> None:
    """
    Inject canonical services and module-specific collections from main.py.

    main.py remains the single source of truth for authentication, role
    metadata, public IDs, permissions, serialization, timestamps, and
    database initialization.  This module only owns agent-dashboard domain
    behavior.
    """
    global _DEPS_READY
    global database
    global agents_collection, players_collection
    global notifications_collection, reports_collection, proposals_collection, agent_contracts_collection
    global subscriptions_collection, transactions_collection, payment_intents_collection, subscription_audit_collection
    global agent_tokens_collection, player_tokens_collection, token_transactions_collection
    global get_current_user, get_agent_user, normalize_role, role_collection, generate_user_id
    global ROLE_COLLECTION_MAP, CANONICAL_ROLES, TOKEN_ELIGIBLE_ROLES
    global MongoSerializer, logger

    if _DEPS_READY:
        return

    _m = main_globals

    def _require(key: str):
        if key not in _m:
            raise RuntimeError(
                f"[agent_dashboard] _setup_dependencies: required symbol "
                f"'{key}' is missing from main.py globals."
            )
        return _m[key]

    # Canonical platform dependencies.
    database = _require("database")
    agents_collection = _require("agents_collection")
    players_collection = _require("players_collection")
    notifications_collection = _require("notifications_collection")
    transactions_collection = _require("transactions_collection")
    payment_intents_collection = _m.get("payment_intents_collection")
    if payment_intents_collection is None:
        payment_intents_collection = database["payment_intents"]
    subscription_audit_collection = _m.get("subscription_audit_collection")
    if subscription_audit_collection is None:
        subscription_audit_collection = database["subscription_audit"]
    get_current_user = _require("get_current_user")
    get_agent_user = _require("get_agent_user")
    generate_user_id = _require("generate_user_id")
    normalize_role = _require("normalize_role")
    role_collection = _require("role_collection")
    ROLE_COLLECTION_MAP = _require("ROLE_COLLECTION_MAP")
    CANONICAL_ROLES = _require("CANONICAL_ROLES")
    TOKEN_ELIGIBLE_ROLES = _require("TOKEN_ELIGIBLE_ROLES")
    MongoSerializer = _require("MongoSerializer")
    logger = _require("logger")

    # Module/domain collections: consume canonical main.py objects when
    # available; otherwise resolve only the module-specific collection names.
    subscriptions_collection = _m.get("subscriptions_collection")
    if subscriptions_collection is None:
        subscriptions_collection = database["subscriptions"]

    reports_collection = _m.get("reports_collection")
    if reports_collection is None:
        reports_collection = database["agent_reports"]

    proposals_collection = _m.get("proposals_collection")
    if proposals_collection is None:
        proposals_collection = database["agent_proposals"]

    agent_contracts_collection = _m.get("agent_contracts_collection")
    if agent_contracts_collection is None:
        agent_contracts_collection = database["agent_contracts"]

    agent_tokens_collection = _m.get("agent_tokens_collection")
    if agent_tokens_collection is None:
        agent_tokens_collection = database["agent_tokens"]

    player_tokens_collection = _m.get("player_tokens_collection")
    if player_tokens_collection is None:
        player_tokens_collection = database["player_tokens"]

    token_transactions_collection = _m.get("token_transactions_collection")
    if token_transactions_collection is None:
        token_transactions_collection = database["token_transactions"]

    _DEPS_READY = True
    logger.debug("[agent_dashboard] canonical dependency injection complete")
# SECTION END: START: CANONICAL DEPENDENCY INJECTION


# ==============================================================================
# SECTION START: ROUTER
# ==============================================================================

router = APIRouter()
# SECTION END: ROUTER


# ============================================================
# END: CANONICAL DEPENDENCY INJECTION
# ============================================================

# ==============================================================================
# SECTION START: START: PYDANTIC MODELS
# ==============================================================================

class AddPlayerRequest(BaseModel):
    name:              str
    position:          str
    club:              Optional[str] = None
    nationality:       Optional[str] = None
    dob:               Optional[str] = None
    marketValue:       Optional[int] = None
    contractStartDate: Optional[str] = None
    contractEndDate:   Optional[str] = None


class GenerateReportRequest(BaseModel):
    type:     str
    playerId: Optional[str] = None
    notes:    Optional[str] = None


class ProposalRequest(BaseModel):
    playerId:          str
    proposedStartDate: str
    proposedEndDate:   str
    message:           Optional[str] = None


class SettingsRequest(BaseModel):
    phone:     Optional[str] = None
    whatsapp:  Optional[str] = None
    website:   Optional[str] = None
    instagram: Optional[str] = None
    linkedin:  Optional[str] = None
    bio:       Optional[str] = None


class CreditTokensRequest(BaseModel):
    """Request body for POST /api/agent/{agent_id}/tokens/credit."""
    playerId:    str
    amount:      int             # number of tokens to credit
    description: Optional[str] = None
# SECTION END: START: PYDANTIC MODELS


# ============================================================
# END: PYDANTIC MODELS
# ============================================================

# ==============================================================================
# SECTION START: START: MODULE-SPECIFIC HELPERS / AUTHORIZATION INTEGRATION
# ==============================================================================

async def _resolve_agent(request: Request) -> Dict[str, Any]:
    """Resolve the authenticated agent through main.py's canonical guard."""
    agent = await get_agent_user(request)
    return MongoSerializer.serialize_document(agent)


def _guard_agent_id(authenticated_agent: Dict[str, Any], agent_id: str) -> None:
    """Prevent cross-agent access using the canonical public agent_id."""
    own_id = (
        authenticated_agent.get("agent_id")
        or authenticated_agent.get("user_id")
        or authenticated_agent.get("unique_id")
    )
    if own_id != agent_id:
        raise HTTPException(status_code=403, detail="Access denied")


def _compute_contract_status(contract: Optional[Dict[str, Any]]) -> str:
    """Derive contract status from a contract object's end date."""
    if not contract:
        return "none"

    end_raw = contract.get("end_date") or contract.get("endDate")
    if not end_raw:
        return "none"

    try:
        if isinstance(end_raw, datetime):
            end = MongoSerializer.ensure_timezone_aware(end_raw)
        else:
            end = datetime.fromisoformat(str(end_raw).replace("Z", "+00:00"))
            end = MongoSerializer.ensure_timezone_aware(end)

        now = MongoSerializer.now_utc()
        if end < now:
            return "expired"
        if (end - now).days <= 60:
            return "expiring_soon"
        return "active"
    except (TypeError, ValueError, OverflowError):
        return "none"


def _resolve_player_name(p: Dict[str, Any]) -> str:
    """Build a display name while reading canonical fields before legacy aliases."""
    first = (p.get("first_name") or p.get("firstName") or "").strip()
    middle = (p.get("middle_name") or p.get("middleName") or "").strip()
    last = (p.get("last_name") or p.get("lastName") or "").strip()

    if first or last:
        return " ".join(x for x in (first, middle, last) if x)

    return (
        p.get("name")
        or p.get("full_name")
        or p.get("fullName")
        or ""
    )


def _serialize_player(p: Dict[str, Any]) -> Dict[str, Any]:
    """Serialize a player into the stable Agent Dashboard response shape."""
    contract = p.get("contract") or {}
    contract_status = _compute_contract_status(contract)

    player_id = (
        p.get("player_id")
        or p.get("user_id")
        or str(p.get("_id", ""))
    )

    # Registered positions in the platform format: primary outside the bracket, secondary inside.
    _registered = _positions.profile_positions(p)
    position = _registered["position_display"] or ""
    club = (
        p.get("current_club")
        or p.get("club")
        or p.get("currentClub")
        or None
    )
    dob = (
        p.get("date_of_birth")
        or p.get("dob")
        or p.get("dateOfBirth")
        or None
    )
    photo_url = p.get("photo_url") or p.get("photoUrl") or None
    category = (
        p.get("playing_category")
        or p.get("playingCategory")
        or p.get("category")
        or p.get("level")
        or None
    )

    card = {
        "id": player_id,
        "name": _resolve_player_name(p),
        "position": position,
        "club": club,
        "nationality": p.get("nationality") or None,
        "dob": dob,
        "marketValue": p.get("market_value") if p.get("market_value") is not None else p.get("marketValue"),
        "photoUrl": photo_url,
        "category": category,
        "contractStatus": contract_status,
        "contract": {
            "startDate": contract.get("start_date") or contract.get("startDate"),
            "endDate": contract.get("end_date") or contract.get("endDate"),
        } if contract else None,
    }
    # Hidden date of birth: agents see exactly what scouts, clubs and the public see.
    return _privacy.protect_player(card, p)



def _require_token_eligible(role: str) -> str:
    canonical_role = normalize_role(role)
    if canonical_role not in TOKEN_ELIGIBLE_ROLES:
        raise HTTPException(status_code=403, detail="This role is not eligible for tokens")
    return canonical_role
# SECTION END: START: MODULE-SPECIFIC HELPERS / AUTHORIZATION INTEGRATION


# ============================================================
# END: MODULE-SPECIFIC HELPERS / AUTHORIZATION INTEGRATION
# ============================================================

# ============================================================
# START: API ROUTES
# ============================================================
# IMPORTANT: static paths must be declared before parameterised
# ones so FastAPI routes them correctly.
# ============================================================


# ==============================================================================
# SECTION START: GET /api/agent/available-players
# Free / expiring players available for the agent to scout.
# MUST be declared before /api/agent/{agent_id}/... routes.
# ==============================================================================

@router.get("/api/agent/available-players")
async def get_available_players(request: Request):
    """
    Return players who are free agents or have expiring/expired contracts
    and are not already rostered by the calling agent.
    """
    agent     = await _resolve_agent(request)
    agent_id  = (
        agent.get("agent_id")
        or agent.get("id")
        or str(agent.get("_id", ""))
    )

    # Fetch all players NOT currently on this agent's books
    cursor = players_collection.find(
        {"$or": [{"agent_id": {"$exists": False}}, {"agent_id": {"$ne": agent_id}}]}
    )
    all_players = await cursor.to_list(length=500)

    # BF1: Batch-fetch all pending proposals from this agent in ONE query — eliminates N+1.
    # Build the set of player IDs from the fetched list so we scope the proposal query tightly.
    available_pids: List[str] = [
        p.get("player_id") or p.get("user_id") or str(p.get("_id", ""))
        for p in all_players
    ]
    pending_map: Dict[str, str] = {}
    if available_pids and proposals_collection is not None:
        pending_cursor = proposals_collection.find(
            {
                "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
                "status": "pending",
                "player_id": {"$in": available_pids},
            },
            {"player_id": 1, "request_id": 1, "_id": 1},
        )
        pending_docs = await pending_cursor.to_list(length=1000)
        for prop in pending_docs:
            pid = prop.get("player_id", "")
            rid = prop.get("request_id") or str(prop.get("_id", ""))
            if pid:
                pending_map[pid] = rid

    available: List[Dict[str, Any]] = []
    for p in all_players:
        contract = p.get("contract") or {}
        status   = _compute_contract_status(contract)
        if status in ("none", "expired", "expiring_soon"):
            serialized = _serialize_player(p)
            pid_key = serialized["id"]
            # BF1: attach pendingProposalId so the frontend can show the right UI state
            serialized["pendingProposalId"] = pending_map.get(pid_key) or None
            available.append(serialized)

    return JSONResponse({"players": available})
# SECTION END: GET /api/agent/available-players


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/players -- roster list + summary
# POST /api/agent/{agent_id}/players -- add player
# ==============================================================================

@router.get("/api/agent/{agent_id}/players")
async def get_agent_players(agent_id: str, request: Request):
    """
    Return the agent's full player roster with a summary block.

    Response:
        {
          "players": [ { id, name, position, club, nationality, dob,
                         marketValue, photoUrl, category,
                         contractStatus,
                         contract: { startDate, endDate } }, ... ],
          "summary": { total, active, expiringSoon, freeAgents }
        }
    """
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    cursor      = players_collection.find({"agent_id": agent_id})
    raw_players = await cursor.to_list(length=500)
    players     = [_serialize_player(p) for p in raw_players]

    total       = len(players)
    active      = sum(1 for p in players if p["contractStatus"] == "active")
    expiring    = sum(1 for p in players if p["contractStatus"] == "expiring_soon")
    free_agents = sum(1 for p in players if p["contractStatus"] in ("none", "expired"))

    return JSONResponse({
        "players": players,
        "summary": {
            "total":        total,
            "active":       active,
            "expiringSoon": expiring,
            "freeAgents":   free_agents,
        },
    })


@router.post("/api/agent/{agent_id}/players")
async def add_agent_player(
    agent_id: str,
    request: Request,
    body: AddPlayerRequest,
):
    """Add a domain player profile to the authenticated agent's roster."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Player name is required")

    contract: Optional[Dict[str, Any]] = None
    if body.contractStartDate or body.contractEndDate:
        contract = {
            "start_date": body.contractStartDate,
            "end_date": body.contractEndDate,
        }

    # This is a player profile without credentials; therefore use the
    # canonical platform ID generator directly rather than creating a fake
    # account through create_platform_user().
    player_id = await generate_user_id("player", "")
    now = MongoSerializer.now_utc()
    player_doc: Dict[str, Any] = {
        "player_id": player_id,
        "agent_id": agent_id,
        "name": body.name.strip(),
        "position": body.position or "",
        "club": body.club,
        "nationality": body.nationality,
        "dob": body.dob,
        "market_value": body.marketValue,
        "contract": contract,
        "photo_url": None,
        "added_by": "agent",
        "dob_visible": True,
        "created_at": now,
        "updated_at": now,
    }

    result = await players_collection.insert_one(player_doc)
    player_doc["_id"] = result.inserted_id
    serialized = _serialize_player(player_doc)

    logger.info(
        "[agent_dashboard] player '%s' (%s) added by agent %s",
        body.name, player_id, agent_id,
    )
    return JSONResponse({"success": True, "player": serialized}, status_code=201)
# SECTION END: GET /api/agent/{agent_id}/players -- roster list + summary


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/notifications
# PATCH /api/agent/{agent_id}/notifications/read-all
# ==============================================================================

def _agent_notification_filter(agent: Dict[str, Any], agent_id: str) -> Dict[str, Any]:
    """Notifications addressed to this agent.

    Agent workflows store ``agent_id``; admin decisions, broadcasts and support
    replies store ``user_id`` / ``unique_id`` together with ``user_type``.  Both
    are read so nothing sent to an agent is missed.
    """
    ids = list(dict.fromkeys(str(v) for v in (
        agent_id, agent.get("agent_id"), agent.get("user_id"), agent.get("unique_id"),
    ) if v))
    return {"$or": [
        {"agent_id": {"$in": ids}},
        {"agentId": {"$in": ids}},
        {"user_type": "agent", "user_id": {"$in": ids}},
        {"user_type": "agent", "unique_id": {"$in": ids}},
    ]}


@router.get("/api/agent/{agent_id}/notifications")
async def get_agent_notifications(agent_id: str, request: Request):
    """Return the authenticated agent's notifications and unread count."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    cursor = (
        notifications_collection
        .find(_agent_notification_filter(agent, agent_id))
        .sort([("created_at", -1), ("createdAt", -1)])
        .limit(100)
    )
    raw = await cursor.to_list(length=100)

    notifications: List[Dict[str, Any]] = []
    unread_count = 0
    for n in raw:
        is_read = bool(n.get("read") if n.get("read") is not None else n.get("isRead") or False)
        if not is_read:
            unread_count += 1
        notifications.append({
            "id": str(n.get("_id", "")),
            "type": n.get("type", "info"),
            "title": n.get("title") or "",
            "message": n.get("message", ""),
            "isRead": is_read,
            "createdAt": MongoSerializer.serialize_value(
                n.get("created_at") or n.get("createdAt")
            ),
        })

    return JSONResponse({
        "notifications": notifications,
        "unreadCount": unread_count,
    })
@router.patch("/api/agent/{agent_id}/notifications/read-all")
async def mark_all_notifications_read(agent_id: str, request: Request):
    """Mark every unread notification for the authenticated agent as read."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    now = MongoSerializer.now_utc()
    await notifications_collection.update_many(
        {
            "$and": [
                _agent_notification_filter(agent, agent_id),
                {"$or": [
                    {"read": False},
                    {"isRead": False},
                    {"read": {"$exists": False}, "isRead": {"$exists": False}},
                ]},
            ],
        },
        {"$set": {"read": True, "read_at": now}},
    )
    return JSONResponse({"success": True})


@router.patch("/api/agent/{agent_id}/notifications/{notif_id}/read")
async def mark_notification_read(agent_id: str, notif_id: str, request: Request):
    """Mark one of the authenticated agent's notifications as read."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)
    try:
        oid = ObjectId(notif_id)
    except (InvalidId, TypeError):
        raise HTTPException(status_code=404, detail="Notification not found")
    result = await notifications_collection.update_one(
        {"$and": [{"_id": oid}, _agent_notification_filter(agent, agent_id)]},
        {"$set": {"read": True, "read_at": MongoSerializer.now_utc()}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Notification not found")
    return JSONResponse({"success": True})


@router.get("/api/agent/{agent_id}/profile")
async def get_agent_profile(agent_id: str, request: Request):
    """Return the authenticated agent's profile using canonical identity fields."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    profile = {
        "id": agent.get("agent_id") or agent.get("user_id") or str(agent.get("_id", "")),
        "agentUid": agent.get("agent_id") or agent.get("user_id") or agent.get("unique_id"),
        "name": (
            agent.get("name")
            or agent.get("full_name")
            or " ".join(
                x for x in (
                    agent.get("first_name") or agent.get("firstName") or "",
                    agent.get("middle_name") or agent.get("middleName") or "",
                    agent.get("last_name") or agent.get("lastName") or "",
                ) if x
            )
            or ""
        ),
        "email": agent.get("email", ""),
        "phone": agent.get("phone"),
        "whatsapp": agent.get("whatsapp"),
        "website": agent.get("website"),
        "nationality": agent.get("nationality"),
        "gender": agent.get("gender"),
        "yearsExperience": agent.get("years_experience") if agent.get("years_experience") is not None else agent.get("yearsExperience"),
        "licenseNumber": (
            agent.get("license_number")
            or agent.get("fifa_license")
            or agent.get("licenseNumber")
        ),
        "instagram": agent.get("instagram"),
        "linkedin": agent.get("linkedin"),
        "languages": agent.get("languages") or [],
        "operatingCountries": agent.get("operating_countries") or agent.get("operatingCountries") or [],
        "bio": agent.get("bio"),
        "photoUrl": agent.get("photo_url") or agent.get("photoUrl") or agent.get("avatar"),
        "isVerified": bool(agent.get("is_verified") if agent.get("is_verified") is not None else agent.get("isVerified") or False),
        "accountType": agent.get("account_type") or agent.get("accountType") or "individual",
        "subscriptionStatus": agent.get("subscription_status") or agent.get("subscriptionStatus") or "trial",
        "trialEndDate": MongoSerializer.serialize_value(
            agent.get("trial_end_date") or agent.get("trialEndDate")
        ),
        "professionalQualifications": (
            agent.get("professional_qualifications")
            or agent.get("professionalQualifications")
        ),
        "totalPlayersRepresented": (
            agent.get("total_players_represented")
            if agent.get("total_players_represented") is not None
            else agent.get("totalPlayersRepresented")
        ),
    }
    return JSONResponse({"agent": profile})
# SECTION END: GET /api/agent/{agent_id}/notifications


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/reports -- list reports
# POST /api/agent/{agent_id}/reports -- generate report
# ==============================================================================

@router.get("/api/agent/{agent_id}/reports")
async def get_agent_reports(agent_id: str, request: Request):
    """
    Return the list of reports generated by the agent (newest first).

    Response:
        { "reports": [ { id, type, playerName, notes, status, createdAt } ] }
    """
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    cursor = (
        reports_collection
        .find({"$or": [{"agent_id": agent_id}, {"agentId": agent_id}]})
        .sort([("created_at", -1), ("createdAt", -1)])
        .limit(200)
    )
    raw = await cursor.to_list(length=200)

    reports = []
    for r in raw:
        reports.append({
            "id":         str(r.get("_id", "")),
            "type":       r.get("type", ""),
            "playerName": (
                r.get("player_name")
                or r.get("playerName")
                or "All Players"
            ),
            "notes":      r.get("notes"),
            "status":     r.get("status", "generated"),
            "createdAt":  MongoSerializer.serialize_value(r.get("created_at") or r.get("createdAt")),
        })

    return JSONResponse({"reports": reports})


@router.post("/api/agent/{agent_id}/reports")
async def generate_agent_report(
    agent_id: str,
    request: Request,
    body: GenerateReportRequest,
):
    """Generate a new agent report while preserving canonical identity fields."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    if not (body.type or "").strip():
        raise HTTPException(status_code=400, detail="Report type is required")

    player_name: Optional[str] = None
    player_id = body.playerId
    if player_id:
        player = None
        try:
            player = await players_collection.find_one({
                "_id": ObjectId(player_id),
                "agent_id": agent_id,
            })
        except InvalidId:
            pass
        if player is None:
            player = await players_collection.find_one({
                "$or": [{"player_id": player_id}, {"user_id": player_id}],
                "agent_id": agent_id,
            })
        if player is not None:
            player_id = player.get("player_id") or player.get("user_id") or str(player.get("_id", ""))
            player_name = _resolve_player_name(player) or None

    now = MongoSerializer.now_utc()
    report_doc: Dict[str, Any] = {
        "agent_id": agent_id,
        "type": body.type.strip(),
        "player_id": player_id,
        "player_name": player_name,
        "notes": body.notes,
        "status": "generated",
        "created_at": now,
    }

    result = await reports_collection.insert_one(report_doc)

    logger.info(
        "[agent_dashboard] report type='%s' generated by agent %s",
        body.type, agent_id,
    )
    return JSONResponse({
        "success": True,
        "report": {
            "id": str(result.inserted_id),
            "type": body.type.strip(),
            "playerName": player_name or "All Players",
            "status": "generated",
            "createdAt": MongoSerializer.serialize_value(now),
        },
    }, status_code=201)
# SECTION END: GET /api/agent/{agent_id}/reports -- list reports


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/contracts
# ==============================================================================

@router.get("/api/agent/{agent_id}/contracts")
async def get_agent_contracts(agent_id: str, request: Request):
    """
    Return contract details for all players on the agent's roster,
    sorted by end date (soonest first).

    Response:
        { "contracts": [ { id, playerName, club, startDate, endDate, status } ] }
    """
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    # The player response is a roster view; accepted/declined contract state is
    # maintained in agent_contracts and must be merged into the same response.
    raw_players = await players_collection.find({
        "$or": [{"agent_id": agent_id}, {"agentId": agent_id}, {"agent_unique_id": agent_id}]
    }).limit(500).to_list(length=500)

    by_player: Dict[str, Dict[str, Any]] = {}
    for player in raw_players:
        player_id = (player.get("player_id") or player.get("user_id")
                     or str(player.get("_id", "")))
        contract = player.get("contract") or {}
        start_date = (contract.get("start_date") or contract.get("startDate")
                      or player.get("contract_start_date") or player.get("contractStartDate"))
        end_date = (contract.get("end_date") or contract.get("endDate")
                    or player.get("contract_end_date") or player.get("contractEndDate"))
        by_player[player_id] = {
            "id": player_id, "playerId": player_id,
            "playerName": _resolve_player_name(player) or "—",
            "club": player.get("club") or player.get("current_club") or player.get("currentClub"),
            "startDate": MongoSerializer.serialize_value(start_date), "endDate": MongoSerializer.serialize_value(end_date),
            "status": _compute_contract_status({"start_date": start_date, "end_date": end_date}),
            "source": "roster",
        }

    if agent_contracts_collection is not None:
        cursor = agent_contracts_collection.find({
            "$or": [{"agent_id": agent_id}, {"agentId": agent_id}]
        }).sort([("created_at", -1), ("createdAt", -1)]).limit(500)
        ledger_seen = set()
        for doc in await cursor.to_list(length=500):
            player_id = str(doc.get("player_id") or doc.get("playerId") or "")
            if not player_id or player_id in ledger_seen:
                continue
            ledger_seen.add(player_id)
            start_date = (doc.get("start_date") or doc.get("startDate")
                          or doc.get("proposed_start_date") or doc.get("proposedStartDate"))
            end_date = (doc.get("end_date") or doc.get("endDate")
                        or doc.get("proposed_end_date") or doc.get("proposedEndDate"))
            previous = by_player.get(player_id, {})
            by_player[player_id] = {
                **previous,
                "id": player_id, "playerId": player_id,
                "contractId": doc.get("request_id") or str(doc.get("_id", "")),
                "playerName": doc.get("player_name") or doc.get("playerName") or previous.get("playerName") or "—",
                "club": previous.get("club") or doc.get("club") or doc.get("club_name"),
                 "startDate": MongoSerializer.serialize_value(start_date or previous.get("startDate")),
                "endDate": MongoSerializer.serialize_value(end_date or previous.get("endDate")),
                "proposedStartDate": MongoSerializer.serialize_value(doc.get("proposed_start_date") or doc.get("proposedStartDate") or start_date),
                "proposedEndDate": MongoSerializer.serialize_value(doc.get("proposed_end_date") or doc.get("proposedEndDate") or end_date),
                "signedDate": MongoSerializer.serialize_value(doc.get("signed_date") or doc.get("signedDate")),
                "createdAt": MongoSerializer.serialize_value(doc.get("created_at") or doc.get("createdAt")),
                "status": str(doc.get("status") or "pending").lower(),
                "message": doc.get("message") or "",
                "agency": doc.get("agency") or "",
                "contractDuration": doc.get("contract_duration") or "",
                "declinedReason": doc.get("declined_reason") or "",
                "source": "contract_ledger",
            }

    contracts = list(by_player.values())
    contracts.sort(key=lambda c: (c.get("endDate") or "9999-99-99", c.get("playerName") or ""))
    return JSONResponse({"contracts": contracts, "total": len(contracts)})
# SECTION END: GET /api/agent/{agent_id}/contracts


# ==============================================================================
# SECTION START: POST /api/agent/{agent_id}/proposals
# ==============================================================================

@router.post("/api/agent/{agent_id}/proposals")
async def send_player_proposal(
    agent_id: str,
    request: Request,
    body: ProposalRequest,
):
    """Send a contract proposal from the authenticated agent to a player."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    if not body.playerId:
        raise HTTPException(status_code=400, detail="playerId is required")
    if not body.proposedStartDate or not body.proposedEndDate:
        raise HTTPException(status_code=400, detail="Proposed contract dates are required")

    try:
        start_dt = datetime.fromisoformat(body.proposedStartDate.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(body.proposedEndDate.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format — use YYYY-MM-DD or ISO 8601")
    if end_dt <= start_dt:
        raise HTTPException(status_code=400, detail="Contract end date must be after start date")
    try:
        max_end = start_dt.replace(year=start_dt.year + 1)
    except ValueError:
        max_end = start_dt.replace(year=start_dt.year + 1, day=28)
    if end_dt > max_end:
        raise HTTPException(
            status_code=400,
            detail="Contract duration cannot exceed 1 year. Adjust the proposed end date.",
        )

    player: Optional[Dict[str, Any]] = None
    try:
        player = await players_collection.find_one({"_id": ObjectId(body.playerId)})
    except InvalidId:
        pass
    if player is None:
        player = await players_collection.find_one({
            "$or": [{"player_id": body.playerId}, {"user_id": body.playerId}]
        })
    if player is None:
        raise HTTPException(status_code=404, detail="Player not found")

    player_id_for_check = player.get("player_id") or player.get("user_id") or str(player.get("_id", ""))
    existing_proposal = await proposals_collection.find_one({
        "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
        "player_id": player_id_for_check,
        "status": "pending",
    })
    if existing_proposal is not None:
        raise HTTPException(
            status_code=409,
            detail="A pending proposal already exists for this player. Cancel it before sending a new one.",
        )

    verification_code = secrets.token_hex(6).upper()
    contract_oid = ObjectId()
    now = MongoSerializer.now_utc()

    agent_name = agent.get("name") or agent.get("full_name") or _resolve_player_name(agent)
    agency_name = agent.get("agency") or agent.get("agency_name") or agent.get("agencyName") or ""
    player_name = _resolve_player_name(player)

    shared_fields: Dict[str, Any] = {
        "request_id": str(contract_oid),
        "agent_id": agent_id,
        "agent_name": agent_name,
        "agency": agency_name,
        "player_id": player_id_for_check,
        "player_name": player_name,
        "start_date": body.proposedStartDate,
        "end_date": body.proposedEndDate,
        "contract_duration": "1 year",
        "message": body.message,
        "verification_code": verification_code,
        "status": "pending",
        "created_at": now,
    }

    await proposals_collection.insert_one({**shared_fields})

    if agent_contracts_collection is not None:
        try:
            await agent_contracts_collection.insert_one({
                "_id": contract_oid,
                **shared_fields,
            })
        except Exception as exc:
            logger.warning("[agent_dashboard] agent_contracts insert failed: %s", exc)

    try:
        await notifications_collection.insert_one({
            "player_id": player_id_for_check,
            "user_type": "player",
            "type": "proposal_received",
            "message": (
                f"Agent {agent_name or 'An agent'} has sent you a contract proposal "
                f"({body.proposedStartDate} → {body.proposedEndDate}). "
                f"Your verification code is: {verification_code}"
            ),
            "extra_data": {
                "verification_code": verification_code,
                "request_id": str(contract_oid),
                "agent_name": agent_name,
                "start_date": body.proposedStartDate,
                "end_date": body.proposedEndDate,
            },
            "read": False,
            "created_at": now,
        })
    except Exception as notif_exc:
        logger.warning("[agent_dashboard] player notification failed for proposal: %s", notif_exc)

    logger.info(
        "[agent_dashboard] proposal sent by agent %s to player %s",
        agent_id, player_id_for_check,
    )
    return JSONResponse({"success": True}, status_code=201)
# SECTION END: POST /api/agent/{agent_id}/proposals

# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/proposals (sent proposals history)
# ==============================================================================

@router.get("/api/agent/{agent_id}/proposals")
async def get_agent_proposals(agent_id: str, request: Request):
    """Return proposals sent by the authenticated agent."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    proposals: List[Dict[str, Any]] = []

    if agent_contracts_collection is not None:
        cursor = (
            agent_contracts_collection
            .find({"$or": [{"agent_id": agent_id}, {"agentId": agent_id}]})
            .sort([("created_at", -1), ("createdAt", -1)])
            .limit(300)
        )
        raw = await cursor.to_list(length=300)
        for doc in raw:
            proposals.append({
                "id": doc.get("request_id") or str(doc.get("_id", "")),
                "playerName": doc.get("player_name") or doc.get("playerName") or "—",
                "playerId": doc.get("player_id") or doc.get("playerId") or "",
                "startDate": MongoSerializer.serialize_value(doc.get("start_date") or doc.get("proposedStartDate") or doc.get("proposed_start_date")),
                "endDate": MongoSerializer.serialize_value(doc.get("end_date") or doc.get("proposedEndDate") or doc.get("proposed_end_date")),
                "message": doc.get("message"),
                "status": doc.get("status", "pending"),
                "createdAt": MongoSerializer.serialize_value(
                    doc.get("created_at") or doc.get("createdAt")
                ),
                "signedDate": MongoSerializer.serialize_value(
                    doc.get("signed_date") or doc.get("signedDate")
                ),
                "verificationCode": doc.get("verification_code"),
            })

    if not proposals and proposals_collection is not None:
        cursor = (
            proposals_collection
            .find({"$or": [{"agent_id": agent_id}, {"agentId": agent_id}]})
            .sort([("created_at", -1), ("createdAt", -1)])
            .limit(300)
        )
        raw = await cursor.to_list(length=300)
        for doc in raw:
            proposals.append({
                "id": doc.get("request_id") or str(doc.get("_id", "")),
                "playerName": doc.get("player_name") or doc.get("playerName") or "—",
                "playerId": doc.get("player_id") or doc.get("playerId") or "",
                "startDate": MongoSerializer.serialize_value(doc.get("start_date") or doc.get("proposedStartDate")),
                "endDate": MongoSerializer.serialize_value(doc.get("end_date") or doc.get("proposedEndDate")),
                "message": doc.get("message"),
                "status": doc.get("status", "pending"),
                "createdAt": MongoSerializer.serialize_value(
                    doc.get("created_at") or doc.get("createdAt")
                ),
                "signedDate": None,
                "verificationCode": doc.get("verification_code"),
            })

    logger.info(
        "[agent_dashboard] proposals fetched for agent %s: %d records",
        agent_id, len(proposals),
    )
    return JSONResponse({"proposals": proposals})
# SECTION END: GET /api/agent/{agent_id}/proposals (sent proposals history)


# ==============================================================================
# SECTION START: DELETE /api/agent/{agent_id}/proposals/{request_id} (BF3)
# Cancel a pending proposal sent by this agent.
# ==============================================================================

@router.delete("/api/agent/{agent_id}/proposals/{request_id}")
async def cancel_agent_proposal(
    agent_id: str,
    request_id: str,
    request: Request,
):
    """Cancel a pending proposal belonging to the authenticated agent."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    proposal: Optional[Dict[str, Any]] = None
    if proposals_collection is not None:
        proposal = await proposals_collection.find_one({
            "request_id": request_id,
            "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
        })

    if proposal is None and agent_contracts_collection is not None:
        try:
            proposal = await agent_contracts_collection.find_one({
                "$and": [
                    {"$or": [
                        {"request_id": request_id},
                        {"_id": ObjectId(request_id)},
                    ]},
                    {"$or": [{"agent_id": agent_id}, {"agentId": agent_id}]},
                ],
            })
        except InvalidId:
            proposal = await agent_contracts_collection.find_one({
                "request_id": request_id,
                "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
            })

    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposal not found")

    current_status = proposal.get("status", "pending")
    if current_status not in ("pending", "Pending"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot cancel a proposal with status '{current_status}'",
        )

    now = MongoSerializer.now_utc()
    cancel_patch = {
        "status": "cancelled",
        "cancelled_at": now,
    }

    if proposals_collection is not None:
        await proposals_collection.update_many(
            {
                "request_id": request_id,
                "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
            },
            {"$set": cancel_patch},
        )

    if agent_contracts_collection is not None:
        query = {"request_id": request_id}
        try:
            await agent_contracts_collection.update_many(
                {"$and": [
                    {"$or": [query, {"_id": ObjectId(request_id)}]},
                    {"$or": [{"agent_id": agent_id}, {"agentId": agent_id}]},
                ]},
                {"$set": cancel_patch},
            )
        except InvalidId:
            await agent_contracts_collection.update_many(
                {
                    "request_id": request_id,
                    "$or": [{"agent_id": agent_id}, {"agentId": agent_id}],
                },
                {"$set": cancel_patch},
            )

    player_id_str = proposal.get("player_id") or proposal.get("playerId") or ""
    agent_name = agent.get("name") or agent.get("full_name") or ""
    if player_id_str:
        try:
            await notifications_collection.insert_one({
                "player_id": player_id_str,
                "user_type": "player",
                "type": "proposal_cancelled",
                "message": f"Agent {agent_name or 'An agent'} has cancelled their contract proposal.",
                "extra_data": {
                    "request_id": request_id,
                    "agent_id": agent_id,
                    "agent_name": agent_name,
                },
                "read": False,
                "created_at": now,
            })
        except Exception as notif_exc:
            logger.warning(
                "[agent_dashboard] cancel-proposal player notification failed: %s",
                notif_exc,
            )

    logger.info(
        "[agent_dashboard] proposal %s cancelled by agent %s",
        request_id, agent_id,
    )
    return JSONResponse({"success": True})
# SECTION END: DELETE /api/agent/{agent_id}/proposals/{request_id} (BF3)


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/subscription
# GET /api/agent/{agent_id}/subscription/history
# ==============================================================================

@router.get("/api/agent/{agent_id}/subscription")
async def get_agent_subscription(agent_id: str, request: Request):
    """Read the canonical subscription record written by admin and payment workflows."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    identity_values = []
    for value in (agent_id, agent.get("agent_id"), agent.get("user_id"),
                  agent.get("unique_id"), str(agent.get("_id", ""))):
        value = str(value or "").strip()
        if value and value not in identity_values:
            identity_values.append(value)

    sub = None
    if subscriptions_collection is not None and identity_values:
        clauses = []
        for field in ("user_id", "unique_id", "agent_id", "agentId"):
            clauses.extend({field: value} for value in identity_values)
        clauses.append({"role": "agent", "user_id": {"$in": identity_values}})
        sub = await subscriptions_collection.find_one(
            {"$or": clauses},
            sort=[("updated_at", -1), ("started_at", -1), ("created_at", -1)],
        )

    if sub is not None:
        status = str(sub.get("status") or sub.get("subscription_status") or "trial").lower()
        start = (sub.get("started_at") or sub.get("start_date") or sub.get("startDate")
                 or sub.get("subscription_start_date") or sub.get("subscriptionStartDate"))
        end = (sub.get("expires_at") or sub.get("end_date") or sub.get("endDate")
               or sub.get("subscription_end_date") or sub.get("subscriptionEndDate")
               or sub.get("trial_end_date") or sub.get("trialEndDate"))
        subscription = {
            "id": str(sub.get("_id", "")),
            "status": status,
            "plan": sub.get("plan") or sub.get("plan_key") or sub.get("selected_plan") or sub.get("selectedPlan"),
            "startDate": MongoSerializer.serialize_value(start),
            "endDate": MongoSerializer.serialize_value(end),
            "updatedAt": MongoSerializer.serialize_value(sub.get("updated_at") or sub.get("updatedAt")),
            "grantedBy": sub.get("granted_by") or sub.get("grantedBy"),
            "grantNote": sub.get("grant_note") or sub.get("grantNote"),
            "source": "subscriptions",
        }
    else:
        subscription = {
            "status": str(agent.get("subscription_status") or agent.get("subscriptionStatus") or "trial").lower(),
            "plan": agent.get("subscription_plan") or agent.get("subscriptionPlan"),
            "startDate": MongoSerializer.serialize_value(
                agent.get("subscription_start_date") or agent.get("subscriptionStartDate")
            ),
            "endDate": MongoSerializer.serialize_value(
                agent.get("subscription_end_date") or agent.get("subscriptionEndDate")
                or agent.get("trial_end_date") or agent.get("trialEndDate")
            ),
            "source": "account",
        }
    return JSONResponse({"subscription": subscription})


@router.get("/api/agent/{agent_id}/subscription/history")
async def get_agent_subscription_history(agent_id: str, request: Request):
    """Return payment records associated with the authenticated agent account."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)
    identity_values = []
    for value in (agent_id, agent.get("agent_id"), agent.get("user_id"),
                  agent.get("unique_id"), str(agent.get("_id", ""))):
        value = str(value or "").strip()
        if value and value not in identity_values:
            identity_values.append(value)
    clauses = []
    for field in ("agent_id", "agentId", "user_id", "unique_id"):
        clauses.extend({field: value} for value in identity_values)
    payments = []
    if transactions_collection is not None and clauses:
        cursor = transactions_collection.find({"$or": clauses}).sort(
            [("created_at", -1), ("createdAt", -1)]
        ).limit(100)
        raw = await cursor.to_list(length=100)
        for transaction in raw:
            created = transaction.get("created_at") or transaction.get("createdAt")
            payments.append({
                "plan": (transaction.get("plan") or transaction.get("selected_plan")
                         or transaction.get("selectedPlan") or transaction.get("type")
                         or transaction.get("payment_type") or transaction.get("paymentType")),
                "amount": transaction.get("amount", 0),
                "reference": transaction.get("reference") or transaction.get("tx_ref") or "",
                "status": transaction.get("status", ""),
                "createdAt": MongoSerializer.serialize_value(created),
                "date": MongoSerializer.serialize_value(created),
            })
    # Bank-transfer subscription intents are settled in payment_intents; the
    # admin grant/extend/cancel workflow is recorded in subscription_audit.
    if payment_intents_collection is not None and identity_values:
        intent_filter = {"$or": [
            {"user_id": value} for value in identity_values
        ] + [
            {"unique_id": value} for value in identity_values
        ]}
        intents = await payment_intents_collection.find(intent_filter).sort(
            [("created_at", -1), ("createdAt", -1)]
        ).limit(100).to_list(length=100)
        seen_refs = {str(item.get("reference") or "") for item in payments}
        for item in intents:
            ref = str(item.get("reference") or item.get("tx_ref") or "")
            if ref and ref in seen_refs:
                continue
            payments.append({
                "plan": item.get("plan") or item.get("selected_plan") or item.get("payment_type") or "Subscription",
                "amount": item.get("amount", 0),
                "reference": ref,
                "status": item.get("status", ""),
                "createdAt": MongoSerializer.serialize_value(item.get("created_at") or item.get("createdAt")),
                "date": MongoSerializer.serialize_value(item.get("created_at") or item.get("createdAt")),
            })
            if ref:
                seen_refs.add(ref)

    if subscription_audit_collection is not None and identity_values:
        audit_filter = {"$or": [
            {"user_id": value} for value in identity_values
        ]}
        audits = await subscription_audit_collection.find(audit_filter).sort(
            [("created_at", -1)]
        ).limit(100).to_list(length=100)
        for item in audits:
            payments.append({
                "plan": item.get("plan") or item.get("action") or "Subscription",
                "amount": 0,
                "reference": item.get("note") or item.get("action") or "Admin subscription update",
                "status": "admin " + str(item.get("action") or "updated"),
                "createdAt": MongoSerializer.serialize_value(item.get("created_at")),
                "date": MongoSerializer.serialize_value(item.get("created_at")),
            })

    payments.sort(key=lambda item: str(item.get("createdAt") or ""), reverse=True)
    return JSONResponse({"payments": payments})


@router.patch("/api/agent/{agent_id}/settings")
async def update_agent_settings(
    agent_id: str,
    request:  Request,
    body:     SettingsRequest,
):
    """
    Update the agent's editable profile fields.

    Request body (JSON -- all fields optional):
        phone, whatsapp, website, instagram, linkedin, bio

    Response:
        { "success": true }
    """
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)

    update_fields: Dict[str, Any] = {}
    for field in ("phone", "whatsapp", "website", "instagram", "linkedin", "bio"):
        val = getattr(body, field, None)
        if val is not None:
            update_fields[field] = val.strip() if isinstance(val, str) else val

    if not update_fields:
        raise HTTPException(status_code=400, detail="No fields provided to update")

    update_fields["updated_at"] = MongoSerializer.now_utc()

    # Use the human-readable business key to ensure we update the right document
    result = await agents_collection.update_one(
        {"$or": [{"agent_id": agent_id}, {"user_id": agent_id}, {"unique_id": agent_id}]},
        {"$set": update_fields},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Agent profile not found")

    logger.info("[agent_dashboard] settings updated for agent %s", agent_id)
    return JSONResponse({"success": True})
# SECTION END: GET /api/agent/{agent_id}/subscription


# ==============================================================================
# SECTION START: GET /api/agent/{agent_id}/tokens
# Return the agent's current token balance and locked amount.
# ==============================================================================

@router.get("/api/agent/{agent_id}/tokens")
async def get_agent_tokens(agent_id: str, request: Request):
    """Return the authenticated agent's canonical token-wallet balance."""
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)
    _require_token_eligible("agent")

    wallet_ids = list(dict.fromkeys(str(v) for v in (
        agent_id, agent.get("agent_id"), agent.get("user_id"), agent.get("unique_id")
    ) if v))
    wallet_filter = {"$or": [
        {field: value} for value in wallet_ids
        for field in ("agent_id", "user_id", "unique_id")
    ]}
    ledger_doc = await agent_tokens_collection.find_one(wallet_filter) if wallet_ids else None
    balance = int((ledger_doc or {}).get("balance") or 0)
    locked = int((ledger_doc or {}).get("locked") or (ledger_doc or {}).get("locked_tokens") or 0)

    return JSONResponse({
        "balance": balance,
        "locked": locked,
        "tokens": balance,
    })
# SECTION END: GET /api/agent/{agent_id}/tokens


# ==============================================================================
# SECTION START: POST /api/agent/{agent_id}/tokens/credit
# Debit tokens from agent and credit them to a contracted player.
# ==============================================================================

@router.post("/api/agent/{agent_id}/tokens/credit")
async def credit_tokens_to_player(
    agent_id: str,
    request: Request,
    body: CreditTokensRequest,
):
    """
    Transfer tokens from the authenticated agent wallet to an actively
    contracted player wallet using the canonical token collections.
    """
    agent = await _resolve_agent(request)
    _guard_agent_id(agent, agent_id)
    _require_token_eligible("agent")

    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be a positive integer")

    player: Optional[Dict[str, Any]] = None
    try:
        player = await players_collection.find_one({"_id": ObjectId(body.playerId)})
    except InvalidId:
        pass
    if player is None:
        player = await players_collection.find_one({
            "$or": [{"player_id": body.playerId}, {"user_id": body.playerId}]
        })
    if player is None:
        raise HTTPException(status_code=404, detail="Player not found")

    player_id_str = player.get("player_id") or player.get("user_id") or str(player.get("_id", ""))

    if agent_contracts_collection is None:
        raise HTTPException(status_code=503, detail="Contract service is unavailable")

    agent_ids = list(dict.fromkeys(str(v) for v in (
        agent_id, agent.get("agent_id"), agent.get("user_id"), agent.get("unique_id")
    ) if v))
    player_ids = list(dict.fromkeys(str(v) for v in (
        player_id_str, body.playerId, player.get("player_id"), player.get("user_id"),
        str(player.get("_id", "")),
    ) if v))
    active_contract = await agent_contracts_collection.find_one({
        "$and": [
            {"$or": [{field: value} for value in agent_ids for field in ("agent_id", "agentId")]},
            {"$or": [{field: value} for value in player_ids for field in ("player_id", "playerId")]},
            {"status": {"$in": ["Active", "active", "accepted", "Accepted", "signed", "Signed"]}},
        ],
    })
    if active_contract is None:
        raise HTTPException(
            status_code=403,
            detail=(
                "This player does not have an active contract with you. "
                "Tokens can only be credited to actively contracted players."
            ),
        )

    agent_wallet = await agent_tokens_collection.find_one({"$or": [
        {field: value} for value in agent_ids for field in ("agent_id", "user_id", "unique_id")
    ]})
    agent_balance = int((agent_wallet or {}).get("balance") or 0)
    if agent_balance < body.amount:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient token balance. You have {agent_balance} token(s) but tried to credit {body.amount}.",
        )

    player_wallet = await player_tokens_collection.find_one({"$or": [
        {field: value} for value in player_ids for field in ("player_id", "user_id", "unique_id")
    ]})
    player_balance = int((player_wallet or {}).get("balance") or 0)

    now = MongoSerializer.now_utc()
    new_agent_balance = agent_balance - body.amount
    new_player_balance = player_balance + body.amount

    # Canonical wallet fields and UTC timestamps.
    try:
        if agent_wallet is None:
            raise HTTPException(status_code=409, detail="Agent token wallet not found")
        agent_debit = await adjust_token_wallet(agent_tokens_collection, {"_id": agent_wallet["_id"]}, balance_delta=-body.amount, updated_at=now, minimum_balance=body.amount)
        if getattr(agent_debit, "modified_count", 0) != 1:
            raise HTTPException(status_code=409, detail="Agent token balance changed during transfer")

        if player_wallet is not None:
            await adjust_token_wallet(player_tokens_collection, {"_id": player_wallet["_id"]}, balance_delta=body.amount, updated_at=now)
        else:
            await player_tokens_collection.insert_one({
                "player_id": player_id_str,
                "user_id": player_id_str,
                "unique_id": player_id_str,
                "balance": body.amount,
                "expiry_date": None,
                "created_at": now,
                "updated_at": now,
            })
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("[agent_dashboard] token wallet transfer failed: %s", exc)
        try:
            await adjust_token_wallet(agent_tokens_collection, {"_id": agent_wallet["_id"]}, balance_delta=body.amount, updated_at=now)
        except Exception:
            logger.exception("[agent_dashboard] agent token rollback failed")
        raise HTTPException(status_code=500, detail="Token credit failed — transaction rolled back")

    tx_doc = {
        "type": "agent_credit",
        "agent_id": agent_id,
        "player_id": player_id_str,
        "agent_name": agent.get("name") or agent.get("full_name") or "",
        "player_name": _resolve_player_name(player),
        "amount": body.amount,
        "description": body.description or f"Token credit from agent {agent_id}",
        "balance_before": agent_balance,
        "balance_after": new_agent_balance,
        "player_balance_before": player_balance,
        "player_balance_after": new_player_balance,
        "status": "completed",
        "created_at": now,
    }
    try:
        await token_transactions_collection.insert_one(tx_doc)
    except Exception as tx_exc:
        logger.warning("[agent_dashboard] token transaction record failed: %s", tx_exc)

    try:
        await notifications_collection.insert_one({
            "player_id": player_id_str,
            "user_type": "player",
            "type": "tokens_credited",
            "message": (
                f"{tx_doc['agent_name'] or 'Your agent'} has credited {body.amount} token(s) "
                f"to your account. "
                + (f'Note: "{body.description}"' if body.description else "")
            ).strip(),
            "extra_data": {
                "agent_id": agent_id,
                "agent_name": tx_doc["agent_name"],
                "tokens_credited": body.amount,
                "new_balance": new_player_balance,
            },
            "read": False,
            "created_at": now,
        })
    except Exception as notif_exc:
        logger.warning("[agent_dashboard] credit-tokens player notification failed: %s", notif_exc)

    return JSONResponse({
        "success": True,
        "agentBalance": new_agent_balance,
        "playerBalance": new_player_balance,
    })
# SECTION END: POST /api/agent/{agent_id}/tokens/credit


# ============================================================
# END: API ROUTES / ROUTER EXPORT
# ============================================================
# main.py owns FastAPI application assembly and router mounting.

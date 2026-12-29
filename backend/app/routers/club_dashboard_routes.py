"""
ENEJISTATS — Club Dashboard Routes
====================================
Complete API router for every endpoint consumed by the club dashboard
frontend (club-dashboard.html / FILE C).

INTEGRATION — wire in main.py immediately after other sub-routers:

    import club_dashboard_routes as _cdr
    _cdr._setup_dependencies(globals())
    app.include_router(_cdr.router)
    logger.info("club_dashboard_routes mounted — %d routes", len(_cdr.router.routes))

WHY THIS PATTERN
────────────────
A plain `from main import (...)` causes a circular import loop.
This file NEVER imports from main at module-level.  All shared state
is injected by ``_setup_dependencies()`` which is called by main.py
AFTER main.py has fully executed and every symbol is bound.

ENDPOINTS COVERED (38 unique paths):
  GET    /api/club/{uid}/profile
  GET    /api/club/{uid}/stats/summary
  GET    /api/club/{uid}/matches
  GET    /api/club/{uid}/upcoming-fixtures
  GET    /api/club/{uid}/tokens
  GET    /api/club/{uid}/notifications
  PATCH  /api/club/{uid}/notifications/read-all
  PATCH  /api/club/{uid}/notifications/{notif_id}/read
  DELETE /api/club/{uid}/notifications/{notif_id}
  GET    /api/club/{uid}/achievements
  GET    /api/club/{uid}/transactions
  GET    /api/club/{uid}/stats-requests
  GET    /api/club/{uid}/match-requests/sent
  GET    /api/club/{uid}/match-requests/received
  GET    /api/club/{uid}/squad
  POST   /api/club/{uid}/logo
  PUT    /api/club/{uid}/management
  POST   /api/club/{uid}/change-password
  GET    /api/club/{uid}/account-deletion
  POST   /api/club/{uid}/account-deletion
  DELETE /api/club/{uid}/account-deletion
  POST   /api/club/{uid}/tokens/topup
  POST   /api/club/{uid}/tokens/verify
  POST   /api/club/{uid}/media/youtube
  DELETE /api/club/{uid}/media/youtube/{yt_id}
  POST   /api/club/{uid}/stats-request
  POST   /api/club/{uid}/match-requests
  PATCH  /api/club/{uid}/match-requests/{req_id}/accept
  PATCH  /api/club/{uid}/match-requests/{req_id}/decline
  POST   /api/club/{uid}/competitions/{comp_id}/apply
  GET    /api/clubs/search
  GET    /api/competitions
  GET    /api/token/costs
  GET    /api/token/pricing
  GET    /api/subscription/pricing
  GET    /api/payment/config
  POST   /api/payment/bank-transfer/intent
  POST   /api/payment/bank-transfer/receipt
  GET    /api/bank-details/active
  GET    /api/stadiums/search
  POST   /api/support/tickets
  POST   /api/support/chat/{ticket_id}
"""

# ==============================================================================
# SECTION START: STANDARD-LIBRARY & THIRD-PARTY IMPORTS ONLY
# (No import from main — circular import avoided)
# ==============================================================================
import hashlib
from services import positions as _positions
from services import privacy as _privacy
import re
import traceback
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Any, Dict, List, Optional

import httpx
from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from fastapi.responses import JSONResponse
from services.stats_request_alignment import resolve_match_id, validate_stats_window, find_duplicate_stats_request, ensure_stats_request_indexes, is_duplicate_key_error, blocks_requester, hydrate_stats_rows, resolve_registered_venue, resolve_registered_club, player_profile_fields, sweep_expired_requests, kickoff_datetime, acquire_submit_lock, find_claims, claim_fields, duplicate_claim_detail, match_is_cancelled, covers_player, cancel_own_stats_request, sync_claim_keys, RELEASED_STATUSES, CLOSED_STATUSES
from services import account_deletion
from locations.location_module import build_club_location_filter
from services.pricing_module import adjust_token_wallet, account_level, write_token_ledger
from services.match_lifecycle_service import MatchLifecycle, LifecycleError
from services import match_request_stats as mrs
# SECTION END: STANDARD-LIBRARY & THIRD-PARTY IMPORTS ONLY

# ============================================================
# MODULE-LEVEL PLACEHOLDERS
# All set to None here; populated by _setup_dependencies().
# ============================================================

# ==============================================================================
# SECTION START: Database handle
# ==============================================================================
database = None
# SECTION END: Database handle

# ==============================================================================
# SECTION START: Collections
# ==============================================================================
clubs_collection                = None
club_tokens_collection          = None
transactions_collection         = None
token_transactions_collection   = None
notifications_collection        = None
match_data_collection           = None
match_fixtures_collection       = None
matches_collection              = None
stats_requests_collection       = None
dco_assignments_collection      = None
stat_submissions_collection     = None
stat_submission_players_collection = None
stat_events_collection          = None
match_requests_collection       = None
club_squads_collection          = None
# FIX: players_collection added so get_club_squad can find
# players who registered with a club_id but were never inserted
# into club_squads_collection (the root cause of the empty Squad tab).
players_collection              = None
competitions_collection         = None
support_tickets_collection      = None
support_messages_collection     = None
payment_intents_collection      = None
activity_history_collection     = None
venues_collection               = None
# SECTION END: Collections

# ==============================================================================
# SECTION START: Helpers from main
# ==============================================================================
MongoSerializer       = None
MongoJSONResponse     = None
logger                = None
upload_to_cloudinary  = None
send_email            = None
hash_password         = None
verify_password       = None
verify_token          = None
normalize_level       = None
get_token_cost        = None
pricing_service       = None
get_current_user      = None
normalize_role         = None
_make_tx_ref          = None
_make_stats_request_ref       = None
_make_club_token_topup_ref    = None
# SECTION END: Helpers from main

# ==============================================================================
# SECTION START: Config / env
# ==============================================================================
FLUTTERWAVE_SECRET_KEY  = None
FLUTTERWAVE_PUBLIC_KEY  = None
FLUTTERWAVE_BASE_URL    = "https://api.flutterwave.com/v3"

_DEPS_READY = False
_match_lifecycle = None
_MATCHDAY_SQUAD_INDEX_READY = False
# SECTION END: Config / env

# ==============================================================================
# SECTION START: DEPENDENCY INJECTION
# ==============================================================================

def _setup_dependencies(main_globals: dict) -> None:
    """
    Populate every module-level placeholder from main.py's namespace.
    """

    global _DEPS_READY, _match_lifecycle

    global database
    global clubs_collection, club_tokens_collection
    global transactions_collection, token_transactions_collection
    global notifications_collection
    global match_data_collection, match_fixtures_collection, matches_collection
    global stats_requests_collection, dco_assignments_collection
    global stat_submissions_collection, stat_submission_players_collection, stat_events_collection
    global match_requests_collection
    global club_squads_collection, players_collection, competitions_collection
    global support_tickets_collection, support_messages_collection
    global payment_intents_collection, activity_history_collection, venues_collection

    global MongoSerializer, MongoJSONResponse, logger
    global upload_to_cloudinary, send_email
    global hash_password, verify_password, verify_token
    global normalize_level, get_token_cost, pricing_service
    global get_current_user, normalize_role
    global _make_tx_ref, _make_stats_request_ref, _make_club_token_topup_ref

    global FLUTTERWAVE_SECRET_KEY, FLUTTERWAVE_PUBLIC_KEY

    if _DEPS_READY:
        return

    _m = main_globals

    # ── Database handle ──────────────────────────────────────
    database = _m.get("database")
    if database is None:
        raise RuntimeError(
            "Database dependency was not injected into club_dashboard_routes."
        )

    # ── Required collections (safe .get() + database fallback) ───────────────
    # NOTE: MongoDB Collection objects do not support bool()/truth-value testing.
    # Each assignment uses an explicit `is None` guard instead of `or`.
    venues_collection = _m.get("venues_collection")
    if venues_collection is None:
        venues_collection = database["venues"]

    clubs_collection = _m.get("clubs_collection")
    if clubs_collection is None:
        clubs_collection = database["clubs"]
    club_tokens_collection = _m.get("club_tokens_collection")
    if club_tokens_collection is None:
        club_tokens_collection = database["club_tokens"]
    notifications_collection = _m.get("notifications_collection")
    if notifications_collection is None:
        notifications_collection = database["notifications"]
    stats_requests_collection = _m.get("stats_requests_collection")
    if stats_requests_collection is None:
        stats_requests_collection = database["stats_requests"]
    club_squads_collection = _m.get("club_squads_collection")
    if club_squads_collection is None:
        club_squads_collection = database["club_squads"]
    # FIX: inject players_collection so squad endpoint can find affiliated players
    players_collection = _m.get("players_collection")
    if players_collection is None:
        players_collection = database["players"]
    payment_intents_collection = _m.get("payment_intents_collection")
    if payment_intents_collection is None:
        payment_intents_collection = database["payment_intents"]
    activity_history_collection = _m.get("activity_history_collection")
    if activity_history_collection is None:
        activity_history_collection = database["activity_history"]

    # The Stats Tracker writes canonical submissions to these collections;
    # match_data remains the legacy source and is merged below for continuity.
    dco_assignments_collection = _m.get("dco_assignments_collection")
    if dco_assignments_collection is None:
        dco_assignments_collection = database["dco_assignments"]
    stat_submissions_collection = _m.get("stat_submissions_collection")
    if stat_submissions_collection is None:
        stat_submissions_collection = database["stat_submissions"]
    stat_submission_players_collection = _m.get("stat_submission_players_collection")
    if stat_submission_players_collection is None:
        stat_submission_players_collection = database["stat_submission_players"]
    stat_events_collection = _m.get("stat_events_collection")
    if stat_events_collection is None:
        stat_events_collection = database["stat_events"]

    # ── Optional collections with safe fallbacks ─────────────
    transactions_collection = _m.get("transactions_collection")
    if transactions_collection is None:
        transactions_collection = database["transactions"]

    token_transactions_collection = _m.get("token_transactions_collection")
    if token_transactions_collection is None:
        token_transactions_collection = database["token_transactions"]

    match_data_collection = _m.get("match_data_collection")
    if match_data_collection is None:
        match_data_collection = database["match_data"]

    match_fixtures_collection = _m.get("match_fixtures_collection")
    if match_fixtures_collection is None:
        match_fixtures_collection = database["match_fixtures"]

    # Admin Match Centre fixtures live in the canonical `matches` collection.
    # This is distinct from legacy `match_fixtures` / `match_data` and must be
    # included when resolving a club's DCO-assigned matchday squad fixture.
    matches_collection = _m.get("matches_collection")
    if matches_collection is None:
        matches_collection = database["matches"]

    match_requests_collection = _m.get("match_requests_collection")
    if match_requests_collection is None:
        match_requests_collection = database["match_requests"]

    competitions_collection = _m.get("competitions_collection")
    if competitions_collection is None:
        competitions_collection = database["competitions"]

    support_tickets_collection = _m.get("support_tickets_collection")
    if support_tickets_collection is None:
        support_tickets_collection = database["support_tickets"]

    support_messages_collection = _m.get("support_messages_collection")
    if support_messages_collection is None:
        support_messages_collection = database["support_messages"]

    # ── Shared helpers ───────────────────────────────────────
    MongoSerializer = _m["MongoSerializer"]
    MongoJSONResponse = _m["MongoJSONResponse"]
    logger = _m["logger"]

    upload_to_cloudinary = _m["upload_to_cloudinary"]
    send_email = _m.get("send_email")

    hash_password = _m["hash_password"]
    verify_password = _m["verify_password"]
    verify_token = _m["verify_token"]

    normalize_level = _m["normalize_level"]
    get_token_cost = _m.get("get_token_cost")
    pricing_service = _m.get("pricing_service")

    get_current_user = _m["get_current_user"]
    normalize_role = _m["normalize_role"]

    _make_tx_ref = _m.get("_make_tx_ref")
    _make_stats_request_ref = _m.get("_make_stats_request_ref")
    _make_club_token_topup_ref = _m.get("_make_club_token_topup_ref")

    # ── Payment configuration ────────────────────────────────
    FLUTTERWAVE_SECRET_KEY = _m.get("FLUTTERWAVE_SECRET_KEY", "")
    FLUTTERWAVE_PUBLIC_KEY = _m.get("FLUTTERWAVE_PUBLIC_KEY", "")

    _match_lifecycle = MatchLifecycle(matches=matches_collection, clubs=clubs_collection,
                                      requests=match_requests_collection, legacy_fixtures=match_fixtures_collection,
                                      notifications=notifications_collection, logger=logger)
    _DEPS_READY = True

    logger.debug(
        "[club_dashboard_routes] _setup_dependencies COMPLETE | "
        "clubs_collection=%s | club_tokens_collection=%s | players_collection=%s",
        clubs_collection.name if clubs_collection is not None else "MISSING",
        club_tokens_collection.name if club_tokens_collection is not None else "MISSING",
        players_collection.name if players_collection is not None else "MISSING",
    )
# SECTION END: DEPENDENCY INJECTION
    
# ==============================================================================
# SECTION START: ROUTER
# ==============================================================================

router = APIRouter(prefix="/api", tags=["club-dashboard"])
# SECTION END: ROUTER




# ==============================================================================
# SECTION START: PYDANTIC MODELS
# ==============================================================================

class ManagementUpdateBody(BaseModel):
    management: List[Dict[str, Any]] = Field(default_factory=list)


class PasswordChangeBody(BaseModel):
    old_password: str
    new_password: str


class AccountDeletionBody(BaseModel):
    reason: str = ""


class TokenTopupBody(BaseModel):
    amount: float
    tokens: int
    description: Optional[str] = "Token top-up"
    entity: Optional[str] = "club"
    entity_id: Optional[str] = None


class TokenVerifyBody(BaseModel):
    transaction_id: str
    tx_ref: str


class YouTubeAddBody(BaseModel):
    url: str
    title: Optional[str] = "Club Video"


class StatsRequestBody(BaseModel):
    # Match details
    match_date: str
    match_time: str
    match_id: Optional[str] = None
    match_timezone: Optional[str] = "Africa/Lagos"
    match_type: Optional[str] = None

    # Club identity and match sides
    home_club_id: Optional[str] = None
    away_club_id: Optional[str] = None
    opposition_club_id: Optional[str] = None
    club_role: Optional[str] = "home"

    home_team: str
    away_team: str

    # Registered venue
    venue_id: Optional[str] = None
    venue_name: Optional[str] = None
    venue_address: Optional[str] = ""
    venue_detailed_address: Optional[str] = ""

    venue_country: Optional[str] = "Nigeria"
    venue_country_code: Optional[str] = None
    venue_state: Optional[str] = ""
    venue_lga: Optional[str] = ""
    venue_city: Optional[str] = ""
    venue_region: Optional[str] = ""
    venue_province: Optional[str] = ""
    venue_county: Optional[str] = ""

    venue_capacity: Optional[int] = None
    venue_type: Optional[str] = None
    venue_gps_lat: Optional[float] = None
    venue_gps_lng: Optional[float] = None

    # Tracking details
    jersey_color: Optional[str] = ""
    tracking_type: str = "club_and_players"
    player_ids: List[str] = Field(default_factory=list)
    player_name: Optional[str] = None
    player_stat_categories: List[str] = Field(default_factory=list)
    heatmap: bool = False

    # Contact and notes
    contact_phone: str
    notes: Optional[str] = None

    class Config:
        extra = "ignore"

class MatchRequestBody(BaseModel):
    requested_club_id: Optional[str] = None
    venue_id: Optional[str] = None
    venue_name: Optional[str] = None
    requested_club_name: Optional[str] = ""
    match_date: Optional[str] = None
    match_time: Optional[str] = None
    team_position: Optional[str] = None
    venue_country: Optional[str] = None
    venue_country_code: Optional[str] = None
    venue_state: Optional[str] = None
    venue_lga: Optional[str] = None
    venue_city: Optional[str] = None
    venue_region: Optional[str] = None
    venue_province: Optional[str] = None
    venue_detailed_address: Optional[str] = None
    venue_address: Optional[str] = None
    jersey_color: Optional[str] = None
    tracking_type: Optional[str] = "no_tracking"
    player_count: Optional[int] = None
    contact_phone: Optional[str] = None
    notes: Optional[str] = None

    class Config:
        # The frontend spreads ...mrForm which includes _stadiumSuggs (array of
        # stadium suggestion objects).  Without extra="ignore" Pydantic v1 raises
        # a validation error on unknown fields; v2 ignores them by default but this
        # makes the intent explicit and safe for both versions.
        extra = "ignore"


class CompetitionApplyBody(BaseModel):
    competition_id: Optional[str] = None
    club_id: Optional[str] = None
    club_name: Optional[str] = None


class SupportTicketBody(BaseModel):
    club_id: Optional[str] = None
    reason: str


class SupportChatBody(BaseModel):
    text: str
# SECTION END: PYDANTIC MODELS


# ==============================================================================
# SECTION START: INTERNAL HELPERS
# ==============================================================================

def _club_filter(uid: str) -> dict:
    """Return a MongoDB filter that matches a club by club_id or user_id."""
    return {"$or": [{"club_id": uid}, {"user_id": uid}]}


async def _resolve_club(uid: str) -> Optional[dict]:
    """Fetch a club document by club_id or user_id (or ObjectId)."""
    club = await clubs_collection.find_one(_club_filter(uid))
    if not club and len(uid) == 24:
        try:
            club = await clubs_collection.find_one({"_id": ObjectId(uid)})
        except Exception:
            pass
    return club


_CLUB_METRIC_ALIASES = {
    "goals_for": ("goals_for", "goals", "goals_scored"),
    "goals_against": ("goals_against", "goals_conceded", "conceded"),
    "short_passes": (
        "short_passes", "successful_short_passes", "short_passes_completed",
        "short_passes_accurate", "accurate_short_passes",
    ),
    "long_passes": (
        "long_passes", "successful_long_passes", "long_passes_completed",
        "long_passes_accurate", "accurate_long_passes",
    ),
    "shots_total": ("shots_total", "shots", "total_shots"),
    "shots_on_target": ("shots_on_target", "shots_on_goal", "on_target_shots"),
    "big_chances": ("big_chances", "big_chances_created"),
    "corners": ("corners", "corner_kicks", "corner"),
    "offsides": ("offsides", "offside"),
    "possession": ("possession", "possession_pct", "possession_percentage"),
    "passes_total": ("passes_total", "passes", "passes_attempted", "total_passes"),
    "passes_accurate": (
        "passes_accurate", "passes_completed", "accurate_passes",
        "successful_passes", "completed_passes",
    ),
    "pass_accuracy": ("pass_accuracy", "passing_accuracy", "pass_accuracy_pct"),
    "key_passes": ("key_passes",),
    "crosses_total": ("crosses_total", "crosses", "total_crosses", "crosses_attempted"),
    "crosses_accurate": (
        "crosses_accurate", "accurate_crosses", "successful_crosses", "crosses_completed",
    ),
    "clean_sheets": ("clean_sheets", "clean_sheet"),
    "tackles_total": ("tackles_total", "tackles", "total_tackles"),
    "tackles_won": ("tackles_won", "successful_tackles"),
    "interceptions": ("interceptions",),
    "clearances": ("clearances",),
    "aerial_duels_won": ("aerial_duels_won",),
    "saves": ("saves", "goalkeeper_saves"),
    "penalty_saves": ("penalty_saves",),
    "goals_against_avg": ("goals_against_avg",),
    "save_percentage": ("save_percentage", "save_pct"),
    "shots_faced": ("shots_faced", "shots_on_target_faced"),
    "yellow_cards": ("yellow_cards", "yellow_card"),
    "red_cards": ("red_cards", "red_card"),
    "fouls_committed": ("fouls_committed", "fouls", "fouls_given"),
    "fouls_won": ("fouls_won",),
}
_CLUB_ALIAS_TO_METRIC = {
    alias: metric
    for metric, aliases in _CLUB_METRIC_ALIASES.items()
    for alias in aliases
}
_TEAM_KEYS = {
    "home", "away", "home_stats", "away_stats", "homestats", "awaystats",
    "home_team", "away_team", "hometeam", "awayteam",
}


def _club_key(value: Any) -> str:
    """Normalize camelCase and punctuation to a stable metric key."""
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", str(value or ""))
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def _club_name_key(value: Any) -> str:
    text = str(value or "").casefold()
    return re.sub(r"[^a-z0-9]", "", text)


def _numeric_metric(value: Any) -> Optional[float]:
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        parsed = float(str(value).strip().replace("%", ""))
    except (TypeError, ValueError, OverflowError):
        return None
    if parsed != parsed or parsed in (float("inf"), float("-inf")):
        return None
    return parsed


def _team_metrics_from_container(container: Any, side: str) -> Dict[str, Any]:
    """Read a team's values from flat, nested, side-prefixed, or side-keyed data."""
    result: Dict[str, Any] = {}
    if not isinstance(container, dict):
        return result

    side_names = {
        "home": {"home", "home_stats", "homestats", "home_team", "hometeam"},
        "away": {"away", "away_stats", "awaystats", "away_team", "awayteam"},
    }
    other_side = "away" if side == "home" else "home"

    def visit(node: Any, depth: int = 0) -> None:
        if not isinstance(node, dict) or depth > 5:
            return
        for raw_key, value in node.items():
            key = _club_key(raw_key)
            if key in side_names[side]:
                if isinstance(value, dict):
                    visit(value, depth + 1)
                elif value is not None:
                    # Direct home/away numeric pairs are used by the tracker possession snapshot.
                    result.setdefault("possession", value)
                continue
            if key in side_names[other_side]:
                continue
            if key.startswith(side + "_"):
                result[key[len(side) + 1:]] = value
                continue
            if key.startswith(other_side + "_"):
                continue
            if isinstance(value, dict):
                # Some snapshots encode each metric as {home: n, away: n}.
                selected = None
                has_selected_side = False
                for team_key in side_names[side]:
                    if team_key in value:
                        selected = value[team_key]
                        has_selected_side = True
                        break
                if not has_selected_side and side in value:
                    selected = value[side]
                    has_selected_side = True
                if has_selected_side:
                    if isinstance(selected, dict):
                        visit(selected, depth + 1)
                    elif selected is not None:
                        result[key] = selected
                    continue

                # Preserve the meaning of common nested widget groups such as
                # passes: {attempted, completed} and tackles: {total, won}.
                group = key
                if group in {"passes", "passing"}:
                    for child_key, child_value in value.items():
                        child = _club_key(child_key)
                        if child in {"attempted", "attempts", "total", "total_passes", "count"}:
                            result["passes_total"] = child_value
                        elif child in {"completed", "accurate", "successful", "success"}:
                            result["passes_accurate"] = child_value
                        elif child in {"accuracy", "pass_accuracy"}:
                            result["pass_accuracy"] = child_value
                elif group in {"shots", "shooting"}:
                    for child_key, child_value in value.items():
                        child = _club_key(child_key)
                        if child in {"total", "attempted", "attempts"}:
                            result["shots_total"] = child_value
                        elif child in {"on_target", "on_goal", "target"}:
                            result["shots_on_target"] = child_value
                elif group in {"crosses", "crossing"}:
                    for child_key, child_value in value.items():
                        child = _club_key(child_key)
                        if child in {"total", "attempted", "attempts", "count"}:
                            result["crosses_total"] = child_value
                        elif child in {"accurate", "completed", "successful", "success"}:
                            result["crosses_accurate"] = child_value
                elif group in {"tackles", "tackling"}:
                    for child_key, child_value in value.items():
                        child = _club_key(child_key)
                        if child in {"total", "attempted", "attempts", "count"}:
                            result["tackles_total"] = child_value
                        elif child in {"won", "successful", "success"}:
                            result["tackles_won"] = child_value
                elif group in {"duels", "duel"}:
                    for child_key, child_value in value.items():
                        if _club_key(child_key) in {"won", "successful", "success"}:
                            result["duels_won"] = child_value
                elif group in {"saves", "goalkeeping"}:
                    if value.get("count") is not None:
                        result["saves"] = value["count"]
                # Stats Tracker stores each club metric as {count, success, failure, types, outcomes}.
                canonical_metric = _CLUB_ALIAS_TO_METRIC.get(group)
                if canonical_metric and value.get("count") is not None:
                    result[canonical_metric] = value["count"]
                if group in {"passes", "passing"} and isinstance(value.get("success"), (int, float)):
                    result["passes_accurate"] = value["success"]
                elif group in {"crosses", "crossing"} and isinstance(value.get("success"), (int, float)):
                    result["crosses_accurate"] = value["success"]
                elif group in {"tackles", "tackling"} and isinstance(value.get("success"), (int, float)):
                    result["tackles_won"] = value["success"]
                elif group in {"duels", "duel"} and isinstance(value.get("success"), (int, float)):
                    result["duels_won"] = value["success"]
                visit(value, depth + 1)
            elif key not in {"events", "players", "lineups", "metadata"}:
                result[key] = value

    visit(container)
    return result


def _canonical_club_metrics(raw: Dict[str, Any]) -> Dict[str, float]:
    """Map tracker/legacy aliases to the exact keys rendered by the club UI."""
    metrics: Dict[str, float] = {}
    for key, value in raw.items():
        canonical = _CLUB_ALIAS_TO_METRIC.get(_club_key(key))
        parsed = (
            float(value)
            if canonical == "clean_sheets" and isinstance(value, bool)
            else _numeric_metric(value)
        )
        if canonical and parsed is not None and canonical not in metrics:
            metrics[canonical] = parsed
    return metrics


def _club_event_metrics(events: Any, side: str) -> Dict[str, float]:
    """Use the tracker's normalized club event stream when totals are absent."""
    totals: Dict[str, float] = {}
    if not isinstance(events, list):
        return totals
    for event in events:
        if not isinstance(event, dict):
            continue
        team = _club_key(
            event.get("team") or event.get("club_team") or event.get("team_side")
        )
        if team not in {side, side + "_team", side + "_club"}:
            continue
        key = _club_key(
            event.get("metric_key") or event.get("metric") or event.get("key")
        )
        event_type = _club_key(event.get("type") or event.get("event_type"))
        outcome = _club_key(event.get("outcome") or event.get("outcome_label"))
        if key in {"goal", "goals", "goal_scored"} or event_type in {"goal", "goal_scored"}:
            totals["goals_for"] = totals.get("goals_for", 0) + 1
            continue
        canonical = _CLUB_ALIAS_TO_METRIC.get(key)
        if canonical:
            totals[canonical] = totals.get(canonical, 0) + 1
        elif key in {"pass", "passing"} or event_type in {"pass", "passing"}:
            totals["passes_total"] = totals.get("passes_total", 0) + 1
            if any(word in outcome for word in ("accurate", "complete", "success")):
                totals["passes_accurate"] = totals.get("passes_accurate", 0) + 1
        elif key in {"cross", "crossing"} or event_type in {"cross", "crossing"}:
            totals["crosses_total"] = totals.get("crosses_total", 0) + 1
            if any(word in outcome for word in ("accurate", "complete", "success")):
                totals["crosses_accurate"] = totals.get("crosses_accurate", 0) + 1
        elif key in {"tackle", "tackling"} or event_type in {"tackle", "tackling"}:
            totals["tackles_total"] = totals.get("tackles_total", 0) + 1
            if any(word in outcome for word in ("won", "success")):
                totals["tackles_won"] = totals.get("tackles_won", 0) + 1
        elif key in {"shot", "shooting"} or event_type in {"shot", "shooting"}:
            totals["shots_total"] = totals.get("shots_total", 0) + 1
            if any(word in outcome for word in ("on_target", "on_goal", "target")):
                totals["shots_on_target"] = totals.get("shots_on_target", 0) + 1

        if key in {"card", "cards"} or event_type in {"card", "yellow_card", "red_card"}:
            card = _club_key(
                event.get("card_type") or event.get("type_label") or outcome
            )
            if "yellow" in card or event_type == "yellow_card":
                totals["yellow_cards"] = totals.get("yellow_cards", 0) + 1
            elif "red" in card or event_type == "red_card":
                totals["red_cards"] = totals.get("red_cards", 0) + 1
    return totals


def _tracker_timeline_events(events: Any) -> List[dict]:
    """Adapt normalized club events to the match-timeline fields used by the HTML."""
    timeline: List[dict] = []
    if not isinstance(events, list):
        return timeline
    for event in events:
        if not isinstance(event, dict):
            continue
        metric = _club_key(
            event.get("metric_key") or event.get("metric") or event.get("key")
        )
        raw_type = _club_key(event.get("type") or event.get("event_type"))
        descriptor = " ".join(
            str(event.get(key) or "")
            for key in ("type_label", "outcome_label", "outcome", "card_type")
        ).casefold()
        if metric in {"goal", "goals", "goal_scored"} or raw_type in {"goal", "goal_scored"}:
            event_type = "goal"
        elif metric in {"yellow_card", "yellow_cards"} or "yellow" in descriptor:
            event_type = "yellow_card"
        elif metric in {"red_card", "red_cards"} or "red" in descriptor:
            event_type = "red_card"
        elif metric in {"substitution", "sub"} or raw_type == "substitution":
            event_type = "substitution"
        else:
            event_type = (
                metric if raw_type in {"", "club_tracker"} else raw_type
            ) or "event"
        raw_minute = _numeric_metric(event.get("minute"))
        if raw_minute is None:
            seconds = _numeric_metric(
                event.get("absolute_match_time")
                or event.get("match_time")
                or event.get("elapsed_seconds")
            )
            raw_minute = (seconds / 60) if seconds is not None else None
        timeline.append({
            **event,
            "type": event_type,
            "team": _club_key(event.get("team") or event.get("club_team")),
            "minute": max(0, int(raw_minute + 0.999)) if raw_minute is not None else "",
            "player": (
                event.get("player")
                or event.get("player_name")
                or event.get("playerName")
                or event.get("name")
                or ""
            ),
            "assist": event.get("assist") or event.get("assist_name") or "",
            "playerIn": event.get("playerIn") or event.get("player_in") or "",
            "playerOut": event.get("playerOut") or event.get("player_out") or "",
        })
    return timeline


def _submission_request_ids(record: Dict[str, Any]) -> set:
    values = []
    for key in ("assignment_id", "stats_request_id", "request_id", "reference_id"):
        values.append(record.get(key))
    for key in ("assignment_ids", "request_ids"):
        items = record.get(key)
        if isinstance(items, list):
            values.extend(items)
    return {str(value).strip() for value in values if value not in (None, "")}


def _request_lookup(request_docs: List[dict]) -> Dict[str, dict]:
    lookup: Dict[str, dict] = {}
    for doc in request_docs:
        for key in ("_id", "id", "request_id", "assignment_id", "reference_id"):
            value = doc.get(key)
            if value not in (None, ""):
                lookup[str(value)] = doc
    return lookup


async def _club_tracker_context(uid: str, club: dict):
    """Load the club's request/assignment IDs to join tracker submissions safely."""
    ids = {
        str(value)
        for value in (
            uid, club.get("club_id"), club.get("user_id"), club.get("unique_id"),
            club.get("_id"),
        )
        if value not in (None, "")
    }
    owner_or = []
    for field in ("club_id", "user_id", "unique_id", "owner_id"):
        owner_or.extend({field: value} for value in ids)
    object_ids = []
    for value in ids:
        try:
            if ObjectId.is_valid(value):
                object_ids.append(ObjectId(value))
        except Exception:
            pass
    owner_or.extend({"_id": value} for value in object_ids)

    request_docs: List[dict] = []
    if owner_or and stats_requests_collection is not None:
        request_docs = await (
            stats_requests_collection.find({"$or": owner_or})
            .sort("submitted_at", -1)
            .limit(500)
            .to_list(length=500)
        )

    linked_ids = set()
    for request_doc in request_docs:
        linked_ids.update(_submission_request_ids(request_doc))
        for key in ("_id", "id", "reference_id", "request_id"):
            value = request_doc.get(key)
            if value not in (None, ""):
                linked_ids.add(str(value))

    if linked_ids and dco_assignments_collection is not None:
        linked_list = list(linked_ids)
        assignment_filter = {
            "$or": [
                {"stats_request_id": {"$in": linked_list}},
                {"request_id": {"$in": linked_list}},
                {"assignment_id": {"$in": linked_list}},
            ]
        }
        assignments = await (
            dco_assignments_collection.find(assignment_filter)
            .sort("created_at", -1)
            .limit(500)
            .to_list(length=500)
        )
        for assignment in assignments:
            linked_ids.update(_submission_request_ids(assignment))
            for key in ("_id", "id", "assignment_id", "reference_id"):
                value = assignment.get(key)
                if value not in (None, ""):
                    linked_ids.add(str(value))
    return ids, linked_ids, request_docs, _request_lookup(request_docs)


def _tracker_submission_query(ids: set, linked_ids: set, club: dict) -> Optional[dict]:
    """Build a database query restricted to persisted club/request ownership identifiers.

    Display names are deliberately excluded: two clubs can share a name, and a name-only
    join could expose another club's submitted statistics.
    """
    conditions = []
    if linked_ids:
        values = list(linked_ids)
        conditions.extend([
            {"assignment_id": {"$in": values}},
            {"assignment_ids": {"$in": values}},
            {"stats_request_id": {"$in": values}},
            {"request_id": {"$in": values}},
        ])
    if ids:
        for field in ("club_id", "user_id", "clubId"):
            conditions.append({field: {"$in": list(ids)}})
    if not conditions:
        return None
    return {
        "$and": [
            {
                "$or": [
                    {"entity_type": "club"},
                    {"tracking_type": {"$in": ["club", "club_tracking", "club_match"]}},
                ]
            },
            {"$or": conditions},
        ]
    }


def _find_request_for_submission(record: dict, request_lookup: Dict[str, dict]) -> dict:
    for identifier in _submission_request_ids(record):
        if identifier in request_lookup:
            return request_lookup[identifier]
    return {}


def _tracker_record_matches_club(
    record: dict, ids: set, linked_ids: set, club: dict
) -> bool:
    entity_type = _club_key(record.get("entity_type") or record.get("entityType"))
    if entity_type and entity_type != "club":
        return False
    if _submission_request_ids(record) & linked_ids:
        return True
    direct_ids = {
        str(record.get(key))
        for key in ("club_id", "user_id", "clubId")
        if record.get(key) not in (None, "")
    }
    if direct_ids & ids:
        return True
    # No display-name fallback here. Ownership must be established through
    # the authenticated club identifiers or the club's persisted request IDs.
    return False


def _match_report_stats_shape(flat: Dict[str, Any]) -> Dict[str, Any]:
    """Map club-tracker totals to the grouped metric schema consumed by MatchReport."""
    groups: Dict[str, Dict[str, Any]] = {"overview": {}, "attack": {}, "passes": {}, "defense": {}, "goalkeeper": {}}
    mapping = {
        "overview": {"possession": "possession", "shots_total": "shots_total", "shots_on_target": "shots_on_target", "big_chances": "big_chances"},
        "attack": {"shots_inside_box": "shots_inside_box", "shots_outside_box": "shots_outside_box", "hit_woodwork": "hit_woodwork", "corners": "corners", "free_kicks": "free_kicks", "offsides": "offsides", "touches_opposition_box": "touches_opposition_box", "headed_goals": "headed_goals", "big_chances_scored": "big_chances_scored", "big_chances_missed": "big_chances_missed"},
        "passes": {"passes_total": "passes_total", "passes_accurate": "passes_accurate", "long_passes": "long_passes", "long_passes_accurate": "long_passes_accurate", "passes_final_third": "passes_final_third", "passes_final_third_accurate": "passes_final_third_accurate", "crosses_total": "crosses", "crosses_accurate": "crosses_accurate", "expected_assists": "expected_assists", "key_passes": "key_passes", "throw_ins": "throw_ins"},
        "defense": {"fouls_committed": "fouls_committed", "tackles_total": "tackles_total", "tackles_won": "tackles_won", "aerial_duels_won": "duels_won", "clearances": "clearances", "interceptions": "interceptions", "errors_leading_to_shot": "errors_leading_to_shot", "errors_leading_to_goal": "errors_leading_to_goal", "yellow_cards": "yellow_cards", "red_cards": "red_cards"},
        "goalkeeper": {"saves": "saves", "xgot_faced": "xgot_faced", "goals_prevented": "goals_prevented", "goal_kicks": "goal_kicks"},
    }
    for group, fields in mapping.items():
        for source_key, target_key in fields.items():
            if flat.get(source_key) is not None:
                groups[group][target_key] = flat[source_key]
    return {key: value for key, value in groups.items() if value}


def _player_event_metrics_for_side(
    players: Any, side: str, home_name: str = "", away_name: str = ""
) -> Dict[str, float]:
    """Derive team-level fallback totals from canonical player event records.

    Explicit club-tracking metrics remain authoritative. These totals only fill
    metrics that were not directly submitted at team level.
    """
    totals: Dict[str, float] = {}
    if not isinstance(players, list):
        return totals
    home_key = _club_name_key(home_name)
    away_key = _club_name_key(away_name)
    for player in players:
        if not isinstance(player, dict):
            continue
        player_side = _club_key(
            player.get("team_side") or player.get("team") or player.get("side")
        )
        if player_side not in {"home", "away"}:
            team_name = _club_name_key(
                player.get("team_name") or player.get("team") or player.get("club")
            )
            if team_name and team_name == home_key:
                player_side = "home"
            elif team_name and team_name == away_key:
                player_side = "away"
        if player_side != side:
            continue
        events = player.get("player_events") or player.get("events") or []
        if not isinstance(events, list):
            continue
        for event in events:
            if not isinstance(event, dict):
                continue
            metric = _club_key(event.get("metric") or event.get("metric_key") or event.get("event_type"))
            outcome = _club_key(event.get("outcome_detail") or event.get("outcome") or event.get("outcome_label"))
            value_type = _club_key(event.get("value_type") or event.get("sub_key") or event.get("type"))
            def add(key, amount=1):
                totals[key] = totals.get(key, 0) + amount
            if metric in {"goal", "goals", "goal_scored"}:
                add("goals_for")
            elif metric == "assists":
                add("assists")
            elif metric in {"pass", "passes", "passing"}:
                add("passes_total")
                if outcome in {"success", "successful", "accurate", "complete", "completed"}:
                    add("passes_accurate")
            elif metric in {"cross", "crosses", "crossing"}:
                add("crosses_total")
                if outcome in {"success", "successful", "accurate", "complete", "completed"}:
                    add("crosses_accurate")
            elif metric in {"shot", "shots", "shooting"}:
                add("shots_total")
                if outcome in {"on_target", "on_goal", "target"}:
                    add("shots_on_target")
            elif metric in {"corner", "corners"}:
                add("corners")
            elif metric == "interceptions":
                add("interceptions")
            elif metric in {"duel", "duels"}:
                if outcome in {"success", "won", "successful"}:
                    add("duels_won")
            elif metric in {"tackle", "tackles", "tackling"}:
                add("tackles_total")
                if outcome in {"success", "won", "successful"}:
                    add("tackles_won")
            elif metric == "clearances":
                add("clearances")
            elif metric == "saves":
                add("saves")
            elif metric == "offsides":
                add("offsides")
            elif metric in {"foul", "fouls_committed"}:
                add("fouls_committed")
            elif metric == "fouls_won":
                add("fouls_won")
            elif metric in {"dispossessed", "possession_losses"}:
                add("possession_losses")
            elif metric in {"progressive_passes", "progressive_pass"}:
                add("progressive_passes")
            elif metric in {"progressive_carries", "progressive_carry"}:
                add("progressive_carries")
            elif metric in {"final_third_entries", "final_third_entry"}:
                add("final_third_entries")
            elif metric in {"cards", "card"}:
                card = value_type or outcome
                if "red" in card:
                    add("red_cards")
                elif "yellow" in card:
                    add("yellow_cards")
    return totals


def _tracker_match_document(
    source: dict, club: dict, uid: str, request_lookup: Dict[str, dict]
) -> dict:
    record = (
        MongoSerializer.serialize_document(source)
        if MongoSerializer is not None
        else dict(source)
    )
    raw_match = record.get("match") if isinstance(record.get("match"), dict) else {}
    request_doc = _find_request_for_submission(source, request_lookup)
    tracking = record.get("club_tracking")
    if not isinstance(tracking, dict):
        tracking = {}

    def pick(*values, default=None):
        for value in values:
            if value not in (None, ""):
                return value
        return default

    home_name = pick(
        raw_match.get("home_team_name"), raw_match.get("home_team"),
        raw_match.get("homeTeam"), record.get("home_team"),
        record.get("home_team_name"), request_doc.get("home_team"),
        request_doc.get("homeTeam"), default="Home",
    )
    away_name = pick(
        raw_match.get("away_team_name"), raw_match.get("away_team"),
        raw_match.get("awayTeam"), record.get("away_team"),
        record.get("away_team_name"), request_doc.get("away_team"),
        request_doc.get("awayTeam"), default="Away",
    )
    home_score = pick(
        raw_match.get("home_score"), raw_match.get("homeScore"),
        raw_match.get("score", {}).get("home") if isinstance(raw_match.get("score"), dict) else None,
        record.get("home_score"), record.get("homeScore"),
    )
    away_score = pick(
        raw_match.get("away_score"), raw_match.get("awayScore"),
        raw_match.get("score", {}).get("away") if isinstance(raw_match.get("score"), dict) else None,
        record.get("away_score"), record.get("awayScore"),
    )
    match_date = pick(
        raw_match.get("match_date"), raw_match.get("date"),
        record.get("match_date"), request_doc.get("match_date"),
    )
    score = {
        "home": home_score if home_score is not None else "—",
        "away": away_score if away_score is not None else "—",
    }

    club_names = {
        _club_name_key(value)
        for value in (club.get("club_name"), club.get("name"), request_doc.get("club_name"))
        if value
    }
    side = _club_key(
        request_doc.get("club_role")
        or request_doc.get("club_side")
        or tracking.get("club_side")
        or record.get("club_side")
    )
    if side.startswith("home") or side in {"host", "h"}:
        side = "home"
    elif side.startswith("away") or side in {"visitor", "a"}:
        side = "away"
    else:
        side = None
    if side is None:
        if _club_name_key(home_name) in club_names:
            side = "home"
        elif _club_name_key(away_name) in club_names:
            side = "away"

    home_raw: Dict[str, Any] = {}
    away_raw: Dict[str, Any] = {}
    sources = [
        tracking,
        tracking.get("stats"),
        tracking.get("derived"),
        tracking.get("possession"),
        raw_match.get("team_stats"),
        raw_match.get("teamStats"),
        raw_match.get("club_stats"),
        raw_match.get("clubStats"),
        record.get("team_stats"),
        record.get("teamStats"),
        record.get("club_stats"),
        record.get("clubStats"),
        record.get("home_stats"),
        record.get("away_stats"),
    ]
    for container in sources:
        home_raw.update(_team_metrics_from_container(container, "home"))
        away_raw.update(_team_metrics_from_container(container, "away"))
    home_stats = _canonical_club_metrics(home_raw)
    away_stats = _canonical_club_metrics(away_raw)

    events = tracking.get("events") or []
    for field, side_stats, event_side in (
        ("home", home_stats, "home"),
        ("away", away_stats, "away"),
    ):
        for key, value in _club_event_metrics(events, event_side).items():
            side_stats.setdefault(key, value)

    # If a DCO submitted player-level events but did not separately enter
    # every team total, aggregate those player events into the matching club
    # metric fields. Existing team-level values always take precedence.
    player_profiles_for_team = record.get("submission_players") or record.get("players") or []
    for side, side_stats in (("home", home_stats), ("away", away_stats)):
        for key, value in _player_event_metrics_for_side(
            player_profiles_for_team, side, str(home_name or ""), str(away_name or "")
        ).items():
            side_stats.setdefault(key, value)

    if home_score is not None and away_score is not None:
        home_goals = _numeric_metric(home_score)
        away_goals = _numeric_metric(away_score)
        if home_goals is not None and away_goals is not None:
            home_stats.setdefault("goals_for", home_goals)
            home_stats.setdefault("goals_against", away_goals)
            home_stats.setdefault("clean_sheets", 1 if away_goals == 0 else 0)
            away_stats.setdefault("goals_for", away_goals)
            away_stats.setdefault("goals_against", home_goals)
            away_stats.setdefault("clean_sheets", 1 if home_goals == 0 else 0)

    for team_stats in (home_stats, away_stats):
        passes = team_stats.get("passes_total")
        accurate = team_stats.get("passes_accurate")
        if "pass_accuracy" not in team_stats and passes and accurate is not None:
            team_stats["pass_accuracy"] = round(accurate * 100 / passes, 1)
        if "goals_against_avg" not in team_stats and "goals_against" in team_stats:
            team_stats["goals_against_avg"] = team_stats["goals_against"]
        shots_faced = team_stats.get("shots_faced")
        saves = team_stats.get("saves")
        if "save_percentage" not in team_stats and shots_faced and saves is not None:
            team_stats["save_percentage"] = round(saves * 100 / shots_faced, 1)

    club_id = str(club.get("club_id") or club.get("user_id") or uid)
    home_team_id = pick(
        raw_match.get("home_team_id"), raw_match.get("homeTeamId"),
        record.get("home_team_id"),
    )
    away_team_id = pick(
        raw_match.get("away_team_id"), raw_match.get("awayTeamId"),
        record.get("away_team_id"),
    )
    if side == "home":
        home_team_id = home_team_id or club_id
    elif side == "away":
        away_team_id = away_team_id or club_id

    home_report_stats = _match_report_stats_shape(home_stats)
    away_report_stats = _match_report_stats_shape(away_stats)
    result_code = ""
    if side in {"home", "away"} and home_score is not None and away_score is not None:
        hs, aws = _numeric_metric(home_score), _numeric_metric(away_score)
        if hs is not None and aws is not None:
            own, opponent = (hs, aws) if side == "home" else (aws, hs)
            result_code = "W" if own > opponent else "L" if own < opponent else "D"

    result = dict(record)
    result.update({
        "_id": str(record.get("_id") or record.get("match_id") or ""),
        "_source": "stats_tracker",
        "club_id": club_id,
        "club_side": side or "",
        "home_team": home_name,
        "away_team": away_name,
        "homeTeam": home_name,
        "awayTeam": away_name,
        "home_score": home_score,
        "away_score": away_score,
        "score": score,
        "match_date": match_date,
        "date": match_date,
        "match_id": pick(
            raw_match.get("match_id"), raw_match.get("id"), record.get("match_id"),
            record.get("assignment_id"), record.get("_id"), default="",
        ),
        "home_team_id": home_team_id,
        "away_team_id": away_team_id,
        "home_club_id": home_team_id if side == "home" else record.get("home_club_id"),
        "away_club_id": away_team_id if side == "away" else record.get("away_club_id"),
        "home_stats": home_report_stats,
        "away_stats": away_report_stats,
        "team_stats": {"home": home_report_stats, "away": away_report_stats},
        "club_stats": (home_stats if side == "home" else away_stats if side == "away" else {}),
        "result": result_code,
        "competition": pick(raw_match.get("competition"), record.get("competition"), request_doc.get("competition"), default=""),
        "venue": pick(raw_match.get("venue_name"), raw_match.get("venue"), record.get("venue"), default=""),
        "status": record.get("status") or "submitted",
        "events": _tracker_timeline_events(events),
    })
    # Prefer the normalized player collection (it carries the canonical player
    # identity/position/order); fall back to the compact profiles embedded in
    # older submission documents. Player events remain attached as source data
    # so the browser can calculate the displayed per-player counters losslessly.
    if not result.get("lineups") and isinstance(raw_match.get("lineups"), dict):
        result["lineups"] = raw_match["lineups"]
    player_profiles = record.get("submission_players") or record.get("players") or []
    if isinstance(player_profiles, list) and player_profiles:
        home_players: List[dict] = []
        away_players: List[dict] = []
        all_players: List[dict] = []
        for raw_player in player_profiles:
            if not isinstance(raw_player, dict):
                continue
            player = dict(raw_player)
            player["name"] = pick(player.get("player_name"), player.get("name"), default="Player")
            player["number"] = pick(player.get("jersey_number"), player.get("jerseyNumber"), player.get("number"))
            player["player_id"] = pick(player.get("player_id"), player.get("playerId"), player.get("_id"))
            player["substitute"] = str(player.get("status") or "").lower() in {"substitute", "substituted", "bench", "unused_substitute"}
            player["came_on"] = str(player.get("status") or "").lower() in {"substituted", "subbed_in", "used_substitute"}
            player["events"] = player.get("player_events") if isinstance(player.get("player_events"), list) else []
            all_players.append(player)
            player_side = _club_key(player.get("team_side") or player.get("team") or player.get("side"))
            if player_side not in {"home", "away"}:
                team_name_key = _club_name_key(player.get("team_name") or player.get("team") or player.get("club"))
                if team_name_key and team_name_key == _club_name_key(home_name):
                    player_side = "home"
                elif team_name_key and team_name_key == _club_name_key(away_name):
                    player_side = "away"
            if player_side == "home":
                home_players.append(player)
            elif player_side == "away":
                away_players.append(player)
        result["players"] = all_players
        if not result.get("lineups") and (home_players or away_players):
            result["lineups"] = {
                "home": {"players": home_players},
                "away": {"players": away_players},
            }
    return result


def _match_identity(match: dict) -> tuple:
    match_id = str(match.get("match_id") or "").strip().casefold()
    date = str(match.get("match_date") or match.get("date") or "").strip()[:10]
    teams = tuple(sorted((
        _club_name_key(match.get("home_team") or match.get("homeTeam")),
        _club_name_key(match.get("away_team") or match.get("awayTeam")),
    )))
    return (match_id, date, teams)


async def _club_match_records(
    uid: str, club: dict, *, limit: int = 500, page: int = 1,
    include_player_data: bool = False,
) -> List[dict]:
    """Merge tracker submissions with legacy match_data, preferring tracker rows."""
    ids, linked_ids, request_docs, request_lookup = await _club_tracker_context(uid, club)
    tracker_query = _tracker_submission_query(ids, linked_ids, club)
    tracker_rows: List[dict] = []
    if tracker_query and stat_submissions_collection is not None:
        raw_rows = await (
            stat_submissions_collection.find(tracker_query)
            .sort("submitted_at", -1)
            .limit(1000)
            .to_list(length=1000)
        )
        # Player profiles and their atomic events are stored in normalized
        # companion collections. Hydrate them here so the Club Match Centre
        # can render the actual submitted lineups and player metric totals.
        submission_ids = [row.get("_id") for row in raw_rows if row.get("_id") is not None]
        if include_player_data and submission_ids and stat_submission_players_collection is not None:
            player_docs = await stat_submission_players_collection.find({
                "submission_id": {"$in": submission_ids}, "payment_hold": {"$ne": True}
            }).sort("player_order", 1).limit(5000).to_list(length=5000)
            player_event_docs = []
            if stat_events_collection is not None:
                player_event_docs = await stat_events_collection.find({
                    "submission_id": {"$in": submission_ids},
                    "submission_player_id": {"$exists": True},
                }).sort("event_order", 1).limit(20000).to_list(length=20000)
            events_by_player: Dict[str, List[dict]] = {}
            for event in player_event_docs:
                player_key = str(event.get("submission_player_id") or "")
                if player_key:
                    events_by_player.setdefault(player_key, []).append(event)
            players_by_submission: Dict[str, List[dict]] = {}
            for player in player_docs:
                hydrated = dict(player)
                hydrated["player_events"] = events_by_player.get(str(player.get("_id") or ""), [])
                players_by_submission.setdefault(str(player.get("submission_id") or ""), []).append(hydrated)
            for row in raw_rows:
                row["submission_players"] = players_by_submission.get(str(row.get("_id") or ""), [])
        # Club event rows are also persisted in the tracker's normalized
        # stat_events collection. Read them only when an older/partial root
        # submission does not contain its embedded event snapshot.
        rows_missing_events = [
            row for row in raw_rows
            if not (
                isinstance(row.get("club_tracking"), dict)
                and isinstance(row["club_tracking"].get("events"), list)
                and row["club_tracking"].get("events")
            )
        ]
        event_ids = [row.get("_id") for row in rows_missing_events if row.get("_id") is not None]
        if event_ids and stat_events_collection is not None:
            normalized_events = await (
                stat_events_collection.find({
                    "submission_id": {"$in": event_ids},
                    "entity_type": "club",
                })
                .limit(20000)
                .to_list(length=20000)
            )
            events_by_submission: Dict[str, List[dict]] = {}
            for event in normalized_events:
                submission_id = str(event.get("submission_id") or "")
                events_by_submission.setdefault(submission_id, []).append(event)
            for row in rows_missing_events:
                found = events_by_submission.get(str(row.get("_id") or ""), [])
                if found:
                    tracking = row.get("club_tracking")
                    if not isinstance(tracking, dict):
                        tracking = {}
                        row["club_tracking"] = tracking
                    tracking["events"] = found
        tracker_rows = [
            _tracker_match_document(row, club, uid, request_lookup)
            for row in raw_rows
            if _tracker_record_matches_club(row, ids, linked_ids, club)
        ]

    legacy_rows: List[dict] = []
    legacy_or = []
    for field in ("club_id", "user_id"):
        legacy_or.extend({field: value} for value in ids)
    for name in (club.get("club_name"), club.get("name")):
        if name:
            exact = "^" + re.escape(str(name).strip()) + "$"
            legacy_or.extend([
                {"home_team": {"$regex": exact, "$options": "i"}},
                {"away_team": {"$regex": exact, "$options": "i"}},
            ])
    if legacy_or and match_data_collection is not None:
        raw_legacy = await (
            match_data_collection.find({"$or": legacy_or})
            .sort("match_date", -1)
            .limit(1000)
            .to_list(length=1000)
        )
        for row in raw_legacy:
            legacy = (
                MongoSerializer.serialize_document(row)
                if MongoSerializer is not None
                else dict(row)
            )
            legacy["_source"] = legacy.get("_source") or "legacy_match_data"
            legacy_rows.append(legacy)

    merged: List[dict] = []
    seen_ids = set()
    seen_fixture_keys = set()
    # New normalized tracker rows win when an older match_data row describes
    # the same fixture; unrelated legacy history is retained.
    for row in tracker_rows + legacy_rows:
        identity = _match_identity(row)
        match_id, date, teams = identity
        fixture_key = (date, teams) if date and all(teams) else None
        if (match_id and match_id in seen_ids) or (
            fixture_key is not None and fixture_key in seen_fixture_keys
        ):
            continue
        merged.append(row)
        if match_id:
            seen_ids.add(match_id)
        if fixture_key is not None:
            seen_fixture_keys.add(fixture_key)

    def sort_key(row):
        value = row.get("match_date") or row.get("date") or row.get("submitted_at") or ""
        return str(value)

    merged.sort(key=sort_key, reverse=True)
    offset = max(0, page - 1) * limit
    page_rows = merged[offset:offset + limit]
    await _apply_performance_rule(page_rows, club)
    return page_rows


async def _apply_performance_rule(rows: List[dict], club: dict) -> None:
    """Match cards carry performance scores only when 11 players of each team were tracked.

    The club's own score for a match is the average of its participating players' scores.
    """
    from services import performance_engine
    await performance_engine.apply_match_gate(rows)
    own_names = {_club_name_key(name) for name in (club.get("club_name"), club.get("name")) if name}
    for row in rows:
        withheld = row.get("performance_score_status") != "published"
        if withheld:
            groups = [row.get("players")]
            lineups = row.get("lineups") if isinstance(row.get("lineups"), dict) else {}
            groups += [(lineups.get(side) or {}).get("players") if isinstance(lineups.get(side), dict) else None
                       for side in ("home", "away")]
            for group in groups:
                for player in group if isinstance(group, list) else []:
                    if isinstance(player, dict) and player.get("performance_score"):
                        player["performance_score"] = None
        side = str(row.get("club_side") or row.get("side") or "").lower()
        if side not in ("home", "away"):
            home = _club_name_key(row.get("home_team") or row.get("home_team_name"))
            away = _club_name_key(row.get("away_team") or row.get("away_team_name"))
            side = "home" if home and home in own_names else "away" if away and away in own_names else ""
        row["club_performance_score"] = None if withheld else performance_engine.club_score(row, side)
        row["opponent_performance_score"] = (
            None if withheld or not side
            else performance_engine.club_score(row, "away" if side == "home" else "home"))


_CLUB_SEARCH_METRIC_ALIASES = {
    "possession": ("possession", "avg_possession", "average_possession", "possession_avg", "possession_percentage", "possession_pct"),
    "short_passes": ("short_passes", "successful_short_passes", "short_passes_completed", "short_passes_accurate", "accurate_short_passes"),
    "long_passes": ("long_passes", "successful_long_passes", "long_passes_completed", "long_passes_accurate", "accurate_long_passes"),
    "goals_scored": ("goals_scored", "goals_for", "goals", "total_goals"),
    "goals_conceded": ("goals_conceded", "goals_against", "goals_allowed"),
    "win_rate": ("win_rate", "win_rate_pct", "win_percentage", "wins_percentage"),
}

_CLUB_SEARCH_METRIC_BOUNDS = {
    "possession": (0.0, 100.0),
    "short_passes": (0.0, 1000.0),
    "long_passes": (0.0, 1000.0),
    "goals_scored": (0.0, 20.0),
    "goals_conceded": (0.0, 20.0),
    "win_rate": (0.0, 100.0),
}


def _club_search_performance(club: dict, matches: List[dict]) -> Dict[str, Any]:
    """Build the per-match metrics the match-request range controls consume."""
    sources = [
        club.get("stats"),
        club.get("season_stats"),
        club.get("seasonStats"),
        club.get("club_stats"),
        club.get("clubStats"),
        club.get("performance"),
        club.get("summary"),
        club.get("summary_stats"),
        club.get("summaryStats"),
        club.get("stats_summary"),
        club.get("statsSummary"),
        club.get("results_summary"),
        club.get("resultsSummary"),
    ]
    profile_stats: Dict[str, Any] = {}
    direct_keys = {
        alias
        for aliases in _CLUB_SEARCH_METRIC_ALIASES.values()
        for alias in aliases
    }
    direct_keys.update({"wins", "win_count", "matches_played", "matchesPlayed", "played"})
    for key in direct_keys:
        if club.get(key) is not None:
            profile_stats[key] = club[key]
    for source in reversed(sources):
        if isinstance(source, dict):
            profile_stats.update(source)

    ids = {
        str(value).strip()
        for value in (
            club.get("club_id"), club.get("user_id"), club.get("unique_id"),
            club.get("_id"), club.get("id"),
        )
        if value not in (None, "")
    }
    names = {
        _club_name_key(value)
        for value in (club.get("club_name"), club.get("name"))
        if value
    }
    metric_sums: Dict[str, float] = {}
    metric_counts: Dict[str, int] = {}
    result_matches = wins = 0
    goals_scored_sum = goals_conceded_sum = 0.0
    goals_scored_count = goals_conceded_count = 0

    for match in matches:
        side = _club_key(match.get("club_side") or match.get("club_position") or "")
        if side not in {"home", "away"}:
            for candidate_side in ("home", "away"):
                side_ids = {
                    str(match.get(f"{candidate_side}_{field}") or "").strip()
                    for field in ("club_id", "team_id", "user_id")
                }
                if ids.intersection(side_ids):
                    side = candidate_side
                    break
                team_name = _club_name_key(
                    match.get(f"{candidate_side}_team")
                    or match.get(f"{candidate_side}Team")
                )
                if team_name and team_name in names:
                    side = candidate_side
                    break

        home_score = _numeric_metric(
            match.get("home_score")
            if match.get("home_score") is not None
            else (match.get("score") or {}).get("home")
            if isinstance(match.get("score"), dict)
            else None
        )
        away_score = _numeric_metric(
            match.get("away_score")
            if match.get("away_score") is not None
            else (match.get("score") or {}).get("away")
            if isinstance(match.get("score"), dict)
            else None
        )

        if side in {"home", "away"} and home_score is not None and away_score is not None:
            result_matches += 1
            own_score = home_score if side == "home" else away_score
            opponent_score = away_score if side == "home" else home_score
            goals_scored_sum += own_score
            goals_conceded_sum += opponent_score
            goals_scored_count += 1
            goals_conceded_count += 1
            if own_score > opponent_score:
                wins += 1
        else:
            result = str(match.get("result") or "").strip().lower()
            if result in {"w", "win", "won"}:
                result_matches += 1
                wins += 1
            elif result in {"d", "draw", "drawn"}:
                result_matches += 1
            elif result in {"l", "loss", "lost"}:
                result_matches += 1

        raw_stats = match.get("club_stats")
        if not isinstance(raw_stats, dict) or not raw_stats:
            raw_stats = match.get(f"{side}_stats") if side in {"home", "away"} else None
        if not isinstance(raw_stats, dict) or not raw_stats:
            raw_stats = (
                _team_metrics_from_container(match, side)
                if side in {"home", "away"}
                else match.get("stats")
            )
        canonical = _canonical_club_metrics(raw_stats) if isinstance(raw_stats, dict) else {}
        if not goals_scored_count and canonical.get("goals_for") is not None:
            goals_scored_sum += canonical["goals_for"]
            goals_scored_count += 1
        if not goals_conceded_count and canonical.get("goals_against") is not None:
            goals_conceded_sum += canonical["goals_against"]
            goals_conceded_count += 1
        for metric, value in canonical.items():
            metric_sums[metric] = metric_sums.get(metric, 0.0) + value
            metric_counts[metric] = metric_counts.get(metric, 0) + 1

    performance: Dict[str, Any] = dict(profile_stats)
    for metric, total in metric_sums.items():
        count = metric_counts.get(metric, 0)
        if count:
            performance[metric] = round(total / count, 2)
    if goals_scored_count:
        performance["goals_scored"] = round(goals_scored_sum / goals_scored_count, 2)
        performance["goals_for"] = performance["goals_scored"]
    if goals_conceded_count:
        performance["goals_conceded"] = round(goals_conceded_sum / goals_conceded_count, 2)
        performance["goals_against"] = performance["goals_conceded"]
    if result_matches:
        performance["win_rate"] = round(wins * 100 / result_matches, 2)
        performance["wins"] = wins
        performance["matches_played"] = result_matches
        performance["matchesPlayed"] = result_matches
    elif _numeric_metric(performance.get("win_rate")) is None:
        wins_value = _numeric_metric(performance.get("wins"))
        played_value = _numeric_metric(
            performance.get("matches_played") or performance.get("matchesPlayed")
        )
        if wins_value is not None and played_value and played_value > 0:
            performance["win_rate"] = round(wins_value * 100 / played_value, 2)
    return performance


def _club_search_metric(performance: Dict[str, Any], metric: str) -> Optional[float]:
    for alias in _CLUB_SEARCH_METRIC_ALIASES[metric]:
        value = performance.get(alias)
        if isinstance(value, dict):
            value = next(
                (
                    value.get(key)
                    for key in ("average", "avg", "value", "percentage", "pct", "total")
                    if value.get(key) is not None
                ),
                None,
            )
        parsed = _numeric_metric(value)
        if parsed is not None:
            return parsed
    if metric == "win_rate":
        wins = _numeric_metric(performance.get("wins") or performance.get("win_count"))
        played = _numeric_metric(
            performance.get("matches_played")
            or performance.get("matchesPlayed")
            or performance.get("played")
        )
        if wins is not None and played is not None and played > 0:
            return wins * 100 / played
    return None


def _require_auth(current_user: dict, uid: str) -> None:
    """
    Raise 403 if the authenticated user is not the requested club,
    a supervisor, or an admin.
    """
    try:
        role = normalize_role(current_user.get("role") or current_user.get("user_type") or "")
    except (ValueError, TypeError):
        raise HTTPException(status_code=403, detail="Access denied")
    if role in {"admin", "supervisor"}:
        return
    if role != "club":
        raise HTTPException(status_code=403, detail="Club access required")
    for field in ("club_id", "user_id", "unique_id", "_id"):
        val = current_user.get(field)
        if val and str(val) == str(uid):
            return
    raise HTTPException(status_code=403, detail="Access denied")


def _club_quote(level: str, tracking_type: str, player_levels: Optional[list] = None, player_count: int = 0) -> dict:
    """The one club price: used for every quote shown AND every debit."""
    if pricing_service is None:
        raise HTTPException(503, "Central pricing service is unavailable")
    try:
        return pricing_service.quote_club_tracking(level, tracking_type, player_levels, player_count)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


def _club_level(club: dict) -> str:
    try:
        return account_level(club)
    except ValueError as exc:
        raise HTTPException(422, str(exc))


def _stats_tracking_costs(level: str) -> Dict[str, int]:
    """Unit prices for display; an unnamed player is priced at the 'other' level."""
    club = _club_quote(level, "club_only")["total"]
    player = _club_quote(level, "player_only", [], 1)["total"]
    return {"club_only": club, "player_only": player, "club_and_players": club + player}


async def _player_pricing_levels(player_ids: list) -> list:
    """Registered level of each tracked player, read from the player record."""
    levels = []
    for pid in player_ids:
        clauses = [{"player_id": pid}, {"user_id": pid}, {"unique_id": pid}]
        if ObjectId.is_valid(pid):
            clauses.append({"_id": ObjectId(pid)})
        try:
            levels.append(account_level(await players_collection.find_one({"$or": clauses})))
        except ValueError:
            levels.append("other")
    return levels


async def _with_heatmap_addon(quote: dict, tracking_type: str, player_ids: list, player_count: int = 0) -> dict:
    """Add the player heatmap price for every tracked player, using the player form's own quote."""
    count = max(len(player_ids), player_count)
    if tracking_type == "club_only" or not count:
        return quote
    categories = []
    for pid in player_ids:
        player = await players_collection.find_one(
            {"$or": [{"player_id": pid}, {"user_id": pid}, {"unique_id": pid}]}) or {}
        categories.append(player.get("playing_category") or player.get("category") or "local")
    categories += ["local"] * (count - len(categories))
    try:
        addon = sum(int(pricing_service.get_player_stats_request_quote(c, True)["total"])
                    - int(pricing_service.get_player_stats_request_quote(c, False)["total"]) for c in categories)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if addon <= 0:
        return quote
    return {**quote, "total": int(quote["total"]) + addon, "lines": [
        *(quote.get("lines") or []), {"label": f"Heatmap Add-On ({count} Player{'s' if count != 1 else ''})", "amount": addon}]}


async def _price_stats_request(uid: str, level: str, match_id: str, tracking_type: str,
                               player_ids: list, player_count: int, heatmap: bool) -> dict:
    """Price of a stats request, used for the quote shown AND the debit. Player places
    already paid for with the match request are credited."""
    levels = await _player_pricing_levels(player_ids)
    count = 0 if tracking_type == "club_only" else max(len(player_ids), player_count)
    quote = _club_quote(level, tracking_type, levels, count)
    if heatmap:
        quote = await _with_heatmap_addon(quote, tracking_type, player_ids, player_count)
    total, lines, credit = int(quote["total"]), list(quote.get("lines") or []), 0
    prepaid = await mrs.prepaid_players(stats_requests_collection, match_id, uid, count)
    if prepaid:
        k = prepaid["count"]
        # A higher-level player costs more than the place paid for: only that difference is due.
        credit = min(prepaid["tokens"], int(_club_quote(level, "player_only", levels[:k], k)["total"]))
        lines.append({"label": f"Already paid with match request ({k} player{'s' if k != 1 else ''})", "amount": -credit})
    return {"total": total - credit, "lines": lines, "prepaid": prepaid,
            "request_token_cost": total - credit + (prepaid["tokens"] if prepaid else 0)}


@router.get("/club/{uid}/tracking-quote")
async def get_tracking_quote(uid: str, request: Request, tracking_type: str, player_ids: str = "", player_count: int = 0,
                             heatmap: bool = False, match_id: str = ""):
    _require_auth(await get_current_user(request), uid)
    return await club_tracking_quote(uid, tracking_type, player_ids, player_count, heatmap, match_id)


async def club_tracking_quote(uid: str, tracking_type: str, player_ids: str = "", player_count: int = 0,
                              heatmap: bool = False, match_id: str = ""):
    """The club price for a stats request. Shared with the content manager dashboard,
    so a request made there is quoted and charged exactly like the club's own.
    The caller is responsible for authorization."""
    club = await _resolve_club(uid)
    if not club:
        raise HTTPException(404, "Club not found")
    ids = list(dict.fromkeys(p.strip() for p in player_ids.split(",") if p.strip()))
    notice = ""
    if match_id and tracking_type == "club_and_players":
        covered = await find_duplicate_stats_request(stats_requests_collection, match_id, club_id=uid,
                                                     requester_club_ids=_stats_club_ids(uid, club))
        if covered and str(covered.get("status") or "").lower() not in ("rejected", "cancelled"):
            tracking_type, notice = "player_only", "Your team statistics are already covered, so only players are charged."
    priced = await _price_stats_request(uid, _club_level(club), match_id, tracking_type, ids, player_count, heatmap)
    balance = await mrs.wallet_balance(club_tokens_collection, uid)
    return MongoJSONResponse({**mrs.affordability(balance, priced["total"], 0), "lines": priced["lines"], "notice": notice})
# SECTION END: INTERNAL HELPERS


# ==============================================================================
# SECTION START: 1. CLUB PROFILE
# ==============================================================================

@router.get("/club/{uid}/profile")
async def get_club_profile(uid: str, request: Request):
    """Full club profile — used by the Overview and Settings tabs."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        doc = MongoSerializer.serialize_document(club)
        # Strip sensitive fields
        for secret in ("password", "password_hash", "hashed_password", "hashed_pw", "liveness_token"):
            doc.pop(secret, None)
        return MongoJSONResponse(doc)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_profile error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 1. CLUB PROFILE


# ==============================================================================
# SECTION START: 2. STATS / SUMMARY
# ==============================================================================

@router.get("/club/{uid}/stats/summary")
async def get_club_stats_summary(uid: str, request: Request):
    """Aggregate the same tracker and legacy match records returned to the UI."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        matches = await _club_match_records(uid, club, limit=1000)
        wins = draws = losses = goals_for = goals_against = clean_sheets = 0
        metric_sums: Dict[str, float] = {}
        metric_counts: Dict[str, int] = {}
        paired_passes_total = paired_passes_accurate = 0.0
        paired_pass_matches = 0
        rate_metrics = {
            "possession", "pass_accuracy", "goals_against_avg", "save_percentage",
        }
        for match in matches:
            side = _club_key(match.get("club_side"))
            if side not in {"home", "away"}:
                club_name = _club_name_key(club.get("club_name") or club.get("name"))
                if _club_name_key(match.get("home_team")) == club_name:
                    side = "home"
                elif _club_name_key(match.get("away_team")) == club_name:
                    side = "away"
            if side in {"home", "away"}:
                own_score = _numeric_metric(match.get(side + "_score"))
                opponent_score = _numeric_metric(
                    match.get(("away" if side == "home" else "home") + "_score")
                )
                if own_score is not None and opponent_score is not None:
                    if own_score > opponent_score:
                        wins += 1
                    elif own_score < opponent_score:
                        losses += 1
                    else:
                        draws += 1
                else:
                    result = str(match.get("result") or "").strip().upper()
                    if result in {"W", "WIN"}:
                        wins += 1
                    elif result in {"D", "DRAW"}:
                        draws += 1
                    elif result in {"L", "LOSS"}:
                        losses += 1
            else:
                result = str(match.get("result") or "").strip().upper()
                if result in {"W", "WIN"}:
                    wins += 1
                elif result in {"D", "DRAW"}:
                    draws += 1
                elif result in {"L", "LOSS"}:
                    losses += 1

            own_stats = match.get("club_stats")
            if not isinstance(own_stats, dict) or not own_stats:
                own_stats = match.get(side + "_stats") if side in {"home", "away"} else None
            if isinstance(own_stats, dict) and own_stats:
                raw_own_stats = own_stats
            elif side in {"home", "away"}:
                raw_own_stats = _team_metrics_from_container(match, side)
                if not raw_own_stats and isinstance(match.get("stats"), dict):
                    raw_own_stats = (
                        match["stats"].get(side)
                        or match["stats"].get("club")
                        or match["stats"]
                    )
            else:
                raw_own_stats = (
                    match.get("stats")
                    if isinstance(match.get("stats"), dict)
                    else {}
                )
            canonical = _canonical_club_metrics(raw_own_stats)
            if "goals_for" in canonical:
                goals_for += canonical["goals_for"]
            if "goals_against" in canonical:
                goals_against += canonical["goals_against"]
            if canonical.get("clean_sheets") is not None:
                clean_sheets += int(canonical["clean_sheets"])
            for metric, value in canonical.items():
                metric_sums[metric] = metric_sums.get(metric, 0) + value
                metric_counts[metric] = metric_counts.get(metric, 0) + 1
            if canonical.get("passes_total", 0) > 0 and canonical.get("passes_accurate") is not None:
                paired_passes_total += canonical["passes_total"]
                paired_passes_accurate += canonical["passes_accurate"]
                paired_pass_matches += 1

        season_stats: Dict[str, Any] = {}
        for metric, total in metric_sums.items():
            count = metric_counts.get(metric, 0)
            season_stats[metric] = (
                round(total / count, 2)
                if metric in rate_metrics and count
                else round(total, 2)
            )
        if paired_pass_matches:
            total_attempted = paired_passes_total
            if total_attempted > 0:
                season_stats["pass_accuracy"] = round(
                    paired_passes_accurate * 100 / total_attempted, 1
                )
        if metric_counts.get("goals_against") and not metric_counts.get("goals_against_avg"):
            season_stats["goals_against_avg"] = round(
                metric_sums["goals_against"] / metric_counts["goals_against"], 2
            )
        season_stats.update({
            "matches_played": len(matches),
            "matchesPlayed": len(matches),
            "matches_started": 0,
            "wins": wins,
            "draws": draws,
            "losses": losses,
            "goals_for": goals_for,
            "goals_against": goals_against,
            "clean_sheets": clean_sheets,
        })
        stats_payload = {
            "matches_played": len(matches),
            "matchesPlayed":  len(matches),
            "wins":           wins,
            "draws":          draws,
            "losses":         losses,
            "goals_for":      goals_for,
            "goalsFor":       goals_for,
            "goals_against":  goals_against,
            "goalsAgainst":   goals_against,
            "clean_sheets":   clean_sheets,
            "cleanSheets":    clean_sheets,
        }
        return MongoJSONResponse({
            "summary_stats": stats_payload,
            "summary": stats_payload,
            "season_stats": season_stats,
            "stats": season_stats,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_stats_summary error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 2. STATS / SUMMARY


# ==============================================================================
# SECTION START: 3. MATCH HISTORY
# ==============================================================================

@router.get("/club/{uid}/matches")
async def get_club_matches(
    uid: str,
    request: Request,
    limit: int = 500,
    page: int = 1,
):
    """Return legacy match rows and Stats Tracker club submissions in one UI shape."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        safe_limit = max(1, min(int(limit), 1000))
        safe_page = max(1, int(page))
        matches = await _club_match_records(
            uid, club, limit=safe_limit, page=safe_page, include_player_data=True
        )

        # Join both clubs' authoritative match-day squad/lineup records into
        # the same payload consumed by Match Centre's Lineups and Player Stats tabs.
        if matches and database is not None:
            match_ids = list(dict.fromkeys(
                str(row.get("match_id") or row.get("matchId") or row.get("fixture_id") or row.get("id") or "")
                for row in matches if isinstance(row, dict)
                and (row.get("match_id") or row.get("matchId") or row.get("fixture_id") or row.get("id"))
            ))
            if match_ids:
                lineup_docs = await database["matchday_lineups"].find({
                    "match_id": {"$in": match_ids}
                }).to_list(length=min(2000, len(match_ids) * 2))
                legacy_docs = await database["matchday_squads"].find({
                    "match_id": {"$in": match_ids}
                }).to_list(length=min(2000, len(match_ids) * 2))
                by_match = {}
                for doc in legacy_docs + lineup_docs:
                    by_match.setdefault(str(doc.get("match_id") or ""), []).append(doc)
                for row in matches:
                    if not isinstance(row, dict):
                        continue
                    mid = str(row.get("match_id") or row.get("matchId") or row.get("fixture_id") or row.get("id") or "")
                    saved_rows = by_match.get(mid) or []
                    if not saved_rows:
                        continue
                    lineups = row.get("lineups") if isinstance(row.get("lineups"), dict) else {}
                    existing_players = row.get("players") if isinstance(row.get("players"), list) else []
                    for saved in saved_rows:
                        side = str(saved.get("side") or "").lower()
                        club_name = str(saved.get("club_name") or "").strip().casefold()
                        if side not in ("home", "away"):
                            home_name = str(row.get("home_team") or row.get("homeTeam") or "").strip().casefold()
                            away_name = str(row.get("away_team") or row.get("awayTeam") or "").strip().casefold()
                            side = "home" if club_name and club_name == home_name else "away" if club_name and club_name == away_name else ""
                        if side not in ("home", "away"):
                            continue
                        raw_lineup = saved.get("lineup") if isinstance(saved.get("lineup"), dict) else {}
                        starters = raw_lineup.get("starters") if isinstance(raw_lineup.get("starters"), list) else []
                        substitutes = raw_lineup.get("substitutes") if isinstance(raw_lineup.get("substitutes"), list) else []
                        if not starters and isinstance(raw_lineup.get("players"), list):
                            starters = [p for p in raw_lineup["players"] if not p.get("substitute")]
                            substitutes = [p for p in raw_lineup["players"] if p.get("substitute")]
                        prior_team = lineups.get(side) if isinstance(lineups.get(side), dict) else {}
                        prior_players = prior_team.get("players") if isinstance(prior_team.get("players"), list) else []
                        stat_by_id = {}
                        for stat_player in existing_players + prior_players:
                            if isinstance(stat_player, dict):
                                stat_pid = str(stat_player.get("player_id") or stat_player.get("playerId") or stat_player.get("_id") or "")
                                if stat_pid:
                                    stat_by_id[stat_pid] = {**stat_by_id.get(stat_pid, {}), **stat_player}
                        players_for_side = []
                        for is_substitute, source_players in ((False, starters), (True, substitutes)):
                            for player in source_players:
                                pid = str(player.get("player_id") or player.get("playerId") or player.get("_id") or "")
                                stats = stat_by_id.get(pid, {})
                                players_for_side.append({
                                    **stats, **player,
                                    "player_id": pid or player.get("player_id"),
                                    "name": player.get("player_name") or player.get("name") or stats.get("player_name") or stats.get("name") or "Player",
                                    "player_name": player.get("player_name") or player.get("name") or stats.get("player_name") or stats.get("name") or "Player",
                                    "number": player.get("jersey_number") or player.get("number") or stats.get("jersey_number") or stats.get("number"),
                                    "jersey_number": player.get("jersey_number") or player.get("number") or stats.get("jersey_number") or stats.get("number"),
                                    "position": player.get("position") or player.get("slot_id") or stats.get("position"),
                                    "substitute": is_substitute,
                                    "starting": not is_substitute,
                                    "came_on": bool(stats.get("came_on") or stats.get("substitution_time") or stats.get("minutes_played")),
                                })
                        lineups[side] = {
                            "formation": saved.get("formation") or raw_lineup.get("formation"),
                            "players": players_for_side,
                            "status": saved.get("status") or "submitted",
                            "revision": saved.get("revision") or 1,
                        }
                    lineups.setdefault("home", {"players": []})
                    lineups.setdefault("away", {"players": []})
                    row["lineups"] = lineups
                    row["matchday_lineup_status"] = {
                        side: (lineups.get(side) or {}).get("status", "not_submitted")
                        for side in ("home", "away")
                    }
        return MongoJSONResponse(MongoSerializer.serialize_documents(matches))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_matches error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 3. MATCH HISTORY


# ==============================================================================
# SECTION START: 4. UPCOMING FIXTURES
# ==============================================================================

async def _load_tracker_match_report(match_id: str) -> dict:
    """Read a Stats Tracker club submission and adapt only persisted fields for MatchReport."""
    if stat_submissions_collection is None:
        raise HTTPException(status_code=503, detail="Stats Tracker submissions are unavailable")
    value = str(match_id or "").strip()
    if not value:
        raise HTTPException(status_code=400, detail="A match id is required")
    clauses: List[dict] = [
        {"match_id": value}, {"assignment_id": value}, {"assignment_ids": value},
        {"match.match_id": value}, {"match.id": value},
    ]
    if ObjectId.is_valid(value):
        clauses.insert(0, {"_id": ObjectId(value)})
    record = await stat_submissions_collection.find_one({"$or": clauses})
    if not record:
        raise HTTPException(status_code=404, detail="No saved Stats Tracker report exists for this match")
    entity = _club_key(record.get("entity_type") or record.get("tracking_type"))
    if entity and entity not in {"club", "club_tracking", "club_match"}:
        raise HTTPException(status_code=404, detail="No club match report exists for this match")

    raw_match = record.get("match") if isinstance(record.get("match"), dict) else {}
    tracking = record.get("club_tracking") if isinstance(record.get("club_tracking"), dict) else {}
    events = tracking.get("events") if isinstance(tracking.get("events"), list) else []
    if not events and stat_events_collection is not None and record.get("_id") is not None:
        events = await stat_events_collection.find({
            "submission_id": record["_id"], "entity_type": "club"
        }).sort("event_order", 1).limit(10000).to_list(length=10000)
    events = [dict(event) for event in events if isinstance(event, dict)]

    def first(*values):
        for item in values:
            if item is not None and item != "":
                return item
        return None

    home = first(raw_match.get("home_team_name"), raw_match.get("home_team"), raw_match.get("homeTeam"), record.get("home_team"), record.get("home_team_name"))
    away = first(raw_match.get("away_team_name"), raw_match.get("away_team"), raw_match.get("awayTeam"), record.get("away_team"), record.get("away_team_name"))
    score = raw_match.get("score") if isinstance(raw_match.get("score"), dict) else {}
    home_score = first(raw_match.get("home_score"), raw_match.get("homeScore"), score.get("home"), record.get("home_score"))
    away_score = first(raw_match.get("away_score"), raw_match.get("awayScore"), score.get("away"), record.get("away_score"))

    home_raw: Dict[str, Any] = {}
    away_raw: Dict[str, Any] = {}
    metric_sources = [tracking, tracking.get("stats"), tracking.get("derived"), tracking.get("possession"), raw_match.get("team_stats"), raw_match.get("teamStats"), record.get("team_stats"), record.get("teamStats"), record.get("home_stats"), record.get("away_stats")]
    for source in metric_sources:
        home_raw.update(_team_metrics_from_container(source, "home"))
        away_raw.update(_team_metrics_from_container(source, "away"))
    home_stats = _canonical_club_metrics(home_raw)
    away_stats = _canonical_club_metrics(away_raw)
    for side, stats in (("home", home_stats), ("away", away_stats)):
        for key, count in _club_event_metrics(events, side).items():
            stats.setdefault(key, count)
    if home_score is not None and away_score is not None:
        h, a = _numeric_metric(home_score), _numeric_metric(away_score)
        if h is not None and a is not None:
            home_stats.setdefault("goals_for", h); home_stats.setdefault("goals_against", a)
            away_stats.setdefault("goals_for", a); away_stats.setdefault("goals_against", h)

    def report_stat_shape(flat: Dict[str, Any]) -> Dict[str, Any]:
        """Translate persisted club metric keys into MatchReport's grouped schema."""
        groups: Dict[str, Dict[str, Any]] = {"overview": {}, "attack": {}, "passes": {}, "defense": {}, "goalkeeper": {}}
        mapping = {
            "overview": {"possession": "possession", "shots_total": "shots_total", "shots_on_target": "shots_on_target", "big_chances": "big_chances"},
            "attack": {"shots_inside_box": "shots_inside_box", "shots_outside_box": "shots_outside_box", "hit_woodwork": "hit_woodwork", "corners": "corners", "free_kicks": "free_kicks", "offsides": "offsides", "touches_opposition_box": "touches_opposition_box", "headed_goals": "headed_goals", "big_chances_scored": "big_chances_scored", "big_chances_missed": "big_chances_missed"},
            "passes": {"passes_total": "passes_total", "passes_accurate": "passes_accurate", "long_passes": "long_passes", "long_passes_accurate": "long_passes_accurate", "passes_final_third": "passes_final_third", "passes_final_third_accurate": "passes_final_third_accurate", "crosses_total": "crosses", "crosses_accurate": "crosses_accurate", "expected_assists": "expected_assists", "key_passes": "key_passes", "throw_ins": "throw_ins"},
            "defense": {"fouls_committed": "fouls_committed", "tackles_total": "tackles_total", "tackles_won": "tackles_won", "aerial_duels_won": "duels_won", "clearances": "clearances", "interceptions": "interceptions", "errors_leading_to_shot": "errors_leading_to_shot", "errors_leading_to_goal": "errors_leading_to_goal", "yellow_cards": "yellow_cards", "red_cards": "red_cards"},
            "goalkeeper": {"saves": "saves", "xgot_faced": "xgot_faced", "goals_prevented": "goals_prevented", "goal_kicks": "goal_kicks"},
        }
        for group, fields in mapping.items():
            for source_key, target_key in fields.items():
                if flat.get(source_key) is not None:
                    groups[group][target_key] = flat[source_key]
        return {key: value for key, value in groups.items() if value}

    report_match = {
        "home": home, "away": away, "home_team": home, "away_team": away,
        "home_score": home_score, "away_score": away_score,
        "score": {"home": home_score, "away": away_score},
        "date": first(raw_match.get("match_date"), raw_match.get("date"), record.get("match_date")),
        "match_date": first(raw_match.get("match_date"), raw_match.get("date"), record.get("match_date")),
        "time": first(raw_match.get("match_time"), record.get("match_time")),
        "competition": first(raw_match.get("competition"), record.get("competition")),
        "venue": first(raw_match.get("venue_name"), raw_match.get("venue"), record.get("venue")),
        "status": record.get("status"),
    }
    result = {
        "available": bool(events or home_stats or away_stats or home is not None or away is not None),
        "source": "stats_tracker", "updated_at": record.get("submitted_at") or record.get("created_at"),
        "match": report_match, "home_team": home, "away_team": away,
        "home_score": home_score, "away_score": away_score,
        "home_stats": report_stat_shape(home_stats), "away_stats": report_stat_shape(away_stats),
        "team_stats": {"home": report_stat_shape(home_stats), "away": report_stat_shape(away_stats)},
        "events": _tracker_timeline_events(events),
        "club_tracking": {"events": events},
    }
    # Include optional sections only when they were actually persisted.
    lineups = first(raw_match.get("lineups"), record.get("lineups"))
    if isinstance(lineups, dict) and lineups:
        result["lineups"] = lineups
    players = first(record.get("players"), raw_match.get("players"), record.get("player_stats"))
    if isinstance(players, (dict, list)) and players:
        result["players"] = players
    if MongoSerializer is not None:
        result = MongoSerializer.serialize_document(result)
    return result


@router.get("/matches/{match_id}/report")
@router.get("/match-report/{match_id}")
async def get_stats_tracker_match_report(match_id: str):
    """Public read-only report adapter for the canonical Stats Tracker submission."""
    try:
        return JSONResponse(content=await _load_tracker_match_report(match_id))
    except HTTPException:
        raise
    except Exception as exc:
        if logger:
            logger.exception("get_stats_tracker_match_report failed: %s", exc)
        raise HTTPException(status_code=500, detail="Unable to load match report") from exc


@router.get("/club/{uid}/upcoming-fixtures")
async def get_club_upcoming_fixtures(uid: str, request: Request):
    """Upcoming canonical matches only; legacy fixture collections are not a write/read authority."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        own_ids = list({str(v).strip() for v in (uid, club.get("club_id"), club.get("user_id"), club.get("unique_id"), club.get("_id")) if v not in (None, "")})
        club_name = club.get("club_name") or club.get("name") or ""
        fixtures = [f for f in await _match_lifecycle.matches_for_club(own_ids, club_name, since_days=0)
                    if str(f.get("status") or "").lower() not in {"cancelled", "canceled"}]
        fixtures.sort(key=lambda f: (str(f.get("match_date")), str(f.get("match_time"))))
        shaped = []
        for fixture in fixtures:
            home_id = str(fixture.get("home_club_id") or fixture.get("home_team_id") or "")
            away_id = str(fixture.get("away_club_id") or fixture.get("away_team_id") or "")
            side = _match_lifecycle.side_for(fixture, set(own_ids), [club_name])
            if not side: continue
            date_value = str(fixture.get("match_date") or fixture.get("date") or "")[:10]
            time_value = str(fixture.get("match_time") or fixture.get("time") or "")[:5]
            zone_name = fixture.get("match_timezone") or fixture.get("timezone") or "Africa/Lagos"
            status = str(fixture.get("status") or "scheduled").lower().replace("-", "_")
            try:
                zone = ZoneInfo(zone_name)
                kickoff = datetime.fromisoformat(f"{date_value}T{time_value}").replace(tzinfo=zone)
                passed = datetime.now(zone) >= kickoff
            except Exception:
                kickoff, passed = None, True
            closed = status in {"cancelled", "canceled", "completed", "finished", "played", "postponed", "abandoned", "suspended", "live", "in_progress"}
            public_fields = ("venue_id", "venue_name", "venue_address", "venue_detailed_address",
                             "venue_city", "venue_state", "venue_country", "location",
                             "competition_id", "competition_type", "match_type", "notes", "created_at")
            item = {k: fixture.get(k) for k in public_fields if fixture.get(k) is not None}
            item.update({"match_id": str(fixture.get("match_id") or ""),
                         "home_club_id": home_id, "away_club_id": away_id,
                         "home_team": fixture.get("home_team") or fixture.get("home_club_name") or "",
                         "away_team": fixture.get("away_team") or fixture.get("away_club_name") or "",
                         "match_date": date_value, "match_time": time_value,
                         "match_timezone": zone_name, "side": side,
                         "source_type": fixture.get("source_type") or fixture.get("lifecycle_source") or "legacy",
                         "editable": bool(kickoff and not passed and not closed),
                         "editability_reason": f"Match is {status}" if closed else "Scheduled kickoff has passed" if passed else ""})
            shaped.append(item)
        return MongoJSONResponse(MongoSerializer.serialize_value(shaped))
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_club_upcoming_fixtures error")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 4. UPCOMING FIXTURES


# ==============================================================================
# SECTION START: 5. TOKEN BALANCE
# ==============================================================================

@router.get("/club/{uid}/tokens")
async def get_club_tokens(uid: str, request: Request):
    """Token balance + locked amount for the sidebar and Tokens tab."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        await _expire_unanswered_match_requests(uid)

        rec = await club_tokens_collection.find_one(
            {"$or": [{"club_id": uid}, {"user_id": uid}]}
        )
        club = await _resolve_club(uid)
        category = str((club or {}).get("playing_category") or (club or {}).get("club_level") or (club or {}).get("club_category") or (club or {}).get("category") or "professional")
        balance = int((rec or {}).get("balance", 0) or 0)
        locked = int((rec or {}).get("locked", 0) or 0)
        costs = _stats_tracking_costs(category) if pricing_service else None
        return MongoJSONResponse({
            "balance": balance,
            "locked": locked,
            "available": max(0, balance),
            "expiry_date": MongoSerializer.serialize_value((rec or {}).get("expiry_date")),
            "account_type": "club",
            "category": category,
            "stats_request_costs": costs,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_tokens error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 5. TOKEN BALANCE


# ==============================================================================
# SECTION START: 6. NOTIFICATIONS (list + polling)
# ==============================================================================

@router.get("/club/{uid}/notifications")
async def get_club_notifications(
    uid: str,
    request: Request,
    limit: int = 50,
):
    """Notification list — also used by the 60-second polling loop."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        club_oid = club["_id"] if club else None

        query: Dict[str, Any] = {
            "$or": [
                {"unique_id": uid},
                {"user_id": uid},
                {"club_id": uid},           # notifications keyed by club_id business key
            ]
        }
        if club_oid:
            query["$or"].append({"user_id": ObjectId(club_oid)})

        notifs = await (
            notifications_collection.find(query)
            .sort("created_at", -1)
            .limit(limit)
            .to_list(length=limit)
        )
        return MongoJSONResponse(MongoSerializer.serialize_documents(notifs))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_notifications error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 6. NOTIFICATIONS (list + polling)


# ==============================================================================
# SECTION START: NOTE: /read-all must be registered BEFORE /{notif_id}/read
# ==============================================================================
#   to avoid FastAPI matching "read-all" as a notif_id value.
#   The path depths differ (3 vs 4 segments) so FastAPI handles
#   it correctly regardless, but the ordering is explicit here.

@router.patch("/club/{uid}/notifications/read-all")
async def mark_all_notifications_read(uid: str, request: Request):
    """Mark every notification for this club as read."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        result = await notifications_collection.update_many(
            {"$or": [{"unique_id": uid}, {"user_id": uid}, {"club_id": uid}]},
            {"$set": {"read": True, "read_at": MongoSerializer.now_utc()}},
        )
        return MongoJSONResponse({"modified": result.modified_count})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"mark_all_notifications_read error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.patch("/club/{uid}/notifications/{notif_id}/read")
async def mark_notification_read(uid: str, notif_id: str, request: Request):
    """Mark a single notification as read (scoped to the owning club)."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        # Always scope by owner so one club cannot touch another club's notifications
        owner_filter: Dict[str, Any] = {
            "$or": [{"unique_id": uid}, {"user_id": uid}, {"club_id": uid}]
        }
        _id_clause: Dict[str, Any] = {}
        try:
            _id_clause["_id"] = ObjectId(notif_id)
        except Exception:
            _id_clause["_id"] = notif_id

        query = {"$and": [_id_clause, owner_filter]}

        await notifications_collection.update_one(
            query,
            {"$set": {"read": True, "read_at": MongoSerializer.now_utc()}},
        )
        return MongoJSONResponse({"ok": True})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"mark_notification_read error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/club/{uid}/notifications/{notif_id}")
async def delete_notification(uid: str, notif_id: str, request: Request):
    """Permanently delete a notification (scoped to the owning club)."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        owner_filter: Dict[str, Any] = {
            "$or": [{"unique_id": uid}, {"user_id": uid}, {"club_id": uid}]
        }
        _id_clause: Dict[str, Any] = {}
        try:
            _id_clause["_id"] = ObjectId(notif_id)
        except Exception:
            _id_clause["_id"] = notif_id

        query = {"$and": [_id_clause, owner_filter]}

        await notifications_collection.delete_one(query)
        return MongoJSONResponse({"ok": True})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"delete_notification error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: NOTE: /read-all must be registered BEFORE /{notif_id}/read


# ==============================================================================
# SECTION START: 7. ACHIEVEMENTS
# ==============================================================================

@router.get("/club/{uid}/achievements")
async def get_club_achievements(uid: str, request: Request):
    """Club achievements list (stored on the club document)."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        achievements = club.get("achievements") or []
        # Frontend: setAchievements(Array.isArray(v(achieveData)) ? v(achieveData) : [])
        # Must be a direct array — object wrapper causes silent empty-state.
        return MongoJSONResponse(MongoSerializer.serialize_value(achievements))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_achievements error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 7. ACHIEVEMENTS


# ==============================================================================
# SECTION START: 8. TRANSACTIONS
# ==============================================================================

@router.get("/club/{uid}/transactions")
async def get_club_transactions(
    uid: str,
    request: Request,
    limit: int = 50,
    page: int = 1,
):
    """Transaction history for the Tokens tab."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        club_oid = club["_id"] if club else None

        query: Dict[str, Any] = {
            "$or": [
                {"unique_id": uid},
                {"user_id": uid},
                {"club_id": uid},
            ]
        }
        if club_oid:
            query["$or"].append({"user_id": ObjectId(club_oid)})

        skip = (max(1, page) - 1) * limit
        txns = await (
            transactions_collection.find(query)
            .sort("created_at", -1)
            .skip(skip)
            .limit(limit)
            .to_list(length=limit)
        )
        return MongoJSONResponse(MongoSerializer.serialize_documents(txns))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_transactions error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 8. TRANSACTIONS


# ==============================================================================
# SECTION START: 9. COMPETITIONS (public list)
# ==============================================================================

@router.get("/competitions")
async def list_competitions(request: Request):
    """All available competitions — used by the Operations tab."""
    try:
        comps = await competitions_collection.find(
            {"is_active": {"$ne": False}}
        ).sort("created_at", -1).limit(100).to_list(length=100)
        return MongoJSONResponse({"competitions": MongoSerializer.serialize_documents(comps)})
    except Exception as e:
        logger.error(f"list_competitions error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 9. COMPETITIONS (public list)


# ==============================================================================
# SECTION START: 10. TOKEN COST TABLE + PACKAGES
# ==============================================================================

@router.get("/token/costs")
async def get_token_costs(request: Request, tracking_type: str = "club_and_players", player_count: int = 0):
    """
    Token cost table and available packages — used by the
    Stats Tracking submit form to show the token cost display.
    """
    try:
        current_user = await get_current_user(request)
        role  = current_user.get("role", "club")
        level = (current_user.get("playing_category") or current_user.get("playingCategory")
                 or current_user.get("player_category") or current_user.get("club_level")
                 or current_user.get("club_category") or current_user.get("category")
                 or current_user.get("level") or "professional")

        try:
            club_country = (current_user.get("country_code") or current_user.get("countryCode") or current_user.get("country_iso2"))
            packages = pricing_service.get_token_packages(role, level, club_country)
        except Exception:
            packages = []

        stats_costs = _stats_tracking_costs(level)
        club_and_players_cost = stats_costs["club_and_players"]
        club_only_cost = stats_costs["club_only"]
        player_only_cost = stats_costs["player_only"]
        try:
            quote_total = _club_quote(level, tracking_type, [], max(0, int(player_count or 0)))["total"]
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        quote = {"tracking_type": tracking_type, "player_count": max(0, int(player_count or 0)), "total": quote_total, "club_component": club_only_cost if tracking_type in ("club_only", "club_and_players") else 0, "player_component": player_only_cost * max(0, int(player_count or 0)) if tracking_type in ("player_only", "club_and_players") else 0}

        # Key names MUST match what the frontend reads (line 1632-1633 of club-dashboard.html):
        #   tokenCosts.club_stats_tracking || tokenCosts.club_tracking        (club_only)
        #   tokenCosts.club_and_player_tracking || tokenCosts.full_tracking   (club_and_players)
        return MongoJSONResponse({
            "packages": packages,
            "quote": quote,
            "costs": {
                "club_and_player_tracking": club_and_players_cost,   # primary key (frontend line 1633)
                "full_tracking":            club_and_players_cost,   # fallback key  (frontend line 1633)
                "club_stats_tracking":      club_only_cost,          # primary key (frontend line 1632)
                "club_tracking":            club_only_cost,          # fallback key  (frontend line 1632)
                "player_stats_tracking":    player_only_cost,
                "player_tracking":          player_only_cost,
                "no_tracking":              0,
                # Legacy/extra aliases kept for compatibility
                "club_and_players":         club_and_players_cost,
                "club_only":               club_only_cost,
                "player_only":             player_only_cost,
            },
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_token_costs error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 10. TOKEN COST TABLE + PACKAGES


# ============================================================
# 11. TOKEN PRICING  (Payment Wizard — TOKEN_PURCHASE)
# ============================================================



# ============================================================
# 12. SUBSCRIPTION PRICING  (Payment Wizard — SUBSCRIPTION)
# ============================================================



# ============================================================
# 13. PAYMENT CONFIG  (bank transfer details — legacy endpoint)
# ============================================================



# ==============================================================================
# SECTION START: 14. STATS-REQUEST HISTORY
# ==============================================================================

@router.get("/club/{uid}/stats-requests")
async def get_club_stats_requests(
    uid: str,
    request: Request,
    limit: int = 50,
    page: int = 1,
):
    """Stats tracking request history for the Operations tab."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        skip = (max(1, page) - 1) * limit
        # Include player-originated requests for this club alongside the
        # club's own requests. These are read-only source requests: the club
        # can reuse their canonical match_id when creating its own coverage.
        await sweep_expired_requests()
        own_docs = await (
            stats_requests_collection.find(
                {"$or": [{"club_id": uid}, {"user_id": uid}],
                 "submitted_by_role": {"$nin": ["player", "supervisor"]}}
            )
            .sort("submitted_at", -1)
            .limit(max(1, min(limit, 200)))
            .to_list(length=max(1, min(limit, 200)))
        )
        player_docs = await (
            stats_requests_collection.find(
                {"club_id": uid, "submitted_by_role": "player"}
            )
            .sort("submitted_at", -1)
            .limit(max(1, min(limit, 200)))
            .to_list(length=max(1, min(limit, 200)))
        )
        combined = own_docs + player_docs
        combined.sort(key=lambda row: str(row.get("submitted_at") or row.get("created_at") or ""), reverse=True)
        docs = combined[skip:skip + limit]
        for row in docs:
            if row.get("submitted_by_role") == "player":
                row["request_origin"] = "player"
                row["club_action_available"] = True
            else:
                row["request_origin"] = "club"
        await hydrate_stats_rows(
            docs, players=players_collection, clubs=clubs_collection, matches=database["matches"],
            venues=venues_collection, squads=database["matchday_squads"], lineups=database["matchday_lineups"])
        # Shared tracking records are copied from match requests: never pass their numbers on.
        for row in docs:
            if row.get("source") == "match_centre" or row.get("source_request_id"):
                row.pop("contact_phone", None)
                row.pop("opponent_contact_phone", None)
        return MongoJSONResponse(MongoSerializer.serialize_documents(docs))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_stats_requests error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 14. STATS-REQUEST HISTORY


# ==============================================================================
# SECTION START: 15. MATCH REQUESTS — SENT
# ==============================================================================

@router.get("/club/{uid}/match-requests/sent")
async def get_sent_match_requests(uid: str, request: Request):
    """Sent match requests for the Operations tab."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        await _expire_unanswered_match_requests(uid)

        docs = await (
            match_requests_collection.find(
                {"$or": [{"requesting_club_id": uid}, {"club_id": uid}, {"user_id": uid}]}
            )
            .sort("created_at", -1)
            .limit(100)
            .to_list(length=100)
        )
        return MongoJSONResponse(MongoSerializer.serialize_documents(
            await _attach_opponent_cards([mrs.public_view(d, uid) for d in docs], uid)))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_sent_match_requests error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 15. MATCH REQUESTS — SENT


# ==============================================================================
# SECTION START: 16. MATCH REQUESTS — RECEIVED
# ==============================================================================

@router.get("/club/{uid}/match-requests/received")
async def get_received_match_requests(uid: str, request: Request):
    """Received match requests for the Operations tab."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        await _expire_unanswered_match_requests(uid)

        docs = await (
            match_requests_collection.find({"requested_club_id": uid})
            .sort("created_at", -1)
            .limit(100)
            .to_list(length=100)
        )
        return MongoJSONResponse(MongoSerializer.serialize_documents(
            await _attach_opponent_cards([mrs.public_view(d, uid) for d in docs], uid)))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_received_match_requests error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 16. MATCH REQUESTS — RECEIVED


# ==============================================================================
# SECTION START: 17. SQUAD
# ==============================================================================

_SQUAD_BLOCKED_STATES = {"inactive", "suspended", "released", "deleted", "blocked", "archived"}
_SQUAD_STATS_TTL_SECONDS = 120
_SQUAD_STATS_CACHE: Dict[str, Any] = {}
_SQUAD_STAT_KEYS = (
    "goals", "assists", "shots", "shots_on_target", "key_passes", "successful_short_passes",
    "successful_long_passes", "successful_dribbles", "successful_crosses", "tackles_won", "interceptions",
    "clearances", "blocks", "recoveries", "aerial_duels_won", "saves", "goals_conceded", "clean_sheets",
    "penalty_saves", "yellow_cards", "red_cards", "fouls_committed",
)


def _squad_first(doc: Optional[dict], *keys: str) -> Any:
    for key in keys:
        value = (doc or {}).get(key)
        if value not in (None, "", [], {}):
            return value
    return ""


def _squad_position_group(position: Any) -> str:
    """Goalkeeper / Defender / Midfielder / Attacker / Other, from codes or full position names."""
    known = _positions.category_of(position)
    if known:
        return known
    p = " ".join(str(position or "").upper().replace("_", " ").replace("-", " ").split())
    if not p:
        return "Other"
    if p in {"GK", "G", "GOALIE"} or "KEEPER" in p:
        return "Goalkeeper"
    # Midfield and defence first: "Attacking Midfielder" is a midfielder, "Left Wing Back" a defender.
    if p in {"CM", "CDM", "CAM", "DM", "AM", "LM", "RM", "LCM", "RCM", "MID"} or "MIDFIELD" in p:
        return "Midfielder"
    if p in {"CB", "LB", "RB", "LWB", "RWB", "LCB", "RCB", "SW", "D"} or any(w in p for w in ("BACK", "DEFEN", "SWEEPER")):
        return "Defender"
    if p in {"ST", "CF", "SS", "LW", "RW", "F", "FW", "LS", "RS"} or any(w in p for w in ("FORWARD", "STRIKER", "WINGER", "WING", "ATTACK")):
        return "Attacker"
    return "Other"


def _squad_age(dob: Any) -> Optional[int]:
    try:
        born = datetime.fromisoformat(str(dob)[:10])
    except (TypeError, ValueError):
        return None
    today = datetime.now(timezone.utc)
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return age if 0 < age < 80 else None


def _squad_card(player: Optional[dict], entry: Optional[dict]) -> dict:
    """One squad card. Registered profile data wins; the club's own squad entry fills what it adds
    (shirt number, squad status). Passwords, tokens and verification artefacts are never read."""
    player, entry = player or {}, entry or {}
    first = str(_squad_first(player, "first_name", "firstName") or "").strip()
    last = str(_squad_first(player, "last_name", "lastName") or "").strip()
    full = str(
        _squad_first(player, "full_name", "name")
        or " ".join(part for part in (first, last) if part)
        or _squad_first(entry, "full_name", "name", "player_name")
        or ""
    ).strip()
    # Registered positions in the one agreed shape: a single primary and its secondaries.
    registered = _positions.profile_positions(player)
    position = registered["primary_position"] or _positions.code_or_raw(_squad_first(entry, "position"))
    secondary = _positions.unique_codes(registered["secondary_positions"], exclude=[position])
    dob_visible = _privacy.dob_visible(player)   # one rule for every dashboard (privacy.py)
    dob = str(_squad_first(player, "dob", "date_of_birth") or _squad_first(entry, "date_of_birth", "dob") or "")[:10]
    state = str(_squad_first(entry, "status") or _squad_first(player, "status") or "active").strip().lower()
    availability = str(_squad_first(entry, "availability") or _squad_first(player, "availability") or "").strip().lower()
    pid = str(
        _squad_first(player, "player_id", "user_id") or _squad_first(entry, "player_id", "user_id", "id", "_id")
        or player.get("_id") or ""
    )
    return {
        "player_id": pid,
        "first_name": first, "last_name": last, "full_name": full, "name": full,
        "position": position, "secondary_positions": secondary,
        "position_display": _positions.format_positions(position, secondary),
        "position_category": _positions.category_of(position) or str(_squad_first(player, "position_category") or ""),
        "position_group": _squad_position_group(position),
        "jersey_number": _squad_first(entry, "jersey_number", "shirt_number") or _squad_first(player, "jersey_number", "shirt_number"),
        "photo_url": str(_squad_first(player, "photo_url", "profile_photo", "profile_image", "photo", "avatar")
                         or _squad_first(entry, "photo_url", "photo") or ""),
        "nationality": str(_squad_first(player, "nationality", "country") or _squad_first(entry, "nationality") or ""),
        "dob_visible": dob_visible,
        "date_of_birth": dob if dob_visible else "",
        "age": _squad_age(dob) if dob_visible else None,
        "age_range": _privacy.age_range(_squad_age(dob)),
        "gender": str(_squad_first(player, "gender") or ""),
        "height": _squad_first(player, "height"),
        "weight": _squad_first(player, "weight"),
        "preferred_foot": str(_squad_first(player, "preferred_foot", "dominant_foot", "dominantFoot") or ""),
        "player_level": str(_squad_first(player, "player_level", "playing_category", "category", "level") or ""),
        "state": str(_squad_first(player, "state") or ""),
        "email": str(_squad_first(player, "email") or _squad_first(entry, "email") or ""),
        "phone": str(_squad_first(player, "phone", "contact_phone") or _squad_first(entry, "phone") or ""),
        "whatsapp": str(_squad_first(player, "whatsapp") or ""),
        "is_verified": bool(player.get("is_verified") or player.get("verified")),
        "status": state or "active",
        "availability": availability,
        "agent_name": str(_squad_first(player, "agent_name") or ""),
        "has_agent": bool(_squad_first(player, "agent_id", "current_agent_id", "agent_name")),
        "joined_at": _squad_first(player, "created_at", "registered_at") or _squad_first(entry, "added_at", "joined_at"),
        "source": "registered" if player else "squad_list",
    }


async def _squad_player_season(pid: str, player: dict) -> Optional[dict]:
    """Season totals for one squad player from the same approved match records the Player Dashboard shows."""
    try:
        from routers import player_dashboard_routes as _pdr
        position = str(_squad_first(player, "preferred_position", "preferredPosition", "position") or "")
        identity = _pdr._player_identity_values(player, extra=[pid])
        matches = await _pdr._load_player_matches(pid, _pdr._pid(player), position, 60, identity_ids=identity)
    except Exception as exc:  # stats are an enrichment: the squad list must still load
        logger.warning(f"squad stats unavailable for {pid}: {exc}")
        return None
    totals: Dict[str, Any] = {key: 0 for key in _SQUAD_STAT_KEYS}
    minutes, started, rating_sum, rated, recent = 0, 0, 0.0, 0, []
    for match in matches:
        stats = _pdr._dashboard_stats_for_position(match.get("stats"), position)
        for key, value in stats.items():
            number = _pdr._dashboard_numeric(value)
            if number:
                totals[key] = round(totals.get(key, 0) + number, 2)
        played = _pdr._dashboard_numeric(match.get("minutes_played", 0))
        minutes += played
        state = str(match.get("player_status") or match.get("sub_status") or match.get("status") or "").lower()
        if state in {"starting", "starter", "started", "full_match"} or str(match.get("lineup_role") or "").lower() == "starter":
            started += 1
        score = match.get("performance_score")
        if score:
            rating_sum += float(score)
            rated += 1
        if len(recent) < 5:
            recent.append({
                "match_id": str(match.get("match_id") or match.get("_id") or ""),
                "date": match.get("match_date") or match.get("date") or "",
                "home_team": match.get("home_team") or "", "away_team": match.get("away_team") or "",
                "home_score": match.get("home_score"), "away_score": match.get("away_score"),
                "competition": match.get("competition") or match.get("match_type") or "",
                "minutes_played": played, "performance_score": score,
                "goals": stats.get("goals", 0), "assists": stats.get("assists", 0),
                "position_display": match.get("position_display") or match.get("position") or "",
            })
    try:
        from services import career_history
        by_position = career_history.build_career_history(matches)["positions"]
    except Exception:
        by_position = []
    return {
        "positions_played": by_position,
        **{key: value for key, value in totals.items() if value},
        "matches_played": len(matches), "matches_started": started, "minutes_played": minutes,
        "average_rating": round(rating_sum / rated, 2) if rated else None,
        "last_match_date": recent[0]["date"] if recent else "",
        "recent_matches": recent,
    }


@router.get("/club/{uid}/squad")
async def get_club_squad(uid: str, request: Request, include_stats: bool = True):
    """
    Squad list for the Squad tab.

    Membership comes from two sources, merged and de-duplicated by player ID:
      1. club_squads — players the club (or an admin) added to its squad list.
      2. players     — players registered with this club's ID (club_id / current_club_id).

    Every card is filled from the player's registered profile (name, position, level, age,
    height, foot, nationality, contact, verification) so it always shows what the Player
    Dashboard shows. Season totals come from the same approved match records the Player
    Dashboard uses and are cached for two minutes per club.
    """
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        club_ids = sorted({str(v) for v in (uid, (club or {}).get("club_id"), (club or {}).get("user_id")) if v})

        squad_doc = await club_squads_collection.find_one(
            {"$or": [{"club_id": {"$in": club_ids}}, {"user_id": {"$in": club_ids}}]}
        )
        entries: Dict[str, dict] = {}
        order: List[str] = []
        for item in ((squad_doc or {}).get("players") or (squad_doc or {}).get("squad") or []):
            entry = item if isinstance(item, dict) else {"player_id": item}
            pid = str(entry.get("player_id") or entry.get("user_id") or entry.get("id") or entry.get("_id") or "").strip()
            if pid and pid not in entries:
                entries[pid] = entry
                order.append(pid)

        profiles: Dict[str, dict] = {}
        if players_collection is not None:
            clauses: List[dict] = [{"club_id": {"$in": club_ids}}, {"current_club_id": {"$in": club_ids}}]
            if order:
                clauses += [{"player_id": {"$in": order}}, {"user_id": {"$in": order}}]
                oids = [ObjectId(v) for v in order if ObjectId.is_valid(v)]
                if oids:
                    clauses.append({"_id": {"$in": oids}})
            async for doc in players_collection.find({"$or": clauses}).limit(1500):
                keys = {str(doc.get(k)) for k in ("player_id", "user_id", "_id") if doc.get(k)}
                listed = next((pid for pid in order if pid in keys), None)
                pid = listed or str(doc.get("player_id") or doc.get("user_id") or doc.get("_id"))
                if pid in profiles:
                    continue
                profiles[pid] = doc
                if not listed:
                    order.append(pid)

        cards: List[dict] = []
        for pid in order:
            card = _squad_card(profiles.get(pid), entries.get(pid))
            card["player_id"] = card["player_id"] or pid
            if card["status"] in _SQUAD_BLOCKED_STATES and pid not in entries:
                continue   # a released or archived registration is no longer a squad member
            cards.append(card)

        if include_stats and cards:
            cache = _SQUAD_STATS_CACHE.get(uid)
            now = datetime.now(timezone.utc).timestamp()
            wanted = {card["player_id"] for card in cards}
            if not cache or now - cache["at"] > _SQUAD_STATS_TTL_SECONDS or not wanted <= set(cache["stats"]):
                import asyncio
                gate = asyncio.Semaphore(8)

                async def load(pid: str):
                    async with gate:
                        return pid, await _squad_player_season(pid, profiles.get(pid) or {"player_id": pid})

                results = await asyncio.gather(*(load(card["player_id"]) for card in cards))
                cache = {"at": now, "stats": dict(results)}
                _SQUAD_STATS_CACHE[uid] = cache
            for card in cards:
                card["stats"] = cache["stats"].get(card["player_id"]) or {}
                card["stats_available"] = cache["stats"].get(card["player_id"]) is not None

        serialized = MongoSerializer.serialize_value(cards)
        return MongoJSONResponse({"squad": serialized, "players": serialized, "total": len(cards)})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_club_squad error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 17. SQUAD


# ============================================================
# 18. UPLOAD CLUB LOGO
# ============================================================





# ==============================================================================
# SECTION START: MATCHDAY SQUAD POOL — consumed by the club dashboard Matchday Lineup view
# One upserted squad-pool document per club and fixture.
# ==============================================================================



def _ensure_matchday_before_kickoff(fixture: dict):
    """Keep matchday squad edits open until kickoff, then close them server-side."""
    date_value = str((fixture or {}).get("match_date") or (fixture or {}).get("date") or "")[:10]
    time_value = str((fixture or {}).get("match_time") or (fixture or {}).get("kickoff_time") or (fixture or {}).get("time") or "")[:5]
    timezone_name = (fixture or {}).get("match_timezone") or (fixture or {}).get("timezone") or "Africa/Lagos"
    try:
        match_tz = ZoneInfo(str(timezone_name))
    except Exception:
        raise HTTPException(status_code=422, detail="This match has an invalid IANA timezone")
    try:
        if not date_value or not time_value:
            raise ValueError("missing date or kickoff")
        kickoff = datetime.fromisoformat(f"{date_value}T{time_value}").replace(tzinfo=match_tz)
    except Exception:
        raise HTTPException(status_code=422, detail="This match has no valid scheduled date and kickoff time")
    status = str((fixture or {}).get("status") or "scheduled").strip().lower().replace("-", "_")
    if status in {"cancelled", "canceled", "completed", "finished", "played", "postponed", "abandoned", "suspended", "live", "in_progress"}:
        raise HTTPException(status_code=409, detail=f"This match is {status}; squad and lineup submissions are closed.")
    if datetime.now(match_tz) >= kickoff:
        raise HTTPException(status_code=409, detail="The match has started. Squad and lineup submissions are closed.")


async def _matchday_fixture_for_club(uid: str, match_id: str):
    """Delegate fixture lookup and club-side authorization to the shared lifecycle."""
    try:
        fixture, _side = await _match_lifecycle.resolve_canonical_match_for_club(uid, match_id)
        return fixture
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))

@router.get("/club/{uid}/matchday-squads/{match_id}")
async def get_matchday_squad_pool(uid: str, match_id: str, request: Request):
    try:
        user = await get_current_user(request); _require_auth(user, uid)
        fixture = await _matchday_fixture_for_club(uid, match_id)
        await _ensure_matchday_squad_index()
        canonical_id = str(fixture.get("match_id") or "")
        club_doc = await _resolve_club(uid) or {}
        club_ids = list({str(v).strip() for v in (uid, club_doc.get("club_id"), club_doc.get("user_id"), club_doc.get("unique_id"), club_doc.get("_id")) if v not in (None, "")})
        doc = await database["matchday_squads"].find_one({"club_id":{"$in":club_ids},"match_id":canonical_id})
        if not doc:
            return MongoJSONResponse({"success":True,"match_id":canonical_id,"squad":{"players":[],"player_ids":[],"revision":0,"status":"draft","activity":[]}})
        return MongoJSONResponse({"success":True,"match_id":canonical_id,"squad":MongoSerializer.serialize_value(doc)})
    except HTTPException: raise
    except Exception:
        logger.exception("get_matchday_squad_pool error")
        raise HTTPException(500,"Internal server error")


@router.put("/club/{uid}/matchday-squads/{match_id}")
async def save_matchday_squad_pool(uid: str, match_id: str, request: Request):
    try:
        user = await get_current_user(request); _require_auth(user, uid)
        fixture = await _matchday_fixture_for_club(uid, match_id)
        await _ensure_matchday_squad_index()
        _ensure_matchday_before_kickoff(fixture)
        payload = await request.json()
        player_ids = [str(x).strip() for x in (payload.get("player_ids") or []) if str(x).strip()]
        players = payload.get("players") or []
        if len(player_ids) != len(set(player_ids)):
            raise HTTPException(422,"A player can only appear once in the matchday squad")
        if {str(p.get("player_id") or p.get("id") or "").strip() for p in players} - set(player_ids):
            raise HTTPException(422,"Squad player details do not match the selected player IDs")
        # Only active members of this club's registered roster may be selected.
        club_doc = await _resolve_club(uid) or {}
        club_ids = list({str(v).strip() for v in (uid, club_doc.get("club_id"), club_doc.get("user_id"), club_doc.get("unique_id"), club_doc.get("_id")) if v not in (None, "")})
        squad_doc = await club_squads_collection.find_one({"$or":[{"club_id":{"$in":club_ids}},{"user_id":{"$in":club_ids}}]})
        roster = {}
        for p in ((squad_doc or {}).get("players") or (squad_doc or {}).get("squad") or []):
            if isinstance(p,dict):
                pid=str(p.get("player_id") or p.get("user_id") or p.get("_id") or p.get("id") or "")
                if pid and str(p.get("status") or "active").lower() not in {"inactive","suspended","released","deleted","blocked","archived"}:
                    roster[pid]=p
        cursor=players_collection.find({"$or":[{"club_id":{"$in":club_ids}},{"current_club_id":{"$in":club_ids}}]})
        for p in await cursor.limit(1500).to_list(length=1500):
            pid=str(p.get("player_id") or p.get("user_id") or p.get("_id") or "")
            if pid and str(p.get("status") or "active").lower() not in {"inactive","suspended","released","deleted","blocked","archived"}:
                roster[pid]=p
        invalid=[pid for pid in player_ids if pid not in roster]
        if invalid:
            raise HTTPException(403,"One or more selected players are not active members of this club")
        if len(player_ids) > 150:
            raise HTTPException(422,"A matchday squad cannot exceed 150 players")
        now=MongoSerializer.now_utc()
        canonical_id = str(fixture.get("match_id") or "")
        if not canonical_id:
            raise HTTPException(422, "Canonical match ID is missing")
        canonical_club_id = str(club_doc.get("club_id") or club_doc.get("user_id") or club_doc.get("unique_id") or club_doc.get("_id") or uid)
        key={"club_id":canonical_club_id,"match_id":canonical_id}
        existing=await database["matchday_squads"].find_one({"club_id":{"$in":club_ids},"match_id":canonical_id})
        revision=int((existing or {}).get("revision") or 0)
        expected=payload.get("expected_revision")
        if existing and expected is None:
            raise HTTPException(409,"expected_revision is required when updating a saved squad pool")
        if expected is not None and int(expected) != revision:
            raise HTTPException(409,"The matchday squad changed in another session. Reload before saving.")
        normalized=[]
        by_id={str(p.get("player_id") or p.get("id") or ""):p for p in players}
        for pid in player_ids:
            p=by_id.get(pid) or roster.get(pid) or {}
            normalized.append({"player_id":pid,"player_name":p.get("player_name") or p.get("full_name") or p.get("name") or roster.get(pid,{}).get("full_name") or roster.get(pid,{}).get("name") or "",
                               "position":p.get("position") or roster.get(pid,{}).get("position") or "",
                               "jersey_number":p.get("jersey_number") or roster.get(pid,{}).get("jersey_number") or ""})
        activity=list((existing or {}).get("activity") or [])
        added=[x for x in player_ids if x not in set((existing or {}).get("player_ids") or [])]
        removed=[x for x in (existing or {}).get("player_ids") or [] if x not in set(player_ids)]
        activity.append({"at":now,"by":uid,"added_ids":added,"removed_ids":removed})
        home_id = str(fixture.get("home_club_id") or fixture.get("home_team_id") or "")
        away_id = str(fixture.get("away_club_id") or fixture.get("away_team_id") or "")
        own_side = _match_lifecycle.side_for({**fixture, "home_club_id": home_id, "away_club_id": away_id},
                                             set(club_ids), [club_doc.get("club_name") or club_doc.get("name")])
        if own_side is None:
            raise HTTPException(403, "This club is not a participant in the selected fixture")
        record={"club_id":canonical_club_id,"club_name":club_doc.get("club_name") or club_doc.get("name", ""),
                "match_id":canonical_id,"fixture_id":canonical_id,"side":own_side,"status":"updated" if existing else "draft","player_ids":player_ids,
                "players":normalized,"revision":revision+1,"activity":activity[-50:],"updated_at":now,
                "updated_by":str((user or {}).get("user_id") or uid)}
        try:
            revision_filter = ({"_id": existing["_id"], "revision": existing.get("revision")} if existing and "revision" in existing
                               else {"_id": existing["_id"], "revision": {"$exists": False}} if existing else key)
            result=await database["matchday_squads"].update_one(
                revision_filter, {"$set":record},upsert=not bool(existing))
        except Exception as exc:
            if getattr(exc, "code", None) == 11000:
                raise HTTPException(409,"The matchday squad was created in another session. Reload before saving.")
            raise
        if existing and result.matched_count != 1:
            raise HTTPException(409,"The matchday squad changed in another session. Reload before saving.")
        try:
            await _match_lifecycle.sync_tracking_players(fixture, stats_requests_collection, database["matchday_squads"])
        except Exception as sync_error:
            logger.warning("Tracked player sync failed match=%s: %s", canonical_id, sync_error)
        notified = 0
        if payload.get("notify_players") and notifications_collection is not None:
            home = fixture.get("home_team") or fixture.get("home_club_name") or ""
            away = fixture.get("away_team") or fixture.get("away_club_name") or ""
            for pid in player_ids:
                player = roster.get(pid) or {}
                event_key = f"matchday_squad_selected:{canonical_id}:{pid}"
                notif_id = _stable_object_id("player-notification:" + event_key)
                action_payload = {
                    "match_id": canonical_id, "match_date": fixture.get("match_date") or fixture.get("date") or "",
                    "match_time": fixture.get("match_time") or fixture.get("time") or "",
                    "match_timezone": fixture.get("match_timezone") or fixture.get("timezone") or "Africa/Lagos",
                    "home_team": home, "away_team": away,
                    "match_type": fixture.get("match_type") or fixture.get("competition") or "League",
                    "venue_id": fixture.get("venue_id") or "",
                    "venue_name": fixture.get("venue_name") or fixture.get("venue") or "",
                    "venue_address": fixture.get("venue_detailed_address") or fixture.get("venue") or "",
                    "player_represents": own_side,
                    "jersey_number": str(player.get("jersey_number") or player.get("jerseyNumber") or ""),
                }
                try:
                    result_notif = await notifications_collection.update_one({"_id": notif_id}, {"$setOnInsert": {
                        "player_id": pid, "unique_id": pid,
                        "user_id": str(player.get("user_id") or pid), "user_type": "player",
                        "type": "matchday_squad_selected", "title": "Selected for Matchday Squad",
                        "message": f"You have been selected for {home} vs {away} on {action_payload['match_date']} at {action_payload['match_time']}. Open the notification to request your match statistics.",
                        "match_id": canonical_id, "action": "prefill_player_stats_request",
                        "action_url": "/match-centre", "action_payload": action_payload,
                        "event_key": event_key, "read": False, "created_at": now,
                    }}, upsert=True)
                    if getattr(result_notif, "upserted_id", None): notified += 1
                except Exception as notification_error:
                    if logger: logger.warning("Matchday player notification failed match=%s player=%s: %s", canonical_id, pid, notification_error)
        return MongoJSONResponse({"success":True,"match_id":canonical_id,"revision":revision+1,
                                  "notified_count":notified,
                                  "squad":MongoSerializer.serialize_value(record),
                                  "message":f"Squad list saved · {len(added)} added, {len(removed)} removed."})
    except HTTPException: raise
    except Exception:
        logger.exception("save_matchday_squad_pool error")
        raise HTTPException(500,"Internal server error")


@router.post("/club/{uid}/matchday-squad")
async def publish_matchday_squad(uid: str, request: Request):
    """Deprecated compatibility route; use matchday-squads and matchday-lineups."""
    user = await get_current_user(request)
    _require_auth(user, uid)
    raise HTTPException(status_code=410, detail={
        "code": "LEGACY_MATCHDAY_SQUAD_RETIRED",
        "message": "Use PUT /club/{uid}/matchday-squads/{match_id} for the club roster pool and PUT /club/{uid}/matchday-lineups/{match_id} for the official lineup.",
    })


@router.post("/club/{uid}/logo")
async def upload_club_logo(
    uid: str,
    request: Request,
    photo: UploadFile = File(...),
):
    """
    Upload (or replace) a club badge.
    Stores the Cloudinary URL on clubs_collection.photo_url.
    """
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        content_type = photo.content_type or ""
        if not content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail="File must be an image")

        file_bytes = await photo.read()
        if len(file_bytes) > 5 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="The badge image must be 5 MB or smaller")
        club_name  = club.get("club_name", uid).replace(" ", "_")[:30]
        public_id  = f"club_{uid}_{club_name}_badge"

        photo_url = await upload_to_cloudinary(
            file_bytes,
            filename=photo.filename or "badge.png",
            folder="enejistats",
            resource_type="image",
            public_id=public_id,
            user_type="club",
            file_category="logos",
        )

        await clubs_collection.update_one(
            _club_filter(uid),
            {"$set": {"photo_url": photo_url, "updated_at": MongoSerializer.now_utc()}},
        )
        return MongoJSONResponse({"photo_url": photo_url, "ok": True})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"upload_club_logo error: {e}")
        raise HTTPException(status_code=500, detail="Logo upload failed")
# SECTION END: MATCHDAY SQUAD POOL — consumed by the club dashboard Matchday Lineup view


# ==============================================================================
# SECTION START: 19. UPDATE MANAGEMENT TEAM
# ==============================================================================

@router.put("/club/{uid}/management")
async def update_management_team(uid: str, request: Request, body: ManagementUpdateBody):
    """Replace the management team array on the club document."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        await clubs_collection.update_one(
            _club_filter(uid),
            {
                "$set": {
                    "management": body.management,
                    "updated_at": MongoSerializer.now_utc(),
                }
            },
        )
        return MongoJSONResponse({"ok": True, "count": len(body.management)})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"update_management_team error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 19. UPDATE MANAGEMENT TEAM


# ==============================================================================
# SECTION START: 20. CHANGE PASSWORD
# ==============================================================================

@router.post("/club/{uid}/change-password")
async def change_club_password(uid: str, request: Request, body: PasswordChangeBody):
    """Change the club's account password after verifying the current one."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        # Same field precedence as /api/auth/login so the hash that is checked
        # here is the one login actually uses.
        stored_hash = next(
            (
                club.get(field)
                for field in ("password_hash", "password", "hashed_password", "hashed_pw")
                if isinstance(club.get(field), str) and club.get(field).strip()
            ),
            "",
        )
        if not verify_password(body.old_password, stored_hash):
            raise HTTPException(status_code=400, detail="Current password is incorrect")

        if len(body.new_password) < 6:
            raise HTTPException(status_code=400, detail="New password must be at least 6 characters")

        new_hash = hash_password(body.new_password)
        await clubs_collection.update_one(
            _club_filter(uid),
            {"$set": {"password_hash": new_hash, "updated_at": MongoSerializer.now_utc()}, "$unset": {"password": "", "hashed_password": "", "hashed_pw": ""}},
        )
        return MongoJSONResponse({"ok": True, "message": "Password updated successfully"})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"change_club_password error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 20. CHANGE PASSWORD


# ==============================================================================
# SECTION START: 20b. ACCOUNT DELETION REQUEST
# ==============================================================================

def _club_public_id(club: dict) -> str:
    return str(club.get("club_id") or club.get("user_id") or club.get("_id", ""))


@router.get("/club/{uid}/account-deletion")
async def get_club_deletion_request(uid: str, request: Request):
    """The club's latest deletion request, or {"request": null}."""
    current_user = await get_current_user(request)
    _require_auth(current_user, uid)
    club = await _resolve_club(uid)
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")
    return MongoJSONResponse(account_deletion.public_state(await account_deletion.latest_request(database, _club_public_id(club))))


@router.post("/club/{uid}/account-deletion")
async def request_club_deletion(uid: str, request: Request, body: AccountDeletionBody):
    """
    Record the club's request to delete its account. A written reason is
    required. The account stays active until an administrator approves the
    request in Admin dashboard → Users → Deletion requests.
    """
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        now = MongoSerializer.now_utc()
        record = await account_deletion.submit_request(
            database, notifications_collection, user_id=_club_public_id(club), user_type="club",
            name=str(club.get("club_name") or club.get("name") or uid), email=club.get("email", "") or "",
            reason=body.reason, now=now,
        )
        await clubs_collection.update_one(
            {"_id": club["_id"]}, {"$set": {**account_deletion.user_flags(record), "updated_at": now}},
        )
        return MongoJSONResponse({
            "ok": True,
            "message": (
                "Your account deletion request has been sent to the EnejiStats team. "
                "Your account stays active until an administrator confirms it."
            ),
            **account_deletion.public_state(record),
        })
    except account_deletion.DeletionRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"request_club_deletion error: {e}")
        raise HTTPException(status_code=500, detail="Your request could not be submitted. Please try again.")


@router.delete("/club/{uid}/account-deletion")
async def withdraw_club_deletion(uid: str, request: Request):
    """Withdraw a deletion request that has not been decided yet."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        now = MongoSerializer.now_utc()
        record = await account_deletion.withdraw_request(database, _club_public_id(club), now)
        await clubs_collection.update_one(
            {"_id": club["_id"]}, {"$unset": account_deletion.CLEAR_USER_FLAGS, "$set": {"updated_at": now}},
        )
        return MongoJSONResponse({"ok": True, "message": "Your deletion request has been withdrawn.",
                                  **account_deletion.public_state(record)})
    except account_deletion.DeletionRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
# SECTION END: 20b. ACCOUNT DELETION REQUEST


# ==============================================================================
# SECTION START: 21. FLUTTERWAVE TOKEN TOP-UP — INITIATE
# ==============================================================================

@router.post("/club/{uid}/tokens/topup")
async def initiate_club_token_topup(uid: str, request: Request, body: TokenTopupBody):
    """
    Initiate a Flutterwave payment for token top-up.
    Returns ``{ public_key, tx_ref }`` so the frontend can open
    the Flutterwave checkout modal.
    """
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        if not FLUTTERWAVE_PUBLIC_KEY:
            raise HTTPException(status_code=503, detail="Payment service not configured")
        if pricing_service is None:
            raise HTTPException(status_code=503, detail="Pricing service is not available")
        if int(body.tokens or 0) <= 0:
            raise HTTPException(status_code=400, detail="A valid token package is required")

        club_level = (club.get("playing_category") or club.get("club_level") or club.get("club_category") or club.get("category") or club.get("level") or "professional")
        try:
            club_country = (club.get("country_code") or club.get("countryCode") or club.get("country_iso2"))
            packages = pricing_service.get_token_packages("club", club_level, club_country)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        selected_package = next((p for p in packages if int(p.get("tokens") or 0) == int(body.tokens)), None)
        if not selected_package:
            raise HTTPException(status_code=400, detail="Unknown token package")
        server_amount = float(selected_package.get("price") or selected_package.get("amount") or 0)
        if server_amount <= 0 or abs(float(body.amount or 0) - server_amount) > 0.01:
            raise HTTPException(status_code=409, detail="Token price has changed. Refresh the token packages and try again.")

        tx_ref = (
            _make_club_token_topup_ref()
            if callable(_make_club_token_topup_ref)
            else f"CLB-TK-{uid[:8].upper()}-{uuid.uuid4().hex[:8].upper()}"
        )

        # Persist a pending payment intent so we can verify later
        await payment_intents_collection.insert_one({
            "club_id":      uid,
            "user_id":      uid,
            "entity":       "club",
            "type":         "token_topup",
            "tx_ref":       tx_ref,
            "amount":       server_amount,
            "tokens":       body.tokens,
            "description":  body.description,
            "status":       "pending",
            "created_at":   MongoSerializer.now_utc(),
            "expires_at":   MongoSerializer.now_utc() + timedelta(hours=2),
        })

        return MongoJSONResponse({
            "public_key": FLUTTERWAVE_PUBLIC_KEY,
            "tx_ref":     tx_ref,
            "amount":     server_amount,
            "tokens":     body.tokens,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"initiate_club_token_topup error: {e}")
        raise HTTPException(status_code=500, detail="Payment initiation failed")
# SECTION END: 21. FLUTTERWAVE TOKEN TOP-UP — INITIATE


# ==============================================================================
# SECTION START: 22. FLUTTERWAVE TOKEN TOP-UP — VERIFY
# ==============================================================================

@router.post("/club/{uid}/tokens/verify")
async def verify_club_token_topup(uid: str, request: Request, body: TokenVerifyBody):
    """
    Verify a completed Flutterwave payment and credit tokens.
    Called by the Flutterwave checkout ``callback`` once payment is
    ``successful``.
    """
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        if not FLUTTERWAVE_SECRET_KEY:
            raise HTTPException(status_code=503, detail="Payment verification service not configured")

        # 1. Look up the pending intent FIRST (ownership + idempotency gate)
        intent = await payment_intents_collection.find_one({"tx_ref": body.tx_ref})
        if not intent:
            raise HTTPException(status_code=404, detail="Payment intent not found")

        # Ownership check: intent must belong to this club
        intent_owner = str(intent.get("club_id") or intent.get("user_id") or "")
        if intent_owner and intent_owner != str(uid):
            raise HTTPException(status_code=403, detail="Payment intent does not belong to this club")

        if intent.get("status") == "completed":
            # Idempotent — already credited
            return MongoJSONResponse({
                "ok": True,
                "tokens_credited": intent.get("tokens", 0),
                "already_processed": True,
            })
        if intent.get("status") != "pending":
            raise HTTPException(status_code=409, detail="This payment is already being processed")

        # 2. Verify transaction with Flutterwave API
        async with httpx.AsyncClient(timeout=30) as client:
            fw_resp = await client.get(
                f"{FLUTTERWAVE_BASE_URL}/transactions/{body.transaction_id}/verify",
                headers={"Authorization": f"Bearer {FLUTTERWAVE_SECRET_KEY}"},
            )

        if fw_resp.status_code != 200:
            raise HTTPException(status_code=400, detail="Flutterwave verification failed")

        fw_data = fw_resp.json()
        fw_tx   = fw_data.get("data", {})

        if fw_tx.get("status") != "successful":
            raise HTTPException(status_code=400, detail="Payment not successful")

        # tx_ref correlation: FW-returned tx_ref must match what we expect
        fw_tx_ref = fw_tx.get("tx_ref") or fw_tx.get("txRef") or ""
        if not fw_tx_ref or fw_tx_ref != body.tx_ref:
            logger.warning(
                f"tx_ref mismatch: requested={body.tx_ref}, returned={fw_tx_ref} (uid={uid})"
            )
            raise HTTPException(status_code=400, detail="Payment reference mismatch")

        # Currency and amount must match the server-created intent exactly.
        if str(fw_tx.get("currency") or "").upper() != "NGN":
            raise HTTPException(status_code=400, detail="Unexpected payment currency")

        tokens_to_credit = int(intent.get("tokens") or 0)
        amount_paid      = float(fw_tx.get("amount") or 0)
        expected_amount  = float(intent.get("amount") or 0)
        if tokens_to_credit <= 0 or expected_amount <= 0 or abs(amount_paid - expected_amount) > 0.01:
            raise HTTPException(status_code=400, detail="Payment amount does not match the payment intent")

        # Atomically claim the pending intent to prevent concurrent callbacks
        # from crediting the same wallet twice.
        claim = await payment_intents_collection.update_one(
            {"_id": intent["_id"], "status": "pending"},
            {"$set": {"status": "processing", "processing_at": MongoSerializer.now_utc()}},
        )
        if not getattr(claim, "modified_count", 0):
            latest = await payment_intents_collection.find_one({"_id": intent["_id"]})
            if (latest or {}).get("status") == "completed":
                return MongoJSONResponse({"ok": True, "tokens_credited": latest.get("tokens", 0), "already_processed": True})
            raise HTTPException(status_code=409, detail="This payment is already being processed")

        # 3. Credit tokens to the club wallet
        token_rec = await club_tokens_collection.find_one(
            {"$or": [{"club_id": uid}, {"user_id": uid}]}
        )

        if token_rec:
            new_balance = token_rec.get("balance", 0) + tokens_to_credit
            await adjust_token_wallet(club_tokens_collection, {"_id": token_rec["_id"]}, balance_delta=tokens_to_credit, updated_at=MongoSerializer.now_utc())
        else:
            new_balance = tokens_to_credit
            await club_tokens_collection.insert_one({
                "club_id":    uid,
                "user_id":    uid,
                "balance":    new_balance,
                "expiry_date": MongoSerializer.now_utc() + timedelta(days=365),
                "created_at": MongoSerializer.now_utc(),
                "updated_at": MongoSerializer.now_utc(),
            })

        # 4. Record transaction
        tx_reference = (
            _make_club_token_topup_ref()
            if callable(_make_club_token_topup_ref)
            else f"CLB-TK-{uid[:8].upper()}-{uuid.uuid4().hex[:8].upper()}"
        )
        await transactions_collection.insert_one({
            "club_id":       uid,
            "user_id":       uid,
            "entity":        "club",
            "type":          "credit",
            "description":   f"Token top-up: {tokens_to_credit} tokens",
            "amount":        amount_paid,
            "tokens":        tokens_to_credit,
            "status":        "completed",
            "reference":     tx_reference,
            "tx_ref":        body.tx_ref,
            "transaction_id": body.transaction_id,
            "created_at":    MongoSerializer.now_utc(),
        })

        # 5. Mark intent complete
        await payment_intents_collection.update_one(
            {"_id": intent["_id"], "status": "processing"},
            {
                "$set": {
                    "status":        "completed",
                    "completed_at":  MongoSerializer.now_utc(),
                    "tx_id":         body.transaction_id,
                    "amount_paid":   amount_paid,
                    "new_balance":   new_balance,
                }
            },
        )

        # 6. Notify
        club = await _resolve_club(uid)
        club_oid = club["_id"] if club else None
        await notifications_collection.insert_one({
            "user_id":    ObjectId(club_oid) if club_oid else uid,
            "unique_id":  uid,
            "user_type":  "club",
            "title":      "Tokens Credited",
            "message":    f"{tokens_to_credit} tokens have been credited to your account.",
            "type":       "token_credit",
            "read":       False,
            "created_at": MongoSerializer.now_utc(),
        })

        return MongoJSONResponse({
            "ok":             True,
            "tokens_credited": tokens_to_credit,
            "new_balance":    new_balance,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"verify_club_token_topup error: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Payment verification failed")
# SECTION END: 22. FLUTTERWAVE TOKEN TOP-UP — VERIFY


# ==============================================================================
# SECTION START: 23. MEDIA — ADD YOUTUBE VIDEO
# ==============================================================================

@router.post("/club/{uid}/media/youtube")
async def add_youtube_video(uid: str, request: Request, body: YouTubeAddBody):
    """Append a YouTube video entry to the club's media list."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        # Extract YouTube ID from URL
        import re as _re
        yt_id_match = _re.search(
            r"(?:v=|youtu\.be/|embed/|shorts/)([A-Za-z0-9_-]{11})", body.url
        )
        if not yt_id_match:
            raise HTTPException(status_code=400, detail="Invalid YouTube URL")

        yt_id = yt_id_match.group(1)
        video_entry = {
            "id":         yt_id,
            "youtube_id": yt_id,
            "title":      body.title or "Club Video",
            "url":        body.url,
            "added_at":   MongoSerializer.now_utc().isoformat(),
        }

        await clubs_collection.update_one(
            _club_filter(uid),
            {
                "$push": {"youtube_videos": video_entry},
                "$set":  {"updated_at": MongoSerializer.now_utc()},
            },
        )
        return MongoJSONResponse({"ok": True, "youtube_id": yt_id, "video": video_entry})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"add_youtube_video error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 23. MEDIA — ADD YOUTUBE VIDEO


# ==============================================================================
# SECTION START: 24. MEDIA — DELETE YOUTUBE VIDEO
# ==============================================================================

@router.delete("/club/{uid}/media/youtube/{yt_id}")
async def delete_youtube_video(uid: str, yt_id: str, request: Request):
    """Remove a YouTube video entry from the club's media list."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        await clubs_collection.update_one(
            _club_filter(uid),
            {
                "$pull": {
                    "youtube_videos": {
                        "$or": [{"youtube_id": yt_id}, {"id": yt_id}]
                    }
                },
                "$set": {"updated_at": MongoSerializer.now_utc()},
            },
        )
        return MongoJSONResponse({"ok": True})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"delete_youtube_video error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 24. MEDIA — DELETE YOUTUBE VIDEO


# ==============================================================================
# SECTION START: STATS REQUESTS BOUND TO A MATCH (squad pool + submitted lineup)
# ==============================================================================

STATS_MIN_HOURS, STATS_MAX_HOURS = 6, 48


def _stats_club_ids(uid: str, club: dict) -> set:
    return {str(v).strip() for v in (uid, club.get("club_id"), club.get("user_id"),
                                     club.get("unique_id"), club.get("_id")) if v not in (None, "")}


async def _stats_selected_players(club_ids: set, match_id: str) -> dict:
    """The one active source for stats requests: the submitted lineup (XI + substitutes)
    once it exists, otherwise the matchday squad. Never both. Keyed by canonical player ID."""
    query = {"club_id": {"$in": list(club_ids)}, "match_id": match_id}
    squad = await database["matchday_squads"].find_one(query) or {}
    lineup = await database["matchday_lineups"].find_one(
        {**query, "status": {"$in": ["submitted", "accepted", "published"]}}) or {}
    data = lineup.get("lineup") or {}
    picked = {}
    if data.get("starters") or data.get("substitutes"):
        groups = (("starter", data.get("starters") or []), ("substitute", data.get("substitutes") or []))
    else:
        groups = (("", squad.get("players") or [{"player_id": p} for p in squad.get("player_ids") or []]),)
    for role, rows in groups:
        for row in rows:
            pid = str(row.get("player_id") or row.get("id") or "").strip()
            if pid:
                picked[pid] = {**picked.get(pid, {}), **{k: v for k, v in row.items() if v}, "squad_role": role}
    if not picked:
        return {}
    ids = list(picked)
    clauses = [{field: {"$in": ids}} for field in ("player_id", "user_id", "unique_id")]
    clauses.append({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}})
    docs = {}
    for doc in await players_collection.find({"$or": clauses}).to_list(length=500):
        for field in ("player_id", "user_id", "unique_id", "_id"):
            if doc.get(field) not in (None, ""):
                docs[str(doc[field])] = doc
    result = {}
    for pid, row in picked.items():
        doc = docs.get(pid) or {}
        canonical = str(doc.get("player_id") or doc.get("user_id") or pid)
        aliases = {pid, canonical} | {str(doc[f]) for f in ("user_id", "unique_id", "_id") if doc.get(f)}
        result[canonical] = {
            "player_id": canonical, "aliases": aliases,
            "name": row.get("player_name") or doc.get("full_name") or doc.get("name")
                    or " ".join(filter(None, [doc.get("first_name"), doc.get("last_name")])) or canonical,
            "position": row.get("position") or doc.get("position") or "",
            "level": doc.get("playing_category") or doc.get("category") or "",
            "squad_role": row.get("squad_role") or "",
        }
    return result


async def _stats_jersey_color(match: dict, side: str, own_ids: set) -> str:
    """On a match request, jersey_color is the requester's and opponent_jersey_color the
    other club's. Admin fixtures have no request: jersey_color is the home side's."""
    source_id = str(match.get("source_request_id") or "")
    source = {}
    if source_id:
        clauses = [{"_id": source_id}, {"reference_id": source_id}, {"request_id": source_id}]
        if ObjectId.is_valid(source_id):
            clauses.append({"_id": ObjectId(source_id)})
        source = await match_requests_collection.find_one({"$or": clauses}) or {}
    if source:
        first = str(source.get("requesting_club_id") or source.get("club_id") or "") in own_ids
    else:
        first = side == "home"
    key = "jersey_color" if first else "opponent_jersey_color"
    return str(source.get(key) or match.get(key) or "")


@router.get("/club/{uid}/stats-request-matches")
async def get_stats_request_matches(uid: str, request: Request):
    """Upcoming matches with everything the stats request form needs, plus who is already covered."""
    _require_auth(await get_current_user(request), uid)
    return await club_stats_request_matches(uid)


async def club_stats_request_matches(uid: str):
    """The club's upcoming registered matches for the stats request form. Shared with the
    content manager dashboard. The caller is responsible for authorization."""
    try:
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        own_ids = _stats_club_ids(uid, club)
        name = str(club.get("club_name") or club.get("name") or "").strip()
        now, result = datetime.now(timezone.utc), []
        for match in await _match_lifecycle.matches_for_club(own_ids, name, since_days=1):
            status = str(match.get("status") or "scheduled").strip().lower()
            kickoff = _match_lifecycle.kickoff_of(match)
            if status != "scheduled" or not kickoff or kickoff <= now or not match.get("match_id"):
                continue
            side = _match_lifecycle.side_for(match, own_ids, [name])
            match_id = str(match["match_id"])
            date = str(match.get("match_date") or match.get("date"))[:10]
            home = match.get("home_team") or match.get("home_club_name") or ""
            away = match.get("away_team") or match.get("away_club_name") or ""
            item = {
                "match_id": match_id, "match_date": date,
                "match_time": str(match.get("match_time") or match.get("kickoff_time") or match.get("time"))[:5],
                "match_timezone": match.get("match_timezone") or match.get("timezone") or "Africa/Lagos",
                "kickoff_at": kickoff.isoformat(), "match_type": match.get("match_type") or "League",
                "club_role": side, "home_team": home, "away_team": away,
                "home_club_id": str(match.get("home_club_id") or match.get("home_team_id") or ""),
                "away_club_id": str(match.get("away_club_id") or match.get("away_team_id") or ""),
            }
            for key in ("venue_id", "venue_name", "venue_address", "venue_detailed_address", "venue_country",
                        "venue_country_code", "venue_state", "venue_lga", "venue_city", "venue_region",
                        "venue_province", "venue_county", "venue_type", "venue_capacity"):
                item[key] = match.get(key) or match.get(key[len("venue_"):] if key in (
                    "venue_country", "venue_state", "venue_lga", "venue_city") else key) or ""
            item["venue_capacity"] = item["venue_capacity"] or None
            item["venue_name"] = item["venue_name"] or match.get("venue") or ""
            registered = await resolve_registered_venue(venues_collection, item["venue_id"]) if item["venue_id"] else None
            for key, value in (registered or {}).items():
                if key in item and not item[key] and value:
                    item[key] = value
            if not registered:
                item["venue_id"] = ""
            item["venue_address"] = item["venue_address"] or item["venue_name"]
            item["club_jersey_color"] = await _stats_jersey_color(match, side, own_ids)

            rows = await stats_requests_collection.find({"$or": [{"match_id": match_id}] + [
                {"match_date": date,
                 "home_team": {"$regex": "^" + re.escape(str(h)) + "$", "$options": "i"},
                 "away_team": {"$regex": "^" + re.escape(str(a)) + "$", "$options": "i"}}
                for h, a in ((home, away), (away, home))]}).to_list(length=200)
            players = []
            for player in (await _stats_selected_players(own_ids, match_id)).values():
                aliases = player.pop("aliases")
                hit = next((r for r in rows if covers_player(r, aliases, own_ids)), None)
                player["requested"] = bool(hit)
                player["request_status"] = (hit or {}).get("status") or ""
                players.append(player)
            item["players"] = players
            item["club_covered"] = any(
                uid in (str(r.get("club_id")), str(r.get("user_id")))
                and "player" not in (r.get("entity_type"), r.get("requester_type"), r.get("request_type"),
                                     r.get("submitted_by_role"))
                and blocks_requester(r, own_ids)
                for r in rows) or any(own_ids & {str(v) for v in r.get("team_holder_ids") or []}
                                      and str(r.get("status") or "").lower() not in ("rejected", "cancelled")
                                      for r in rows)
            result.append(item)
        result.sort(key=lambda m: m["kickoff_at"])
        return MongoJSONResponse(MongoSerializer.serialize_value(
            {"matches": result, "window": {"min_hours": STATS_MIN_HOURS, "max_hours": STATS_MAX_HOURS}}))
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_stats_request_matches error")
        raise HTTPException(status_code=500, detail="Unable to load matches for stats requests")
# SECTION END: STATS REQUESTS BOUND TO A MATCH (squad pool + submitted lineup)


# ==============================================================================
# SECTION START: PLAYER-REPORTED MATCHES AWAITING THE CLUB
# ==============================================================================

async def _unregistered_player_matches(own_ids: set) -> dict:
    """Upcoming player-requested matches with no record in `matches`, grouped by match ID."""
    rows = await stats_requests_collection.find({
        "submitted_by_role": "player", "club_id": {"$in": list(own_ids)},
        "status": {"$nin": ["Cancelled", "cancelled", "Rejected", "rejected"]},
    }).sort("submitted_at", -1).limit(300).to_list(length=300)
    now, pending = datetime.now(timezone.utc), {}
    for row in rows:
        match_id = str(row.get("match_id") or "")
        kickoff = _match_lifecycle.kickoff_of(row)
        if not match_id or not kickoff or kickoff <= now:
            continue
        if match_id in pending:
            pending[match_id]["requests"].append(row)
            continue
        if await _match_lifecycle.find_canonical_match(match_id):
            continue
        pending[match_id] = {"row": row, "requests": [row], "kickoff": kickoff}
    return pending


@router.get("/club/{uid}/player-match-alerts")
async def get_player_match_alerts(uid: str, request: Request):
    try:
        user = await get_current_user(request)
        _require_auth(user, uid)
        own_ids = _stats_club_ids(uid, await _resolve_club(uid) or {})
        alerts = []
        for match_id, item in (await _unregistered_player_matches(own_ids)).items():
            row = item["row"]
            alerts.append({
                "match_id": match_id, "kickoff_at": item["kickoff"].isoformat(),
                **{k: row.get(k) or "" for k in ("match_date", "match_time", "match_timezone", "match_type",
                                                "home_team", "away_team", "venue_name", "venue_address")},
                "players": sorted({str(r.get("player_name") or r.get("player_id")) for r in item["requests"]}),
            })
        alerts.sort(key=lambda a: a["kickoff_at"])
        return MongoJSONResponse(MongoSerializer.serialize_value({"alerts": alerts}))
    except HTTPException:
        raise
    except Exception:
        logger.exception("get_player_match_alerts error")
        raise HTTPException(status_code=500, detail="Unable to load player-reported matches")


@router.post("/club/{uid}/player-match-alerts/{match_id}/confirm")
async def confirm_player_match(uid: str, match_id: str, request: Request):
    """The player's club confirms the fixture, registering it under the SAME match ID."""
    try:
        user = await get_current_user(request)
        _require_auth(user, uid)
        own_ids = _stats_club_ids(uid, await _resolve_club(uid) or {})
        item = (await _unregistered_player_matches(own_ids)).get(match_id)
        if not item:
            existing = await _match_lifecycle.find_canonical_match(match_id)
            if existing:
                await _match_lifecycle.resolve_canonical_match_for_club(list(own_ids), match_id)
                return MongoJSONResponse({"ok": True, "match_id": str(existing["match_id"])})
            raise HTTPException(404, "This player-requested match is no longer awaiting confirmation")
        fixture = dict(item["row"])
        for side in ("home", "away"):
            if not fixture.get(f"{side}_club_id"):
                club = await resolve_registered_club(clubs_collection, None, fixture.get(f"{side}_team"))
                fixture[f"{side}_club_id"] = (club or {}).get("club_id")
        fixture["venue"] = fixture.get("venue_name") or fixture.get("venue_address")
        fixture.pop("player_ids", None)
        match = await _match_lifecycle.register_player_reported(fixture, match_id, str(uid), own_ids)
        canonical_id = str(match["match_id"])
        if canonical_id != match_id:
            for row in item["requests"]:
                await stats_requests_collection.update_one({"_id": row["_id"]}, {"$set": {"match_id": canonical_id}})
                await sync_claim_keys(stats_requests_collection, row["_id"])   # claims carry the match ID
        await _match_lifecycle.notify_match_participants_once(match, event="player_reported_match", actor_id=str(uid))
        return MongoJSONResponse({"ok": True, "match_id": canonical_id})
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))
    except HTTPException:
        raise
    except Exception:
        logger.exception("confirm_player_match error")
        raise HTTPException(status_code=500, detail="Unable to confirm this match")
# SECTION END: PLAYER-REPORTED MATCHES AWAITING THE CLUB


# ==============================================================================
# SECTION START: 25. SUBMIT STATS TRACKING REQUEST
# ==============================================================================
@router.post("/club/{uid}/stats-request")
async def submit_stats_request(uid: str, request: Request, body: StatsRequestBody):
    """Submit a new club stats tracking request (the club itself, an admin or a supervisor)."""
    _require_auth(await get_current_user(request), uid)
    return await submit_club_stats_request(uid, body)


async def submit_club_stats_request(uid: str, body: StatsRequestBody, actor: Optional[dict] = None):
    """
    The one channel through which a club stats tracking request is created.

    The club dashboard calls it for the signed-in club. The content manager
    dashboard calls it for a club it is allowed to act for and passes ``actor``
    (the manager's id and name): the request is still the club's own request,
    with the same canonical match ID, request window, duplicate claims and token
    reservation, plus the manager on record and a notice to the club.
    The caller is responsible for authorization.

    - Uses the registered match as the source of truth when match_id is supplied.
    - Resolves selected players to their canonical player IDs.
    - Resolves registered venues without discarding manually supplied details.
    - Validates the match schedule and prevents duplicate requests.
    - Reserves tokens and rolls them back if the request cannot be saved.
    """
    lock_key = None
    try:
        # ------------------------------------------------------------
        # 1. CLUB (the route wrapper has already authorized the caller)
        # ------------------------------------------------------------
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        tracking_type = str(
            body.tracking_type or "club_and_players"
        ).strip().lower()

        if tracking_type not in {
            "club_only",
            "club_and_players",
            "player_only",
        }:
            raise HTTPException(
                status_code=422,
                detail="Unsupported club stats tracking type.",
            )

        # Normalize incoming text fields. Do not turn None into "None".
        body.match_date = str(body.match_date or "").strip()
        body.match_time = str(body.match_time or "").strip()
        body.match_timezone = str(
            body.match_timezone or "Africa/Lagos"
        ).strip()

        body.venue_id = str(body.venue_id or "").strip() or None
        body.venue_name = str(body.venue_name or "").strip()
        body.venue_address = str(body.venue_address or "").strip()
        body.venue_detailed_address = str(
            body.venue_detailed_address or ""
        ).strip()
        body.venue_country = str(
            body.venue_country or "Nigeria"
        ).strip()
        body.venue_country_code = str(
            body.venue_country_code or ""
        ).strip()
        body.venue_state = str(body.venue_state or "").strip()
        body.venue_lga = str(body.venue_lga or "").strip()
        body.venue_city = str(body.venue_city or "").strip()
        body.venue_region = str(body.venue_region or "").strip()
        body.venue_province = str(body.venue_province or "").strip()
        body.venue_county = str(body.venue_county or "").strip()
        body.jersey_color = str(body.jersey_color or "").strip()
        body.contact_phone = str(body.contact_phone or "").strip()

        # ------------------------------------------------------------
        # 2. REGISTERED MATCH RESOLUTION
        # ------------------------------------------------------------
        selected_ids = set()
        restrict = False
        bound = None
        side = None

        if body.match_id:
            own_ids = _stats_club_ids(uid, club)

            try:
                bound, side = (
                    await _match_lifecycle.resolve_canonical_match_for_club(
                        list(own_ids),
                        body.match_id,
                    )
                )
            except LifecycleError as exc:
                # An unregistered (player-originated) match ID is allowed through.
                if exc.status_code == 403:
                    raise HTTPException(403, str(exc))

            if bound:
                match_status = str(
                    bound.get("status") or "scheduled"
                ).strip().lower()

                if match_status != "scheduled":
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            f"This match is {match_status}; "
                            "stats requests are closed."
                        ),
                    )

                canonical_match_id = str(
                    bound.get("match_id") or ""
                ).strip()

                canonical_date = (
                    bound.get("match_date")
                    or bound.get("date")
                    or ""
                )
                canonical_time = (
                    bound.get("match_time")
                    or bound.get("kickoff_time")
                    or bound.get("time")
                    or ""
                )

                if not canonical_match_id:
                    raise HTTPException(
                        status_code=422,
                        detail="The selected registered match has no valid match ID.",
                    )

                if not canonical_date or not canonical_time:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            "The selected registered match is missing "
                            "its scheduled date or kickoff time."
                        ),
                    )

                if side not in {"home", "away"}:
                    raise HTTPException(
                        status_code=422,
                        detail="Unable to determine this club's side in the selected match.",
                    )

                restrict = True
                # Registered match values override browser-supplied values.
                body.match_id = canonical_match_id
                body.match_date = str(canonical_date).strip()[:10]
                body.match_time = str(canonical_time).strip()[:5]
                body.match_timezone = str(
                    bound.get("match_timezone")
                    or bound.get("timezone")
                    or body.match_timezone
                    or "Africa/Lagos"
                ).strip()

                body.club_role = side

                # Identify the opposition from the opposite side of the match.
                other_side = "away" if side == "home" else "home"

                other_club_id = str(
                    bound.get(f"{other_side}_club_id")
                    or bound.get(f"{other_side}_team_id")
                    or ""
                ).strip()

                if not other_club_id:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            "The selected registered match is missing "
                            "the opposition club ID."
                        ),
                    )

                body.opposition_club_id = other_club_id

                if other_side == "home":
                    body.home_club_id = other_club_id
                    body.home_team = str(
                        bound.get("home_team") or body.home_team or ""
                    )
                else:
                    body.away_club_id = other_club_id
                    body.away_team = str(
                        bound.get("away_team") or body.away_team or ""
                    )

                # Use the registered match type when available.
                if bound.get("match_type"):
                    body.match_type = str(bound["match_type"]).strip()

                # Preserve venue details supplied by the canonical match.
                # Only non-empty values override the values already in the form.
                canonical_venue_fields = {
                    "venue_id": ("venue_id",),
                    "venue_name": ("venue_name",),
                    "venue_address": ("venue_address",),
                    "venue_detailed_address": ("venue_detailed_address",),
                    "venue_country": ("venue_country",),
                    "venue_country_code": ("venue_country_code",),
                    "venue_state": ("venue_state",),
                    "venue_lga": ("venue_lga",),
                    "venue_city": ("venue_city",),
                    "venue_region": ("venue_region",),
                    "venue_province": ("venue_province",),
                    "venue_county": ("venue_county",),
                    "venue_capacity": ("venue_capacity",),
                    "venue_type": ("venue_type",),
                    "venue_gps_lat": ("venue_gps_lat",),
                    "venue_gps_lng": ("venue_gps_lng",),
                }

                for body_field, possible_keys in canonical_venue_fields.items():
                    canonical_value = None

                    for key in possible_keys:
                        value = bound.get(key)
                        if value is not None and value != "":
                            canonical_value = value
                            break

                    if canonical_value is not None:
                        setattr(body, body_field, canonical_value)

                # Include players already associated with this match.
                selected_players = await _stats_selected_players(
                    own_ids,
                    body.match_id,
                )

                for player in (selected_players or {}).values():
                    selected_ids.update(player.get("aliases") or [])

                # If the match has a stale venue ID, do not allow it to
                # invalidate the canonical match's other venue information.
                if body.venue_id:
                    registered_match_venue = await resolve_registered_venue(
                        venues_collection,
                        body.venue_id,
                    )

                    if not registered_match_venue:
                        body.venue_id = None

        # ------------------------------------------------------------
        # 3. PLAYER ID NORMALIZATION AND CLUB-SQUAD VALIDATION
        # ------------------------------------------------------------
        incoming_player_ids = (
            body.player_ids or []
        )

        player_ids = list(
            dict.fromkeys(
                str(pid).strip()
                for pid in incoming_player_ids
                if pid is not None and str(pid).strip()
            )
        ) if tracking_type in {
            "club_and_players",
            "player_only",
        } else []

        canonical_player_ids = []
        explicit_squad_ids = set()

        if (
            tracking_type in {"club_and_players", "player_only"}
            and club_squads_collection is not None
        ):
            squad_doc = await club_squads_collection.find_one({
                "$or": [
                    {"club_id": uid},
                    {"user_id": uid},
                ]
            })

            squad_players = (
                (squad_doc or {}).get("players")
                or (squad_doc or {}).get("squad")
                or []
            )

            for squad_player in squad_players:
                for field in ("player_id", "user_id", "id", "_id"):
                    value = squad_player.get(field)
                    if value not in (None, ""):
                        explicit_squad_ids.add(str(value))

        for raw_pid in player_ids:
            if restrict and raw_pid not in selected_ids:
                raise HTTPException(422, "Only players in this match's submitted lineup (or its matchday squad, before a lineup is submitted) can be requested.")
            player_doc = None

            if players_collection is not None:
                try:
                    clauses = [
                        {"player_id": raw_pid},
                        {"user_id": raw_pid},
                        {"unique_id": raw_pid},
                    ]

                    if len(raw_pid) == 24:
                        clauses.append({
                            "_id": ObjectId(raw_pid)
                        })

                    player_doc = await players_collection.find_one({
                        "$or": clauses
                    })

                except Exception:
                    player_doc = None

            player_club_id = str(
                (player_doc or {}).get("club_id")
                or (player_doc or {}).get("current_club_id")
                or ""
            )

            is_affiliated = player_club_id == str(uid)

            canonical_player_id_from_doc = str(
                (player_doc or {}).get("player_id") or ""
            )

            is_explicit_member = (
                str(raw_pid) in explicit_squad_ids
                or canonical_player_id_from_doc in explicit_squad_ids
            )

            is_match_selected = str(raw_pid) in selected_ids

            if not (
                is_affiliated
                or is_explicit_member
                or is_match_selected
            ):
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "One or more selected players are not registered "
                        "with or listed in this club's squad."
                    ),
                )

            canonical_id = str(
                (player_doc or {}).get("player_id")
                or (player_doc or {}).get("user_id")
                or raw_pid
            )

            if canonical_id not in canonical_player_ids:
                canonical_player_ids.append(canonical_id)

        player_ids = canonical_player_ids

        if (
            tracking_type in {"club_and_players", "player_only"}
            and not player_ids
        ):
            raise HTTPException(
                status_code=422,
                detail="Select at least one player for player tracking.",
            )

        # ------------------------------------------------------------
        # 4. RESOLVE HOME AND AWAY CLUBS
        # ------------------------------------------------------------
        own_club_name = str(
            club.get("club_name")
            or club.get("full_name")
            or club.get("name")
            or ""
        ).strip()

        club_role = (
            "away"
            if str(body.club_role or "home").strip().lower() == "away"
            else "home"
        )

        opponent_id = (
            body.opposition_club_id
            or (
                body.home_club_id
                if club_role == "away"
                else body.away_club_id
            )
        )

        opponent_name = (
            body.home_team
            if club_role == "away"
            else body.away_team
        )

        opponent = await resolve_registered_club(
            clubs_collection,
            opponent_id,
            opponent_name,
        )

        if (
            not opponent
            or str(opponent.get("club_id")) == str(uid)
        ):
            raise HTTPException(
                status_code=422,
                detail=(
                    "Select a different opposition club from "
                    "the registered club directory."
                ),
            )

        if club_role == "away":
            home_team = str(opponent.get("club_name") or "").strip()
            away_team = own_club_name
        else:
            home_team = own_club_name
            away_team = str(opponent.get("club_name") or "").strip()

        if not home_team or not away_team or home_team == away_team:
            raise HTTPException(
                status_code=422,
                detail="Valid, different home and away teams are required.",
            )

        # ------------------------------------------------------------
        # 5. RESOLVE REGISTERED VENUE WITHOUT LOSING FORM VALUES
        # ------------------------------------------------------------
        venue_data = None

        if body.venue_id:
            venue_data = await resolve_registered_venue(
                venues_collection,
                body.venue_id,
            )

            if not venue_data:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "The selected venue is no longer available in "
                        "the registered venue directory. Search and "
                        "select it again."
                    ),
                )

        if venue_data:
            # Only replace a form value when the registered venue
            # actually contains a non-empty value.
            venue_text_fields = (
                "venue_name",
                "venue_address",
                "venue_detailed_address",
                "venue_country",
                "venue_country_code",
                "venue_state",
                "venue_lga",
                "venue_city",
                "venue_region",
                "venue_province",
                "venue_county",
                "venue_type",
            )

            for field in venue_text_fields:
                value = venue_data.get(field)

                if value is not None and str(value).strip():
                    setattr(body, field, str(value).strip())

            # Do not use `or` for numeric fields because zero is a valid value.
            venue_capacity = venue_data.get("venue_capacity")
            if venue_capacity is not None:
                body.venue_capacity = venue_capacity

            venue_gps_lat = venue_data.get("venue_gps_lat")
            if venue_gps_lat is not None:
                body.venue_gps_lat = venue_gps_lat

            venue_gps_lng = venue_data.get("venue_gps_lng")
            if venue_gps_lng is not None:
                body.venue_gps_lng = venue_gps_lng

        # ------------------------------------------------------------
        # 6. VALIDATE REQUIRED MATCH AND VENUE DETAILS
        # ------------------------------------------------------------
        if (
            not body.match_date
            or not body.match_time
            or not home_team
            or not away_team
        ):
            raise HTTPException(
                status_code=422,
                detail=(
                    "Match date, kickoff time and both teams are required."
                ),
            )

        if not body.venue_address:
            raise HTTPException(
                status_code=422,
                detail="Venue address is required.",
            )

        body.venue_address = body.venue_address or body.venue_name
        body.venue_state = body.venue_state or body.venue_region or body.venue_province or body.venue_county
        if not bound and not body.venue_state:
            raise HTTPException(
                status_code=422,
                detail="Venue state or region is required.",
            )

        if not body.contact_phone:
            raise HTTPException(
                status_code=422,
                detail="Contact phone number is required.",
            )

        try:
            kickoff_at = validate_stats_window(
                body.match_date,
                body.match_time,
                body.match_timezone,
                STATS_MIN_HOURS,
                STATS_MAX_HOURS,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=str(exc),
            )

        # ------------------------------------------------------------
        # 7. RESOLVE CANONICAL MATCH ID
        # ------------------------------------------------------------
        try:
            matches_col = (
                database["matches"]
                if database is not None
                else None
            )
        except Exception:
            matches_col = None

        match_id = await resolve_match_id(
            body.match_date,
            home_team,
            away_team,
            body.match_id,
            [
                match_fixtures_collection,
                matches_col,
            ],
        )

        if not match_id:
            raise HTTPException(
                status_code=422,
                detail="Unable to resolve a valid match ID for this request.",
            )

        if await match_is_cancelled([match_fixtures_collection, matches_col], match_id):
            raise HTTPException(409, "This match is cancelled; stats requests are closed.")

        # Held until the request is saved, so a double submit is charged once.
        key = f"{match_id}:{uid}"
        if not await acquire_submit_lock(database["stats_request_locks"], key):
            raise HTTPException(409, "This stats request is already being submitted. Please wait.")
        lock_key = key

        await ensure_stats_request_indexes(
            stats_requests_collection
        )

        # ------------------------------------------------------------
        # 8. CHECK WHAT IS ALREADY COVERED
        # ------------------------------------------------------------
        async def covered() -> list:
            return await find_claims(
                stats_requests_collection, match_id, player_ids=player_ids,
                team_club_id=uid if tracking_type in {"club_only", "club_and_players"} else None,
                requester_club_ids=_stats_club_ids(uid, club),
                match_date=body.match_date, home_team=home_team, away_team=away_team)

        blocked = await covered()
        # Team tracking already covered (by this club's request or through the
        # match request): only the players are new, so save and price this as a
        # player-only request.
        if tracking_type == "club_and_players" and any(b["kind"] == "team" for b in blocked):
            tracking_type = "player_only"
            blocked = [b for b in blocked if b["kind"] != "team"]
        if blocked:
            raise HTTPException(409, duplicate_claim_detail(match_id, blocked))

        # ------------------------------------------------------------
        # 10. CALCULATE AND RESERVE TOKENS
        # ------------------------------------------------------------
        if tracking_type == "club_only":
            body.heatmap = False   # heatmaps are positional data for named players
        priced = await _price_stats_request(uid, _club_level(club), match_id, tracking_type,
                                            [str(p) for p in player_ids], 0, body.heatmap)
        token_cost = priced["total"]                 # newly reserved now
        prepaid = priced["prepaid"]                  # already reserved with the match request

        if token_cost:
            token_rec = await club_tokens_collection.find_one({
                "$or": [
                    {"club_id": uid},
                    {"user_id": uid},
                ]
            })

            balance = (
                token_rec.get("balance", 0)
                if token_rec
                else 0
            )

            if balance < token_cost:
                raise HTTPException(status_code=402, detail=mrs.shortfall_detail(token_cost, balance))

        # ------------------------------------------------------------
        # 11. CREATE REQUEST REFERENCES
        # ------------------------------------------------------------
        reference_id = (
            f"CLBREF-{uid[:6].upper()}-"
            f"{uuid.uuid4().hex[:10].upper()}"
        )

        # Resolve each selected player once so every child request is self-identifying
        # and independently actionable while retaining the parent club request link.
        player_details = {}
        if player_ids and players_collection is not None:
            player_lookup = [{field: {"$in": player_ids}} for field in ("player_id", "user_id", "unique_id")]
            valid_player_oids = [ObjectId(pid) for pid in player_ids if ObjectId.is_valid(pid)]
            if valid_player_oids:
                player_lookup.append({"_id": {"$in": valid_player_oids}})
            for player_doc in await players_collection.find({"$or": player_lookup}).to_list(max(100, len(player_ids) * 3)):
                player_name = (player_doc.get("full_name") or player_doc.get("name")
                               or " ".join(filter(None, [player_doc.get("first_name"), player_doc.get("last_name")])))
                detail = {"player_name": player_name or "", **player_profile_fields(player_doc)}
                for key in ("player_id", "user_id", "unique_id", "_id"):
                    if player_doc.get(key) is not None:
                        player_details[str(player_doc[key])] = detail

        own_club_name = (club.get("club_name") or club.get("full_name") or club.get("name") or "")
        player_request_refs = []
        for index, pid in enumerate(player_ids, start=1):
            detail = player_details.get(str(pid), {})
            child_ref = f"{reference_id}-{index:02d}"
            player_request_refs.append({
                "request_id": child_ref, "reference_id": child_ref,
                "parent_request_id": reference_id, "club_reference_id": reference_id,
                "player_id": str(pid), "player_name": detail.get("player_name") or str(pid),
                "player_position": detail.get("player_position") or "",
                "player_category": detail.get("player_category") or "",
                "player_serial": f"{index:02d}", "club_id": uid, "club_name": own_club_name,
                "match_id": match_id, "match_date": body.match_date, "match_time": body.match_time,
                "match_timezone": body.match_timezone or "Africa/Lagos", "match_type": body.match_type,
                "home_team": home_team, "away_team": away_team,
                "home_club_id": uid if club_role == "home" else opponent["club_id"],
                "away_club_id": uid if club_role == "away" else opponent["club_id"],
                "requester_type": "player", "entity_type": "player", "request_type": "player",
                "submitted_by_role": "club", "requested_by_type": "club",
                "requested_by_id": uid, "requested_by_name": own_club_name,
                "player_stat_categories": list(body.player_stat_categories or []),
                "heatmap": body.heatmap,
                "venue_id": body.venue_id or "", "venue_name": body.venue_name or body.venue_address,
                "venue_address": body.venue_address, "venue_detailed_address": body.venue_detailed_address or body.venue_address,
                "venue_country": body.venue_country, "venue_country_code": body.venue_country_code,
                "venue_state": body.venue_state, "venue_lga": body.venue_lga, "venue_city": body.venue_city,
                "contact_phone": body.contact_phone, "jersey_color": body.jersey_color,
                "status": "Pending", "submitted_at": MongoSerializer.now_utc(),
            })

        # ------------------------------------------------------------
        # 12. BUILD THE DATABASE DOCUMENT
        # ------------------------------------------------------------
        doc = {
            "reference_id": reference_id,
            "request_id": reference_id,
            "club_id": uid,
            "user_id": uid,

            "match_id": match_id,
            "match_timezone": (
                body.match_timezone or "Africa/Lagos"
            ),
            "kickoff_at": kickoff_at,
            "match_date": body.match_date,
            "match_time": body.match_time,
            "match_type": body.match_type,

            "club_name": (
                club.get("club_name")
                or club.get("full_name")
                or club.get("name")
                or ""
            ),

            "submitted_by_role": "club",
            "requested_by_type": "club",
            "requested_by_id": uid,
            "requested_by_name": own_club_name,
            "requester_type": "player" if tracking_type == "player_only" else "club",
            "entity_type": "player" if tracking_type == "player_only" else "club",
            "request_type": "player" if tracking_type == "player_only" else "club",

            "home_team": home_team,
            "away_team": away_team,

            "home_club_id": (
                opponent["club_id"]
                if club_role == "away"
                else uid
            ),
            "away_club_id": (
                uid
                if club_role == "away"
                else opponent["club_id"]
            ),
            "club_role": club_role,

            # Persist the final resolved values from the request body.
            # This preserves registered, canonical-match and manual venue data.
            "venue_id": body.venue_id or "",
            "venue_name": (
                body.venue_name
                or body.venue_address
            ),
            "venue_address": body.venue_address,
            "venue_detailed_address": (
                body.venue_detailed_address
                or body.venue_address
            ),
            "venue_country": body.venue_country,
            "venue_country_code": body.venue_country_code,
            "venue_state": body.venue_state,
            "venue_lga": body.venue_lga,
            "venue_city": body.venue_city,
            "venue_region": body.venue_region or "",
            "venue_province": body.venue_province or "",
            "venue_county": body.venue_county or "",
            "venue_capacity": body.venue_capacity,
            "venue_type": body.venue_type or "",
            "venue_gps_lat": body.venue_gps_lat,
            "venue_gps_lng": body.venue_gps_lng,

            "jersey_color": body.jersey_color,
            "tracking_type": tracking_type,

            "player_ids": player_ids,
            "player_id": (
                player_ids[0]
                if len(player_ids) == 1
                else None
            ),
            "player_name": body.player_name or (player_request_refs[0].get("player_name") if len(player_request_refs) == 1 else None),
            "player_request_ids": [row["reference_id"] for row in player_request_refs],
            "player_reference_ids": [row["reference_id"] for row in player_request_refs],
            "player_request_states": player_request_refs,
            "player_requests": player_request_refs,

            "club_reference_id": reference_id,
            "contact_phone": body.contact_phone,
            "notes": body.notes,
            "player_stat_categories": (
                body.player_stat_categories or []
            ),

            "heatmap": body.heatmap,
            "token_cost": priced["request_token_cost"],
            "token_lines": priced["lines"],
            "status": "Pending",
            "submitted_at": MongoSerializer.now_utc(),
            "updated_at": MongoSerializer.now_utc(),
        }
        if actor:
            # Submitted for the club by a content manager. It stays the club's own
            # request, so the club, admin and DCO dashboards treat it exactly like one.
            doc.update({
                "submitted_by": str(actor.get("id") or uid),
                "submitted_via": str(actor.get("via") or "content_manager_dashboard"),
                "submitted_on_behalf_by_role": str(actor.get("role") or "content_manager"),
                "manager_id": str(actor.get("id") or ""),
                "manager_name": str(actor.get("name") or ""),
            })

        # ------------------------------------------------------------
        # 13. RESERVE, SAVE REQUEST; REFUND RESERVED TOKENS IF INSERT FAILS
        # ------------------------------------------------------------
        doc.update(claim_fields(doc))     # the unique index makes the claim atomic
        if token_cost:
            reserve_result = await adjust_token_wallet(
                club_tokens_collection,
                {
                    "$or": [
                        {"club_id": uid},
                        {"user_id": uid},
                    ]
                },
                balance_delta=-token_cost,
                locked_delta=token_cost,
                updated_at=MongoSerializer.now_utc(),
                minimum_balance=token_cost,
            )

            if getattr(reserve_result, "modified_count", 0) != 1:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "Club token balance changed while "
                        "reserving this request."
                    ),
                )

        moved = False
        try:
            if prepaid:
                moved = await mrs.move_prepaid(stats_requests_collection, prepaid)
                if not moved:
                    raise HTTPException(409, "Your prepaid player places just changed. Please submit again.")
            await stats_requests_collection.insert_one(doc)

        except Exception as save_error:
            if moved:
                await mrs.move_prepaid(stats_requests_collection, prepaid, undo=True)
            if token_cost:
                await adjust_token_wallet(
                    club_tokens_collection,
                    {
                        "$or": [
                            {"club_id": uid},
                            {"user_id": uid},
                        ]
                    },
                    balance_delta=token_cost,
                    locked_delta=-token_cost,
                    updated_at=MongoSerializer.now_utc(),
                )
            if is_duplicate_key_error(save_error):     # someone else claimed it first
                blocked = await covered()
                if not blocked:
                    logger.error("Stats insert hit a unique index with no visible claim; "
                                 "run migrate_stats_claims.py: %s", save_error)
                raise HTTPException(409, duplicate_claim_detail(match_id, blocked))
            raise

        # ------------------------------------------------------------
        # 14. RECORD TOKEN TRANSACTION
        # ------------------------------------------------------------
        if token_cost > 0:
            try:
                await transactions_collection.insert_one({
                    "club_id": uid,
                    "user_id": uid,
                    "entity": "club",
                    "type": "debit",
                    "description": (
                        f"Stats tracking request ({tracking_type})"
                    ),
                    "amount": 0,
                    "tokens": token_cost,
                    "status": "completed",
                    "reference": reference_id,
                    "created_at": MongoSerializer.now_utc(),
                })

            except Exception as transaction_error:
                logger.error(
                    f"Stats request {reference_id} saved but "
                    f"transaction log failed: {transaction_error}"
                )

        # The club is always told when someone else spent its tokens.
        if actor:
            try:
                await notifications_collection.insert_one({
                    "user_id": uid, "unique_id": uid, "club_id": uid, "user_type": "club",
                    "type": "stats_request",
                    "title": "Stats Request Submitted by Content Manager",
                    "message": (f"Content manager {actor.get('name') or actor.get('id') or ''} submitted stats request "
                                f"{reference_id} for {home_team} vs {away_team} on {body.match_date}. "
                                f"{token_cost} token(s) were reserved from your wallet. "
                                "You can cancel it from Stats Tracking while it is pending."),
                    "reference_id": reference_id, "match_id": match_id,
                    "manager_id": str(actor.get("id") or ""),
                    "event_key": f"cm_club_stats_request:{reference_id}",
                    "read": False, "created_at": MongoSerializer.now_utc(),
                })
            except Exception as notice_error:
                logger.warning("Stats request %s saved; club notice failed: %s", reference_id, notice_error)

        # ------------------------------------------------------------
        # 15. RETURN SUCCESS RESPONSE
        # ------------------------------------------------------------
        return MongoJSONResponse({
            "ok": True,
            "reference_id": reference_id,
            "request_id": reference_id,
            "match_id": match_id,
            "status": "SUBMITTED",
            "tracking_type": tracking_type,
            "tokens_locked": token_cost,
            "player_id": (
                player_ids[0]
                if len(player_ids) == 1
                else None
            ),
            "player_name": body.player_name,
            "club_reference_id": reference_id,
            "player_reference_ids": [
                item["reference_id"]
                for item in player_request_refs
            ],
        })

    except HTTPException:
        raise

    except Exception as e:
        if is_duplicate_key_error(e):
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DUPLICATE_STATS_REQUEST",
                    "message": (
                        "A stats request already exists for "
                        "this player and match."
                    ),
                },
            )

        logger.error(
            f"submit_stats_request error: {e}\n"
            f"{traceback.format_exc()}"
        )

        raise HTTPException(
            status_code=500,
            detail="Failed to submit stats request",
        )

    finally:
        if lock_key:
            await database["stats_request_locks"].delete_one({"_id": lock_key})
# SECTION END: 25. SUBMIT STATS TRACKING REQUEST

# ==============================================================================
# SECTION START: 25b. CANCEL OWN STATS REQUEST
# ==============================================================================
@router.post("/club/{uid}/stats-requests/{reference_id}/cancel")
async def cancel_club_stats_request(uid: str, reference_id: str, request: Request):
    """A club withdraws its own Pending request before any DCO work: full refund, once."""
    _require_auth(await get_current_user(request), uid)
    return await cancel_club_stats_request_for(uid, reference_id)


async def cancel_club_stats_request_for(uid: str, reference_id: str, actor: Optional[dict] = None):
    """The one channel through which a club stats request is cancelled and refunded.
    ``actor`` is the content manager who submitted it. The caller is responsible for authorization."""
    try:
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(404, "Club not found")
        own_ids = _stats_club_ids(uid, club)
        ids = sorted(own_ids)
        doc = await stats_requests_collection.find_one({"$and": [
            {"$or": [{"reference_id": reference_id}, {"request_id": reference_id}]},
            {"$or": [{field: {"$in": ids}} for field in ("club_id", "user_id", "requested_by_id")]},
        ]})
        if not doc:
            raise HTTPException(404, "Stats request not found")
        result = await cancel_own_stats_request(
            doc, owner_ids=own_ids, requests=stats_requests_collection,
            assignments=dco_assignments_collection, club_tokens=club_tokens_collection,
            player_tokens=database["player_tokens"], adjust=adjust_token_wallet, actor=uid,
            reason="Cancelled by content manager" if actor else "Cancelled by club", ledger=transactions_collection,
            player_ledger=token_transactions_collection)
        if result == "not_owner":
            raise HTTPException(404, "Stats request not found")
        if result == "work_started":
            raise HTTPException(409, "Work has already been assigned or started on this request, so it cannot be cancelled.")
        if result == "already_closed":
            raise HTTPException(409, "This request has already been closed")
        if result != "closed":
            logger.error("Stats cancel %s failed: %s", reference_id, result)
            raise HTTPException(409, "The tokens could not be returned, so the request is still open. Please contact support.")

        latest = await stats_requests_collection.find_one({"_id": doc["_id"]}) or {}
        refunded = int(latest.get("tokens_refunded") or 0)
        reference = str(latest.get("reference_id") or reference_id)
        try:
            await notifications_collection.insert_one({
                "user_id": uid, "unique_id": uid, "club_id": uid, "user_type": "club",
                "title": "Stats Request Cancelled",
                "message": f"Stats request {reference} was cancelled{' by the content manager who submitted it' if actor else ''}. {refunded} token(s) were returned to your wallet.",
                "type": "stats_request_status", "read": False, "reference_id": reference,
                "created_at": MongoSerializer.now_utc()})
        except Exception as exc:
            logger.warning("Stats cancel notification failed %s: %s", reference, exc)
        return MongoJSONResponse({"ok": True, "reference_id": reference, "status": "Cancelled",
                                  "tokens_refunded": refunded})
    except HTTPException:
        raise
    except Exception:
        logger.exception("cancel_club_stats_request error")
        raise HTTPException(500, "Unable to cancel this stats request")
# SECTION END: 25b. CANCEL OWN STATS REQUEST


# ==============================================================================
# SECTION START: 26. CLUB SEARCH (for Match Request — find opponent clubs)
# ==============================================================================

def _club_search_category(club: Dict[str, Any]) -> str:
    """Category label for a club search result, whichever field stores it."""
    for key in ("club_category", "category", "club_level", "level", "team_category"):
        value = str(club.get(key) or "").strip()
        if value:
            return value
    return ""


_CLUB_VENUE_FIELDS = (
    "venue_name", "venue_detailed_address", "venue_country", "venue_country_code", "venue_state",
    "venue_region", "venue_province", "venue_lga", "venue_city", "venue_type", "venue_capacity",
)


async def _club_home_venue(club: Dict[str, Any]) -> Dict[str, Any]:
    """
    A club's home ground as the venue_* fields the match forms use.

    The registered venue (primary_ground_id) wins; what the club typed at
    registration fills the gaps. GPS coordinates are never included.
    """
    venue: Dict[str, Any] = {
        "venue_id": "",
        "venue_name": str(club.get("stadium") or club.get("home_ground") or "").strip(),
        "venue_detailed_address": str(club.get("stadium_address") or club.get("venue_address") or "").strip(),
        "venue_country": club.get("country") or "",
        "venue_country_code": str(club.get("country_code") or "").upper(),
        "venue_state": club.get("state") or club.get("region") or "",
        "venue_region": club.get("region") or "",
        "venue_province": club.get("province") or "",
        "venue_lga": club.get("lga") or "",
        "venue_city": club.get("city") or club.get("town") or "",
        "venue_type": "",
        "venue_capacity": None,
    }
    ground_id = str(club.get("primary_ground_id") or "").strip()
    registered = await resolve_registered_venue(venues_collection, ground_id) if ground_id else None
    if registered:
        venue["venue_id"] = registered.get("venue_id") or ground_id
        for key in _CLUB_VENUE_FIELDS:
            if registered.get(key) not in (None, ""):
                venue[key] = registered[key]
    venue["venue_registered"] = bool(registered)
    # Older screens read the address under this key.
    venue["venue_address"] = venue["venue_detailed_address"]
    return venue


def _club_search_metrics(performance: Dict[str, Any]) -> Dict[str, Any]:
    """One predictable set of numbers per club, whichever names the stored stats use."""
    metrics: Dict[str, Any] = {}
    for metric in _CLUB_SEARCH_METRIC_ALIASES:
        value = _club_search_metric(performance, metric)
        metrics[metric] = round(value, 2) if value is not None else None
    for key, aliases in (("matches_played", ("matches_played", "matchesPlayed", "played")),
                         ("wins", ("wins", "win_count"))):
        value = next((_numeric_metric(performance.get(a)) for a in aliases
                      if _numeric_metric(performance.get(a)) is not None), None)
        metrics[key] = int(value) if value is not None else None
    return metrics


def _club_public_card(club: Dict[str, Any]) -> Dict[str, Any]:
    """What one club may see about another before a match is agreed. No contact details."""
    return {
        "club_id": club.get("club_id") or str(club.get("user_id") or club.get("_id") or ""),
        "club_name": club.get("club_name") or club.get("name") or "",
        "club_nickname": club.get("club_nickname") or "",
        "club_category": _club_search_category(club),
        "photo_url": club.get("photo_url") or club.get("badge_url") or club.get("logo_url") or club.get("logo") or "",
        "city": club.get("city") or club.get("town") or "",
        "lga": club.get("lga") or "",
        "state": club.get("state") or club.get("region") or "",
        "country": club.get("country") or "",
        "home_ground": club.get("stadium") or club.get("home_ground") or "",
        "is_verified": bool(club.get("is_verified")),
    }


async def _attach_opponent_cards(views: List[Dict[str, Any]], uid: str) -> List[Dict[str, Any]]:
    """Adds the other club's badge, level and location to each match request (one lookup for the whole list)."""
    try:
        other_ids = set()
        for view in views:
            requester = str(view.get("requesting_club_id") or view.get("club_id") or "")
            other = str(view.get("requested_club_id") or "") if requester == str(uid) else requester
            view["_other_id"] = other
            if other:
                other_ids.add(other)
        cards: Dict[str, Dict[str, Any]] = {}
        if other_ids:
            ids = sorted(other_ids)
            rows = await clubs_collection.find(
                {"$or": [{"club_id": {"$in": ids}}, {"user_id": {"$in": ids}}]}
            ).to_list(length=len(ids) * 2)
            for row in rows:
                card = _club_public_card(row)
                for key in (row.get("club_id"), row.get("user_id")):
                    if key not in (None, ""):
                        cards[str(key)] = card
        for view in views:
            card = cards.get(view.pop("_other_id", ""))
            if card:
                view["opponent_club"] = card
    except Exception as exc:
        logger.warning("Match request club details unavailable: %s", exc)
        for view in views:
            view.pop("_other_id", None)
    return views


@router.get("/clubs/search")
async def search_clubs(
    request: Request,
    q: str = "",
    category: str = "",
    country: str = "",
    state: str = "",
    lga: str = "",
    city: str = "",
    limit: int = 20,
    page: int = 1,
    possession_min: Optional[float] = None,
    possession_max: Optional[float] = None,
    short_passes_min: Optional[float] = None,
    short_passes_max: Optional[float] = None,
    long_passes_min: Optional[float] = None,
    long_passes_max: Optional[float] = None,
    goals_scored_min: Optional[float] = None,
    goals_scored_max: Optional[float] = None,
    goals_conceded_min: Optional[float] = None,
    goals_conceded_max: Optional[float] = None,
    win_rate_min: Optional[float] = None,
    win_rate_max: Optional[float] = None,
):
    """
    Search registered clubs — used by the Match Request form to
    select an opponent.
    """
    try:
        limit = max(1, min(limit, 50))
        page = max(1, page)
        skip = (page - 1) * limit
        filters = {
            "possession": (possession_min, possession_max),
            "short_passes": (short_passes_min, short_passes_max),
            "long_passes": (long_passes_min, long_passes_max),
            "goals_scored": (goals_scored_min, goals_scored_max),
            "goals_conceded": (goals_conceded_min, goals_conceded_max),
            "win_rate": (win_rate_min, win_rate_max),
        }
        for metric, (minimum, maximum) in filters.items():
            lower_bound, upper_bound = _CLUB_SEARCH_METRIC_BOUNDS[metric]
            if (
                (minimum is not None and not lower_bound <= minimum <= upper_bound)
                or (maximum is not None and not lower_bound <= maximum <= upper_bound)
                or (minimum is not None and maximum is not None and minimum > maximum)
            ):
                raise HTTPException(
                    status_code=422,
                    detail=f"Invalid {metric} range.",
                )
        active_filters = {
            metric: pair
            for metric, pair in filters.items()
            if pair[0] is not None or pair[1] is not None
        }

        query: Dict[str, Any] = {}

        if q and len(q.strip()) >= 2:
            q_stripped = q.strip()
            # Club IDs look like "ES-PC-00001" (legacy: "CL-..."); match them exactly.
            if re.match(r"^(CL|ES)-[A-Z0-9-]+$", q_stripped.upper()):
                query["club_id"] = q_stripped.upper()
            else:
                # Escape the text so characters such as "(" or "+" in a club
                # name are searched literally instead of breaking the query.
                q_pattern = re.escape(q_stripped)
                query["$or"] = [
                    {"club_name":     {"$regex": q_pattern, "$options": "i"}},
                    {"club_nickname": {"$regex": q_pattern, "$options": "i"}},
                    {"address":       {"$regex": q_pattern, "$options": "i"}},
                ]

        if category:
            category_text = str(category).strip()
            category_pattern = "^" + r"[-_ ]+".join(
                re.escape(part) for part in re.split(r"[-_ ]+", category_text) if part
            ) + "$"
            query.setdefault("$and", []).append({"$or": [
                {"category": {"$regex": category_pattern, "$options": "i"}},
                {"club_category": {"$regex": category_pattern, "$options": "i"}},
                {"club_level": {"$regex": category_pattern, "$options": "i"}},
                {"level": {"$regex": category_pattern, "$options": "i"}},
                {"team_category": {"$regex": category_pattern, "$options": "i"}},
                {"competition_level": {"$regex": category_pattern, "$options": "i"}},
            ]})
        # Club location filtering delegated to location_module (single source of truth)
        for _clause in build_club_location_filter(country=country, state=state, lga=lga, city=city):
            query.setdefault("$and", []).append(_clause)

        results: List[Dict[str, Any]] = []
        matching_count = 0
        scan_offset = 0
        scan_exhausted = False
        batch_size = max(20, min(limit * 2, 100))
        target_count = skip + limit + 1

        while matching_count < target_count:
            clubs = await (
                clubs_collection.find(query)
                .sort("club_name", 1)
                .skip(scan_offset)
                .limit(batch_size)
                .to_list(length=batch_size)
            )
            if not clubs:
                scan_exhausted = True
                break
            scan_offset += len(clubs)

            for c in clubs:
                performance = _club_search_performance(c, [])
                if active_filters:
                    # Use profile aggregates when present; otherwise derive the
                    # same per-match values from this club's recorded fixtures.
                    missing_filter_metric = any(
                        _club_search_metric(performance, metric) is None
                        for metric in active_filters
                    )
                    if missing_filter_metric:
                        candidate_uid = str(
                            c.get("club_id") or c.get("user_id") or c.get("_id") or ""
                        )
                        match_rows = await _club_match_records(
                            candidate_uid, c, limit=1000
                        )
                        if match_rows:
                            performance = _club_search_performance(c, match_rows)

                    matched = True
                    for metric, (minimum, maximum) in active_filters.items():
                        value = _club_search_metric(performance, metric)
                        if value is None or (
                            minimum is not None and value < minimum
                        ) or (
                            maximum is not None and value > maximum
                        ):
                            matched = False
                            break
                    if not matched:
                        continue

                matching_count += 1
                if matching_count > skip + limit:
                    break
                if matching_count > skip and len(results) < limit:
                    # Cards always show real numbers: when the profile holds none, they are
                    # worked out from the club's recorded matches (same source as the filters).
                    if any(_club_search_metric(performance, metric) is None for metric in _CLUB_SEARCH_METRIC_ALIASES):
                        try:
                            card_rows = await _club_match_records(
                                str(c.get("club_id") or c.get("user_id") or c.get("_id") or ""), c, limit=1000)
                            if card_rows:
                                performance = _club_search_performance(c, card_rows)
                        except Exception as exc:
                            logger.warning("Club search performance unavailable for %s: %s", c.get("club_id"), exc)
                    home_venue = await _club_home_venue(c)
                    results.append({
                        "_id": str(c.get("_id", "")),
                        "club_id": c.get("club_id", ""),
                        "club_name": c.get("club_name", ""),
                        "name": c.get("club_name", ""),
                        "club_nickname": c.get("club_nickname", ""),
                        "category": _club_search_category(c),
                        "club_category": _club_search_category(c),
                        "club_level": _club_search_category(c),
                        "state": c.get("state", "") or c.get("region", ""),
                        "lga": c.get("lga", ""),
                        "city": c.get("city", "") or c.get("town", ""),
                        "country": c.get("country", ""),
                        "photo_url": c.get("photo_url") or c.get("badge_url") or c.get("logo_url") or c.get("logo") or "",
                        "badge_url": c.get("badge_url") or c.get("logo_url") or c.get("photo_url") or c.get("logo") or "",
                        "home_ground": home_venue["venue_name"],
                        "primary_ground_id": c.get("primary_ground_id") or "",
                        **home_venue,
                        "country_code": str(c.get("country_code") or "").upper(),
                        "founded": c.get("founded") or c.get("founded_year") or "",
                        "league": c.get("league") or "",
                        "division": c.get("division") or "",
                        "jersey_color": c.get("jersey_color") or "",
                        "metrics": _club_search_metrics(performance),
                        "is_verified": c.get("is_verified", False),
                        "stats": performance,
                        "performance": performance,
                        "season_stats": performance,
                    })

            if matching_count > skip + limit:
                break
            if len(clubs) < batch_size:
                scan_exhausted = True
                break

        if not active_filters:
            total_count = await clubs_collection.count_documents(query)
        elif scan_exhausted:
            total_count = matching_count
        else:
            total_count = None
        return MongoJSONResponse({
            "clubs": results,
            "total": total_count,
            "has_more": matching_count > skip + len(results),
            "page": page,
            "limit": limit,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"search_clubs error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 26. CLUB SEARCH (for Match Request — find opponent clubs)


# ==============================================================================
# SECTION START: 27. SEND MATCH REQUEST
# ==============================================================================

def _match_dedupe_key(requester: Any, opponent: Any, match_date: Any, match_time: Any, position: Any) -> str:
    material = "|".join([
        str(requester).strip().casefold(), str(opponent).strip().casefold(),
        str(match_date or "").strip()[:10], str(match_time or "").strip()[:5],
        str(position or "").strip().casefold()])
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _closed_dedupe_key(doc: dict) -> dict:
    """An answered request frees its key, so the same terms can be sent (and closed) again."""
    key = str(doc.get("dedupe_key") or "")
    return {"dedupe_key": f"{key}:{doc['_id']}"} if key and ":" not in key else {}


def _require_future_kickoff(match_date: Any, match_time: Any, match_timezone: Any = None) -> None:
    if not (match_date and match_time):
        return
    try:
        kickoff = kickoff_datetime(str(match_date)[:10], str(match_time)[:5], match_timezone)
    except ValueError:
        raise HTTPException(422, "Enter a valid match date and time")
    if kickoff <= datetime.now(timezone.utc):
        raise HTTPException(422, "Match date and time must be in the future")


_PHONE_IN_TEXT = re.compile(r"(?<!\d)(?:\+?\d[\s().\-_]*){10,}(?!\d)")


def _reject_phone_in_text(values: dict) -> None:
    """Free-text fields are shared before acceptance, so they cannot carry a phone number."""
    for field in ("notes", "reason", "jersey_color", "opponent_jersey_color", "venue_name",
                  "venue_address", "venue_detailed_address", "venue_city"):
        if _PHONE_IN_TEXT.search(str(values.get(field) or "")):
            raise HTTPException(422, "Remove the phone number from the text. Numbers are shared only after acceptance.")


def _require_match_level(club: Optional[dict]) -> str:
    """No level on the profile: the club cannot send, counter or accept."""
    if not club:
        raise HTTPException(404, "Club not found")
    try:
        return account_level(club)
    except ValueError:
        raise HTTPException(422, "Set your club's playing level on your profile before sending, countering or accepting match requests.")


def _own_side_only(values: dict, is_requester: bool) -> dict:
    """A club may only write its own jersey and phone."""
    theirs = ("opponent_jersey_color", "opponent_contact_phone") if is_requester else ("jersey_color", "contact_phone")
    return {k: v for k, v in values.items() if k not in theirs}


async def _expire_unanswered_match_requests(uid: str) -> None:
    """Close requests nobody answered before kickoff and release the reserved tokens."""
    rows = await match_requests_collection.find({
        "$or": [{"requesting_club_id": uid}, {"requested_club_id": uid}],
        "status": {"$in": ["pending", "Pending", "modified", "Modified"]},
    }).to_list(length=500)
    now = datetime.now(timezone.utc)
    for doc in rows:
        try:
            kickoff = kickoff_datetime(str(doc.get("match_date") or "")[:10],
                                       str(doc.get("match_time") or "")[:5], doc.get("match_timezone"))
        except ValueError:
            continue
        if kickoff > now:
            continue
        result = await match_requests_collection.update_one(
            {"_id": doc["_id"], "status": doc["status"], "revision": doc.get("revision")},
            {"$set": {"status": "cancelled", "cancel_reason": "Not answered before kickoff",
                      "cancelled_at": MongoSerializer.now_utc(), "updated_at": MongoSerializer.now_utc(),
                      "revision": int(doc.get("revision") or 0) + 1, **_closed_dedupe_key(doc)}})
        if result.modified_count == 1:
            await _release_request_tokens(doc, "Expired match request token release")

async def _move_reservation(club_id: str, delta: int) -> None:
    """Reserve (delta > 0) or return (delta < 0) a club's tokens."""
    if not delta:
        return
    query = mrs.wallet_query(club_id)
    if delta > 0:
        balance = await mrs.wallet_balance(club_tokens_collection, club_id)
        if balance < delta:
            raise HTTPException(402, mrs.shortfall_detail(delta, balance))
        result = await adjust_token_wallet(club_tokens_collection, query, balance_delta=-delta, locked_delta=delta,
                                           updated_at=MongoSerializer.now_utc(), minimum_balance=delta)
        if getattr(result, "modified_count", 0) != 1:
            raise HTTPException(409, "Club token balance changed while reserving this request. Please try again.")
        return
    wallet = await club_tokens_collection.find_one(query)
    amount = min(-delta, max(0, int((wallet or {}).get("locked") or 0)))
    if amount:
        await adjust_token_wallet(club_tokens_collection, query, balance_delta=amount, locked_delta=-amount,
                                  updated_at=MongoSerializer.now_utc())


async def _log_tokens(club_id: str, delta: int, description: str, reference: str) -> None:
    """Ledger entry for a reservation change (positive = debit). Never undoes the action."""
    if not delta:
        return
    try:
        await transactions_collection.insert_one({
            "club_id": club_id, "user_id": club_id, "entity": "club", "type": "debit" if delta > 0 else "credit",
            "description": description, "amount": 0, "tokens": abs(delta), "status": "completed",
            "reference": reference, "created_at": MongoSerializer.now_utc()})
    except Exception as log_error:
        logger.error("Token transaction log failed reference=%s: %s", reference, log_error)


def _stats_change(doc: dict, uid: str, level: str, tracking_type: Any, player_count: Any) -> tuple:
    """A club changing ITS OWN stats choice: (fields to store, token difference, changed)."""
    requester = mrs.is_requester(doc, uid)
    current = mrs.side(doc, requester)
    try:
        if current["chosen"] and str(tracking_type).lower() == current["tracking_type"] \
                and int(player_count or 0) == current["player_count"]:
            return {}, 0, False        # unchanged: the agreed price stands
        kind, count = mrs.normalise(tracking_type, player_count)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, str(exc))
    quote = mrs.price_choice(_club_quote, level, kind, count)
    return mrs.side_fields(requester, kind, count, quote), quote["total"] - current["token_cost"], True


@router.get("/club/{uid}/match-requests/form-defaults")
async def get_match_request_form_defaults(uid: str, request: Request):
    """What the match request form fills in for the club itself: identity, kit, contact number and home ground."""
    _require_auth(await get_current_user(request), uid)
    club = await _resolve_club(uid)
    if not club:
        raise HTTPException(404, "Club not found")
    phone = re.sub(r"[\s()\-]", "", str(club.get("phone") or club.get("club_phone") or club.get("contact_phone") or "")).lstrip("+")
    return MongoJSONResponse(MongoSerializer.serialize_value({
        **_club_public_card(club),
        "jersey_color": club.get("jersey_color") or "",
        "contact_phone": phone,
        "venue": await _club_home_venue(club),
    }))


@router.get("/club/{uid}/match-requests/stats-options")
async def get_match_stats_options(uid: str, request: Request):
    _require_auth(await get_current_user(request), uid)
    return MongoJSONResponse({"options": mrs.OPTIONS, "min_players": mrs.MIN_PLAYERS, "max_players": mrs.MAX_PLAYERS})


@router.get("/club/{uid}/match-requests/quote")
async def quote_match_request_stats(uid: str, request: Request, tracking_type: str, player_count: int = 0,
                                    request_id: str = ""):
    """What sending (no request_id) or answering/modifying a match request would cost this club."""
    _require_auth(await get_current_user(request), uid)
    club = await _resolve_club(uid)
    if not club:
        raise HTTPException(404, "Club not found")
    level = _club_level(club)
    doc, fee = {}, 0
    if request_id:
        doc = await match_requests_collection.find_one(_match_request_id_filter(request_id))
        if not doc or uid not in _request_participants(doc):
            raise HTTPException(404, "Match request not found")
        current = mrs.side(doc, mrs.is_requester(doc, uid))
        fee, reserved = current["request_fee"], current["reserved"]
        if not mrs.is_requester(doc, uid) and doc.get("opponent_request_fee") is None:
            fee = mrs.match_request_fee(pricing_service, level, "accept")
    else:
        doc = {"requesting_club_id": uid}
        fee, reserved = mrs.match_request_fee(pricing_service, level), 0
    fields, delta, changed = _stats_change(doc, uid, level, tracking_type, player_count)
    current = mrs.side(doc, mrs.is_requester(doc, uid))
    lines = mrs.side({**doc, **fields}, mrs.is_requester(doc, uid))["token_lines"]
    if fee:
        label = "Match request fee" if mrs.is_requester(doc, uid) else "Match acceptance fee"
        lines = [{"label": label, "amount": fee}, *lines]
    balance = await mrs.wallet_balance(club_tokens_collection, uid)
    return MongoJSONResponse({**mrs.affordability(balance, current["token_cost"] + delta + fee, reserved), "lines": lines})


@router.post("/club/{uid}/match-requests")
async def send_match_request(uid: str, request: Request, body: MatchRequestBody):
    """Send a match request to another club."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        _require_match_level(club)
        _reject_phone_in_text(body.dict())

        if not body.requested_club_id and not body.requested_club_name:
            raise HTTPException(status_code=422, detail="Select a registered opposition club.")
        opponent = await resolve_registered_club(clubs_collection, body.requested_club_id, body.requested_club_name)
        own_club_ids = {str(v) for v in (club.get("club_id"), club.get("user_id"), club.get("_id"), uid) if v not in (None, "")}
        if not opponent or str(opponent.get("club_id")) in own_club_ids:
            raise HTTPException(status_code=422, detail="Select a different registered opposition club.")
        body.requested_club_id = opponent["club_id"]
        body.requested_club_name = opponent["club_name"]
        venue_data = await resolve_registered_venue(venues_collection, body.venue_id) if body.venue_id else None
        if body.venue_id and not venue_data:
            raise HTTPException(status_code=422, detail="The selected venue is no longer available. Search and select it again.")
        if venue_data:
            body.venue_name = venue_data["venue_name"]
            body.venue_address = venue_data["venue_address"] or body.venue_address
            body.venue_detailed_address = venue_data["venue_detailed_address"] or body.venue_detailed_address
            body.venue_country = venue_data["venue_country"] or body.venue_country
            body.venue_country_code = venue_data["venue_country_code"] or body.venue_country_code
            body.venue_state = venue_data["venue_state"] or body.venue_state
            body.venue_lga = venue_data["venue_lga"] or body.venue_lga
            body.venue_city = venue_data["venue_city"] or body.venue_city
            body.venue_region = venue_data["venue_region"] or body.venue_region
            body.venue_province = venue_data["venue_province"] or body.venue_province
        try:
            tracking_type, player_count = mrs.normalise(body.tracking_type, body.player_count)
        except ValueError as exc:
            raise HTTPException(422, str(exc))
        _require_future_kickoff(body.match_date, body.match_time)
        await _expire_unanswered_match_requests(uid)
        # A unique deterministic key makes repeated clicks/retries idempotent across
        # browser tabs and multiple application workers.
        dedupe_key = _match_dedupe_key(uid, body.requested_club_id, body.match_date,
                                       body.match_time, body.team_position)
        try:
            await match_requests_collection.create_index(
                [("dedupe_key", 1), ("status", 1)], unique=True, sparse=True,
                name="uniq_club_match_request_dedupe_key_status",
            )
        except Exception as index_error:
            # Index creation can be restricted on older deployments; retain the
            # explicit duplicate lookup below as a compatibility fallback.
            logger.warning("Match-request idempotency index unavailable: %s", index_error)
        existing_request = await match_requests_collection.find_one({
            "dedupe_key": dedupe_key,
            "status": {"$in": ["pending", "Pending", "modified", "Modified"]},
        })
        if existing_request:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DUPLICATE_MATCH_REQUEST",
                    "message": "An active match request for this opponent, date, time and team position already exists.",
                    "reference_id": existing_request.get("reference_id", ""),
                },
            )
        level = _club_level(club)
        quote = mrs.price_choice(_club_quote, level, tracking_type, player_count)
        token_cost = quote["total"]
        request_fee = mrs.match_request_fee(pricing_service, level)
        reserved = token_cost + request_fee
        await _move_reservation(uid, reserved)

        reference_id = f"MR-{uuid.uuid4().hex.upper()}"

        doc = {
            "reference_id":         reference_id,
            "dedupe_key":           dedupe_key,
            "requesting_club_id":   uid,
            "requesting_club_name": club.get("club_name", ""),
            "club_id":              uid,
            "user_id":              uid,
            "requested_club_id":    body.requested_club_id,
            "requested_club_name":  body.requested_club_name,
            "venue_id":             body.venue_id or "",
            "venue_name":           body.venue_name or body.venue_address or "",
            "venue_type":           (venue_data or {}).get("venue_type", ""),
            "venue_capacity":       (venue_data or {}).get("venue_capacity"),
            "match_date":           body.match_date,
            "match_time":           body.match_time,
            "team_position":        body.team_position,
            "venue_country":        body.venue_country,
            "venue_country_code":   body.venue_country_code,
            "venue_state":          body.venue_state,
            "venue_lga":            body.venue_lga,
            "venue_city":           body.venue_city,
            "venue_region":         body.venue_region,
            "venue_province":       body.venue_province,
            "venue_detailed_address": body.venue_detailed_address,
            "venue_address":        body.venue_address,
            "jersey_color":         body.jersey_color,
            **mrs.side_fields(True, tracking_type, player_count, quote),
            "request_fee":          request_fee,
            "contact_phone":        body.contact_phone,
            "notes":                body.notes,
            "status":               "pending",
            "revision":             0,
            "awaiting_club_id":     body.requested_club_id,
            "created_at":           MongoSerializer.now_utc(),
            "updated_at":           MongoSerializer.now_utc(),
        }

        try:
            await match_requests_collection.insert_one(doc)
        except Exception as insert_error:
            await _move_reservation(uid, -reserved)
            if "duplicate" in str(insert_error).lower() or "E11000" in str(insert_error):
                duplicate = await match_requests_collection.find_one({"dedupe_key": dedupe_key})
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "DUPLICATE_MATCH_REQUEST",
                        "message": "An active match request for this opponent, date, time and team position already exists.",
                        "reference_id": (duplicate or {}).get("reference_id", ""),
                    },
                )
            raise

        # Notify the receiving club
        try:
            await notifications_collection.insert_one({
                "user_id":   body.requested_club_id,
                "unique_id": body.requested_club_id,
                "user_type": "club",
                "title":     "New Match Request",
                "message":   f"{club.get('club_name', 'A club')} has sent you a match request for {body.match_date or 'an upcoming date'}.",
                "type":      "match_request",
                "read":      False,
                "reference_id": reference_id,
                "created_at": MongoSerializer.now_utc(),
            })
        except Exception as notify_error:
            logger.warning(f"Match request {reference_id} saved but notification failed: {notify_error}")

        await _log_tokens(uid, request_fee, "Match request fee", reference_id)
        await _log_tokens(uid, token_cost, f"Match request stats ({tracking_type})", reference_id)

        return MongoJSONResponse({
            "ok":           True,
            "reference_id": reference_id,
            "request_id":   reference_id,
            "status":       "pending",
            "tokens_locked": reserved,
            "stats":        mrs.public_view(doc, uid)["stats"],
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"send_match_request error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 27. SEND MATCH REQUEST


# ==============================================================================
# SECTION START: 28. MODIFY OR CANCEL A SENT MATCH REQUEST
# ==============================================================================

def _match_request_id_filter(req_id: str) -> Dict[str, Any]:
    clauses: List[Dict[str, Any]] = [{"reference_id": req_id}]
    if len(req_id) == 24:
        try:
            clauses.append({"_id": ObjectId(req_id)})
        except Exception:
            pass
    return {"$or": clauses}


@router.put("/club/{uid}/match-requests/{req_id}/modify")
async def modify_match_request(
    uid: str, req_id: str, request: Request, body: MatchRequestBody
):
    """Create a counter-proposal by overwriting the existing negotiation document."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        raw = await request.json()
        clauses = _match_request_id_filter(req_id)
        existing = await match_requests_collection.find_one(clauses)
        if not existing:
            raise HTTPException(404, "Match request not found")
        requester = str(existing.get("requesting_club_id") or existing.get("club_id") or existing.get("user_id") or "")
        recipient = str(existing.get("requested_club_id") or "")
        if uid not in {requester, recipient}:
            raise HTTPException(403, "This club is not a participant in the match request")
        status = str(existing.get("status") or "").strip().lower()
        if status not in {"pending", "modified"}:
            raise HTTPException(409, "Only active match requests can be modified")
        awaiting = str(existing.get("awaiting_club_id") or "")
        if awaiting and awaiting != uid:
            raise HTTPException(409, "It is not this club's turn to respond to the match request")
        expected = raw.get("revision")
        current_revision = int(existing.get("revision") or 0)
        if expected is not None and int(expected) != current_revision:
            raise HTTPException(409, "This match request has changed. Refresh and try again.")
        _require_match_level(await _resolve_club(uid))
        is_counter = uid == recipient
        if is_counter and str(raw.get("proposed_by_club_id") or uid) != uid:
            raise HTTPException(403, "Invalid counter-proposal owner")
        if is_counter and status == "modified" and str(existing.get("awaiting_club_id") or "") == uid:
            raise HTTPException(409, "A counter-proposal is already awaiting the other club")
        if not is_counter and uid != requester:
            raise HTTPException(403, "Only a participating club can modify this request")
        # Revalidate the selected opponent and venue, but preserve the immutable
        # original requester/recipient identities in the one canonical document.
        opponent = await resolve_registered_club(
            clubs_collection,
            recipient if uid == requester else requester,
            existing.get("requested_club_name") if uid == requester else existing.get("requesting_club_name"),
        )
        if not opponent:
            raise HTTPException(422, "The opposing club is no longer registered")
        values = body.dict(exclude_unset=True)
        allowed = {
            "venue_id","venue_name","match_date","match_time","team_position",
            "venue_country","venue_country_code","venue_state","venue_lga",
            "venue_city","venue_region","venue_province","venue_detailed_address",
            "venue_address","jersey_color","contact_phone","opponent_jersey_color",
            "opponent_contact_phone","notes"
        }
        changes = {k:v for k,v in values.items() if k in allowed}
        for k in allowed:
            if k in raw:
                changes[k] = raw[k]
        changes = _own_side_only(changes, uid == requester)
        _reject_phone_in_text(changes)
        # Validate required scheduling terms and reject past/invalid slots.
        match_date = str(changes.get("match_date", existing.get("match_date") or ""))[:10]
        match_time = str(changes.get("match_time", existing.get("match_time") or ""))[:5]
        _require_future_kickoff(match_date, match_time, existing.get("match_timezone"))
        venue_id = changes.get("venue_id", existing.get("venue_id"))
        venue_data = await resolve_registered_venue(venues_collection, venue_id) if venue_id else None
        if venue_id and not venue_data:
            raise HTTPException(422, "The selected venue is no longer available")
        if venue_data:
            changes.update({
                "venue_name": venue_data.get("venue_name") or changes.get("venue_name") or "",
                "venue_address": venue_data.get("venue_address") or changes.get("venue_address") or "",
                "venue_detailed_address": venue_data.get("venue_detailed_address") or changes.get("venue_detailed_address") or "",
                "venue_country": venue_data.get("venue_country") or changes.get("venue_country") or "",
                "venue_country_code": venue_data.get("venue_country_code") or changes.get("venue_country_code") or "",
                "venue_state": venue_data.get("venue_state") or changes.get("venue_state") or "",
                "venue_lga": venue_data.get("venue_lga") or changes.get("venue_lga") or "",
                "venue_city": venue_data.get("venue_city") or changes.get("venue_city") or "",
            })
        if "jersey_color" in raw or "contact_phone" in raw:
            changes["proposed_by_club_id"] = uid
        now = MongoSerializer.now_utc()
        changes["dedupe_key"] = _match_dedupe_key(
            requester, recipient, match_date, match_time,
            changes.get("team_position", existing.get("team_position")))
        clash = await match_requests_collection.find_one({
            "_id": {"$ne": existing["_id"]}, "dedupe_key": changes["dedupe_key"],
            "status": {"$in": ["pending", "Pending", "modified", "Modified"]}})
        if clash:
            raise HTTPException(409, "Another active match request already has these terms.")
        # The receiving club must decide its own stats before the other club can accept a counter.
        if is_counter and raw.get("tracking_type") is None and not mrs.side(existing, False)["chosen"]:
            raise HTTPException(422, "Choose your stats request (or No Stats) before sending a counter-proposal.")
        stats_delta, stats_changed = 0, False
        if raw.get("tracking_type") is not None:
            club = await _resolve_club(uid)
            if not club:
                raise HTTPException(404, "Club not found")
            stats_fields, stats_delta, stats_changed = _stats_change(
                existing, uid, _club_level(club), raw.get("tracking_type"), raw.get("player_count"))
            changes.update(stats_fields)
        changed_fields = [f for f in raw.get("changed_fields") or list(changes.keys()) if f != "stats_request"]
        if stats_changed:
            changed_fields.append("stats_request")
        changes.update({
            "status": "modified" if is_counter else "pending",
            "awaiting_club_id": requester if is_counter else recipient,
            "revision": current_revision + 1,
            "changed_fields": changed_fields,
            "updated_at": now,
            "last_modified_by": uid,
        })
        fee_delta = 0
        if is_counter and existing.get("opponent_request_fee") is None:
            club = await _resolve_club(uid)
            if not club:
                raise HTTPException(404, "Club not found")
            fee_delta = mrs.match_request_fee(pricing_service, _club_level(club), "accept")
            changes["opponent_request_fee"] = fee_delta
        await _move_reservation(uid, stats_delta + fee_delta)
        saved = False
        try:
            result = await match_requests_collection.update_one(
                {"$and": [clauses, {"revision": existing.get("revision")}, {"status": existing.get("status")}]},
                {"$set": changes},
            )
            saved = result.matched_count == 1
        finally:
            if not saved:
                await _move_reservation(uid, -(stats_delta + fee_delta))
        if not saved:
            raise HTTPException(409, "This match request was updated by another action. Refresh and retry.")
        await _log_tokens(uid, fee_delta, "Match acceptance fee", str(existing.get("reference_id") or req_id))
        await _log_tokens(uid, stats_delta, "Match request stats changed", str(existing.get("reference_id") or req_id))
        return MongoJSONResponse({
            "ok": True, "reference_id": existing.get("reference_id") or req_id,
            "request_id": existing.get("reference_id") or req_id,
            "status": changes["status"], "revision": current_revision + 1,
            "stats": mrs.public_view({**existing, **changes}, uid)["stats"],
            "changed_fields": changed_fields,
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("modify_match_request error")
        raise HTTPException(500, "Internal server error")


@router.put("/club/{uid}/match-requests/{req_id}/cancel")
@router.patch("/club/{uid}/match-requests/{req_id}/cancel")
async def cancel_match_request(uid: str, req_id: str, request: Request):
    """Withdraw a request atomically; repeated clicks cannot release tokens twice."""
    try:
        user = await get_current_user(request); _require_auth(user, uid)
        raw = await request.json()
        clauses = _match_request_id_filter(req_id)
        owner = {"$or":[{"requesting_club_id":uid},{"club_id":uid},{"user_id":uid}]}
        existing = await match_requests_collection.find_one({"$and":[clauses,owner]})
        if not existing:
            raise HTTPException(404, "Match request not found")
        if str(existing.get("status") or "").lower() not in {"pending","modified"}:
            raise HTTPException(409, "Only active requests can be cancelled")
        revision = int(existing.get("revision") or 0)
        if raw.get("revision") is not None and int(raw["revision"]) != revision:
            raise HTTPException(409, "This request has changed. Refresh and try again.")
        result = await match_requests_collection.update_one(
            {"$and":[clauses,owner,{"status":existing.get("status")},{"revision":revision}]},
            {"$set":{"status":"cancelled","cancelled_at":MongoSerializer.now_utc(),
                     "updated_at":MongoSerializer.now_utc(),"revision":revision+1,
                     "cancelled_by":uid,**_closed_dedupe_key(existing)}},
        )
        if result.matched_count != 1:
            raise HTTPException(409, "This request has already been processed")
        released = await _release_request_tokens(existing, "Cancelled match request token release")
        return MongoJSONResponse({"ok":True,"reference_id":existing.get("reference_id") or req_id,
                                  "status":"cancelled","tokens_unlocked":released})
    except HTTPException: raise
    except Exception:
        logger.exception("cancel_match_request error")
        raise HTTPException(500,"Internal server error")
# SECTION END: 28. MODIFY OR CANCEL A SENT MATCH REQUEST


# ==============================================================================
# SECTION START: 29. ACCEPTED REQUEST -> CANONICAL MATCH
# ==============================================================================
# `matches` is the only collection written; nothing is mirrored to match_fixtures.
#
# Idempotency: the match _id is derived from the request _id, so MongoDB's built-in
# unique _id index allows one match per request however many accept calls race.
#
# Recovery (no transactions needed): the accepted status is committed first. If
# materialisation or linking then fails, repeating the accept call (or running
# reconcile_accepted_matches) finishes the job from the stored request.

_ACCEPTED_STATUSES = {"accepted", "approved", "confirmed"}
_TRACKED_TYPES = {"club_only", "club_and_players", "player_only"}
_TRACKING_FLAGS = ("tracking_type", "tracking_agreement", "tracking_requirement", "tracking_required",
                   "tracking_requested", "tracking", "tracking_status", "tracking_state", "player_ids")
_FIXTURE_DETAILS = (
    "venue_id", "venue_type", "venue_capacity", "venue_address", "venue_detailed_address",
    "venue_country", "venue_country_code", "venue_state", "venue_lga", "venue_city",
    "venue_region", "venue_province", "venue_county", "venue_gps_lat", "venue_gps_lng",
    "category", "competition", "competition_name", "competition_type", "match_type", "notes",
    "jersey_color", "opponent_jersey_color",
)


def _first_text(doc: dict, *keys: str) -> str:
    for key in keys:
        value = str(doc.get(key) if doc.get(key) is not None else "").strip()
        if value:
            return value
    return ""


def _stable_object_id(seed: str) -> ObjectId:
    return ObjectId(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:24])


def _request_participants(doc: dict) -> tuple:
    return (_first_text(doc, "requesting_club_id", "club_id", "user_id"),
            _first_text(doc, "requested_club_id", "opponent_club_id"))


async def _fixture_from_request(doc: dict) -> dict:
    """Validated canonical fields taken only from the stored request (422 if unusable)."""
    requester_id, opponent_id = _request_participants(doc)
    requester_name = _first_text(doc, "requesting_club_name", "club_name")
    opponent_name = _first_text(doc, "requested_club_name", "opponent_club_name")
    if requester_id and not requester_name:
        requester_name = str((await _resolve_club(requester_id) or {}).get("club_name") or "").strip()
    if opponent_id and not opponent_name:
        opponent_name = str((await _resolve_club(opponent_id) or {}).get("club_name") or "").strip()

    requester, opponent = (requester_id, requester_name), (opponent_id, opponent_name)
    if _first_text(doc, "team_position").lower() == "away":
        (home_id, home), (away_id, away) = opponent, requester
    else:
        (home_id, home), (away_id, away) = requester, opponent

    date = _first_text(doc, "match_date", "date", "proposed_date", "event_date")[:10]
    clock = _first_text(doc, "match_time", "time", "kickoff_time")[:5]
    venue = _first_text(doc, "venue_name", "venue", "venue_address", "stadium")
    missing = [label for label, value in (
        ("home club", home_id and home), ("away club", away_id and away),
        ("match date", date), ("kickoff time", clock), ("venue", venue)) if not value]
    if missing:
        raise HTTPException(422, f"This request cannot become a match. Missing: {', '.join(missing)}.")
    if home_id == away_id:
        raise HTTPException(422, "Home and away clubs must be different.")
    try:
        datetime.strptime(date, "%Y-%m-%d")
        datetime.strptime(clock, "%H:%M")
    except ValueError:
        raise HTTPException(422, "This request has an invalid match date or kickoff time.")
    zone = _first_text(doc, "match_timezone", "timezone") or "Africa/Lagos"
    try:
        ZoneInfo(zone)
    except Exception:
        raise HTTPException(422, "This request has an invalid IANA timezone.")

    fixture = {
        "home_team": home, "away_team": away, "home": home, "away": away,
        "home_club_id": home_id, "away_club_id": away_id,
        "home_team_id": home_id, "away_team_id": away_id,
        "match_date": date, "date": date, "match_time": clock, "time": clock,
        "match_timezone": zone, "venue": venue, "venue_name": venue,
    }
    for field in _FIXTURE_DETAILS + _TRACKING_FLAGS:
        if doc.get(field) not in (None, ""):
            fixture[field] = doc[field]
    # tracking_type is kept exactly as agreed. The Match Centre reads an explicit
    # requirement, so state what that type already means; unknown types add nothing.
    tracking_type = _first_text(doc, "tracking_type").lower()
    if "tracking_requirement" not in fixture:
        if tracking_type in _TRACKED_TYPES:
            fixture["tracking_requirement"] = "required"
        elif tracking_type in {"no_tracking", "none"}:
            fixture["tracking_requirement"] = "no_tracking"
    return fixture


async def _linked_match(doc: dict) -> Optional[dict]:
    """The match already tied to this request (indexed lookups only)."""
    request_keys = [k for k in (str(doc["_id"]), _first_text(doc, "reference_id"),
                                _first_text(doc, "request_id")) if k]
    match = await matches_collection.find_one({"_id": _stable_object_id(f"match-request:{doc['_id']}")})
    if not match:
        match = await matches_collection.find_one({"$or": [{"source_request_id": {"$in": request_keys}},
                                                           {"source_request_ids": {"$in": request_keys}}]})
    stored_id = _first_text(doc, "match_id", "converted_match_id")
    if not match and stored_id:
        match = await matches_collection.find_one({"match_id": stored_id})
    return match



async def _materialise_match(doc: dict) -> dict:
    """Create (or find) the one canonical match for an accepted request, via the shared service."""
    linked = await _linked_match(doc)
    if linked and linked.get("source_type") in {"club_request", "admin_created"}:
        return linked
    doc = mrs.with_agreed_tracking(doc)
    fixture = await _fixture_from_request(doc)
    try:
        return await _match_lifecycle.create_or_get_match_from_accepted_request(
            fixture, doc, _first_text(doc, "accepted_by", "requesting_club_id"))
    except LifecycleError as exc:
        raise HTTPException(exc.status_code, str(exc))


async def _deduct_accepted_fees(doc: dict) -> None:
    """Spend both clubs' locked fees once, on acceptance. Stats tokens stay locked."""
    if not doc.get("fee_deduction_due"):
        return
    claim = await match_requests_collection.update_one(
        {"_id": doc["_id"], "fee_deduction_due": True},
        {"$set": {"fee_deduction_due": False, "fees_deducted_at": MongoSerializer.now_utc()}})
    if claim.modified_count != 1:
        return
    requester, opponent = _request_participants(doc)
    for club_id, fee in ((requester, int(doc.get("request_fee") or 0)),
                         (opponent, int(doc.get("opponent_request_fee") or 0))):
        if not fee:
            continue
        result = await adjust_token_wallet(
            club_tokens_collection, {"$and": [mrs.wallet_query(club_id), {"locked": {"$gte": fee}}]},
            locked_delta=-fee, updated_at=MongoSerializer.now_utc())
        if result.modified_count != 1:
            logger.error("Match fee not deducted club=%s fee=%s request=%s", club_id, fee, doc.get("reference_id"))
            continue
        try:     # the fee is spent: record it once, and never undo the deduction
            reference = str(doc.get("reference_id") or doc["_id"])
            await write_token_ledger(
                transactions_collection, key=f"FEE|{doc['_id']}|{club_id}|consume", entity="club",
                owner_id=club_id, tokens=fee, kind="consume", reference=reference,
                description=f"Match request fee used by {reference}")
        except Exception:
            logger.exception("Match fee ledger entry not written request=%s", doc.get("reference_id"))


async def _release_request_tokens(doc: dict, reason: str, held_by_record: str = "") -> int:
    """Return both clubs' reserved tokens once, however often this is retried.
    Returns what the requesting club got back."""
    requester, opponent = _request_participants(doc)
    holders = [(cid, mrs.side(doc, is_requester)["reserved"])
               for cid, is_requester in ((requester, True), (opponent, False))]
    # A side whose tokens sit on the tracking record is settled there, not here.
    holders = [(cid, 0 if cid == held_by_record else amount) for cid, amount in holders]
    if not any(cid and amount for cid, amount in holders):
        return 0
    claim = await match_requests_collection.update_one(
        {"_id": doc["_id"], "tokens_released_at": None},
        {"$set": {"tokens_released_at": MongoSerializer.now_utc()}})
    if claim.modified_count != 1:
        return 0
    released = []
    for club_id, amount in holders:
        wallet = await club_tokens_collection.find_one(mrs.wallet_query(club_id)) if club_id and amount else None
        amount = min(amount, max(0, int((wallet or {}).get("locked") or 0)))
        await _move_reservation(club_id, -amount)
        await _log_tokens(club_id, -amount, reason, _first_text(doc, "reference_id"))
        released.append(amount)
    await match_requests_collection.update_one(
        {"_id": doc["_id"]}, {"$set": {"tokens_unlocked": released[0], "opponent_tokens_unlocked": released[1]}})
    return released[0]


async def _start_tracking(doc: dict, match: dict) -> None:
    """Agreed tracking enters the personnel queue (unassigned) as soon as the match exists."""
    request_doc, _ = await _match_lifecycle.get_or_create_tracking_request(
        match, stats_requests_collection, _first_text(doc, "accepted_by", "requesting_club_id"),
        source_request=mrs.with_agreed_tracking(doc))
    if request_doc and request_doc.get("source_request_id") not in (None, "", str(doc["_id"])):
        # A second negotiation reused this match: its reservation is not needed.
        await _release_request_tokens(doc, "Duplicate match request token release")
    else:
        await _reserve_to_record(doc, match, request_doc)
    if request_doc:
        await _match_lifecycle.sync_tracking_players(match, stats_requests_collection, database["matchday_squads"])


async def _reserve_to_record(doc: dict, match: dict, record: Optional[dict]) -> None:
    """Put the match request's reserved tokens on the tracking record. If that record
    is closed or can never exist, return them so they do not stay locked."""
    if doc.get("tokens_released_at"):
        return
    by_match = {"match_id": str(match.get("match_id") or ""), "source": "match_centre"}
    status = str(match.get("status") or "scheduled").strip().lower()
    record = record or await stats_requests_collection.find_one(by_match)

    def is_open(row: Optional[dict]) -> bool:
        return bool(row) and not row.get("token_settled") and row.get("status") not in CLOSED_STATUSES \
            and row.get("status") not in RELEASED_STATUSES

    if is_open(record) and status not in {"cancelled", "canceled"}:
        await mrs.attach_token_holders(stats_requests_collection, record, doc)
    if record:
        record = await stats_requests_collection.find_one({"_id": record["_id"]})
    source = str((record or {}).get("source_request_id") or "")
    if record and "player_allowances" in record and source in ("", str(doc["_id"])):
        return      # both sides are recorded: completion or cancellation settles them
    if not record and status == "postponed":
        return      # kept until the match is rescheduled or cancelled
    held = ""
    if record and source == str(doc["_id"]) and record.get("token_cost") \
            and (record.get("token_settled") or is_open(record)):
        held = str(record.get("token_holder_id") or "")   # an interrupted attempt stored this side
    await _release_request_tokens(doc, "Match tracking unavailable: token release", held)


async def _ensure_matchday_squad_index() -> None:
    global _MATCHDAY_SQUAD_INDEX_READY
    if _MATCHDAY_SQUAD_INDEX_READY:
        return
    # Fails closed: run the migration first if duplicate records exist.
    await database["matchday_squads"].create_index(
        [("club_id", 1), ("match_id", 1)], unique=True,
        partialFilterExpression={"club_id": {"$type": "string"}, "match_id": {"$type": "string"}},
        name="uniq_matchday_squad_club_match")
    _MATCHDAY_SQUAD_INDEX_READY = True


async def _complete_acceptance(doc: dict) -> dict:
    """Materialise, then write the match identity back onto the request."""
    match = await _materialise_match(doc)
    match_id = str(match["match_id"])
    if doc.get("match_id") == match_id and doc.get("converted_match_id") == match_id:
        await _start_tracking(doc, match)
        return match
    result = await match_requests_collection.update_one(
        {"_id": doc["_id"], "status": doc.get("status"), "revision": doc.get("revision"),
         "match_id": doc.get("match_id")},
        {"$set": {"match_id": match_id, "converted_match_id": match_id, "created": True,
                  "match_linked_at": MongoSerializer.now_utc()}},
    )
    if result.matched_count != 1:
        current = await match_requests_collection.find_one({"_id": doc["_id"]})
        if not current or current.get("match_id") != match_id:
            raise RuntimeError("Accepted request could not be linked to its match")
    await _start_tracking(doc, match)
    return match


async def _audit_club_match_event(actor_id: str, event_type: str, match: dict, description: str) -> None:
    if activity_history_collection is None:
        raise HTTPException(status_code=503, detail="Audit storage is unavailable; match acceptance cannot be confirmed")
    oid = _stable_object_id(f"match-audit:{event_type}:{match.get('match_id')}:{description}")
    await activity_history_collection.update_one({"_id": oid}, {"$setOnInsert": {
        "actor_id": actor_id, "actor_role": "club", "type": event_type,
        "match_id": match.get("match_id"), "description": description,
        "new_status": match.get("status"), "created_at": MongoSerializer.now_utc(),
    }}, upsert=True)


async def _notify_acceptance(doc: dict, match: dict) -> None:
    """One notification per club, ever. Failures never undo the acceptance."""
    if doc.get("acceptance_notified_at"):
        return
    reference = _first_text(doc, "reference_id", "request_id") or str(doc["_id"])
    accepted_by = str(doc.get("accepted_by") or _request_participants(doc)[1])
    fixture = f"{match.get('home_team')} vs {match.get('away_team')} on {match.get('match_date')}"
    try:
        for club_id in dict.fromkeys(filter(None, _request_participants(doc))):
            club = await _match_lifecycle.registered_club(club_id)
            record = club["record"]
            recipient = str(record.get("user_id") or record.get("unique_id") or club_id)
            own = club_id == accepted_by or recipient == accepted_by
            event_key = f"match-accepted:{doc['_id']}:{club_id}"
            await notifications_collection.update_one(
                {"_id": _stable_object_id(event_key)},
                {"$setOnInsert": {
                    "user_id": recipient, "unique_id": recipient, "club_id": club_id, "user_type": "club",
                    "title": "Match Confirmed" if own else "Match Request Accepted",
                    "message": (f"You confirmed {fixture}." if own
                                else f"Your match request has been accepted: {fixture}."),
                    "type": "match_request", "read": False, "reference_id": reference,
                    "match_id": match["match_id"], "action_url": f"/club/matchday-lineup?club_id={club_id}&match_id={match['match_id']}",
                    "event_key": event_key, "created_at": MongoSerializer.now_utc(),
                }},
                upsert=True,
            )
        await match_requests_collection.update_one(
            {"_id": doc["_id"]}, {"$set": {"acceptance_notified_at": MongoSerializer.now_utc()}})
    except Exception as exc:
        logger.warning("Accepted match notification failed request=%s: %s", reference, exc)


def _compact_match(match: dict) -> dict:
    keys = ("match_id", "status", "home_team", "away_team", "home_club_id", "away_club_id",
            "match_date", "match_time", "match_timezone", "venue", "venue_id", "category",
            "competition", "match_type", "tracking_type", "tracking_requirement",
            "tracking_agreement", "source_type", "lifecycle_source", "source_request_id")
    return MongoSerializer.serialize_value({k: match.get(k) for k in keys if match.get(k) not in (None, "")})


async def reconcile_accepted_matches(days_back: int = 7) -> dict:
    """Maintenance task (not a route): finish accepted requests that have no linked match."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days_back)).strftime("%Y-%m-%d")
    query = {"status": {"$in": [v for s in _ACCEPTED_STATUSES for v in (s, s.title())]},
             "match_date": {"$gte": cutoff}}
    result = {"linked": 0, "failed": 0, "checked": 0}
    cursor = match_requests_collection.find(query).sort("updated_at", 1).limit(1000)
    async for doc in cursor:
        result["checked"] += 1
        try:
            await _deduct_accepted_fees(doc)
            linked = await _linked_match(doc)
            if linked and linked.get("home_club_id") and linked.get("away_club_id") and linked.get("source_type") in {"club_request", "admin_created"}:
                actor = _first_text(doc, "accepted_by", "requesting_club_id")
                await _audit_club_match_event(actor, "match_request_accepted", linked,
                    f"Club {actor} finalised request {_first_text(doc, 'reference_id', 'request_id')}; canonical match {linked['match_id']} created/confirmed")
                await _start_tracking(doc, linked)
                await _notify_acceptance(doc, linked)
                continue
            match = await _complete_acceptance(doc)
            await _audit_club_match_event(_first_text(doc, "accepted_by", "requesting_club_id"),
                                          "match_request_reconciled", match,
                                          f"Reconciled accepted request {doc.get('reference_id') or doc.get('_id')}")
            await _notify_acceptance(doc, match)
            result["linked"] += 1
        except Exception as exc:
            result["failed"] += 1
            logger.warning("match_reconcile failed request=%s: %s", doc.get("reference_id"), exc)
    return result


@router.patch("/club/{uid}/match-requests/{req_id}/accept")
async def accept_match_request(uid: str, req_id: str, request: Request):
    """Final acceptance: revision-checked update, then exactly one canonical match."""
    try:
        user = await get_current_user(request); _require_auth(user, uid)
        if activity_history_collection is None:
            raise HTTPException(status_code=503, detail="Audit storage is unavailable; match acceptance is disabled")
        try:
            raw = await request.json()
        except Exception:
            raise HTTPException(400, "Invalid JSON body")
        clauses = _match_request_id_filter(req_id)
        existing = await match_requests_collection.find_one(clauses)
        status = str((existing or {}).get("status") or "").strip().lower()
        retry = status in _ACCEPTED_STATUSES
        allowed = set(_request_participants(existing or {})) if retry else {
            str((existing or {}).get("awaiting_club_id") or ""), str((existing or {}).get("requested_club_id") or "")}
        if not existing or uid not in allowed:
            raise HTTPException(404, "Match request not found or not awaiting this club")
        revision = int(existing.get("revision") or 0)
        sent = raw.get("revision")

        if retry:
            # A repeated call carries the revision it was first sent with.
            if sent is not None and int(sent) not in (revision, revision - 1):
                raise HTTPException(409, "This request has changed. Refresh and try again.")
            logger.info("match_accept retry request=%s", existing.get("reference_id") or req_id)
            accepted = existing
        else:
            if existing.get("awaiting_club_id") and str(existing.get("awaiting_club_id")) != uid:
                raise HTTPException(409, "It is not this club's turn to accept the request")
            if status not in {"pending", "modified"}:
                raise HTTPException(409, "This match request is no longer awaiting acceptance")
            if sent is not None and int(sent) != revision:
                raise HTTPException(409, "This request has changed. Refresh and try again.")
            _require_match_level(await _resolve_club(uid))
            raw = _own_side_only(raw, mrs.is_requester(existing, uid))
            _reject_phone_in_text(raw)
            # Validate before committing, so a bad request stays open and can be modified.
            fixture = await _fixture_from_request(existing)
            kickoff = datetime.fromisoformat(f"{fixture['match_date']}T{fixture['match_time']}").replace(
                tzinfo=ZoneInfo(fixture["match_timezone"]))
            if kickoff <= datetime.now(timezone.utc):
                raise HTTPException(409, "The proposed kickoff has passed. Propose a new date and time.")
            now = MongoSerializer.now_utc()
            set_fields = {"status": "accepted", "updated_at": now, "accepted_at": now, "accepted_by": uid,
                          "revision": revision + 1, "awaiting_club_id": None, **_closed_dedupe_key(existing)}
            for field in ("jersey_color", "contact_phone", "opponent_jersey_color", "opponent_contact_phone"):
                if raw.get(field) not in (None, ""):
                    set_fields[field] = str(raw[field]).strip()
            # The accepting club settles its own stats choice (and pays for it) now.
            stats_delta, mine = 0, mrs.is_requester(existing, uid)
            if raw.get("tracking_type") is not None:
                club = await _resolve_club(uid)
                if not club:
                    raise HTTPException(404, "Club not found")
                stats_fields, stats_delta, _ = _stats_change(
                    existing, uid, _club_level(club), raw.get("tracking_type"), raw.get("player_count"))
                set_fields.update(stats_fields)
            elif not mrs.side(existing, mine)["chosen"]:
                set_fields.update(mrs.side_fields(mine, mrs.NO_TRACKING, 0, {"total": 0, "lines": [], "player_tokens": 0}))
            # A receiver accepting directly pays its fee now; one that countered already locked it.
            fee_delta = 0
            if not mine and existing.get("opponent_request_fee") is None:
                club = await _resolve_club(uid)
                if not club:
                    raise HTTPException(404, "Club not found")
                fee_delta = mrs.match_request_fee(pricing_service, _club_level(club), "accept")
                set_fields["opponent_request_fee"] = fee_delta
            set_fields.update({"request_fee_consumed_at": now, "opponent_request_fee_consumed_at": now,
                               "fee_deduction_due": True})
            await _move_reservation(uid, stats_delta + fee_delta)
            saved = False
            try:
                result = await match_requests_collection.update_one(
                    {"_id": existing["_id"], "status": existing.get("status"), "revision": existing.get("revision")},
                    {"$set": set_fields})
                saved = result.matched_count == 1
            finally:
                if not saved:
                    await _move_reservation(uid, -(stats_delta + fee_delta))
            if saved:
                await _log_tokens(uid, fee_delta, "Match acceptance fee", _first_text(existing, "reference_id"))
                await _log_tokens(uid, stats_delta, "Match request stats (accepted)", _first_text(existing, "reference_id"))
            accepted = await match_requests_collection.find_one({"_id": existing["_id"]})
            if result.matched_count != 1 and str(accepted.get("status") or "").lower() not in _ACCEPTED_STATUSES:
                raise HTTPException(409, "This request has already been processed")

        await _deduct_accepted_fees(accepted)
        reference = _first_text(accepted, "reference_id") or req_id
        try:
            match = await _complete_acceptance(accepted)
        except HTTPException:
            logger.warning("match_materialise rejected request=%s", reference)
            raise
        except Exception:
            logger.exception("match_materialise failed request=%s", reference)
            raise HTTPException(503, detail={
                "code": "MATCH_CREATION_PENDING",
                "message": "The request is accepted but the match is not ready yet. Accept again to retry.",
                "reference_id": reference,
            })
        await _audit_club_match_event(uid, "match_request_accepted", match,
                                      f"Club {uid} finalised request {_first_text(accepted, 'reference_id', 'request_id')}; canonical match {match['match_id']} created/confirmed")
        await _notify_acceptance(accepted, match)
        return MongoJSONResponse({
            "ok": True, "reference_id": reference,
            "status": str(accepted.get("status")).lower(), "revision": int(accepted.get("revision") or 0),
            "match_id": match["match_id"], "match": _compact_match(match),
            "stats": mrs.public_view(accepted, uid)["stats"],
        })
    except HTTPException: raise
    except Exception:
        logger.exception("accept_match_request error")
        raise HTTPException(500, "Internal server error")


@router.patch("/club/{uid}/match-requests/{req_id}/decline")
async def decline_match_request(uid: str, req_id: str, request: Request):
    """Decline an incoming request once, preserving the reason and revision."""
    try:
        user=await get_current_user(request); _require_auth(user,uid)
        raw=await request.json()
        _reject_phone_in_text(raw)
        clauses=_match_request_id_filter(req_id)
        existing=await match_requests_collection.find_one({"$and":[clauses,{"$or":[{"awaiting_club_id":uid},{"requested_club_id":uid}]}]})
        if not existing: raise HTTPException(404,"Match request not found or not awaiting this club")
        if existing.get("awaiting_club_id") and str(existing.get("awaiting_club_id")) != uid:
            raise HTTPException(409,"It is not this club's turn to decline the request")
        if str(existing.get("status") or "").lower() not in {"pending","modified"}:
            raise HTTPException(409,"This match request is no longer active")
        revision=int(existing.get("revision") or 0)
        if raw.get("revision") is not None and int(raw["revision"]) != revision:
            raise HTTPException(409,"This request has changed. Refresh and try again.")
        result=await match_requests_collection.update_one(
            {"$and":[clauses,{"$or":[{"awaiting_club_id":uid},{"requested_club_id":uid}]},{"status":existing.get("status")},{"revision":revision}]},
            {"$set":{"status":"declined","declined_by":uid,"decline_reason":str(raw.get("reason") or "")[:1000],
                     "declined_at":MongoSerializer.now_utc(),"updated_at":MongoSerializer.now_utc(),"revision":revision+1,
                     **_closed_dedupe_key(existing)}})
        if result.matched_count != 1: raise HTTPException(409,"This request has already been processed")
        await _release_request_tokens(existing, "Declined match request token release")
        try:
            await notifications_collection.insert_one({"user_id":existing.get("requesting_club_id"),
                "unique_id":existing.get("requesting_club_id"),"user_type":"club","title":"Match Request Declined",
                "message":"Your match request was declined.","type":"match_request","read":False,
                "reference_id":existing.get("reference_id") or req_id,"created_at":MongoSerializer.now_utc()})
        except Exception as e: logger.warning("Declined match notification failed: %s",e)
        return MongoJSONResponse({"ok":True,"status":"rejected","revision":revision+1})
    except HTTPException: raise
    except Exception:
        logger.exception("decline_match_request error")
        raise HTTPException(500,"Internal server error")


@router.post("/club/{uid}/match-requests/{req_id}/reveal-phone")
async def reveal_opponent_phone(uid: str, req_id: str, request: Request):
    """One-way reveal of the opponent's number on an accepted match. There is no hide."""
    try:
        user = await get_current_user(request); _require_auth(user, uid)
        if str(user.get("role") or user.get("user_type") or "").lower() != "club":
            raise HTTPException(403, "Only the club itself can display this number")
        doc = await match_requests_collection.find_one(_match_request_id_filter(req_id))
        if not doc or uid not in _request_participants(doc):
            raise HTTPException(404, "Match request not found")
        if str(doc.get("status") or "").lower() not in mrs.PHONE_VISIBLE_STATUSES:
            raise HTTPException(409, "Phone numbers are available only after the match is accepted")
        match = await _linked_match(doc)
        if match and str(match.get("status") or "").lower() == "cancelled":
            raise HTTPException(409, "This match is cancelled, so the number cannot be displayed")
        if uid not in (doc.get("phone_revealed_by") or []):
            result = await match_requests_collection.update_one(
                {"_id": doc["_id"], "status": doc.get("status")},
                {"$addToSet": {"phone_revealed_by": uid},
                 "$set": {f"phone_revealed_at.{uid}": MongoSerializer.now_utc()}})
            if result.matched_count != 1:
                raise HTTPException(409, "This request has changed. Refresh and try again.")
            doc = await match_requests_collection.find_one({"_id": doc["_id"]})
        view = mrs.public_view(doc, uid)
        key = "opponent_contact_phone" if mrs.is_requester(doc, uid) else "contact_phone"
        return MongoJSONResponse({"ok": True, "phone": view.get(key, ""), "phone_revealed": True})
    except HTTPException: raise
    except Exception:
        logger.exception("reveal_opponent_phone error")
        raise HTTPException(500, "Internal server error")


@router.post("/club/{uid}/competitions/{comp_id}/apply")
async def apply_to_competition(
    uid: str,
    comp_id: str,
    request: Request,
    body: CompetitionApplyBody,
):
    """Apply the club to a competition."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)

        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        # Resolve competition
        comp_filter: Dict[str, Any] = {"$or": []}
        if len(comp_id) == 24:
            try:
                comp_filter["$or"].append({"_id": ObjectId(comp_id)})
            except Exception:
                pass
        comp_filter["$or"].append({"competition_id": comp_id})
        comp_filter["$or"].append({"slug": comp_id})

        comp = await competitions_collection.find_one(comp_filter)

        # Record application (upsert so re-applications are idempotent)
        applications_col = database["competition_applications"]
        await applications_col.update_one(
            {"club_id": uid, "competition_id": comp_id},
            {
                "$set": {
                    "club_id":        uid,
                    "club_name":      body.club_name or club.get("club_name", ""),
                    "competition_id": comp_id,
                    "comp_name":      comp.get("title") or comp.get("name", "") if comp else "",
                    "status":         "pending",
                    "applied_at":     MongoSerializer.now_utc(),
                    "updated_at":     MongoSerializer.now_utc(),
                }
            },
            upsert=True,
        )

        # Notification for club
        await notifications_collection.insert_one({
            "user_id":    uid,
            "unique_id":  uid,
            "user_type":  "club",
            "title":      "Competition Application Submitted",
            "message":    f"Your application for \"{comp.get('title', comp_id) if comp else comp_id}\" has been received.",
            "type":       "competition",
            "read":       False,
            "created_at": MongoSerializer.now_utc(),
        })

        return MongoJSONResponse({
            "ok":             True,
            "competition_id": comp_id,
            "status":         "pending",
        })
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"apply_to_competition error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 29. ACCEPTED REQUEST -> CANONICAL MATCH


# ==============================================================================
# SECTION START: 30. SUPPORT — OPEN TICKET
# ==============================================================================

@router.post("/support/tickets")
async def open_support_ticket(request: Request, body: SupportTicketBody):
    """Open a new support ticket from the Support tab chat widget."""
    try:
        current_user = await get_current_user(request)

        ticket_id = f"TKT-{uuid.uuid4().hex[:8].upper()}"
        doc = {
            "ticket_id":   ticket_id,
            "club_id":     current_user.get("club_id") or current_user.get("user_id"),
            "user_id":     current_user.get("_id") or current_user.get("user_id"),
            "user_type":   current_user.get("role", "club"),
            # The id this account's dashboard reads notifications under, so support replies arrive.
            "owner_unique_id": current_user.get(f"{current_user.get('role')}_id") or current_user.get("unique_id"),
            "reason":      body.reason,
            "status":      "open",
            "created_at":  MongoSerializer.now_utc(),
            "updated_at":  MongoSerializer.now_utc(),
        }

        await support_tickets_collection.insert_one(doc)
        try:
            await notifications_collection.insert_one({
                "user_id": "admin", "unique_id": "admin", "user_type": "admin", "title": "New Support Ticket",
                "message": f"A {doc['user_type']} opened ticket {ticket_id}: {body.reason}", "type": "support_ticket",
                "ticket_id": ticket_id, "read": False, "created_at": MongoSerializer.now_utc()})
        except Exception as exc:
            logger.warning("Support ticket notification failed %s: %s", ticket_id, exc)
        return MongoJSONResponse({"ok": True, "ticket_id": ticket_id})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"open_support_ticket error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 30. SUPPORT — OPEN TICKET


# ==============================================================================
# SECTION START: 31. SUPPORT — SEND CHAT MESSAGE
# ==============================================================================

@router.post("/support/chat/{ticket_id}")
async def send_support_chat_message(
    ticket_id: str,
    request: Request,
    body: SupportChatBody,
):
    """Append a chat message to a support ticket conversation."""
    try:
        current_user = await get_current_user(request)

        role = str(current_user.get("role") or "").lower()
        if role not in {"admin", "supervisor"}:
            ticket = await support_tickets_collection.find_one({"ticket_id": ticket_id})
            mine = {str(current_user[k]) for k in ("_id", "user_id", "club_id", "unique_id") if current_user.get(k)}
            if not ticket or not mine & {str(ticket[k]) for k in ("user_id", "club_id") if ticket.get(k)}:
                raise HTTPException(404, "Support ticket not found")

        msg = {
            "ticket_id":  ticket_id,
            "sender_id":  current_user.get("_id") or current_user.get("user_id"),
            "sender_type": current_user.get("role", "club"),
            "text":       body.text,
            "created_at": MongoSerializer.now_utc(),
        }
        await support_messages_collection.insert_one(msg)

        # Keep ticket updated_at fresh
        await support_tickets_collection.update_one(
            {"ticket_id": ticket_id},
            {"$set": {"updated_at": MongoSerializer.now_utc(), "last_message": body.text}},
        )

        return MongoJSONResponse({"ok": True, "ticket_id": ticket_id})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"send_support_chat_message error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 31. SUPPORT — SEND CHAT MESSAGE


# ============================================================
# 32. VENUE SEARCH  (handled by /api/public/venues in auth.py)
# ============================================================



# ============================================================
# 33. BANK TRANSFER INTENT  (Payment Wizard step 2)
# ============================================================



# ============================================================
# 34. BANK DETAILS  (Payment Wizard step 3)
# ============================================================



# ============================================================
# 35. BANK TRANSFER RECEIPT UPLOAD  (Payment Wizard step 4)
# ============================================================


# ==============================================================================
# SECTION START: 36. CLUB DASHBOARD (PREACT REBUILD) — PROFILE, GALLERY, SUPPORT
# ==============================================================================

class ClubProfileUpdateBody(BaseModel):
    """Details a club may edit itself. Identity set at registration (name, level, ID, CAC) is not editable here."""
    bio: Optional[str] = Field(default=None, max_length=3000)
    club_nickname: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=24)
    whatsapp: Optional[str] = Field(default=None, max_length=24)
    club_email: Optional[str] = Field(default=None, max_length=160)
    website: Optional[str] = Field(default=None, max_length=200)
    jersey_color: Optional[str] = Field(default=None, max_length=60)


@router.patch("/club/{uid}/profile")
async def update_club_profile(uid: str, request: Request, body: ClubProfileUpdateBody):
    """Save the club's own contact details, bio and default jersey colour."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")

        changes = {key: str(value).strip() for key, value in body.dict(exclude_unset=True).items() if value is not None}
        website = changes.get("website")
        if website and not re.match(r"^https?://[^\s]+$", website, re.IGNORECASE):
            raise HTTPException(status_code=422, detail="Website must start with http:// or https://")
        email = changes.get("club_email")
        if email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
            raise HTTPException(status_code=422, detail="Enter a valid club email address")
        for key in ("phone", "whatsapp"):
            if changes.get(key) and not re.match(r"^\+?[0-9][0-9\s()-]{6,22}$", changes[key]):
                raise HTTPException(status_code=422, detail="Enter a valid phone number")
        if not changes:
            raise HTTPException(status_code=400, detail="Nothing to update")
        if "phone" in changes:
            changes["club_phone"] = changes["phone"]

        await clubs_collection.update_one(
            {"_id": club["_id"]}, {"$set": {**changes, "updated_at": MongoSerializer.now_utc()}}
        )
        fresh = MongoSerializer.serialize_document(await clubs_collection.find_one({"_id": club["_id"]}))
        for secret in ("password", "password_hash", "hashed_password", "hashed_pw", "liveness_token"):
            fresh.pop(secret, None)
        return MongoJSONResponse({"ok": True, "club": fresh})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"update_club_profile error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")


_CLUB_GALLERY_MAX_BYTES = 10 * 1024 * 1024
_CLUB_PHOTO_MAX_BYTES = 5 * 1024 * 1024


@router.post("/club/{uid}/media/photos")
async def add_club_photo(uid: str, request: Request, photo: UploadFile = File(...)):
    """Add one photo to the club gallery (stored with the club, visible on every device)."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        club = await _resolve_club(uid)
        if not club:
            raise HTTPException(status_code=404, detail="Club not found")
        if not (photo.content_type or "").startswith("image/"):
            raise HTTPException(status_code=400, detail="File must be an image")
        data = await photo.read()
        if not data:
            raise HTTPException(status_code=400, detail="The selected file is empty")
        if len(data) > _CLUB_PHOTO_MAX_BYTES:
            raise HTTPException(status_code=413, detail="Each photo must be 5 MB or smaller")
        used = sum(int(item.get("size") or 0) for item in (club.get("media_photos") or []) if isinstance(item, dict))
        if used + len(data) > _CLUB_GALLERY_MAX_BYTES:
            raise HTTPException(status_code=413, detail="The 10 MB club gallery limit has been reached")

        photo_id = uuid.uuid4().hex[:12]
        url = await upload_to_cloudinary(
            data, filename=photo.filename or "photo.jpg", folder="enejistats", resource_type="image",
            public_id=f"club_{uid}_gallery_{photo_id}", user_type="club", file_category="gallery",
        )
        entry = {
            "id": photo_id, "url": url, "name": (photo.filename or "Photo")[:120], "size": len(data),
            "added_at": MongoSerializer.now_utc().isoformat(),
        }
        await clubs_collection.update_one(
            {"_id": club["_id"]},
            {"$push": {"media_photos": entry}, "$set": {"updated_at": MongoSerializer.now_utc()}},
        )
        return MongoJSONResponse({"ok": True, "photo": entry})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"add_club_photo error: {e}")
        raise HTTPException(status_code=502, detail="The photo could not be stored. Please try again.")


@router.delete("/club/{uid}/media/photos/{photo_id}")
async def delete_club_photo(uid: str, photo_id: str, request: Request):
    """Remove one photo from the club gallery."""
    try:
        current_user = await get_current_user(request)
        _require_auth(current_user, uid)
        await clubs_collection.update_one(
            _club_filter(uid),
            {"$pull": {"media_photos": {"id": photo_id}}, "$set": {"updated_at": MongoSerializer.now_utc()}},
        )
        return MongoJSONResponse({"ok": True})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"delete_club_photo error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")


def _support_owner_ids(current_user: dict) -> set:
    return {str(current_user[k]) for k in ("_id", "user_id", "club_id", "unique_id") if current_user.get(k)}


@router.get("/support/tickets")
async def list_my_support_tickets(request: Request, limit: int = 20):
    """The signed-in account's own support tickets, newest first."""
    try:
        current_user = await get_current_user(request)
        mine = sorted(_support_owner_ids(current_user))
        if not mine:
            return MongoJSONResponse({"tickets": []})
        limit = max(1, min(int(limit or 20), 50))
        docs = await support_tickets_collection.find(
            {"$or": [{"club_id": {"$in": mine}}, {"user_id": {"$in": mine}}]}
        ).sort("updated_at", -1).limit(limit).to_list(length=limit)
        return MongoJSONResponse({"tickets": MongoSerializer.serialize_documents(docs)})
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"list_my_support_tickets error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/support/chat/{ticket_id}")
async def get_support_chat(ticket_id: str, request: Request):
    """Messages of one of the signed-in account's tickets, oldest first (club and support replies)."""
    try:
        current_user = await get_current_user(request)
        ticket = await support_tickets_collection.find_one({"ticket_id": ticket_id})
        role = str(current_user.get("role") or "").lower()
        owned = bool(ticket) and bool(
            _support_owner_ids(current_user) & {str(ticket[k]) for k in ("user_id", "club_id") if ticket.get(k)}
        )
        if not ticket or (role not in {"admin", "supervisor"} and not owned):
            raise HTTPException(status_code=404, detail="Support ticket not found")
        rows = await support_messages_collection.find({"ticket_id": ticket_id}).sort("created_at", 1).to_list(length=500)
        own_ids = _support_owner_ids(current_user)
        messages = []
        for row in rows:
            sender_role = str(row.get("sender_type") or row.get("sender_role") or "").lower()
            messages.append({
                "id": str(row.get("_id")),
                "text": row.get("text") or row.get("content") or "",
                "sender": "me" if str(row.get("sender_id")) in own_ids else "support",
                "sender_role": sender_role,
                "sender_name": row.get("sender_name") or "",
                "created_at": row.get("created_at"),
            })
        return MongoJSONResponse(MongoSerializer.serialize_value({
            "ticket": {k: ticket.get(k) for k in ("ticket_id", "reason", "status", "created_at", "updated_at")},
            "messages": messages,
        }))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"get_support_chat error: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")
# SECTION END: 36. CLUB DASHBOARD (PREACT REBUILD) — PROFILE, GALLERY, SUPPORT

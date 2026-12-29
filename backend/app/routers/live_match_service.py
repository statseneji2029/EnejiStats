"""
live_match_service.py
=====================
One live record per match, written by the DCO stats tracker and read by the
public Livescore and Match Report pages.

    DCO tracker  ──POST /api/dco/{id}/widget/live──►  live_matches  ──► WebSocket /ws/live
                                                          │
    Livescore / Match Report  ◄── GET /api/public/live/matches[/{match_id}] ──┘

It also owns everything that has to happen when a tracked match ends:

* the final score is written to the match, its stats requests and the live record;
* every player named in the submitted lineups gets an appearance record with the
  goals, assists, cards and substitutions the club tracker attributed to them
  (never twice: a player tracked individually keeps only the individual record);
* the two clubs, the lineup players, the supervisor and the admin are notified.

Routes
    GET    /api/dco/assignments/{assignment_id}/tracking-context
    GET    /api/dco/{id}/widget/draft
    POST   /api/dco/{id}/widget/live
    GET    /api/dco/notifications
    PATCH  /api/dco/notifications/read-all
    PATCH  /api/dco/notifications/{notif_id}/read
    DELETE /api/dco/notifications/{notif_id}
    GET    /api/public/live/matches
    GET    /api/public/live/matches/{match_id}
    WS     /ws/live
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import asyncio
import hashlib
import json
import re

from services import positions as _positions
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

router = APIRouter(tags=["Live match"])

_database = None
_ws_manager = None
_logger = None
_serializer = None
get_current_user = None
get_dco_user = None
notifications_collection = None
live_matches = None
_READY = False

LIVE_ROOM = "live:all"
PLAYER_EVENT_KEYS = {"goals", "assists", "cards", "substitutions"}
FINISHED = {"finished", "completed", "complete", "ft", "full_time", "final", "ended"}
LIVE_STATES = {"scheduled", "live", "half_time", "finished"}
SUBMITTED_LINEUPS = {"submitted", "accepted", "published"}
APPROVED = ["approved", "verified", "completed", "published"]
DCO_OWNER_KEYS = ("assigned_dco_id", "assignedDcoId", "assigned_scout_id", "assignedScoutId", "assignee_id",
                  "assigneeId", "dco_id", "dcoId", "data_scout_id", "dataScoutId")


def _setup_dependencies(main_globals: dict) -> None:
    global _database, _ws_manager, _logger, _serializer, get_current_user, get_dco_user
    global notifications_collection, live_matches, _READY
    if _READY:
        return
    _database = main_globals["database"]
    _ws_manager = main_globals.get("ws_manager")
    _logger = main_globals.get("logger")
    _serializer = main_globals.get("MongoSerializer")
    get_current_user = main_globals["get_current_user"]
    get_dco_user = main_globals.get("get_dco_user", get_current_user)
    notifications_collection = main_globals.get("notifications_collection")
    if notifications_collection is None:
        notifications_collection = _database["notifications"]
    live_matches = _database["live_matches"]
    _READY = True


async def ensure_indexes() -> None:
    try:
        await live_matches.create_index("match_id", unique=True)
        await live_matches.create_index([("match_date", 1), ("status", 1)])
        await live_matches.create_index("aliases")
    except Exception as exc:  # an index is an optimisation, never a reason to refuse traffic
        _warn("live_matches indexes were not created: %s", exc)
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: small helpers
# ==============================================================================
def _warn(message: str, *args: Any) -> None:
    if _logger is not None:
        _logger.warning(message, *args)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _int(value: Any, default: int = 0) -> int:
    try:
        number = int(float(value))
    except (TypeError, ValueError, OverflowError):
        return default
    return number if number >= 0 else default


def _norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", _text(value).casefold())


def _safe(value: Any) -> Any:
    """JSON-safe copy (ObjectId → str, datetime → ISO-8601 UTC)."""
    if isinstance(value, dict):
        return {str(k): _safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_safe(v) for v in value]
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        stamp = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return stamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    return value


def _stable_oid(seed: str) -> ObjectId:
    return ObjectId(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:24])


def _dco_identifier(user: dict) -> str:
    for key in ("dco_id", "data_scout_id", "user_id", "_id", "id"):
        if _text((user or {}).get(key)):
            return _text(user[key])
    return ""


def _authorize(user: dict, identifier: str) -> None:
    role = _text((user or {}).get("role")).lower()
    if role == "admin":      # match data is written only by the officer who records it, or an administrator
        return
    owned = {_text((user or {}).get(k)) for k in ("dco_id", "data_scout_id", "user_id", "_id", "id")} - {""}
    if role != "dco" or identifier not in owned:
        raise HTTPException(status_code=403, detail="This record belongs to another account")


def _owner_filter(identifier: str) -> dict:
    return {"$or": [{key: identifier} for key in DCO_OWNER_KEYS]}
# SECTION END: small helpers


# ==============================================================================
# SECTION START: match, assignment and lineup lookups
# ==============================================================================
async def resolve_match(match_id: str) -> Tuple[str, set, dict]:
    """(canonical match id, every id the match is known by, match document or {})."""
    wanted = _text(match_id)
    if not wanted:
        return "", set(), {}
    try:
        from routers import matchday_lineup_routes as lineups
        doc = await lineups._match_lifecycle.find_canonical_match(wanted)
        if doc:
            return lineups._canonical_id(doc), set(await lineups._aliases(doc, wanted)) | {wanted}, doc
    except Exception as exc:
        _warn("Match %s could not be resolved through the lifecycle service: %s", wanted, exc)
    doc = await _database["matches"].find_one({"match_id": wanted}) or {}
    return wanted, {wanted}, doc


async def owned_assignment(dco_id: str, assignment_id: str) -> Tuple[Optional[dict], bool]:
    """The DCO's assignment (materialised record or Match Centre request row)."""
    object_id: Any = ObjectId(assignment_id) if ObjectId.is_valid(assignment_id) else assignment_id
    owner = _owner_filter(dco_id)
    row = await _database["dco_assignments"].find_one(
        {"$and": [{"$or": [{"assignment_id": assignment_id}, {"_id": object_id}]}, owner]})
    if row:
        return row, True
    row = await _database["stats_requests"].find_one({"$and": [{"$or": [
        {"request_id": assignment_id}, {"assignment_id": assignment_id}, {"_id": object_id}]}, owner]})
    return row, False


async def _request_of(row: dict, is_record: bool) -> dict:
    if not is_record:
        return row or {}
    request_id = _text(row.get("stats_request_id") or row.get("request_id"))
    if not request_id:
        return {}
    clauses: List[dict] = [{"request_id": request_id}]
    if ObjectId.is_valid(request_id):
        clauses.append({"_id": ObjectId(request_id)})
    return await _database["stats_requests"].find_one({"$or": clauses}) or {}


def _is_club_work(row: dict, request_doc: dict) -> bool:
    if _text(row.get("player_request_id") or row.get("request_reference_id")):
        return False
    for source in (row, request_doc):
        kind = _text(source.get("entity_type") or source.get("requester_type") or source.get("request_type")).lower()
        if kind in ("club", "match", "team"):
            return True
        if kind == "player":
            return False
    return not _text(row.get("player_id") or request_doc.get("player_id"))


def _lineup_player(item: dict, role: str) -> dict:
    return {
        "player_id": _text(item.get("player_id") or item.get("id")),
        "player_name": _text(item.get("player_name") or item.get("name")) or "Unnamed player",
        "jersey_number": _text(item.get("jersey_number") or item.get("jerseyNumber")),
        # A starter's position is the formation slot the club named them in; a substitute has none yet.
        "position": (_positions.canonical(item.get("match_position") or item.get("position") or item.get("slot_id"))
                     or _text(item.get("position") or item.get("slot_id"))) if role == "starter" else "",
        "registered_position": _positions.code_or_raw(item.get("registered_position")),
        "out_of_position": bool(item.get("out_of_position")),
        "role": role,
    }


async def lineups_for(canonical_id: str, aliases: set) -> Dict[str, dict]:
    """Submitted lineups by side: {home: {club_id, club_name, formation, starters, substitutes}, away: …}."""
    ids = [value for value in (aliases | {canonical_id}) if value]
    rows = await _database["matchday_lineups"].find(
        {"match_id": {"$in": ids}, "status": {"$in": list(SUBMITTED_LINEUPS)}}
    ).sort("updated_at", -1).limit(20).to_list(length=20)
    rows.sort(key=lambda row: row.get("match_id") != canonical_id)
    result: Dict[str, dict] = {}
    for row in rows:
        side = _text(row.get("side")).lower()
        if side not in ("home", "away") or side in result:
            continue
        lineup = row.get("lineup") or {}
        seen: set = set()

        def players(items: Any, role: str) -> List[dict]:
            out = []
            for item in items or []:
                if not isinstance(item, dict):
                    continue
                player = _lineup_player(item, role)
                if not player["player_id"] or player["player_id"] in seen:
                    continue  # a player can be named once per team
                seen.add(player["player_id"])
                out.append(player)
            return out

        starters = players(lineup.get("starters"), "starter")
        result[side] = {
            "side": side,
            "club_id": _text(row.get("club_id")),
            "club_name": _text(row.get("club_name")),
            "formation": _text(row.get("formation") or lineup.get("formation")),
            "captain_id": _text(lineup.get("captain_id")),
            "goalkeeper_id": _text(lineup.get("goalkeeper_id")),
            "revision": _int(row.get("revision"), 1),
            "submitted_at": row.get("submitted_at") or row.get("updated_at"),
            "starters": starters,
            "substitutes": players(lineup.get("substitutes"), "substitute"),
            "complete": len(starters) >= 11,
        }
    return result


def _match_facts(match: dict, request_doc: dict, fallback: Optional[dict] = None) -> dict:
    """Public match identity taken from the match record first, then the request, then the caller."""
    sources = [s for s in (match, request_doc, fallback or {}) if isinstance(s, dict)]

    def pick(*keys: str) -> str:
        for source in sources:
            for key in keys:
                value = source.get(key)
                if isinstance(value, dict):
                    value = value.get("name") or value.get("club_name") or value.get("team_name")
                if _text(value):
                    return _text(value)
        return ""

    return {
        "home_team": pick("home_team", "home_team_name", "home_club_name", "home_club", "homeTeam"),
        "away_team": pick("away_team", "away_team_name", "away_club_name", "away_club", "awayTeam"),
        "home_club_id": pick("home_club_id", "home_team_id", "homeTeamId"),
        "away_club_id": pick("away_club_id", "away_team_id", "awayTeamId"),
        "match_date": pick("match_date", "matchDate", "date")[:10],
        "match_time": pick("match_time", "kickoff_time", "matchTime", "time")[:5],
        "venue": pick("venue_name", "venue", "stadium"),
        "competition": pick("competition", "competition_name", "match_type", "matchType"),
        "category": pick("category", "match_category", "player_level"),
        "country": pick("venue_country", "country"),
    }
# SECTION END: match, assignment and lineup lookups


# ==============================================================================
# SECTION START: public shapes
# ==============================================================================
def _public_event(event: dict, index: int) -> Optional[dict]:
    team = _text(event.get("team") or event.get("club_team") or event.get("team_side")).lower()
    key = _text(event.get("key") or event.get("metric_key") or event.get("metric")).lower()
    if team not in ("home", "away") or not key:
        return None
    period = 2 if _int(event.get("period") or event.get("half"), 1) == 2 else 1
    period_seconds = _int(event.get("periodSeconds", event.get("period_seconds", event.get("elapsed_seconds"))))
    match_seconds = _int(event.get("absoluteMatchTime", event.get("absolute_match_time", event.get(
        "matchTime", event.get("match_time")))), period_seconds + (45 * 60 if period == 2 else 0))
    return {
        "id": _text(event.get("id") or event.get("eventId") or event.get("event_id")) or f"e{index + 1}",
        "team": team,
        "key": key,
        "label": _text(event.get("metricLabel") or event.get("metric_label")) or key.replace("_", " ").title(),
        "type": _text(event.get("type")) or None,
        "type_label": _text(event.get("typeLabel") or event.get("type_label")),
        "outcome": _text(event.get("outcome")) or None,
        "outcome_label": _text(event.get("outcomeLabel") or event.get("outcome_label")),
        "player_id": _text(event.get("player_id") or event.get("playerId")) or None,
        "player_name": _text(event.get("player_name") or event.get("playerName")) or None,
        "player_on_id": _text(event.get("player_on_id") or event.get("playerOnId")) or None,
        "player_on_name": _text(event.get("player_on_name") or event.get("playerOnName")) or None,
        "player_off_id": _text(event.get("player_off_id") or event.get("playerOffId")) or None,
        "player_off_name": _text(event.get("player_off_name") or event.get("playerOffName")) or None,
        "period": period,
        "period_seconds": period_seconds,
        "match_seconds": match_seconds,
        "minute": match_seconds // 60 + 1,
    }


def score_from_events(events: List[dict]) -> Dict[str, int]:
    """Goals are the only source of the score, so a goal can never be counted twice."""
    score = {"home": 0, "away": 0}
    for event in events or []:
        team = _text(event.get("team") or event.get("club_team")).lower()
        key = _text(event.get("key") or event.get("metric_key") or event.get("metric")).lower()
        if key == "goals" and team in score:
            score[team] += 1
    return score


def team_totals(events: List[dict]) -> Dict[str, Dict[str, int]]:
    """Cumulative team counters derived from the event stream (one event = one count)."""
    totals: Dict[str, Dict[str, int]] = {"home": {}, "away": {}}

    def add(team: str, key: str) -> None:
        totals[team][key] = totals[team].get(key, 0) + 1

    for event in events or []:
        team, key = event.get("team"), event.get("key")
        if team not in totals or not key:
            continue
        other = "away" if team == "home" else "home"
        outcome, kind = event.get("outcome") or "", event.get("type") or ""
        add(team, key)
        if key == "passes" and outcome == "successful":
            add(team, "passes_completed")
        if key == "crosses" and outcome == "successful":
            add(team, "crosses_completed")
        if key == "shots":
            if outcome == "on_target":
                add(team, "shots_on_target")
            add(other, "shots_faced")
        if key == "goals":
            add(team, "shots")
            add(team, "shots_on_target")
            add(other, "goals_conceded")
        if key == "tackles" and outcome == "won":
            add(team, "tackles_won")
        if key == "tackles" and outcome == "foul":
            add(team, "fouls_committed")
        if key == "cards":
            # A second yellow is a yellow and a red, the same way each player's sheet counts it.
            if kind in ("yellow", "second_yellow"):
                add(team, "yellow_cards")
            if kind in ("red", "second_yellow"):
                add(team, "red_cards")
    return totals


def player_totals(events: List[dict], lineups: Dict[str, dict], end_seconds: int = 0) -> Dict[str, List[dict]]:
    """Per-player match sheet for both teams, built from the lineups and the player-attributed events."""
    sheets: Dict[str, List[dict]] = {"home": [], "away": []}
    for side in ("home", "away"):
        lineup = lineups.get(side) or {}
        rows: Dict[str, dict] = {}
        for player in (lineup.get("starters") or []) + (lineup.get("substitutes") or []):
            starter = player.get("role") == "starter"
            rows[player["player_id"]] = {
                **player, "started": starter, "on_field": starter, "goals": 0, "assists": 0, "yellow_cards": 0,
                "red_cards": 0, "sub_on_minute": None, "sub_off_minute": None, "sent_off": False,
                "entered_at": 0 if starter else None, "left_at": None,
            }
        for event in sorted((e for e in events or [] if e.get("team") == side), key=lambda e: e.get("match_seconds") or 0):
            key = event.get("key")
            if key == "substitutions":
                off, on = rows.get(event.get("player_off_id") or ""), rows.get(event.get("player_on_id") or "")
                if off:
                    off.update(on_field=False, sub_off_minute=event["minute"], left_at=event["match_seconds"])
                if on:
                    on.update(on_field=True, sub_on_minute=event["minute"], entered_at=event["match_seconds"])
                continue
            row = rows.get(event.get("player_id") or "")
            if not row:
                continue
            if key == "goals":
                row["goals"] += 1
            elif key == "assists":
                row["assists"] += 1
            elif key == "cards":
                kind = event.get("type")
                if kind in ("yellow", "second_yellow"):
                    row["yellow_cards"] += 1
                if kind in ("red", "second_yellow"):
                    row["red_cards"] += 1
                    row.update(sent_off=True, on_field=False, left_at=event["match_seconds"])
        for row in rows.values():
            if row["entered_at"] is None:
                row["minutes"] = 0
            else:
                until = row["left_at"] if row["left_at"] is not None else max(end_seconds, row["entered_at"])
                row["minutes"] = max(0, (until - row["entered_at"]) // 60)
            row["played"] = row["entered_at"] is not None
        sheets[side] = list(rows.values())
    return sheets


def _summary(doc: dict) -> dict:
    """What the Livescore list needs for one match."""
    score = doc.get("score") or {}
    events = doc.get("events") or []
    return {
        "match_id": doc.get("match_id"),
        "home_team": doc.get("home_team") or "", "away_team": doc.get("away_team") or "",
        "home_club_id": doc.get("home_club_id") or "", "away_club_id": doc.get("away_club_id") or "",
        "home_score": _int(score.get("home")), "away_score": _int(score.get("away")),
        "status": doc.get("status") or "scheduled",
        "period": doc.get("period") or 1,
        "elapsed_seconds": _int(doc.get("elapsed_seconds")),
        "running": bool(doc.get("running")),
        "clock_synced_at": doc.get("clock_synced_at"),
        "match_date": doc.get("match_date") or "", "match_time": doc.get("match_time") or "",
        "venue": doc.get("venue") or "", "competition": doc.get("competition") or "",
        "country": doc.get("country") or "", "category": doc.get("category") or "",
        "scorers": [
            {"team": e["team"], "player_name": e.get("player_name") or "", "minute": e["minute"], "type": e.get("type")}
            for e in events if e.get("key") == "goals"
        ],
        "red_cards": {side: sum(1 for e in events if e.get("key") == "cards" and e.get("team") == side
                                and e.get("type") in ("red", "second_yellow")) for side in ("home", "away")},
        "tracked": True,
        "source": doc.get("source") or "club",
        "revision": _int(doc.get("revision")),
        "updated_at": doc.get("updated_at"),
    }


def _detail(doc: dict, lineups: Dict[str, dict]) -> dict:
    events = doc.get("events") or []
    end = _int(doc.get("elapsed_seconds")) + (45 * 60 if doc.get("period") == 2 else 0)
    if doc.get("status") == "finished":
        end = max([end] + [e.get("match_seconds") or 0 for e in events])
    return {
        **_summary(doc),
        "events": events,
        "stats": team_totals(events),
        "possession": doc.get("possession") or {"home": 50, "away": 50},
        "lineups": lineups,
        "players": player_totals(events, lineups, end),
        "finished_at": doc.get("finished_at"),
    }


async def _broadcast(doc: dict, lineups: Optional[Dict[str, dict]] = None) -> None:
    if _ws_manager is None:
        return
    try:
        await _ws_manager.broadcast(json.dumps(_safe({"type": "match_update", "match": _summary(doc)})), LIVE_ROOM)
        room = f"live:{doc.get('match_id')}"
        if _ws_manager.active_connections.get(room):
            if lineups is None:
                lineups = await lineups_for(doc.get("match_id") or "", set(doc.get("aliases") or []))
            await _ws_manager.broadcast(json.dumps(_safe({"type": "match_detail", "match": _detail(doc, lineups)})), room)
    except Exception as exc:
        _warn("Live broadcast failed for %s: %s", doc.get("match_id"), exc)
# SECTION END: public shapes


# ==============================================================================
# SECTION START: notifications
# ==============================================================================
async def notify(user_id: str, user_type: str, title: str, message: str, kind: str, event_key: str,
                 extra: Optional[dict] = None) -> None:
    """One notification per (recipient, event). realtime.py delivers it to the recipient's open dashboard."""
    user_id = _text(user_id)
    if not user_id or notifications_collection is None:
        return
    now = _now()
    record = {
        "user_id": user_id, "unique_id": user_id, "user_type": user_type, "title": title, "message": message,
        "type": kind, "event_key": event_key, "read": False, "created_at": now, **(extra or {}),
    }
    if user_type in ("player", "club", "dco", "supervisor"):
        record[f"{user_type}_id"] = user_id
    try:
        await notifications_collection.update_one(
            {"_id": _stable_oid(f"{user_type}:{user_id}:{event_key}")}, {"$setOnInsert": record}, upsert=True)
    except Exception as exc:
        _warn("Notification %s for %s was not stored: %s", event_key, user_id, exc)


async def _requester_of(request_doc: dict, row: dict) -> Tuple[str, str]:
    """(user id, user type) of whoever asked for this tracking."""
    player_id = _text(row.get("player_id") or request_doc.get("player_id"))
    if _text(row.get("player_request_id")) or (player_id and not _is_club_work(row, request_doc)):
        return player_id, "player"
    club_id = _text(request_doc.get("club_id") or request_doc.get("requested_by") or row.get("club_id"))
    return club_id, "club"


async def notify_assignment_decision(dco: dict, assignment_id: str, accepted: bool, reason: str = "") -> None:
    """Tell the admin and the requester what the DCO decided. Best effort."""
    try:
        dco_id = _dco_identifier(dco)
        row, is_record = await owned_assignment(dco_id, assignment_id)
        if row is None and not accepted:      # a declined request row is released from the DCO
            row = await _database["dco_assignments"].find_one({"assignment_id": assignment_id}) or \
                await _database["stats_requests"].find_one(
                    {"$or": [{"assignment_id": assignment_id}, {"request_id": assignment_id}]})
            is_record = bool(row) and "stats_request_id" in (row or {})
        if not row:
            return
        request_doc = await _request_of(row, is_record)
        facts = _match_facts({}, request_doc, row)
        fixture = f"{facts['home_team'] or 'Home'} vs {facts['away_team'] or 'Away'}" + (
            f" on {facts['match_date']}" if facts["match_date"] else "")
        name = _text(dco.get("full_name") or dco.get("name")) or "The data collection officer"
        subject = _text(row.get("player_name") or request_doc.get("player_name")) if not _is_club_work(row, request_doc) else ""
        about = f"{subject} · {fixture}" if subject else fixture
        extra = {"match_id": _text(row.get("match_id") or request_doc.get("match_id")), "assignment_id": assignment_id}
        key = f"assignment-{'accepted' if accepted else 'declined'}:{assignment_id}:{dco_id}"
        if accepted:
            await notify("admin", "admin", "Assignment Accepted", f"{name} accepted the assignment for {about}.",
                         "assignment_accepted", key, extra)
            # Stats given by a supervisor: the player hears about them when there is something to unlock.
            user_id, user_type = ("", "") if request_doc.get("supervisor_grant") else await _requester_of(request_doc, row)
            await notify(user_id, user_type, "Data Collection Officer Confirmed",
                         f"A data collection officer has accepted your stats tracking for {about}.",
                         "stats_request_dco_confirmed", key, extra)
            await notify(_text(row.get("assigned_supervisor_id")), "supervisor", "Officer Accepted",
                         f"{name} accepted the assignment for {about}.", "assignment_accepted", key, extra)
        else:
            why = f" Reason: {reason.strip()}" if _text(reason) else ""
            await notify("admin", "admin", "Assignment Declined",
                         f"{name} declined the assignment for {about}.{why} Please assign another officer.",
                         "assignment_declined", key, extra)
            await notify(_text(row.get("assigned_supervisor_id")), "supervisor", "Officer Declined",
                         f"{name} declined the assignment for {about}.{why}", "assignment_declined", key, extra)
    except Exception as exc:
        _warn("Assignment decision notification failed for %s: %s", assignment_id, exc)
# SECTION END: notifications


# ==============================================================================
# SECTION START: DCO: tracking context, draft, live push
# ==============================================================================
async def _context_for(dco_id: str, assignment_id: str) -> dict:
    row, is_record = await owned_assignment(dco_id, assignment_id)
    if not row:
        raise HTTPException(status_code=404, detail="Assignment not found or not assigned to you")
    request_doc = await _request_of(row, is_record)
    match_ref = _text(row.get("match_id") or request_doc.get("match_id"))
    canonical, aliases, match = await resolve_match(match_ref)
    return {"row": row, "is_record": is_record, "request": request_doc, "match": match,
            "match_id": canonical or match_ref or assignment_id, "aliases": aliases | {assignment_id},
            "is_club": _is_club_work(row, request_doc)}


def _scheduled_kickoff(ctx: dict) -> Optional[datetime]:
    """The fixture's scheduled kickoff: the match record first (it carries reschedules), then the request, then the assignment."""
    from services.stats_request_alignment import assignment_kickoff
    return assignment_kickoff(ctx.get("match"), ctx.get("request"), ctx.get("row"))


def _kickoff_iso(ctx: dict) -> Optional[str]:
    kickoff = _scheduled_kickoff(ctx)
    return kickoff.isoformat() if kickoff else None


@router.get("/api/dco/assignments/{assignment_id}/tracking-context")
async def tracking_context(assignment_id: str, request: Request):
    """Everything the tracker needs to mount an assignment: the match, both submitted lineups,
    the live record and the players another officer is tracking individually."""
    dco_id = _dco_identifier(await get_dco_user(request))
    ctx = await _context_for(dco_id, assignment_id)
    lineups = await lineups_for(ctx["match_id"], ctx["aliases"])
    live = await live_matches.find_one({"match_id": ctx["match_id"]}) or {}
    ids = [value for value in ctx["aliases"] if value]
    individually: List[str] = []
    rows = await _database["dco_assignments"].find(
        {"match_id": {"$in": ids}, "player_id": {"$nin": [None, ""]},
         "status": {"$nin": ["declined", "Declined", "cancelled", "Cancelled", "rejected", "Rejected"]}}
    ).limit(100).to_list(length=100)
    individually = sorted({_text(r.get("player_id")) for r in rows} - {""})
    facts = _match_facts(ctx["match"], ctx["request"], ctx["row"])
    return JSONResponse(_safe({
        "assignment_id": assignment_id, "match_id": ctx["match_id"],
        "entity_type": "club" if ctx["is_club"] else "player",
        "match": {**facts, "status": _text(ctx["match"].get("status")) or "scheduled"},
        "lineups": lineups,
        "lineups_complete": {side: bool((lineups.get(side) or {}).get("complete")) for side in ("home", "away")},
        "individually_tracked_player_ids": individually,
        "live": _detail(live, lineups) if live else None,
        "kickoff_at": _kickoff_iso(ctx),
    }))


@router.get("/api/dco/{id}/widget/draft")
async def widget_draft(id: str, request: Request, assignment_id: str = "", match_id: str = ""):
    """The DCO's last autosaved tracker state for an assignment, so a reload never loses a match."""
    _authorize(await get_current_user(request), id)
    query: Dict[str, Any] = {"dco_id": id}
    if _text(assignment_id):
        query["$or"] = [{"assignment_id": assignment_id}, {"assignment_ids": assignment_id}]
    elif _text(match_id):
        query["match_id"] = match_id
    else:
        raise HTTPException(status_code=422, detail="assignment_id or match_id is required")
    rows = await _database["stat_drafts"].find(query).sort("updated_at", -1).limit(1).to_list(length=1)
    if not rows:
        return JSONResponse({"draft": None})
    draft = rows[0]
    players = await _database["stat_draft_players"].find({"draft_id": draft["_id"]}).sort("player_order", 1).to_list(length=10)
    events = await _database["stat_draft_events"].find(
        {"draft_id": draft["_id"], "draft_player_id": {"$exists": True}}).sort("event_order", 1).to_list(length=20000)
    by_player: Dict[str, List[dict]] = {}
    for event in events:
        by_player.setdefault(str(event.get("draft_player_id")), []).append(event)
    for player in players:
        player["events"] = by_player.get(str(player.get("_id")), [])
    return JSONResponse(_safe({"draft": {
        "id": draft["_id"], "assignment_id": draft.get("assignment_id"), "assignment_ids": draft.get("assignment_ids") or [],
        "match_id": draft.get("match_id"), "match": draft.get("match") or {}, "entity_type": draft.get("entity_type"),
        "club_tracking": draft.get("club_tracking"), "players": players, "updated_at": draft.get("updated_at"),
    }}))


@router.post("/api/dco/{id}/widget/live")
async def push_live(id: str, request: Request):
    """Publish the tracker's current match state to Livescore and Match Report viewers."""
    _authorize(await get_current_user(request), id)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=422, detail="A JSON body is required")
    if not isinstance(body, dict):
        raise HTTPException(status_code=422, detail="A JSON object is required")
    assignment_id = _text(body.get("assignmentId") or body.get("assignment_id"))
    if not assignment_id:
        raise HTTPException(status_code=422, detail="assignmentId is required")
    ctx = await _context_for(id, assignment_id)
    status = _text(body.get("status")).lower() or "live"
    if status not in LIVE_STATES:
        raise HTTPException(status_code=422, detail="status must be scheduled, live, half_time or finished")
    # The match clock cannot run before the scheduled kickoff, whatever the phone's own clock says.
    from services.stats_request_alignment import kickoff_reached
    if status != "scheduled" and not kickoff_reached(_scheduled_kickoff(ctx), _now()):
        raise HTTPException(status_code=409, detail="This match has not reached its scheduled kickoff time. "
                                                    "The match clock can be started at kickoff.")
    source = "club" if ctx["is_club"] else "player"
    existing = await live_matches.find_one({"match_id": ctx["match_id"]}) or {}
    if existing.get("status") == "finished" and existing.get("final"):
        return JSONResponse(_safe({"success": True, "ignored": "match_already_final", "match": _summary(existing)}))
    if source == "player" and existing.get("source") == "club":
        # The officer tracking the whole match owns the scoreboard; a player tracker never overwrites it.
        return JSONResponse(_safe({"success": True, "ignored": "club_tracker_is_authoritative", "match": _summary(existing)}))

    raw_events = body.get("events") if isinstance(body.get("events"), list) else []
    if len(raw_events) > 10000:
        raise HTTPException(status_code=422, detail="Too many events")
    events, seen = [], set()
    for index, raw in enumerate(raw_events):
        event = _public_event(raw, index) if isinstance(raw, dict) else None
        if event and event["id"] not in seen:      # a repeated event id is one event
            seen.add(event["id"])
            events.append(event)
    events.sort(key=lambda e: (e["match_seconds"], e["id"]))
    if source == "player":      # locked statistics never appear on Livescore; the score still does
        from services import supervisor_stats_grants
        events = await supervisor_stats_grants.without_held(events, ctx["match_id"])
    raw_score = body.get("score") if isinstance(body.get("score"), dict) else {}
    score = score_from_events(events) if source == "club" else {
        "home": _int(raw_score.get("home")), "away": _int(raw_score.get("away"))}
    possession = body.get("possession") if isinstance(body.get("possession"), dict) else {}
    home_share = min(100, _int(possession.get("home"), 50))
    facts = _match_facts(ctx["match"], ctx["request"], {
        "home_team": body.get("homeTeam"), "away_team": body.get("awayTeam"), **ctx["row"]})
    now = _now()
    doc = {
        **facts,
        "match_id": ctx["match_id"], "aliases": sorted(v for v in ctx["aliases"] if v),
        "status": status, "source": source,
        "period": 2 if _int(body.get("period"), 1) == 2 else 1,
        "elapsed_seconds": _int(body.get("elapsedSeconds", body.get("elapsed_seconds"))),
        "running": bool(body.get("running")) and status == "live",
        "clock_synced_at": now,
        "score": score, "events": events,
        "possession": {"home": home_share, "away": 100 - home_share},
        "dco_id": id, "assignment_id": assignment_id,
        "updated_at": now,
    }
    if status == "finished":
        doc["finished_at"] = existing.get("finished_at") or now
    saved = await live_matches.find_one_and_update(
        {"match_id": ctx["match_id"]},
        {"$set": doc, "$inc": {"revision": 1}, "$setOnInsert": {"created_at": now}},
        upsert=True, return_document=True)
    saved = saved or {**doc, "revision": _int(existing.get("revision")) + 1}
    # The moment a match kicks off, the request and match show as in progress everywhere.
    if status in ("live", "half_time") and existing.get("status") not in ("live", "half_time"):
        await _mark_in_progress(ctx)
    if status == "finished" and source == "player":
        await _record_player_tracked_result(ctx, score)
    await _broadcast(saved)
    return JSONResponse(_safe({"success": True, "match": _summary(saved)}))


async def _record_player_tracked_result(ctx: dict, score: Dict[str, int]) -> None:
    """Full time of a match followed only through player tracking: the officer's scoreboard is the result,
    unless a club tracker has already recorded one (that result is never overwritten)."""
    try:
        ids = sorted(v for v in ctx["aliases"] | {ctx["match_id"]} if v)
        now = _now()
        result = "home_win" if score["home"] > score["away"] else "away_win" if score["away"] > score["home"] else "draw"
        if ctx["match"].get("_id") is not None:
            await _database["matches"].update_one(
                {"_id": ctx["match"]["_id"], "result_submission_id": {"$exists": False}},
                {"$set": {"home_score": score["home"], "away_score": score["away"],
                          "score": {"home": score["home"], "away": score["away"]},
                          "result": result, "result_recorded_at": now, "updated_at": now}})
        await _database["stats_requests"].update_many(
            {"match_id": {"$in": ids}, "result_submission_id": {"$exists": False}},
            {"$set": {"home_score": score["home"], "away_score": score["away"], "match_result": result,
                      "result_recorded_at": now}})
        await _database["dco_assignments"].update_many(
            {"match_id": {"$in": ids}}, {"$set": {"home_score": score["home"], "away_score": score["away"]}})
    except Exception as exc:
        _warn("Result of player-tracked match %s was not recorded: %s", ctx.get("match_id"), exc)


async def _mark_in_progress(ctx: dict) -> None:
    try:
        if ctx["match"].get("_id") is not None:
            await _database["matches"].update_one(
                {"_id": ctx["match"]["_id"], "tracking_status": {"$nin": ["completed"]}},
                {"$set": {"tracking_status": "in_progress", "live_started_at": _now()}})
        facts = _match_facts(ctx["match"], ctx["request"], ctx["row"])
        fixture = f"{facts['home_team'] or 'Home'} vs {facts['away_team'] or 'Away'}"
        extra = {"match_id": ctx["match_id"], "action_url": f"/match-report?match_id={ctx['match_id']}"}
        for club_id in {facts["home_club_id"], facts["away_club_id"]} - {""}:
            await notify(club_id, "club", "Match Is Live", f"{fixture} has kicked off. Follow it live on Livescore.",
                         "match_live", f"match-live:{ctx['match_id']}", extra)
        supervisor_id = _text(ctx["row"].get("assigned_supervisor_id") or ctx["request"].get("assigned_supervisor_id"))
        await notify(supervisor_id, "supervisor", "Tracking Started",
                     f"Live tracking of {fixture} has started.", "match_live", f"match-live:{ctx['match_id']}",
                     {"match_id": ctx["match_id"]})
    except Exception as exc:
        _warn("Could not mark match %s as in progress: %s", ctx.get("match_id"), exc)
# SECTION END: DCO: tracking context, draft, live push


# ==============================================================================
# SECTION START: roster validation used by the submit route
# ==============================================================================
async def validate_roster(club_tracking: Optional[dict], match_id: str) -> None:
    """Player-attributed club events must name players from the submitted lineups, in a possible order."""
    events = (club_tracking or {}).get("events") or []
    attributed = [e for e in events if _text(e.get("metric_key")).lower() in PLAYER_EVENT_KEYS]
    if not attributed:
        return
    canonical, aliases, _match = await resolve_match(match_id)
    lineups = await lineups_for(canonical or match_id, aliases | {match_id})
    field = {side: {p["player_id"] for p in (lineups.get(side) or {}).get("starters", [])} for side in ("home", "away")}
    bench = {side: {p["player_id"] for p in (lineups.get(side) or {}).get("substitutes", [])} for side in ("home", "away")}
    gone: Dict[str, set] = {"home": set(), "away": set()}

    def when(e: dict) -> int:
        return _int(e.get("absolute_match_time", e.get("match_time")))

    for index, event in sorted(enumerate(events), key=lambda item: (when(item[1]), item[0])):
        key = _text(event.get("metric_key")).lower()
        if key not in PLAYER_EVENT_KEYS:
            continue
        side = _text(event.get("team")).lower()
        if side not in field:
            raise ValueError(f"clubTracking.events[{index}] has an invalid team side")
        label = f"clubTracking.events[{index}]"
        if side not in lineups:
            # No lineup from this club: its goals, assists and cards count for the team only.
            if key == "substitutions" or _text(event.get("player_id")):
                raise ValueError(f"{label}: the {side} team has not submitted a matchday lineup, "
                                 f"so its {key} cannot be attributed to a player")
            continue
        if key != "substitutions" and not _text(event.get("player_id")):
            raise ValueError(f"{label}: select the {side} player for this {key.rstrip('s')}")
        if key == "substitutions":
            outgoing, incoming = _text(event.get("player_off_id")), _text(event.get("player_on_id"))
            if outgoing not in field[side]:
                raise ValueError(f"{label}: the outgoing player is not on the field")
            if incoming not in bench[side]:
                raise ValueError(f"{label}: the incoming player is not an available substitute")
            field[side].discard(outgoing)
            gone[side].add(outgoing)          # a replaced player cannot come back on
            bench[side].discard(incoming)
            field[side].add(incoming)
            continue
        player_id = _text(event.get("player_id"))
        if key == "cards":
            if player_id not in field[side] | bench[side]:
                raise ValueError(f"{label}: the carded player is not in the {side} matchday squad")
            if _text(event.get("type")).lower() in ("red", "second_yellow"):
                field[side].discard(player_id)
                gone[side].add(player_id)
            continue
        if player_id not in field[side]:
            raise ValueError(f"{label}: the player was not on the field for the {side} team at that time")
# SECTION END: roster validation used by the submit route


# ==============================================================================
# SECTION START: final whistle
# ==============================================================================
def _derived_events(player: dict, events: List[dict], match_id: str) -> List[dict]:
    """A lineup player's goals, assists, cards and substitution as player-tracker events."""
    pid, out = player["player_id"], []
    for event in events:
        key = event["key"]
        metric = value = None
        contributions: Dict[str, int] = {}
        if key == "goals" and event.get("player_id") == pid:
            kind = event.get("type") or "shot"
            metric, value = "goals", kind if kind in ("header", "shot", "penalty") else "open_play"
            contributions = {"shots": 1, "shots_on_target": 1, **({"penalty_goals": 1} if kind == "penalty" else {})}
        elif key == "assists" and event.get("player_id") == pid:
            metric, value, contributions = "assists", event.get("type") or "open_play", {"chances_created": 1}
        elif key == "cards" and event.get("player_id") == pid:
            kind = event.get("type") or "yellow"
            metric, value = "cards", kind
            contributions = {**({"yellow_cards": 1} if kind in ("yellow", "second_yellow") else {}),
                             **({"red_cards": 1} if kind in ("red", "second_yellow") else {})}
        elif key == "substitutions" and pid in (event.get("player_on_id"), event.get("player_off_id")):
            metric, value = "substitution", "on" if event.get("player_on_id") == pid else "off"
        if not metric:
            continue
        event_id = f"club:{event['id']}:{pid}:{metric}"
        out.append({
            "event_id": event_id, "client_event_id": event_id, "event_type": metric.rstrip("s") if metric != "substitution" else metric,
            "metric": metric, "outcome": "success", "outcome_detail": None, "value_type": value, "sub_key": value,
            "player_id": pid, "match_id": match_id, "position": player.get("position") or player.get("registered_position") or "",
            "period": event["period"], "elapsed_seconds": event["period_seconds"], "multiplier": 1,
            "recorded_at": None, "heatmap_required": False, "heatmap_recorded": False, "attributes": {},
            "derived_contributions": contributions, "status": "accepted", "team_side": event["team"],
            "source_club_event_id": event["id"], "derived_from_club": True,
        })
    return out


async def _credit_lineup_players(record: dict, events: List[dict], lineups: Dict[str, dict], match_id: str,
                                 aliases: set, facts: dict, end_seconds: int) -> List[str]:
    """Give every lineup player who took part one appearance record under the club submission.

    Never twice: records derived for this match are replaced as a set, and a player who has an
    individual tracker submission for this match keeps only that one."""
    players_col, events_col = _database["stat_submission_players"], _database["stat_events"]
    ids = [value for value in aliases | {match_id} if value]
    old = await players_col.find({"derived_from_club": True, "derived_match_id": {"$in": ids}}).to_list(length=500)
    if old:
        old_ids = [row["_id"] for row in old]
        await events_col.delete_many({"submission_player_id": {"$in": old_ids}})
        await players_col.delete_many({"_id": {"$in": old_ids}})

    own = await _database["stat_submissions"].find(
        {"$and": [{"$or": [{"match_id": {"$in": ids}}, {"match.match_id": {"$in": ids}}, {"assignment_ids": {"$in": ids}}]},
                  {"entity_type": {"$ne": "club"}}, {"tracking_type": {"$nin": ["club", "reason"]}},
                  {"status": {"$nin": ["rejected", "Rejected"]}}]}, {"_id": 1}).to_list(length=500)
    tracked: set = set()
    if own:
        # A record the player still has to pay for does not replace the whole-match one.
        rows = await players_col.find({"submission_id": {"$in": [s["_id"] for s in own]}, "payment_hold": {"$ne": True}}, {"player_id": 1}).to_list(length=2000)
        tracked = {_text(r.get("player_id")) for r in rows}

    sheets = player_totals(events, lineups, end_seconds)
    player_rows, event_rows, credited = [], [], []
    for side in ("home", "away"):
        for sheet in sheets[side]:
            pid = sheet["player_id"]
            if not sheet["played"] and not (sheet["yellow_cards"] or sheet["red_cards"]):
                continue                      # an unused substitute has no appearance
            if pid in tracked:
                continue                      # individually tracked: that record is the single source of truth
            derived = _derived_events(sheet, [e for e in events if e["team"] == side], match_id)
            row_id = ObjectId()
            entered = sheet["entered_at"] or 0
            left = sheet["left_at"] if sheet["left_at"] is not None else max(end_seconds, entered)
            first_half = max(0, min(left, 45 * 60) - min(entered, 45 * 60)) if sheet["played"] else 0
            second_half = max(0, left - max(entered, 45 * 60)) if sheet["played"] else 0
            jersey = sheet.get("jersey_number") or ""
            player_rows.append({
                "_id": row_id, "submission_id": record["_id"], "player_id": pid, "assignment_id": None,
                "player_name": sheet["player_name"], "team_id": (lineups.get(side) or {}).get("club_id") or None,
                "team_side": side, "team_name": facts["home_team"] if side == "home" else facts["away_team"],
                "home_team": facts["home_team"], "away_team": facts["away_team"],
                "club": (lineups.get(side) or {}).get("club_name") or (facts["home_team"] if side == "home" else facts["away_team"]),
                # Starters: the lineup slot. Substitutes who came on: their registered position, the
                # only one known when the whole match is tracked from the team sheet.
                "position": sheet.get("position") or sheet.get("registered_position") or "",
                "main_position": sheet.get("position") or sheet.get("registered_position") or "",
                "start_position": sheet.get("position") or sheet.get("registered_position") or "",
                "position_display": sheet.get("position") or sheet.get("registered_position") or "",
                "registered_position": sheet.get("registered_position") or "",
                "lineup_role": "starter" if sheet["started"] else "substitute",
                "position_source": "lineup" if sheet.get("position") else "profile",
                "position_changed": False,
                "position_options": [sheet.get("position") or sheet.get("registered_position") or ""],
                "jersey_number": int(jersey) if str(jersey).isdigit() else None,
                "status": "starting" if sheet["started"] else "subbed_in",
                "heatmap_required": False, "player_order": len(player_rows),
                "participation_seconds_by_period": [first_half, second_half],
                "performance_score": 0.0,
                "derived_from_club": True, "derived_match_id": match_id, "created_at": _now(),
            })
            event_rows.extend({"_id": ObjectId(), "submission_id": record["_id"], "submission_player_id": row_id,
                               "event_order": index, **event} for index, event in enumerate(derived))
            credited.append(pid)
    if player_rows:
        await players_col.insert_many(player_rows)
    if event_rows:
        await events_col.insert_many(event_rows)
    return credited


async def _drop_derived_for(player_ids: List[str], ids: List[str]) -> None:
    """An individual submission arrived: the club-derived copy of those players' match is removed."""
    wanted = [pid for pid in player_ids if pid]
    if not wanted or not ids:
        return
    players_col = _database["stat_submission_players"]
    rows = await players_col.find(
        {"derived_from_club": True, "derived_match_id": {"$in": ids}, "player_id": {"$in": wanted}}).to_list(length=200)
    if rows:
        row_ids = [row["_id"] for row in rows]
        await _database["stat_events"].delete_many({"submission_player_id": {"$in": row_ids}})
        await players_col.delete_many({"_id": {"$in": row_ids}})


async def on_final_submission(record: dict, dco_id: str) -> None:
    """Called by the tracker's submit route after a submission is stored. Never raises."""
    try:
        await _finalise(record, dco_id)
    except Exception as exc:
        if _logger is not None:
            _logger.exception("Post-submission sync failed for submission %s: %s", record.get("_id"), exc)


async def _finalise(record: dict, dco_id: str) -> None:
    tracking_type = _text(record.get("tracking_type")).lower()
    match = record.get("match") or {}
    assignment_ids = [a for a in (record.get("assignment_ids") or []) if a]
    match_ref = _text(record.get("match_id") or match.get("match_id"))
    row = request_doc = None
    for assignment_id in assignment_ids:
        row, is_record = await owned_assignment(dco_id, assignment_id)
        if row:
            request_doc = await _request_of(row, is_record)
            match_ref = _text(row.get("match_id") or request_doc.get("match_id")) or match_ref
            break
    canonical, aliases, match_doc = await resolve_match(match_ref)
    match_id = canonical or match_ref
    ids = sorted({v for v in aliases | {match_id, match_ref} if v})
    facts = _match_facts(match_doc, request_doc or {}, {**(row or {}), **match})
    fixture = f"{facts['home_team'] or 'Home'} vs {facts['away_team'] or 'Away'}"
    waiting = _text(record.get("status")) == "pending_approval"
    extra = {"match_id": match_id, "submission_id": str(record.get("_id")),
             "action_url": f"/match-report?match_id={match_id}"}

    if tracking_type == "reason":
        subject = _text(record.get("player_name")) or "the assigned player"
        await notify("admin", "admin", "Player Not Tracked",
                     f"{subject} was not tracked in {fixture}: {record.get('reason') or 'no reason given'}.",
                     "stats_not_tracked", f"not-tracked:{record.get('_id')}", extra)
        if _text(record.get("supervisor_id")):
            await notify(record["supervisor_id"], "supervisor", "Submission Awaiting Approval",
                         f"A \"not tracked\" report for {subject} in {fixture} is waiting for your review.",
                         "submission_pending", f"submission-pending:{record.get('_id')}", extra)
        return

    if tracking_type != "club":
        player_ids = [_text(p.get("player_id")) for p in record.get("players") or [] if not p.get("payment_hold")]
        await _drop_derived_for(player_ids, ids)
        from services import supervisor_stats_grants
        await supervisor_stats_grants.on_submitted(record)
        names = ", ".join(_text(p.get("player_name")) for p in record.get("players") or [] if _text(p.get("player_name")))
        await notify("admin", "admin", "Player Stats Submitted",
                     f"Stats for {names or 'the assigned player(s)'} in {fixture} were submitted"
                     f"{' and await supervisor approval' if waiting else ''}.",
                     "stats_submitted", f"stats-submitted:{record.get('_id')}", extra)
        if waiting and _text(record.get("supervisor_id")):
            await notify(record["supervisor_id"], "supervisor", "Submission Awaiting Approval",
                         f"Player stats for {fixture} are waiting for your review.",
                         "submission_pending", f"submission-pending:{record.get('_id')}", extra)
        if not waiting:
            for player in [p for p in record.get("players") or [] if not p.get("payment_hold")]:
                await notify(_text(player.get("player_id")), "player", "Your Match Stats Are Ready",
                             f"Your statistics for {fixture} have been recorded. Open your Stats page to see them.",
                             "stats_completed", f"stats-completed:{record.get('_id')}:{player.get('player_id')}", extra)
        return

    # ── club match: final whistle ──
    tracking = record.get("club_tracking") or {}
    events = [e for e in (_public_event(raw, i) for i, raw in enumerate(tracking.get("events") or [])) if e]
    events.sort(key=lambda e: (e["match_seconds"], e["id"]))
    score = score_from_events(events)
    now = _now()
    end_seconds = max([0] + [e["match_seconds"] for e in events]
                      + [_int(match.get("elapsed_seconds")) + (45 * 60 if _int(match.get("period"), 1) == 2 else 0)])
    possession = tracking.get("possession") if isinstance(tracking.get("possession"), dict) else {}
    home_share = min(100, _int(possession.get("home"), 50))
    lineups = await lineups_for(match_id, set(ids))

    # 1. The stored submission carries the event-derived score (the club and admin pages read it from here).
    await _database["stat_submissions"].update_one({"_id": record["_id"]}, {"$set": {
        "match.home_score": score["home"], "match.away_score": score["away"],
        "home_score": score["home"], "away_score": score["away"],
        "match.match_id": match_id, "match_id": match_id, "match.status": "completed",
        "club_tracking.lineups": {side: {"club_id": data.get("club_id"), "club_name": data.get("club_name"),
                                         "formation": data.get("formation"), "starters": data.get("starters"),
                                         "substitutes": data.get("substitutes")} for side, data in lineups.items()},
    }})

    # 2. Live record → full time.
    live_doc = {
        **facts, "match_id": match_id, "aliases": ids, "status": "finished", "source": "club", "final": True,
        "period": 2 if _int(match.get("period"), 1) == 2 else 1,
        "elapsed_seconds": _int(match.get("elapsed_seconds")), "running": False, "clock_synced_at": now,
        "score": score, "events": events, "possession": {"home": home_share, "away": 100 - home_share},
        "dco_id": dco_id, "submission_id": record["_id"], "submission_status": record.get("status"),
        "finished_at": now, "updated_at": now,
    }
    saved = await live_matches.find_one_and_update(
        {"match_id": match_id}, {"$set": live_doc, "$inc": {"revision": 1}, "$setOnInsert": {"created_at": now}},
        upsert=True, return_document=True) or live_doc

    # 3. The match and every stats request of the match carry the final score.
    result = {"home_score": score["home"], "away_score": score["away"],
              "score": {"home": score["home"], "away": score["away"]},
              "result": "home_win" if score["home"] > score["away"] else "away_win" if score["away"] > score["home"] else "draw",
              "result_recorded_at": now, "result_submission_id": record["_id"]}
    if match_doc.get("_id") is not None:
        await _database["matches"].update_one({"_id": match_doc["_id"]}, {"$set": {
            **result, "tracking_status": "pending_approval" if waiting else "completed",
            "status": "completed", "updated_at": now}})
    await _database["stats_requests"].update_many({"match_id": {"$in": ids}}, {"$set": {
        "home_score": score["home"], "away_score": score["away"], "match_result": result["result"],
        "result_recorded_at": now}})
    await _database["dco_assignments"].update_many({"match_id": {"$in": ids}}, {"$set": {
        "home_score": score["home"], "away_score": score["away"]}})

    # 4. Lineup players get their appearance (goals, assists, cards, minutes) exactly once.
    credited: List[str] = []
    try:
        credited = await _credit_lineup_players(record, events, lineups, match_id, set(ids), facts, end_seconds)
    except Exception as exc:
        if _logger is not None:
            _logger.exception("Lineup players of match %s were not credited: %s", match_id, exc)

    await _broadcast(saved, lineups)

    # 5. Notifications.
    line = f"{facts['home_team'] or 'Home'} {score['home']}–{score['away']} {facts['away_team'] or 'Away'}"
    suffix = " The result is awaiting supervisor approval." if waiting else ""
    club_ids = {facts["home_club_id"], facts["away_club_id"]} | {(lineups.get(s) or {}).get("club_id", "") for s in ("home", "away")}
    for club_id in club_ids - {""}:
        await notify(club_id, "club", "Full Time — Match Report Ready",
                     f"{line}. The match statistics have been recorded and your Stats page is updated.{suffix}",
                     "match_result", f"match-result:{match_id}", extra)
    for pid in credited:
        await notify(pid, "player", "Full Time — Your Match Is Recorded",
                     f"{line}. Your appearance, goals, assists and cards from this match are on your Stats page.{suffix}",
                     "match_result", f"match-result:{match_id}:{pid}", extra)
    await notify("admin", "admin", "Match Result Submitted",
                 f"{line} was submitted by the data collection officer.{suffix}", "match_result",
                 f"match-result-admin:{record.get('_id')}", extra)
    if waiting and _text(record.get("supervisor_id")):
        await notify(record["supervisor_id"], "supervisor", "Submission Awaiting Approval",
                     f"The club match statistics for {line} are waiting for your review.",
                     "submission_pending", f"submission-pending:{record.get('_id')}", extra)
# SECTION END: final whistle


# ==============================================================================
# SECTION START: DCO notifications
# ==============================================================================
def _dco_notification_query(user: dict) -> dict:
    ids = sorted({_text((user or {}).get(k)) for k in ("dco_id", "data_scout_id", "user_id", "_id")} - {""})
    return {"$and": [{"$or": [{"user_id": {"$in": ids}}, {"dco_id": {"$in": ids}}, {"unique_id": {"$in": ids}}]},
                     {"user_type": {"$in": ["dco", "data_collection_officer", None]}}]}


@router.get("/api/dco/notifications")
async def dco_notifications(request: Request, limit: int = 100):
    user = await get_dco_user(request)
    rows = await notifications_collection.find(_dco_notification_query(user)).sort(
        "created_at", -1).limit(max(1, min(limit, 200))).to_list(length=200)
    return JSONResponse(_safe({"notifications": rows, "unread": sum(1 for r in rows if not r.get("read"))}))


@router.patch("/api/dco/notifications/read-all")
async def dco_notifications_read_all(request: Request):
    user = await get_dco_user(request)
    result = await notifications_collection.update_many(
        {"$and": [_dco_notification_query(user), {"read": {"$ne": True}}]}, {"$set": {"read": True, "read_at": _now()}})
    return JSONResponse({"success": True, "updated": result.modified_count})


def _notification_id(notif_id: str) -> ObjectId:
    if not ObjectId.is_valid(notif_id):
        raise HTTPException(status_code=404, detail="Notification not found")
    return ObjectId(notif_id)


@router.patch("/api/dco/notifications/{notif_id}/read")
async def dco_notification_read(notif_id: str, request: Request):
    user = await get_dco_user(request)
    result = await notifications_collection.update_one(
        {"$and": [{"_id": _notification_id(notif_id)}, _dco_notification_query(user)]},
        {"$set": {"read": True, "read_at": _now()}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Notification not found")
    return JSONResponse({"success": True})


@router.delete("/api/dco/notifications/{notif_id}")
async def dco_notification_delete(notif_id: str, request: Request):
    user = await get_dco_user(request)
    result = await notifications_collection.delete_one(
        {"$and": [{"_id": _notification_id(notif_id)}, _dco_notification_query(user)]})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Notification not found")
    return JSONResponse({"success": True})
# SECTION END: DCO notifications


# ==============================================================================
# SECTION START: public: livescore list, match report, websocket
# ==============================================================================
async def _legacy_json(call) -> dict:
    """Run one of the older public endpoints and return its JSON body ({} on any failure)."""
    try:
        response = await call
        return json.loads(bytes(response.body).decode("utf-8"))
    except Exception as exc:
        _warn("Public match feed fallback failed: %s", exc)
        return {}


def _legacy_row(row: dict) -> dict:
    status = _text(row.get("status")).lower()
    return {
        "match_id": _text(row.get("match_id") or row.get("request_id")),
        "home_team": _text(row.get("home_team")), "away_team": _text(row.get("away_team")),
        "home_club_id": "", "away_club_id": "",
        "home_score": row.get("home_score"), "away_score": row.get("away_score"),
        "status": "finished" if status in FINISHED else "live" if status == "live" else "scheduled",
        "period": 1, "elapsed_seconds": 0, "running": False, "clock_synced_at": None,
        "match_date": _text(row.get("match_date"))[:10], "match_time": _text(row.get("match_time"))[:5],
        "venue": _text(row.get("venue")), "competition": _text(row.get("competition")),
        "country": _text(row.get("country")), "category": "", "scorers": [],
        "red_cards": {"home": 0, "away": 0}, "tracked": False, "source": "", "revision": 0, "updated_at": None,
    }


async def public_matches(date: str = "") -> List[dict]:
    day = _text(date)[:10]
    rows: Dict[str, dict] = {}
    try:
        from routers import visitor_public_routes as public
        legacy = await _legacy_json(public.get_public_assigned_livescore_matches(date_value=day))
    except Exception:
        legacy = {}
    for raw in legacy.get("matches") or []:
        row = _legacy_row(raw)
        if row["match_id"] and (not day or not row["match_date"] or row["match_date"] == day):
            rows[row["match_id"]] = row
    # Matches scheduled in the Match Centre for that day, even before any officer is assigned.
    if day:
        for match in await _database["matches"].find({"match_date": {"$regex": f"^{re.escape(day)}"}}).limit(500).to_list(length=500):
            if _text(match.get("status")).lower() in ("cancelled", "canceled"):
                continue
            match_id = _text(match.get("match_id") or match.get("_id"))
            facts = _match_facts(match, {})
            if not match_id or not facts["home_team"] or not facts["away_team"] or match_id in rows:
                continue
            finished = match.get("home_score") is not None and match.get("away_score") is not None
            rows[match_id] = {**_legacy_row({**facts, "match_id": match_id, "home_score": match.get("home_score"),
                                             "away_score": match.get("away_score"),
                                             "status": "finished" if finished else "scheduled"}),
                              "home_club_id": facts["home_club_id"], "away_club_id": facts["away_club_id"]}
    live_query: Dict[str, Any] = {"$or": [{"match_date": day}, {"status": {"$in": ["live", "half_time"]}}]} if day else {}
    for doc in await live_matches.find(live_query).sort("updated_at", -1).limit(500).to_list(length=500):
        summary = _summary(doc)
        pair = (_norm(summary["home_team"]), _norm(summary["away_team"]), summary["match_date"])
        for key in [k for k, row in rows.items() if k in set(doc.get("aliases") or []) | {doc["match_id"]}
                    or (_norm(row["home_team"]), _norm(row["away_team"]), row["match_date"]) == pair]:
            rows.pop(key, None)                 # the tracked record replaces every older row of the same match
        rows[doc["match_id"]] = summary
    order = {"live": 0, "half_time": 0, "scheduled": 1, "finished": 2}
    return sorted(rows.values(), key=lambda r: (order.get(r["status"], 3), r["match_date"], r["match_time"], r["home_team"].casefold()))


@router.get("/api/public/live/matches")
async def public_live_matches(date: str = ""):
    matches = await public_matches(date)
    return JSONResponse(_safe({"matches": matches, "total": len(matches), "date": _text(date)[:10], "server_time": _now()}))


async def _head_to_head(home: str, away: str, exclude: str) -> List[dict]:
    if not home or not away:
        return []
    names = {_norm(home), _norm(away)}
    rows = await live_matches.find({"status": "finished", "match_id": {"$ne": exclude}}).sort("match_date", -1).limit(400).to_list(length=400)
    return [{"match_id": r["match_id"], "match_date": r.get("match_date") or "", "home_team": r.get("home_team") or "",
             "away_team": r.get("away_team") or "", "home_score": _int((r.get("score") or {}).get("home")),
             "away_score": _int((r.get("score") or {}).get("away")), "competition": r.get("competition") or ""}
            for r in rows if {_norm(r.get("home_team")), _norm(r.get("away_team"))} == names][:10]


async def public_match(match_id: str, request: Optional[Request] = None, home: str = "", away: str = "", date: str = "") -> dict:
    canonical, aliases, match_doc = await resolve_match(match_id)
    ids = [v for v in aliases | {canonical, match_id} if v]
    doc = await live_matches.find_one({"$or": [{"match_id": {"$in": ids}}, {"aliases": {"$in": ids}}]})
    lineups = await lineups_for(canonical or match_id, set(ids))
    if doc:
        detail = _detail(doc, lineups)
    else:
        # Not tracked live (yet): fall back to the stored request / submission snapshot.
        facts = _match_facts(match_doc, {}, {"home_team": home, "away_team": away, "match_date": date})
        legacy: dict = {}
        if request is not None:
            try:
                from routers import visitor_public_routes as public
                legacy = await _legacy_json(public.get_public_match_report(
                    request, match_id, home=facts["home_team"], away=facts["away_team"], date_value=facts["match_date"]))
            except Exception:
                legacy = {}
        old = legacy.get("match") if isinstance(legacy.get("match"), dict) else {}
        events = [e for e in (_public_event(raw, i) for i, raw in enumerate(legacy.get("events") or [])
                              if isinstance(raw, dict) and raw.get("key") != "possession") if e]
        available = bool(legacy.get("available"))
        if not facts["home_team"] and not old.get("home_team") and not lineups:
            raise HTTPException(status_code=404, detail="Match not found")
        shell = {
            **facts,
            "home_team": facts["home_team"] or _text(old.get("home_team")), "away_team": facts["away_team"] or _text(old.get("away_team")),
            "match_date": facts["match_date"] or _text(old.get("match_date"))[:10],
            "match_time": facts["match_time"] or _text(old.get("match_time"))[:5],
            "venue": facts["venue"] or _text(old.get("venue")), "competition": facts["competition"] or _text(old.get("competition")),
            "match_id": canonical or match_id, "events": events,
            "status": "finished" if available and legacy.get("source") == "submission" else "live" if available else "scheduled",
            "score": {"home": _int(old.get("home_score")), "away": _int(old.get("away_score"))} if available else
                     {"home": _int(match_doc.get("home_score")), "away": _int(match_doc.get("away_score"))},
            "period": _int(old.get("period"), 1) or 1, "elapsed_seconds": _int(old.get("elapsed_seconds")),
        }
        if match_doc.get("home_score") is not None and match_doc.get("away_score") is not None:
            shell["status"] = "finished"
        detail = _detail(shell, lineups)
        detail["tracked"] = available
    detail["head_to_head"] = await _head_to_head(detail["home_team"], detail["away_team"], detail["match_id"])
    return detail


@router.get("/api/public/live/matches/{match_id}")
async def public_live_match(match_id: str, request: Request, home: str = "", away: str = "", date: str = ""):
    detail = await public_match(match_id, request, home, away, date)
    return JSONResponse(_safe({"match": detail, "server_time": _now()}))


@router.websocket("/ws/live")
async def live_socket(websocket: WebSocket, match_id: str = ""):
    """Read-only public feed. Every viewer gets score updates; a viewer who names a match also gets its detail."""
    if _ws_manager is None:
        await websocket.close(code=1013)
        return
    rooms = [LIVE_ROOM]
    await _ws_manager.connect(websocket, LIVE_ROOM)
    try:
        if _text(match_id):
            canonical, _aliases, _doc = await resolve_match(match_id)
            room = f"live:{canonical or match_id}"
            _ws_manager.active_connections.setdefault(room, []).append(websocket)
            rooms.append(room)
        await websocket.send_json({"type": "connected", "server_time": _safe(_now())})
        while True:
            try:
                text = await asyncio.wait_for(websocket.receive_text(), timeout=25.0)
                if text == "ping":
                    await websocket.send_text("pong")
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "ping"})
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        _warn("Live socket closed: %s", exc)
    finally:
        for room in rooms:
            _ws_manager.disconnect(websocket, room)
# SECTION END: public: livescore list, match report, websocket

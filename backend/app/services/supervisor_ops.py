"""
supervisor_ops.py
=================
The supervisor's view of the DCO ↔ admin ↔ supervisor work, built from the same records the
admin console and the DCO dashboard write. Nothing here keeps a second copy of an assignment:

    dco_assignments   – canonical work (admin, match centre or supervisor)
    stats_requests    – who asked and paid; Match Centre also keeps its dispatch here
    live_matches / stat_drafts / liveness_sessions – what the officer is doing right now
    stat_submissions  – what the officer handed in for review

Routes live in supervisor_dashboard_routes.py; this module is the logic behind them.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from bson import ObjectId
from fastapi import HTTPException, Request

from services import geo_presence
from routers import live_match_service as live
from services import positions as _positions
from services import supervisor_stats_grants as grants
from services.stats_request_alignment import RELEASED_STATUSES, hydrate_stats_rows, kickoff_datetime, respond_deadline

_database = None
MongoSerializer = None
logger = None

ONLINE_SECONDS = 75          # the DCO dashboard sends a heartbeat every 30 s
IDLE_SECONDS = 300
STALE_PUSH_SECONDS = 75      # trackers publish at least every 20 s while a match runs
MATCH_SPAN = timedelta(hours=5)
OVERLAP = timedelta(hours=3, minutes=30)
MAX_TEAM = 11
MAX_ACTIVE_PER_MATCH = 8
MAX_PLAYERS_PER_DCO = 3
VOID = {value.lower() for value in RELEASED_STATUSES} | {"deleted"}
OPEN_STATES = {"awaiting_officer", "assigned", "accepted", "in_progress", "returned"}


def setup(main_globals: dict) -> None:
    global _database, MongoSerializer, logger
    _database = main_globals["database"]
    MongoSerializer = main_globals.get("MongoSerializer")
    logger = main_globals.get("logger")


def db(name: str):
    return _database[name]
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: small helpers
# ==============================================================================
def text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def first(source: Optional[dict], *keys: str) -> str:
    for key in keys:
        value = (source or {}).get(key)
        if value not in (None, "", []) and not isinstance(value, (dict, list)):
            return text(value)
    return ""


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def aware(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            return aware(datetime.fromisoformat(value.replace("Z", "+00:00")))
        except ValueError:
            return None
    return None


def iso(value: Any) -> Optional[str]:
    stamp = aware(value)
    return stamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if stamp else None


def id_clauses(value: str, *fields: str) -> dict:
    clauses: List[dict] = [{field: value} for field in fields]
    if ObjectId.is_valid(value):
        clauses.append({"_id": ObjectId(value)})
    return {"$or": clauses}


def person_name(doc: Optional[dict]) -> str:
    return first(doc, "full_name", "name", "player_name") or " ".join(
        filter(None, [first(doc, "first_name", "firstName"), first(doc, "last_name", "lastName")])) or first(doc, "email")


def aliases_of(doc: Optional[dict], *fields: str) -> set:
    return {text((doc or {}).get(f)) for f in (*fields, "user_id", "_id")} - {""}


def dco_key(doc: dict) -> str:
    return first(doc, "dco_id", "user_id") or text(doc.get("_id"))


def kickoff_of(date: Any, clock: Any, zone: Any = None) -> Optional[datetime]:
    try:
        return kickoff_datetime(text(date)[:10], text(clock)[:5], zone or "Africa/Lagos")
    except (ValueError, TypeError):
        return None


def fixture_key(row: dict) -> str:
    return row.get("match_id") or f"{row.get('home_team')}|{row.get('away_team')}|{row.get('match_date')}".lower()


def fixture_label(row: dict) -> str:
    label = f"{row.get('home_team') or 'Home'} vs {row.get('away_team') or 'Away'}"
    return f"{label} on {row['match_date']}" if row.get("match_date") else label


async def notify(user_id: str, user_type: str, title: str, message: str, kind: str, event_key: str,
                 extra: Optional[dict] = None) -> None:
    await live.notify(user_id, user_type, title, message, kind, event_key, extra)
# SECTION END: small helpers


# ==============================================================================
# SECTION START: officers
# ==============================================================================
async def find_dco(identifier: str) -> Optional[dict]:
    if not text(identifier):
        return None
    return await db("dcos").find_one(id_clauses(text(identifier), "dco_id", "user_id", "data_scout_id"))


async def team_docs(aliases: set) -> List[dict]:
    return await db("dcos").find({"supervisor_id": {"$in": list(aliases)}}).to_list(length=200)


def dco_card(doc: dict) -> dict:
    return {
        "id": dco_key(doc), "name": person_name(doc) or "Data Collection Officer", "email": first(doc, "email"),
        "phone": first(doc, "phone", "phone_number"), "whatsapp": first(doc, "whatsapp", "whatsapp_number"),
        "photo": first(doc, "photo", "profileImage", "photo_url", "avatar"),
        "country": first(doc, "country"), "state": first(doc, "state"), "lga": first(doc, "lga"), "city": first(doc, "city"),
        "tier": first(doc, "tier") or "1", "available": doc.get("is_available") is not False,
        "active": doc.get("is_active") is not False,
    }


def presence_of(session: Optional[dict], now: datetime) -> dict:
    seen = aware((session or {}).get("updated_at"))
    state = "offline"
    if seen and (session or {}).get("is_active") is not False:
        age = (now - seen).total_seconds()
        state = "online" if age <= ONLINE_SECONDS else "idle" if age <= IDLE_SECONDS else "offline"
    return {"state": state, "last_seen": iso(seen), "screen": first(session, "screen"),
            "assignment_id": first(session, "assignment_id")}


async def presence_map(dco_docs: Iterable[dict]) -> Dict[str, dict]:
    """{canonical dco id: presence} using every id the officer is known by."""
    docs = list(dco_docs)
    every = sorted({alias for d in docs for alias in aliases_of(d, "dco_id", "data_scout_id")})
    sessions = await db("liveness_sessions").find({"user_id": {"$in": every}}).to_list(length=2000)
    now = now_utc()
    result = {}
    for doc in docs:
        mine = aliases_of(doc, "dco_id", "data_scout_id")
        rows = [s for s in sessions if text(s.get("user_id")) in mine]
        latest = max(rows, key=lambda s: aware(s.get("updated_at")) or datetime.min.replace(tzinfo=timezone.utc), default=None)
        result[dco_key(doc)] = presence_of(latest, now)
    return result
# SECTION END: officers


# ==============================================================================
# SECTION START: the supervised work
# ==============================================================================
async def _request_for(row: dict) -> dict:
    request_id = first(row, "stats_request_id", "request_id")
    if not request_id:
        return {}
    return await db("stats_requests").find_one(id_clauses(request_id, "request_id")) or {}


def _children(doc: dict) -> List[dict]:
    rows = doc.get("player_requests") or doc.get("player_request_states") or []
    return [r for r in rows if isinstance(r, dict)]


def _strip(doc: dict) -> dict:
    return {k: v for k, v in doc.items() if k not in ("player_requests", "player_request_states")}


async def raw_rows(aliases: set) -> List[dict]:
    """One dict per piece of supervised work, before the details are filled in."""
    from routers import stats_tracker_routes as tracker
    ids = list(aliases)
    owner = {"$or": [{"assigned_supervisor_id": {"$in": ids}}, {"supervisor_id": {"$in": ids}}]}
    rows: List[dict] = []
    covered: set = set()

    for item in await db("dco_assignments").find(owner).sort("created_at", -1).limit(800).to_list(length=800):
        request = await _request_for(item)
        overlay = tracker._overlay_player_row(request, item) if request else {}
        data = {**_strip(overlay), **{k: v for k, v in item.items() if v not in (None, "")}}
        data["_source"] = "assignment"
        data["_row"] = item
        data["_request_doc_id"] = request.get("_id")
        rows.append(data)
        if request:
            ref = first(item, "player_request_id", "request_reference_id") if _children(request) else ""
            covered.add((text(request.get("_id")), ref))
        if item.get("assignment_id"):
            covered.add(("assignment", text(item["assignment_id"])))

    clauses = [{key: {"$in": ids}} for key in (
        "assigned_supervisor_id", "supervisor_id", "player_requests.assigned_supervisor_id",
        "player_request_states.assigned_supervisor_id")]
    for doc in await db("stats_requests").find({"$or": clauses}).sort("updated_at", -1).limit(500).to_list(length=500):
        children = _children(doc)
        for child in [None, *children]:
            own = child if child is not None else doc
            if text(own.get("assigned_supervisor_id") or own.get("supervisor_id")) not in aliases:
                continue
            ref = first(child, "reference_id", "request_id") if child is not None else ""
            key = (text(doc.get("_id")), ref)
            if key in covered or (not ref and ("assignment", first(doc, "assignment_id")) in covered):
                continue
            covered.add(key)
            data = _strip(doc)
            if child is not None:
                data.update({k: v for k, v in child.items() if v not in (None, "")})
                data.update({"entity_type": "player", "player_category": child.get("player_category") or ""})
            data["_source"] = "request"
            data["_row"] = doc
            data["_request_doc_id"] = doc.get("_id")
            data["_child_ref"] = ref
            rows.append(data)

    legacy = db("supervisor_assignments").find({"supervisor_id": {"$in": ids}, "sent_assignment_id": {"$exists": False}})
    for item in await legacy.sort("created_at", -1).limit(200).to_list(length=200):
        data = {**item, "_source": "legacy", "_row": item,
                "home_team": first(item, "home_team", "homeTeam"), "away_team": first(item, "away_team", "awayTeam"),
                "match_date": first(item, "match_date", "matchDate"), "match_time": first(item, "match_time", "matchTime"),
                "assigned_dco_id": first(item, "dco_id", "dcoId"), "venue_name": first(item, "venue"),
                "venue_country": first(item, "venueCountryName", "venueCountry"),
                "venue_state": first(item, "venueState", "venue_state"), "venue_lga": first(item, "venueLGA", "venue_lga")}
        rows.append(data)
    return rows


def status_of(row: dict, kickoff: Optional[datetime], now: datetime) -> str:
    raw = first(row, "status").lower().replace("-", "_").replace(" ", "_") or "assigned"
    has_dco = bool(first(row, "assigned_dco_id", "dco_id", "assignee_id"))
    state = {
        "pending": "assigned", "assigned": "assigned", "accepted": "accepted", "in_progress": "in_progress",
        "live": "in_progress", "pending_approval": "pending_approval", "pending_validation": "pending_approval",
        "submitted": "pending_approval", "completed": "completed", "approved": "completed", "verified": "completed",
        "declined": "declined", "rejected": "returned", "cancelled": "cancelled", "canceled": "cancelled",
    }.get(raw, "assigned")
    if state in ("assigned", "accepted") and first(row, "review_status") == "returned":
        state = "returned"
    if not has_dco and state == "assigned":
        state = "awaiting_officer"
    if state in ("awaiting_officer", "assigned", "accepted") and kickoff and now > kickoff + MATCH_SPAN:
        state = "expired"
    return state


def present(row: dict, now: datetime, aliases: set) -> dict:
    """One assignment as every supervisor screen shows it."""
    stored = row.get("_row") or {}
    kickoff = kickoff_of(row.get("match_date"), row.get("match_time"), row.get("match_timezone"))
    player_id = first(row, "player_id")
    kind_text = first(row, "entity_type", "requester_type", "request_type").lower()
    kind = "player" if kind_text == "player" or (player_id and kind_text not in ("club", "match", "team")) else "team"
    source = row.get("_source")
    assignment_id = first(row, "assignment_id") if source != "legacy" else text(stored.get("_id"))
    state = status_of(row, kickoff, now)
    dco_id = first(row, "assigned_dco_id", "dco_id", "assignee_id")
    key = f"{source}:{assignment_id or text(row.get('_request_doc_id'))}:{row.get('_child_ref') or player_id}"
    return {
        "key": key, "source": source, "assignment_id": assignment_id,
        "reference": first(row, "reference_id", "request_reference_id", "request_id"),
        "match_id": first(row, "match_id"), "home_team": first(row, "home_team"), "away_team": first(row, "away_team"),
        "match_date": first(row, "match_date")[:10], "match_time": first(row, "match_time")[:5],
        "match_timezone": first(row, "match_timezone") or "Africa/Lagos", "kickoff": iso(kickoff),
        "competition": first(row, "competition", "match_type"), "match_type": first(row, "match_type"),
        "venue": first(row, "venue_name", "venue", "stadium"), "venue_address": first(row, "venue_detailed_address", "venue_address"),
        "venue_city": first(row, "venue_city"), "venue_lga": first(row, "venue_lga"),
        "venue_state": first(row, "venue_state"), "venue_country": first(row, "venue_country"),
        "venue_type": first(row, "venue_type"), "venue_capacity": first(row, "venue_capacity"),
        "kind": kind, "player_id": player_id if kind == "player" else "",
        "player_name": first(row, "player_name") if kind == "player" else "",
        # The position for this match: the club's lineup first, then the request, then the profile.
        "position": _positions.code_or_raw(first(row, "match_position", "player_position", "position")) if kind == "player" else "",
        "registered_position": first(row, "registered_position_display", "registered_position") if kind == "player" else "",
        "match_position_source": first(row, "match_position_source") if kind == "player" else "",
        "jersey_number": first(row, "jersey_number") if kind == "player" else "",
        "player_level": first(row, "player_category", "player_level", "category"),
        "club_name": first(row, "club_name", "club"), "club_role": first(row, "club_role"),
        "jersey_color": first(row, "jersey_color"), "heatmap": str(row.get("heatmap")).lower() in ("true", "1", "yes"),
        "tracking_type": first(row, "tracking_type", "tracking_agreement"),
        "dco_id": dco_id, "dco_name": first(row, "assigned_dco_name", "dcoName") if dco_id else "",
        "status": state, "raw_status": first(row, "status"),
        "requested_by": first(row, "requested_by_name"), "requested_by_type": first(row, "submitted_by_role", "requested_by_type"),
        "contact_phone": first(row, "contact_phone"), "notes": first(row, "notes"),
        "decline_reason": first(stored, "reason") if state == "declined" else "",
        "not_tracked_reason": first(row, "not_tracked_reason"),
        "submission_id": first(row, "submission_id"),
        "assigned_at": iso(row.get("assigned_at") or row.get("created_at")), "accepted_at": iso(row.get("accepted_at")),
        # The officer must accept or decline by this time (two hours before kickoff).
        "respond_by": iso(respond_deadline(kickoff, aware(row.get("assigned_at") or row.get("created_at")))) if kickoff else None,
        "submitted_at": iso(row.get("submitted_at")) if state in ("pending_approval", "completed", "returned") else None,
        "home_score": stored.get("home_score"), "away_score": stored.get("away_score"),
        "assigned_by_me": text(stored.get("assigned_by")) in aliases,
        "can_withdraw": source == "assignment" and text(stored.get("assigned_by")) in aliases and state == "assigned",
        "can_send": source == "legacy" and state in ("assigned", "awaiting_officer") and bool(dco_id)
        and first(row, "match_date")[:10] >= now.date().isoformat(),
    }


async def supervised_work(aliases: set) -> Tuple[List[dict], List[dict]]:
    """(presented rows, raw rows) with names, positions, venues and clubs filled from the records."""
    rows = await raw_rows(aliases)
    keep = [{k: r.pop(k, None) for k in ("_row", "_source", "_request_doc_id", "_child_ref")} for r in rows]
    await hydrate_stats_rows(rows, players=db("players"), clubs=db("clubs"), matches=db("matches"),
                             venues=db("venues"), dcos=db("dcos"), supervisors=db("supervisors"),
                             squads=db("matchday_squads"), lineups=db("matchday_lineups"))
    for row, extra in zip(rows, keep):
        row.update(extra)
    now = now_utc()
    shown = [present(row, now, aliases) for row in rows]
    order = {"in_progress": 0, "returned": 1, "accepted": 2, "assigned": 3, "awaiting_officer": 4, "pending_approval": 5}
    pairs = sorted(zip(shown, rows), key=lambda p: (order.get(p[0]["status"], 6),
                                                    p[0]["kickoff"] or "9999" if order.get(p[0]["status"], 6) < 5
                                                    else "", ))
    return [p[0] for p in pairs], [p[1] for p in pairs]
# SECTION END: the supervised work


# ==============================================================================
# SECTION START: live monitoring
# ==============================================================================
def _minute(doc: dict, now: datetime) -> int:
    seconds = live._int(doc.get("elapsed_seconds"))
    synced = aware(doc.get("clock_synced_at"))
    if doc.get("running") and synced:
        seconds += max(0, int((now - synced).total_seconds()))
    return (seconds + (2700 if doc.get("period") == 2 else 0)) // 60 + 1


async def _gps(row: dict, now: datetime) -> dict:
    """Where the officer was when their phone last reported, compared with the registered venue."""
    stored = row.get("_row") or {}
    fix = stored.get("presence") or {}
    if not fix:
        return {"state": "none", "distance_m": None, "accuracy_m": None, "on_site_s": 0, "at": None, "venue": ""}
    result = {"state": "on_site" if fix.get("inside") else "off_site", "distance_m": None,
              "accuracy_m": round(float(fix.get("accuracy") or 0)), "on_site_s": int(fix.get("on_site_s") or 0),
              "at": iso(fix.get("at")), "venue": ""}
    try:
        fixture = await geo_presence.fixture_of(stored, requests=db("stats_requests"), matches=db("matches"))
        venue = await geo_presence.venue_point(fixture, venues=db("venues"), clubs=db("clubs"))
        if venue:
            result["venue"] = venue["name"]
            result["distance_m"] = round(geo_presence.distance_m(venue["lat"], venue["lon"], fix["lat"], fix["lon"]))
    except Exception as exc:
        if logger:
            logger.warning("Venue distance could not be worked out: %s", exc)
    return result


async def _draft_for(dco_ids: list, match_id: str, assignment_ids: list) -> Tuple[Optional[dict], List[dict]]:
    draft = await db("stat_drafts").find_one(
        {"dco_id": {"$in": dco_ids}, "$or": [{"match_id": match_id}, {"assignment_id": {"$in": assignment_ids}},
                                             {"assignment_ids": {"$in": assignment_ids}}]},
        sort=[("updated_at", -1)])
    if not draft:
        return None, []
    events = await db("stat_draft_events").find({"draft_id": draft["_id"]}).sort("_id", -1).limit(6).to_list(length=6)
    players = await db("stat_draft_players").find({"draft_id": draft["_id"]}).to_list(length=10)
    names = {text(p.get("_id")): first(p, "player_name", "name") for p in players}
    feed = []
    for event in events:
        seconds = live._int(event.get("elapsed_seconds", event.get("absolute_match_time")))
        period = 2 if live._int(event.get("period"), 1) == 2 else 1
        label = first(event, "metric", "metric_key", "event_type").replace("_", " ").title()
        feed.append({"minute": (seconds + (2700 if period == 2 and "draft_player_id" in event else 0)) // 60 + 1,
                     "label": label, "detail": first(event, "value_type", "outcome", "type").replace("_", " "),
                     "who": names.get(text(event.get("draft_player_id"))) or first(event, "player_name"),
                     "team": first(event, "team", "team_side")})
    return draft, feed


def _check(key: str, label: str, state: str, detail: str) -> dict:
    return {"key": key, "label": label, "state": state, "detail": detail}


def integrity_checks(*, status: str, presence: dict, kickoff: Optional[datetime], gps: dict, live_doc: Optional[dict],
                     draft_at: Optional[datetime], lineups: dict, now: datetime) -> List[dict]:
    """Plain pass / warning / fail checks, each from a recorded fact."""
    before = bool(kickoff) and now < kickoff
    minutes_to = (kickoff - now).total_seconds() / 60 if kickoff else None
    playing = bool(live_doc) and live_doc.get("status") in ("live", "half_time")
    due = playing or (minutes_to is not None and -MATCH_SPAN.total_seconds() / 60 <= minutes_to <= 60)
    handed_in = status in ("pending_approval", "completed")
    checks = []

    if status in ("accepted", "in_progress", "pending_approval", "completed", "returned"):
        checks.append(_check("accepted", "Assignment accepted", "pass", "The officer confirmed this work."))
    else:
        urgent = minutes_to is not None and minutes_to < 120
        checks.append(_check("accepted", "Assignment accepted", "fail" if urgent else "warn", "Waiting for the officer to accept."))

    state = presence["state"]
    if handed_in:
        checks.append(_check("connection", "Officer connection", "na", "Work already handed in."))
    elif state == "online":
        checks.append(_check("connection", "Officer connection", "pass", "Dashboard is connected."))
    elif not due:
        checks.append(_check("connection", "Officer connection", "na", "Not expected online yet."))
    else:
        checks.append(_check("connection", "Officer connection", "warn" if state == "idle" else "fail",
                             "No recent signal from the officer's device." if state == "idle" else "Officer is offline."))

    if gps["state"] == "on_site":
        checks.append(_check("venue", "At the venue (GPS)", "pass",
                             f"{gps['distance_m']} m from {gps['venue']}" if gps["distance_m"] is not None else "Inside the venue area"))
    elif gps["state"] == "off_site":
        checks.append(_check("venue", "At the venue (GPS)", "na" if before and minutes_to and minutes_to > 60 else "fail",
                             f"{gps['distance_m']} m from {gps['venue']}" if gps["distance_m"] is not None else "Outside the venue area"))
    else:
        checks.append(_check("venue", "At the venue (GPS)", "warn" if due and not handed_in else "na",
                             "No location received from the officer's phone."))

    pushed = aware((live_doc or {}).get("updated_at")) or draft_at
    if handed_in:
        checks.append(_check("data", "Data arriving", "pass", "Full submission received."))
    elif playing and pushed and (now - pushed).total_seconds() <= STALE_PUSH_SECONDS:
        checks.append(_check("data", "Data arriving", "pass", "The tracker is publishing."))
    elif playing:
        checks.append(_check("data", "Data arriving", "fail", "No update from the tracker for over a minute."))
    elif kickoff and timedelta(minutes=10) < now - kickoff < MATCH_SPAN and not pushed:
        checks.append(_check("data", "Data arriving", "fail", "Kickoff has passed and tracking has not started."))
    else:
        checks.append(_check("data", "Data arriving", "pass" if pushed else "na",
                             "Tracker data saved." if pushed else "Tracking has not started."))

    ready = [side for side in ("home", "away") if lineups.get(side)]
    if len(ready) == 2:
        checks.append(_check("lineups", "Matchday lineups", "pass", "Both clubs have submitted."))
    else:
        checks.append(_check("lineups", "Matchday lineups", "warn" if due and not handed_in else "na",
                             f"{len(ready)} of 2 clubs have submitted."))
    return checks


async def control_room(aliases: set) -> dict:
    now = now_utc()
    shown, rows = await supervised_work(aliases)
    team = await team_docs(aliases)
    known = {alias: d for d in team for alias in aliases_of(d, "dco_id", "data_scout_id")}
    for row in shown:
        if row["dco_id"] and row["dco_id"] not in known:
            doc = await find_dco(row["dco_id"])
            if doc:
                for alias in aliases_of(doc, "dco_id", "data_scout_id"):
                    known[alias] = doc
    officers = {dco_key(d): d for d in known.values()}
    presence = await presence_map(officers.values())

    def current(row: dict) -> bool:
        if not row["dco_id"] or row["status"] in ("declined", "cancelled", "awaiting_officer", "expired"):
            return False
        if row["status"] == "in_progress":
            return True
        kickoff = aware(row["kickoff"])
        if not kickoff:
            return row["match_date"] == now.date().isoformat()
        recent = kickoff - timedelta(hours=24) <= now <= kickoff + MATCH_SPAN
        return recent and (row["status"] != "completed" or now <= kickoff + timedelta(hours=4))

    groups: Dict[Tuple[str, str], List[Tuple[dict, dict]]] = {}
    for row, raw in zip(shown, rows):
        if current(row):
            doc = known.get(row["dco_id"])
            key = dco_key(doc) if doc else row["dco_id"]
            groups.setdefault((key, fixture_key(row)), []).append((row, raw))

    cards = []
    for (officer_id, _), items in groups.items():
        lead, lead_raw = items[0]
        doc = officers.get(officer_id) or {}
        dco_ids = sorted(aliases_of(doc, "dco_id", "data_scout_id") | {officer_id})
        assignment_ids = [r["assignment_id"] for r, _ in items if r["assignment_id"]]
        match_id = lead["match_id"] or (assignment_ids[0] if assignment_ids else "")
        live_doc = await db("live_matches").find_one(
            {"$or": [{"match_id": match_id}, {"aliases": {"$in": [match_id, *assignment_ids]}}]}) if match_id else None
        # A scoreboard written by another officer's tracker is shown, but never counted as this officer's data.
        mine = bool(live_doc) and text(live_doc.get("dco_id")) in dco_ids
        draft, draft_feed = await _draft_for(dco_ids, match_id, assignment_ids)
        lineups = await live.lineups_for(match_id, {match_id}) if match_id else {}
        gps_rows = [raw for _, raw in items if (raw.get("_row") or {}).get("presence")]
        gps_raw = max(gps_rows, key=lambda r: aware(r["_row"]["presence"].get("at")) or now - timedelta(days=999),
                      default=lead_raw)
        gps = await _gps(gps_raw, now)
        statuses = [r["status"] for r, _ in items]
        status = next((s for s in ("in_progress", "returned", "accepted", "assigned", "pending_approval", "completed")
                       if s in statuses), statuses[0])
        playing = mine and live_doc.get("status") in ("live", "half_time")
        if playing and status in ("accepted", "assigned"):
            status = "in_progress"
        kickoff = aware(lead["kickoff"])
        pres = presence.get(officer_id) or presence_of(None, now)
        checks = integrity_checks(status=status, presence=pres, kickoff=kickoff, gps=gps,
                                  live_doc=live_doc if mine else None,
                                  draft_at=aware((draft or {}).get("updated_at")), lineups=lineups, now=now)
        feed = []
        if live_doc and live_doc.get("events"):
            for event in list(live_doc["events"])[-6:][::-1]:
                feed.append({"minute": event.get("minute"), "label": event.get("label"), "team": event.get("team"),
                             "detail": event.get("type_label") or event.get("outcome_label") or "",
                             "who": event.get("player_name") or (f"{event.get('player_on_name')} for {event.get('player_off_name')}"
                                                                 if event.get("player_on_name") else "")})
        cards.append({
            "key": f"{officer_id}:{fixture_key(lead)}",
            "officer": dco_card(doc) if doc else {"id": officer_id, "name": lead["dco_name"] or officer_id},
            "presence": pres,
            "status": status,
            "match": {k: lead[k] for k in ("match_id", "home_team", "away_team", "match_date", "match_time", "kickoff",
                                           "venue", "venue_state", "venue_country", "competition")},
            # The earliest answer deadline among the work this officer has not answered yet.
            "respond_by": min((r["respond_by"] for r, _ in items if r["status"] == "assigned" and r.get("respond_by")),
                              default=None),
            "assignments": [{k: r[k] for k in ("assignment_id", "kind", "player_name", "position", "jersey_number",
                                               "club_name", "status", "heatmap")} for r, _ in items],
            "live": None if not live_doc else {
                "status": live_doc.get("status"), "period": live_doc.get("period") or 1, "minute": _minute(live_doc, now),
                "elapsed_seconds": live._int(live_doc.get("elapsed_seconds")), "running": bool(live_doc.get("running")),
                "clock_synced_at": iso(live_doc.get("clock_synced_at")),
                "home_score": live._int((live_doc.get("score") or {}).get("home")),
                "away_score": live._int((live_doc.get("score") or {}).get("away")),
                "events": len(live_doc.get("events") or []), "updated_at": iso(live_doc.get("updated_at")),
                "own": mine, "source": live_doc.get("source") or "",
            },
            "draft": None if not draft else {"updated_at": iso(draft.get("updated_at")),
                                             "events": live._int(draft.get("event_count")),
                                             "tracking_type": first(draft, "tracking_type")},
            "gps": gps,
            "lineups": {side: bool(lineups.get(side)) for side in ("home", "away")},
            "checks": checks,
            "feed": feed or draft_feed,
        })
    rank = {"in_progress": 0, "returned": 1, "accepted": 2, "assigned": 3, "pending_approval": 4, "completed": 5}
    cards.sort(key=lambda c: (rank.get(c["status"], 9), c["match"]["kickoff"] or "9999"))
    standby = [{**dco_card(d), "presence": presence.get(dco_key(d)) or presence_of(None, now)}
               for d in team if not any(c["officer"]["id"] == dco_key(d) for c in cards)]
    return {"server_time": iso(now), "cards": cards, "standby": standby,
            "alerts": alerts_from(cards, shown, now),
            "thresholds": {"online_seconds": ONLINE_SECONDS, "idle_seconds": IDLE_SECONDS,
                           "stale_seconds": STALE_PUSH_SECONDS, "venue_radius_m": int(geo_presence.RADIUS_M)}}


def alerts_from(cards: List[dict], shown: List[dict], now: datetime) -> List[dict]:
    """What needs the supervisor now, most serious first."""
    alerts = []
    for card in cards:
        fixture = fixture_label(card["match"])
        for check in card["checks"]:
            if check["state"] in ("fail", "warn"):
                alerts.append({"level": check["state"], "title": f"{card['officer']['name']} · {check['label']}",
                               "detail": f"{fixture}: {check['detail']}", "dco_id": card["officer"]["id"],
                               "match_id": card["match"]["match_id"], "view": "live"})
    for row in shown:
        kickoff = aware(row["kickoff"])
        if row["status"] == "awaiting_officer" and kickoff and now <= kickoff <= now + timedelta(hours=72):
            alerts.append({"level": "fail" if kickoff - now < timedelta(hours=24) else "warn",
                           "title": "Request waiting for an officer",
                           "detail": f"{row['player_name'] or row['club_name'] or 'Team'} · {fixture_label(row)}",
                           "dco_id": "", "match_id": row["match_id"], "view": "matches"})
        answer_by = aware(row.get("respond_by"))
        if row["status"] == "assigned" and row["dco_id"] and kickoff and kickoff > now and answer_by:
            who = row["dco_name"] or "The officer"
            what = f"{row['player_name'] or row['club_name'] or 'Team'} · {fixture_label(row)}"
            if now > answer_by:
                alerts.append({"level": "fail", "title": "Assignment not answered in time",
                               "detail": f"{who} did not accept or decline {what} by 2 hours before kickoff. "
                                         "Withdraw it and assign another officer.",
                               "dco_id": row["dco_id"], "match_id": row["match_id"], "view": "matches"})
            elif answer_by - now <= timedelta(hours=1):
                alerts.append({"level": "warn", "title": "Answer due within the hour",
                               "detail": f"{who} has not answered {what} yet.",
                               "dco_id": row["dco_id"], "match_id": row["match_id"], "view": "matches"})
        if row["status"] == "declined" and kickoff and kickoff > now:
            alerts.append({"level": "warn", "title": "Assignment declined",
                           "detail": f"{row['dco_name']} declined {fixture_label(row)}. {row['decline_reason']}".strip(),
                           "dco_id": row["dco_id"], "match_id": row["match_id"], "view": "matches"})
    alerts.sort(key=lambda a: 0 if a["level"] == "fail" else 1)
    return alerts
# SECTION END: live monitoring


# ==============================================================================
# SECTION START: submissions for review
# ==============================================================================
async def _recorded_location(raw: dict) -> dict:
    """What the officer's phone reported for the work behind a submission."""
    ids = [text(v) for v in [raw.get("assignment_id"), *(raw.get("assignment_ids") or [])] if text(v)]
    row = None
    for name in ("dco_assignments", "stats_requests"):
        if ids and not row:
            row = await db(name).find_one({"assignment_id": {"$in": ids}, "presence": {"$exists": True}})
    if not row:
        return {"status": "", "summary": ""}
    fix = await _gps({"_row": row}, now_utc())
    where = fix["venue"] or "the venue"
    distance = f"{fix['distance_m']} m from {where}" if fix["distance_m"] is not None else f"near {where}"
    minutes = fix["on_site_s"] // 60
    stayed = f", {minutes} min recorded on site" if minutes else ""
    inside = fix["state"] == "on_site"
    return {"status": fix["state"], "summary": f"{'Inside the venue area' if inside else 'Outside the venue area'}: {distance}{stayed}"}

async def submission_query(aliases: set) -> dict:
    team = await team_docs(aliases)
    dco_ids = sorted({a for d in team for a in aliases_of(d, "dco_id", "data_scout_id")})
    owners: List[dict] = [{"supervisor_id": {"$in": list(aliases)}}]
    if dco_ids:
        # Work of a team member belongs here only when no other supervisor is recorded on it.
        owners.append({"dco_id": {"$in": dco_ids}, "supervisor_id": {"$in": [None, ""]},
                       "status": {"$in": ["pending_approval", "submitted"]}})
    return {"$or": owners}


async def submission_rows(aliases: set, statuses: Optional[list] = None, limit: int = 200) -> List[dict]:
    query = await submission_query(aliases)
    if statuses:
        query = {"$and": [query, {"status": {"$in": statuses}}]}
    rows: List[dict] = []
    for name in ("stat_submissions", "player_stats"):
        rows += await db(name).find(query).sort("submitted_at", -1).limit(limit).to_list(length=limit)
    rows.sort(key=lambda r: iso(r.get("submitted_at") or r.get("created_at")) or "", reverse=True)
    return rows[:limit]


async def present_submission(raw: dict, detail: bool = True) -> dict:
    """Everything a reviewer needs, computed from the officer's recorded events."""
    match = raw.get("match") if isinstance(raw.get("match"), dict) else {}

    match_id = first(raw, "match_id") or first(match, "match_id")
    record = (await db("matches").find_one({"match_id": match_id}) if match_id else None) or {}

    def pick(*keys: str) -> str:
        # The submission first; anything the officer's phone did not send comes from the fixture itself.
        for source in (raw, match, record):
            for key in keys:
                value = source.get(key)
                if isinstance(value, dict):
                    value = value.get("name") or value.get("venue_name")
                if text(value):
                    return text(value)
        return ""

    club = first(raw, "entity_type").lower() == "club" or first(raw, "tracking_type").lower() == "club"
    reason = first(raw, "tracking_type").lower() == "reason"
    dco = await find_dco(first(raw, "dco_id", "scout_id"))
    player_rows = await db("stat_submission_players").find(
        {"submission_id": raw.get("_id"), "derived_from_club": {"$ne": True}}).limit(10).to_list(length=10)
    events = await db("stat_events").find({"submission_id": raw.get("_id")}).sort("event_order", 1).limit(3000).to_list(length=3000)
    profiles = player_rows or [p for p in raw.get("players") or [] if isinstance(p, dict)]

    players = []
    ids = [first(p, "player_id", "playerId") for p in profiles]
    records = {first(p, "player_id"): p for p in await db("players").find({"player_id": {"$in": ids}}).to_list(length=20)}
    for profile in profiles:
        pid = first(profile, "player_id", "playerId")
        record = records.get(pid) or {}
        metrics: Dict[str, int] = {}
        for event in events:
            if profile.get("_id") is not None and event.get("submission_player_id") == profile.get("_id"):
                key = first(event, "metric", "metric_key", "event_type")
                if key:
                    metrics[key] = metrics.get(key, 0) + live._int(event.get("multiplier"), 1)
        if not metrics and isinstance(profile.get("stats"), dict):
            metrics = {k: live._int(v) for k, v in profile["stats"].items() if isinstance(v, (int, float)) and v}
        seconds = profile.get("participation_seconds_by_period") or []
        players.append({
            "player_id": pid, "name": first(profile, "player_name", "name") or person_name(record),
            # Start position outside the bracket, positions moved to during the match inside: "LB (CM)".
            "position": first(profile, "position_display") or _positions.match_positions(
                start=first(profile, "start_position", "main_position"), timeline=profile.get("position_timeline"),
                final=first(profile, "position"))["position_display"] or _positions.profile_positions(record)["primary_position"],
            "registered_position": _positions.profile_positions(record)["position_display"],
            "jersey_number": first(profile, "jersey_number", "jerseyNumber"),
            "club": first(profile, "club", "club_name") or first(record, "current_club"),
            "level": first(profile, "player_level", "playerLevel", "category") or first(record, "player_level"),
            "minutes": sum(live._int(v) for v in seconds) // 60 if seconds else None,
            "metrics": metrics,
        })

    team_totals, timeline, score = {}, [], {}
    if club:
        tracking = raw.get("club_tracking") or {}
        public = [e for e in (live._public_event(x, i) for i, x in enumerate(tracking.get("events") or [])) if e]
        public.sort(key=lambda e: (e["match_seconds"], e["id"]))
        team_totals = live.team_totals(public)
        score = live.score_from_events(public)
        timeline = [{"minute": e["minute"], "label": e["label"], "team": e["team"],
                     "detail": e["type_label"] or e["outcome_label"],
                     "who": e["player_name"] or (f"{e['player_on_name']} for {e['player_off_name']}" if e["player_on_name"] else "")}
                    for e in public]
    else:
        names = {p.get("_id"): first(p, "player_name", "name") for p in player_rows}
        for event in events:
            if event.get("submission_player_id") not in names:
                continue
            seconds = live._int(event.get("elapsed_seconds"))
            period = 2 if live._int(event.get("period"), 1) == 2 else 1
            timeline.append({"minute": (seconds + (2700 if period == 2 else 0)) // 60 + 1,
                             "label": first(event, "metric", "event_type").replace("_", " ").title(),
                             "detail": first(event, "value_type", "outcome").replace("_", " "),
                             "who": names.get(event.get("submission_player_id")), "team": first(event, "team_side")})
        timeline.sort(key=lambda e: e["minute"])

    kickoff = kickoff_of(pick("match_date"), pick("match_time"), pick("match_timezone"))
    location = await _recorded_location(raw)
    submitted = aware(raw.get("submitted_at") or raw.get("created_at"))
    geo = raw.get("geo") if isinstance(raw.get("geo"), dict) else {}
    evidence = raw.get("location_evidence") if isinstance(raw.get("location_evidence"), dict) else {}
    after = int((submitted - kickoff).total_seconds() // 60) if kickoff and submitted else None
    result = {
        "id": text(raw.get("_id")), "status": first(raw, "status") or "submitted",
        "kind": "not_tracked" if reason else "team" if club else "player",
        "dco_id": first(raw, "dco_id", "scout_id"), "dco_name": person_name(dco) or first(raw, "dco_name", "scout_name"),
        "match_id": pick("match_id"), "home_team": pick("home_team", "home_team_name", "homeTeam"),
        "away_team": pick("away_team", "away_team_name", "awayTeam"), "match_date": pick("match_date", "date")[:10],
        "match_time": pick("match_time", "time")[:5], "venue": pick("venue", "venue_name"),
        "venue_address": pick("venue_address"), "venue_state": pick("venue_state"), "venue_lga": pick("venue_lga"),
        "venue_country": pick("venue_country"), "competition": pick("competition", "match_type"),
        "home_score": score.get("home") if club else match.get("home_score", raw.get("home_score")),
        "away_score": score.get("away") if club else match.get("away_score", raw.get("away_score")),
        "submitted_at": iso(submitted), "reviewed_at": iso(raw.get("approved_at") or raw.get("rejected_at")),
        "supervisor_notes": first(raw, "supervisor_notes"), "reason": first(raw, "reason"),
        "event_count": live._int(raw.get("event_count")) or len(timeline), "minutes_after_kickoff": after,
        "players": players,
        "gps": {"status": first(geo, "status") or first(raw, "geo_status") or location["status"],
                "summary": first(evidence, "summary") or location["summary"]},
    }
    if detail:
        result["team_totals"] = team_totals
        result["timeline"] = timeline[:400]
    return result


async def quality_figures(aliases: set) -> dict:
    """Review record of the supervised work, from the submissions themselves."""
    rows = await submission_rows(aliases, limit=500)
    approved = [r for r in rows if first(r, "status").lower() in ("approved", "verified", "completed", "paid")]
    returned = [r for r in rows if first(r, "status").lower() == "rejected"]
    waiting = [r for r in rows if first(r, "status").lower() in ("submitted", "pending_approval")]
    hours = []
    for row in approved + returned:
        start, end = aware(row.get("submitted_at")), aware(row.get("approved_at") or row.get("rejected_at"))
        if start and end and end >= start:
            hours.append((end - start).total_seconds() / 3600)
    decided = len(approved) + len(returned)
    oldest = min((iso(r.get("submitted_at")) for r in waiting if r.get("submitted_at")), default=None)
    return {"submissions": len(rows), "approved": len(approved), "returned": len(returned), "pending": len(waiting),
            "approval_rate": round(len(approved) * 100 / decided, 1) if decided else None,
            "average_review_hours": round(sum(hours) / len(hours), 1) if hours else None, "oldest_pending": oldest}
# SECTION END: submissions for review


# ==============================================================================
# SECTION START: matches, coverage and assigning
# ==============================================================================
def roster_of(match: dict) -> set:
    values = match.get("supervisor_ids") or match.get("supervisorIds") or []
    ids = {text(v.get("supervisor_id") or v.get("id") or v.get("_id")) if isinstance(v, dict) else text(v) for v in values}
    ids |= {text(match.get("assigned_supervisor_id")), text(match.get("supervisor_id"))}
    return ids - {""}


async def find_match(match_id: str) -> dict:
    wanted = text(match_id)
    match = await db("matches").find_one(id_clauses(wanted, "match_id", "id")) if wanted else None
    if not match:
        raise HTTPException(status_code=404, detail="Match not found")
    return match


def match_key(match: dict) -> str:
    return first(match, "match_id", "id") or text(match.get("_id"))


def match_card(match: dict) -> dict:
    kickoff = kickoff_of(match.get("match_date") or match.get("date"), match.get("match_time") or match.get("time"),
                         match.get("match_timezone"))
    return {
        "match_id": match_key(match),
        "home_team": first(match, "home_team", "home", "home_team_name", "home_club_name"),
        "away_team": first(match, "away_team", "away", "away_team_name", "away_club_name"),
        "match_date": first(match, "match_date", "date")[:10], "match_time": first(match, "match_time", "time")[:5],
        "kickoff": iso(kickoff), "venue": first(match, "venue_name", "venue", "stadium"),
        "venue_state": first(match, "venue_state", "state", "region"), "venue_lga": first(match, "venue_lga", "lga"),
        "venue_country": first(match, "venue_country", "country"),
        "competition": first(match, "competition", "match_type", "competition_name"),
        "status": first(match, "status") or "scheduled",
        "tracking": first(match, "tracking_agreement", "tracking_type", "tracking"),
    }


async def my_match(aliases: set, match_id: str, work: Optional[List[dict]] = None) -> dict:
    match = await find_match(match_id)
    if roster_of(match) & aliases:
        return match
    if work is None:
        work, _ = await supervised_work(aliases)
    if any(r["match_id"] == match_key(match) for r in work):
        return match
    raise HTTPException(status_code=403, detail="This match is not assigned to you")


async def match_list(aliases: set) -> List[dict]:
    work, _ = await supervised_work(aliases)
    ids = list(aliases)
    docs = await db("matches").find({"$or": [
        {"supervisor_ids": {"$in": ids}}, {"supervisorIds": {"$in": ids}}, {"assigned_supervisor_id": {"$in": ids}},
        {"supervisor_id": {"$in": ids}}, {"match_id": {"$in": [r["match_id"] for r in work if r["match_id"]]}},
    ]}).sort("match_date", -1).limit(300).to_list(length=300)
    recruits = await db("supervisor_dco_recruitments").find(
        {"supervisor_id": {"$in": ids}, "status": "active"}).to_list(length=2000)
    result = []
    for doc in docs:
        card = match_card(doc)
        mine = [r for r in work if r["match_id"] == card["match_id"] and r["status"] not in ("cancelled", "declined")]
        officers = {r["dco_id"] for r in mine if r["dco_id"]}
        lineups = await live.lineups_for(card["match_id"], {card["match_id"]})
        result.append({**card, "coverage": {
            "officers": len(officers | {text(r.get("dco_id")) for r in recruits
                                        if text(r.get("match_id")) == card["match_id"] and not r.get("standby")}),
            "standby": sum(1 for r in recruits if text(r.get("match_id")) == card["match_id"] and r.get("standby")),
            "players": sum(1 for r in mine if r["kind"] == "player" and r["dco_id"]),
            "team_covered": any(r["kind"] == "team" and r["dco_id"] for r in mine),
            "waiting": sum(1 for r in mine if r["status"] == "awaiting_officer"),
            "lineups": sum(1 for side in ("home", "away") if lineups.get(side)),
        }})
    return result


async def _match_requests(match_id: str) -> List[dict]:
    """Every stats request row of a match: one per player, one per team."""
    rows = []
    for doc in await db("stats_requests").find({"match_id": match_id}).limit(300).to_list(length=300):
        children = _children(doc)
        for child in [None, *children]:
            own = child if child is not None else doc
            if child is None and children and not first(doc, "player_id") \
                    and first(doc, "tracking_type").lower() == "player_only":
                continue
            ref = first(child, "reference_id", "request_id") if child is not None else ""
            rows.append({
                "doc": doc, "child": child, "ref": ref,
                "player_id": first(own, "player_id") if (child is not None or first(doc, "entity_type").lower() == "player") else "",
                "status": first(own, "status").lower() or "pending",
                "dco_id": first(own, "assigned_dco_id", "dco_id"),
                "supervisor_id": first(own, "assigned_supervisor_id", "supervisor_id"),
                "request_id": f"{doc['_id']}::player::{ref}" if child is not None else text(doc["_id"]),
                "paid": child is None or _is_paid_child(doc, child),
            })
    return rows


def _is_paid_child(doc: dict, child: dict) -> bool:
    from services.stats_request_alignment import paid_player_row
    return doc.get("source") != "match_centre" or paid_player_row(doc, child)


def waiting_player_requests(requests: List[dict], aliases: set) -> Dict[str, dict]:
    """Players a supervisor may give to an officer: only those with a paid stats
    request still waiting for one, and not supervised by someone else."""
    waiting: Dict[str, dict] = {}
    for row in requests:
        if row["player_id"] and row["status"] == "pending" and row["paid"] and not row["dco_id"] \
                and (not row["supervisor_id"] or row["supervisor_id"] in aliases):
            waiting.setdefault(row["player_id"], row)
    return waiting


async def _engagements(dco_ids: set) -> List[dict]:
    """Open work of an officer across every supervisor, used for overlap and player limits."""
    rows = await db("dco_assignments").find(
        {"$or": [{"assigned_dco_id": {"$in": list(dco_ids)}}, {"dco_id": {"$in": list(dco_ids)}}]}).limit(500).to_list(length=500)
    return [r for r in rows if first(r, "status").lower() not in VOID | {"completed", "pending_approval"}]


async def _overlap(dco_ids: set, match: dict) -> Optional[str]:
    target = aware(match_card(match)["kickoff"])
    mid = match_key(match)
    if not target:
        return None
    others = [(first(r, "match_id"), kickoff_of(r.get("match_date"), r.get("match_time"), r.get("match_timezone")))
              for r in await _engagements(dco_ids)]
    recruits = await db("supervisor_dco_recruitments").find(
        {"dco_id": {"$in": list(dco_ids)}, "status": "active"}).to_list(length=200)
    for rec in recruits:
        other_id = text(rec.get("match_id"))
        if other_id != mid:
            other = await db("matches").find_one({"match_id": other_id})
            if other:
                others.append((other_id, aware(match_card(other)["kickoff"])))
    for other_id, kickoff in others:
        if other_id != mid and kickoff and abs(target - kickoff) < OVERLAP:
            return "Has another match within 3 hours 30 minutes"
    return None


async def match_detail(aliases: set, match_id: str, sid: str = "") -> dict:
    work, _ = await supervised_work(aliases)
    match = await my_match(aliases, match_id, work)
    card = match_card(match)
    mid = card["match_id"]
    lineups = await live.lineups_for(mid, {mid})
    mine = [r for r in work if r["match_id"] == mid and r["status"] not in ("cancelled",)]
    requests = await _match_requests(mid)

    players: Dict[str, dict] = {}

    def entry(pid: str) -> dict:
        return players.setdefault(pid, {"player_id": pid, "name": "", "position": "", "jersey_number": "", "club": "",
                                        "side": "", "lineup": "", "requested": False, "request_status": "",
                                        "dco_id": "", "dco_name": "", "assignment_status": "", "blocked": "",
                                        "assignable": False})

    for side in ("home", "away"):
        lineup = lineups.get(side) or {}
        for person in (lineup.get("starters") or []) + (lineup.get("substitutes") or []):
            item = entry(person["player_id"])
            item.update(name=person["player_name"], position=person["position"], jersey_number=person["jersey_number"],
                        club=lineup.get("club_name") or card[f"{side}_team"], side=side, lineup=person["role"])
    for listed in match.get("players") or []:
        if isinstance(listed, dict) and first(listed, "player_id", "id"):
            entry(first(listed, "player_id", "id"))
    for row in requests:
        if not row["player_id"] or row["status"] in VOID:
            continue
        item = entry(row["player_id"])
        if not row["paid"]:
            continue
        item["requested"], item["request_status"] = True, row["status"]
        if row["dco_id"]:
            item["dco_id"], item["assignment_status"] = row["dco_id"], row["status"]
        if row["supervisor_id"] and row["supervisor_id"] not in aliases:
            item["blocked"] = "Supervised by another supervisor"
    held = await db("dco_assignments").find({"match_id": mid}).limit(400).to_list(length=400)
    for row in held:
        pid = first(row, "player_id")
        if pid and first(row, "status").lower() not in VOID:
            item = entry(pid)
            item["dco_id"] = first(row, "assigned_dco_id", "dco_id")
            item["assignment_status"] = first(row, "status")
    waiting = waiting_player_requests(requests, aliases)
    for pid, item in players.items():
        item["assignable"] = pid in waiting and not item["dco_id"]
    records = {first(p, "player_id"): p for p in
               await db("players").find({"player_id": {"$in": list(players)}}).to_list(length=200)}
    for pid, item in players.items():
        record = records.get(pid) or {}
        item["name"] = item["name"] or person_name(record) or pid
        item["position"] = item["position"] or _positions.profile_positions(record)["primary_position"] or first(record, "position_category")
        item["club"] = item["club"] or first(record, "current_club", "club_name", "club")
        item["level"] = first(record, "player_level", "category")
        if item["dco_id"]:
            doc = await find_dco(item["dco_id"])
            item["dco_name"] = person_name(doc) or item["dco_id"]

    team = await team_docs(aliases)
    team_ids = {dco_key(d) for d in team}
    free = await db("dcos").find({"is_active": {"$ne": False}, "supervisor_id": {"$in": [None, ""]}}).limit(200).to_list(length=200)
    presence = await presence_map(team + free)
    recruits = await db("supervisor_dco_recruitments").find({"match_id": mid, "status": "active"}).to_list(length=100)
    officers = []
    for doc in team + free:
        oid = dco_key(doc)
        mine_ids = aliases_of(doc, "dco_id", "data_scout_id")
        recruit = next((r for r in recruits if text(r.get("dco_id")) in mine_ids), None)
        on_match = [r for r in held if first(r, "assigned_dco_id", "dco_id") in mine_ids and first(r, "status").lower() not in VOID]
        holds_team = any(first(r, "entity_type").lower() != "player" for r in on_match)
        reason = ""
        if doc.get("is_active") is False:
            reason = "Account is not active"
        elif doc.get("is_available") is False:
            reason = "Marked as unavailable"
        elif oid not in team_ids and len(team) >= MAX_TEAM:
            reason = "Your team already has 11 officers"
        elif not on_match:
            reason = await _overlap(mine_ids, match) or ""
        officers.append({**dco_card(doc), "in_team": oid in team_ids, "presence": presence.get(oid),
                         "eligible": not reason, "reason": reason,
                         "recruited": bool(recruit), "standby": bool(recruit and recruit.get("standby")),
                         "players": sum(1 for r in on_match if first(r, "player_id")), "team": holds_team})
    officers.sort(key=lambda o: (not o["eligible"], not o["recruited"], not o["in_team"], o["name"]))

    team_rows = [r for r in requests if not r["player_id"] and r["child"] is None and r["status"] not in VOID]
    covered = next((r for r in mine if r["kind"] == "team" and r["dco_id"] and r["status"] != "declined"), None)
    kickoff = aware(card["kickoff"])
    closed = ""
    if card["status"].lower() in ("cancelled", "canceled"):
        closed = "This match was cancelled."
    elif kickoff and now_utc() >= kickoff:
        closed = "Kickoff has passed, so no one new can be assigned."
    return {
        "match": card, "closed": closed,
        "lineups": {side: (None if not lineups.get(side) else {
            "club_name": lineups[side]["club_name"], "formation": lineups[side]["formation"],
            "starters": len(lineups[side]["starters"]), "substitutes": len(lineups[side]["substitutes"]),
        }) for side in ("home", "away")},
        "players": sorted(players.values(), key=lambda p: (p["side"] != "home", p["side"] != "away", not p["requested"], p["name"])),
        "officers": officers,
        "recruitments": [{"dco_id": text(r.get("dco_id")), "standby": bool(r.get("standby")),
                          "mine": text(r.get("supervisor_id")) in aliases} for r in recruits],
        "assignments": mine,
        "team_request": {
            "waiting": any(not r["dco_id"] for r in team_rows),
            "exists": bool(team_rows), "covered_by": covered["dco_name"] if covered else "",
            "available": not covered and match_card(match)["tracking"].lower() not in ("", "none", "no_tracking"),
        },
        "limits": {"players_per_officer": MAX_PLAYERS_PER_DCO, "officers_per_match": MAX_ACTIVE_PER_MATCH},
        "give_stats": await grant_options(sid, match, players, closed),
    }


async def _usable_officer(sid: str, aliases: set, dco_id: str) -> Tuple[dict, str, set]:
    doc = await find_dco(dco_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Officer not found")
    if doc.get("is_active") is False or first(doc, "status").lower() in ("inactive", "suspended", "disabled", "rejected"):
        raise HTTPException(status_code=409, detail="This officer's account is not active")
    owner = text(doc.get("supervisor_id"))
    if owner and owner not in aliases:
        raise HTTPException(status_code=409, detail="This officer belongs to another supervisor's team")
    if not owner and len(await team_docs(aliases)) >= MAX_TEAM:
        raise HTTPException(status_code=409, detail="Your team already has the maximum of 11 officers")
    return doc, dco_key(doc), aliases_of(doc, "dco_id", "data_scout_id")


def _refuse_closed(match: dict) -> None:
    card = match_card(match)
    if card["status"].lower() in ("cancelled", "canceled"):
        raise HTTPException(status_code=409, detail="This match was cancelled")
    kickoff = aware(card["kickoff"])
    if kickoff and now_utc() >= kickoff:
        raise HTTPException(status_code=409, detail="Officers cannot be newly assigned after kickoff")


async def recruit(sid: str, aliases: set, match_id: str, dco_id: str, standby: bool) -> dict:
    match = await my_match(aliases, match_id)
    _refuse_closed(match)
    doc, oid, ids = await _usable_officer(sid, aliases, dco_id)
    mid = match_key(match)
    col = db("supervisor_dco_recruitments")
    existing = await col.find_one({"match_id": mid, "dco_id": {"$in": list(ids)}, "status": "active"})
    if existing and bool(existing.get("standby")) == standby:
        return {"success": True, "already_recruited": True}
    if existing and standby:
        raise HTTPException(status_code=409, detail="This officer is already active on this match")
    if not standby and await col.count_documents({"match_id": mid, "status": "active", "standby": {"$ne": True}}) >= MAX_ACTIVE_PER_MATCH:
        raise HTTPException(status_code=409, detail="This match already has 8 active officers")
    conflict = await _overlap(ids, match)
    if conflict:
        raise HTTPException(status_code=409, detail=conflict)
    now = now_utc()
    if existing:       # standby officer called up
        await col.update_one({"_id": existing["_id"]}, {"$set": {"standby": False, "updated_at": now}})
    else:
        await col.insert_one({"recruitment_id": f"REC-{secrets.token_hex(6).upper()}", "match_id": mid, "dco_id": oid,
                              "supervisor_id": sid, "standby": standby, "status": "active",
                              "created_at": now, "updated_at": now})
    label = fixture_label(match_card(match))
    await notify(oid, "dco", "Standby for a Match" if standby else "Recruited for a Match",
                 f"Your supervisor put you {'on standby' if standby else 'on the officer list'} for {label}.",
                 "match_recruitment", f"recruit:{mid}:{oid}:{int(standby)}:{now.timestamp()}", {"match_id": mid})
    return {"success": True}


async def release(sid: str, aliases: set, match_id: str, dco_id: str) -> dict:
    match = await my_match(aliases, match_id)
    mid = match_key(match)
    doc = await find_dco(dco_id)
    ids = list(aliases_of(doc, "dco_id", "data_scout_id") | {dco_id})
    held = await db("dco_assignments").find({"match_id": mid, "assigned_dco_id": {"$in": ids}}).to_list(length=50)
    if any(first(r, "status").lower() not in VOID for r in held):
        raise HTTPException(status_code=409, detail="This officer has assignments on the match. Withdraw them first.")
    now = now_utc()
    result = await db("supervisor_dco_recruitments").update_many(
        {"match_id": mid, "dco_id": {"$in": ids}, "status": "active", "supervisor_id": {"$in": list(aliases)}},
        {"$set": {"status": "released", "updated_at": now}})
    if not result.modified_count:
        raise HTTPException(status_code=404, detail="This officer is not on your list for the match")
    await notify(dco_key(doc) if doc else dco_id, "dco", "Released from a Match",
                 f"You are no longer needed for {fixture_label(match_card(match))}.", "match_recruitment",
                 f"release:{mid}:{dco_id}:{now.timestamp()}", {"match_id": mid})
    return {"success": True}


def _direct_row(sid: str, dco_id: str, **fields: Any) -> dict:
    now = now_utc()
    return {
        "assignment_id": f"ASGN-{secrets.token_hex(6).upper()}", "assigned_dco_id": dco_id, "dco_id": dco_id,
        "assignee_id": dco_id, "role": "dco", "assigned_supervisor_id": sid, "supervisor_id": sid,
        "status": "assigned", "assigned_by": sid, "assigned_by_role": "supervisor",
        "assigned_at": now, "created_at": now, "updated_at": now, **fields,
    }


async def _join_team(sid: str, doc: dict) -> None:
    if not text(doc.get("supervisor_id")):
        await db("dcos").update_one({"_id": doc["_id"]}, {"$set": {"supervisor_id": sid, "updated_at": now_utc()}})


async def assign(request: Request, sid: str, aliases: set, match_id: str, dco_id: str, player_ids: List[str],
                 team: bool, notes: str) -> dict:
    """Give an officer the whole match, or up to three players of it, under the admin's own rules."""
    from routers import admin_dashboard_routes as admin
    from routers import match_centre_routes as centre

    match = await my_match(aliases, match_id)
    _refuse_closed(match)
    card = match_card(match)
    mid = card["match_id"]
    doc, oid, ids = await _usable_officer(sid, aliases, dco_id)
    pids = list(dict.fromkeys(text(p) for p in player_ids if text(p)))
    if team == bool(pids):
        raise HTTPException(status_code=400, detail="Choose either the whole match or players")
    held = [r for r in await db("dco_assignments").find({"match_id": mid}).limit(500).to_list(length=500)
            if first(r, "status").lower() not in VOID]
    mine = [r for r in held if first(r, "assigned_dco_id", "dco_id") in ids]
    requests = await _match_requests(mid)

    if team:
        if mine:
            raise HTTPException(status_code=409, detail="This officer already has work on this match")
        if any(r["supervisor_id"] and r["supervisor_id"] not in aliases
               for r in requests if not r["player_id"] and r["child"] is None and r["status"] not in VOID):
            raise HTTPException(status_code=409, detail="The team request is supervised by another supervisor")
        await recruit(sid, aliases, mid, oid, False)
        col, found = await centre._find_match(mid)
        async with centre._locked(f"match-lifecycle:{mid}"):
            found = await col.find_one({"_id": found["_id"]})
            await centre._dispatch_locked(col, found, centre.MatchDispatchBody(dco_id=oid, supervisor_id=sid, notes=notes or None), sid)
        await _join_team(sid, doc)
        await notify("admin", "admin", "Officer Assigned by Supervisor",
                     f"{person_name(doc)} was assigned to track {fixture_label(card)}.", "assignment_created",
                     f"sup-assign:{mid}:{oid}:team", {"match_id": mid})
        return {"success": True, "assigned": 1}

    if any(first(r, "entity_type").lower() != "player" for r in mine):
        raise HTTPException(status_code=409, detail="This officer is tracking the whole match and cannot also take players")
    if len(mine) + len(pids) > MAX_PLAYERS_PER_DCO:
        raise HTTPException(status_code=409, detail="An officer can take at most 3 players of one match")
    taken = {first(r, "player_id") for r in held} | {r["player_id"] for r in requests if r["dco_id"] and r["status"] not in VOID}
    if taken & set(pids):
        raise HTTPException(status_code=409, detail="One or more of these players already has an officer")
    waiting = waiting_player_requests(requests, aliases)
    if set(pids) - set(waiting):
        raise HTTPException(status_code=409, detail="Only players with a waiting, paid stats request can be assigned")
    await recruit(sid, aliases, mid, oid, False)

    created, names = 0, []
    for pid in pids:
        player = await db("players").find_one({"player_id": pid}) or {}
        # same checks, payment rules and records as the admin console
        await admin._create_assignment(
            admin.AssignmentBody(stats_request_id=waiting[pid]["request_id"], assigned_dco_id=oid,
                                 assigned_supervisor_id=sid, notes=notes or None),
            request, notify=False, actor={"admin_id": sid})
        created += 1
        names.append(person_name(player) or pid)
    await _join_team(sid, doc)
    listed = ", ".join(names)
    key = f"sup-assign:{mid}:{oid}:{'-'.join(sorted(pids))}"
    await notify(oid, "dco", "New Assignment", f"Track {listed} in {fixture_label(card)}. Accept or decline at least 2 hours before kickoff.", "match_dco_assigned", key, {"match_id": mid})
    await notify("admin", "admin", "Officer Assigned by Supervisor",
                 f"{person_name(doc)} was assigned to {listed} in {fixture_label(card)}.", "assignment_created", key, {"match_id": mid})
    return {"success": True, "assigned": created}


async def _club_members(match: dict) -> List[dict]:
    """Registered players of the two clubs, with the side they play on."""
    found = []
    for side in ("home", "away"):
        club_id = first(match, f"{side}_club_id", f"{side}_team_id")
        if not club_id:
            continue
        rows = await db("players").find({"$or": [{"club_id": club_id}, {"current_club_id": club_id}]}).limit(150).to_list(length=150)
        found += [{**row, "_side": side} for row in rows]
    return found


async def grant_options(sid: str, match: dict, players: Dict[str, dict], closed: str) -> dict:
    """What the "give stats" panel offers: this match's single slot, and who can receive it."""
    mid = match_key(match)
    await grants.expire_stale()
    used = await grants.slot_holder(sid, mid)
    people = {}
    for doc in await _club_members(match):
        pid = first(doc, "player_id")
        if pid:
            people[pid] = {"player_id": pid, "name": person_name(doc) or pid, "jersey_number": first(doc, "jersey_number"),
                           "position": _positions.profile_positions(doc)["primary_position"], "side": doc["_side"],
                           "club": first(doc, "current_club", "club_name", "club") or match_card(match)[f"{doc['_side']}_team"], "doc": doc}
    missing = [pid for pid in players if pid not in people]
    for doc in await db("players").find({"player_id": {"$in": missing}}).to_list(length=300):
        pid = first(doc, "player_id")
        people[pid] = {**{k: players[pid][k] for k in ("player_id", "name", "jersey_number", "position", "side", "club")}, "doc": doc}
    owing = await grants.outstanding(list(people))
    candidates = []
    for pid, person in people.items():
        listed = players.get(pid) or {}
        if listed.get("requested") or listed.get("dco_id"):
            continue        # a request or an officer already covers this player
        doc = person.pop("doc")
        try:
            plain, heat = grants.price(doc, False), grants.price(doc, True)
        except HTTPException:
            continue        # a level without a price cannot be charged
        candidates.append({**person, "lineup": listed.get("lineup") or "", "level": plain["level"],
                           "tokens": plain["tokens"], "tokens_with_heatmap": heat["tokens"],
                           "blocked": grants.blocked_reason(owing[pid]) if pid in owing else ""})
    candidates.sort(key=lambda p: (bool(p["blocked"]), not p["lineup"], p["side"] != "home", p["name"]))
    return {"limit": 1, "closed": closed, "candidates": candidates,
            "used": None if not used else {"player_name": first(used, "player_name"), "status": first(used, "grant_status"),
                                           "tokens": int(used.get("grant_tokens") or 0), "heatmap": bool(used.get("heatmap"))}}


async def give_stats(request: Request, sid: str, aliases: set, supervisor_name: str, match_id: str, dco_id: str,
                     player_id: str, heatmap: bool, notes: str) -> dict:
    """Track one player who has no stats request, through the admin's own assignment rules.
    One per supervisor per match, and none while the player still has one to pay for."""
    from routers import admin_dashboard_routes as admin
    from services.stats_request_alignment import player_profile_fields

    match = await my_match(aliases, match_id)
    _refuse_closed(match)
    card = match_card(match)
    mid = card["match_id"]
    kickoff = aware(card["kickoff"])
    if not kickoff:
        raise HTTPException(status_code=409, detail="This match has no kickoff time yet, so no one can be assigned")
    doc, oid, ids = await _usable_officer(sid, aliases, dco_id)
    await grants.expire_stale()
    if await grants.slot_holder(sid, mid):
        raise grants.slot_error()
    player = await db("players").find_one({"player_id": player_id}) if player_id else None
    if not player:
        raise HTTPException(status_code=404, detail="Player not found")
    name = person_name(player) or player_id
    owing = (await grants.outstanding([player_id])).get(player_id)
    if owing:
        raise grants.player_error(name, owing)
    detail = await match_detail(aliases, mid, sid)
    chosen = next((c for c in detail["give_stats"]["candidates"] if c["player_id"] == player_id), None)
    if not chosen:
        raise HTTPException(status_code=409, detail="Choose a player of this match who has no stats request and no officer")

    held = [r for r in await db("dco_assignments").find({"match_id": mid}).limit(500).to_list(length=500)
            if first(r, "status").lower() not in VOID]
    mine = [r for r in held if first(r, "assigned_dco_id", "dco_id") in ids]
    if any(first(r, "entity_type").lower() != "player" for r in mine):
        raise HTTPException(status_code=409, detail="This officer is tracking the whole match and cannot also take players")
    if len(mine) >= MAX_PLAYERS_PER_DCO:
        raise HTTPException(status_code=409, detail="An officer can take at most 3 players of one match")
    await recruit(sid, aliases, mid, oid, False)

    side = chosen["side"]
    profile = player_profile_fields(player)
    row = {
        "reference_id": f"SG-{secrets.token_hex(6).upper()}", "player_id": player_id,
        "player_user_id": first(player, "user_id") or player_id, "player_name": name,
        "player_position": profile["player_position"], "player_category": profile["player_category"],
        "jersey_number": chosen["jersey_number"], "club_id": first(player, "club_id", "current_club_id") or first(match, f"{side}_club_id"),
        "club_name": chosen["club"], "player_represents": side or "home", "entity_type": "player", "request_type": "player",
        "requester_type": "player", "tracking_type": "player_only", "submitted_by_role": "supervisor", "submitted_by": sid,
        "submitted_via": "supervisor_dashboard", "requested_by_type": "supervisor", "requested_by_id": sid,
        "requested_by_name": supervisor_name, "match_id": mid, "match_date": card["match_date"], "match_time": card["match_time"],
        "match_timezone": first(match, "match_timezone") or "Africa/Lagos", "kickoff_at": kickoff,
        "match_type": first(match, "match_type"), "competition": card["competition"], "notes": notes,
        "home_team": card["home_team"], "away_team": card["away_team"],
        "home_club_id": first(match, "home_club_id", "home_team_id"), "away_club_id": first(match, "away_club_id", "away_team_id"),
        "venue_name": card["venue"], "venue_state": card["venue_state"], "venue_lga": card["venue_lga"], "venue_country": card["venue_country"],
        **{key: match[key] for key in ("venue_id", "venue_address", "venue_detailed_address", "venue_country_code", "venue_city",
                                       "venue_type", "venue_capacity", "venue_gps_lat", "venue_gps_lng") if match.get(key) not in (None, "")},
    }
    row = await grants.create(row, supervisor_id=sid, player=player, heatmap=heatmap)
    try:
        await admin._create_assignment(
            admin.AssignmentBody(stats_request_id=str(row["_id"]), assigned_dco_id=oid, assigned_supervisor_id=sid,
                                 notes=notes or None),
            request, notify=False, actor={"admin_id": sid})
    except Exception:
        await grants.discard(row)
        raise
    await _join_team(sid, doc)
    label = fixture_label(card)
    key = f"sup-give:{row['reference_id']}"
    await notify(oid, "dco", "New Assignment", f"Track {name} in {label}{' with a heatmap' if heatmap else ''}. Accept or decline at least 2 hours before kickoff.",
                 "match_dco_assigned", key, {"match_id": mid})
    await notify("admin", "admin", "Stats Given by Supervisor",
                 f"{supervisor_name or 'A supervisor'} assigned {person_name(doc)} to {name} in {label}. "
                 f"The player pays {row['grant_tokens']} token(s) to see the stats.", "assignment_created", key, {"match_id": mid})
    return {"success": True, "assigned": 1, "tokens": row["grant_tokens"], "player_name": name, "reference_id": row["reference_id"]}


async def withdraw(sid: str, aliases: set, assignment_id: str) -> dict:
    """Take back work this supervisor gave out, while the officer has not accepted it."""
    from routers import stats_tracker_routes as tracker
    row = await db("dco_assignments").find_one({"$and": [
        id_clauses(assignment_id, "assignment_id"),
        {"$or": [{"assigned_supervisor_id": {"$in": list(aliases)}}, {"supervisor_id": {"$in": list(aliases)}}]}]})
    if not row:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if text(row.get("assigned_by")) not in aliases:
        raise HTTPException(status_code=409, detail="This was assigned by the admin. Ask the admin to change it.")
    linked = bool(row.get("request_reference_id"))
    changed = await db("dco_assignments").update_one(
        {"_id": row["_id"], "status": {"$in": ["assigned", "Assigned"]}},
        {"$set": {"status": "declined" if linked else "cancelled", "reason": "Withdrawn by supervisor",
                  "updated_at": now_utc()}})
    if not changed.modified_count:
        raise HTTPException(status_code=409, detail="The officer has already responded, so it cannot be withdrawn")
    oid = first(row, "assigned_dco_id", "dco_id")
    if linked:                                       # the request goes back to waiting for an officer
        await tracker._release_declined_request(text(row.get("assignment_id")), oid)
        await db("stats_requests").update_one(
            id_clauses(first(row, "stats_request_id", "request_id"), "request_id"),
            {"$set": {"assigned_supervisor_id": sid, "supervisor_id": sid}})
    await notify(oid, "dco", "Assignment Withdrawn", f"Your assignment for {fixture_label(row)} was withdrawn.",
                 "assignment_withdrawn", f"withdraw:{row.get('assignment_id')}", {"match_id": first(row, "match_id")})
    return {"success": True}


async def create_unlisted(sid: str, aliases: set, dco_id: str, fields: dict) -> dict:
    """A fixture that is not in the Match Centre: a real assignment the officer can accept and track."""
    doc, oid, ids = await _usable_officer(sid, aliases, dco_id)
    home, away, date = text(fields.get("home_team")), text(fields.get("away_team")), text(fields.get("match_date"))[:10]
    if not home or not away or not date or not text(fields.get("match_time")):
        raise HTTPException(status_code=422, detail="Home team, away team, date and kickoff time are required")
    kickoff = kickoff_of(date, fields.get("match_time"))
    if not kickoff or kickoff <= now_utc():
        raise HTTPException(status_code=422, detail="Choose a kickoff in the future")
    for other in await _engagements(ids):
        at = kickoff_of(other.get("match_date"), other.get("match_time"), other.get("match_timezone"))
        if at and abs(at - kickoff) < OVERLAP:
            raise HTTPException(status_code=409, detail="This officer has another match within 3 hours 30 minutes")
    row = _direct_row(sid, oid, match_id="", entity_type="club", request_type="club", source="supervisor",
                      home_team=home, away_team=away, match_date=date, match_time=text(fields.get("match_time"))[:5],
                      match_timezone="Africa/Lagos", venue_name=text(fields.get("venue")), venue=text(fields.get("venue")),
                      venue_state=text(fields.get("venue_state")), venue_lga=text(fields.get("venue_lga")),
                      venue_country=text(fields.get("venue_country")), match_type=text(fields.get("competition")),
                      competition=text(fields.get("competition")), competition_id=text(fields.get("competition_id")),
                      notes=text(fields.get("notes")))
    await db("dco_assignments").insert_one(row)
    await _join_team(sid, doc)
    await notify(oid, "dco", "New Assignment", f"You have been assigned to track {fixture_label(row)}. Accept or decline at least 2 hours before kickoff.",
                 "match_dco_assigned", f"sup-assign:{row['assignment_id']}")
    await notify("admin", "admin", "Officer Assigned by Supervisor",
                 f"{person_name(doc)} was assigned to {fixture_label(row)} (not in the Match Centre).",
                 "assignment_created", f"sup-assign:{row['assignment_id']}")
    return {"success": True, "assignment_id": row["assignment_id"]}


async def send_legacy(sid: str, aliases: set, legacy_id: str) -> dict:
    """An older supervisor record never reached the officer; turn it into a real assignment."""
    col = db("supervisor_assignments")
    item = await col.find_one({"$and": [id_clauses(legacy_id), {"supervisor_id": {"$in": list(aliases)}},
                                        {"sent_assignment_id": {"$exists": False}}]})
    if not item:
        raise HTTPException(status_code=404, detail="Record not found or already sent")
    result = await create_unlisted(sid, aliases, first(item, "dco_id", "dcoId"), {
        "home_team": first(item, "home_team", "homeTeam"), "away_team": first(item, "away_team", "awayTeam"),
        "match_date": first(item, "match_date", "matchDate"), "match_time": first(item, "match_time", "matchTime"),
        "venue": first(item, "venue"), "venue_state": first(item, "venueState", "venue_state"),
        "venue_lga": first(item, "venueLGA", "venue_lga"), "venue_country": first(item, "venueCountryName", "venueCountry"),
        "notes": first(item, "notes"),
    })
    await col.update_one({"_id": item["_id"]}, {"$set": {"sent_assignment_id": result["assignment_id"], "updated_at": now_utc()}})
    return result
# SECTION END: matches, coverage and assigning


# ==============================================================================
# SECTION START: team directory and overview
# ==============================================================================
async def team_directory(aliases: set) -> List[dict]:
    team = await team_docs(aliases)
    presence = await presence_map(team)
    work, _ = await supervised_work(aliases)
    submissions = await submission_rows(aliases, limit=500)
    result = []
    for doc in team:
        ids = aliases_of(doc, "dco_id", "data_scout_id")
        rows = [r for r in work if r["dco_id"] in ids]
        subs = [s for s in submissions if first(s, "dco_id", "scout_id") in ids]
        approved = sum(1 for s in subs if first(s, "status").lower() in ("approved", "verified", "completed", "paid"))
        returned = sum(1 for s in subs if first(s, "status").lower() == "rejected")
        upcoming = sorted((r for r in rows if r["status"] in OPEN_STATES and r["kickoff"]), key=lambda r: r["kickoff"])
        result.append({
            **dco_card(doc), "presence": presence.get(dco_key(doc)),
            "open": sum(1 for r in rows if r["status"] in OPEN_STATES),
            "completed": sum(1 for r in rows if r["status"] == "completed"),
            "declined": sum(1 for r in rows if r["status"] == "declined"),
            "submissions": len(subs), "approved": approved, "returned": returned,
            "approval_rate": round(approved * 100 / (approved + returned), 1) if approved + returned else None,
            "last_submission": iso(subs[0].get("submitted_at")) if subs else None,
            "next": upcoming[0] if upcoming else None,
        })
    result.sort(key=lambda d: ({"online": 0, "idle": 1}.get((d["presence"] or {}).get("state"), 2), d["name"]))
    return result


async def overview(aliases: set) -> dict:
    now = now_utc()
    room = await control_room(aliases)
    work, _ = await supervised_work(aliases)
    matches = await match_list(aliases)
    upcoming = sorted((m for m in matches if m["kickoff"] and aware(m["kickoff"]) + MATCH_SPAN >= now
                       and m["status"].lower() not in ("cancelled", "canceled", "completed")), key=lambda m: m["kickoff"])
    team = await team_docs(aliases)
    presence = await presence_map(team)
    today = now.date().isoformat()
    return {
        "server_time": iso(now),
        "counts": {
            "team": len(team), "team_limit": MAX_TEAM,
            "online": sum(1 for p in presence.values() if p["state"] == "online"),
            "matches_today": sum(1 for m in upcoming if m["match_date"] == today),
            "live": sum(1 for c in room["cards"] if c["live"] and c["live"]["status"] in ("live", "half_time")),
            "open": sum(1 for r in work if r["status"] in OPEN_STATES),
            "waiting_officer": sum(1 for r in work if r["status"] == "awaiting_officer"),
            "unaccepted": sum(1 for r in work if r["status"] == "assigned"),
        },
        "quality": await quality_figures(aliases),
        "alerts": room["alerts"][:12],
        "upcoming": upcoming[:6],
    }
# SECTION END: team directory and overview

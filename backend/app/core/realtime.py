"""
realtime.py
===========
Live updates for every dashboard and public page, over the WebSocket channels of
``core/websocket.py``.

The database is watched once, centrally, so nothing has to remember to "send" an update:
whoever writes (a member, an administrator, a DCO, a background job) the people concerned
are told, and their screen reloads what changed without a page refresh.

    notifications          →  {"type": "notification", ...}                      to the recipient
    any other change       →  {"type": "sync", "topics": [...], "collections": [...]}
                                 • to every account the changed document refers to
                                 • to the staff dashboards (admin, communications, customer care)
                                 • to the public pages, for public lists only

A "sync" message never carries data. ``collections`` names what changed; ``topics`` are the
sections of the supervisor / DCO dashboards that depend on it. The browser then reloads
through the normal API, which applies its usual permission checks.

A MongoDB change stream is used where the server supports it (replica set / Atlas). On a
stand-alone server the same collections are polled. Each worker process watches for its own
sockets, so several workers need no extra message broker.
"""
from __future__ import annotations

# ============================================================
# SECTION START: IMPORTS AND STATE
# ============================================================
import asyncio
import json
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Set

from bson import ObjectId

_database = None
_ws = None
_logger = None
_task: Optional[asyncio.Task] = None
_flush_task: Optional[asyncio.Task] = None
_pending: Dict[str, Dict[str, Set[str]]] = {}   # room -> {"topics": ..., "collections": ...} waiting to be sent
_dco_cache: Dict[str, tuple] = {}               # dco id -> (expires, supervisor ids, dco aliases)
MODE = "off"                                    # "stream" or "poll", for diagnostics
FLUSH_SECONDS = 1.0
POLL_SECONDS = 2.0
WIDE_POLL_EVERY = 3                             # the wider collection list is polled every third pass
_last_sent: Dict[str, float] = {}               # room -> when its last "sync" left (shared rooms are paced)
# ============================================================
# SECTION END: IMPORTS AND STATE
# ============================================================


# ============================================================
# SECTION START: WHAT IS WATCHED, AND FOR WHOM
# ============================================================
# collection -> sections of the supervisor / DCO dashboards that reload when it changes
WATCHED: Dict[str, tuple] = {
    "notifications": ("notifications",),
    "liveness_sessions": ("monitoring",),
    "live_matches": ("monitoring",),
    "stat_drafts": ("monitoring",),
    "matchday_lineups": ("monitoring", "matches"),
    "dco_assignments": ("assignments", "monitoring", "matches"),
    "stats_requests": ("assignments", "matches"),
    "matches": ("assignments", "matches"),
    "supervisor_dco_recruitments": ("matches",),
    "stat_submissions": ("reviews", "earnings", "assignments", "monitoring"),
    "supervisor_payout_requests": ("earnings",),
    "supervisor_chat_messages": ("messages",),
    "dcos": ("team",),
}
_DCO_TOPICS = {"assignments", "messages"}

# Written many times a minute while a match is tracked (heartbeats, live drafts). They are
# reported to the supervisors watching that match only; the live score has its own feed (/ws/live).
HIGH_FREQUENCY = frozenset({"liveness_sessions", "live_matches", "stat_drafts", "stat_draft_events", "stat_draft_players"})

# Housekeeping no screen shows.
IGNORED = frozenset({
    "counters", "seo_state", "match_centre_locks", "stats_request_locks", "registration_otps",
    "password_reset_otps", "verification_codes", "payment_intent_archive", "competition_abuse",
    "competition_email_verifications",
})

# Lists shown on the public pages. Only their names travel on /ws/public.
PUBLIC_COLLECTIONS = frozenset({
    "players", "clubs", "matches", "competitions", "competition_registrations", "leaderboard",
    "page_content", "announcements", "stat_submissions", "stat_submission_players", "player_stats",
    "platform_settings", "admin_settings", "level_catalogue", "venues", "matchday_lineups",
    "player_media", "club_squads",
})

# Staff dashboards see the whole platform: they are told about every change.
STAFF_ROOMS = ("user:admin", "role:communication_officer", "role:customer_care")
PUBLIC_ROOM = "public"

# Fields that name an account. Every account a changed document refers to is told about it.
ACCOUNT_FIELDS = frozenset({
    "user_id", "unique_id", "player_id", "club_id", "dco_id", "supervisor_id", "agent_id", "scout_id",
    "manager_id", "content_manager_id", "cm_id", "co_id", "cc_id", "data_scout_id", "assignee_id",
    "home_club_id", "away_club_id", "home_team_id", "away_team_id", "team_id", "current_club_id",
    "requesting_club_id", "requested_club_id", "awaiting_club_id", "assigned_dco_id",
    "assigned_supervisor_id", "assigned_agent_id", "assigned_scout_id", "player_user_id",
    "token_holder_id", "owner_unique_id", "sender_id", "recipient_id", "requested_by_id",
    "requested_by", "created_by", "assigned_by", "actor_id", "playerId", "clubId", "agentId",
    "scoutId", "dcoId", "dataScoutId", "userId", "senderId", "recipientId",
})
_MAX_ACCOUNTS_PER_CHANGE = 400

# Shared rooms hear about the whole platform, so their messages are paced: changes that
# arrive inside the interval are merged into the next message, never dropped.
ROOM_INTERVAL_SECONDS = {"public": 5.0, "user:admin": 3.0, "role:communication_officer": 3.0, "role:customer_care": 3.0}

# An update that only moves these fields (a heartbeat, a "last seen" stamp) changes nothing
# a screen shows; reacting to it would make an open dashboard reload itself in a loop.
VOLATILE_FIELDS = frozenset({
    "updated_at", "updatedAt", "last_seen", "last_seen_at", "last_active", "last_active_at", "last_activity",
    "last_activity_at", "last_login", "last_login_at", "last_heartbeat", "heartbeat_at", "last_ping",
    "last_ping_at", "last_synced_at", "last_checked_at", "last_swept_at", "views", "view_count", "profile_views",
})
_ROOM_PREFIXES = ("user:", "role:")
# ============================================================
# SECTION END: WHAT IS WATCHED, AND FOR WHOM
# ============================================================


# ============================================================
# SECTION START: SETUP AND SMALL HELPERS
# ============================================================
def setup(main_globals: dict) -> None:
    global _database, _ws, _logger
    _database = main_globals["database"]
    _ws = main_globals.get("ws_manager")
    _logger = main_globals.get("logger")


def _warn(message: str, *args: Any) -> None:
    if _logger is not None:
        _logger.warning(message, *args)


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _listening() -> bool:
    if not _ws:
        return False
    return any(sockets and (room == PUBLIC_ROOM or room.startswith(_ROOM_PREFIXES))
               for room, sockets in _ws.active_connections.items())


def _json(value: Any) -> str:
    def default(item: Any) -> str:
        if isinstance(item, datetime):
            stamp = item if item.tzinfo else item.replace(tzinfo=timezone.utc)
            return stamp.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        return str(item)

    return json.dumps(value, default=default)
# ============================================================
# SECTION END: SETUP AND SMALL HELPERS
# ============================================================


# ============================================================
# SECTION START: WHO IS CONCERNED BY A CHANGE
# ============================================================
def recipients_of_notification(doc: dict) -> Set[str]:
    """Every identifier a stored notification is addressed to."""
    keys = ("user_id", "unique_id", "player_id", "club_id", "dco_id", "supervisor_id")
    return {_text(doc.get(k)) for k in keys} - {""}


def accounts_in(doc: Any, _depth: int = 0, _found: Optional[Set[str]] = None) -> Set[str]:
    """Every account identifier a document refers to, including in nested lists (squads, line-ups)."""
    found: Set[str] = set() if _found is None else _found
    if _depth > 3 or len(found) >= _MAX_ACCOUNTS_PER_CHANGE:
        return found
    if isinstance(doc, dict):
        for key, value in doc.items():
            if key in ACCOUNT_FIELDS and isinstance(value, (str, int, ObjectId)):
                if _text(value):
                    found.add(_text(value))
            elif key == "_id" and _depth == 0 and _text(value):
                found.add(_text(value))            # an account document changed: tell that account
            elif isinstance(value, (dict, list)):
                accounts_in(value, _depth + 1, found)
    elif isinstance(doc, list):
        for item in doc[:300]:
            if isinstance(item, (dict, list)):
                accounts_in(item, _depth + 1, found)
    return found


async def _supervisors_of_dco(dco_id: str) -> tuple:
    """(supervisor ids, every id the DCO is known by)."""
    cached = _dco_cache.get(dco_id)
    if cached and cached[0] > time.monotonic():
        return cached[1], cached[2]
    clauses: List[dict] = [{"dco_id": dco_id}, {"user_id": dco_id}]
    if ObjectId.is_valid(dco_id):
        clauses.append({"_id": ObjectId(dco_id)})
    dco = await _database["dcos"].find_one({"$or": clauses}) or {}
    aliases = {_text(dco.get(k)) for k in ("dco_id", "user_id", "_id")} - {""} | {dco_id}
    supervisors = {_text(dco.get("supervisor_id"))} - {""}
    rows = await _database["dco_assignments"].find(
        {"assigned_dco_id": {"$in": list(aliases)}, "status": {"$in": ["assigned", "accepted", "in_progress", "pending_approval"]}},
        {"assigned_supervisor_id": 1}).limit(100).to_list(length=100)
    supervisors |= {_text(r.get("assigned_supervisor_id")) for r in rows} - {""}
    if len(_dco_cache) > 2000:
        _dco_cache.clear()
    _dco_cache[dco_id] = (time.monotonic() + 10, supervisors, aliases)
    return supervisors, aliases


async def concerned(collection: str, doc: dict) -> Dict[str, Set[str]]:
    """{"supervisors": ids, "dcos": ids} touched by one changed document."""
    supervisors: Set[str] = set()
    dcos: Set[str] = set()

    def take(source: dict) -> None:
        for key in ("supervisor_id", "assigned_supervisor_id"):
            if _text(source.get(key)):
                supervisors.add(_text(source[key]))
        for key in ("dco_id", "assigned_dco_id", "scout_id"):
            if _text(source.get(key)):
                dcos.add(_text(source[key]))

    take(doc)
    if collection == "liveness_sessions" and _text(doc.get("user_id")):
        dcos.add(_text(doc["user_id"]))
    if collection == "stats_requests":
        for child in (doc.get("player_requests") or []) + (doc.get("player_request_states") or []):
            if isinstance(child, dict):
                take(child)
    for value in doc.get("supervisor_ids") or []:
        supervisors.add(_text(value))
    if collection == "matchday_lineups" and _text(doc.get("match_id")):
        rows = await _database["dco_assignments"].find({"match_id": doc["match_id"]}).limit(100).to_list(length=100)
        for row in rows:
            take(row)

    for dco_id in list(dcos):
        found, aliases = await _supervisors_of_dco(dco_id)
        supervisors |= found
        dcos |= aliases
    return {"supervisors": supervisors - {""}, "dcos": dcos - {""}}
# ============================================================
# SECTION END: WHO IS CONCERNED BY A CHANGE
# ============================================================


# ============================================================
# SECTION START: SENDING
# ============================================================
async def _send_notification(doc: dict) -> None:
    payload = _json({
        "type": "notification", "id": _text(doc.get("_id")), "title": doc.get("title") or "",
        "message": doc.get("message") or "", "kind": doc.get("type") or "",
        "match_id": doc.get("match_id"), "action_url": doc.get("action_url"),
    })
    sent: set = set()
    for identifier in recipients_of_notification(doc):
        for socket in list(_ws.active_connections.get(f"user:{identifier}", [])):
            if id(socket) in sent:          # one person, several identifiers: tell them once
                continue
            sent.add(id(socket))
            await _ws.send_personal_message(payload, socket)


def _queue(room: str, topics: Iterable[str] = (), collection: str = "") -> None:
    if not _ws.active_connections.get(room):
        return
    entry = _pending.setdefault(room, {"topics": set(), "collections": set()})
    entry["topics"].update(topics)
    if collection:
        entry["collections"].add(collection)


async def handle_change(collection: str, doc: dict, inserted: bool, deleted: bool = False) -> None:
    """Tell everyone concerned by one changed document. ``doc`` is empty for a deletion."""
    if collection in IGNORED or collection.startswith("system.") or not _listening():
        return
    if not doc and not deleted:
        return

    if collection == "notifications":
        if inserted and doc:
            await _send_notification(doc)
        # A notification that was read or removed moves the unread count on the recipient's
        # other tabs; the staff inbox reloads too.
        for identifier in recipients_of_notification(doc or {}):
            _queue(f"user:{identifier}", ("notification", "notifications"), collection)
        for room in STAFF_ROOMS:
            _queue(room, ("notification",), collection)
        return

    topics = set(WATCHED.get(collection, ()))

    # 1. Supervisors and their officers (sections of those two dashboards).
    if topics and doc:
        who = await concerned(collection, doc)
        for identifier in who["supervisors"]:
            _queue(f"user:{identifier}", topics, collection)
        if topics & _DCO_TOPICS:
            for identifier in who["dcos"]:
                _queue(f"user:{identifier}", topics & _DCO_TOPICS, collection)

    if collection in HIGH_FREQUENCY:
        return

    # 2. Every account the document refers to (player, club, scout, agent, manager ...).
    if doc:
        for identifier in accounts_in(doc):
            _queue(f"user:{identifier}", (), collection)

    # 3. Staff dashboards.
    for room in STAFF_ROOMS:
        _queue(room, (), collection)

    # 4. Public pages — names of public lists only.
    if collection in PUBLIC_COLLECTIONS:
        _queue(PUBLIC_ROOM, (), collection)


async def _flush_loop() -> None:
    """Changes arriving together (a busy match) are sent as one message."""
    while True:
        await asyncio.sleep(FLUSH_SECONDS)
        if not _pending:
            continue
        now = time.monotonic()
        batch = {room: entry for room, entry in _pending.items()
                 if now - _last_sent.get(room, 0.0) >= ROOM_INTERVAL_SECONDS.get(room, 0.0)}
        for room in batch:
            _pending.pop(room, None)
            if room in ROOM_INTERVAL_SECONDS:
                _last_sent[room] = now
        for room, entry in batch.items():
            try:
                collections = sorted(entry["collections"])
                message = {"type": "sync", "topics": collections if room == PUBLIC_ROOM else sorted(entry["topics"]),
                           "collections": collections}
                await _ws.broadcast(_json(message), room)
            except Exception as exc:
                _warn("Live update to %s failed: %s", room, exc)
# ============================================================
# SECTION END: SENDING
# ============================================================


# ============================================================
# SECTION START: WATCHING THE DATABASE
# ============================================================
async def _stream() -> None:
    global MODE
    pipeline = [{"$match": {"operationType": {"$in": ["insert", "update", "replace", "delete"]},
                            "ns.coll": {"$nin": sorted(IGNORED)}}}]
    async with _database.watch(pipeline, full_document="updateLookup") as changes:
        MODE = "stream"
        async for change in changes:
            try:
                operation = change["operationType"]
                if operation == "update" and change["ns"]["coll"] not in WATCHED:
                    touched = set((change.get("updateDescription") or {}).get("updatedFields") or {})
                    removed = (change.get("updateDescription") or {}).get("removedFields") or []
                    if touched and not removed and touched <= VOLATILE_FIELDS:
                        continue
                await handle_change(change["ns"]["coll"], change.get("fullDocument") or {},
                                    operation == "insert", operation == "delete")
            except Exception as exc:
                _warn("Live change could not be processed: %s", exc)


async def _poll_names() -> List[str]:
    """Collections polled on a stand-alone server: the watched ones, then every other visible one."""
    try:
        names = await _database.list_collection_names()
    except Exception:
        names = []
    extra = [n for n in names if n not in WATCHED and n not in IGNORED and n not in HIGH_FREQUENCY
             and not n.startswith("system.")]
    return sorted(extra)


async def _poll() -> None:
    global MODE
    MODE = "poll"
    since = datetime.now(timezone.utc)
    wide_since = since
    seen: Dict[str, float] = {}
    passes = 0
    extra: List[str] = []
    while True:
        await asyncio.sleep(POLL_SECONDS)
        if not _listening():
            since = wide_since = datetime.now(timezone.utc)
            continue
        passes += 1
        started = datetime.now(timezone.utc)
        wide = passes % WIDE_POLL_EVERY == 0
        if wide and (not extra or passes % (WIDE_POLL_EVERY * 20) == 0):
            extra = await _poll_names()
        names = list(WATCHED) + (extra if wide else [])
        for name in names:
            try:
                window = (wide_since if name not in WATCHED else since) - timedelta(seconds=2)
                fields = ("created_at",) if name == "notifications" else ("updated_at", "created_at", "submitted_at")
                rows = await _database[name].find(
                    {"$or": [{field: {"$gt": window}} for field in fields]}).limit(200).to_list(length=200)
                for doc in rows:
                    key = f"{name}:{doc.get('_id')}:{doc.get('updated_at') or doc.get('submitted_at') or doc.get('created_at')}"
                    if key in seen:
                        continue
                    seen[key] = time.monotonic()
                    await handle_change(name, doc, True)
            except Exception as exc:
                _warn("Live polling of %s failed: %s", name, exc)
        since = started
        if wide:
            wide_since = started
        cutoff = time.monotonic() - 120
        for key in [k for k, at in seen.items() if at < cutoff]:
            seen.pop(key, None)


async def _run() -> None:
    while True:
        try:
            await _stream()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if getattr(exc, "code", None) in (40573, 40324) or "replica set" in str(exc).lower():
                _warn("Change streams are not available on this MongoDB server; polling for live updates instead.")
                await _poll()
            _warn("Live update watcher stopped (%s); restarting.", exc)
            await asyncio.sleep(5)


def start() -> None:
    global _task, _flush_task
    if _database is None or _ws is None or (_task and not _task.done()):
        return
    _task = asyncio.create_task(_run())
    _flush_task = asyncio.create_task(_flush_loop())


async def stop() -> None:
    for task in (_task, _flush_task):
        if task:
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
# ============================================================
# SECTION END: WATCHING THE DATABASE
# ============================================================

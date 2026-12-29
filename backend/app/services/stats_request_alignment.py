"""
Shared match identity, kickoff-window and duplicate-request rules for EnejiStats.
All stats-request submitters import this module so the rules cannot drift by role.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from datetime import datetime, date, time, timedelta, timezone
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from services import positions as _positions

logger = logging.getLogger(__name__)


def _clean(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip()).casefold()


def canonical_match_id(match_date: Any, home_team: Any, away_team: Any) -> str:
    """Stable fallback ID shared by every role for the same dated, ordered fixture."""
    teams = sorted((_clean(home_team), _clean(away_team)))
    raw = "|".join((_clean(match_date), teams[0], teams[1]))
    if not all((_clean(match_date), _clean(home_team), _clean(away_team))):
        raise ValueError("Match date, home team and away team are required to identify a match")
    return "MAT-" + hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20].upper()


def kickoff_datetime(match_date: Any, match_time: Any, match_timezone: Any = None) -> datetime:
    date_text = str(match_date or "").strip()
    time_text = str(match_time or "").strip()
    if not date_text or not time_text:
        raise ValueError("Match date and kickoff time are required")
    dt_text = date_text if "T" in date_text else f"{date_text}T{time_text}"
    if "T" in date_text and not time_text:
        dt_text = date_text
    try:
        dt = datetime.fromisoformat(dt_text.replace("Z", "+00:00"))
    except ValueError:
        try:
            d = date.fromisoformat(date_text[:10])
            t = time.fromisoformat(time_text)
            dt = datetime.combine(d, t)
        except Exception:
            try:
                from datetime import datetime as _dt
                t = _dt.strptime(time_text, "%I:%M %p").time()
                dt = datetime.combine(date.fromisoformat(date_text[:10]), t)
            except Exception as exc:
                raise ValueError("Invalid match date or kickoff time") from exc
    if dt.tzinfo is None:
        tz_name = str(match_timezone or "Africa/Lagos").strip() or "Africa/Lagos"
        try:
            dt = dt.replace(tzinfo=ZoneInfo(tz_name))
        except ZoneInfoNotFoundError as exc:
            raise ValueError(f"Unknown match timezone: {tz_name}") from exc
    return dt.astimezone(timezone.utc)


# The officer's timetable for one assignment. The DCO dashboard shows the same times
# (frontend-src/dashboards/dco/tabs/assignments/logic.ts); change them together.
RESPOND_BEFORE_KICKOFF = timedelta(hours=2)      # accept or decline at least this long before kickoff
LATE_RESPONSE_WINDOW = timedelta(minutes=30)     # work assigned inside those two hours: this long, never past kickoff
CLOCK_TOLERANCE = timedelta(seconds=30)          # a phone clock a few seconds fast must not lock an officer out


def respond_deadline(kickoff: datetime, assigned_at: Optional[datetime] = None) -> datetime:
    """The last moment an officer may accept or decline an assignment.

    Two hours before kickoff. An assignment made later than that (or within 30 minutes of it) keeps
    30 minutes from the moment it was made, but never runs past kickoff."""
    normal = kickoff - RESPOND_BEFORE_KICKOFF
    if assigned_at is None:
        return normal
    if assigned_at.tzinfo is None:
        assigned_at = assigned_at.replace(tzinfo=timezone.utc)      # Mongo returns naive UTC
    if assigned_at <= normal - LATE_RESPONSE_WINDOW:
        return normal
    return min(kickoff, max(normal, assigned_at + LATE_RESPONSE_WINDOW))


def kickoff_reached(kickoff: Optional[datetime], now: datetime) -> bool:
    """Whether the match clock may run: never before the scheduled kickoff. An unknown kickoff does not block."""
    return kickoff is None or now >= kickoff - CLOCK_TOLERANCE


def assignment_kickoff(*sources: Any) -> Optional[datetime]:
    """Kickoff from the first source (fixture, request, assignment…) that carries a usable date and time."""
    for source in sources:
        if not isinstance(source, dict):
            continue
        day = source.get("match_date") or source.get("matchDate")
        clock = source.get("match_time") or source.get("matchTime")
        if not day or not clock:
            continue
        try:
            return kickoff_datetime(str(day)[:10], str(clock)[:5], source.get("match_timezone"))
        except ValueError:
            continue
    return None


def validate_stats_window(match_date: Any, match_time: Any, match_timezone: Any,
                          minimum_hours: int, maximum_hours: int,
                          now: Optional[datetime] = None) -> datetime:
    kickoff = kickoff_datetime(match_date, match_time, match_timezone)
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    hours = (kickoff - current.astimezone(timezone.utc)).total_seconds() / 3600
    if hours < minimum_hours or hours > maximum_hours:
        raise ValueError(
            f"This stats request can only be submitted {minimum_hours} to {maximum_hours} hours before kickoff. "
            f"Time remaining: {max(0, hours):.2f} hours."
        )
    return kickoff


async def resolve_match_id(match_date: Any, home_team: Any, away_team: Any,
                           supplied_match_id: Any = None,
                           collections: Iterable[Any] = ()) -> str:
    """Prefer a verified registered fixture ID; otherwise return the shared stable ID.

    A date-and-teams lookup prefers a live fixture over a cancelled one, so a
    rebooked match is found. A cancelled ID is returned only when nothing else
    matches; submit routes then refuse it with match_is_cancelled."""
    supplied = str(supplied_match_id or "").strip()
    home, away = str(home_team or "").strip(), str(away_team or "").strip()
    date_text = str(match_date or "").strip()
    cancelled_id = ""
    for col in collections:
        if col is None:
            continue
        try:
            if supplied:
                doc = await col.find_one({"match_id": supplied})
                if doc and doc.get("match_id"):
                    return str(doc["match_id"])
                if len(supplied) == 24:
                    try:
                        from bson import ObjectId
                        doc = await col.find_one({"_id": ObjectId(supplied)})
                        if doc:
                            return str(doc.get("match_id") or canonical_match_id(
                                doc.get("match_date") or doc.get("date"),
                                doc.get("home_team"), doc.get("away_team")))
                    except Exception:
                        pass
            for h, a in ((home, away), (away, home)):
                docs = await col.find({
                    "match_date": date_text,
                    "home_team": {"$regex": "^" + re.escape(h) + "$", "$options": "i"},
                    "away_team": {"$regex": "^" + re.escape(a) + "$", "$options": "i"},
                }).limit(50).to_list(length=50)
                for doc in docs:
                    if not doc.get("match_id"):
                        continue
                    if str(doc.get("status") or "").strip().lower() not in ("cancelled", "canceled"):
                        return str(doc["match_id"])
                    cancelled_id = cancelled_id or str(doc["match_id"])
        except Exception:
            continue
    return cancelled_id or canonical_match_id(date_text, home, away)


async def match_is_cancelled(collections: Iterable[Any], match_id: str) -> bool:
    """Whether any registered fixture with this ID is cancelled."""
    for col in collections:
        if col is None or not match_id:
            continue
        doc = await col.find_one({"match_id": match_id,
                                  "status": {"$in": ["cancelled", "Cancelled", "canceled", "Canceled"]}})
        if doc:
            return True
    return False


# One active coverage per (match, player) and per (match, club team statistics).
# Cancelled and Rejected release the claim; Completed keeps it.
RELEASED_STATUSES = ("Rejected", "rejected", "Cancelled", "cancelled", "canceled", "Canceled", "declined", "Declined")
_PLAYER_TRACKING = ("player_only", "club_and_players")
_TEAM_TRACKING = ("club_only", "club_and_players")
CLAIM_INDEX = "uniq_stats_claim_keys"
# Both submit routes write claim_keys, so the old per-player index is no longer created.
# An existing one is removed only by migrate_stats_claims.py.
ROUTES_WRITE_CLAIM_KEYS = True


def _released(value: Any) -> bool:
    return str(value or "").strip() in RELEASED_STATUSES


def _children(doc: dict) -> list:
    return doc.get("player_requests") or doc.get("player_request_states") or []


def _started(child: dict) -> bool:
    status = str(child.get("status") or "pending").lower()
    return status != "pending" and not _released(child.get("status"))


def _payers(row: dict) -> set:
    ids = {str(row.get("token_holder_id") or "")}
    ids |= {str(h.get("club_id") or "") for h in row.get("co_token_holders") or []}
    return ids - {""}


def paid_player_row(record: dict, child: dict) -> bool:
    """Whether a shared-roster player belongs to a club that paid for players.
    A roster entry is information only until this is true."""
    club = str(child.get("club_id") or "")
    if "player_allowances" in record:
        return bool(club) and club in (record.get("player_allowances") or {})
    return (str(record.get("tracking_type") or "").lower() in _PLAYER_TRACKING
            and bool(_payers(record)) and (not club or club in _payers(record)))


def places_taken(record: dict, club_id: str) -> int:
    """Roster rows of this club that are assigned, in progress or completed. Each one
    uses a place the club paid for, the same as a place moved to a separate request."""
    counts = [0]
    for name in ("player_requests", "player_request_states"):   # written one after the other
        counts.append(sum(str(c.get("club_id") or "") == club_id and _started(c)
                          for c in record.get(name) or []))
    return max(counts)


async def find_duplicate_stats_request(collection: Any, match_id: str,
                                       player_id: Any = None,
                                       club_id: Any = None,
                                       match_date: Any = None,
                                       home_team: Any = None,
                                       away_team: Any = None,
                                       requester_club_ids: Optional[set] = None,
                                       ignore_id: Any = None) -> Optional[dict]:
    """Find an active request for this fixture/player or fixture/club, including legacy rows."""
    if collection is None or not match_id:
        return None
    fixture_clauses = [{"match_id": match_id}]
    if match_date and home_team and away_team:
        for home, away in ((home_team, away_team), (away_team, home_team)):
            fixture_clauses.append({
                "match_date": str(match_date),
                "home_team": {"$regex": "^" + re.escape(str(home).strip()) + "$", "$options": "i"},
                "away_team": {"$regex": "^" + re.escape(str(away).strip()) + "$", "$options": "i"},
            })
    clauses = [{"$or": fixture_clauses}, {"status": {"$nin": list(RELEASED_STATUSES)}}]
    if player_id:
        pid = str(player_id)
        clauses.append({"$or": [
            {"player_id": pid}, {"user_id": pid}, {"player_ids": pid},
            {"player_request_states.player_id": pid},
        ]})
    elif club_id:
        cid = str(club_id)
        # A shared match record is filed under one club: also find it for any
        # other club that paid for team tracking on it.
        clauses.append({"$or": [{"club_id": cid}, {"user_id": cid},
                                {"team_holder_ids": {"$in": sorted({cid, *(requester_club_ids or ())})}}]})
        # Player-only requests submitted on behalf of a club must not block a
        # later club-level request for the same fixture.
        clauses.append({"$nor": [
            {"entity_type": "player"},
            {"requester_type": "player"},
            {"request_type": "player"},
            {"submitted_by_role": "player"},
        ]})
    if ignore_id is not None:
        clauses.append({"_id": {"$ne": ignore_id}})
    query = {"$and": clauses}
    try:
        cursor = collection.find(query).sort("submitted_at", -1).limit(100)
        rows = await cursor.to_list(length=100)
    except Exception:
        row = await collection.find_one(query)
        rows = [row] if row else []
    ids = requester_club_ids
    if ids is None:
        # A player asking about themselves has no stake in a club's shared record.
        ids = set() if player_id else {str(club_id)} if club_id else None
    for row in rows:
        if blocks_requester(row, ids, player_id):
            return row
    return None


def blocks_requester(row: dict, club_ids: Optional[set], player_id: Any = None) -> bool:
    """Whether a stored row counts as this requester's own coverage.

    Cancelled and Rejected parents and player rows never count. A Match Centre
    record is shared by both sides of a fixture and lists both lineups, so a
    roster entry only counts for a player whose club paid for it.
    """
    if _released(row.get("status")):
        return False
    mine = [c for c in _children(row) if player_id and str(c.get("player_id")) == str(player_id)]
    if mine and all(_released(c.get("status")) for c in mine):
        return False
    shared = row.get("source") == "match_centre"
    if not player_id and not shared and row.get("team_cancelled_at"):
        return False
    if not shared or club_ids is None:
        return True
    ids = {str(v) for v in club_ids}
    if not player_id:
        # Team statistics: covered only for a club that paid for them.
        if "team_holder_ids" in row:
            return bool(ids & {str(v) for v in row.get("team_holder_ids") or []})
        return bool(ids & _payers(row))
    if "player_allowances" not in row:
        # Older record: only a club that paid for player tracking is covered by it.
        return str(row.get("tracking_type") or "").lower() in _PLAYER_TRACKING and bool(ids & _payers(row))
    payers = set(row.get("player_allowances") or {})
    for child in mine:
        if not _started(child):
            continue
        owner = str(child.get("club_id") or "")
        if owner:
            if owner in payers:
                return True
        elif payers and (not ids or ids & payers):   # row saved before club_id was stored
            return True
    return False


def covers_player(row: dict, identity_ids: Iterable[Any], club_ids: Optional[set]) -> bool:
    """blocks_requester for a player known by several IDs. Only the IDs the row
    actually stores are tested, so another alias cannot hide a cancelled player row."""
    stored = [row.get("player_id"), row.get("user_id"), *(row.get("player_ids") or [])]
    stored += [c.get("player_id") for c in (row.get("player_requests") or [])
               + (row.get("player_request_states") or [])]
    present = {str(v) for v in stored if v} & {str(v) for v in identity_ids}
    return any(blocks_requester(row, club_ids, pid) for pid in present)


def claim_keys_for(doc: dict) -> list:
    """The claims a request should hold right now."""
    match_id = str(doc.get("match_id") or "")
    if not match_id or _released(doc.get("status")):
        return []
    children = _children(doc)
    kind = str(doc.get("tracking_type") or "").lower()
    teams, players = [], []
    if doc.get("source") == "match_centre":
        if not doc.get("tokens_released_at"):
            if "team_holder_ids" in doc:
                teams = [str(v) for v in doc.get("team_holder_ids") or []]
            elif kind in _TEAM_TRACKING:
                teams = sorted(_payers(doc))
            for child in children:
                taken = paid_player_row(doc, child) and not _released(child.get("status")) and (
                    "player_allowances" not in doc or _started(child))
                if taken:
                    players.append(child.get("player_id"))
    else:
        if children:
            players = [c.get("player_id") for c in children if not _released(c.get("status"))]
        else:
            players = [doc.get("player_id")] + list(doc.get("player_ids") or [])
        types = [str(doc.get(k) or "").lower() for k in
                 ("entity_type", "requester_type", "request_type", "submitted_by_role")]
        player_request = ("player" in types or kind == "player_only"
                          or (not kind and any([doc.get("player_id"), doc.get("player_ids"), children])))
        club = str(doc.get("club_id") or doc.get("user_id") or "")
        if club and not player_request and not doc.get("team_cancelled_at"):
            teams = [club]
    keys = [f"T|{match_id}|{c}" for c in teams if c] + [f"P|{match_id}|{p}" for p in players if p]
    return list(dict.fromkeys(keys))


def claim_fields(doc: dict) -> dict:
    """Merge into a new request before insert; the unique index then makes the claim atomic.
    Never stores an empty array, which a unique multikey index would treat as a value."""
    keys = claim_keys_for(doc)
    return {"claim_keys": keys} if keys else {}


async def release_claims(requests: Any, doc_id: Any) -> None:
    """Drop the claims a request no longer needs (all of them, or one player's).
    The write only applies if the claims are still the ones read, so a key added in
    between is never lost. An empty array is never stored."""
    for _ in range(10):
        doc = await requests.find_one({"_id": doc_id})
        held = list((doc or {}).get("claim_keys") or [])
        if not held:
            return
        wanted = set(claim_keys_for(doc))
        keep = [k for k in held if k in wanted]
        if keep == held:
            return
        update = {"$set": {"claim_keys": keep}} if keep else {"$unset": {"claim_keys": ""}}
        result = await requests.update_one({"_id": doc_id, "claim_keys": held}, update)
        if result.matched_count:
            return
    logger.error("Stats claims of %s kept changing; stale claims were not released", doc_id)


async def sync_claim_keys(requests: Any, doc_id: Any) -> list:
    """Take every claim an existing request should hold. Returns the keys another
    request already holds; those are logged and left with their current owner."""
    doc = await requests.find_one({"_id": doc_id})
    if not doc:
        return []
    await release_claims(requests, doc_id)
    conflicts = []
    for key in claim_keys_for(doc):
        try:     # a request cancelled or rejected meanwhile must not get a claim back
            await requests.update_one({"_id": doc_id, "status": {"$nin": list(RELEASED_STATUSES)}},
                                      {"$addToSet": {"claim_keys": key}})
        except Exception as exc:
            if not is_duplicate_key_error(exc):
                raise
            conflicts.append(key)
            logger.error("Stats claim %s is already held; request %s does not get it", key, doc.get("reference_id"))
    await release_claims(requests, doc_id)     # drops anything that stopped applying meanwhile
    return conflicts


async def find_claims(requests: Any, match_id: str, *, player_ids: Iterable[Any] = (),
                      team_club_id: Any = None, requester_club_ids: Optional[set] = None,
                      match_date: Any = None, home_team: Any = None, away_team: Any = None,
                      ignore_id: Any = None) -> list:
    """Every player (and the team) already covered, with the reference that covers each.
    Checks claim keys first, then rows saved before claim keys existed.
    ``ignore_id`` leaves one record out (the one being assigned)."""
    club_ids = {str(v) for v in (requester_club_ids or ())}
    if team_club_id:
        club_ids.add(str(team_club_id))
    wanted = [("player", str(p), [f"P|{match_id}|{p}"]) for p in dict.fromkeys(player_ids) if p]
    if team_club_id:
        wanted.append(("team", str(team_club_id), [f"T|{match_id}|{c}" for c in sorted(club_ids)]))
    blocked = []
    for kind, value, keys in wanted:
        query = {"claim_keys": {"$in": keys}, "status": {"$nin": list(RELEASED_STATUSES)}}
        if ignore_id is not None:
            query["_id"] = {"$ne": ignore_id}
        row = await requests.find_one(query)
        if not row:
            row = await find_duplicate_stats_request(
                requests, match_id, player_id=value if kind == "player" else None,
                club_id=value if kind == "team" else None, match_date=match_date,
                home_team=home_team, away_team=away_team, requester_club_ids=club_ids,
                ignore_id=ignore_id)
        if not row:
            continue
        child = next((c for c in _children(row) if kind == "player" and str(c.get("player_id")) == value), None)
        blocked.append({"kind": kind, ("player_id" if kind == "player" else "club_id"): value,
                        "reference_id": (child or {}).get("reference_id") or row.get("reference_id")
                                        or row.get("request_id"),
                        "status": (child or row).get("status") or "Pending"})
    return blocked


def duplicate_claim_detail(match_id: str, blocked: list) -> dict:
    """409 body naming every blocked player and team, with the reference covering each."""
    parts = [f"{'player ' + b['player_id'] if b['kind'] == 'player' else 'team statistics'}"
             f" (reference {b.get('reference_id') or 'unknown'})" for b in blocked]
    message = ("A stats request already exists in this match for " + ", ".join(parts) + "."
               if parts else "A stats request already exists for this player and match.")
    detail = {"code": "DUPLICATE_STATS_REQUEST", "message": message, "match_id": match_id, "blocked": blocked}
    if blocked:
        detail.update(reference_id=blocked[0].get("reference_id"), status=blocked[0].get("status"))
    return detail


async def ensure_stats_request_indexes(collection: Any) -> None:
    """Unique indexes close the concurrent-submit race. Failures are logged.
    Indexes are only ever removed by migrate_stats_claims.py."""
    if collection is None:
        return
    try:
        await collection.create_index(
            [("claim_keys", 1)], unique=True,
            partialFilterExpression={"claim_keys": {"$exists": True}}, name=CLAIM_INDEX)
    except Exception:
        logger.exception("Could not create the stats claim index; run migrate_stats_claims.py")
    if ROUTES_WRITE_CLAIM_KEYS:
        return
    try:
        await collection.create_index(
            [("match_id", 1), ("player_id", 1)], unique=True,
            partialFilterExpression={"match_id": {"$type": "string"}, "player_id": {"$type": "string"}},
            name="uniq_stats_request_match_player")
    except Exception:
        logger.exception("Could not create the per-player index; a stale one may exist "
                         "(run migrate_stats_claims.py)")


async def acquire_submit_lock(collection: Any, key: str, ttl_seconds: int = 120) -> bool:
    """Atomic lock on ``_id``. False if held; a lock older than its expiry is taken over.
    Release with ``delete_one({"_id": key})``."""
    now = datetime.now(timezone.utc)
    await collection.delete_one({"_id": key, "expires_at": {"$lte": now}})
    try:
        await collection.insert_one({"_id": key, "created_at": now,
                                     "expires_at": now + timedelta(seconds=ttl_seconds)})
    except Exception as exc:
        if is_duplicate_key_error(exc):
            return False
        raise
    return True


def is_duplicate_key_error(exc: Exception) -> bool:
    return getattr(exc, "code", None) == 11000 or "duplicate key" in str(exc).casefold()

async def resolve_registered_venue(collection: Any, venue_id: Any) -> Optional[dict]:
    """Resolve a selected venue against the auth registration collection."""
    value = str(venue_id or '').strip()
    if collection is None or not value:
        return None
    clauses = [{'venue_id': value}, {'id': value}]
    try:
        from bson import ObjectId
        clauses.insert(0, {'_id': ObjectId(value)})
    except Exception:
        pass
    try:
        doc = await collection.find_one({'$or': clauses})
    except Exception:
        doc = None
    if not doc:
        return None
    name = str(doc.get('venue_name') or doc.get('name') or doc.get('stadium') or doc.get('ground_name') or doc.get('field_name') or '').strip()
    address = str(doc.get('full_address') or doc.get('address') or doc.get('venue_address') or doc.get('stadium_address') or doc.get('ground_address') or doc.get('field_address') or '').strip()
    if not name:
        return None
    return {
        'venue_id': str(doc.get('venue_id') or doc.get('id') or doc.get('_id') or value),
        'venue_name': name, 'venue_address': address, 'venue_detailed_address': address,
        'venue_country': doc.get('country') or '', 'venue_country_code': str(doc.get('country_code') or '').upper(),
        'venue_state': doc.get('state') or doc.get('region') or doc.get('province') or '',
        'venue_region': doc.get('region') or '', 'venue_province': doc.get('province') or doc.get('county') or '',
        'venue_lga': doc.get('lga') or doc.get('local_area') or doc.get('subregion') or '',
        'venue_city': doc.get('city') or doc.get('town') or '',
        'venue_type': doc.get('venue_type') or '', 'venue_capacity': doc.get('capacity'),
        'venue_gps_lat': doc.get('gps_lat'), 'venue_gps_lng': doc.get('gps_lng'),
        'venue_photo_url': doc.get('photo_url') or '',
    }


async def resolve_registered_club(collection: Any, club_id: Any = None, club_name: Any = None) -> Optional[dict]:
    """Resolve a club selected from the registration-backed public directory."""
    value = str(club_id or '').strip()
    name = str(club_name or '').strip()
    if collection is None:
        return None
    clauses = []
    if value:
        clauses.extend([{'club_id': value}, {'user_id': value}, {'id': value}])
        try:
            from bson import ObjectId
            clauses.insert(0, {'_id': ObjectId(value)})
        except Exception:
            pass
    elif name:
        import re
        safe = re.escape(name)
        clauses.extend([{'club_name': {'$regex': '^' + safe + '$', '$options': 'i'}}, {'name': {'$regex': '^' + safe + '$', '$options': 'i'}}])
    if not clauses:
        return None
    try:
        doc = await collection.find_one({'$or': clauses})
    except Exception:
        doc = None
    if not doc:
        return None
    return {
        'club_id': str(doc.get('club_id') or doc.get('user_id') or doc.get('_id') or ''),
        'club_name': str(doc.get('club_name') or doc.get('full_name') or doc.get('name') or ''),
        'country': doc.get('country') or '', 'state': doc.get('state') or doc.get('region') or '',
        'lga': doc.get('lga') or '', 'city': doc.get('city') or doc.get('town') or '',
        'primary_ground_id': doc.get('primary_ground_id') or '',
    }
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Request card hydration
# ==============================================================================
_VENUE_KEYS = ("venue_name", "venue_address", "venue_detailed_address", "venue_country",
               "venue_country_code", "venue_state", "venue_lga", "venue_city")
_JERSEY_KEYS = ("jersey_number", "jersey_no", "jersey", "shirt_number", "squad_number", "kit_number")


def _blank(value: Any) -> bool:
    return value is None or value == [] or (isinstance(value, str)
            and value.strip().casefold() in ("", "not provided"))


def _first(doc: Optional[dict], *keys: str) -> Any:
    for key in keys:
        value = (doc or {}).get(key)
        if not _blank(value):
            return value
    return None


def _person_name(doc: Optional[dict]) -> str:
    return str(_first(doc, "full_name", "name", "club_name") or " ".join(
        str(v) for v in (_first(doc, "first_name", "firstName"), _first(doc, "last_name", "lastName")) if v))


# Registration (auth.py) saves preferred_position / position_category / player_level;
# profile edits and older records use the other names.
POSITION_KEYS = ("primary_position", "preferred_position", "preferredPosition", "position", "playing_position")
CATEGORY_KEYS = ("playing_category", "playingCategory", "player_category", "category",
                 "player_level", "playerLevel")


def player_profile_fields(player: Optional[dict]) -> dict:
    """The one place a registered player's position and category are read."""
    info = _positions.profile_positions(player)
    # The registered primary position as a code (LB, CM, ST …). The category is only a
    # last resort for records registered before positions were captured.
    return {"player_position": info["primary_position"] or str(_first(player, "position_category") or ""),
            "registered_position": info["primary_position"],
            "secondary_positions": info["secondary_positions"],
            "position_category": info["position_category"],
            "position_display": info["position_display"],
            "player_category": str(_first(player, *CATEGORY_KEYS) or "")}


async def _index(collection: Any, values: set, fields: tuple) -> dict:
    """One query per collection; returns {any identifier: document}."""
    values = {str(v) for v in values if not _blank(v)}
    if collection is None or not values:
        return {}
    clauses = [{field: {"$in": list(values)}} for field in fields]
    try:
        from bson import ObjectId
        oids = [ObjectId(v) for v in values if ObjectId.is_valid(v)]
        if oids:
            clauses.append({"_id": {"$in": oids}})
        docs = await collection.find({"$or": clauses}).to_list(length=5000)
    except Exception:
        return {}
    found = {}
    for doc in docs:
        for field in (*fields, "_id"):
            if not _blank(doc.get(field)):
                found[str(doc[field])] = doc
    return found


async def hydrate_stats_rows(rows: list, *, players=None, clubs=None, matches=None, venues=None,
                             dcos=None, supervisors=None, squads=None, lineups=None) -> list:
    """Fill blank request-card fields from the registered records. Stored values are never
    overwritten and nothing is written back to the database."""
    match_map = await _index(matches, {r.get("match_id") for r in rows}, ("match_id",))
    for row in rows:
        match = match_map.get(str(row.get("match_id"))) or {}
        for key, aliases in {
            "match_date": ("match_date", "date"), "match_time": ("match_time", "kickoff_time", "time"),
            "match_timezone": ("match_timezone", "timezone"), "match_type": ("match_type", "competition"),
            "home_team": ("home_team", "home_club_name"), "away_team": ("away_team", "away_club_name"),
            "home_club_id": ("home_club_id", "home_team_id"), "away_club_id": ("away_club_id", "away_team_id"),
            "venue_id": ("venue_id",), "venue_name": ("venue_name", "venue"),
            "venue_address": ("venue_address", "venue"), "venue_detailed_address": ("venue_detailed_address",),
            "venue_country": ("venue_country", "country"), "venue_country_code": ("venue_country_code", "country_code"),
            "venue_state": ("venue_state", "state"), "venue_lga": ("venue_lga", "lga"),
            "venue_city": ("venue_city", "city"),
        }.items():
            if _blank(row.get(key)) and _first(match, *aliases) is not None:
                row[key] = _first(match, *aliases)

    venue_map = await _index(venues, {r.get("venue_id") for r in rows}, ("venue_id", "id"))
    player_map = await _index(players, {r.get("player_id") for r in rows}, ("player_id", "user_id", "unique_id"))
    club_ids = {r.get(k) for r in rows for k in ("club_id", "home_club_id", "away_club_id")}
    club_ids |= {_first(p, "club_id", "current_club_id") for p in player_map.values()}
    club_map = await _index(clubs, club_ids, ("club_id", "user_id", "unique_id"))
    dco_map = await _index(dcos, {r.get("assigned_dco_id") or r.get("dco_id") for r in rows}, ("dco_id", "user_id"))
    sup_map = await _index(supervisors, {r.get("assigned_supervisor_id") or r.get("supervisor_id") for r in rows},
                           ("supervisor_id", "user_id"))

    jerseys: dict = {}
    lineup_spots: dict = {}   # (match_id, player_id) -> {"position", "role"} from the club's submitted lineup
    player_match_ids = list({str(r["match_id"]) for r in rows if r.get("player_id") and r.get("match_id")})
    for collection in (squads, lineups):
        if collection is None or not player_match_ids:
            continue
        try:
            docs = await collection.find({"match_id": {"$in": player_match_ids}}).to_list(length=2000)
        except Exception:
            continue
        for doc in docs:
            lineup = doc.get("lineup") or {}
            for entry in (doc.get("players") or []) + (lineup.get("starters") or []) + (lineup.get("substitutes") or []):
                number = _first(entry, *_JERSEY_KEYS)
                if number is not None:
                    jerseys[(str(doc.get("match_id")), str(entry.get("player_id") or entry.get("id")))] = number
            if collection is lineups and str(doc.get("status") or "submitted").lower() in ("submitted", "accepted", "published"):
                for pid, spot in _positions.lineup_position_index(doc).items():
                    lineup_spots[(str(doc.get("match_id")), pid)] = spot

    for row in rows:
        def fill(key: str, value: Any) -> None:
            if _blank(row.get(key)) and not _blank(value):
                row[key] = value

        venue = venue_map.get(str(row.get("venue_id"))) or {}
        for key, aliases in {
            "venue_name": ("venue_name", "name", "stadium"), "venue_address": ("full_address", "address", "venue_address"),
            "venue_country": ("country",), "venue_country_code": ("country_code",),
            "venue_state": ("state", "region", "province"), "venue_lga": ("lga", "local_area", "subregion"),
            "venue_city": ("city", "town"),
        }.items():
            fill(key, _first(venue, *aliases))
        fill("venue_detailed_address", row.get("venue_address"))

        is_player = bool(row.get("player_id")) and (
            str(row.get("entity_type") or row.get("requester_type") or row.get("request_type") or "").lower() == "player"
            or row.get("submitted_by_role") == "player")
        player = player_map.get(str(row.get("player_id"))) or {} if is_player else {}
        own_club_id = row.get("club_id") or _first(player, "club_id", "current_club_id")
        if is_player:
            fill("player_name", _person_name(player))
            profile = player_profile_fields(player)
            # Three facts, never mixed: the registered position, the position asked for on the
            # request, and the position the club actually named the player in for this match.
            row["registered_position"] = profile["registered_position"]
            row["registered_position_display"] = profile["position_display"]
            row["position_category"] = profile["position_category"]
            if not _blank(row.get("player_position")):
                row["player_position"] = _positions.code_or_raw(row["player_position"])
            fill("player_position", profile["player_position"])
            spot = lineup_spots.get((str(row.get("match_id")), str(row.get("player_id")))) or {}
            if spot:
                row["lineup_role"] = spot.get("role") or ""
                fill("squad_role", "starter" if spot.get("role") == "starter" else "substitute")
            # The lineup wins: it is what the club put on the team sheet for this match.
            row["match_position"] = (spot.get("position") or _positions.code_or_raw(row.get("match_position"))
                                     or row.get("player_position") or "")
            row["match_position_source"] = ("lineup" if spot.get("position") else
                                            "request" if not _blank(row.get("player_position")) else "profile")
            if profile["player_category"]:   # registration wins over an old "local" default
                row["player_category"] = profile["player_category"]
            fill("jersey_number", jerseys.get((str(row.get("match_id")), str(row.get("player_id"))))
                 or _first(player, *_JERSEY_KEYS))
            fill("contact_phone", _first(player, "phone", "contact_phone", "phone_number"))
            fill("club_id", own_club_id)
            fill("tracking_type", "player_only")
        club = club_map.get(str(own_club_id)) or {}
        fill("club_name", _first(club, "club_name", "name", "full_name") or _first(player, "club_name", "current_club"))
        fill("contact_phone", _first(club, "contact_phone", "phone", "phone_number"))
        for side in ("home", "away"):
            fill(f"{side}_team", _first(club_map.get(str(row.get(f"{side}_club_id"))), "club_name", "name"))
            if own_club_id and str(row.get(f"{side}_club_id")) == str(own_club_id):
                fill("club_role", side)
        if is_player:
            fill("player_represents", row.get("club_name"))
        fill("match_timezone", "Africa/Lagos")
        fill("submitted_by_role", row.get("requested_by_type") or ("player" if is_player else
             "admin" if row.get("source") == "match_centre" else "club"))
        fill("requested_by_name", row.get("player_name") if row.get("submitted_by_role") == "player" else row.get("club_name"))
        fill("assigned_dco_name", _person_name(dco_map.get(str(row.get("assigned_dco_id") or row.get("dco_id")))))
        fill("assigned_supervisor_name", _person_name(
            sup_map.get(str(row.get("assigned_supervisor_id") or row.get("supervisor_id")))))
    return rows
# SECTION END: Request card hydration


# ==============================================================================
# SECTION START: Completion and token settlement (admin, DCO and supervisor share these rules)
# ==============================================================================
CLOSED_STATUSES = ["Completed", "completed", "Rejected", "rejected", "Cancelled", "cancelled"]


_DCO_KEYS = ("assigned_dco_id", "dco_id", "assigned_scout_id")
# Assignment rows that are history: never rewritten by a cancellation, never "work started".
_ASSIGNMENT_CLOSED = list(dict.fromkeys([*CLOSED_STATUSES, *RELEASED_STATUSES]))


def _ledger_for(wallets: Any, name: str, configured: Any = None) -> Any:
    """The ledger passed in or configured; otherwise the one beside the wallet collection."""
    if configured is not None:
        return configured
    if _expiry_ctx.get(name) is not None:
        return _expiry_ctx[name]
    database = getattr(wallets, "database", None)
    if database is None:
        logger.error("No %s ledger is configured; a token movement was not recorded", name)
        return None
    return database["transactions" if name == "ledger" else "token_transactions"]


async def _record(ledger: Any, **entry) -> None:
    """The wallet has already moved, so a ledger failure is logged and never undoes it."""
    try:
        from services.pricing_module import write_token_ledger    # late import: no module cycle
        await write_token_ledger(ledger, **entry)
    except Exception:
        logger.exception("Token ledger entry %s was not written", entry.get("key"))


async def _cascade(requests: Any, doc: dict, status: str, reason: str) -> None:
    """Give every unfinished player row the parent's outcome."""
    now = datetime.now(timezone.utc)
    for name in ("player_requests", "player_request_states"):
        if doc.get(name):
            fields = {f"{name}.$[p].status": status, f"{name}.$[p].updated_at": now}
            if reason:
                fields[f"{name}.$[p].rejection_reason"] = reason
            await requests.update_one({"_id": doc["_id"]}, {"$set": fields},
                                      array_filters=[{"p.status": {"$nin": CLOSED_STATUSES}}])


async def settle_stats_request(doc: dict, outcome: str, *, requests, club_tokens, player_tokens, adjust,
                               actor: str, reason: str = "", refund: Optional[int] = None,
                               ledger: Any = None, player_ledger: Any = None,
                               only_if: Optional[dict] = None, unfinished: Optional[str] = None,
                               refunds: Optional[dict] = None) -> str:
    """Close a request once, settle its tokens once and write one ledger entry per movement.

    ``only_if`` adds conditions to the atomic claim. ``unfinished`` is the status given to
    player rows still open (default: the outcome). ``refunds`` ({club_id: tokens}) sets
    each paying club's refund and replaces ``refund``.
    Returns "closed", "already_closed", "unknown_payer" or "wallet_failed".
    """
    by = doc.get("submitted_by_role")
    if doc.get("token_deducted") is True and doc.get("player_id"):
        by = "player"          # paid from the player's wallet, whoever submitted it
    holder = doc.get("token_holder_id") or (doc.get("club_id") if by in (None, "", "club") else None)
    cost = int(doc.get("token_cost") or 0)
    if cost and by != "player" and not holder:
        return "unknown_payer"
    closing_unpaid = outcome in ("Rejected", "Cancelled")
    query = {"_id": doc["_id"], "token_settled": {"$ne": True},
             "status": {"$nin": CLOSED_STATUSES if closing_unpaid else CLOSED_STATUSES[2:]}}
    if only_if:
        query = {"$and": [query, only_if]}
    previous = await requests.find_one({"_id": doc["_id"]}) or doc
    change = {"$set": {"status": outcome, "token_settled": True, "rejection_reason": reason,
                       "closed_by": actor, "updated_at": datetime.now(timezone.utc)}}
    if closing_unpaid:
        change["$unset"] = {"claim_keys": ""}      # released in the same update that closes
    if doc.get("supervisor_grant"):                # see supervisor_stats_grants.py
        if closing_unpaid:
            change["$set"]["grant_status"] = "void"
            change["$unset"].update({"grant_slot_key": "", "grant_player_key": ""})
        elif previous.get("grant_status") == "reserved":
            change["$set"]["grant_status"] = "waived"      # closed without statistics: nothing to pay
            change["$unset"] = {"grant_player_key": ""}
    claim = await requests.update_one(query, change)
    if claim.modified_count != 1:
        return "already_closed"
    previous_status = previous.get("status") or "Pending"
    # Re-read after the claim: no further reservation can move once token_settled is set.
    doc = await requests.find_one({"_id": doc["_id"]}) or doc
    cost = int(doc.get("token_cost") or 0)
    refund = (cost if closing_unpaid else 0) if refund is None else max(0, min(int(refund), cost))
    refunded, failed = 0, False
    reference = str(doc.get("reference_id") or doc.get("request_id") or doc["_id"])
    why = f" ({reason})" if reason else ""
    if by == "player":
        if refund and doc.get("token_deducted"):
            pid = doc.get("player_id")
            # The wallet may be filed under the account ID the request was submitted with.
            ids = [v for v in dict.fromkeys((pid, doc.get("player_user_id"))) if v]
            result = await adjust(player_tokens, {"$or": [{k: v} for v in ids for k in ("player_id", "user_id")]},
                                  balance_delta=refund, updated_at=datetime.now(timezone.utc))
            failed = result.modified_count != 1
            if not failed:
                refunded = refund
                await _record(_ledger_for(player_tokens, "player_ledger", player_ledger),
                              key=f"SETTLE|{doc['_id']}|{pid}|refund", entity="player", owner_id=str(pid),
                              tokens=refund, kind="credit", reference=reference,
                              description=f"Refund for {outcome.lower()} stats request {reference}{why}")
    elif not doc.get("tokens_released_at"):
        # Every paying club: [amount reserved, amount to return].
        holders = {str(holder): [cost, refund]} if holder and cost else {}
        for other in doc.get("co_token_holders") or []:
            amount = int(other.get("token_cost") or 0)
            if other.get("club_id") and amount:
                entry = holders.setdefault(str(other["club_id"]), [0, 0])
                entry[0] += amount
                entry[1] += amount if closing_unpaid else 0
        if refunds is not None:
            for club_id, entry in holders.items():
                entry[1] = max(0, min(int(refunds.get(club_id, 0)), entry[0]))
        done = set(doc.get("settled_holders") or [])
        returned = dict(doc.get("settled_amounts") or {})
        club_ledger = _ledger_for(club_tokens, "ledger", ledger)
        for club_id, (amount, back) in holders.items():
            if club_id in done:      # settled on an earlier attempt
                refunded += int(returned.get(club_id, back))
                continue
            owner = {"$or": [{"club_id": club_id}, {"user_id": club_id}]}
            result = await adjust(club_tokens, {"$and": [owner, {"locked": {"$gte": amount}}]},
                                  balance_delta=back, locked_delta=-amount, updated_at=datetime.now(timezone.utc))
            if result.modified_count != 1:
                failed = True        # carry on: the other club must still be settled
                continue
            refunded += back
            await requests.update_one({"_id": doc["_id"]}, {
                "$addToSet": {"settled_holders": club_id}, "$set": {f"settled_amounts.{club_id}": back}})
            await _record(club_ledger, key=f"SETTLE|{doc['_id']}|{club_id}|refund", entity="club",
                          owner_id=club_id, tokens=back, kind="credit", reference=reference,
                          description=f"Refund for {outcome.lower()} stats request {reference}{why}")
            await _record(club_ledger, key=f"SETTLE|{doc['_id']}|{club_id}|consume", entity="club",
                          owner_id=club_id, tokens=amount - back, kind="consume", reference=reference,
                          description=f"Reserved tokens used by stats request {reference}")
    if failed:
        await requests.update_one({"_id": doc["_id"]}, {"$set": {
            "token_settled": False, "tokens_refunded": 0,
            "status": previous_status,
            **{k: previous[k] for k in ("grant_status", "grant_slot_key", "grant_player_key") if k in previous}}})
        # The request stays open so it can be retried.
        if closing_unpaid and previous.get("claim_keys"):
            await sync_claim_keys(requests, doc["_id"])
        return "wallet_failed"
    await requests.update_one({"_id": doc["_id"]}, {"$set": {
        "tokens_refunded": refunded + int(doc.get("kickoff_refund") or 0)}})
    if closing_unpaid or unfinished or doc.get("source") != "match_centre":
        await _cascade(requests, doc, unfinished or outcome, reason)
    return "closed"


async def close_if_all_work_done(doc_id: Any, *, requests, **wallets) -> str:
    """Close and settle a request once every part of its work is finished."""
    doc = await requests.find_one({"_id": doc_id})
    if not doc or str(doc.get("status") or "").lower() in ("rejected", "cancelled"):
        return "not_open"
    await release_claims(requests, doc_id)      # a rejected player row frees only that player
    states = [str(row.get("status") or "pending").lower() for row in _children(doc)]
    match_record = doc.get("source") == "match_centre"
    team_done = bool(doc.get("team_completed_at"))
    finished = [state in ("completed", "rejected", "cancelled") for state in states]
    if not states:
        ready = team_done
    elif str(doc.get("tracking_type") or "").lower() == "player_only":
        ready = all(finished) or (match_record and team_done)
    else:
        ready = team_done
    if ready and states:
        # A Match Centre roster lists whole squads: only players actually handed out can hold it open.
        ready = all(done or (match_record and state == "pending") for done, state in zip(finished, states))
    if not ready:
        return "waiting"
    if doc.get("token_review_required"):
        return "review_required"      # an admin decides the refund: resolve_token_review
    rejected = sum(state in ("rejected", "cancelled") for state in states)
    outcome, refund = "Completed", 0
    if states and not match_record and str(doc.get("tracking_type") or "").lower() == "player_only":
        refund = int(doc.get("token_cost") or 0) * rejected // len(states)   # equal share per player
        if rejected == len(states):
            outcome = "Rejected"
    return await settle_stats_request(doc, outcome, requests=requests, refund=refund, **wallets)


async def complete_assignment_work(assignment_id: str, *, requests, assignments, club_tokens, player_tokens,
                                   adjust, actor: str) -> str:
    """Carry finished DCO work (submitted, or approved by the supervisor) onto its stats request.
    A "not tracked" report is finished work too: it is completed and charged, with its reason."""
    from bson import ObjectId
    keys = [{"assignment_id": assignment_id}]
    if ObjectId.is_valid(assignment_id):
        keys.append({"_id": ObjectId(assignment_id)})
    row = await assignments.find_one({"$or": keys}) if assignments is not None else None
    if row:
        request_id = str(row.get("stats_request_id") or row.get("request_id") or "")
        clauses = [{"request_id": request_id}] if request_id else []
        if ObjectId.is_valid(request_id):
            clauses.append({"_id": ObjectId(request_id)})
    else:   # Match Centre keeps the assignment on the request itself
        clauses = keys + [{"request_id": assignment_id}]
    doc = await requests.find_one({"$or": clauses}) if clauses else None
    if not doc:
        return "no_request"
    if not row and str(doc.get("status") or "").lower() in ("completed", "pending_approval") \
            and not doc.get("token_settled"):
        # The request stays open until this function decides it is finished.
        await requests.update_one({"_id": doc["_id"], "token_settled": {"$ne": True}},
                                  {"$set": {"status": "assigned"}})
    if str(doc.get("status") or "").lower() in ("rejected", "cancelled"):
        return "not_open"
    ref = str((row or {}).get("player_request_id") or (row or {}).get("request_reference_id") or "")
    child = next((p for p in _children(doc) if ref and ref in (str(p.get("reference_id")), str(p.get("request_id")))), None)
    now = datetime.now(timezone.utc)
    source = row or doc
    why = {k: source.get(k) for k in ("not_tracked_reason", "not_tracked_code", "not_tracked_evidence")}
    if child is None:
        await requests.update_one({"_id": doc["_id"], "token_settled": {"$ne": True}},
                                  {"$set": {"team_completed_at": now, "updated_at": now, **why}})
    elif str(child.get("status") or "").lower() not in ("rejected", "cancelled"):
        for name in ("player_requests", "player_request_states"):
            if doc.get(name):
                await requests.update_one(
                    {"_id": doc["_id"], "token_settled": {"$ne": True}},
                    {"$set": {f"{name}.$[p].status": "Completed", f"{name}.$[p].updated_at": now,
                              **{f"{name}.$[p].{k}": v for k, v in why.items()}}},
                    array_filters=[{"$and": [{"$or": [{"p.reference_id": ref}, {"p.request_id": ref}]},
                                             {"p.status": {"$nin": list(RELEASED_STATUSES)}}]}])
    return await close_if_all_work_done(
        doc["_id"], requests=requests, club_tokens=club_tokens, player_tokens=player_tokens,
        adjust=adjust, actor=actor)
# SECTION END: Completion and token settlement (admin, DCO and supervisor share these rules)


# ==============================================================================
# SECTION START: Kickoff expiry: unassigned work is cancelled and refunded
# ==============================================================================
_expiry_ctx: dict = {}
_expiry_task = None
_MATCH_CANCELLED = ("cancelled", "canceled")
_CANCEL_REASON = "Match cancelled"


def configure_expiry(**ctx) -> None:
    """requests, assignments, matches, club_tokens, player_tokens, adjust.
    Optional: ledger, player_ledger."""
    _expiry_ctx.update(ctx)


def _kickoff_passed(doc: dict, match: Optional[dict], now: datetime) -> bool:
    for source in (match, doc):    # the fixture record wins, so reschedules are respected
        day = _first(source, "match_date", "date")
        clock = _first(source, "match_time", "kickoff_time", "time")
        if day and clock:
            try:
                return kickoff_datetime(str(day)[:10], clock, _first(source, "match_timezone", "timezone")) <= now
            except ValueError:
                continue
    stored = doc.get("kickoff_at")
    if isinstance(stored, datetime):
        return (stored if stored.tzinfo else stored.replace(tzinfo=timezone.utc)) <= now
    return False      # unknown kickoff: never cancel on a guess


def _assignment_keys(doc: dict) -> list:
    refs = [str(v) for v in [doc.get("reference_id"), doc.get("request_id")]
            + [c.get("reference_id") or c.get("request_id") for c in _children(doc)] if v]
    return [{"request_id": str(doc["_id"])}, {"stats_request_id": str(doc["_id"])},
            {"request_reference_id": {"$in": refs}}]


async def _close_open_assignments(assignments: Any, doc: dict, status: str) -> None:
    if assignments is not None:
        await assignments.update_many(
            {"$or": _assignment_keys(doc), "status": {"$nin": _ASSIGNMENT_CLOSED}},
            {"$set": {"status": status, "updated_at": datetime.now(timezone.utc)}})


def _refund_part(doc: dict, team: bool, players: int) -> Optional[int]:
    """Tokens belonging to the team part and/or ``players`` player places, read from the
    stored token_lines. None when the lines cannot determine it exactly."""
    lines = [l for l in doc.get("token_lines") or [] if int(l.get("amount") or 0) > 0]
    cost = int(doc.get("token_cost") or 0) + int(doc.get("kickoff_refund") or 0)
    if not lines or sum(int(l["amount"]) for l in lines) != cost:
        return None
    team_lines = [l for l in lines if l.get("key") == "club_stats" or l.get("label") == "Club Stats Coverage"]
    if len(team_lines) != 1:
        return None
    amount = int(team_lines[0]["amount"]) if team else 0
    if players:
        total = len(_children(doc))
        levels = [l for l in lines if str(l.get("key") or "").startswith("player_stats_")]
        if len(levels) != 1 or int(levels[0].get("quantity") or 0) != total:
            return None       # mixed levels: which player cost what is not stored
        amount += (cost - int(team_lines[0]["amount"])) * players // total
    return amount


async def _refund_unassigned(doc: dict, amount: int, requests: Any, club_tokens: Any, adjust: Any) -> bool:
    """Return part of a still-open club reservation, once."""
    holder = str(doc.get("token_holder_id") or doc.get("club_id") or "")
    if not holder or amount <= 0:
        return False
    claim = await requests.update_one(
        {"_id": doc["_id"], "token_settled": {"$ne": True}, "kickoff_refund": None,
         "token_cost": {"$gte": amount}},
        {"$set": {"kickoff_refund": amount}, "$inc": {"token_cost": -amount}})
    if claim.modified_count != 1:
        latest = await requests.find_one({"_id": doc["_id"]}) or {}
        return bool(latest.get("kickoff_refund") or latest.get("token_settled"))   # already handled
    owner = {"$or": [{"club_id": holder}, {"user_id": holder}]}
    result = await adjust(club_tokens, {"$and": [owner, {"locked": {"$gte": amount}}]},
                          balance_delta=amount, locked_delta=-amount, updated_at=datetime.now(timezone.utc))
    if result.modified_count != 1:
        await requests.update_one({"_id": doc["_id"]}, {
            "$set": {"kickoff_refund": None}, "$inc": {"token_cost": amount}})
        return False
    reference = str(doc.get("reference_id") or doc["_id"])
    await _record(_ledger_for(club_tokens, "ledger"), key=f"SETTLE|{doc['_id']}|{holder}|kickoff",
                  entity="club", owner_id=holder, tokens=amount, kind="credit", reference=reference,
                  description=f"Refund for unassigned part of stats request {reference}")
    return True


async def _settle_cancelled_match(doc: dict, actor: str, reason: str, ctx: dict) -> str:
    """Close one request of a cancelled match: everything unfinished goes back to its payer."""
    requests = ctx["requests"]
    children = _children(doc)
    done = [c for c in children if str(c.get("status") or "").lower() == "completed"]
    team_done = bool(doc.get("team_completed_at")) and not doc.get("team_cancelled_at")
    refund, outcome = None, "Cancelled"       # nothing finished: full refund
    if done or team_done:
        cost = int(doc.get("token_cost") or 0)
        kind = str(doc.get("tracking_type") or "").lower()
        if doc.get("source") == "match_centre":
            refund = None if not cost and not doc.get("co_token_holders") else -1
        elif doc.get("token_review_required"):
            refund = -1
        elif not children:
            refund = 0
        elif kind == "player_only":
            refund = cost * (len(children) - len(done)) // len(children)
        else:
            waiting = len([c for c in children if c not in done and not _released(c.get("status"))])
            part = _refund_part(doc, not team_done and not doc.get("team_cancelled_at"), waiting)
            refund = -1 if part is None else part
        if refund == -1:
            await requests.update_one({"_id": doc["_id"]}, {"$set": {
                "token_review_required": True, "match_status": "cancelled",
                "updated_at": datetime.now(timezone.utc)}})
            await _cascade(requests, doc, "Cancelled", reason)
            await release_claims(requests, doc["_id"])
            await _close_open_assignments(ctx.get("assignments"), doc, "cancelled")
            return "review_required"
        outcome = "Completed"      # finished work stays charged and keeps its claim
    partly = outcome == "Completed"
    result = await settle_stats_request(
        doc, outcome, requests=requests, club_tokens=ctx["club_tokens"], player_tokens=ctx["player_tokens"],
        adjust=ctx["adjust"], actor=actor, reason=reason, refund=refund,
        ledger=ctx.get("ledger"), player_ledger=ctx.get("player_ledger"),
        unfinished="Cancelled" if partly else None)
    if result == "closed":
        if partly:
            if not team_done:
                await requests.update_one({"_id": doc["_id"]},
                                          {"$set": {"team_cancelled_at": datetime.now(timezone.utc)}})
            await release_claims(requests, doc["_id"])
        await _close_open_assignments(ctx.get("assignments"), doc, "cancelled")
    return result


async def cancel_requests_for_match(match_id: str, *, actor: str = "system", reason: str = _CANCEL_REASON) -> dict:
    """Settle every open club, player and shared request of a cancelled match, at once.
    Safe to repeat. Returns {reference_id: result}."""
    if _expiry_ctx.get("requests") is None:
        raise RuntimeError("configure_expiry has not been called")
    rows = await _expiry_ctx["requests"].find({
        "match_id": match_id, "token_settled": {"$ne": True},
        "status": {"$nin": ["Completed", "completed", "Rejected", "rejected"]}}).to_list(length=None)
    results = {}
    for doc in rows:
        ref = str(doc.get("reference_id") or doc["_id"])
        if _released(doc.get("status")):
            # Already marked cancelled but its tokens were never settled.
            await _expiry_ctx["requests"].update_one({"_id": doc["_id"]}, {"$set": {"status": "Pending"}})
            doc["status"] = "Pending"
        results[ref] = await _settle_cancelled_match(doc, actor, reason, _expiry_ctx)
    return results


async def cancel_own_stats_request(doc: dict, *, owner_ids: set, requests, assignments, club_tokens,
                                   player_tokens, adjust, actor: str, reason: str = "Cancelled by requester",
                                   ledger: Any = None, player_ledger: Any = None) -> str:
    """A club's or player's own cancellation: Pending, no DCO assigned or started, full refund.

    Returns "not_owner", "work_started" or a settle_stats_request result.
    """
    owners = {str(v) for v in owner_ids if v}
    if doc.get("submitted_by_role") == "player":
        owned = str(doc.get("player_id")) in owners
    else:
        owned = bool(owners & {str(doc.get(k)) for k in ("club_id", "user_id", "requested_by_id") if doc.get(k)})
    if not owned or doc.get("source") == "match_centre":
        return "not_owner"
    if _released(doc.get("status")) or doc.get("token_settled"):
        return "already_closed"
    started = (str(doc.get("status") or "pending").lower() != "pending"
               or doc.get("team_completed_at") or doc.get("kickoff_refund")
               or any(doc.get(k) for k in _DCO_KEYS)
               or any(_started(c) or any(c.get(k) for k in _DCO_KEYS) for c in _children(doc)))
    if not started and assignments is not None:
        started = await assignments.find_one(
            {"$or": _assignment_keys(doc), "status": {"$nin": _ASSIGNMENT_CLOSED}})
    if started:
        return "work_started"
    # The same "not started" rule, inside the atomic claim: an assignment can land after the
    # check above, and it marks a player row while the parent stays Pending.
    busy = [{"status": {"$nin": [None, "", "Pending", "pending", *RELEASED_STATUSES]}}]
    busy += [{k: {"$nin": [None, ""]}} for k in _DCO_KEYS]
    result = await settle_stats_request(
        doc, "Cancelled", requests=requests, club_tokens=club_tokens, player_tokens=player_tokens,
        adjust=adjust, actor=actor, reason=reason, ledger=ledger, player_ledger=player_ledger,
        only_if={"status": {"$in": ["Pending", "pending", None]},
                 "team_completed_at": None, "kickoff_refund": None,
                 **{k: {"$in": [None, ""]} for k in _DCO_KEYS},
                 "$nor": [{name: {"$elemMatch": rule}} for rule in busy
                          for name in ("player_requests", "player_request_states")]})
    if result == "already_closed":
        latest = await requests.find_one({"_id": doc["_id"]}) or {}
        if not latest.get("token_settled") and not _released(latest.get("status")):
            return "work_started"
    if result == "closed":
        await _close_open_assignments(assignments, doc, "cancelled")
    return result


async def resolve_token_review(doc: dict, refund: Any, *, requests, club_tokens, player_tokens, adjust,
                               actor: str, reason: str = "Token review resolved", ledger: Any = None) -> str:
    """Admin decision on a flagged request: refund the given tokens, consume the rest.
    ``refund`` is a number for the main payer, or {club_id: tokens} when two clubs paid."""
    if not doc.get("token_review_required"):
        return "not_flagged"
    main = str(doc.get("token_holder_id") or doc.get("club_id") or "")
    paid = {main: int(doc.get("token_cost") or 0)}
    for other in doc.get("co_token_holders") or []:
        club = str(other.get("club_id") or "")
        paid[club] = paid.get(club, 0) + int(other.get("token_cost") or 0)
    wanted = {str(k): int(v) for k, v in refund.items()} if isinstance(refund, dict) else {main: int(refund)}
    if any(club not in paid or not 0 <= amount <= paid[club] for club, amount in wanted.items()):
        return "invalid_refund"
    result = await settle_stats_request(
        doc, "Completed", requests=requests, club_tokens=club_tokens, player_tokens=player_tokens,
        adjust=adjust, actor=actor, reason=reason, refund=wanted.get(main, 0),
        refunds=wanted if isinstance(refund, dict) else None, ledger=ledger)
    if result == "closed":
        await requests.update_one({"_id": doc["_id"]}, {"$unset": {"token_review_required": ""}})
    return result


async def _expire_one(doc: dict, now: datetime) -> None:
    ctx = _expiry_ctx
    requests = ctx["requests"]
    match_id = doc.get("match_id")
    match = None
    if ctx.get("matches") is not None and match_id:
        match = await ctx["matches"].find_one({"match_id": match_id})
    match_status = str((match or {}).get("status") or doc.get("match_status") or "").lower()
    if match_status in _MATCH_CANCELLED:      # no waiting for kickoff
        await _settle_cancelled_match(doc, "system", _CANCEL_REASON, ctx)
        return
    if match_status == "postponed":
        return       # tokens and claims stay until it is rescheduled or cancelled
    if not _kickoff_passed(doc, match, now):
        return
    children = _children(doc)
    refs = [str(v) for v in [doc.get("reference_id"), doc.get("request_id")]
            + [c.get("reference_id") or c.get("request_id") for c in children] if v]
    keys = [{"request_id": str(doc["_id"])}, {"request_reference_id": {"$in": refs}}]
    if match_id:
        keys.append({"match_id": match_id})
    rows = []
    if ctx.get("assignments") is not None:
        rows = await ctx["assignments"].find(
            {"$or": keys, "status": {"$nin": _ASSIGNMENT_CLOSED}}).to_list(length=2000)
    record = doc.get("source") == "match_centre"

    def own(row: dict) -> bool:
        return str(row.get("request_id")) == str(doc["_id"]) or str(row.get("request_reference_id")) in refs

    team_assigned = bool(
        doc.get("team_completed_at") or any(doc.get(k) for k in _DCO_KEYS)
        or str(doc.get("status") or "").lower() in ("assigned", "in_progress", "pending_approval")
        or any(not r.get("player_id") and str(r.get("entity_type") or "").lower() != "player"
               and (own(r) or record) for r in rows))

    def child_assigned(child: dict) -> bool:
        ref = str(child.get("reference_id") or child.get("request_id") or "")
        pid = str(child.get("player_id") or "")
        if (record and doc.get("players_dispatched_at") and any(doc.get(k) for k in _DCO_KEYS)
                and paid_player_row(doc, child)):
            return True      # covered by the whole-match DCO
        return (str(child.get("status") or "pending").lower() != "pending"
                or any(child.get(k) for k in _DCO_KEYS)
                or any((ref and str(r.get("request_reference_id")) == ref)
                       or (pid and r.get("match_id") == match_id and str(r.get("player_id")) == pid)
                       for r in rows))

    waiting = [c for c in children if not child_assigned(c)]
    nothing_assigned = not team_assigned and len(waiting) == len(children)
    player_only = str(doc.get("tracking_type") or "").lower() == "player_only"
    reason = "No DCO was assigned before kickoff"
    wallets = {k: ctx[k] for k in ("club_tokens", "player_tokens", "adjust")}

    if nothing_assigned:
        result = await settle_stats_request(doc, "Cancelled", requests=requests, actor="system",
                                            reason=reason, **wallets)
        if result != "closed":
            return
        cancel = children
    else:
        cancel = waiting
    for child in cancel:
        ref = child.get("reference_id") or child.get("request_id")
        match_on = {"p.reference_id": ref} if child.get("reference_id") else (
            {"p.request_id": ref} if ref else {"p.player_id": child.get("player_id")})
        for name in ("player_requests", "player_request_states"):
            if doc.get(name):
                await requests.update_one(
                    {"_id": doc["_id"]},
                    {"$set": {f"{name}.$[p].status": "Cancelled", f"{name}.$[p].rejection_reason": reason,
                              f"{name}.$[p].updated_at": now}},
                    array_filters=[match_on])
    if nothing_assigned:
        return

    fields = {}
    team_cancelled = bool(children) and not player_only and not team_assigned
    if team_cancelled:
        fields.update({"team_completed_at": now, "team_cancelled_at": now})
    # Club + players: refund the unassigned part from the stored price lines, or flag it.
    if (not player_only and not record and doc.get("token_cost") and (cancel or team_cancelled)
            and not doc.get("kickoff_refund")):
        part = _refund_part(doc, team_cancelled, len(cancel))
        if part is None or not await _refund_unassigned(doc, part, requests, ctx["club_tokens"], ctx["adjust"]):
            fields["token_review_required"] = True
    if fields:
        await requests.update_one({"_id": doc["_id"]}, {"$set": {**fields, "updated_at": now}})
    if cancel or team_cancelled:
        await release_claims(requests, doc["_id"])
    if cancel:
        await close_if_all_work_done(doc["_id"], requests=requests, actor="system", **wallets)


async def sweep_expired_requests(only_id: Any = None) -> None:
    """Run the kickoff rule over open requests (or one). Safe to repeat."""
    global _expiry_task
    if _expiry_ctx.get("requests") is None:
        return
    if _expiry_task is None or _expiry_task.done():
        _expiry_task = asyncio.get_running_loop().create_task(_expiry_loop())
    now = datetime.now(timezone.utc)
    query: dict = {"status": {"$nin": CLOSED_STATUSES}, "token_settled": {"$ne": True}}
    if only_id is not None:
        query["_id"] = only_id
    else:
        query["match_date"] = {"$lte": (now + timedelta(days=1)).date().isoformat()}
    for doc in await _expiry_ctx["requests"].find(query).to_list(length=None):
        try:
            await _expire_one(doc, now)
        except Exception:
            logging.getLogger(__name__).exception("Kickoff expiry failed for %s", doc.get("_id"))


async def _expiry_loop() -> None:
    while True:
        await asyncio.sleep(60)
        try:
            await sweep_expired_requests()
        except Exception:
            logging.getLogger(__name__).exception("Kickoff expiry sweep failed")
        try:
            from services import supervisor_stats_grants
            await supervisor_stats_grants.sweep()
        except Exception:
            logging.getLogger(__name__).exception("Supervisor-given stats sweep failed")
# SECTION END: Kickoff expiry: unassigned work is cancelled and refunded

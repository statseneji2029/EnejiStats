"""Shared canonical match lifecycle for club-request and admin-created fixtures.

This module is intentionally dependency-injected: the host application supplies
its existing Motor collections. `matches` is the only fixture write authority.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from typing import Optional

from services.stats_request_alignment import sync_claim_keys
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
DEFAULT_TZ = "Africa/Lagos"
SCOPES = ("club_only", "club_and_players", "player_only")
PLAYER_SCOPES = ("club_and_players", "player_only")
TRACKED = SCOPES + ("required",)
TRACKING_FIELDS = ("tracking_agreement", "tracking_requirement", "tracking_required",
                   "tracking_requested", "tracking_type", "tracking", "tracking_status", "tracking_state")
_EXPLICIT_NO = {"no_tracking", "none", "no", "not_requested", "not_required"}
_SOFT_NO = _EXPLICIT_NO | {"false", "optional"}
_YES = {"true", "required", "requested", "yes", "tracking", "tracking_required", "tracking_requested", "club"}
CANCELLED = ("cancelled", "canceled")
CLOSED_REQUEST = {"rejected", "declined", "cancelled", "canceled", "completed", "finished", "played", "closed"}
TRANSITIONS = {"scheduled": {"live", "postponed", "cancelled"},
               "live": {"completed", "postponed", "cancelled"},
               "postponed": {"scheduled", "cancelled"},
               "completed": set(), "cancelled": set()}
# Only these caller-supplied fields may be copied onto a new match document.
DETAIL_FIELDS = (
    "venue_id", "venue_type", "venue_capacity", "venue_address", "venue_detailed_address",
    "venue_country", "venue_country_code", "venue_state", "venue_lga", "venue_city",
    "venue_region", "venue_province", "venue_county", "venue_gps_lat", "venue_gps_lng",
    "gps", "gps_lat", "gps_lng", "country", "country_code", "country_name", "state", "region",
    "lga", "local_area", "city", "province", "county", "subregion", "region_label",
    "subregion_label", "location", "category", "competition", "competition_name",
    "competition_type", "match_type", "notes", "jersey_color", "opponent_jersey_color",
    "supervisor_ids", "player_ids")
# SECTION END: CONFIGURATION AND CONSTANTS

# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class LifecycleError(ValueError):
    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.status_code = status_code

class MatchLifecycle:
    def __init__(self, *, matches, clubs, requests=None, legacy_fixtures=None, notifications=None, logger=None):
        self.matches = matches
        self.clubs = clubs
        self.requests = requests
        self.legacy_fixtures = legacy_fixtures
        self.notifications = notifications
        self.logger = logger
        self._indexes_ready = False

    async def ensure_indexes(self):
        if self._indexes_ready:
            return
        # Fail closed when legacy duplicates exist; the supplied migration
        # reports them before these constraints are installed.
        await self.matches.create_index([("match_id", 1)], unique=True, name="uniq_matches_match_id")
        await self.matches.create_index([("source_request_id", 1)], unique=True,
            partialFilterExpression={"source_request_id": {"$type": "string"}},
            name="uniq_matches_source_request_id")
        await self.matches.create_index([("fixture_key", 1)], unique=True,
            partialFilterExpression={"fixture_key": {"$type": "string"}},
            name="uniq_matches_fixture_key")
        self._indexes_ready = True

    @staticmethod
    def _text(v):
        return str(v or "").strip()

    @staticmethod
    def _stable(seed: str) -> str:
        return hashlib.sha256(seed.encode("utf-8")).hexdigest()[:24]

    async def registered_club(self, club_id: str) -> dict:
        cid = self._text(club_id)
        if not cid:
            raise LifecycleError("Both participants must be registered clubs", 422)
        doc = await self.clubs.find_one({"$or": [
            {"club_id": cid}, {"user_id": cid}, {"unique_id": cid},
            {"_id": cid},
        ]})
        if not doc:
            # ObjectId IDs are stored as ObjectId in some deployments.
            try:
                from bson import ObjectId
                if ObjectId.is_valid(cid):
                    doc = await self.clubs.find_one({"_id": ObjectId(cid)})
            except Exception:
                pass
        if not doc:
            raise LifecycleError(f"Registered club not found: {cid}", 422)
        canonical_id = self._text(doc.get("club_id") or doc.get("user_id") or doc.get("unique_id") or doc.get("_id"))
        name = self._text(doc.get("club_name") or doc.get("name") or doc.get("team_name"))
        if not canonical_id or not name:
            raise LifecycleError(f"Registered club {cid} has no authoritative ID or name", 422)
        return {"id": canonical_id, "name": name, "record": doc}

    @staticmethod
    def _token(value) -> str:
        return re.sub(r"[\s-]+", "_", str("" if value is None else value).strip().lower())

    @classmethod
    def _tracking_value(cls, value) -> str:
        if isinstance(value, dict):
            for key in ("requirement", "type", "required", "requested", "tracking", "value"):
                found = cls._tracking_value(value.get(key))
                if found:
                    return found
            return ""
        token = cls._token(value)
        if token in SCOPES:
            return token
        return "none" if token in _SOFT_NO else "required" if token in _YES else ""

    @classmethod
    def parse_tracking(cls, doc: Optional[dict]) -> str:
        """A scope, 'required', 'none' or 'unknown'. Explicit no-tracking wins."""
        item = doc or {}
        if any(cls._token(item.get(k)) in _EXPLICIT_NO for k in TRACKING_FIELDS):
            return "none"
        found = [cls._tracking_value(item.get(k)) for k in TRACKING_FIELDS]
        for value in found:
            if value in SCOPES:
                return value
        if "required" in found:
            return "required"
        return "none" if "none" in found else "unknown"

    @classmethod
    def tracking_agreement(cls, *values) -> str:
        """Stored form of the agreement; unknown is never treated as required."""
        parsed = [cls._tracking_value(v) for v in values]
        if any(cls._token(v) in _EXPLICIT_NO for v in values):
            return "no_tracking"
        for value in parsed:
            if value in SCOPES:
                return value
        return "club_only" if "required" in parsed else "no_tracking"

    @staticmethod
    def side_for(match: dict, own_ids, own_names=()) -> Optional[str]:
        """Club IDs are authoritative; names apply only to a side with no ID."""
        ids = {side: str(match.get(f"{side}_club_id") or match.get(f"{side}_team_id") or "").strip()
               for side in ("home", "away")}
        for side, cid in ids.items():
            if cid and cid in own_ids:
                return side
        names = {" ".join(str(n or "").split()).casefold() for n in own_names} - {""}
        for side, cid in ids.items():
            name = match.get(f"{side}_team") or match.get(f"{side}_club_name")
            if not cid and " ".join(str(name or "").split()).casefold() in names:
                return side
        return None

    @staticmethod
    def kickoff_of(match: dict) -> Optional[datetime]:
        date = str(match.get("match_date") or match.get("date") or "")[:10]
        clock = str(match.get("match_time") or match.get("kickoff_time") or match.get("time") or "")[:5]
        try:
            zone = ZoneInfo(match.get("match_timezone") or match.get("timezone") or DEFAULT_TZ)
            return datetime.fromisoformat(f"{date}T{clock}").replace(tzinfo=zone)
        except Exception:
            return None

    async def normalize_fixture(self, data: dict, *, require_registered=True, allow_past=False) -> dict:
        d = dict(data or {})
        home_id = self._text(d.get("home_club_id") or d.get("home_team_id"))
        away_id = self._text(d.get("away_club_id") or d.get("away_team_id"))
        if require_registered:
            home = await self.registered_club(home_id)
            away = await self.registered_club(away_id)
            if home["id"] == away["id"]:
                raise LifecycleError("Home and away clubs must be different", 422)
            home_id, away_id = home["id"], away["id"]
            home_name, away_name = home["name"], away["name"]
        else:
            home_name = self._text(d.get("home_team"))
            away_name = self._text(d.get("away_team"))
        date = self._text(d.get("match_date") or d.get("date"))[:10]
        clock = self._text(d.get("match_time") or d.get("kickoff_time") or d.get("time"))[:5]
        zone_name = self._text(d.get("match_timezone") or d.get("timezone")) or "Africa/Lagos"
        venue = self._text(d.get("venue") or d.get("venue_name") or d.get("venue_address"))
        if not all((home_name, away_name, date, clock, venue)):
            raise LifecycleError("Both clubs, date, kickoff time and venue are required", 422)
        try:
            day = datetime.strptime(date, "%Y-%m-%d").date()
            datetime.strptime(clock, "%H:%M")
            zone = ZoneInfo(zone_name)
        except Exception:
            raise LifecycleError("Enter a valid date, HH:MM kickoff and IANA timezone", 422)
        kickoff = datetime.combine(day, datetime.strptime(clock, "%H:%M").time(), tzinfo=zone)
        if not allow_past and kickoff <= datetime.now(timezone.utc):
            raise LifecycleError("The scheduled kickoff must be in the future", 422)
        agreement = self.tracking_agreement(
            d.get("tracking_agreement"), d.get("tracking_type"), d.get("tracking_requirement"),
            d.get("tracking") if isinstance(d.get("tracking"), str) else None,
            "required" if d.get("tracking") is True else None,
        )
        return {
            **{k: d[k] for k in DETAIL_FIELDS if d.get(k) is not None},
            "home_club_id": home_id, "away_club_id": away_id,
            "home_team_id": home_id, "away_team_id": away_id,
            "home_team": home_name, "away_team": away_name,
            "home": home_name, "away": away_name,
            "match_date": date, "date": date, "match_time": clock, "time": clock,
            "match_timezone": zone_name, "timezone": zone_name,
            "venue": venue, "venue_name": venue,
            "tracking_agreement": agreement,
            "tracking_type": agreement,
            "tracking_requirement": "required" if agreement != "no_tracking" else "no_tracking",
            "tracking": agreement != "no_tracking",
            "status": "scheduled",
        }

    @staticmethod
    def fixture_key_for(normalized: dict) -> str:
        """One live fixture per club pair and kickoff; cancelled matches give up the key."""
        pair = "|".join(sorted((str(normalized.get("home_club_id") or ""), str(normalized.get("away_club_id") or ""))))
        return MatchLifecycle._stable(f"fixture:{pair}|{str(normalized.get('match_date') or '')[:10]}|"
                                      f"{str(normalized.get('match_time') or '')[:5]}")

    async def _same_slot(self, normalized: dict) -> list:
        home, away = normalized["home_club_id"], normalized["away_club_id"]
        return await self.matches.find({"match_date": normalized["match_date"], "match_time": normalized["match_time"],
            "$or": [{"home_club_id": home, "away_club_id": away},
                    {"home_club_id": away, "away_club_id": home}]}).limit(50).to_list(length=50)

    async def find_existing_canonical_match(self, normalized: dict) -> Optional[dict]:
        return next((m for m in await self._same_slot(normalized)
                     if self._token(m.get("status")) not in CANCELLED), None)

    async def _reuse(self, match: dict, normalized: dict, source_type: str, request_id) -> dict:
        if (self._text(match.get("home_club_id")) != normalized["home_club_id"]
                or self._text(match.get("away_club_id")) != normalized["away_club_id"]):
            raise LifecycleError("A fixture at this kickoff exists with the opposite home/away orientation", 409)
        ref = f"(Match ID {match.get('match_id', 'unknown')})"
        for field in ("competition", "category"):
            old, new = self._text(match.get(field)).casefold(), self._text(normalized.get(field)).casefold()
            if old and new and old != new:
                raise LifecycleError(f"These clubs already play at this kickoff under a different {field} {ref}", 409)
        if source_type == "admin_created":
            if match.get("source_type") == "admin_created":
                return match
            raise LifecycleError(f"A club request already created this fixture {ref}", 409)
        changes = {}
        if normalized["tracking_agreement"] != "no_tracking" and self.parse_tracking(match) not in TRACKED:
            changes = {k: normalized[k] for k in ("tracking_agreement", "tracking_type", "tracking_requirement", "tracking")}
        update = {"$addToSet": {"source_request_ids": self._text(request_id)}}
        if changes:
            update["$set"] = changes
        await self.matches.update_one({"_id": match["_id"]}, update)
        return await self.matches.find_one({"_id": match["_id"]})

    async def create_or_get(self, fixture: dict, *, source_type: str, actor_id: str,
                            source_request: Optional[dict] = None) -> dict:
        if source_type not in {"club_request", "admin_created"}:
            raise LifecycleError("Unsupported match origin", 422)
        normalized = await self.normalize_fixture(fixture, allow_past=True)
        await self.ensure_indexes()
        req = source_request or {}
        request_id = None
        if source_type == "club_request":
            request_id = next((self._text(req.get(k)) for k in ("_id", "reference_id", "request_id")
                               if self._text(req.get(k))), "")
            if not request_id:
                raise LifecycleError("Accepted request has no stable identity", 422)
            seed = f"club-request:{request_id}"
            own = await self.matches.find_one({"_id": self._oid(seed)})
            if own:   # a retry always returns the match this request made, even if cancelled since
                return own
        existing = await self.find_existing_canonical_match(normalized)
        if existing:
            return await self._reuse(existing, normalized, source_type, request_id)

        # New record: kickoff must be ahead, unless the clubs accepted before it passed.
        kickoff = self.kickoff_of(normalized)
        if kickoff <= datetime.now(timezone.utc):
            accepted = req.get("accepted_at")
            if isinstance(accepted, datetime) and accepted.tzinfo is None:
                accepted = accepted.replace(tzinfo=timezone.utc)
            if not (source_type == "club_request" and isinstance(accepted, datetime) and accepted < kickoff):
                raise LifecycleError("The scheduled kickoff must be in the future", 422)
        if source_type == "admin_created":
            cancelled = sum(self._token(m.get("status")) in CANCELLED for m in await self._same_slot(normalized))
            seed = f"admin-match:{self.fixture_key_for(normalized)}:{cancelled}"

        now = datetime.now(timezone.utc)
        oid = self._oid(seed)
        record = {
            **normalized,
            "_id": oid, "match_id": "M-" + self._stable(seed).upper(),
            "fixture_key": self.fixture_key_for(normalized),
            "source_type": source_type, "lifecycle_source": source_type,
            "source_request_ids": [request_id] if request_id else [],
            "created_by": actor_id, "updated_by": actor_id,
            "created_at": now, "updated_at": now,
            "status_revision": 0, "tracking_request_id": None, "assignment_id": None,
        }
        if request_id:
            record["source_request_id"] = request_id
        try:
            await self.matches.update_one({"_id": oid}, {"$setOnInsert": record}, upsert=True)
        except Exception as exc:
            if getattr(exc, "code", None) != 11000:
                raise
        stored = await self.matches.find_one({"_id": oid})
        if stored:
            return stored
        winner = await self.find_existing_canonical_match(normalized)   # lost a race
        if not winner:
            raise RuntimeError("Canonical match write did not produce a readable matches record")
        return await self._reuse(winner, normalized, source_type, request_id)

    async def create_or_get_match_from_accepted_request(self, fixture: dict, request_doc: dict, actor_id: str) -> dict:
        return await self.create_or_get(fixture, source_type="club_request", actor_id=actor_id,
                                        source_request=request_doc)

    async def create_admin_scheduled_match(self, fixture: dict, actor_id: str) -> dict:
        return await self.create_or_get(fixture, source_type="admin_created", actor_id=actor_id)

    async def register_player_reported(self, fixture: dict, match_id: str, actor_id: str, own_ids) -> dict:
        """Register a club-confirmed, player-reported fixture, keeping its existing match ID."""
        normalized = await self.normalize_fixture(fixture)
        if not {normalized["home_club_id"], normalized["away_club_id"]} & set(own_ids):
            raise LifecycleError("This club is not a participant in the selected fixture", 403)
        await self.ensure_indexes()
        existing = await self.find_existing_canonical_match(normalized)
        if existing:
            return existing
        now = datetime.now(timezone.utc)
        oid = self._oid(f"player-reported:{match_id}")
        await self.matches.update_one({"_id": oid}, {"$setOnInsert": {
            **normalized, "_id": oid, "match_id": match_id,
            "fixture_key": self.fixture_key_for(normalized),
            "source_type": "player_request", "lifecycle_source": "player_request",
            "source_request_ids": [], "created_by": actor_id, "updated_by": actor_id,
            "created_at": now, "updated_at": now, "status_revision": 0,
            "tracking_request_id": None, "assignment_id": None,
        }}, upsert=True)
        return await self.matches.find_one({"_id": oid})

    def _oid(self, seed: str):
        try:
            from bson import ObjectId
            return ObjectId(self._stable(seed))
        except ImportError:
            return self._stable(seed)

    async def find_canonical_match(self, match_id: str) -> Optional[dict]:
        """Lookup without club authorisation, for admin and DCO reads."""
        wanted = self._text(match_id)
        if not wanted:
            return None
        clauses = [{f: wanted} for f in ("match_id", "source_request_id", "source_request_ids",
                                         "reference_id", "request_id", "fixture_id")]
        try:
            from bson import ObjectId
            if ObjectId.is_valid(wanted):
                clauses.append({"_id": ObjectId(wanted)})
        except ImportError:
            pass
        return (await self.matches.find_one({"match_id": wanted})
                or await self.matches.find_one({"$or": clauses}))

    async def matches_for_club(self, own_ids, name: str = "", since_days: int = 7, limit: int = 100) -> list:
        """The one club fixture query, shared by the dashboard and matchday screens."""
        since = datetime.now(timezone.utc) - timedelta(days=since_days)
        day = since.strftime("%Y-%m-%d")
        # Old documents may hold `date`, a datetime, or no date at all.
        recent = [{"match_date": {"$gte": day}}, {"match_date": {"$gte": since}}, {"date": {"$gte": day}},
                  {"date": {"$gte": since}}, {"match_date": None, "date": None}]
        ids = [str(i) for i in own_ids]
        owned = [{f: {"$in": ids}} for f in ("home_club_id", "away_club_id", "home_team_id", "away_team_id")]
        if name:
            exact = {"$regex": "^\\s*" + r"\s+".join(map(re.escape, name.split())) + "\\s*$", "$options": "i"}
            owned += [{"home_team": exact}, {"away_team": exact}]
        rows = await self.matches.find({"$and": [{"$or": owned}, {"$or": recent}]}
                                       ).sort("match_date", 1).limit(limit).to_list(length=limit)
        return [r for r in rows if self.side_for(r, set(ids), [name])]

    async def resolve_canonical_match_for_club(self, club_identity, match_id: str):
        """The single fixture resolver/authorization gate used by club APIs.

        Canonical `matches` wins. Legacy fixture rows are aliases only and must
        resolve to a canonical match. Tracking requests are never fixtures.
        Returns (match_document, authoritative_side).
        """
        wanted = self._text(match_id)
        if not wanted:
            raise LifecycleError("A canonical match ID is required", 422)
        own_ids, own_names = set(), set()
        values = club_identity if isinstance(club_identity, (list, tuple, set)) else [club_identity]
        for value in values:
            cid = self._text(value)
            if not cid:
                continue
            own_ids.add(cid)
            try:
                club = await self.registered_club(cid)
                record = club["record"]
                own_ids.update(self._text(record.get(k)) for k in ("club_id", "user_id", "unique_id", "_id") if self._text(record.get(k)))
                own_names.add(self._text(club["name"]).casefold())
            except LifecycleError:
                continue
        match = await self.matches.find_one({"match_id": wanted})
        if not match and len(wanted) == 24:
            try:
                from bson import ObjectId
                match = await self.matches.find_one({"_id": ObjectId(wanted)})
            except Exception:
                pass
        if not match and self.legacy_fixtures is not None:
            alias_fields = ("match_id", "fixture_id", "reference_id", "request_id", "id")
            legacy = await self.legacy_fixtures.find_one({"$or": [{field: wanted} for field in alias_fields]})
            if legacy:
                aliases = {wanted}
                aliases.update(self._text(legacy.get(field)) for field in alias_fields if self._text(legacy.get(field)))
                match = await self.matches.find_one({"$or": [
                    {"match_id": {"$in": list(aliases)}},
                    {"source_request_id": {"$in": list(aliases)}},
                ]})
        if not match and self.requests is not None:
            request_clauses = [{field: wanted} for field in ("match_id", "reference_id", "request_id")]
            if len(wanted) == 24:
                try:
                    from bson import ObjectId
                    request_clauses.append({"_id": ObjectId(wanted)})
                except Exception:
                    pass
            request_doc = await self.requests.find_one({"$or": request_clauses})
            if request_doc:
                status = self._text(request_doc.get("status")).lower()
                linked_id = self._text(request_doc.get("match_id"))
                if linked_id:
                    match = await self.matches.find_one({"match_id": linked_id})
                if not match:
                    if status in {"accepted", "approved", "confirmed"}:
                        raise LifecycleError("This accepted request is awaiting canonical match reconciliation; retry after reconciliation", 409)
                    raise LifecycleError("A pending or declined match request is not a matchday fixture", 409)
        if not match:
            raise LifecycleError("Canonical match not found", 404)
        side = self.side_for(match, own_ids, own_names)
        if side:
            return match, side
        raise LifecycleError("This club is not a participant in the selected fixture", 403)

    _WORDING = {
        "admin_match_scheduled": ("New Match Scheduled", "is scheduled for"),
        "match_status_cancelled": ("Match Cancelled", "has been cancelled. It was set for"),
        "match_status_postponed": ("Match Postponed", "has been postponed. It was set for"),
        "match_status_scheduled": ("Match Rescheduled", "has been rescheduled to"),
        "match_status_live": ("Match Started", "is now live. Kickoff was"),
        "match_status_completed": ("Match Completed", "has been completed. It was played on"),
    }

    async def notify_match_participants_once(self, match: dict, *, event: str, actor_id: str = "") -> None:
        if self.notifications is None:
            return
        mid = self._text(match.get("match_id"))
        title, phrase = self._WORDING.get(event.split(":")[0], ("Match Confirmed", "is scheduled for"))
        for cid, side in ((match.get("home_club_id"), "home"), (match.get("away_club_id"), "away")):
            cid = self._text(cid)
            if not cid:
                continue
            try:
                club = await self.registered_club(cid)
            except LifecycleError as exc:
                if self.logger:
                    self.logger.warning("match notification skipped %s: %s", cid, exc)
                continue
            user_id = self._text(club["record"].get("user_id") or club["record"].get("unique_id") or cid)
            event_key = f"{event}:{mid}:{cid}"
            oid_hex = self._stable("notification:" + event_key)
            try:
                from bson import ObjectId
                oid = ObjectId(oid_hex)
            except Exception:
                oid = oid_hex
            try:
                await self.notifications.update_one({"_id": oid}, {"$setOnInsert": {
                    "user_id": user_id, "unique_id": user_id, "club_id": cid, "user_type": "club",
                    "title": title,
                    "message": (f"{match.get('home_team')} vs {match.get('away_team')} {phrase} "
                                f"{match.get('match_date')} at {match.get('match_time')} ({match.get('match_timezone')})."),
                    "type": "match_scheduled", "event_key": event_key,
                    "match_id": mid, "side": side, "read": False,
                    "created_at": datetime.now(timezone.utc), "created_by": actor_id,
                    "action_url": f"/club/matchday-lineup?club_id={cid}&match_id={mid}",
                }}, upsert=True)
            except Exception as exc:
                if self.logger:
                    self.logger.warning("match notification failed %s: %s", event_key, exc)

    # ── Tracking request (stats_requests is the only assignment record) ──
    def new_tracking_request(self, match: dict, actor_id: str, notes: str = "",
                             source_request: Optional[dict] = None) -> dict:
        now = datetime.now(timezone.utc)
        mid = self._text(match.get("match_id"))
        digest = hashlib.sha256(("match-centre-tracking:" + mid).encode()).hexdigest()
        stable = digest[:20].upper()
        agreement = self.parse_tracking(match)
        scope = agreement if agreement in SCOPES else "club_only"
        req = source_request or {}
        club_id = self._text(req.get("requesting_club_id") or match.get("home_club_id"))
        home, away = self._text(match.get("home_team")), self._text(match.get("away_team"))
        return {
            "_id": self._oid("match-centre-tracking:" + mid),
            "request_id": f"MCR-{stable}", "reference_id": f"MC-{stable}", "assignment_id": f"MCA-{stable}",
            "source": "match_centre", "scope": "match", "entity_type": "club", "request_type": "club",
            "tracking_type": scope, "tracking_agreement": scope, "status": "pending", "match_id": mid,
            "match_type": match.get("match_type") or match.get("competition") or "",
            "category": match.get("category") or "", "competition": match.get("competition") or "",
            "home_team": home, "away_team": away,
            "match_date": match.get("match_date") or "", "match_time": match.get("match_time") or "",
            "match_timezone": match.get("match_timezone") or DEFAULT_TZ,
            "venue": match.get("venue") or "",
            "venue_address": match.get("venue_detailed_address") or match.get("venue") or "",
            "venue_state": match.get("venue_state") or match.get("state") or "",
            "venue_lga": match.get("venue_lga") or match.get("lga") or "",
            "venue_country": match.get("venue_country") or match.get("country") or "",
            "club_id": club_id, "club_ids": [match.get("home_club_id"), match.get("away_club_id")],
            "club_name": f"{home} vs {away}",
            "player_ids": [], "player_request_states": [], "player_requests": [],
            "requested_by": club_id if req else "match_centre",
            "requested_by_name": req.get("requesting_club_name") or "Match Centre (Admin)",
            "notes": notes or match.get("notes") or "",
            "created_by": actor_id, "created_at": now, "submitted_at": now, "updated_at": now,
        }

    async def get_or_create_tracking_request(self, match: dict, stats, actor_id: str, *,
                                             notes: str = "", source_request: Optional[dict] = None):
        """Returns (request or None, created). Retries reuse the same record."""
        if (stats is None or self.parse_tracking(match) not in TRACKED
                or self._token(match.get("status")) not in ("", "scheduled")):
            return None, False
        candidate = self.new_tracking_request(match, actor_id, notes, source_request)
        rows = await stats.find({"match_id": match["match_id"]}).limit(500).to_list(length=500)
        open_rows = [r for r in rows if not r.get("parent_request_id") and r.get("entity_type") != "player"
                     and self._token(r.get("status")) not in CLOSED_REQUEST]
        # With a request from each team, neither one may stand in for the match record.
        # Paid match requests only ever use the shared record: attaching their tokens to
        # one team's own stats request would tie that team's request to the other club.
        current = next((r for r in open_rows if r.get("source") == "match_centre"),
                       open_rows[0] if len(open_rows) == 1 and source_request is None else None)
        created = False
        if current is None:
            try:
                result = await stats.update_one({"_id": candidate["_id"]}, {"$setOnInsert": candidate}, upsert=True)
                created = bool(getattr(result, "upserted_id", None))
            except Exception as exc:
                if getattr(exc, "code", None) != 11000:
                    raise
            current = await stats.find_one({"_id": candidate["_id"]})
        if not current:
            raise RuntimeError("Tracking request could not be confirmed")
        cost = int((source_request or {}).get("token_cost") or 0)
        live = not current.get("token_settled") and self._token(current.get("status")) not in CLOSED_REQUEST
        # Once allowances exist the holders are recorded, and token_cost may legitimately
        # be 0 because the prepaid places were spent: a retry must not add it back.
        if cost and live and not current.get("token_cost") and "player_allowances" not in current:
            holder = self._text(source_request.get("requesting_club_id"))
            fields = {"token_cost": cost, "tokens_locked": cost, "token_holder_id": holder,
                      "source_request_id": self._text(source_request.get("_id"))}
            result = await stats.update_one(
                {"_id": current["_id"], "token_cost": {"$in": [None, 0]},
                 "player_allowances": {"$exists": False}, "token_settled": {"$ne": True}},
                {"$set": fields})
            if result.modified_count == 1:
                current.update(fields)
        if live and current.get("token_holder_id"):
            await sync_claim_keys(stats, current["_id"])   # also repairs an interrupted attempt
        await self.matches.update_one({"_id": match["_id"]}, {"$set": {
            "tracking_request_id": current.get("request_id") or str(current["_id"])}})
        return current, created

    async def _club_id_on_record(self, club_id: str, payers: set) -> str:
        """A club can be known by several IDs. Return the one its tokens are filed under."""
        if not club_id or club_id in payers:
            return club_id
        try:
            record = (await self.registered_club(club_id))["record"]
        except LifecycleError:
            return club_id
        aliases = (self._text(record.get(k)) for k in ("club_id", "user_id", "unique_id", "_id"))
        return next((alias for alias in aliases if alias in payers), club_id)

    async def sync_tracking_players(self, match: dict, stats, squads) -> int:
        """Embed both clubs' selected players in the match tracking request (existing contract).

        A roster row is information only: it carries its club so that only a player
        whose club paid (paid_player_row) can be assigned or claimed.
        """
        if stats is None or squads is None or self.parse_tracking(match) not in PLAYER_SCOPES:
            return 0
        for _ in range(3):   # retry if the record changes while the squads are being read
            request = await stats.find_one({"match_id": match.get("match_id"), "source": "match_centre"})
            if (not request or request.get("token_settled")
                    or self._token(request.get("status")) in CLOSED_REQUEST):
                return 0
            payers = {self._text(request.get("token_holder_id"))}
            payers |= {self._text(h.get("club_id")) for h in request.get("co_token_holders") or []}
            payers |= {self._text(c) for c in request.get("player_allowances") or {}}
            payers.discard("")
            selected = {}   # player_id -> club_id
            for row in await squads.find({"match_id": match.get("match_id")}).limit(10).to_list(length=10):
                club = self._text(row.get("club_id") or match.get(f"{row.get('side')}_club_id"))
                club = await self._club_id_on_record(club, payers)
                for pid in (self._text(p) for p in row.get("player_ids") or []):
                    if pid and (pid not in selected or club in payers):
                        selected[pid] = club
            current = request.get("player_requests") or request.get("player_request_states") or []
            old = {r.get("player_id"): dict(r) for r in current}
            # Work already started or assigned is kept even if the player leaves the squad.
            keep = [pid for pid, r in old.items() if pid not in selected and (
                self._token(r.get("status")) not in ("", "pending")
                or any(r.get(k) for k in ("assigned_dco_id", "dco_id", "assigned_scout_id")))]
            states, ref = [], request.get("reference_id")
            # The high-water mark stops a removed player's reference being issued again.
            serial = max([int(request.get("player_serial_high") or 0)]
                         + [int(r.get("player_serial") or 0) for r in old.values()])
            for pid in list(selected) + keep:
                if pid not in old:
                    serial += 1
                    old[pid] = {"player_id": pid, "player_serial": f"{serial:02d}", "club_reference_id": ref,
                                "reference_id": f"{ref}-{serial:02d}", "status": "Pending"}
                unstarted = self._token(old[pid].get("status")) in ("", "pending")
                if selected.get(pid) and (unstarted or not old[pid].get("club_id")):
                    old[pid]["club_id"] = selected[pid]
                states.append(old[pid])
            result = await stats.update_one(
                {"_id": request["_id"], "token_settled": {"$ne": True}, "updated_at": request.get("updated_at"),
                 "player_request_states": request.get("player_request_states")},
                {"$set": {"player_ids": [s["player_id"] for s in states], "player_request_states": states,
                          "player_requests": states, "player_serial_high": serial,
                          "updated_at": datetime.now(timezone.utc)}})
            if result.matched_count == 1:
                await sync_claim_keys(stats, request["_id"])
                return len(states)
        if self.logger:
            self.logger.warning("Tracked player sync kept changing, match=%s", match.get("match_id"))
        return 0

    # ── Status transitions ──
    async def transition_match_status(self, match: dict, requested: str, *, actor_id: str,
                                      reason: str = "", schedule: Optional[dict] = None):
        """Returns (updated_match, old_status, changed)."""
        requested = "live" if self._token(requested) == "in_progress" else self._token(requested)
        if requested not in TRANSITIONS:
            raise LifecycleError("Status must be scheduled, live, completed, postponed or cancelled", 422)
        old = self._token(match.get("status")) or "scheduled"
        old = {"in_progress": "live", "canceled": "cancelled"}.get(old, old)
        if requested == old:
            return match, old, False
        if requested not in TRANSITIONS.get(old, set()):
            raise LifecycleError(f"Cannot transition match from {old} to {requested}", 409)
        changes = {"status": requested, "status_revision": int(match.get("status_revision") or 0) + 1,
                   "updated_at": datetime.now(timezone.utc), "updated_by": actor_id, "status_reason": reason}
        update = {"$set": changes}
        if requested == "cancelled":
            update["$unset"] = {"fixture_key": ""}
        if old == "postponed" and requested == "scheduled":
            if not all((schedule or {}).get(k) for k in ("match_date", "match_time", "match_timezone")):
                raise LifecycleError("Rescheduling needs a new date, kickoff time and timezone", 422)
            moved = await self.normalize_fixture({**match, **schedule})
            clash = await self.find_existing_canonical_match(moved)
            if clash and clash["_id"] != match["_id"]:
                raise LifecycleError(f"The new kickoff conflicts with Match ID {clash.get('match_id')}", 409)
            changes.update({k: moved[k] for k in ("match_date", "date", "match_time", "time", "match_timezone", "timezone")})
            changes["fixture_key"] = self.fixture_key_for(moved)
        result = await self.matches.update_one({"_id": match["_id"], "status": match.get("status")}, update)
        if result.matched_count != 1:
            raise LifecycleError("Match status changed concurrently; reload and retry", 409)
        return await self.matches.find_one({"_id": match["_id"]}), old, True
# SECTION END: MODELS AND CLASSES

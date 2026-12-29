"""
Venue presence rules for DCO "not tracked" reports. The server decides; the screen only reports fixes.

A report is accepted only when the DCO (1) sends a fresh, accurate fix inside the venue geofence and
(2) has already built up enough time on site, recorded by server clock during the match window.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import math
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from services.stats_request_alignment import kickoff_datetime, resolve_registered_venue
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
RADIUS_M = float(os.getenv("NOT_TRACKED_RADIUS_M", "200"))
MAX_ACCURACY_M = float(os.getenv("NOT_TRACKED_MAX_ACCURACY_M", "100"))
MIN_ON_SITE_S = int(os.getenv("NOT_TRACKED_MIN_ON_SITE_S", "600"))
ACCURACY_ALLOWANCE_M = 50          # most that poor accuracy may stretch the geofence
MAX_FIX_AGE_S = 180
MAX_PING_GAP_S = 180               # longer gaps do not count as time on site
MAX_SPEED_MS = 55                  # about 200 km/h
OPENS_BEFORE, CLOSES_AFTER = timedelta(minutes=60), timedelta(hours=5)
FULL_TIME_REASONS = {"did_not_play", "absent", "no_recordable_action"}
FULL_TIME = timedelta(minutes=105)


class PresenceError(ValueError):
    pass
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(a))


def _coords(doc: Optional[dict], lat_keys: tuple, lon_keys: tuple) -> Optional[tuple]:
    doc = doc or {}
    try:
        lat = float(next(doc[k] for k in lat_keys if doc.get(k) not in (None, "")))
        lon = float(next(doc[k] for k in lon_keys if doc.get(k) not in (None, "")))
    except (StopIteration, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
        return None
    return lat, lon


def parse_fix(data: dict, now: datetime) -> dict:
    point = _coords(data, ("geo_lat", "geoLat"), ("geo_lon", "geoLon"))
    try:
        accuracy = float(data.get("geo_accuracy"))
        captured = float(data.get("geo_captured_at")) / 1000
    except (TypeError, ValueError):
        accuracy = captured = math.nan
    if not point or not math.isfinite(accuracy) or accuracy <= 0 or not math.isfinite(captured):
        raise PresenceError("Live GPS location is required. Turn on location and allow access.")
    if accuracy > MAX_ACCURACY_M:
        raise PresenceError(f"GPS signal is too weak (±{accuracy:.0f} m). Move into the open and try again.")
    if abs(now.timestamp() - captured) > MAX_FIX_AGE_S:
        raise PresenceError("The location reading is out of date. Check your phone's clock and try again.")
    return {"lat": point[0], "lon": point[1], "accuracy": accuracy}


async def fixture_of(row: dict, *, requests, matches) -> dict:
    """The assignment, its request and the fixture record; the fixture wins (reschedules)."""
    from bson import ObjectId
    request_id = str(row.get("stats_request_id") or row.get("request_id") or "")
    clauses = [{"request_id": request_id}]
    if ObjectId.is_valid(request_id):
        clauses.append({"_id": ObjectId(request_id)})
    request = (await requests.find_one({"$or": clauses}) if request_id else None) or {}
    merged = {**request, **{k: v for k, v in row.items() if v not in (None, "")}}
    if matches is not None and merged.get("match_id"):
        match = await matches.find_one({"match_id": merged["match_id"]}) or {}
        for key in ("match_date", "match_time", "match_timezone", "venue_id", "venue_name"):
            if match.get(key) not in (None, ""):
                merged[key] = match[key]
        if merged.get("home_club_id") in (None, "") and match.get("home_club_id"):
            merged["home_club_id"] = match["home_club_id"]
        # Coordinates entered with the fixture in the Match Centre: the last fallback for the geofence.
        for target, key in (("venue_gps_lat", "gps_lat"), ("venue_gps_lng", "gps_lng")):
            if merged.get(target) in (None, "") and match.get(key) not in (None, ""):
                merged[target] = match[key]
    return merged


async def venue_point(fixture: dict, *, venues, clubs) -> Optional[dict]:
    """Registered venue first, then the home club's registered ground, then the request's copy."""
    name = str(fixture.get("venue_name") or fixture.get("venue") or "").strip()

    def found(point: tuple, label: Any, source: str) -> dict:
        return {"lat": point[0], "lon": point[1], "name": str(label or name or "the venue"), "source": source}

    registered = await resolve_registered_venue(venues, fixture.get("venue_id"))
    point = _coords(registered, ("venue_gps_lat",), ("venue_gps_lng",))
    if point:
        return found(point, registered.get("venue_name"), "venue record")
    if name and venues is not None:
        exact = {"$regex": "^" + re.escape(name) + "$", "$options": "i"}
        doc = await venues.find_one({"$or": [{"venue_name": exact}, {"name": exact}]})
        point = _coords(doc, ("gps_lat",), ("gps_lng", "gps_lon"))
        if point:
            return found(point, name, "venue record")
    home = str(fixture.get("home_club_id") or "")
    if home and clubs is not None:
        club = await clubs.find_one({"$or": [{"club_id": home}, {"user_id": home}]}) or {}
        for suffix, ground in (("", "stadium"), ("2", "stadium2")):
            title = str(club.get(ground) or "").strip()
            if (not suffix and not name) or (title and title.casefold() == name.casefold()):
                point = _coords(club, (f"stadium_gps{suffix}_lat",), (f"stadium_gps{suffix}_lng",))
                if point:
                    return found(point, title, "club ground record")
    point = _coords(fixture, ("venue_gps_lat",), ("venue_gps_lng", "venue_gps_lon"))
    return found(point, name, "stats request record") if point else None


def _kickoff(fixture: dict) -> datetime:
    try:
        return kickoff_datetime(str(fixture.get("match_date") or "")[:10], fixture.get("match_time"),
                                fixture.get("match_timezone"))
    except ValueError as exc:
        raise PresenceError("This match has no valid kickoff time. Ask the admin to correct it.") from exc


def _aware(value: Any) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)   # Mongo returns naive UTC


async def record_fix(row: dict, data: dict, *, collection, fixture: dict, venue: Optional[dict],
                     now: datetime) -> dict:
    """Store one server-timed fix and add to the time on site. Returns the current standing."""
    kickoff = _kickoff(fixture)
    if not kickoff - OPENS_BEFORE <= now <= kickoff + CLOSES_AFTER:
        raise PresenceError("Location is recorded from 1 hour before kickoff to 5 hours after.")
    if not venue:
        raise PresenceError("This venue has no GPS coordinates. Ask the admin to add them.")
    fix = parse_fix(data, now)
    previous = row.get("presence") or {}
    on_site = float(previous.get("on_site_s") or 0)
    then = _aware(previous.get("at"))
    gap = (now - then).total_seconds() if then else None
    if gap is not None:
        moved = distance_m(previous["lat"], previous["lon"], fix["lat"], fix["lon"])
        real = moved - fix["accuracy"] - float(previous.get("accuracy") or 0)
        if real > 1000 and real / max(gap, 1) > MAX_SPEED_MS:
            raise PresenceError("Your location jumped further than is possible. Turn off mock location.")
    away = distance_m(venue["lat"], venue["lon"], fix["lat"], fix["lon"])
    inside = away - min(fix["accuracy"], ACCURACY_ALLOWANCE_M) <= RADIUS_M
    if inside and previous.get("inside") and gap is not None and gap <= MAX_PING_GAP_S:
        on_site += max(gap, 0)
    state = {**fix, "at": now, "inside": inside, "on_site_s": on_site}
    await collection.update_one({"_id": row["_id"]}, {"$set": {"presence": state}})
    return {"inside": inside, "distance_m": round(away), "accuracy_m": round(fix["accuracy"]),
            "on_site_s": int(on_site), "required_s": MIN_ON_SITE_S, "radius_m": int(RADIUS_M),
            "venue_name": venue["name"], "venue_source": venue["source"]}


async def verify_report(row: dict, reason_code: str, data: dict, *, collection, fixture: dict,
                        venue: Optional[dict], now: datetime) -> dict:
    """All conditions for a not-tracked report; returns the evidence to keep with it."""
    kickoff = _kickoff(fixture)
    earliest = kickoff + (FULL_TIME if reason_code in FULL_TIME_REASONS else timedelta())
    if now < earliest:
        raise PresenceError("This reason can be submitted only after "
                            + ("full time." if reason_code in FULL_TIME_REASONS else "kickoff."))
    standing = await record_fix(row, data, collection=collection, fixture=fixture, venue=venue, now=now)
    if not standing["inside"]:
        raise PresenceError(f"You are {standing['distance_m']} m from {standing['venue_name']}. "
                            f"You must be within {standing['radius_m']} m.")
    if standing["on_site_s"] < MIN_ON_SITE_S:
        raise PresenceError(f"Only {standing['on_site_s'] // 60} of {MIN_ON_SITE_S // 60} minutes recorded "
                            "at the venue. Keep the tracker open while you are there.")
    standing["verified_at"] = now.isoformat()
    standing["summary"] = (f"{standing['distance_m']} m from {standing['venue_name']} "
                           f"(±{standing['accuracy_m']} m), {standing['on_site_s'] // 60} min on site, "
                           f"coordinates from {standing['venue_source']}")
    return standing
# SECTION END: HELPERS

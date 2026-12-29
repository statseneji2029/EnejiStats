"""
EnejiStats public SEO routes
============================

Drop-in FastAPI router for public player discovery.

This module deliberately lives outside the authenticated player dashboard
router.  Player dashboards are private application screens; player profile
pages, robots.txt, and sitemaps must be public and crawlable.

Integration in main.py:

    import seo_routes as _seo

    _seo.setup_dependencies(
        globals(),
        profile_page_path=_TEMPLATES_DIR / "player-profile.html",
    )
    # The existing main.py route owns /player-profile.html.  Update that
    # handler to call _seo.legacy_player_profile(request) when id is present.
    app.include_router(_seo.router)

The router expects a Motor/Mongo players collection to be available under
the name ``players_collection`` in main.py globals().  It supports the
existing EnejiStats identifiers: user_id, player_id, and Mongo _id.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import html
import math
import os
import re
import unicodedata
from datetime import date, datetime
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import (
    HTMLResponse,
    JSONResponse,
    PlainTextResponse,
    RedirectResponse,
    Response,
)

from services import privacy as _privacy


router = APIRouter(tags=["public-seo"])

players_collection = None
clubs_collection = None
player_stats_collection = None
match_stats_collection = None
match_data_collection = None
logger = None
MongoSerializer = None
profile_page_path: Optional[Path] = None

#: Set only when the origin is fixed explicitly (PUBLIC_SITE_URL or setup_dependencies).
PUBLIC_SITE_URL = os.getenv("PUBLIC_SITE_URL", "").strip().rstrip("/")


def _origin() -> str:
    """Canonical origin for absolute addresses: the fixed one, else the visitor's own."""
    if PUBLIC_SITE_URL:
        return PUBLIC_SITE_URL
    from services import site_pages
    return site_pages.site_url()


def setup_dependencies(
    main_globals: dict[str, Any],
    *,
    profile_page_path: str | Path,
    public_site_url: Optional[str] = None,
) -> None:
    """Inject the existing application dependencies into this standalone router."""

    global players_collection, clubs_collection
    global player_stats_collection, match_stats_collection, match_data_collection
    global logger, MongoSerializer
    globals()["profile_page_path"] = Path(profile_page_path)

    players_collection = main_globals.get("players_collection")
    clubs_collection = main_globals.get("clubs_collection")
    player_stats_collection = main_globals.get("player_stats_collection")
    match_stats_collection = main_globals.get("match_stats_collection")
    match_data_collection = main_globals.get("match_data_collection")
    logger = main_globals.get("logger")
    MongoSerializer = main_globals.get("MongoSerializer")

    if players_collection is None:
        raise RuntimeError(
            "players_collection must be injected into seo_routes before startup"
        )

    if public_site_url:
        globals()["PUBLIC_SITE_URL"] = public_site_url.rstrip("/")


def _slugify(value: Any) -> str:
    """Create a stable, readable URL segment from a player name."""

    normalized = unicodedata.normalize("NFKD", str(value or ""))
    ascii_name = normalized.encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name).strip("-")
    return slug or "player"


def _value(doc: dict[str, Any], *keys: str, default: Any = "") -> Any:
    for key in keys:
        value = doc.get(key)
        if value not in (None, ""):
            return value
    return default


def _player_name(doc: dict[str, Any]) -> str:
    explicit_name = _value(doc, "name", "full_name", "fullName")
    if explicit_name:
        return str(explicit_name).strip()

    parts = [
        _value(doc, "first_name", "firstName"),
        _value(doc, "middle_name", "middleName"),
        _value(doc, "last_name", "lastName"),
    ]
    return " ".join(str(part).strip() for part in parts if str(part).strip()) or "Football Player"


def _string_list(value: Any) -> list[str]:
    """Normalize a scalar or list-like name field into clean display strings."""

    if value in (None, ""):
        return []
    values = value if isinstance(value, (list, tuple, set)) else [value]
    result: list[str] = []
    for item in values:
        text = str(item or "").strip()
        if text and text not in result:
            result.append(text)
    return result


def _name_forms(doc: dict[str, Any]) -> list[str]:
    """Return useful, human-readable search forms for a player's name.

    These forms are rendered as real page text and Schema.org alternateName
    values. They are not hidden keyword stuffing: each form is a legitimate
    representation from the record or a natural first/last-name ordering.
    """

    full_name = _player_name(doc)
    first = str(_value(doc, "first_name", "firstName")).strip()
    middle = str(_value(doc, "middle_name", "middleName")).strip()
    last = str(_value(doc, "last_name", "lastName")).strip()
    forms: list[str] = []

    def add(value: Any) -> None:
        text = str(value or "").strip()
        if text and text.lower() != "football player" and text not in forms:
            forms.append(text)

    add(full_name)
    add(" ".join(part for part in (first, middle, last) if part))
    add(" ".join(part for part in (first, last) if part))
    add(" ".join(part for part in (last, first) if part))
    add(" ".join(part for part in (last, middle, first) if part))

    for key in (
        "alias",
        "aliases",
        "alternate_name",
        "alternate_names",
        "alternateName",
        "known_as",
        "knownAs",
        "nickname",
        "nicknames",
        "search_names",
        "searchNames",
        "display_name",
        "displayName",
    ):
        for value in _string_list(doc.get(key)):
            add(value)

    return forms


def _absolute_media(value: Any) -> str:
    """Absolute address of an uploaded image, or '' when there is none or it is not a web address."""
    text = str(value or "").strip()
    if not text or text.startswith("data:"):
        return ""
    if text.startswith(("http://", "https://")):
        return text
    if text.startswith("//"):
        return "https:" + text
    return f"{_origin()}/{text.lstrip('/')}"


def _player_id(doc: dict[str, Any]) -> str:
    return str(_value(doc, "player_id", "user_id", default=doc.get("_id", "")))


def _profile_path(doc: dict[str, Any]) -> str:
    player_id = _player_id(doc)
    return f"/players/{quote(player_id, safe='')}/{quote(_slugify(_player_name(doc)), safe='')}"


def _is_public(doc: dict[str, Any]) -> bool:
    """Only publish profiles that have not explicitly opted out or been removed."""

    if doc.get("profile_visible") is False:
        return False
    if doc.get("is_public") is False or doc.get("public") is False:
        return False
    if doc.get("deleted") is True or doc.get("deactivated") is True:
        return False
    if str(doc.get("status", "")).lower() in {"deleted", "removed", "deactivated", "private"}:
        return False
    return True


def _number(value: Any) -> int | float:
    if isinstance(value, dict):
        value = value.get("value", value.get("total", 0))
    try:
        parsed = float(value or 0)
    except (TypeError, ValueError, OverflowError):
        return 0
    if parsed != parsed or parsed in (float("inf"), float("-inf")):
        return 0
    return int(parsed) if parsed.is_integer() else parsed


def _json_safe(value: Any) -> Any:
    """Delegate BSON/time conversion to main.py, preserving date-only values."""
    if isinstance(value, date) and not isinstance(value, datetime):
        return value.isoformat()
    return MongoSerializer.serialize_value(value)

def _public_player(doc: dict[str, Any]) -> dict[str, Any]:
    """Return an allow-listed public projection; never expose the raw document."""

    name = _player_name(doc)
    season = _value(doc, "season", "current_season", default={})
    career = _value(doc, "career", "career_stats", default={})
    season = season if isinstance(season, dict) else {}
    career = career if isinstance(career, dict) else {}
    player_id = _player_id(doc)
    name_forms = _name_forms(doc)

    payload: dict[str, Any] = {
        "id": player_id,
        "player_id": player_id,
        "name": name,
        "alternate_names": [form for form in name_forms if form != name],
        "first_name": _value(doc, "first_name", "firstName"),
        "last_name": _value(doc, "last_name", "lastName"),
        "position": _value(doc, "position", "preferred_position", "preferredPosition"),
        "preferred_position": _value(doc, "preferred_position", "preferredPosition", "position"),
        "club": _value(doc, "current_club", "club", "club_name", "clubName", default="Free Agent"),
        "current_club": _value(doc, "current_club", "club", "club_name", "clubName", default="Free Agent"),
        "nationality": _value(doc, "nationality", "country", default="Nigerian"),
        "state": _value(doc, "state", "home_state"),
        "home_state": _value(doc, "home_state", "state"),
        "height": _value(doc, "height", "height_cm", "heightCm"),
        "weight": _value(doc, "weight", "weight_kg", "weightKg"),
        "preferred_foot": _value(doc, "preferred_foot", "preferredFoot", "dominant_foot", "dominantFoot"),
        "jersey_number": _value(doc, "jersey_number", "jerseyNumber"),
        "playing_category": _value(doc, "playing_category", "playingCategory", "player_category", "playerCategory", "category"),
        "player_category": _value(doc, "player_category", "playerCategory", "playing_category", "playingCategory", "category"),
        "player_level": _value(doc, "player_level", "playerLevel", "playing_level", "playingLevel", "level"),
        "playing_level": _value(doc, "playing_level", "playingLevel", "player_level", "playerLevel", "level"),
        "secondary_positions": _string_list(_value(doc, "secondary_positions", "secondaryPositions")),
        "verified": bool(_value(doc, "verified", "is_verified", "isVerified", default=False)),
        "rating": _number(_value(doc, "rating", "performance_rating", default=0)),
        "bio": _value(doc, "bio", "description"),
        "achievements": _json_safe(_value(doc, "achievements", "awards", "badges", default=[])),
        "season": _json_safe(season),
        "career": _json_safe(career),
        "photo_url": _absolute_media(_value(
            doc, "photo_url", "photo", "avatar", "profile_photo", "profileImage", "imageUrl"
        )),
        "club_id": str(_value(doc, "club_id", "clubId")),
        "url": f"{_origin()}{_profile_path(doc)}",
        "created": _date_value(_value(doc, "created_at", "createdAt")) or "",
        "modified": _date_value(_value(doc, "updated_at", "updatedAt", "modified_at", "created_at", "createdAt")) or "",
    }

    # Keep only non-sensitive, explicitly public fields in the embed payload.
    # DOB is included only when the player has opted into DOB visibility.
    if _privacy.dob_visible(doc):
        payload["dob"] = _json_safe(
            _value(doc, "dob", "date_of_birth", "dateOfBirth")
        )

    return payload


async def _resolve_player(uid: str) -> Optional[dict[str, Any]]:
    if players_collection is None:
        raise RuntimeError("seo_routes.setup_dependencies() has not been called")

    doc = await players_collection.find_one(
        {"$or": [{"user_id": uid}, {"player_id": uid}, {"unique_id": uid}]}
    )
    if not doc and len(uid) == 24:
        try:
            doc = await players_collection.find_one({"_id": ObjectId(uid)})
        except Exception:
            doc = None
    return doc


def _date_value(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if value:
        match = re.match(r"^\d{4}-\d{2}-\d{2}", str(value))
        return match.group(0) if match else None
    return None


def _sentences(parts: list[str], limit: int = 160) -> str:
    """Join whole sentences while they fit, so a description is never cut in the middle of a word."""
    text = ""
    for part in parts:
        part = " ".join(str(part or "").split())
        if not part:
            continue
        candidate = f"{text} {part}".strip()
        if len(candidate) > limit:
            if not text:
                return candidate[: limit - 1].rsplit(" ", 1)[0].rstrip(" ,.;:-") + "…"
            continue
        text = candidate
    return text


def _plural(count: Any, noun: str) -> str:
    return f"{count} {noun}" if count == 1 else f"{count} {noun}s"


def _has_club(player: dict[str, Any]) -> bool:
    club = str(player.get("club") or "").strip()
    return bool(club) and club.lower() not in ("free agent", "none", "n/a", "unattached")


def _meta_description(player: dict[str, Any]) -> str:
    name = player["name"]
    position = str(player.get("position") or "football player")
    article = "an" if position[:1].lower() in "aeiou" else "a"
    club = f" for {player['club']}" if _has_club(player) else ""
    origin = ", ".join(str(v) for v in (player.get("state"), player.get("nationality")) if v)
    totals = player.get("totals") if isinstance(player.get("totals"), dict) else {}
    played = _number(totals.get("matches", 0))
    tracked = (
        f"{_plural(played, 'match')} tracked: {_plural(_number(totals.get('goals', 0)), 'goal')}, "
        f"{_plural(_number(totals.get('assists', 0)), 'assist')}." if played else ""
    )
    return _sentences([
        f"{name} is {article} {position}{club}{f' from {origin}' if origin else ''}.",
        tracked,
        "Verified football statistics, match history and player profile on EnejiStats.",
        f"Rated {player['rating']}/10." if player.get("rating") else "",
    ])


def _structured_data(player: dict[str, Any]) -> dict[str, Any]:
    person: dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "Person",
        "@id": f"{player['url']}#player",
        "name": player["name"],
        "url": player["url"],
        "description": _meta_description(player),
        "jobTitle": player.get("position") or "Football player",
        "knowsAbout": "Association football",
        "identifier": player.get("id") or "",
    }
    if player.get("first_name"):
        person["givenName"] = player["first_name"]
    if player.get("last_name"):
        person["familyName"] = player["last_name"]
    if player.get("nationality"):
        person["nationality"] = {"@type": "Country", "name": player["nationality"]}
    if player.get("alternate_names"):
        person["alternateName"] = player["alternate_names"]
    if player.get("photo_url"):
        person["image"] = player["photo_url"]
    if _has_club(player):
        team: dict[str, Any] = {"@type": "SportsTeam", "name": player["club"], "sport": "Football"}
        if player.get("club_url"):
            team["url"] = f"{_origin()}{player['club_url']}"
        person["memberOf"] = team
        person["affiliation"] = team
    if re.fullmatch(r"\d{2,3}(\.\d+)?", str(player.get("height") or "")):
        person["height"] = {"@type": "QuantitativeValue", "value": float(player["height"]), "unitCode": "CMT"}
    if re.fullmatch(r"\d{2,3}(\.\d+)?", str(player.get("weight") or "")):
        person["weight"] = {"@type": "QuantitativeValue", "value": float(player["weight"]), "unitCode": "KGM"}
    if player.get("dob"):
        person["birthDate"] = player["dob"]
    return person


def _stat_rows(player: dict[str, Any]) -> list[tuple[str, Any]]:
    totals = player.get("totals") if isinstance(player.get("totals"), dict) else {}
    season = player.get("season") if isinstance(player.get("season"), dict) else {}
    career = player.get("career") if isinstance(player.get("career"), dict) else {}
    rows = []
    for label, key in (("Matches", "matches"), ("Goals", "goals"), ("Assists", "assists")):
        rows.append((label, _number(totals.get(key, season.get(key, career.get(key, 0))))))
    if totals.get("minutes"):
        rows.append(("Minutes played", _number(totals["minutes"])))
    return rows


def _match_path(match_id: Any, home: Any, away: Any, match_date: Any = "") -> str:
    """Address of a match page; the same rule as seo_matches.match_path."""
    slug = _slugify(f"{home} vs {away} {str(match_date or '')[:10]}")
    return f"/matches/{quote(str(match_id), safe='')}/{quote(slug if slug != 'player' else 'match', safe='')}"


def _recent_matches_markup(rows: list[dict[str, Any]], heading: str = "Recent matches") -> str:
    if not rows:
        return ""
    body = ""
    for row in rows:
        fixture = f"{html.escape(str(row.get('home') or ''))} v {html.escape(str(row.get('away') or ''))}"
        if row.get("url"):
            fixture = f'<a href="{html.escape(str(row["url"]), quote=True)}">{fixture}</a>'
        body += (
            f"<tr><td>{html.escape(str(row.get('date') or ''))}</td><td>{fixture}</td>"
            f"<td>{html.escape(str(row.get('score') or ''))}</td>"
            f"<td>{html.escape(str(row.get('competition') or ''))}</td></tr>"
        )
    return (
        f"<h2>{html.escape(heading)}</h2>"
        '<table class="seo-table"><thead><tr><th scope="col">Date</th><th scope="col">Match</th>'
        '<th scope="col">Score</th><th scope="col">Competition</th></tr></thead>'
        f"<tbody>{body}</tbody></table>"
    )


def _server_profile_markup(player: dict[str, Any]) -> str:
    """Readable profile in the first response; the page script replaces it once it mounts."""

    name = html.escape(str(player["name"]))
    position = html.escape(str(player.get("position") or "Football player"))
    club = str(player.get("club") or "Free Agent")
    nationality = html.escape(str(player.get("nationality") or ""))
    bio = html.escape(str(player.get("bio") or _meta_description(player)))
    alternate_names = [
        html.escape(str(item)) for item in (player.get("alternate_names") or []) if str(item).strip()
    ]
    photo = str(player.get("photo_url") or "")
    photo_markup = (
        f'<img src="{html.escape(photo, quote=True)}" alt="{name}, {position}" width="128" height="128" '
        'style="border-radius:16px;object-fit:cover" decoding="async">'
        if photo else ""
    )
    club_markup = html.escape(club)
    if player.get("club_url"):
        club_markup = f'<a href="{html.escape(str(player["club_url"]), quote=True)}">{club_markup}</a>'
    height = str(player.get("height") or "")
    weight = str(player.get("weight") or "")
    others = [str(p) for p in (player.get("secondary_positions") or []) if str(p) != str(player.get("position"))]
    facts = [
        ("Position", position), ("Other positions", html.escape(", ".join(others))),
        ("Club", club_markup), ("Nationality", nationality),
        ("State", html.escape(str(player.get("state") or ""))),
        ("Level", html.escape(str(player.get("player_level") or "").replace("_", " ").title())),
        ("Preferred foot", html.escape(str(player.get("preferred_foot") or ""))),
        ("Height", html.escape(f"{height} cm" if height.replace(".", "", 1).isdigit() else height)),
        ("Weight", html.escape(f"{weight} kg" if weight.replace(".", "", 1).isdigit() else weight)),
        ("Shirt number", html.escape(str(player.get("jersey_number") or ""))),
    ]
    facts_markup = "".join(f"<dt>{label}</dt><dd>{value}</dd>" for label, value in facts if value)
    stats_markup = "".join(
        f"<li><strong>{html.escape(str(value))}</strong> {label}</li>" for label, value in _stat_rows(player)
    )
    also = (
        f'<p class="shell-intro">Also listed as: {", ".join(alternate_names)}.</p>' if alternate_names else ""
    )
    teammates = player.get("teammates") or []
    teammates_markup = ""
    if teammates:
        items = "".join(
            f'<li><a href="{html.escape(_strip_origin(str(mate["url"])), quote=True)}">{html.escape(str(mate["name"]))}</a>'
            + (f' — {html.escape(str(mate["position"]))}' if mate.get("position") else "") + "</li>"
            for mate in teammates
        )
        teammates_markup = f"<h2>Teammates at {html.escape(club)}</h2><ul class=\"seo-list\">{items}</ul>"
    verified = " · Verified profile" if player.get("verified") else ""
    return f"""
<article class="seo-profile">
  {photo_markup}
  <p class="shell-loading">EnejiStats player profile{verified}</p>
  <h1>{name}</h1>
  {also}
  <p class="shell-intro">{bio}</p>
  <h2>Player details</h2>
  <dl class="seo-facts">{facts_markup}</dl>
  <h2>Statistics</h2>
  <ul class="seo-stats" aria-label="Player statistics">{stats_markup}</ul>
  {_recent_matches_markup(player.get("recent_matches") or [])}
  {teammates_markup}
  <p><a href="/players">All players</a> · <a href="/clubs">All clubs</a> · <a href="/matches">Fixtures and results</a> · <a href="/browse">Search players and clubs</a></p>
</article>
""".strip()


def _player_title(player: dict[str, Any]) -> str:
    """Name first, then what a searcher adds: position and club. Shortened in steps to stay readable."""
    name, position = player["name"], player.get("position") or "Football Player"
    options = [
        f"{name} — {position}, {player['club']} | EnejiStats" if _has_club(player) else "",
        f"{name} — {position} | Player Profile & Stats | EnejiStats",
        f"{name} — {position} | EnejiStats",
        f"{name} | EnejiStats",
    ]
    return next((option for option in options if option and len(option) <= 65), options[-1])


def _player_page(player: dict[str, Any]) -> Response:
    from services import site_pages

    profile_schema: dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        "@id": player["url"],
        "url": player["url"],
        "name": f"{player['name']} — player profile",
        "isPartOf": {"@id": f"{_origin()}/#website"},
        "mainEntity": {k: v for k, v in _structured_data(player).items() if k != "@context"},
    }
    if player.get("created"):
        profile_schema["dateCreated"] = player["created"]
    if player.get("modified"):
        profile_schema["dateModified"] = player["modified"]
    # Server-only helpers are not sent to the browser with the page data.
    embed = {k: v for k, v in player.items() if k not in ("teammates", "recent_matches", "totals", "created", "modified")}
    return site_pages.render(
        "player-profile",
        title=_player_title(player),
        description=_meta_description(player),
        path=_strip_origin(player["url"]),
        index=True,
        og_type="profile",
        image=player.get("photo_url") or None,
        image_alt=f"{player['name']} — {player.get('position') or 'football player'}",
        twitter_card="summary",
        meta_extra=[
            ("property", "profile:first_name", player.get("first_name")),
            ("property", "profile:last_name", player.get("last_name")),
            ("property", "profile:username", player.get("id")),
        ],
        modified=player.get("modified") or None,
        json_ld=[profile_schema],
        breadcrumbs=[("Home", "/"), ("Players", "/players"), (player["name"], _strip_origin(player["url"]))],
        embed={"__PLAYER__": embed},
        context={"ssr_html": _server_profile_markup(player)},
    )


async def _player_activity(doc: dict[str, Any], player: dict[str, Any]) -> None:
    """Add what the profile's tabs show — totals and recent matches — to the first response.

    Read through the same public reader the page itself calls, so locked (unpaid) statistics
    stay hidden here too. Any failure leaves the profile without these sections.
    """
    try:
        from routers import visitor_public_routes as public
        rows = await public._load_public_player_matches(
            str(doc.get("user_id") or player["id"]), str(player["id"]), str(player.get("position") or ""), 200)
    except Exception:
        if logger:
            logger.exception("SEO player match history lookup failed")
        return
    goals = assists = minutes = 0
    recent: list[dict[str, Any]] = []
    for row in rows:
        stats = row.get("stats") if isinstance(row.get("stats"), dict) else {}
        goals += _number(stats.get("goals", 0)) or 0
        assists += _number(stats.get("assists", 0)) or 0
        minutes += _number(row.get("minutes_played", 0)) or 0
        if len(recent) < 10:
            home, away = row.get("home_team") or "", row.get("away_team") or ""
            match_id = row.get("match_id") or ""
            score = ""
            if row.get("home_score") not in (None, "") and row.get("away_score") not in (None, ""):
                score = f"{row['home_score']}–{row['away_score']}"
            recent.append({
                "date": _date_value(row.get("match_date") or row.get("date")) or "",
                "home": home, "away": away, "score": score,
                "competition": row.get("competition") or row.get("match_type") or "",
                "url": _match_path(match_id, home, away, row.get("match_date") or row.get("date")) if match_id and home and away else "",
            })
    player["totals"] = {"matches": len(rows), "goals": goals, "assists": assists, "minutes": minutes}
    player["recent_matches"] = recent


def _strip_origin(url: str) -> str:
    origin = _origin()
    return url[len(origin):] if url.startswith(origin) else url
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Clubs
# ==============================================================================

def _club_id(doc: dict[str, Any]) -> str:
    return str(_value(doc, "club_id", "unique_id", "user_id", default=doc.get("_id", "")))


def _club_name(doc: dict[str, Any]) -> str:
    return str(_value(doc, "club_name", "name", "full_name", default="Football Club")).strip() or "Football Club"


def _club_path(doc: dict[str, Any]) -> str:
    slug = _slugify(_club_name(doc))
    slug = "club" if slug == "player" else slug
    return f"/clubs/{quote(_club_id(doc), safe='')}/{quote(slug, safe='')}"


def _public_club(doc: dict[str, Any]) -> dict[str, Any]:
    """Allow-listed public projection of a club; never the raw document."""

    season = _value(doc, "season", "season_stats", "seasonStats", default={})
    season = season if isinstance(season, dict) else {}
    founded = _value(doc, "founded", "year_founded", "yearFounded", "founded_year")
    return {
        "id": _club_id(doc),
        "name": _club_name(doc),
        "short_name": str(_value(doc, "short_name", "shortName", "abbreviation")),
        "nickname": str(_value(doc, "club_nickname", "nickname", "nick_name")),
        "full_name": str(_value(doc, "full_name", "fullName", "official_name")),
        "modified": _date_value(_value(doc, "updated_at", "updatedAt", "modified_at", "created_at", "createdAt")) or "",
        "badge_url": _absolute_media(_value(doc, "logo", "avatar", "badge_url", "badge", "logo_url")),
        "city": str(_value(doc, "city", "town")),
        "lga": str(_value(doc, "lga", "local_government", "district", "county")),
        "state": str(_value(doc, "state")),
        "country": str(_value(doc, "country", "country_name", "country_code")),
        "category": str(_value(doc, "club_level", "category", "level")),
        "league": str(_value(doc, "league", "competition")),
        "founded": str(founded) if founded not in (None, "") else "",
        "coach": str(_value(doc, "coach", "head_coach", "headCoach", "manager")),
        "stadium": str(_value(doc, "stadium", "home_ground", "homeGround", "venue")),
        "colours": str(_value(doc, "colours", "colors", "club_colours", "clubColours")),
        "website": str(_value(doc, "website", "website_url")),
        "bio": str(_value(doc, "bio", "description", "about")),
        "verified": bool(_value(doc, "verified", "is_verified", "isVerified", default=False)),
        "season": _json_safe(season),
        "url": f"{_origin()}{_club_path(doc)}",
    }


def _club_location(club: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in ("city", "lga", "state", "country"):
        value = str(club.get(key) or "").strip()
        if value and value not in parts:
            parts.append(value)
    return ", ".join(parts)


def _club_description(club: dict[str, Any], squad_count: int = 0) -> str:
    location = _club_location(club)
    category = club.get("category")
    kind = f"{category} football club" if category else "football club"
    where = f" in {location}" if location else ""
    article = "an" if str(kind)[:1].lower() in "aeiou" else "a"
    return _sentences([
        f"{club['name']} is {article} {kind}{where}.",
        f"Squad of {_plural(squad_count, 'registered player')}." if squad_count else "",
        "Squad, fixtures, results and verified statistics on EnejiStats.",
        f"Home ground: {club['stadium']}." if club.get("stadium") else "",
    ])


def _club_alternate_names(club: dict[str, Any]) -> list[str]:
    names: list[str] = []
    for value in (club.get("full_name"), club.get("short_name"), club.get("nickname")):
        text = str(value or "").strip()
        if text and text.lower() != club["name"].lower() and text not in names:
            names.append(text)
    return names


def _club_structured_data(club: dict[str, Any], squad: list[dict[str, Any]]) -> dict[str, Any]:
    team: dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "SportsTeam",
        "name": club["name"],
        "sport": "Football",
        "url": club["url"],
        "description": club.get("bio") or _club_description(club, len(squad)),
    }
    team["@id"] = f"{club['url']}#club"
    if _club_alternate_names(club):
        team["alternateName"] = _club_alternate_names(club)
    if club.get("badge_url"):
        team["logo"] = club["badge_url"]
        team["image"] = club["badge_url"]
    if re.fullmatch(r"\d{4}", str(club.get("founded") or "")):
        team["foundingDate"] = str(club["founded"])
    address = {
        key: value for key, value in (
            ("addressLocality", club.get("city") or club.get("lga")),
            ("addressRegion", club.get("state")),
            ("addressCountry", club.get("country")),
        ) if value
    }
    if address:
        team["location"] = {"@type": "Place", "address": {"@type": "PostalAddress", **address}}
    if club.get("coach"):
        team["coach"] = {"@type": "Person", "name": club["coach"]}
    if club.get("league"):
        team["memberOf"] = {"@type": "SportsOrganization", "name": club["league"]}
    website = str(club.get("website") or "")
    if website:
        team["sameAs"] = [website if website.startswith(("http://", "https://")) else f"https://{website}"]
    if squad:
        team["athlete"] = [
            {"@type": "Person", "name": member["name"], "url": member["url"],
             **({"jobTitle": member["position"]} if member.get("position") else {})}
            for member in squad[:60]
        ]
    return team


def _server_club_markup(club: dict[str, Any], squad: list[dict[str, Any]]) -> str:
    name = html.escape(club["name"])
    badge = str(club.get("badge_url") or "")
    badge_markup = (
        f'<img src="{html.escape(badge, quote=True)}" alt="{name} badge" width="112" height="112" '
        'style="object-fit:contain" decoding="async">' if badge else ""
    )
    facts = [
        ("Location", _club_location(club)), ("Category", str(club.get("category") or "").replace("_", " ").title()),
        ("League", club.get("league")),
        ("Founded", club.get("founded")), ("Coach", club.get("coach")), ("Home ground", club.get("stadium")),
        ("Colours", club.get("colours")),
    ]
    facts_markup = "".join(
        f"<dt>{label}</dt><dd>{html.escape(str(value))}</dd>" for label, value in facts if value
    )
    squad_markup = ""
    if squad:
        items = "".join(
            f'<li><a href="{html.escape(_strip_origin(member["url"]), quote=True)}">{html.escape(member["name"])}</a>'
            + (f' — {html.escape(str(member["position"]))}' if member.get("position") else "")
            + "</li>"
            for member in squad
        )
        squad_markup = f'<h2>Squad</h2><ul class="seo-list">{items}</ul>'
    verified = " · Verified club" if club.get("verified") else ""
    intro = html.escape(str(club.get("bio") or _club_description(club, len(squad))))
    names = _club_alternate_names(club)
    also = f'<p class="shell-intro">Also known as: {html.escape(", ".join(names))}.</p>' if names else ""
    return f"""
<article class="seo-profile">
  {badge_markup}
  <p class="shell-loading">EnejiStats club profile{verified}</p>
  <h1>{name}</h1>
  {also}
  <p class="shell-intro">{intro}</p>
  <h2>Club details</h2>
  <dl class="seo-facts">{facts_markup}</dl>
  {_recent_matches_markup(club.get("matches") or [], "Fixtures and results")}
  {squad_markup}
  <p><a href="/clubs">All clubs</a> · <a href="/players">All players</a> · <a href="/matches">Fixtures and results</a> · <a href="/browse?type=clubs">Search clubs</a></p>
</article>
""".strip()


async def _resolve_club(club_id: str) -> Optional[dict[str, Any]]:
    if clubs_collection is None:
        return None
    doc = await clubs_collection.find_one(
        {"$or": [{"club_id": club_id}, {"unique_id": club_id}, {"user_id": club_id}]}
    )
    if not doc and len(club_id) == 24:
        try:
            doc = await clubs_collection.find_one({"_id": ObjectId(club_id)})
        except Exception:
            doc = None
    return doc


async def _club_squad(doc: dict[str, Any], limit: int = 100) -> list[dict[str, Any]]:
    """Visible players registered to the club, as name / position / profile address."""

    if players_collection is None:
        return []
    ids = {str(value) for value in (doc.get("club_id"), doc.get("unique_id"), doc.get("user_id")) if value}
    if not ids:
        return []
    values = sorted(ids)
    try:
        docs = await players_collection.find(
            {"$or": [{"club_id": {"$in": values}}, {"clubId": {"$in": values}}]}
        ).limit(limit).to_list(length=limit)
    except Exception:
        if logger:
            logger.exception("SEO club squad lookup failed")
        return []
    squad = [
        {
            "name": _player_name(player),
            "position": str(_value(player, "position", "preferred_position", "preferredPosition")),
            "url": f"{_origin()}{_profile_path(player)}",
        }
        for player in docs if _is_public(player)
    ]
    return sorted(squad, key=lambda member: member["name"].lower())


def _player_match_filter(uid: str) -> dict[str, Any]:
    return {
        "$or": [
            {"player_id": uid},
            {"user_id": uid},
            {"unique_id": uid},
        ]
    }


def _match_collections() -> list[Any]:
    """Return configured match collections without introducing new main.py dependencies."""

    return [
        collection
        for collection in (
            match_stats_collection,
            player_stats_collection,
            match_data_collection,
        )
        if collection is not None
    ]


def _public_match(doc: dict[str, Any]) -> dict[str, Any]:
    """Allow-list the match fields consumed by the public Preact profile."""

    score = _value(doc, "score", default="")
    if isinstance(score, dict):
        score = _json_safe(score)
    return {
        "id": str(_value(doc, "id", "match_id", "submission_id", default=doc.get("_id", ""))),
        "date": _json_safe(_value(doc, "date", "match_date", "played_at", "created_at")),
        "match_date": _json_safe(_value(doc, "match_date", "date", "played_at")),
        "opponent": _value(doc, "opponent", "opponent_club", "opponent_club_name"),
        "opponent_club": _value(doc, "opponent_club", "opponent", "opponent_club_name"),
        "competition": _value(doc, "competition", "competition_name", "league"),
        "result": _value(doc, "result", "outcome"),
        "score": score,
        "goals": _number(_value(doc, "goals", "player_goals", default=0)),
        "assists": _number(_value(doc, "assists", "player_assists", default=0)),
        "rating": _number(_value(doc, "rating", "performance_rating", default=0)),
        "minutes": _number(_value(doc, "minutes", "minutes_played", default=0)),
    }


async def _find_public_matches(uid: str, page: int, limit: int) -> tuple[list[dict[str, Any]], int]:
    """Read public match rows from the first configured match collection with data."""

    query = _player_match_filter(uid)
    skip = (page - 1) * limit

    for collection in _match_collections():
        try:
            total = await collection.count_documents(query)
            if not total:
                continue
            cursor = (
                collection.find(query)
                .sort([("match_date", -1), ("date", -1), ("created_at", -1)])
                .skip(skip)
                .limit(limit)
            )
            docs = await cursor.to_list(length=limit)
            return [_public_match(doc) for doc in docs], total
        except Exception:
            if logger:
                logger.exception("SEO public match lookup failed")

    return [], 0


@router.get("/api/seo/public/players/{uid}")
async def public_player_api(uid: str) -> JSONResponse:
    """Public, allow-listed player data used by the existing profile page."""

    doc = await _resolve_player(uid)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Player profile not found")
    return JSONResponse(_public_player(doc))


@router.get("/api/seo/public/players/{uid}/matches")
async def public_player_matches_api(
    uid: str,
    page: int = 1,
    limit: int = 6,
) -> JSONResponse:
    """Public paginated match history used by the existing profile page."""

    doc = await _resolve_player(uid)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Player profile not found")

    page = max(1, int(page))
    limit = min(max(1, int(limit)), 50)
    rows, total = await _find_public_matches(uid, page, limit)
    pages = max(1, math.ceil(total / limit)) if total else 1
    return JSONResponse(
        {
            "data": rows,
            "page": page,
            "limit": limit,
            "total": total,
            "pages": pages,
        }
    )


DIRECTORY_PAGE_SIZE = 100
SITEMAP_PAGE_SIZE = 5000
_SITEMAP_NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
_XML_CACHE = {"Cache-Control": "public, max-age=900, stale-while-revalidate=3600"}

# Records that must never be listed publicly. Mirrors _is_public(), expressed as a database filter.
_PUBLIC_FILTER: dict[str, Any] = {
    "profile_visible": {"$ne": False},
    "is_public": {"$ne": False},
    "public": {"$ne": False},
    "deleted": {"$ne": True},
    "deactivated": {"$ne": True},
    "status": {"$nin": ["deleted", "removed", "deactivated", "private",
                        "Deleted", "Removed", "Deactivated", "Private"]},
}


@router.get("/players/{uid}/{slug}", response_class=HTMLResponse)
async def public_player_profile(uid: str, slug: str) -> Response:
    """Serve the unique, indexable address of a visible player profile."""

    doc = await _resolve_player(uid)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Player profile not found")

    if slug != _slugify(_player_name(doc)):
        return RedirectResponse(url=_profile_path(doc), status_code=308)

    player = _public_player(doc)
    club_id = str(player.get("club_id") or "")
    if club_id:
        club_doc = await _resolve_club(club_id)
        if club_doc and _is_public(club_doc):
            player["club_url"] = _club_path(club_doc)
            squad = await _club_squad(club_doc, limit=40)
            player["teammates"] = [mate for mate in squad if mate["url"] != player["url"]][:24]
    await _player_activity(doc, player)
    return _player_page(player)


@router.get("/players/{uid}", include_in_schema=False)
async def public_player_profile_short(uid: str) -> Response:
    doc = await _resolve_player(uid)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Player profile not found")
    return RedirectResponse(url=_profile_path(doc), status_code=308)


@router.get("/seo/player-profile", include_in_schema=False)
@router.get("/seo/player-profile.html")
async def legacy_player_profile(request: Request) -> RedirectResponse:
    """Move existing query-string links to the stable player address."""

    uid = request.query_params.get("id", "").strip()
    if not uid:
        return RedirectResponse(url="/browse", status_code=302)
    doc = await _resolve_player(uid)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Player profile not found")
    return RedirectResponse(url=_profile_path(doc), status_code=308)


@router.get("/clubs/{club_id}/{slug}", response_class=HTMLResponse)
async def public_club_profile(club_id: str, slug: str) -> Response:
    """Serve the unique, indexable address of a club profile."""
    from services import site_pages

    doc = await _resolve_club(club_id)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Club profile not found")

    path = _club_path(doc)
    if slug != path.rsplit("/", 1)[-1]:
        return RedirectResponse(url=path, status_code=308)

    club = _public_club(doc)
    squad = await _club_squad(doc)
    location = _club_location(club)
    try:
        from routers import seo_matches
        club["matches"] = await seo_matches.club_matches(club["id"], club["name"], limit=12)
    except Exception:
        if logger:
            logger.exception("SEO club fixtures lookup failed")
    place = club.get("state") or club.get("city") or ""
    titles = [
        f"{club['name']} — Squad, Fixtures & Stats{', ' + place if place else ''} | EnejiStats",
        f"{club['name']} — Squad, Fixtures & Stats | EnejiStats",
        f"{club['name']} — Football Club | EnejiStats",
        f"{club['name']} | EnejiStats",
    ]
    return site_pages.render(
        "club-profile",
        title=next((option for option in titles if len(option) <= 65), titles[-1]),
        description=_club_description(club, len(squad)),
        path=path,
        index=True,
        og_type="profile",
        image=club.get("badge_url") or None,
        image_alt=f"{club['name']} badge",
        twitter_card="summary",
        modified=club.get("modified") or None,
        json_ld=[_club_structured_data(club, squad)],
        breadcrumbs=[("Home", "/"), ("Clubs", "/clubs"), (club["name"], path)],
        embed={"__CLUB__": {k: v for k, v in club.items() if k not in ("matches", "modified")}},
        context={"ssr_html": _server_club_markup(club, squad), "location": location},
    )


@router.get("/clubs/{club_id}", include_in_schema=False)
async def public_club_profile_short(club_id: str) -> Response:
    doc = await _resolve_club(club_id)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Club profile not found")
    return RedirectResponse(url=_club_path(doc), status_code=308)


async def legacy_club_profile(request: Request) -> Optional[RedirectResponse]:
    """Move /club-profile?id=… links to the stable club address. None when there is no id."""

    club_id = request.query_params.get("id", "").strip()
    if not club_id:
        return None
    doc = await _resolve_club(club_id)
    if not doc or not _is_public(doc):
        raise HTTPException(status_code=404, detail="Club profile not found")
    return RedirectResponse(url=_club_path(doc), status_code=308)
# SECTION END: Clubs


# ==============================================================================
# SECTION START: Directories: plain, paginated lists that link to every profile
# ==============================================================================

async def _directory(kind: str, page: int) -> Response:
    from services import site_pages

    collection = players_collection if kind == "players" else clubs_collection
    if collection is None:
        raise HTTPException(status_code=503, detail="Service temporarily unavailable")
    page = max(1, int(page))
    total = await collection.count_documents(_PUBLIC_FILTER)
    pages = max(1, math.ceil(total / DIRECTORY_PAGE_SIZE))
    if page > pages:
        raise HTTPException(status_code=404, detail="Page not found")
    docs = await (
        collection.find(_PUBLIC_FILTER).sort("_id", 1)
        .skip((page - 1) * DIRECTORY_PAGE_SIZE).limit(DIRECTORY_PAGE_SIZE)
        .to_list(length=DIRECTORY_PAGE_SIZE)
    )
    if kind == "players":
        items = [
            {
                "name": _player_name(doc), "url": _profile_path(doc),
                "meta": " · ".join(str(part) for part in (
                    _value(doc, "position", "preferred_position", "preferredPosition"),
                    _value(doc, "current_club", "club", "club_name", "clubName"),
                    _value(doc, "state", "home_state"),
                ) if part),
            }
            for doc in docs
        ]
        noun, label = "players", "Players"
        description = "Directory of football players with verified profiles on EnejiStats. Open a profile to see statistics and match history."
    else:
        items = [
            {
                "name": _club_name(doc), "url": _club_path(doc),
                "meta": " · ".join(str(part) for part in (
                    _value(doc, "club_level", "category"), _value(doc, "city", "town"), _value(doc, "state"),
                ) if part),
            }
            for doc in docs
        ]
        noun, label = "clubs", "Clubs"
        description = "Directory of football clubs on EnejiStats. Open a club to see its squad, results and verified statistics."

    def page_url(number: int) -> str:
        return f"/{noun}" if number <= 1 else f"/{noun}?page={number}"

    suffix = f" — page {page} of {pages}" if pages > 1 else ""
    listing = {
        "@context": "https://schema.org", "@type": "ItemList", "name": f"EnejiStats {noun}{suffix}",
        "numberOfItems": len(items),
        "itemListElement": [
            {"@type": "ListItem", "position": (page - 1) * DIRECTORY_PAGE_SIZE + offset,
             "name": item["name"], "url": f"{_origin()}{item['url']}"}
            for offset, item in enumerate(items, start=1)
        ],
    }
    return site_pages.render(
        "directory",
        template="directory.html",
        title=f"All Football {label} on EnejiStats{suffix}",
        description=description if page == 1 else f"{description} Page {page} of {pages}.",
        path=page_url(page),
        heading=f"All {noun}{suffix}",
        intro=f"{total:,} {noun if total != 1 else noun[:-1]} with a public profile on EnejiStats.",
        index=True,
        json_ld=[listing],
        breadcrumbs=[("Home", "/"), (label, f"/{noun}")],
        prev_url=f"{_origin()}{page_url(page - 1)}" if page > 1 else None,
        next_url=f"{_origin()}{page_url(page + 1)}" if page < pages else None,
        context={
            "items": items, "page_number": page, "page_count": pages, "noun": noun,
            "prev_page": page_url(page - 1) if page > 1 else None,
            "next_page": page_url(page + 1) if page < pages else None,
        },
        with_script=False,
    )


def _first_page_duplicate(request: Request, noun: str) -> Optional[RedirectResponse]:
    """`/players?page=1` (or any other query) is the same page as `/players`: one address only."""
    params = dict(request.query_params)
    page = params.pop("page", None)
    if page in ("1", "0", "") or (page is None and params):
        return RedirectResponse(url=f"/{noun}", status_code=301)
    if params:
        return RedirectResponse(url=f"/{noun}?page={page}", status_code=301)
    return None


@router.get("/players", response_class=HTMLResponse)
async def players_directory(request: Request, page: int = 1) -> Response:
    return _first_page_duplicate(request, "players") or await _directory("players", page)


@router.get("/clubs", response_class=HTMLResponse)
async def clubs_directory(request: Request, page: int = 1) -> Response:
    return _first_page_duplicate(request, "clubs") or await _directory("clubs", page)
# SECTION END: Directories: plain, paginated lists that link to every profile


# ==============================================================================
# SECTION START: Sitemaps and robots
# ==============================================================================

def _sitemap_entry(url: str, lastmod: Optional[str] = None, changefreq: str = "", priority: str = "",
                   image: str = "") -> str:
    parts = [f"<loc>{html.escape(url)}</loc>"]
    if lastmod:
        parts.append(f"<lastmod>{html.escape(lastmod)}</lastmod>")
    if changefreq:
        parts.append(f"<changefreq>{html.escape(changefreq)}</changefreq>")
    if priority:
        parts.append(f"<priority>{html.escape(priority)}</priority>")
    if image:
        parts.append(f"<image:image><image:loc>{html.escape(image)}</image:loc></image:image>")
    return "<url>" + "".join(parts) + "</url>"


def _urlset(entries: list[str]) -> Response:
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f'<urlset {_SITEMAP_NS} xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'
        + "".join(entries) + "</urlset>"
    )
    return Response(content=xml, media_type="application/xml", headers=_XML_CACHE)


def _lastmod(doc: dict[str, Any]) -> Optional[str]:
    return _date_value(_value(doc, "updated_at", "updatedAt", "modified_at", "created_at", "createdAt"))


@router.get("/sitemap.xml")
async def sitemap() -> Response:
    """Sitemap index: the fixed pages plus one or more files each for players and clubs."""

    if players_collection is None:
        raise HTTPException(status_code=500, detail="Player collection is not configured")
    player_total = await players_collection.count_documents(_PUBLIC_FILTER)
    club_total = await clubs_collection.count_documents(_PUBLIC_FILTER) if clubs_collection is not None else 0
    files = [f"{_origin()}/sitemap-pages.xml"]
    files += [f"{_origin()}/sitemap-players-{number}.xml"
              for number in range(1, max(1, math.ceil(player_total / SITEMAP_PAGE_SIZE)) + 1)]
    files += [f"{_origin()}/sitemap-clubs-{number}.xml"
              for number in range(1, max(1, math.ceil(club_total / SITEMAP_PAGE_SIZE)) + 1)]
    files.append(f"{_origin()}/sitemap-matches.xml")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f"<sitemapindex {_SITEMAP_NS}>"
        + "".join(f"<sitemap><loc>{html.escape(url)}</loc></sitemap>" for url in files)
        + "</sitemapindex>"
    )
    return Response(content=xml, media_type="application/xml", headers=_XML_CACHE)


@router.get("/sitemap-pages.xml")
async def sitemap_pages() -> Response:
    from services import site_pages

    entries = [
        _sitemap_entry(item["loc"], changefreq=item["changefreq"], priority=item["priority"])
        for item in site_pages.sitemap_pages()
    ]
    entries.append(_sitemap_entry(f"{_origin()}/players", changefreq="daily", priority="0.8"))
    entries.append(_sitemap_entry(f"{_origin()}/clubs", changefreq="daily", priority="0.8"))
    entries.append(_sitemap_entry(f"{_origin()}/matches", changefreq="hourly", priority="0.8"))
    return _urlset(entries)


async def _profile_sitemap(collection: Any, number: int, to_entry: Any) -> Response:
    if collection is None or number < 1:
        raise HTTPException(status_code=404, detail="Sitemap not found")
    docs = await (
        collection.find(_PUBLIC_FILTER).sort("_id", 1)
        .skip((number - 1) * SITEMAP_PAGE_SIZE).limit(SITEMAP_PAGE_SIZE)
        .to_list(length=SITEMAP_PAGE_SIZE)
    )
    if not docs and number > 1:
        raise HTTPException(status_code=404, detail="Sitemap not found")
    return _urlset([to_entry(doc) for doc in docs if _is_public(doc)])


@router.get("/sitemap-players-{number}.xml")
async def sitemap_players(number: int) -> Response:
    return await _profile_sitemap(
        players_collection, number,
        lambda doc: _sitemap_entry(
            f"{_origin()}{_profile_path(doc)}", _lastmod(doc), "weekly", "0.7",
            _absolute_media(_value(doc, "photo_url", "photo", "avatar", "profile_photo", "profileImage", "imageUrl")),
        ),
    )


@router.get("/sitemap-clubs-{number}.xml")
async def sitemap_clubs(number: int) -> Response:
    return await _profile_sitemap(
        clubs_collection, number,
        lambda doc: _sitemap_entry(
            f"{_origin()}{_club_path(doc)}", _lastmod(doc), "weekly", "0.7",
            _absolute_media(_value(doc, "logo", "avatar", "badge_url", "badge", "logo_url")),
        ),
    )


@router.get("/robots.txt", response_class=PlainTextResponse)
async def robots() -> PlainTextResponse:
    private = [
        "/api/", "/admin", "/dashboard", "/player-dashboard", "/club-dashboard", "/scout-dashboard",
        "/agent-dashboard", "/dco-dashboard", "/supervisor-dashboard", "/co-dashboard", "/cc-dashboard",
        "/content-manager-dashboard", "/communications-officer-dashboard", "/customer-care-dashboard",
        "/login", "/forgot-password", "/payment-center", "/uploads/private/",
    ]
    lines = ["User-agent: *", "Allow: /", "Allow: /static/"]
    lines += [f"Disallow: {path}" for path in private]
    lines += ["", f"Sitemap: {_origin()}/sitemap.xml", ""]
    return PlainTextResponse("\n".join(lines), headers={"Cache-Control": "public, max-age=3600"})
# SECTION END: Sitemaps and robots

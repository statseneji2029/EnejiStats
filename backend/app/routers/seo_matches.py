"""
seo_matches.py
==============
Search-engine pages for matches.

Livescore and the match report used to exist only in the visitor's browser: the
server sent an empty page and a script filled it in, and a match was addressed
by a query string (``/match-report?match_id=…``).  A search for
"Home FC vs Away FC" therefore had nothing to find.  This module gives every
match one readable address, with the fixture, score, scorers and lineups in the
first response:

    /matches/<match id>/<home>-vs-<away>-<date>   one match (templates/match-report.html)
    /matches                                      every fixture and result, paginated
    /sitemap-matches.xml                          the same list for crawlers
    /livescore                                    today's matches are in the first response
    /match-report?match_id=…                      permanent redirect to the match address

Everything is read through live_match_service.public_match / public_matches, the
same readers the pages call from the browser, so nothing private is exposed here
that is not already public.

    import seo_matches
    seo_matches.setup(globals(), templates_dir=_TEMPLATES_DIR)
    app.include_router(seo_matches.router)
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import html
import math
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from routers import seo_routes as _seo
from services import site_pages

router = APIRouter(tags=["public-seo-matches"])

_database = None
_logger = None
_templates_dir: Optional[Path] = None

DIRECTORY_PAGE_SIZE = 60
SITEMAP_LIMIT = 20000
_CANCELLED = {"cancelled", "canceled"}
_FINISHED = {"finished", "completed", "complete", "ft", "full_time", "final", "ended"}
_LIVE = {"live", "half_time", "in_progress"}
#: Kick-off times are stored as local times of the match venue; West Africa Time unless the match says otherwise.
_DEFAULT_OFFSET = "+01:00"


def setup(main_globals: dict, *, templates_dir: Path) -> None:
    global _database, _logger, _templates_dir
    _database = main_globals.get("database")
    _logger = main_globals.get("logger")
    _templates_dir = Path(templates_dir)


def _warn(message: str) -> None:
    if _logger:
        _logger.exception(message)


def _text(value: Any) -> str:
    if isinstance(value, dict):
        value = value.get("name") or value.get("club_name") or value.get("team_name")
    return " ".join(str(value or "").split())


def _norm(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", _text(value).casefold())


def match_path(match_id: Any, home: Any, away: Any, match_date: Any = "") -> str:
    return _seo._match_path(match_id, home, away, match_date)


def _pretty_date(value: Any) -> str:
    try:
        day = date.fromisoformat(str(value)[:10])
    except ValueError:
        return ""
    return f"{day.day} {day.strftime('%B %Y')}"


def _state(row: Dict[str, Any]) -> str:
    status = _text(row.get("status")).lower()
    if status in _FINISHED:
        return "finished"
    if status in _LIVE:
        return "live"
    if status in _CANCELLED:
        return "cancelled"
    if status == "postponed":
        return "postponed"
    return "scheduled"


def _score(row: Dict[str, Any]) -> str:
    if _state(row) not in ("finished", "live"):
        return ""
    home, away = row.get("home_score"), row.get("away_score")
    if home in (None, "") or away in (None, ""):
        return ""
    return f"{home}–{away}"


def _row(doc: Dict[str, Any], tracked: bool = False) -> Optional[Dict[str, Any]]:
    """One list row from a `matches` (fixture) or `live_matches` (tracked) document; None when it cannot be shown."""
    home = _text(doc.get("home_team") or doc.get("home_team_name") or doc.get("home_club_name"))
    away = _text(doc.get("away_team") or doc.get("away_team_name") or doc.get("away_club_name"))
    match_id = _text(doc.get("match_id") or doc.get("_id"))
    if not (home and away and match_id):
        return None
    score = doc.get("score") if isinstance(doc.get("score"), dict) else {}
    home_score = score.get("home", doc.get("home_score"))
    away_score = score.get("away", doc.get("away_score"))
    status = _text(doc.get("status")).lower()
    if not tracked and status not in _FINISHED | _LIVE | _CANCELLED | {"postponed"} \
            and home_score is not None and away_score is not None:
        status = "finished"          # a Match Centre fixture with a stored result
    match_date = str(doc.get("match_date") or doc.get("date") or "")[:10]
    updated = doc.get("updated_at") or doc.get("finished_at") or doc.get("created_at")
    row = {
        "match_id": match_id, "home": home, "away": away,
        "home_club_id": _text(doc.get("home_club_id") or doc.get("home_team_id")),
        "away_club_id": _text(doc.get("away_club_id") or doc.get("away_team_id")),
        "home_score": home_score, "away_score": away_score, "status": status or "scheduled",
        "date": match_date, "time": str(doc.get("match_time") or doc.get("kickoff_time") or "")[:5],
        "venue": _text(doc.get("venue_name") or doc.get("venue") or doc.get("stadium")),
        "competition": _text(doc.get("competition") or doc.get("competition_name")),
        "modified": _seo._date_value(updated) or "",
        "aliases": [str(a) for a in (doc.get("aliases") or [])],
    }
    row["score"] = _score(row)
    row["url"] = match_path(match_id, home, away, match_date)
    return row


#: The heavy parts of a tracked match are not needed for a list.
_LIST_FIELDS = {"events": 0, "lineups": 0, "possession": 0}


def _merge(tracked: List[Dict[str, Any]], fixtures: List[Dict[str, Any]], limit: int) -> List[Dict[str, Any]]:
    """Newest first; a tracked match replaces the fixture it was scheduled as."""
    rows: Dict[str, Dict[str, Any]] = {}
    pairs: set = set()
    known: set = set()
    for doc in tracked:
        row = _row(doc, tracked=True)
        if not row or _state(row) == "cancelled":
            continue
        rows[row["match_id"]] = row
        known |= {row["match_id"], *row["aliases"]}
        pairs.add((_norm(row["home"]), _norm(row["away"]), row["date"]))
    for doc in fixtures:
        row = _row(doc)
        if not row or _state(row) == "cancelled" or row["match_id"] in known:
            continue
        if (_norm(row["home"]), _norm(row["away"]), row["date"]) in pairs:
            continue
        rows[row["match_id"]] = row
    return sorted(rows.values(), key=lambda r: (r["date"], r["time"]), reverse=True)[:limit]


async def _find(query: Dict[str, Any], limit: int) -> List[Dict[str, Any]]:
    if _database is None:
        return []
    try:
        tracked = await _database["live_matches"].find(query, _LIST_FIELDS).sort("match_date", -1).limit(limit).to_list(length=limit)
        fixtures = await _database["matches"].find(query).sort("match_date", -1).limit(limit).to_list(length=limit)
    except Exception:
        _warn("SEO match list lookup failed")
        return []
    return _merge(tracked, fixtures, limit)


async def all_matches(limit: int = SITEMAP_LIMIT) -> List[Dict[str, Any]]:
    """Every public match, newest first."""
    return await _find({}, limit)


async def club_matches(club_id: str, club_name: str, limit: int = 12) -> List[Dict[str, Any]]:
    """Fixtures and results of one club, for its profile page."""
    clauses: List[Dict[str, Any]] = []
    if club_id:
        clauses += [{field: club_id} for field in ("home_club_id", "away_club_id", "home_team_id", "away_team_id")]
    if club_name:
        exact = {"$regex": f"^{re.escape(club_name)}$", "$options": "i"}
        clauses += [{"home_team": exact}, {"away_team": exact}]
    if not clauses:
        return []
    return (await _find({"$or": clauses}, 60))[:limit]
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: One match
# ==============================================================================

def _event_status(state: str) -> str:
    return {
        "cancelled": "https://schema.org/EventCancelled",
        "postponed": "https://schema.org/EventPostponed",
    }.get(state, "https://schema.org/EventScheduled")


def _start(match: Dict[str, Any]) -> str:
    day = str(match.get("match_date") or "")[:10]
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        return ""
    clock = str(match.get("match_time") or "")[:5]
    return f"{day}T{clock}:00{_DEFAULT_OFFSET}" if re.fullmatch(r"\d{2}:\d{2}", clock) else day


async def _club_link(club_id: str, name: str) -> str:
    """Address of a club's public profile, or '' when it has none."""
    doc = None
    try:
        if club_id:
            doc = await _seo._resolve_club(club_id)
        if not doc and name and _seo.clubs_collection is not None:
            doc = await _seo.clubs_collection.find_one(
                {"club_name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}})
    except Exception:
        doc = None
    return _seo._club_path(doc) if doc and _seo._is_public(doc) else ""


async def _player_links(player_ids: List[str]) -> Dict[str, str]:
    ids = [pid for pid in dict.fromkeys(player_ids) if pid][:80]
    if not ids or _seo.players_collection is None:
        return {}
    try:
        docs = await _seo.players_collection.find(
            {"$or": [{"player_id": {"$in": ids}}, {"user_id": {"$in": ids}}]}).to_list(length=len(ids) * 2)
    except Exception:
        return {}
    links: Dict[str, str] = {}
    for doc in docs:
        if _seo._is_public(doc):
            for key in ("player_id", "user_id"):
                if doc.get(key):
                    links[str(doc[key])] = _seo._profile_path(doc)
    return links


def _lineup_rows(side: Any) -> List[Dict[str, Any]]:
    if not isinstance(side, dict):
        return []
    rows: List[Dict[str, Any]] = []
    for key in ("starters", "starting_xi", "starting", "substitutes", "subs", "bench", "players"):
        for item in side.get(key) or []:
            if isinstance(item, dict) and item not in rows:
                rows.append(item)
    return rows


def _match_title(match: Dict[str, Any], state: str) -> str:
    home, away = match["home_team"], match["away_team"]
    when = _pretty_date(match.get("match_date"))
    score = f"{match.get('home_score', 0)}–{match.get('away_score', 0)}"
    if state == "finished":
        options = [f"{home} {score} {away} — Result, {when} | EnejiStats", f"{home} {score} {away} — Match Result | EnejiStats",
                   f"{home} {score} {away} | EnejiStats"]
    elif state == "live":
        options = [f"{home} {score} {away} — Live Score | EnejiStats", f"{home} {score} {away} — Live | EnejiStats"]
    else:
        options = [f"{home} vs {away} — Fixture, {when} | EnejiStats", f"{home} vs {away} — Fixture | EnejiStats",
                   f"{home} vs {away} | EnejiStats"]
    options.append(f"{home} vs {away}")
    return next((option for option in options if len(option) <= 68), options[-1])


def _scorers(match: Dict[str, Any]) -> List[str]:
    out = []
    for item in match.get("scorers") or []:
        name = _text(item.get("player_name"))
        if not name:
            continue
        side = match["home_team"] if item.get("team") == "home" else match["away_team"]
        minute = item.get("minute")
        out.append(f"{name} {minute}' ({side})" if minute not in (None, "") else f"{name} ({side})")
    return out


def _match_description(match: Dict[str, Any], state: str) -> str:
    home, away = match["home_team"], match["away_team"]
    when = _pretty_date(match.get("match_date"))
    where = f" at {match['venue']}" if match.get("venue") else ""
    competition = f" in the {match['competition']}" if match.get("competition") else ""
    score = f"{match.get('home_score', 0)}–{match.get('away_score', 0)}"
    scorers = _scorers(match)
    if state == "finished":
        lead = f"{home} {score} {away}{competition}, played on {when}{where}." if when else f"{home} {score} {away}{competition}."
    elif state == "live":
        lead = f"Live: {home} {score} {away}{competition}{where}."
    else:
        clock = f", kick-off {match['match_time']}" if match.get("match_time") else ""
        lead = f"{home} vs {away}{competition} on {when}{clock}{where}." if when else f"{home} vs {away}{competition}{where}."
    return _seo._sentences([
        lead,
        "Lineups and team statistics on EnejiStats.",
        f"Scorers: {', '.join(scorers[:3])}." if scorers else "",
    ], 165)


def _match_markup(match: Dict[str, Any], state: str, links: Dict[str, str], club_urls: Dict[str, str]) -> str:
    esc = html.escape

    def team(side: str) -> str:
        name = esc(match[f"{side}_team"])
        url = club_urls.get(side)
        return f'<a href="{esc(url, quote=True)}">{name}</a>' if url else name

    label = {"finished": "Full time", "live": "Live", "cancelled": "Cancelled", "postponed": "Postponed"}.get(state, "Fixture")
    score = (
        f'<p class="seo-score">{esc(str(match.get("home_score", 0)))} <span>–</span> {esc(str(match.get("away_score", 0)))}</p>'
        if state in ("finished", "live") else ""
    )
    facts = [
        ("Date", _pretty_date(match.get("match_date"))), ("Kick-off", match.get("match_time")),
        ("Venue", match.get("venue")), ("Competition", match.get("competition")),
        ("Category", str(match.get("category") or "").replace("_", " ").title()), ("Status", label),
    ]
    facts_markup = "".join(f"<dt>{name}</dt><dd>{esc(str(value))}</dd>" for name, value in facts if value)
    scorers = _scorers(match)
    scorers_markup = (
        "<h2>Scorers</h2><ul>" + "".join(f"<li>{esc(item)}</li>" for item in scorers) + "</ul>" if scorers else ""
    )
    lineups_markup = ""
    lineups = match.get("lineups") if isinstance(match.get("lineups"), dict) else {}
    for side in ("home", "away"):
        rows = _lineup_rows(lineups.get(side))
        if not rows:
            continue
        items = ""
        for item in rows:
            name = esc(_text(item.get("player_name")) or "Unnamed player")
            url = links.get(_text(item.get("player_id")))
            name = f'<a href="{esc(url, quote=True)}">{name}</a>' if url else name
            number = f"{esc(_text(item.get('jersey_number')))}. " if _text(item.get("jersey_number")) else ""
            position = f" — {esc(_text(item.get('position')))}" if _text(item.get("position")) else ""
            bench = " (substitute)" if _text(item.get("role")) not in ("", "starter") else ""
            items += f"<li>{number}{name}{position}{bench}</li>"
        lineups_markup += f"<h2>{esc(match[f'{side}_team'])} lineup</h2><ul class=\"seo-list\">{items}</ul>"
    stats = match.get("stats") if isinstance(match.get("stats"), dict) else {}
    stats_markup = ""
    home_stats = stats.get("home") if isinstance(stats.get("home"), dict) else {}
    away_stats = stats.get("away") if isinstance(stats.get("away"), dict) else {}
    hidden = {"goals_conceded", "shots_faced", "fouls_committed", "crosses_completed", "assists", "cards"}
    keys = [key for key in home_stats if key not in hidden and isinstance(home_stats.get(key), (int, float))
            and (home_stats.get(key) or away_stats.get(key))]
    if keys and state in ("finished", "live"):
        body = "".join(
            f"<tr><td>{esc(str(home_stats.get(key, 0)))}</td><th scope=\"row\">{esc(key.replace('_', ' ').capitalize())}</th>"
            f"<td>{esc(str(away_stats.get(key, 0)))}</td></tr>" for key in keys[:20]
        )
        stats_markup = (
            f'<h2>Team statistics</h2><table class="seo-table"><thead><tr><th scope="col">{esc(match["home_team"])}</th>'
            f'<th scope="col">Statistic</th><th scope="col">{esc(match["away_team"])}</th></tr></thead><tbody>{body}</tbody></table>'
        )
    previous = match.get("head_to_head") or []
    previous_markup = ""
    if previous:
        items = "".join(
            f'<li><a href="{esc(match_path(row["match_id"], row["home_team"], row["away_team"], row.get("match_date")), quote=True)}">'
            f'{esc(row["home_team"])} {esc(str(row.get("home_score", 0)))}–{esc(str(row.get("away_score", 0)))} {esc(row["away_team"])}</a>'
            f' — {esc(_pretty_date(row.get("match_date")))}</li>' for row in previous
        )
        previous_markup = f"<h2>Previous meetings</h2><ul>{items}</ul>"
    return f"""
<article class="seo-match">
  <p class="seo-kicker">{esc(label)}{' · ' + esc(match['competition']) if match.get('competition') else ''}</p>
  <h1>{team('home')} vs {team('away')}</h1>
  {score}
  <p>{esc(_match_description(match, state))}</p>
  <h2>Match details</h2>
  <dl class="seo-facts">{facts_markup}</dl>
  {scorers_markup}{stats_markup}{lineups_markup}{previous_markup}
  <p><a href="/livescore">Livescore</a> · <a href="/matches">All fixtures and results</a> · <a href="/clubs">All clubs</a> · <a href="/players">All players</a></p>
</article>
""".strip()


def _match_schema(match: Dict[str, Any], state: str, url: str, club_urls: Dict[str, str]) -> Dict[str, Any]:
    def team(side: str) -> Dict[str, Any]:
        item: Dict[str, Any] = {"@type": "SportsTeam", "name": match[f"{side}_team"], "sport": "Football"}
        if club_urls.get(side):
            item["url"] = site_pages.absolute(club_urls[side])
        return item

    event: Dict[str, Any] = {
        "@context": "https://schema.org", "@type": "SportsEvent", "@id": f"{url}#match",
        "name": f"{match['home_team']} vs {match['away_team']}",
        "description": _match_description(match, state),
        "url": url, "sport": "Football",
        "eventStatus": _event_status(state),
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "homeTeam": team("home"), "awayTeam": team("away"),
        "competitor": [team("home"), team("away")],
        "organizer": {"@id": f"{site_pages.site_url()}/#organization"},
        "image": site_pages.absolute(site_pages.BRAND_LOGO),
    }
    start = _start(match)
    if start:
        event["startDate"] = start
        if "T" in start:
            try:
                event["endDate"] = (datetime.fromisoformat(start) + timedelta(hours=2)).isoformat()
            except ValueError:
                pass
    place: Dict[str, Any] = {"@type": "Place", "name": match.get("venue") or "To be confirmed"}
    place["address"] = {"@type": "PostalAddress", "addressCountry": match.get("country") or "Nigeria"}
    event["location"] = place
    if match.get("competition"):
        event["superEvent"] = {"@type": "SportsEvent", "name": match["competition"]}
    return event


_HEAD_TITLE = re.compile(r"<title>.*?</title>\s*<meta name=\"description\"[^>]*>", re.S)
_SSR_CSS = """
  <style>
    .seo-match { color: #e2e8f0; line-height: 1.6; }
    .seo-match h1 { font-size: clamp(1.5rem, 4.5vw, 2.4rem); line-height: 1.15; margin: .25rem 0 .5rem; color: #fff; }
    .seo-match h2 { font-size: 1.1rem; margin: 1.75rem 0 .6rem; color: #fff; }
    .seo-match a { color: #f5b800; }
    .seo-kicker { color: #94a3b8; font-size: .85rem; text-transform: uppercase; letter-spacing: .08em; margin: 0; }
    .seo-score { font-size: clamp(2rem, 7vw, 3.2rem); font-weight: 900; color: #fff; margin: .25rem 0 .5rem; }
    .seo-score span { color: #f5b800; }
    .seo-facts { display: grid; grid-template-columns: max-content 1fr; gap: .35rem 1.25rem; margin: 0; }
    .seo-facts dt { color: #94a3b8; } .seo-facts dd { margin: 0; color: #fff; font-weight: 600; }
    .seo-list { columns: 2 220px; padding-left: 1.1rem; }
    .seo-table { width: 100%; border-collapse: collapse; font-size: .92rem; }
    .seo-table th, .seo-table td { text-align: left; padding: .45rem .6rem; border-bottom: 1px solid rgba(255, 255, 255, .08); }
    .seo-fixtures { list-style: none; margin: 0 0 1.5rem; padding: 0; }
    .seo-fixtures li { padding: .55rem 0; border-bottom: 1px solid rgba(255, 255, 255, .08); }
    .seo-fixtures a { color: #fff; font-weight: 700; text-decoration: none; }
    .seo-fixtures span { color: #94a3b8; font-size: .85rem; margin-left: .5rem; }
  </style>"""


def _head(title: str, description: str, canonical: str, *, og_type: str, robots: str, blocks: List[Dict[str, Any]],
          image_alt: str) -> str:
    esc = lambda value: html.escape(str(value), quote=True)
    image = site_pages.absolute(site_pages.BRAND_LOGO)
    tags = [
        f"<title>{html.escape(title)}</title>",
        f'<meta name="description" content="{esc(description)}"/>',
        f'<meta name="robots" content="{robots}"/>',
        f'<link rel="canonical" href="{esc(canonical)}"/>',
        f'<link rel="icon" href="{site_pages.BRAND_LOGO}"/>',
        '<link rel="sitemap" type="application/xml" href="/sitemap.xml"/>',
        f'<meta property="og:site_name" content="{site_pages.SITE_NAME}"/>',
        f'<meta property="og:type" content="{og_type}"/>',
        f'<meta property="og:title" content="{esc(title)}"/>',
        f'<meta property="og:description" content="{esc(description)}"/>',
        f'<meta property="og:url" content="{esc(canonical)}"/>',
        f'<meta property="og:image" content="{esc(image)}"/>',
        f'<meta property="og:image:alt" content="{esc(image_alt)}"/>',
        '<meta property="og:locale" content="en_NG"/>',
        '<meta name="twitter:card" content="summary"/>',
        f'<meta name="twitter:title" content="{esc(title)}"/>',
        f'<meta name="twitter:description" content="{esc(description)}"/>',
        f'<meta name="twitter:image" content="{esc(image)}"/>',
    ]
    tags += [f'<meta name="{esc(name)}" content="{esc(value)}"/>' for name, value in site_pages._verification().items()]
    tags += [f'<script type="application/ld+json">{site_pages.json_for_script(block)}</script>' for block in blocks]
    return "\n  ".join(tags) + _SSR_CSS


def _page(template: str, *, head: str, body: str, embed: Optional[Dict[str, Any]] = None, indexable: bool = True,
          cache: str = "public, max-age=60, stale-while-revalidate=300", strip_meta: bool = False) -> HTMLResponse:
    if _templates_dir is None:
        raise RuntimeError("seo_matches.setup() has not been called")
    source = (_templates_dir / template).read_text(encoding="utf-8")
    source = source.replace("https://enejistats.onrender.com", site_pages.site_url())
    if strip_meta:
        # The template's own search and sharing tags are replaced by the ones built for this request.
        source = re.sub(r'\s*<meta name="robots"[^>]*>', "", source)
        source = re.sub(r'\s*<link rel="canonical"[^>]*>', "", source)
        source = re.sub(r'\s*<meta (property="og:|name="twitter:)[^>]*>', "", source)
    source, count = _HEAD_TITLE.subn(lambda _m: head, source, count=1)
    if not count:
        source = source.replace("</head>", f"  {head}\n</head>", 1)
    scripts = "".join(
        f"<script>window.{name} = {site_pages.json_for_script(value)};</script>" for name, value in (embed or {}).items())
    source = source.replace("__SSR__", body)
    source = source.replace('<script src="/static/js/live-common.js', f'{scripts}<script src="/static/js/live-common.js', 1)
    headers = {"Cache-Control": cache, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin"}
    if not indexable:
        headers["X-Robots-Tag"] = "noindex, follow"
    return HTMLResponse(source, headers=headers)


async def _load(match_id: str, request: Request) -> Dict[str, Any]:
    from routers import live_match_service as live
    try:
        match = await live.public_match(match_id, request)
    except HTTPException:
        raise
    except Exception:
        _warn("SEO match lookup failed")
        raise HTTPException(status_code=404, detail="Match not found")
    if not _text(match.get("home_team")) or not _text(match.get("away_team")):
        raise HTTPException(status_code=404, detail="Match not found")
    return match


@router.get("/matches/{match_id}/{slug}", response_class=HTMLResponse)
async def match_page(match_id: str, slug: str, request: Request) -> Response:
    match = await _load(match_id, request)
    canonical_id = _text(match.get("match_id")) or match_id
    path = match_path(canonical_id, match["home_team"], match["away_team"], match.get("match_date"))
    if canonical_id != match_id or slug != path.rsplit("/", 1)[-1]:
        return RedirectResponse(url=path, status_code=308)
    state = _state(match)
    club_urls = {
        "home": await _club_link(_text(match.get("home_club_id")), match["home_team"]),
        "away": await _club_link(_text(match.get("away_club_id")), match["away_team"]),
    }
    lineups = match.get("lineups") if isinstance(match.get("lineups"), dict) else {}
    links = await _player_links([
        _text(item.get("player_id")) for side in ("home", "away") for item in _lineup_rows(lineups.get(side))])
    url = site_pages.absolute(path)
    title = _match_title(match, state)
    description = _match_description(match, state)
    trail = [("Home", "/"), ("Fixtures and results", "/matches"), (f"{match['home_team']} vs {match['away_team']}", path)]
    head = _head(
        title, description, url, og_type="article",
        robots="index,follow,max-image-preview:large,max-snippet:-1",
        blocks=[site_pages.organization_schema(), site_pages.breadcrumb_schema(trail),
                _match_schema(match, state, url, club_urls)],
        image_alt=f"{match['home_team']} vs {match['away_team']}",
    )
    return _page(
        "match-report.html", head=head, body=_match_markup(match, state, links, club_urls),
        embed={"__MATCH__": {"id": canonical_id, "home": match["home_team"], "away": match["away_team"],
                             "date": str(match.get("match_date") or "")[:10]}},
        cache="public, max-age=30, stale-while-revalidate=120" if state == "live" else "public, max-age=300, stale-while-revalidate=900",
    )


@router.get("/matches/{match_id}", include_in_schema=False)
async def match_page_short(match_id: str, request: Request) -> Response:
    match = await _load(match_id, request)
    return RedirectResponse(
        url=match_path(_text(match.get("match_id")) or match_id, match["home_team"], match["away_team"], match.get("match_date")),
        status_code=308)


async def match_report(request: Request) -> Response:
    """`/match-report?match_id=…` moves to the match address; without an id it is a plain, unlisted page."""
    match_id = (request.query_params.get("match_id") or request.query_params.get("id") or "").strip()
    if match_id:
        try:
            match = await _load(match_id, request)
            return RedirectResponse(
                url=match_path(_text(match.get("match_id")) or match_id, match["home_team"], match["away_team"],
                               match.get("match_date")), status_code=301)
        except HTTPException:
            pass          # the page itself explains that the match was not found
    head = _head("Match Report — EnejiStats", "Score, timeline, team statistics and lineups of a match tracked by EnejiStats.",
                 site_pages.absolute("/matches"), og_type="website", robots="noindex,follow",
                 blocks=[site_pages.organization_schema()], image_alt="EnejiStats")
    return _page("match-report.html", head=head, body='<div class="skeleton" style="height:210px"></div>', indexable=False,
                 cache="no-store")
# SECTION END: One match


# ==============================================================================
# SECTION START: Livescore: today's matches in the first response
# ==============================================================================

def _fixture_list(rows: List[Dict[str, Any]]) -> str:
    esc = html.escape
    items = ""
    for row in rows:
        middle = row["score"] or "vs"
        details = " · ".join(part for part in (row.get("time"), row.get("competition"), row.get("venue")) if part)
        items += (
            f'<li><a href="{esc(row["url"], quote=True)}">{esc(row["home"])} {esc(middle)} {esc(row["away"])}</a>'
            f'<span>{esc(details)}</span></li>'
        )
    return f'<ul class="seo-fixtures">{items}</ul>'


async def livescore_page(request: Request) -> Response:
    from routers import live_match_service as live
    # West Africa Time: the day most visitors are on when they open the page.
    today = (datetime.now(timezone.utc) + timedelta(hours=1)).date().isoformat()
    rows: List[Dict[str, Any]] = []
    try:
        for raw in await live.public_matches(today):
            row = _row(raw, tracked=True)      # already a public summary: its status is final
            if row:
                rows.append(row)
    except Exception:
        _warn("SEO livescore list lookup failed")
    recent = [row for row in await all_matches(400) if row["match_id"] not in {r["match_id"] for r in rows}][:25]
    body = ""
    if rows:
        body += f"<h2>Matches today, {html.escape(_pretty_date(today))}</h2>{_fixture_list(rows)}"
    if recent:
        body += f"<h2>Latest fixtures and results</h2>{_fixture_list(recent)}"
    body += '<p><a href="/matches">All fixtures and results</a></p>'
    title = "Live Football Scores, Fixtures and Results — EnejiStats"
    description = ("Live football scores, fixtures and results tracked on the pitch by EnejiStats Data Collection Officers. "
                   "Open a match for scorers, lineups and statistics.")
    listing = {
        "@context": "https://schema.org", "@type": "ItemList", "name": "Matches on EnejiStats Livescore",
        "itemListElement": [
            {"@type": "ListItem", "position": position, "name": f"{row['home']} vs {row['away']}",
             "url": site_pages.absolute(row["url"])}
            for position, row in enumerate((rows + recent)[:50], start=1)
        ],
    }
    head = _head(title, description, site_pages.absolute("/livescore"), og_type="website",
                 robots="index,follow,max-image-preview:large,max-snippet:-1",
                 blocks=[site_pages.organization_schema(),
                         site_pages.breadcrumb_schema([("Home", "/"), ("Livescore", "/livescore")]), listing],
                 image_alt="EnejiStats Livescore")
    return _page("livescore.html", head=head, body=f'<div class="seo-match">{body}</div>', strip_meta=True,
                 cache="public, max-age=60, stale-while-revalidate=300")
# SECTION END: Livescore: today's matches in the first response


# ==============================================================================
# SECTION START: Directory and sitemap
# ==============================================================================

@router.get("/matches", response_class=HTMLResponse)
async def matches_directory(request: Request, page: int = 1) -> Response:
    duplicate = _seo._first_page_duplicate(request, "matches")
    if duplicate:
        return duplicate
    rows = await all_matches()
    pages = max(1, math.ceil(len(rows) / DIRECTORY_PAGE_SIZE))
    page = max(1, int(page))
    if page > pages:
        raise HTTPException(status_code=404, detail="Page not found")
    shown = rows[(page - 1) * DIRECTORY_PAGE_SIZE: page * DIRECTORY_PAGE_SIZE]
    items = [
        {"name": f"{row['home']} {row['score'] or 'vs'} {row['away']}", "url": row["url"],
         "meta": " · ".join(part for part in (_pretty_date(row["date"]), row["time"], row["competition"], row["venue"]) if part)}
        for row in shown
    ]

    def page_url(number: int) -> str:
        return "/matches" if number <= 1 else f"/matches?page={number}"

    suffix = f" — page {page} of {pages}" if pages > 1 else ""
    listing = {
        "@context": "https://schema.org", "@type": "ItemList", "name": f"EnejiStats fixtures and results{suffix}",
        "numberOfItems": len(items),
        "itemListElement": [
            {"@type": "ListItem", "position": (page - 1) * DIRECTORY_PAGE_SIZE + offset, "name": item["name"],
             "url": site_pages.absolute(item["url"])}
            for offset, item in enumerate(items, start=1)
        ],
    }
    description = ("Fixtures and results of every football match tracked on EnejiStats. "
                   "Open a match for the score, scorers, lineups and team statistics.")
    return site_pages.render(
        "directory", template="directory.html",
        title="Football Fixtures and Results — Every Match on EnejiStats" if not suffix
        else f"Football Fixtures and Results{suffix} | EnejiStats",
        description=description if page == 1 else f"{description} Page {page} of {pages}.",
        path=page_url(page), heading=f"Fixtures and results{suffix}",
        intro=f"{len(rows):,} {'match' if len(rows) == 1 else 'matches'} tracked or scheduled on EnejiStats.",
        index=True, json_ld=[listing],
        breadcrumbs=[("Home", "/"), ("Fixtures and results", "/matches")],
        prev_url=site_pages.absolute(page_url(page - 1)) if page > 1 else None,
        next_url=site_pages.absolute(page_url(page + 1)) if page < pages else None,
        context={"items": items, "page_number": page, "page_count": pages, "noun": "matches",
                 "prev_page": page_url(page - 1) if page > 1 else None,
                 "next_page": page_url(page + 1) if page < pages else None},
        with_script=False, cache="public, max-age=120, stale-while-revalidate=600",
    )


@router.get("/sitemap-matches.xml")
async def sitemap_matches() -> Response:
    today = date.today().isoformat()
    entries = []
    for row in await all_matches():
        fresh = row["date"] >= today or _state(row) == "live"
        entries.append(_seo._sitemap_entry(
            site_pages.absolute(row["url"]), row["modified"] or row["date"] or None,
            "hourly" if fresh else "monthly", "0.8" if fresh else "0.6"))
    return _seo._urlset(entries)
# SECTION END: Directory and sitemap

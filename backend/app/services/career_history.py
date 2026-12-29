"""
Career history — a player's verified matches organised the way a reader looks for them:

    club  →  competition  →  matches          (who they played for, in what, and when)
    position                                  (where on the pitch they played, across every club)

Built only from the match records the Stats tab already shows (approved tracker submissions),
so the totals here always equal the totals there. Pure functions: no database access.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

from typing import Any, Dict, List, Optional

from services import positions as _positions
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
UNKNOWN_CLUB = "Club not recorded"
UNKNOWN_COMPETITION = "Competition not recorded"
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _text(value: Any) -> str:
    return " ".join(str(value or "").split())


def _key(value: Any) -> str:
    return _text(value).casefold()


def _number(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    return number if number == number else 0.0


def _club_of(match: Dict[str, Any]) -> str:
    """The club the player turned out for in this match."""
    side = _key(match.get("team_side"))
    by_side = _text(match.get(f"{side}_team") or match.get(f"{side}_team_name")) if side in ("home", "away") else ""
    return by_side or _text(match.get("team_name") or match.get("club") or match.get("club_name")) or UNKNOWN_CLUB


def _opponent_of(match: Dict[str, Any], club: str) -> str:
    home, away = _text(match.get("home_team") or match.get("home_team_name")), _text(match.get("away_team") or match.get("away_team_name"))
    side = _key(match.get("team_side"))
    if side == "home" or (_key(home) == _key(club) and side != "away"):
        return away
    if side == "away" or _key(away) == _key(club):
        return home
    return away or home


def _venue_side(match: Dict[str, Any], club: str) -> str:
    side = _key(match.get("team_side"))
    if side in ("home", "away"):
        return side
    if _key(match.get("home_team") or match.get("home_team_name")) == _key(club):
        return "home"
    if _key(match.get("away_team") or match.get("away_team_name")) == _key(club):
        return "away"
    return ""


def _result_of(match: Dict[str, Any], side: str) -> str:
    """W / D / L from the final score and the side the player was on; '' when either is unknown."""
    home, away = match.get("home_score"), match.get("away_score")
    if home in (None, "") or away in (None, "") or side not in ("home", "away"):
        return ""
    try:
        own, other = (int(home), int(away)) if side == "home" else (int(away), int(home))
    except (TypeError, ValueError):
        return ""
    return "W" if own > other else "L" if own < other else "D"


class _Totals:
    """Running totals for any grouping (a club, a competition, a position)."""

    def __init__(self) -> None:
        self.matches = 0
        self.starts = 0
        self.minutes = 0
        self.goals = 0
        self.assists = 0
        self.rating_sum = 0.0
        self.rated = 0
        self.wins = self.draws = self.losses = 0
        self.first = ""
        self.last = ""

    def add(self, row: Dict[str, Any], minutes: Optional[int] = None, count_output: bool = True) -> None:
        self.matches += 1
        self.minutes += int(row["minutes"] if minutes is None else minutes)
        if row.get("started"):
            self.starts += 1
        if count_output:
            self.goals += row["goals"]
            self.assists += row["assists"]
            if row["rating"] > 0:
                self.rating_sum += row["rating"]
                self.rated += 1
            result = row.get("result")
            self.wins += result == "W"
            self.draws += result == "D"
            self.losses += result == "L"
        date = row.get("date") or ""
        if date:
            self.first = date if not self.first or date < self.first else self.first
            self.last = date if not self.last or date > self.last else self.last

    def as_dict(self) -> Dict[str, Any]:
        return {
            "matches": self.matches, "starts": self.starts, "minutes": self.minutes,
            "goals": self.goals, "assists": self.assists,
            "average_rating": round(self.rating_sum / self.rated, 2) if self.rated else None,
            "rated_matches": self.rated,
            "wins": self.wins, "draws": self.draws, "losses": self.losses,
            "first_match": self.first, "last_match": self.last,
        }


def _match_row(match: Dict[str, Any]) -> Dict[str, Any]:
    club = _club_of(match)
    side = _venue_side(match, club)
    stats = match.get("stats") if isinstance(match.get("stats"), dict) else {}
    minutes = int(_number(match.get("minutes_played")))
    played = _positions.match_positions(
        start=match.get("start_position") or match.get("main_position"),
        timeline=match.get("position_timeline"),
        final=match.get("final_position") or match.get("position") or match.get("player_position"),
    )
    by_position = match.get("position_minutes") if isinstance(match.get("position_minutes"), dict) and match.get("position_minutes") \
        else _positions.minutes_by_position(played["position_timeline"], minutes)
    lineup_role = _key(match.get("lineup_role"))
    return {
        "match_id": _text(match.get("match_id") or match.get("_id")),
        "date": _text(match.get("match_date") or match.get("date"))[:10],
        "club": club,
        "competition": _text(match.get("competition")) or UNKNOWN_COMPETITION,
        "match_type": _text(match.get("match_type")),
        "home_team": _text(match.get("home_team") or match.get("home_team_name")),
        "away_team": _text(match.get("away_team") or match.get("away_team_name")),
        "home_score": match.get("home_score"), "away_score": match.get("away_score"),
        "opponent": _opponent_of(match, club),
        "venue_side": side,
        "result": _result_of(match, side),
        "position_display": played["position_display"],
        "start_position": played["start_position"],
        "positions_played": played["positions_played"],
        "position_minutes": by_position,
        "started": lineup_role != "substitute" and _key(match.get("player_status")) not in ("substitute", "bench"),
        "minutes": minutes,
        "goals": int(_number(stats.get("goals"))),
        "assists": int(_number(stats.get("assists"))),
        "rating": round(_number(match.get("performance_score")), 2),
    }


def _position_rows(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Per-position totals. Minutes are split by the time spent in each position; goals, assists
    and the rating belong to the position the player started the match in."""
    table: Dict[str, _Totals] = {}
    order: List[str] = []
    for row in rows:
        minutes_map = row["position_minutes"] or ({row["start_position"]: row["minutes"]} if row["start_position"] else {})
        for position in row["positions_played"] or list(minutes_map):
            if not position:
                continue
            if position not in table:
                table[position] = _Totals()
                order.append(position)
            table[position].add(row, minutes=int(minutes_map.get(position, 0)), count_output=position == row["start_position"])
    codes = list(_positions.POSITION_CATALOGUE)
    order.sort(key=lambda code: (codes.index(code) if code in codes else len(codes), code))
    return [{"position": code, "label": _positions.label(code), "category": _positions.category_of(code), **table[code].as_dict()}
            for code in order]


def build_career_history(matches: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Group match records by club → competition → match, and across clubs by position."""
    rows = [_match_row(match) for match in matches or [] if isinstance(match, dict)]
    rows.sort(key=lambda row: row["date"], reverse=True)

    overall = _Totals()
    clubs: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        overall.add(row)
        club = clubs.setdefault(_key(row["club"]), {"club": row["club"], "totals": _Totals(), "competitions": {}, "rows": []})
        club["totals"].add(row)
        club["rows"].append(row)
        competition = club["competitions"].setdefault(
            _key(row["competition"]), {"competition": row["competition"], "totals": _Totals(), "rows": []})
        competition["totals"].add(row)
        competition["rows"].append(row)

    club_list = []
    for club in clubs.values():
        competitions = [
            {"competition": item["competition"], **item["totals"].as_dict(),
             "positions": _position_rows(item["rows"]), "matches_list": item["rows"]}
            for item in club["competitions"].values()
        ]
        competitions.sort(key=lambda item: item["last_match"], reverse=True)
        club_list.append({"club": club["club"], **club["totals"].as_dict(),
                          "positions": _position_rows(club["rows"]), "competitions": competitions})
    club_list.sort(key=lambda item: item["last_match"], reverse=True)   # the current club first

    return {
        "totals": {**overall.as_dict(), "clubs": len(club_list),
                   "competitions": len({(_key(r["club"]), _key(r["competition"])) for r in rows})},
        "clubs": club_list,
        "positions": _position_rows(rows),
    }
# SECTION END: HELPERS

"""
performance_engine.py
=====================
One place for the match performance score and the rule that decides when a
score may be shown.

The score (0.0–10.0, neutral 6.0)
---------------------------------
* Position-aware: the same action is worth more or less for a goalkeeper,
  defender, midfielder or attacker.
* Volume AND quality: counted actions are joined by accuracy / success-rate
  components (passing, duels, shooting, shot-stopping) that only apply once
  there are enough attempts to be meaningful.
* Diminishing returns on repeated low-value actions, so a score cannot be
  inflated by volume alone; decisive actions (goals, assists, penalty saves,
  red cards) are counted in full.
* Minutes-aware: part-match appearances are scaled towards a per-90 rate;
  the scaling is damped and very short cameos shrink towards neutral, so a
  few minutes on the pitch are never over-rewarded.
* Bounded and smooth: a saturating curve maps the contribution on to the
  scale, so there are no impossible values and no cliff edges.

The fairness rule
-----------------
A match performance score is comparable between players only when the whole
match was observed.  A score is therefore published for a match only when at
least ``MIN_TRACKED_PER_TEAM`` (11) players of EACH participating team were
tracked in that match (22 in total).  Below that, every card of that match —
player cards and club cards alike — carries no performance score.  A club's
match performance score is the average of its participating players' scores.

    import performance_engine
    performance_engine.setup(globals())
    score = performance_engine.calculate_performance_score(stats, position, minutes)
    await performance_engine.apply_match_gate(match_cards)
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import math
from typing import Any, Dict, Iterable, List, Optional, Tuple

MIN_TRACKED_PER_TEAM = 11
MIN_TRACKED_PER_MATCH = MIN_TRACKED_PER_TEAM * 2
NEUTRAL_SCORE = 6.0
WITHHELD_REASON = (
    f"Performance scores are published only when at least {MIN_TRACKED_PER_TEAM} players "
    f"of each team ({MIN_TRACKED_PER_MATCH} in total) were tracked in the match."
)
_APPROVED = ["approved", "verified", "completed", "published"]

stat_submissions_collection = None
stat_submission_players_collection = None
logger = None


def setup(main_globals: Dict[str, Any]) -> None:
    global stat_submissions_collection, stat_submission_players_collection, logger
    database = main_globals.get("database")
    stat_submissions_collection = main_globals.get("stat_submissions_collection")
    stat_submission_players_collection = main_globals.get("stat_submission_players_collection")
    if stat_submissions_collection is None and database is not None:
        stat_submissions_collection = database["stat_submissions"]
    if stat_submission_players_collection is None and database is not None:
        stat_submission_players_collection = database["stat_submission_players"]
    logger = main_globals.get("logger")
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: 1. SCORE
# ==============================================================================

def position_category(position: Optional[str]) -> str:
    text = str(position or "").lower()
    if any(word in text for word in ("goalkeeper", "keeper", "gk")):
        return "GOALKEEPER"
    if any(word in text for word in ("striker", "forward", "winger", "attacker", "attack")):
        return "ATTACK"
    if any(word in text for word in ("defender", "defence", "defense", "back", "sweeper")):
        return "DEFENCE"
    return "MIDFIELD"


#: Value of one action for a central midfielder; positions scale these below.
_WEIGHTS: Dict[str, float] = {
    # decisive
    "goals": 1.60, "assists": 1.10, "penalty_saves": 1.80, "clean_sheets": 0.90, "red_cards": -2.20,
    "own_goals": -1.60, "penalties_missed": -0.90, "penalties_won": 0.50, "penalties_conceded": -0.90,
    # chance creation and shooting
    "shots_on_target": 0.30, "shots_off_target": -0.05, "key_passes": 0.35, "big_chances": 0.40,
    "big_chances_created": 0.45, "big_chances_missed": -0.40,
    # ball progression
    "successful_dribbles": 0.18, "unsuccessful_dribbles": -0.10,
    "successful_crosses": 0.22, "unsuccessful_crosses": -0.05,
    "progressive_passes": 0.10, "progressive_carries": 0.10,
    "final_third_entries": 0.07, "penalty_area_entries": 0.12, "carries": 0.02,
    # passing
    "successful_short_passes": 0.025, "unsuccessful_short_passes": -0.045,
    "successful_long_passes": 0.07, "unsuccessful_long_passes": -0.05,
    "successful_passes": 0.03, "unsuccessful_passes": -0.045,
    # defending
    "tackles_won": 0.24, "tackles_lost": -0.12, "interceptions": 0.22, "clearances": 0.12,
    "blocks": 0.20, "recoveries": 0.09, "pressure_actions": 0.03,
    "aerial_duels_won": 0.14, "aerial_duels_lost": -0.09,
    "duels_won": 0.12, "duels_lost": -0.08, "defensive_errors": -0.70,
    # goalkeeping
    "saves": 0.38, "goals_conceded": -0.45, "punches": 0.10, "claims": 0.14,
    "successful_distribution": 0.03, "unsuccessful_distribution": -0.05,
    # discipline and losses
    "yellow_cards": -0.55, "fouls_given": -0.14, "fouls_committed": -0.14, "fouls_won": 0.10,
    "offsides": -0.08, "dispossessed": -0.10, "possession_losses": -0.07,
}

_POSITION_SCALE: Dict[str, Dict[str, float]] = {
    "ATTACK": {
        "goals": 1.00, "assists": 1.00, "shots_on_target": 1.15, "key_passes": 1.10,
        "successful_dribbles": 1.20, "penalty_area_entries": 1.20, "big_chances_missed": 1.20,
        "tackles_won": 0.85, "interceptions": 0.85, "clearances": 0.70, "offsides": 1.20,
        "goals_conceded": 0.0, "clean_sheets": 0.0,
    },
    "MIDFIELD": {
        "goals": 1.10, "assists": 1.10, "key_passes": 1.20, "progressive_passes": 1.25,
        "successful_long_passes": 1.20, "successful_short_passes": 1.20, "successful_passes": 1.20,
        "recoveries": 1.20, "interceptions": 1.10, "goals_conceded": 0.0, "clean_sheets": 0.35,
    },
    "DEFENCE": {
        "goals": 1.25, "assists": 1.15, "tackles_won": 1.25, "interceptions": 1.25, "clearances": 1.30,
        "blocks": 1.30, "aerial_duels_won": 1.25, "duels_won": 1.15, "defensive_errors": 1.25,
        "clean_sheets": 1.00, "goals_conceded": 0.45,
    },
    "GOALKEEPER": {
        "goals": 1.60, "assists": 1.30, "saves": 1.25, "penalty_saves": 1.20, "clean_sheets": 1.35,
        "goals_conceded": 1.00, "claims": 1.20, "punches": 1.10, "defensive_errors": 1.40,
        "successful_long_passes": 0.80,
    },
}

#: Actions counted in full; every other action has diminishing returns.
_DECISIVE = {"goals", "assists", "penalty_saves", "clean_sheets", "red_cards", "own_goals",
             "penalties_missed", "penalties_won", "penalties_conceded", "goals_conceded", "yellow_cards",
             "defensive_errors"}

_ALIASES: Dict[str, str] = {
    "goal": "goals", "totalgoals": "goals", "assist": "assists", "totalassists": "assists",
    "shotsontarget": "shots_on_target", "shotsofftarget": "shots_off_target",
    "keypasses": "key_passes", "yellowcards": "yellow_cards", "redcards": "red_cards",
    "fouls": "fouls_given", "foulswon": "fouls_won", "foulscommitted": "fouls_committed",
    "goalsconceded": "goals_conceded", "penaltysaves": "penalty_saves", "cleansheets": "clean_sheets",
    "tackleswon": "tackles_won", "tackleslost": "tackles_lost",
    "aerialduelswon": "aerial_duels_won", "aerialduelslost": "aerial_duels_lost",
    "minutesplayed": "minutes_played", "minutes": "minutes_played",
}
#: Nested counters written by the tracker, e.g. {"passes": {"short": {"success": 12, "fail": 3}}}.
_NESTED = {
    "passes": ("successful_passes", "unsuccessful_passes"),
    "short_passes": ("successful_short_passes", "unsuccessful_short_passes"),
    "long_passes": ("successful_long_passes", "unsuccessful_long_passes"),
    "dribbles": ("successful_dribbles", "unsuccessful_dribbles"),
    "crosses": ("successful_crosses", "unsuccessful_crosses"),
    "tackles": ("tackles_won", "tackles_lost"),
    "duels": ("duels_won", "duels_lost"),
    "aerial_duels": ("aerial_duels_won", "aerial_duels_lost"),
    "shots": ("shots_on_target", "shots_off_target"),
    "distribution": ("successful_distribution", "unsuccessful_distribution"),
}
_GOOD = ("success", "successful", "won", "on_target", "ontarget", "complete", "completed")
_BAD = ("fail", "failed", "unsuccessful", "lost", "off_target", "offtarget", "incomplete")


def _num(value: Any) -> float:
    if isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(float(value)) else 0.0
    try:
        number = float(str(value).strip())
        return number if math.isfinite(number) else 0.0
    except (TypeError, ValueError):
        return 0.0


def _snake(key: Any) -> str:
    text = str(key or "").strip()
    out = []
    for index, char in enumerate(text):
        if char.isupper() and index and (text[index - 1].islower() or text[index - 1].isdigit()):
            out.append("_")
        out.append(char.lower())
    name = "".join(out).replace("-", "_").replace(" ", "_")
    return _ALIASES.get(name.replace("_", ""), _ALIASES.get(name, name))


def flatten_stats(stats: Any) -> Dict[str, float]:
    """Counters of one player in one match under the engine's stat names."""
    flat: Dict[str, float] = {}
    if not isinstance(stats, dict):
        return flat

    def add(name: str, amount: float) -> None:
        if amount:
            flat[name] = flat.get(name, 0.0) + amount

    for raw_key, value in stats.items():
        key = _snake(raw_key)
        if isinstance(value, dict):
            if key == "goals":                       # {"shot": 1, "header": 0, "penalty": 1}
                add("goals", sum(_num(v) for v in value.values() if not isinstance(v, dict)))
                continue
            pair = _NESTED.get(key)
            if pair is None:
                continue
            good = sum(_num(value.get(name)) for name in _GOOD if name in value)
            bad = sum(_num(value.get(name)) for name in _BAD if name in value)
            for inner_key, inner in value.items():   # one level deeper: short / long, ground / aerial
                if isinstance(inner, dict):
                    inner_good = sum(_num(inner.get(name)) for name in _GOOD if name in inner)
                    inner_bad = sum(_num(inner.get(name)) for name in _BAD if name in inner)
                    inner_pair = _NESTED.get(f"{_snake(inner_key)}_{key}") or pair
                    add(inner_pair[0], inner_good)
                    add(inner_pair[1], inner_bad)
            add(pair[0], good)
            add(pair[1], bad)
        else:
            add(key, _num(value))
    return flat


def _rate_bonus(good: float, bad: float, *, par: float, weight: float, min_attempts: int) -> float:
    """Reward or penalise a success rate against a par value, once there are enough attempts."""
    attempts = good + bad
    if attempts < min_attempts:
        return 0.0
    confidence = min(1.0, attempts / (min_attempts * 3))
    return (good / attempts - par) * weight * confidence


def _contribution(flat: Dict[str, float], category: str) -> float:
    scale = _POSITION_SCALE.get(category, {})
    total = 0.0
    for stat, amount in flat.items():
        weight = _WEIGHTS.get(stat)
        if not weight or amount <= 0:
            continue
        counted = amount if stat in _DECISIVE else amount ** 0.85
        total += counted * weight * scale.get(stat, 1.0)

    passes_good = flat.get("successful_passes", 0) + flat.get("successful_short_passes", 0) + flat.get("successful_long_passes", 0)
    passes_bad = flat.get("unsuccessful_passes", 0) + flat.get("unsuccessful_short_passes", 0) + flat.get("unsuccessful_long_passes", 0)
    duels_good = flat.get("duels_won", 0) + flat.get("aerial_duels_won", 0) + flat.get("tackles_won", 0)
    duels_bad = flat.get("duels_lost", 0) + flat.get("aerial_duels_lost", 0) + flat.get("tackles_lost", 0)
    if category == "GOALKEEPER":
        total += _rate_bonus(flat.get("saves", 0), flat.get("goals_conceded", 0), par=0.68, weight=3.0, min_attempts=3)
        total += _rate_bonus(passes_good + flat.get("successful_distribution", 0), passes_bad + flat.get("unsuccessful_distribution", 0),
                             par=0.65, weight=1.2, min_attempts=10)
    else:
        par = {"ATTACK": 0.72, "MIDFIELD": 0.80, "DEFENCE": 0.78}.get(category, 0.78)
        total += _rate_bonus(passes_good, passes_bad, par=par, weight=2.4, min_attempts=10)
        total += _rate_bonus(duels_good, duels_bad, par=0.50, weight=1.8, min_attempts=5)
        total += _rate_bonus(flat.get("successful_dribbles", 0), flat.get("unsuccessful_dribbles", 0), par=0.50, weight=0.9, min_attempts=4)
        total += _rate_bonus(flat.get("shots_on_target", 0), flat.get("shots_off_target", 0), par=0.40, weight=1.0, min_attempts=3)
    return total


def calculate_performance_score(stats: Optional[dict], position: Optional[str] = None,
                                minutes_played: Optional[float] = None) -> float:
    """Match performance score of one player, 0.0–10.0 with 6.0 as a neutral display."""
    flat = flatten_stats(stats or {})
    minutes = _num(minutes_played) if minutes_played not in (None, "") else flat.get("minutes_played", 0.0)
    flat.pop("minutes_played", None)
    if not any(flat.values()):
        return 0.0                                   # nothing was recorded: there is no score
    contribution = _contribution(flat, position_category(position))
    if 0 < minutes < 90:
        exposure = max(minutes, 30.0) / 90.0         # towards a per-90 rate, damped
        confidence = math.sqrt(min(1.0, minutes / 60.0))
        contribution = contribution / math.sqrt(exposure) * confidence
    if contribution >= 0:
        score = NEUTRAL_SCORE + 4.0 * math.tanh(contribution / 6.5)
    else:
        score = NEUTRAL_SCORE + 5.0 * math.tanh(contribution / 6.0)
    return round(max(1.0, min(10.0, score)), 2)
# SECTION END: 1. SCORE


# ==============================================================================
# SECTION START: 2. FAIRNESS RULE — a full match must have been tracked
# ==============================================================================

def _fold(value: Any) -> str:
    return " ".join(str(value or "").casefold().split())


def match_key(record: Dict[str, Any]) -> str:
    """The same key for every card of one fixture."""
    match = record.get("match") if isinstance(record.get("match"), dict) else {}
    for source in (record, match):
        for name in ("match_id", "matchId", "fixture_id", "fixtureId"):
            value = source.get(name)
            if value not in (None, ""):
                return f"id:{_fold(value)}"
    date = record.get("match_date") or record.get("date") or match.get("match_date") or ""
    home = record.get("home_team") or record.get("home_team_name") or match.get("home_team_name") or match.get("home_team") or ""
    away = record.get("away_team") or record.get("away_team_name") or match.get("away_team_name") or match.get("away_team") or ""
    if date and home and away:
        return "fx:" + "|".join(_fold(part) for part in (str(date)[:10], home, away))
    return ""


def _side_of(player: Dict[str, Any], submission: Dict[str, Any]) -> str:
    side = _fold(player.get("team_side"))
    if side in ("home", "away"):
        return side
    home = _fold(submission.get("home_team") or (submission.get("match") or {}).get("home_team_name"))
    away = _fold(submission.get("away_team") or (submission.get("match") or {}).get("away_team_name"))
    for name in (player.get("team_name"), player.get("club"), player.get("club_name")):
        team = _fold(name)
        if team and team == home:
            return "home"
        if team and team == away:
            return "away"
    return ""


def coverage_from_rows(rows: Iterable[Tuple[Dict[str, Any], Dict[str, Any]]]) -> Dict[str, Dict[str, Any]]:
    """`rows` are (submission, tracked player) pairs. Returns the coverage of each match key."""
    sides: Dict[str, Dict[str, Dict[str, float]]] = {}
    for submission, player in rows:
        key = match_key(submission)
        player_id = str(player.get("player_id") or "").strip()
        side = _side_of(player, submission)
        if not key or not player_id or not side:
            continue
        score = _num(player.get("performance_score"))
        bucket = sides.setdefault(key, {"home": {}, "away": {}})[side]
        bucket[player_id] = max(score, bucket.get(player_id, 0.0))
    result: Dict[str, Dict[str, Any]] = {}
    for key, teams in sides.items():
        home, away = teams["home"], teams["away"]
        eligible = len(home) >= MIN_TRACKED_PER_TEAM and len(away) >= MIN_TRACKED_PER_TEAM

        def average(bucket: Dict[str, float]) -> Optional[float]:
            scored = [value for value in bucket.values() if value > 0]
            return round(sum(scored) / len(scored), 2) if eligible and scored else None

        result[key] = {
            "home_tracked": len(home), "away_tracked": len(away), "tracked_players": len(home) + len(away),
            "required_per_team": MIN_TRACKED_PER_TEAM, "eligible": eligible,
            "home_performance_score": average(home), "away_performance_score": average(away),
        }
    return result


async def match_coverage(records: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """Coverage of the fixtures behind `records` (match cards, submissions or fixtures)."""
    if stat_submissions_collection is None or stat_submission_players_collection is None:
        return {}
    ids, fixtures = set(), []
    for record in records:
        key = match_key(record)
        if key.startswith("id:"):
            match = record.get("match") if isinstance(record.get("match"), dict) else {}
            raw = record.get("match_id") or record.get("matchId") or record.get("fixture_id") or match.get("match_id")
            ids.add(str(raw).strip())
        elif key.startswith("fx:"):
            fixtures.append({
                "match_date": record.get("match_date") or record.get("date"),
                "home_team": record.get("home_team") or record.get("home_team_name"),
                "away_team": record.get("away_team") or record.get("away_team_name"),
            })
    clauses: List[Dict[str, Any]] = []
    if ids:
        clauses += [{"match_id": {"$in": sorted(ids)}}, {"match.match_id": {"$in": sorted(ids)}}]
    clauses += fixtures[:200]
    if not clauses:
        return {}
    try:
        submissions = await stat_submissions_collection.find(
            {"$or": clauses, "status": {"$in": _APPROVED}},
            {"match_id": 1, "match": 1, "home_team": 1, "away_team": 1, "match_date": 1, "entity_type": 1, "tracking_type": 1},
        ).to_list(length=5000)
        submissions = [doc for doc in submissions
                       if doc.get("entity_type") != "club" and doc.get("tracking_type") not in ("club", "reason")]
        by_id = {doc["_id"]: doc for doc in submissions}
        if not by_id:
            return {}
        players = await stat_submission_players_collection.find(
            {"submission_id": {"$in": list(by_id)}},
            {"submission_id": 1, "player_id": 1, "team_side": 1, "team_name": 1, "club": 1, "performance_score": 1},
        ).to_list(length=50000)
    except Exception as exc:  # a score is withheld rather than shown unverified
        if logger:
            logger.warning("[performance] coverage lookup failed: %s", exc)
        return {}
    return coverage_from_rows((by_id[row["submission_id"]], row) for row in players if row.get("submission_id") in by_id)


_SCORE_FIELDS = ("performance_score", "performanceScore", "rating", "match_rating")


def gate_record(record: Dict[str, Any], coverage: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Keep or withhold the score of one match card, and say why."""
    info = coverage or {"home_tracked": 0, "away_tracked": 0, "tracked_players": 0,
                        "required_per_team": MIN_TRACKED_PER_TEAM, "eligible": False,
                        "home_performance_score": None, "away_performance_score": None}
    record["performance_coverage"] = {k: info[k] for k in ("home_tracked", "away_tracked", "tracked_players", "required_per_team", "eligible")}
    if info["eligible"]:
        record["performance_score_status"] = "published"
        record["home_performance_score"] = info["home_performance_score"]
        record["away_performance_score"] = info["away_performance_score"]
    else:
        for field in _SCORE_FIELDS:
            if field in record:
                record[field] = None
        record["performance_score_status"] = "withheld"
        record["performance_score_note"] = WITHHELD_REASON
        record["home_performance_score"] = None
        record["away_performance_score"] = None
    return record


async def apply_match_gate(records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Apply the fairness rule to a list of match cards, in place."""
    cards = [record for record in records if isinstance(record, dict)]
    if not cards:
        return records
    coverage = await match_coverage(cards)
    for record in cards:
        gate_record(record, coverage.get(match_key(record)))
    return records


def club_score(record: Dict[str, Any], side: str) -> Optional[float]:
    """A club's match performance score: the average of its participating players (gated cards only)."""
    return record.get(f"{side}_performance_score") if side in ("home", "away") else None
# SECTION END: 2. FAIRNESS RULE — a full match must have been tracked

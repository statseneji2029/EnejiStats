"""Token costs, position categories and statistics aggregation shared by the dashboards."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from typing import Any, Dict, List

from services import performance_engine, positions as _positions
from services.pricing_module import pricing_service
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def get_token_cost(user_type: str, category: str) -> int:
    """Compatibility adapter; authoritative cost resolution is in PricingService."""
    return pricing_service.get_token_cost(user_type, category)


def get_position_category(position: str) -> str:
    # Codes (LB, CDM, ST …) and category names resolve through the catalogue; free text falls through.
    _group = {"Goalkeeper": "GOALKEEPER", "Defender": "DEFENCE", "Midfielder": "MIDFIELD", "Attacker": "ATTACK"}.get(
        _positions.category_of(position))
    if _group:
        return _group
    pos = position.lower() if position else ""
    if any(p in pos for p in ["striker", "forward", "winger", "attacker"]):
        return "ATTACK"
    if any(p in pos for p in ["midfielder", "midfield", "cam", "cdm"]):
        return "MIDFIELD"
    if any(p in pos for p in ["defender", "defence", "back", "centre-back", "fullback"]):
        return "DEFENCE"
    if any(p in pos for p in ["goalkeeper", "keeper", "gk"]):
        return "GOALKEEPER"
    return "MIDFIELD"


def normalize_stat_key(key: str) -> str:
    key_lower = key.lower()
    stat_mappings = {
        "goals": ["goals", "goal", "totalgoals"],
        "assists": ["assists", "assist", "totalassists"],
        "shots_on_target": ["shots_on_target", "shotontarget", "shotsontarget", "ontarget"],
        "shots_off_target": ["shots_off_target", "shotofftarget", "shotsofftarget", "offtarget"],
        "successful_dribbles": ["successful_dribbles", "successfuldribbles", "dribbles_success"],
        "unsuccessful_dribbles": ["unsuccessful_dribbles", "unsuccessfuldribbles", "dribbles_fail"],
        "successful_crosses": ["successful_crosses", "successfulcrosses", "crosses_success"],
        "unsuccessful_crosses": ["unsuccessful_crosses", "unsuccessfulcrosses", "crosses_fail"],
        "successful_short_passes": ["successful_short_passes", "successfulshortpasses", "shortpasses", "passes"],
        "unsuccessful_short_passes": ["unsuccessful_short_passes", "unsuccessfulshortpasses"],
        "successful_long_passes": ["successful_long_passes", "successfullongpasses", "longpasses"],
        "unsuccessful_long_passes": ["unsuccessful_long_passes", "unsuccessfullongpasses"],
        "tackles_won": ["tackles_won", "tackleswon", "tackles_success", "tackles"],
        "tackles_lost": ["tackles_lost", "tackleslost", "tackles_fail"],
        "aerial_duels_won": ["aerial_duels_won", "aerialduels_won", "aerialduels", "duels_won"],
        "aerial_duels_lost": ["aerial_duels_lost", "aerialduels_lost", "duels_lost"],
        "interceptions": ["interceptions", "interception"],
        "clearances": ["clearances", "clearance"],
        "saves": ["saves", "save"],
        "goals_conceded": ["goals_conceded", "goalsconceded", "conceded"],
        "penalty_saves": ["penalty_saves", "penaltysaves"],
        "clean_sheets": ["clean_sheets", "cleansheets"],
        "yellow_cards": ["yellow_cards", "yellowcards", "yellow"],
        "red_cards": ["red_cards", "redcards", "red"],
        "fouls_given": ["fouls_given", "foulsgiven", "fouls"],
        "fouls_won": ["fouls_won", "foulswon"],
        "offsides": ["offsides", "offside"],
        "dispossessed": ["dispossessed", "dispossess"],
    }
    for standard_key, variants in stat_mappings.items():
        if key_lower in variants:
            return standard_key
    return key_lower


async def aggregate_player_stats(player_id: str, stats_list: List[Dict]) -> Dict[str, float]:
    if not stats_list:
        return {}
    all_stat_fields = [
        "goals", "assists", "shots_on_target", "shots_off_target",
        "successful_dribbles", "unsuccessful_dribbles",
        "successful_crosses", "unsuccessful_crosses",
        "successful_short_passes", "unsuccessful_short_passes",
        "successful_long_passes", "unsuccessful_long_passes",
        "tackles_won", "tackles_lost", "aerial_duels_won", "aerial_duels_lost",
        "interceptions", "clearances", "saves", "goals_conceded",
        "penalty_saves", "clean_sheets", "yellow_cards", "red_cards",
        "fouls_given", "fouls_won", "offsides", "dispossessed", "minutes_played",
    ]
    stat_totals = {f: 0 for f in all_stat_fields}
    stat_counts = {f: 0 for f in all_stat_fields}
    goal_breakdown_totals = {"shot": 0, "header": 0, "penalty": 0}
    for stat in stats_list:
        if "goal_breakdown" in stat:
            gb = stat["goal_breakdown"]
            goal_breakdown_totals["shot"] += gb.get("shot", 0)
            goal_breakdown_totals["header"] += gb.get("header", 0)
            goal_breakdown_totals["penalty"] += gb.get("penalty", 0)
        for key, value in stat.items():
            normalized_key = normalize_stat_key(key)
            if normalized_key in stat_totals:
                if isinstance(value, (int, float)):
                    stat_totals[normalized_key] += value
                    stat_counts[normalized_key] += 1
                elif isinstance(value, dict) and "success" in value:
                    stat_totals[normalized_key] += value.get("success", 0)
                    stat_counts[normalized_key] += 1
    aggregated_stats: Dict[str, Any] = {}
    for field in all_stat_fields:
        if stat_counts[field] > 0:
            aggregated_stats[field] = round(stat_totals[field] / stat_counts[field], 2)
        else:
            aggregated_stats[field] = 0
    aggregated_stats["goal_breakdown"] = goal_breakdown_totals
    total_passes = (
        aggregated_stats.get("successful_short_passes", 0)
        + aggregated_stats.get("unsuccessful_short_passes", 0)
        + aggregated_stats.get("successful_long_passes", 0)
        + aggregated_stats.get("unsuccessful_long_passes", 0)
    )
    successful_passes = (
        aggregated_stats.get("successful_short_passes", 0)
        + aggregated_stats.get("successful_long_passes", 0)
    )
    aggregated_stats["pass_accuracy"] = round(
        (successful_passes / total_passes * 100) if total_passes > 0 else 0, 1
    )
    return aggregated_stats


def calculate_performance_score(stats: dict, position: str = None, minutes_played: float = None) -> float:
    """Match performance score (0–10). The formula lives in performance_engine.py."""
    return performance_engine.calculate_performance_score(stats, position, minutes_played)
# SECTION END: HELPERS

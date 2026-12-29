"""Rules the DCO club tracker, Livescore and Match Report rely on: the score comes only from
goal events, team counters are one-per-event, and lineup players are credited from the same events.

Run from the backend folder:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from routers import live_match_service as live  # noqa: E402


def _player(pid, name, number, role="starter"):
    return {"player_id": pid, "player_name": name, "jersey_number": str(number), "position": "ST", "role": role}
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
LINEUPS = {
    "home": {"starters": [_player(f"H{i}", f"Home {i}", i) for i in range(1, 12)],
             "substitutes": [_player("H12", "Home 12", 12, "substitute")]},
    "away": {"starters": [_player(f"A{i}", f"Away {i}", i) for i in range(1, 12)], "substitutes": []},
}

RAW_EVENTS = [
    {"id": "g1", "team": "home", "key": "goals", "type": "shot", "player_id": "H9", "player_name": "Home 9", "period": 1, "matchTime": 600},
    {"id": "a1", "team": "home", "key": "assists", "type": "open_play", "player_id": "H8", "player_name": "Home 8", "period": 1, "matchTime": 600},
    {"id": "p1", "team": "away", "key": "passes", "outcome": "successful", "type": "long", "period": 1, "matchTime": 700},
    {"id": "p2", "team": "away", "key": "passes", "outcome": "unsuccessful", "type": "long", "period": 1, "matchTime": 710},
    {"id": "c1", "team": "away", "key": "cards", "type": "yellow", "player_id": "A4", "player_name": "Away 4", "period": 1, "matchTime": 900},
    {"id": "c2", "team": "away", "key": "cards", "type": "second_yellow", "player_id": "A4", "player_name": "Away 4", "period": 2, "matchTime": 3000},
    {"id": "s1", "team": "home", "key": "substitutions", "type": "substitution", "player_on_id": "H12", "player_on_name": "Home 12",
     "player_off_id": "H9", "player_off_name": "Home 9", "period": 2, "matchTime": 3600},
]

# Events are stored in the tracker's own shape and normalised once, exactly as the live feed does.
EVENTS = [live._public_event(raw, index) for index, raw in enumerate(RAW_EVENTS)]
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class ScoreTest(unittest.TestCase):
    def test_score_counts_goal_events_only(self):
        self.assertEqual(live.score_from_events(EVENTS), {"home": 1, "away": 0})

    def test_an_assist_or_shot_never_adds_to_the_score(self):
        events = [{"team": "away", "key": "assists"}, {"team": "away", "key": "shots", "outcome": "on_target"}]
        self.assertEqual(live.score_from_events(events), {"home": 0, "away": 0})

    def test_no_events_is_nil_nil(self):
        self.assertEqual(live.score_from_events([]), {"home": 0, "away": 0})


class TeamTotalsTest(unittest.TestCase):
    def setUp(self):
        self.totals = live.team_totals(EVENTS)

    def test_each_event_counts_once_for_its_team(self):
        self.assertEqual(self.totals["home"]["goals"], 1)
        self.assertEqual(self.totals["home"]["assists"], 1)
        self.assertEqual(self.totals["away"]["passes"], 2)
        self.assertEqual(self.totals["away"]["passes_completed"], 1)
        self.assertEqual(self.totals["home"]["substitutions"], 1)

    def test_a_goal_is_also_a_shot_on_target_and_a_goal_conceded(self):
        self.assertEqual(self.totals["home"]["shots"], 1)
        self.assertEqual(self.totals["home"]["shots_on_target"], 1)
        self.assertEqual(self.totals["away"]["goals_conceded"], 1)

    def test_second_yellow_is_a_yellow_and_a_red(self):
        self.assertEqual(self.totals["away"]["yellow_cards"], 2)
        self.assertEqual(self.totals["away"]["red_cards"], 1)


class PlayerTotalsTest(unittest.TestCase):
    def setUp(self):
        sheets = live.player_totals(EVENTS, LINEUPS, 90 * 60)
        self.home = {p["player_id"]: p for p in sheets["home"]}
        self.away = {p["player_id"]: p for p in sheets["away"]}

    def test_goal_and_assist_go_to_the_named_players(self):
        self.assertEqual(self.home["H9"]["goals"], 1)
        self.assertEqual(self.home["H8"]["assists"], 1)
        self.assertEqual(sum(p["goals"] for p in self.home.values()), 1)      # the team count equals the players' sum

    def test_substitution_swaps_the_two_players(self):
        self.assertFalse(self.home["H9"]["on_field"])
        self.assertTrue(self.home["H12"]["on_field"])
        self.assertTrue(self.home["H12"]["played"])
        self.assertEqual(self.home["H9"]["minutes"], 60)
        self.assertEqual(self.home["H12"]["minutes"], 30)

    def test_sent_off_player_leaves_the_field(self):
        self.assertEqual(self.away["A4"]["yellow_cards"], 2)
        self.assertEqual(self.away["A4"]["red_cards"], 1)
        self.assertFalse(self.away["A4"]["on_field"])

    def test_team_card_counts_equal_the_sum_of_the_players(self):
        totals = live.team_totals(EVENTS)["away"]
        self.assertEqual(totals["yellow_cards"], sum(p["yellow_cards"] for p in self.away.values()))
        self.assertEqual(totals["red_cards"], sum(p["red_cards"] for p in self.away.values()))

    def test_unused_substitute_did_not_play(self):
        sheets = live.player_totals([], LINEUPS, 90 * 60)
        bench = [p for p in sheets["home"] if p["player_id"] == "H12"][0]
        self.assertFalse(bench["played"])
        self.assertEqual(sum(1 for p in sheets["home"] if p["played"]), 11)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

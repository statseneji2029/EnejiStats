"""Match performance score and the 22-tracked-players rule (app/performance_engine.py).

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_performance_rules
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from services import performance_engine as engine  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def run(coroutine):
    return asyncio.new_event_loop().run_until_complete(coroutine)


async def _seed(database, match_id, home_count, away_count, status="approved"):
    result = await database["stat_submissions"].insert_one({
        "match_id": match_id, "home_team": "Home FC", "away_team": "Away FC", "match_date": "2026-03-01",
        "status": status, "entity_type": "player", "tracking_type": "full"})
    rows = [{"submission_id": result.inserted_id, "player_id": f"{match_id}-H{n}", "team_side": "home",
             "performance_score": 7.0} for n in range(home_count)]
    rows += [{"submission_id": result.inserted_id, "player_id": f"{match_id}-A{n}", "team_name": "away fc",
              "performance_score": 5.0} for n in range(away_count)]
    if rows:
        await database["stat_submission_players"].insert_many(rows)
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class ScoreTest(unittest.TestCase):
    def test_no_recorded_actions_means_no_score(self):
        self.assertEqual(engine.calculate_performance_score({}, "Striker"), 0.0)
        self.assertEqual(engine.calculate_performance_score({"minutes_played": 90}, "Striker"), 0.0)

    def test_score_stays_on_the_scale(self):
        huge = {"goals": 40, "assists": 30, "shots_on_target": 60}
        awful = {"red_cards": 3, "defensive_errors": 20, "goals_conceded": 15}
        self.assertLessEqual(engine.calculate_performance_score(huge, "Striker", 90), 10.0)
        self.assertGreaterEqual(engine.calculate_performance_score(awful, "Goalkeeper", 90), 1.0)

    def test_good_match_beats_poor_match(self):
        good = engine.calculate_performance_score({"goals": 2, "assists": 1, "shots_on_target": 4}, "Striker", 90)
        poor = engine.calculate_performance_score({"yellow_cards": 1, "fouls_given": 4, "dispossessed": 6}, "Striker", 90)
        self.assertGreater(good, engine.NEUTRAL_SCORE)
        self.assertLess(poor, engine.NEUTRAL_SCORE)

    def test_position_changes_the_value_of_an_action(self):
        stats = {"tackles_won": 6, "interceptions": 5, "clearances": 7}
        self.assertGreater(engine.calculate_performance_score(stats, "Centre-Back", 90),
                           engine.calculate_performance_score(stats, "Striker", 90))

    def test_missing_minutes_do_not_inflate_the_score(self):
        stats = {"successful_short_passes": 12, "unsuccessful_short_passes": 4}
        self.assertLess(engine.calculate_performance_score(stats, "Midfielder"), 7.5)

    def test_short_cameo_is_not_over_rewarded(self):
        stats = {"goals": 1, "shots_on_target": 1}
        self.assertLess(engine.calculate_performance_score(stats, "Striker", 5),
                        engine.calculate_performance_score(stats, "Striker", 90))

    def test_nested_tracker_counters_are_read(self):
        nested = {"goals": {"shot": 1, "header": 1}, "passes": {"short": {"success": 20, "fail": 4}}}
        flat = {"goals": 2, "successful_short_passes": 20, "unsuccessful_short_passes": 4}
        self.assertEqual(engine.calculate_performance_score(nested, "Winger", 90),
                         engine.calculate_performance_score(flat, "Winger", 90))


class CoverageRuleTest(unittest.TestCase):
    def setUp(self):
        self.database = AsyncMongoMockClient()["performance_test"]
        engine.setup({"database": self.database})

    def _card(self, match_id):
        return {"match_id": match_id, "home_team": "Home FC", "away_team": "Away FC", "performance_score": 8.2}

    def test_22_tracked_players_publish_the_score(self):
        run(_seed(self.database, "M1", 11, 11))
        card = run(engine.apply_match_gate([self._card("M1")]))[0]
        self.assertEqual(card["performance_score"], 8.2)
        self.assertEqual(card["performance_score_status"], "published")
        self.assertEqual(card["home_performance_score"], 7.0)     # the club's score: average of its players
        self.assertEqual(card["away_performance_score"], 5.0)

    def test_fewer_than_11_on_one_side_withholds_the_score(self):
        run(_seed(self.database, "M2", 11, 10))
        card = run(engine.apply_match_gate([self._card("M2")]))[0]
        self.assertIsNone(card["performance_score"])
        self.assertEqual(card["performance_score_status"], "withheld")
        self.assertIsNone(card["home_performance_score"])
        self.assertEqual(card["performance_coverage"]["away_tracked"], 10)

    def test_22_players_of_one_team_are_not_a_full_match(self):
        run(_seed(self.database, "M3", 22, 0))
        self.assertIsNone(run(engine.apply_match_gate([self._card("M3")]))[0]["performance_score"])

    def test_unapproved_submissions_do_not_count(self):
        run(_seed(self.database, "M4", 11, 11, status="pending_approval"))
        self.assertIsNone(run(engine.apply_match_gate([self._card("M4")]))[0]["performance_score"])

    def test_a_match_nobody_tracked_has_no_score(self):
        card = run(engine.apply_match_gate([self._card("NONE")]))[0]
        self.assertIsNone(card["performance_score"])
        self.assertEqual(card["performance_coverage"]["tracked_players"], 0)

    def test_the_same_player_tracked_twice_counts_once(self):
        run(_seed(self.database, "M5", 6, 11))
        run(_seed(self.database, "M5", 6, 11))      # same player IDs again
        self.assertIsNone(run(engine.apply_match_gate([self._card("M5")]))[0]["performance_score"])
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

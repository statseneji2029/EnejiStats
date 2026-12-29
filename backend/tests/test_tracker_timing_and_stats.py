"""Rules of the stats tracker timetable and of the totals the player's stats card shows."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from routers import player_dashboard_routes as dashboard  # noqa: E402
from services import stats_request_alignment as rules  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
KICKOFF = datetime(2026, 3, 14, 15, 0, tzinfo=timezone.utc)


def event(metric: str, outcome: str, value_type: str, detail: str = "", contributions: dict | None = None) -> dict:
    """One tracker event as the submit route stores it."""
    return {"event_id": f"{metric}-{outcome}-{value_type}-{detail}", "metric": metric, "outcome": outcome,
            "outcome_detail": detail or ("successful" if outcome == "success" else "unsuccessful"),
            "value_type": value_type, "sub_key": f"{metric}_{value_type}",
            "derived_contributions": contributions or {}}


def card(events: list, position: str) -> dict:
    events = dashboard._dashboard_goalkeeper_events(events, position)
    return dashboard._dashboard_stats_for_position(
        dashboard._stats_from_normalized_events(events, position), position)
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: TESTS
# ==============================================================================
class AnswerDeadline(unittest.TestCase):
    def test_an_assignment_must_be_answered_two_hours_before_kickoff(self):
        assigned = KICKOFF - timedelta(days=2)
        self.assertEqual(rules.respond_deadline(KICKOFF, assigned), KICKOFF - timedelta(hours=2))
        self.assertEqual(rules.respond_deadline(KICKOFF), KICKOFF - timedelta(hours=2))

    def test_a_late_assignment_keeps_thirty_minutes_to_answer(self):
        assigned = KICKOFF - timedelta(hours=1, minutes=30)
        self.assertEqual(rules.respond_deadline(KICKOFF, assigned), assigned + timedelta(minutes=30))

    def test_the_time_to_answer_never_runs_past_kickoff(self):
        assigned = KICKOFF - timedelta(minutes=10)
        self.assertEqual(rules.respond_deadline(KICKOFF, assigned), KICKOFF)

    def test_a_time_stored_without_a_timezone_is_utc(self):
        assigned = (KICKOFF - timedelta(hours=1)).replace(tzinfo=None)
        self.assertEqual(rules.respond_deadline(KICKOFF, assigned), KICKOFF - timedelta(minutes=30))


class KickoffLock(unittest.TestCase):
    def test_the_match_clock_cannot_run_before_the_scheduled_kickoff(self):
        self.assertFalse(rules.kickoff_reached(KICKOFF, KICKOFF - timedelta(minutes=5)))
        self.assertFalse(rules.kickoff_reached(KICKOFF, KICKOFF - timedelta(seconds=31)))

    def test_the_match_clock_can_run_from_kickoff(self):
        self.assertTrue(rules.kickoff_reached(KICKOFF, KICKOFF))
        self.assertTrue(rules.kickoff_reached(KICKOFF, KICKOFF + timedelta(minutes=50)))

    def test_a_fixture_without_a_kickoff_time_is_not_locked(self):
        self.assertTrue(rules.kickoff_reached(None, KICKOFF))

    def test_kickoff_is_read_from_the_first_record_that_has_a_date_and_time(self):
        found = rules.assignment_kickoff({"match_date": "2026-03-14"}, {"match_date": "2026-03-14", "match_time": "16:00"})
        self.assertEqual(found, datetime(2026, 3, 14, 15, 0, tzinfo=timezone.utc))      # 16:00 in Lagos


class GoalkeeperDistribution(unittest.TestCase):
    """Four distributions and one pass by a goalkeeper are five distributions, and no passes."""

    EVENTS = [
        event("distribution", "success", "short"), event("distribution", "failure", "long"),
        event("distribution", "success", "long"), event("distribution", "success", "restart"),
        event("passes", "success", "short_medium", contributions={"passes_attempted": 1, "passes_completed": 1}),
    ]

    def test_every_passing_action_counts_as_distribution(self):
        stats = card(self.EVENTS, "GK")
        self.assertEqual(stats["distribution"], 5)
        self.assertEqual(stats["successful_distributions"], 4)
        self.assertEqual(stats["unsuccessful_distributions"], 1)

    def test_a_goalkeeper_has_no_passing_field(self):
        stats = card(self.EVENTS, "GK")
        for field in ("passes", "passes_attempted", "passes_completed", "successful_short_passes"):
            self.assertEqual(stats.get(field, 0), 0, field)
        self.assertNotIn("passes", dashboard._dashboard_allowed_metric_keys("GK", "professional"))
        self.assertIn("distribution", dashboard._dashboard_allowed_metric_keys("GK", "professional"))

    def test_the_breakdown_lists_short_long_and_restart_under_distribution(self):
        events = dashboard._dashboard_goalkeeper_events(self.EVENTS, "GK")
        breakdown = dashboard._dashboard_metric_breakdown(events, "GK", "professional")
        self.assertNotIn("passes", breakdown)
        row = breakdown["distribution"]
        self.assertEqual((row["total"], row["success"], row["failure"]), (5, 4, 1))
        self.assertEqual({k: v["count"] for k, v in row["sub_keys"].items()},
                         {"distribution_short": 2, "distribution_long": 2, "distribution_restart": 1})

    def test_an_outfield_player_keeps_the_passing_field(self):
        stats = card([self.EVENTS[4]], "CM")
        self.assertEqual(stats["passes"], 1)
        self.assertEqual(stats["successful_short_passes"], 1)
        self.assertIn("passes", dashboard._dashboard_allowed_metric_keys("CM", "professional"))


class StatsCardTotals(unittest.TestCase):
    """Each recorded action is counted once, however many counters it feeds."""

    def test_three_passes_are_three_passes(self):
        stats = card([
            event("passes", "success", "short_medium", contributions={"passes_attempted": 1, "passes_completed": 1}),
            event("passes", "failure", "long", contributions={"passes_attempted": 1}),
            event("passes", "success", "through_ball",
                  contributions={"passes_attempted": 1, "passes_completed": 1, "through_balls": 1}),
        ], "CM")
        self.assertEqual(stats["passes"], 3)
        self.assertEqual(stats["passes_attempted"], 3)
        self.assertEqual(stats["passes_completed"], 2)
        self.assertEqual(stats["through_balls"], 1)
        self.assertEqual(stats["successful_short_passes"], 1)
        self.assertEqual(stats["unsuccessful_long_passes"], 1)

    def test_a_shot_on_target_is_not_also_a_shot_off_target(self):
        stats = card([
            event("shots", "success", "foot", "on_target", {"shots_on_target": 1}),
            event("shots", "failure", "header", "blocked", {"shots_blocked": 1}),
            event("shots", "failure", "foot", "off_target"),
        ], "ST")
        self.assertEqual((stats["shots"], stats["shots_on_target"], stats["shots_off_target"], stats["shots_blocked"]),
                         (3, 1, 1, 1))

    def test_a_ground_duel_is_not_an_aerial_duel(self):
        stats = card([
            event("duels", "success", "ground", "won", {"duels_won": 1}),
            event("duels", "failure", "aerial", "lost", {"duels_lost": 1}),
        ], "CB")
        self.assertEqual((stats["duels"], stats["duels_won"], stats["duels_lost"]), (2, 1, 1))
        self.assertEqual((stats["aerial_duels_won"], stats["aerial_duels_lost"]), (0, 1))

    def test_a_second_yellow_is_one_yellow_and_one_red(self):
        stats = card([
            event("cards", "success", "yellow", contributions={"yellow_cards": 1}),
            event("cards", "success", "second_yellow", contributions={"yellow_cards": 1, "red_cards": 1}),
        ], "CM")
        self.assertEqual((stats["yellow_cards"], stats["red_cards"]), (2, 1))

    def test_a_goal_conceded_by_the_goalkeeper_is_counted(self):
        stats = card([
            event("shots_faced", "failure", "open_play", "goal", {"shots_on_target_faced": 1, "goals_conceded": 1}),
            event("shots_faced", "success", "penalty", "saved", {"shots_on_target_faced": 1, "saves": 1}),
        ], "GK")
        self.assertEqual((stats["shots_faced"], stats["goals_conceded"], stats["saves"]), (2, 1, 1))
# SECTION END: TESTS


if __name__ == "__main__":
    unittest.main()

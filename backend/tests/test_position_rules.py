"""Position rules: one primary and many secondary positions on a profile, the position actually
played in a match, and a player's history by club, competition and position."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from services import career_history  # noqa: E402
from services import positions  # noqa: E402
from services.pricing_module import PricingService  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class RegisteredPositions(unittest.TestCase):
    def test_one_primary_outside_the_bracket_secondaries_inside(self):
        saved = positions.registration_fields("LB", ["CM", "RM"])
        self.assertEqual(saved["position_display"], "LB (CM, RM)")
        self.assertEqual(saved["preferred_position"], "LB")
        self.assertEqual(saved["secondary_positions"], ["CM", "RM"])

    def test_primary_alone_has_no_bracket(self):
        self.assertEqual(positions.registration_fields("ST")["position_display"], "ST")

    def test_category_always_comes_from_the_primary_position(self):
        # A wrong category sent with the form can never be saved.
        self.assertEqual(positions.registration_fields("CAM", [], "Defender")["position_category"], "Midfielder")
        self.assertEqual(positions.registration_fields("LCB")["position_category"], "Defender")
        self.assertEqual(positions.registration_fields("RW")["position_category"], "Attacker")
        self.assertEqual(positions.registration_fields("GK")["position_category"], "Goalkeeper")

    def test_secondary_never_repeats_the_primary_or_itself(self):
        saved = positions.registration_fields("CM", '["CM", "CDM", "cdm", "AM"]')
        self.assertEqual(saved["secondary_positions"], ["CDM", "AM"])

    def test_a_primary_position_is_required_and_must_be_a_real_position(self):
        for bad in ("", None, "Midfielder Left Side", "XYZ"):
            with self.assertRaises(ValueError):
                positions.registration_fields(bad)
        with self.assertRaises(ValueError):
            positions.registration_fields("CM", ["XYZ"])

    def test_old_records_with_full_names_read_as_codes(self):
        info = positions.profile_positions({"preferred_position": "Attacking Midfielder", "secondary_positions": "CM, CDM"})
        self.assertEqual(info["position_display"], "CAM (CM, CDM)")
        self.assertEqual(info["position_category"], "Midfielder")


class MatchPositions(unittest.TestCase):
    def test_lineup_slot_is_the_start_position_not_the_registered_one(self):
        # Registered as an attacking midfielder, named at left back for this match.
        played = positions.match_positions(start="LB-1", final="LB", registered="CAM")
        self.assertEqual(played["position_display"], "LB")
        self.assertTrue(played["played_out_of_position"])
        self.assertEqual(played["position_category"], "Defender")

    def test_change_during_the_match_goes_inside_the_bracket(self):
        played = positions.match_positions(
            start="LB",
            timeline=[{"position": "LB", "period": 1, "matchSeconds": 0}, {"position": "CM", "period": 2, "matchSeconds": 3600}],
            final="CM")
        self.assertEqual(played["position_display"], "LB (CM)")
        self.assertEqual(played["start_position"], "LB")
        self.assertEqual(played["changed_positions"], ["CM"])

    def test_several_changes_are_listed_once_each_in_order(self):
        played = positions.match_positions(start="RB", timeline=[
            {"position": "RB", "matchSeconds": 0}, {"position": "RM", "matchSeconds": 1800},
            {"position": "RB", "period": 2, "matchSeconds": 3000}, {"position": "CB", "period": 2, "matchSeconds": 4500}], final="CB")
        self.assertEqual(played["position_display"], "RB (RM, CB)")

    def test_older_submission_with_only_start_and_final(self):
        self.assertEqual(positions.match_positions(start="CM", final="LW")["position_display"], "CM (LW)")
        self.assertEqual(positions.match_positions(start="CM", final="CM")["position_display"], "CM")

    def test_minutes_are_split_by_time_in_each_position_and_add_up(self):
        spells = positions.normalise_timeline([{"position": "LB", "matchSeconds": 0}, {"position": "CM", "period": 2, "matchSeconds": 3600}])
        self.assertEqual(positions.minutes_by_position(spells, 90), {"LB": 60, "CM": 30})
        self.assertEqual(sum(positions.minutes_by_position(spells, 77).values()), 77)

    def test_lineup_gives_starters_a_position_and_substitutes_none(self):
        index = positions.lineup_position_index({"lineup": {
            "starters": [{"player_id": "P1", "position": "LCB", "slot_id": "LCB-1"}],
            "substitutes": [{"player_id": "P2", "position": "SUB"}]}})
        self.assertEqual(index["P1"], {"position": "LCB", "role": "starter", "jersey_number": ""})
        self.assertEqual(index["P2"]["position"], "")
        self.assertEqual(index["P2"]["role"], "substitute")


def _match(club, side, competition, date, start, minutes, goals=0, timeline=None, final=None, score=(1, 0)):
    return {"match_id": f"{club}-{date}", "team_side": side, "home_team": club if side == "home" else "Opponents",
            "away_team": club if side == "away" else "Opponents", "competition": competition, "match_date": date,
            "start_position": start, "position": final or start, "position_timeline": timeline or [],
            "minutes_played": minutes, "stats": {"goals": goals, "assists": 0}, "performance_score": 7.0,
            "home_score": score[0], "away_score": score[1]}


class CareerHistory(unittest.TestCase):
    def setUp(self):
        self.history = career_history.build_career_history([
            _match("Team A", "home", "State League", "2026-01-10", "CM", 90, goals=1),
            _match("Team A", "away", "State League", "2026-01-17", "LB", 90,
                   timeline=[{"position": "LB", "matchSeconds": 0}, {"position": "CM", "period": 2, "matchSeconds": 3600}], final="CM"),
            _match("Team A", "home", "FA Cup", "2026-02-01", "CM", 45),
            _match("Team B", "home", "State League", "2026-09-05", "ST", 90, goals=2),
        ])

    def test_each_club_keeps_its_own_totals(self):
        clubs = {club["club"]: club for club in self.history["clubs"]}
        self.assertEqual(clubs["Team A"]["matches"], 3)
        self.assertEqual(clubs["Team A"]["minutes"], 225)
        self.assertEqual(clubs["Team A"]["goals"], 1)
        self.assertEqual(clubs["Team B"]["matches"], 1)
        self.assertEqual(clubs["Team B"]["goals"], 2)
        self.assertEqual(self.history["clubs"][0]["club"], "Team B")   # most recent club first

    def test_competitions_sit_under_the_club_with_their_matches(self):
        team_a = next(club for club in self.history["clubs"] if club["club"] == "Team A")
        league = next(c for c in team_a["competitions"] if c["competition"] == "State League")
        self.assertEqual(league["matches"], 2)
        self.assertEqual([m["position_display"] for m in league["matches_list"]], ["LB (CM)", "CM"])
        self.assertEqual({c["competition"] for c in team_a["competitions"]}, {"State League", "FA Cup"})

    def test_same_competition_for_two_clubs_is_not_merged(self):
        self.assertEqual(self.history["totals"]["competitions"], 3)
        self.assertEqual(self.history["totals"]["clubs"], 2)

    def test_minutes_by_position_follow_the_time_played_there(self):
        by_position = {row["position"]: row for row in self.history["positions"]}
        self.assertEqual(by_position["CM"]["minutes"], 90 + 30 + 45)
        self.assertEqual(by_position["LB"]["minutes"], 60)
        self.assertEqual(by_position["ST"]["minutes"], 90)
        self.assertEqual(sum(row["minutes"] for row in self.history["positions"]), self.history["totals"]["minutes"])

    def test_result_is_read_from_the_side_the_player_was_on(self):
        team_a = next(club for club in self.history["clubs"] if club["club"] == "Team A")
        self.assertEqual((team_a["wins"], team_a["losses"]), (2, 1))   # the 1-0 away match was a defeat


class BioUpdatePricing(unittest.TestCase):
    def test_default_price_is_one_token_for_players_and_clubs(self):
        service = PricingService()
        self.assertEqual(service.get_bio_update_cost("player", "Professional"), 1.0)
        self.assertEqual(service.get_bio_update_cost("club", "Academy"), 1.0)

    def test_admin_price_by_level_is_used(self):
        service = PricingService({"bio_update_costs": {"player": {"professional": 3}, "club": {"local": 0}}})
        self.assertEqual(service.get_bio_update_cost("player", "Professional"), 3.0)
        self.assertEqual(service.get_bio_update_cost("player", "Academy"), 1.0)
        self.assertEqual(service.get_bio_update_cost("club", "Local"), 0.0)

    def test_only_players_and_clubs_have_a_bio_price(self):
        with self.assertRaises(ValueError):
            PricingService().get_bio_update_cost("scout", "Professional")



class PositionSearchTests(unittest.TestCase):
    def test_category_filter_covers_every_position_in_it(self):
        terms = positions.search_terms("Attacker")
        for code in ("ST", "CF", "LW", "RW", "SS"):
            self.assertIn(code, terms)
        self.assertIn("Attacker", terms)
        self.assertNotIn("CM", terms)

    def test_old_forward_filter_means_attacker(self):
        self.assertEqual(positions.search_terms("Forward"), positions.search_terms("Attacker"))

    def test_code_filter_is_exact(self):
        import re as _re
        clause = positions.search_clauses("CM")[0]
        pattern = next(iter(clause.values()))["$regex"]
        self.assertTrue(_re.match(pattern, "cm", _re.I))
        self.assertIsNone(_re.match(pattern, "LCM", _re.I))

    def test_all_or_empty_is_no_filter(self):
        self.assertEqual(positions.search_clauses("All"), [])
        self.assertEqual(positions.search_clauses(""), [])
# SECTION END: MODELS AND CLASSES

# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

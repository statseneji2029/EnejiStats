"""Rules the club dashboard relies on: squad position groups, club search category
and the limits on a match request's stats choice.

Run from the backend folder:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from routers import club_dashboard_routes as club  # noqa: E402
from services import match_request_stats as mrs  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class SquadPositionGroupTest(unittest.TestCase):
    def test_positions_land_in_the_right_group(self):
        expected = {
            "Goalkeeper": "Goalkeeper",
            "GK": "Goalkeeper",
            "Centre Back": "Defender",
            "Left Wing Back": "Defender",          # a wing back defends, despite "wing" in the name
            "RWB": "Defender",
            "Defensive Midfielder": "Midfielder",  # not a defender
            "Attacking Midfielder": "Midfielder",  # not an attacker
            "Left Winger": "Attacker",
            "Centre Forward": "Attacker",
            "ST": "Attacker",
            "": "Other",
        }
        for position, group in expected.items():
            with self.subTest(position=position):
                self.assertEqual(club._squad_position_group(position), group)


class ClubSearchCategoryTest(unittest.TestCase):
    def test_category_comes_from_whichever_field_stores_it(self):
        self.assertEqual(club._club_search_category({"club_level": "professional"}), "professional")
        self.assertEqual(club._club_search_category({"category": "Academy", "club_level": "x"}), "Academy")
        self.assertEqual(club._club_search_category({}), "")


class MatchRequestStatsChoiceTest(unittest.TestCase):
    def test_player_choices_need_six_to_twenty_six_players(self):
        self.assertEqual(mrs.normalise("club_and_players", 11), ("club_and_players", 11))
        for bad in (None, 5, 27):
            with self.subTest(player_count=bad):
                with self.assertRaises(ValueError):
                    mrs.normalise("club_and_players", bad)

    def test_choices_without_players_ignore_the_count(self):
        self.assertEqual(mrs.normalise("club_only", None), ("club_only", 0))
        self.assertEqual(mrs.normalise("no_tracking", 5), ("no_tracking", 0))
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

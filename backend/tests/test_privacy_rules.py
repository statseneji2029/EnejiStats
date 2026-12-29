"""One rule for what a player hides: every dashboard and the public site show the same thing.

    cd backend && python3 -m unittest tests.test_privacy_rules
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from routers import agent_dashboard_routes as agent_dashboard  # noqa: E402
from routers import agent_discovery_routes as agent_discovery  # noqa: E402
from routers import club_dashboard_routes as club_dashboard  # noqa: E402
from services import privacy  # noqa: E402
from routers import visitor_public_routes as public_site  # noqa: E402
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
HIDDEN = {"player_id": "PLY-1", "first_name": "Ada", "last_name": "Obi", "dob": "2005-03-01", "dob_visible": False}
SHOWN = {**HIDDEN, "player_id": "PLY-2", "dob_visible": True}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class DateOfBirthRule(unittest.TestCase):
    def test_hidden_only_when_the_player_did_not_switch_it_on(self):
        self.assertTrue(privacy.dob_visible({"dob_visible": True}))
        self.assertTrue(privacy.dob_visible({"settings": {"dob_visible": True}}))
        self.assertFalse(privacy.dob_visible({"dob_visible": False}))
        self.assertFalse(privacy.dob_visible({}))          # never chosen: the player's own toggle shows "hidden"

    def test_a_hidden_date_of_birth_leaves_only_the_age_range(self):
        record = privacy.protect_player({"dob": "2005-03-01", "date_of_birth": "2005-03-01", "age": 21, "dob_visible": False})
        self.assertEqual((record["dob"], record["date_of_birth"], record["age"]), ("", "", None))
        self.assertFalse(record["dob_visible"])
        self.assertTrue(record["age_range"])

    def test_a_visible_date_of_birth_is_kept_with_the_exact_age(self):
        record = privacy.protect_player({"dob": "2005-03-01", "dob_visible": True})
        self.assertEqual(record["dob"], "2005-03-01")
        self.assertEqual(record["age"], privacy.age_from("2005-03-01"))

    def test_age_ranges(self):
        self.assertEqual(privacy.age_range(privacy.age_from("2005-03-01", date(2026, 12, 28))), "21–23")
        self.assertEqual(privacy.age_range(19), "18–20")
        self.assertEqual(privacy.age_range(None), "")

    def test_hidden_contact_details_are_removed(self):
        record = privacy.protect_player({"phone": "0800", "email": "a@example.test", "contact_visible": False})
        self.assertEqual((record["phone"], record["email"]), ("", ""))


class EveryViewerSeesTheSame(unittest.TestCase):
    """The agent used to see an age the scout could not: all serialisers now agree."""

    def views(self, player):
        return {
            "agent roster": agent_dashboard._serialize_player(player),
            "agent discovery": agent_discovery._serialize_player_full(player),
            "club squad": club_dashboard._squad_card(player, None),
            "public card": public_site._build_player_card(player),
            "scout": privacy.protect_player(dict(player)),
        }

    def test_a_hidden_age_is_hidden_from_agents_scouts_clubs_and_the_public(self):
        for viewer, record in self.views(HIDDEN).items():
            self.assertFalse(record.get("dob_visible"), viewer)
            self.assertIsNone(record.get("age"), viewer)
            for key in ("dob", "date_of_birth"):
                self.assertFalse(record.get(key), f"{viewer} leaks {key}")
            self.assertTrue(record.get("age_range"), viewer)

    def test_a_visible_age_is_visible_to_all_of_them(self):
        age = privacy.age_from(SHOWN["dob"])
        for viewer, record in self.views(SHOWN).items():
            self.assertTrue(record.get("dob_visible"), viewer)
            self.assertEqual(record.get("age"), age, viewer)

    def test_an_age_search_only_matches_players_who_show_their_date_of_birth(self):
        self.assertEqual(privacy.visible_dob_filter()["$or"][0], {"dob_visible": True})
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

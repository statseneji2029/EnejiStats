"""Rule: a player is charged the stats-request rate of the level they registered at.

Run from the backend folder:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from routers.player_dashboard_routes import _player_pricing_level  # noqa: E402


class PlayerPricingLevelTest(unittest.TestCase):
    def test_professional_registration_pays_professional_rate(self):
        self.assertEqual(_player_pricing_level({"player_level": "professional"}), "professional")

    def test_academy_registration_pays_academy_rate(self):
        self.assertEqual(_player_pricing_level({"player_level": "academy"}), "academy")

    def test_older_records_keep_their_stored_category(self):
        self.assertEqual(
            _player_pricing_level({"playing_category": "university", "player_level": "local"}),
            "university",
        )

    def test_player_without_any_level_is_priced_as_local(self):
        self.assertEqual(_player_pricing_level({}), "local")
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

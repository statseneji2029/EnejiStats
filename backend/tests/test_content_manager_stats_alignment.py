"""Rules: a stats request made from the content manager dashboard is the player's (or the
club's) own request — same duplicate claim, same history, same cancel channel — and a
manager keeps the identity their agreements were saved under.

Run from the backend folder:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from services.stats_request_alignment import blocks_requester, claim_keys_for  # noqa: E402
from routers.content_manager_dashboard_routes import (  # noqa: E402
    BulkStatsRequestBody, ManagedPlayerRequestItem, _manager_id, _manager_identity, _merge_items, _request_kind,
)
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
MATCH = "MAT-0123456789ABCDEF0123"

# What submit_player_stats_request stores, with and without a content manager acting.
PLAYER_OWN = {"match_id": MATCH, "player_id": "PLY-1", "status": "Pending", "entity_type": "player",
              "tracking_type": "player_only", "submitted_by_role": "player", "submitted_via": "player_dashboard"}
BY_MANAGER = {**PLAYER_OWN, "submitted_via": "content_manager_dashboard", "manager_id": "CM-1",
              "submitted_on_behalf_by_role": "content_manager", "submitted_by": "CM-1"}


class ContentManagerStatsAlignmentTest(unittest.TestCase):
    def test_manager_request_holds_the_same_claim_as_the_players_own_request(self):
        self.assertEqual(claim_keys_for(BY_MANAGER), claim_keys_for(PLAYER_OWN))
        self.assertEqual(claim_keys_for(BY_MANAGER), [f"P|{MATCH}|PLY-1"])

    def test_manager_request_blocks_a_second_request_for_that_player(self):
        self.assertTrue(blocks_requester(BY_MANAGER, set(), "PLY-1"))

    def test_cancelled_manager_request_releases_the_player(self):
        cancelled = {**BY_MANAGER, "status": "Cancelled"}
        self.assertEqual(claim_keys_for(cancelled), [])
        self.assertFalse(blocks_requester(cancelled, set(), "PLY-1"))

    def test_manager_request_is_listed_as_a_player_request_not_a_club_request(self):
        self.assertEqual(_request_kind(BY_MANAGER), "player")

    def test_club_request_submitted_by_a_manager_is_a_club_request(self):
        club_row = {"match_id": MATCH, "club_id": "CLB-1", "user_id": "CLB-1", "status": "Pending",
                    "tracking_type": "club_only", "entity_type": "club", "submitted_by_role": "club",
                    "manager_id": "CM-1"}
        self.assertEqual(_request_kind(club_row), "club")
        self.assertEqual(claim_keys_for(club_row), [f"T|{MATCH}|CLB-1"])

    def test_each_player_is_submitted_once_even_when_listed_twice(self):
        body = BulkStatsRequestBody(
            players=[ManagedPlayerRequestItem(player_id="PLY-1", heatmap=True), ManagedPlayerRequestItem(player_id="PLY-1")],
            player_ids=["PLY-1", "PLY-2"], heatmap_player_ids=["PLY-2"], jersey_numbers={"PLY-2": "9"})
        items = _merge_items(body)
        self.assertEqual([i.player_id for i in items], ["PLY-1", "PLY-2"])
        self.assertTrue(items[0].heatmap)
        self.assertTrue(items[1].heatmap)
        self.assertEqual(items[1].jersey_number, "9")

    def test_manager_identity_used_for_saved_agreements_does_not_change(self):
        user = {"_id": "64f0c0ffee0000000000abcd", "user_id": "CM-ES-0001", "unique_id": "CM-ES-0001", "cm_id": "CM-ES-0001"}
        self.assertEqual(_manager_id(user), "64f0c0ffee0000000000abcd")
        self.assertIn(_manager_id(user), _manager_identity(user))
        self.assertIn("CM-ES-0001", _manager_identity(user))
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

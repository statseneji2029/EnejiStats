"""Owner's rules: who a supervisor may assign, and how pay is counted.

Run from backend/:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from services import pay_rules  # noqa: E402
from services import supervisor_ops as ops  # noqa: E402


def request(player_id, **over):
    return {"player_id": player_id, "status": "pending", "paid": True, "dco_id": "", "supervisor_id": "", **over}
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class PlayerAssignmentRule(unittest.TestCase):
    def test_only_players_with_a_waiting_paid_request_can_be_assigned(self):
        rows = [request("paid"), request("unpaid", paid=False), request("taken", dco_id="D1"),
                request("closed", status="cancelled"), request("other", supervisor_id="SVR-2")]
        self.assertEqual(set(ops.waiting_player_requests(rows, {"SVR-1"})), {"paid"})


class PayRule(unittest.TestCase):
    def test_a_submission_with_three_players_pays_three_times_the_rate(self):
        row = {"players": [{"player_level": "professional"}] * 3}
        self.assertEqual(pay_rules.amount_for(row, {"professional": 1000}), 3000)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

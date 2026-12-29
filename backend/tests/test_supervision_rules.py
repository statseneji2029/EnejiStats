"""Rules of the officer – supervisor – admin chain."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from services import pay_rules  # noqa: E402
from routers import stats_tracker_routes as tracker  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class FakeSessions:
    """Behaves like liveness_sessions: ``session_id`` is unique, missing counts as one shared value."""

    def __init__(self):
        self.rows = []

    async def find_one_and_update(self, query, update, upsert=False):
        row = next((r for r in self.rows if r["user_id"] == query["user_id"]), None)
        values = {**(row or {}), **update["$set"]}
        if any(other is not row and other.get("session_id") == values.get("session_id") for other in self.rows):
            raise AssertionError("duplicate session_id")
        if row is None:
            self.rows.append(values)
        else:
            row.update(values)


class OnlinePresence(unittest.TestCase):
    def test_every_officer_can_be_online_at_the_same_time(self):
        store, previous = FakeSessions(), tracker.liveness_sessions_collection
        tracker.liveness_sessions_collection = store
        try:
            now = datetime.now(timezone.utc)
            for officer in ("DCO-1", "DCO-2", "DCO-3", "DCO-1"):
                asyncio.run(tracker._mark_online(officer, now))
        finally:
            tracker.liveness_sessions_collection = previous
        self.assertEqual(sorted(r["user_id"] for r in store.rows), ["DCO-1", "DCO-2", "DCO-3"])


class Pay(unittest.TestCase):
    def test_requested_and_paid_money_cannot_be_withdrawn_again(self):
        payouts = [{"amount": 300, "status": "approved"}, {"amount": 200, "status": "pending"},
                   {"amount": 500, "status": "rejected"}]
        totals = pay_rules.balance(1000, payouts)
        self.assertEqual(totals["available_amount"], 500)

    def test_pay_is_per_player_at_the_admin_rate(self):
        row = {"entity_type": "player", "players": [{"player_level": "professional"}] * 3}
        rates = {"professional": 200}
        self.assertEqual(pay_rules.amount_for(row, rates), 600)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

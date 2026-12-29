"""Rules for account deletion requests sent from the Account tab of every self-registered role.

Run from backend/:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from services import account_deletion as ad  # noqa: E402

try:
    from mongomock_motor import AsyncMongoMockClient
except ImportError:  # the storage tests need an in-memory MongoDB
    AsyncMongoMockClient = None

NOW = datetime(2026, 12, 27, 18, 0, tzinfo=timezone.utc)
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class ReasonRules(unittest.TestCase):
    def test_a_reason_is_required(self):
        for value in ("", "   ", None, "too short"):
            with self.assertRaises(ad.DeletionRequestError):
                ad.clean_reason(value)

    def test_a_real_reason_is_accepted_and_trimmed(self):
        self.assertEqual(ad.clean_reason("  I have retired   from football. "), "I have retired from football.")

    def test_only_a_pending_request_can_be_decided(self):
        self.assertIsNone(ad.decision_error({"status": "pending"}, "approve"))
        for status in ("approved", "declined", "withdrawn"):
            self.assertIn("already", ad.decision_error({"status": status}, "approve"))

    def test_declining_needs_a_reason_for_the_owner(self):
        self.assertIn("reason", ad.decision_error({"status": "pending"}, "decline", "  "))
        self.assertIsNone(ad.decision_error({"status": "pending"}, "decline", "Outstanding token refund"))


class EligibleRoles(unittest.TestCase):
    def test_every_role_that_can_register_may_ask_for_deletion(self):
        for role in ("player", "club", "scout", "agent", "dco", "supervisor"):
            self.assertTrue(ad.is_eligible(role), role)
            self.assertEqual(ad.require_eligible(role.upper()), role)

    def test_staff_accounts_are_refused(self):
        for role in ("admin", "sub_admin", "communication_officer", "customer_care", "content_manager", "", None):
            self.assertFalse(ad.is_eligible(role), role)
            with self.assertRaises(ad.DeletionRequestError) as raised:
                ad.require_eligible(role)
            self.assertEqual(raised.exception.status_code, 403)


@unittest.skipIf(AsyncMongoMockClient is None, "mongomock-motor is not installed")
class RequestStorage(unittest.TestCase):
    def setUp(self):
        self.db = AsyncMongoMockClient()["t"]

    def submit(self, **over):
        fields = dict(user_id="CLB-1", user_type="club", name="Lions FC", email="a@b.c", reason="The club has been dissolved.", now=NOW)
        fields.update(over)
        return asyncio.run(ad.submit_request(self.db, self.db["notifications"], **fields))

    def test_a_request_reaches_the_admin_queue_with_its_reason(self):
        doc = self.submit()
        stored = asyncio.run(self.db[ad.COLLECTION].find_one({"request_id": doc["request_id"]}))
        self.assertEqual((stored["status"], stored["reason"], stored["user_type"]), ("pending", "The club has been dissolved.", "club"))
        note = asyncio.run(self.db["notifications"].find_one({"user_type": "admin", "type": "account_deletion_request"}))
        self.assertIn("The club has been dissolved.", note["message"])

    def test_a_second_request_is_refused_while_one_is_waiting(self):
        self.submit()
        with self.assertRaises(ad.DeletionRequestError) as ctx:
            self.submit()
        self.assertEqual(ctx.exception.status_code, 409)

    def test_a_withdrawn_request_leaves_the_queue_and_a_new_one_can_be_sent(self):
        self.submit()
        asyncio.run(ad.withdraw_request(self.db, "CLB-1", NOW))
        self.assertEqual(asyncio.run(self.db[ad.COLLECTION].count_documents({"status": "pending"})), 0)
        self.submit()
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

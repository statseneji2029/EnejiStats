"""Rules of the admin dashboard that decide what is allowed, charged or delivered.

Run from backend/:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from routers import admin_dashboard_routes as admin  # noqa: E402
from services import pricing_module  # noqa: E402
from routers import pricing_routes  # noqa: E402
from fastapi import HTTPException  # noqa: E402


def intent(**fields):
    base = {"tx_ref": "ENST-20261227-ABCDE12345", "amount": 9500, "method": "bank_transfer",
            "payment_type": "TOKEN_PURCHASE", "tokens": 10, "status": "pending"}
    base.update(fields)
    return base
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class PaymentDecisionRules(unittest.TestCase):
    def test_approve_needs_an_uploaded_receipt(self):
        self.assertIn("receipt", admin.payment_decision_error(intent(status="pending"), "approve"))

    def test_approve_is_allowed_once_the_receipt_is_uploaded(self):
        doc = intent(status="pending_review", receipt_url="https://res.cloudinary.com/x/receipt.png")
        self.assertIsNone(admin.payment_decision_error(doc, "approve"))

    def test_an_approved_payment_cannot_be_rejected(self):
        for action in ("reject", "mark-pnr"):
            self.assertIn("already been approved", admin.payment_decision_error(intent(status="approved"), action))

    def test_a_payment_being_processed_cannot_be_rejected(self):
        self.assertIsNotNone(admin.payment_decision_error(intent(status="processing"), "reject"))

    def test_a_rejected_payment_cannot_be_approved_afterwards(self):
        doc = intent(status="rejected", receipt_url="https://res.cloudinary.com/x/receipt.png")
        self.assertIn("already closed", admin.payment_decision_error(doc, "approve"))

    def test_reject_is_allowed_while_under_review(self):
        doc = intent(status="pending_review", receipt_url="https://res.cloudinary.com/x/receipt.png")
        self.assertIsNone(admin.payment_decision_error(doc, "reject"))
        self.assertIsNone(admin.payment_decision_error(doc, "mark-pnr"))


class PaymentDecisionMessages(unittest.TestCase):
    def test_token_purchase_approval_states_the_tokens_credited(self):
        title, message, kind = admin.payment_decision_message(intent(), "approve", "", {"tokens_credited": 10})
        self.assertEqual((title, kind), ("Payment Approved", "payment_approved"))
        self.assertIn("10 tokens have been added to your wallet", message)
        self.assertIn("₦9,500", message)

    def test_subscription_approval_states_the_plan_and_end_date(self):
        doc = intent(payment_type="SUBSCRIPTION", plan="monthly", tokens=None)
        until = datetime(2027, 1, 26, tzinfo=timezone.utc)
        _, message, _ = admin.payment_decision_message(doc, "approve", "", {"subscription_plan": "monthly", "expires_at": until})
        self.assertIn("monthly subscription is now active until 26 Jan 2027", message)

    def test_rejection_carries_the_reason_to_the_customer(self):
        title, message, kind = admin.payment_decision_message(intent(), "reject", "Amount does not match")
        self.assertEqual((title, kind), ("Payment Rejected", "payment_rejected"))
        self.assertIn("Reason: Amount does not match", message)

    def test_not_received_has_its_own_notification_type(self):
        title, _, kind = admin.payment_decision_message(intent(), "mark-pnr")
        self.assertEqual((title, kind), ("Payment Not Received", "payment_not_received"))


class NotificationIdentity(unittest.TestCase):
    def setUp(self):
        self._map, self._normalize = admin.ROLE_COLLECTION_MAP, admin.normalize_role
        admin.ROLE_COLLECTION_MAP = {"player": ("players_collection", "player_id"), "club": ("clubs_collection", "club_id")}
        admin.normalize_role = lambda value: str(value).lower()

    def tearDown(self):
        admin.ROLE_COLLECTION_MAP, admin.normalize_role = self._map, self._normalize

    def test_player_notifications_carry_the_keys_the_player_dashboard_reads(self):
        fields = admin._notification_identity("ES-PL-1", "Player")
        self.assertEqual(fields["unique_id"], "ES-PL-1")     # player dashboard reads unique_id / player_id
        self.assertEqual(fields["player_id"], "ES-PL-1")
        self.assertEqual(fields["user_id"], "ES-PL-1")
        self.assertEqual(fields["user_type"], "player")

    def test_club_notifications_carry_the_club_id(self):
        self.assertEqual(admin._notification_identity("ES-PC-9", "club")["club_id"], "ES-PC-9")


class TokenCostValidation(unittest.TestCase):
    def test_default_token_costs_can_be_saved(self):
        # The defaults have no flat match_request price (it became a per-level table);
        # the validator used to demand it, so every token-cost save failed.
        costs = admin._with_match_request_table(pricing_module.DEFAULT_ADMIN_SETTINGS["token_costs"])
        self.assertNotIn("match_request", costs["flat"])
        pricing_routes._validate_token_costs(costs)

    def test_a_missing_flat_price_is_still_refused(self):
        costs = admin._with_match_request_table(pricing_module.DEFAULT_ADMIN_SETTINGS["token_costs"])
        del costs["flat"]["heatmap_addon"]
        with self.assertRaises(HTTPException):
            pricing_routes._validate_token_costs(costs)

    def test_negative_match_request_cost_is_refused(self):
        costs = admin._with_match_request_table(pricing_module.DEFAULT_ADMIN_SETTINGS["token_costs"])
        costs["match_request"]["send"]["professional"] = -1
        with self.assertRaises(HTTPException):
            pricing_routes._validate_token_costs(costs)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

"""Rules of a payment intent's life: continue, cancel, and the automatic ageing of abandoned intents.

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_payment_lifecycle
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import logging
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from services import payment_lifecycle as lifecycle  # noqa: E402
from services import pricing_module  # noqa: E402

NOW = datetime(2026, 12, 28, 12, 0, tzinfo=timezone.utc)


def intent(**fields):
    base = {"reference": "ENST-20261228-AAAAA11111", "tx_ref": "ENST-20261228-AAAAA11111", "intent_id": "abc123",
            "user_id": "PLY-1", "role": "player", "method": "bank_transfer", "payment_type": "TOKEN_PURCHASE",
            "tokens": 10, "amount": 9500, "status": "pending", "created_at": NOW}
    base.update(fields)
    return base
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class StageRules(unittest.TestCase):
    def test_a_started_bank_transfer_can_be_continued_and_cancelled(self):
        doc = intent()
        self.assertEqual(lifecycle.stage_of(doc), "awaiting_payment")
        self.assertTrue(lifecycle.can_resume(doc, NOW + timedelta(hours=1)))
        self.assertTrue(lifecycle.can_cancel(doc))

    def test_an_uploaded_receipt_puts_the_payment_under_review_and_blocks_cancelling(self):
        for doc in (intent(status="pending_review", receipt_url="https://x/r.png"),
                    intent(status="pending", proof_url="https://x/proof.pdf")):      # officer purchases
            self.assertEqual(lifecycle.stage_of(doc), "under_review")
            self.assertFalse(lifecycle.can_cancel(doc))
            self.assertFalse(lifecycle.can_resume(doc, NOW))

    def test_a_bank_transfer_is_abandoned_after_48_hours_without_a_receipt(self):
        doc = intent()
        self.assertFalse(lifecycle.is_abandoned(doc, NOW + timedelta(hours=47, minutes=59)))
        self.assertTrue(lifecycle.is_abandoned(doc, NOW + timedelta(hours=48)))

    def test_a_gateway_checkout_is_abandoned_after_60_minutes(self):
        for method in ("opay", "flutterwave"):
            doc = intent(method=method)
            self.assertFalse(lifecycle.is_abandoned(doc, NOW + timedelta(minutes=59)))
            self.assertTrue(lifecycle.is_abandoned(doc, NOW + timedelta(minutes=60)))

    def test_a_receipt_exempts_an_intent_from_ageing_however_old_it_is(self):
        old = NOW + timedelta(days=90)
        self.assertFalse(lifecycle.is_abandoned(intent(status="pending_review", receipt_url="https://x/r.png"), old))
        self.assertFalse(lifecycle.is_abandoned(intent(status="pending", proof_url="https://x/p.png"), old))

    def test_settled_and_decided_payments_are_never_abandoned(self):
        old = NOW + timedelta(days=90)
        for status in ("approved", "processing", "rejected", "payment_not_received"):
            self.assertFalse(lifecycle.is_abandoned(intent(status=status), old), status)
            self.assertFalse(lifecycle.can_cancel(intent(status=status)), status)

    def test_an_officer_purchase_is_read_like_every_other_intent(self):
        doc = {"dco_id": "DCO-7", "plan_id": "tokens_5", "tokens": 5, "amount": 5000, "reference": "TKN-1",
               "status": "intent_created", "created_at": NOW}
        self.assertEqual(lifecycle.method_of(doc), "bank_transfer")
        self.assertEqual(lifecycle.payment_type_of(doc), "TOKEN_PURCHASE")
        self.assertEqual(lifecycle.owner_of(doc)["user_id"], "DCO-7")
        self.assertEqual(lifecycle.owner_of(doc)["role"], "dco")
        self.assertEqual(lifecycle.stage_of(doc), "awaiting_payment")


class _Serializer:
    @staticmethod
    def now_utc():
        return datetime.now(timezone.utc)

    @staticmethod
    def ensure_timezone_aware(value):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


class _Database(unittest.TestCase):
    """Wires pricing_module's payment routes to an in-memory database and a signed-in player."""

    def setUp(self):
        self.loop = asyncio.new_event_loop()
        self.db = AsyncMongoMockClient()["payments_test"]
        self.user = {"player_id": "PLY-1", "user_id": "PLY-1", "role": "player", "email": "p@example.test",
                     "player_level": "academy"}
        self.credited = []
        test = self

        async def current_user(request):
            return test.user

        async def credit(user_id, role, tokens, by, reason):
            test.credited.append((user_id, role, tokens))

        async def upload(content, **kwargs):
            return {"secure_url": "https://res.example.test/receipt.png"}

        pricing_module.setup_payment_api({
            "get_current_user": current_user, "normalize_role": lambda role: str(role).lower(),
            "ROLE_COLLECTION_MAP": {"player": ("players", "player_id"), "dco": ("dcos", "dco_id")},
            "TOKEN_ELIGIBLE_ROLES": {"player", "dco"}, "SUBSCRIPTION_ELIGIBLE_ROLES": {"player"},
            "payment_intents_collection": self.db["payment_intents"], "transactions_collection": self.db["transactions"],
            "notifications_collection": self.db["notifications"], "platform_settings_collection": self.db["platform_settings"],
            "admin_notifications_collection": self.db["admin_notifications"],
            "subscriptions_collection": self.db["subscriptions"], "agents_collection": self.db["agents"],
            "credit_tokens": credit, "MongoSerializer": _Serializer, "upload_to_cloudinary": upload,
            "BANK_TRANSFER_DETAILS": {"bank_name": "Test Bank", "account_name": "EnejiStats", "account_number": "0123456789"},
            "logger": logging.getLogger("test"), "database": self.db,
        })
        app = FastAPI()
        app.include_router(pricing_module.payment_router)
        self.client = TestClient(app)
        self.package = pricing_module.pricing_service.get_token_packages("player", "academy", None)[0]

    def tearDown(self):
        self.loop.close()

    def run_async(self, coroutine):
        return self.loop.run_until_complete(coroutine)

    def count(self, collection, query=None):
        return self.run_async(self.db[collection].count_documents(query or {}))

    def start_bank_transfer(self):
        tokens = int(self.package["tokens"])
        response = self.client.post("/api/payment/bank-transfer/intent", json={
            "paymentType": "TOKEN_PURCHASE", "selectedPlan": self.package.get("key") or f"tokens_{tokens}", "tokens": tokens})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def upload_receipt(self, intent_id):
        return self.client.post("/api/payment/bank-transfer/receipt", data={"intentId": intent_id},
                                files={"receiptFile": ("receipt.png", b"\x89PNG fake", "image/png")})


class CustomerCancellation(_Database):
    def test_a_started_payment_is_listed_with_continue_and_cancel(self):
        started = self.start_bank_transfer()
        rows = self.client.get("/api/payment/intents/open").json()["intents"]
        self.assertEqual([row["reference"] for row in rows], [started["reference"]])
        self.assertTrue(rows[0]["can_resume"] and rows[0]["can_cancel"])
        self.assertEqual(self.count("notifications", {"type": "payment_intent"}), 1)

    def test_starting_the_same_purchase_again_continues_it_instead_of_adding_a_second_intent(self):
        first = self.start_bank_transfer()
        tokens = int(self.package["tokens"])
        again = self.client.post("/api/payment/bank-transfer/intent", json={
            "paymentType": "TOKEN_PURCHASE", "selectedPlan": self.package.get("key") or f"tokens_{tokens}", "tokens": tokens}).json()
        self.assertEqual(again["reference"], first["reference"])
        self.assertEqual(self.count("payment_intents"), 1)

    def test_continuing_a_bank_transfer_returns_the_same_intent(self):
        started = self.start_bank_transfer()
        answer = self.client.post(f"/api/payment/intents/{started['reference']}/resume").json()
        self.assertEqual(answer["action"], "bank_transfer")
        self.assertEqual(answer["intentId"], started["intentId"])

    def test_cancelling_removes_the_intent_and_its_notifications_everywhere(self):
        started = self.start_bank_transfer()
        self.run_async(self.db["admin_notifications"].insert_one({"type": "payment", "tx_ref": started["reference"]}))
        response = self.client.post(f"/api/payment/intents/{started['reference']}/cancel")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.count("payment_intents"), 0)
        self.assertEqual(self.count("notifications"), 0)
        self.assertEqual(self.count("admin_notifications"), 0)
        self.assertEqual(self.client.get("/api/payment/intents/open").json()["intents"], [])
        self.assertEqual(self.count("payment_intent_archive", {"reason": "cancelled_by_customer"}), 1)

    def test_a_payment_with_an_uploaded_receipt_cannot_be_cancelled(self):
        started = self.start_bank_transfer()
        self.assertEqual(self.upload_receipt(started["intentId"]).status_code, 200)
        response = self.client.post(f"/api/payment/intents/{started['reference']}/cancel")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.count("payment_intents"), 1)
        row = self.client.get("/api/payment/intents/open").json()["intents"][0]
        self.assertEqual(row["stage"], "under_review")
        self.assertFalse(row["can_cancel"] or row["can_resume"])
        self.assertEqual(self.count("notifications", {"type": "payment_intent"}), 0)   # replaced by "receipt submitted"
        self.assertEqual(self.count("notifications", {"type": "payment_submitted"}), 1)

    def test_one_account_cannot_cancel_another_accounts_payment(self):
        started = self.start_bank_transfer()
        self.user = {"player_id": "PLY-2", "user_id": "PLY-2", "role": "player"}
        self.assertEqual(self.client.post(f"/api/payment/intents/{started['reference']}/cancel").status_code, 404)
        self.assertEqual(self.count("payment_intents"), 1)


class AutomaticAgeing(_Database):
    def test_an_unattended_bank_transfer_is_withdrawn_after_48_hours(self):
        started = self.start_bank_transfer()
        later = datetime.now(timezone.utc) + timedelta(hours=47)
        self.assertEqual(self.run_async(lifecycle.sweep(later))["withdrawn"], 0)
        self.assertEqual(self.count("payment_intents"), 1)
        result = self.run_async(lifecycle.sweep(datetime.now(timezone.utc) + timedelta(hours=49)))
        self.assertEqual(result["withdrawn"], 1)
        self.assertEqual(self.count("payment_intents"), 0)
        self.assertEqual(self.count("notifications", {"tx_ref": started["reference"]}), 0)
        self.assertEqual(self.count("payment_intent_archive", {"reason": "abandoned"}), 1)

    def test_the_customer_is_reminded_once_before_the_window_closes(self):
        self.start_bank_transfer()
        soon = datetime.now(timezone.utc) + timedelta(hours=40)
        self.assertEqual(self.run_async(lifecycle.sweep(soon))["reminded"], 1)
        self.assertEqual(self.run_async(lifecycle.sweep(soon))["reminded"], 0)
        notice = self.run_async(self.db["notifications"].find_one({"type": "payment_intent"}))
        self.assertIn("cancelled automatically", notice["message"])

    def test_an_intent_with_a_receipt_is_never_withdrawn(self):
        started = self.start_bank_transfer()
        self.upload_receipt(started["intentId"])
        result = self.run_async(lifecycle.sweep(datetime.now(timezone.utc) + timedelta(days=60)))
        self.assertEqual(result["withdrawn"], 0)
        self.assertEqual(self.count("payment_intents", {"status": "pending_review"}), 1)

    def test_an_abandoned_gateway_checkout_that_was_paid_is_settled_not_withdrawn(self):
        created = datetime.now(timezone.utc) - timedelta(hours=3)
        self.run_async(self.db["payment_intents"].insert_many([
            intent(reference="ESOP-PAID", tx_ref="ESOP-PAID", method="opay", created_at=created),
            intent(reference="ESOP-UNPAID", tx_ref="ESOP-UNPAID", intent_id="u1", method="opay", created_at=created),
        ]))

        async def probe(doc):
            if doc["reference"] == "ESOP-PAID":
                await self.db["payment_intents"].update_one({"_id": doc["_id"]}, {"$set": {"status": "approved"}})
                return "paid"
            return "unpaid"

        lifecycle.register_gateway_probe(probe)
        result = self.run_async(lifecycle.sweep())
        self.assertEqual((result["settled"], result["withdrawn"]), (1, 1))
        self.assertEqual(self.count("payment_intents", {"reference": "ESOP-PAID", "status": "approved"}), 1)
        self.assertEqual(self.count("payment_intents", {"reference": "ESOP-UNPAID"}), 0)

    def test_an_old_officer_purchase_with_a_proof_is_moved_to_review_not_withdrawn(self):
        self.run_async(self.db["payment_intents"].insert_one({
            "dco_id": "DCO-7", "plan_id": "tokens_5", "tokens": 5, "amount": 5000, "reference": "TRF-99",
            "proof_url": "https://res.example.test/proof.png", "status": "pending",
            "created_at": datetime.now(timezone.utc) - timedelta(days=30)}))
        self.assertEqual(self.run_async(lifecycle.sweep())["withdrawn"], 0)
        doc = self.run_async(self.db["payment_intents"].find_one({"reference": "TRF-99"}))
        self.assertEqual(doc["status"], "pending_review")
        self.assertEqual(doc["receipt_url"], "https://res.example.test/proof.png")


class _FakeOpay:
    """Stands in for OPay's HTTPS API: one checkout session whose status the test controls."""
    status = "INITIAL"
    created = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def post(self, url, json=None, content=None, headers=None):
        import json as _json

        class Response:
            status_code = 200
            content = b"{}"

            def __init__(self, body):
                self._body = body

            def json(self):
                return self._body

        if url.endswith("/cashier/create"):
            _FakeOpay.created.append(json)
            return Response({"code": "00000", "data": {"cashierUrl": "https://opay.example.test/pay/" + json["reference"], "orderNo": "ORD1"}})
        body = _json.loads(content)
        sent = next(item for item in _FakeOpay.created if item["reference"] == body["reference"])
        return Response({"code": "00000", "data": {"reference": body["reference"], "status": _FakeOpay.status,
                                                   "amount": {"total": sent["amount"]["total"], "currency": "NGN"}}})


class OpayCheckout(_Database):
    def setUp(self):
        super().setUp()
        _FakeOpay.status, _FakeOpay.created = "INITIAL", []
        self._client_class = pricing_module.httpx.AsyncClient
        pricing_module.httpx.AsyncClient = _FakeOpay
        self.run_async(self.db["platform_settings"].insert_one({"key": "platform", "opay": {
            "enabled": True, "merchant_id": "M1", "public_key": "PUB", "secret_key": "SEC", "environment": "sandbox"}}))

    def tearDown(self):
        pricing_module.httpx.AsyncClient = self._client_class
        super().tearDown()

    def start_checkout(self):
        tokens = int(self.package["tokens"])
        response = self.client.post("/api/payment/opay/intent", json={
            "paymentType": "TOKEN_PURCHASE", "selectedPlan": self.package.get("key") or f"tokens_{tokens}", "tokens": tokens})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_the_checkout_is_created_in_naira_for_the_merchant_country(self):
        self.user["country"] = "GH"                      # a customer registered outside Nigeria
        started = self.start_checkout()
        sent = _FakeOpay.created[0]
        self.assertEqual(sent["country"], "NG")
        self.assertEqual(sent["amount"], {"total": int(round(float(started["amount"]) * 100)), "currency": "NGN"})
        self.assertIn("cancelled=1", sent["cancelUrl"])

    def test_an_abandoned_checkout_can_be_continued_while_its_page_is_open(self):
        started = self.start_checkout()
        answer = self.client.post(f"/api/payment/intents/{started['reference']}/resume").json()
        self.assertEqual((answer["action"], answer["checkout_url"]), ("redirect", started["checkout_url"]))

    def test_an_unpaid_checkout_can_be_cancelled_completely(self):
        started = self.start_checkout()
        self.assertEqual(self.client.post(f"/api/payment/intents/{started['reference']}/cancel").status_code, 200)
        self.assertEqual(self.count("payment_intents"), 0)
        self.assertEqual(self.count("notifications"), 0)
        self.assertEqual(self.credited, [])

    def test_a_checkout_that_opay_reports_paid_is_credited_instead_of_cancelled(self):
        started = self.start_checkout()
        _FakeOpay.status = "SUCCESS"
        response = self.client.post(f"/api/payment/intents/{started['reference']}/cancel")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.credited, [("PLY-1", "player", int(self.package["tokens"]))])
        self.assertEqual(self.count("payment_intents", {"status": "approved"}), 1)

    def test_a_verified_payment_is_credited_exactly_once(self):
        started = self.start_checkout()
        _FakeOpay.status = "SUCCESS"
        for _ in range(3):
            self.assertTrue(self.client.post("/api/payment/opay/verify", json={"reference": started["reference"]}).json()["verified"])
        self.assertEqual(len(self.credited), 1)
        self.assertEqual(self.count("notifications", {"type": "payment_approved"}), 1)
        self.assertEqual(self.count("notifications", {"type": "payment_intent"}), 0)

    def test_a_payment_completed_after_cancelling_is_still_credited(self):
        started = self.start_checkout()
        self.client.post(f"/api/payment/intents/{started['reference']}/cancel")
        _FakeOpay.status = "SUCCESS"                     # the customer paid in a tab left open
        answer = self.client.post("/api/payment/opay/verify", json={"reference": started["reference"]}).json()
        self.assertTrue(answer["verified"])
        self.assertEqual(len(self.credited), 1)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

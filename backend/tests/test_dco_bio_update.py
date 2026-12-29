"""Data officer bio update for players and clubs (app/dco_dashboard_routes.py): the price comes from
central pricing, the officer is charged once, nothing is charged when nothing changed or the wallet
is short, and a failed save is refunded.

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_dco_bio_update
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from routers import dco_dashboard_routes as dco  # noqa: E402
from services.pricing_module import PricingService  # noqa: E402
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
LOOP = asyncio.new_event_loop()
BIO = "Left-footed full back who came through the Team A academy and now captains the side."


class _Serializer:
    @staticmethod
    def now_utc():
        return datetime.now(timezone.utc)

    @classmethod
    def serialize_value(cls, value):
        if isinstance(value, dict):
            return {k: cls.serialize_value(v) for k, v in value.items() if k != "_id"}
        if isinstance(value, list):
            return [cls.serialize_value(v) for v in value]
        return value.isoformat() if isinstance(value, datetime) else value
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _client(balance=5.0, costs=None):
    database = AsyncMongoMockClient()["dco_bio_test"]

    async def officer(request):
        return {"dco_id": "DCO1", "role": "dco"}

    async def deduct_tokens(user_id, user_type, amount, admin_id, reason):
        wallet = await database["dco_tokens"].find_one({"dco_id": user_id})
        if not wallet or float(wallet.get("balance") or 0) < amount:
            raise ValueError("Insufficient tokens")
        await database["dco_tokens"].update_one({"dco_id": user_id}, {"$inc": {"balance": -amount}})
        return {"success": True}

    async def credit_tokens(unique_id, user_type, amount, admin_id, reason):
        await database["dco_tokens"].update_one({"dco_id": unique_id}, {"$inc": {"balance": amount}})
        return {"success": True}

    dco._READY = False
    dco._setup_dependencies({
        "database": database, "get_current_user": officer, "get_dco_user": officer, "normalize_role": lambda r: r,
        "MongoSerializer": _Serializer, "deduct_tokens": deduct_tokens, "credit_tokens": credit_tokens,
        "pricing_service": PricingService({"bio_update_costs": costs} if costs else None),
    })
    LOOP.run_until_complete(database["dco_tokens"].insert_one({"dco_id": "DCO1", "balance": balance}))
    LOOP.run_until_complete(database["players"].insert_one(
        {"player_id": "PLY1", "first_name": "Ada", "last_name": "Obi", "player_level": "Academy", "bio": "", "achievements": []}))
    LOOP.run_until_complete(database["clubs"].insert_one(
        {"club_id": "CLB1", "club_name": "Team A", "club_level": "Professional", "bio": "", "achievements": ["State Cup 2019"]}))
    app = FastAPI()
    app.include_router(dco.router)
    return TestClient(app), database


def _balance(database):
    return LOOP.run_until_complete(database["dco_tokens"].find_one({"dco_id": "DCO1"}))["balance"]


def _save(client, kind="player", target="PLY1", bio=BIO, achievements="[]", key=""):
    return client.post("/api/dco/update-bio", data={"target_type": kind, "target_id": target, "bio": bio,
                                                    "achievements": achievements, "idempotency_key": key})


class BioUpdateTests(unittest.TestCase):
    def test_quote_shows_price_balance_and_saved_content(self):
        client, _ = _client(balance=5, costs={"player": {"academy": 2}})
        body = client.get("/api/dco/bio-update/quote", params={"target_type": "player", "target_id": "PLY1"}).json()
        self.assertEqual((body["cost"], body["balance"], body["sufficient"], body["name"]), (2.0, 5.0, True, "Ada Obi"))

    def test_player_bio_is_saved_and_charged_once(self):
        client, database = _client(balance=5)
        response = _save(client, achievements='[{"title": "Top scorer", "year": "2023", "category": "Award"}]', key="k1")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["tokens_charged"], 1.0)
        self.assertEqual(_balance(database), 4.0)
        saved = LOOP.run_until_complete(database["players"].find_one({"player_id": "PLY1"}))
        self.assertEqual(saved["bio"], BIO)
        self.assertEqual([(a["title"], a["year"]) for a in saved["achievements"]], [("Top scorer", "2023")])
        # The same save sent again (double tap, retry) is not charged again.
        again = _save(client, achievements='[{"title": "Top scorer", "year": "2023", "category": "Award"}]', key="k1")
        self.assertTrue(again.json()["duplicate"])
        self.assertEqual(_balance(database), 4.0)

    def test_club_bio_uses_the_club_price(self):
        client, database = _client(balance=5, costs={"club": {"professional": 3}})
        response = _save(client, kind="club", target="CLB1", bio=BIO, achievements='["State Cup 2019", "League title"]')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(_balance(database), 2.0)
        saved = LOOP.run_until_complete(database["clubs"].find_one({"club_id": "CLB1"}))
        self.assertEqual([a["title"] for a in saved["achievements"]], ["State Cup 2019", "League title"])

    def test_unchanged_submission_is_refused_without_a_charge(self):
        client, database = _client(balance=5)
        self.assertEqual(_save(client).status_code, 200)
        self.assertEqual(_save(client).status_code, 409)
        self.assertEqual(_balance(database), 4.0)

    def test_short_wallet_saves_nothing(self):
        client, database = _client(balance=0.5)
        self.assertEqual(_save(client).status_code, 402)
        self.assertEqual(_balance(database), 0.5)
        self.assertEqual(LOOP.run_until_complete(database["players"].find_one({"player_id": "PLY1"}))["bio"], "")

    def test_invalid_content_is_not_charged(self):
        client, database = _client(balance=5)
        self.assertEqual(_save(client, bio="Too short").status_code, 422)
        self.assertEqual(_save(client, achievements='[{"title": "Cup", "year": "1850"}]').status_code, 422)
        self.assertEqual(_balance(database), 5.0)

    def test_duplicate_achievements_are_saved_once(self):
        client, database = _client(balance=5)
        _save(client, achievements='[{"title": "Top scorer", "year": "2023"}, {"title": "top scorer", "year": "2023"}]')
        saved = LOOP.run_until_complete(database["players"].find_one({"player_id": "PLY1"}))
        self.assertEqual(len(saved["achievements"]), 1)

    def test_failed_save_is_refunded(self):
        client, database = _client(balance=5)

        async def broken(*args, **kwargs):
            raise RuntimeError("database unavailable")

        original = dco.players_collection.update_one
        dco.players_collection.update_one = broken
        try:
            self.assertEqual(_save(client).status_code, 500)
        finally:
            dco.players_collection.update_one = original
        self.assertEqual(_balance(database), 5.0)

    def test_free_update_when_admin_sets_zero(self):
        client, database = _client(balance=0, costs={"player": {"academy": 0}})
        self.assertEqual(_save(client).status_code, 200)
        self.assertEqual(_balance(database), 0)
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

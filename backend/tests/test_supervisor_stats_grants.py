"""Rules for statistics a supervisor gives to a player without a stats request:
one player per supervisor per match, one unpaid grant per player, and tokens are
deducted once before the statistics can be seen.

The limits are database indexes, so these run against a real (throwaway) MongoDB:
    MONGO_TEST_URI=mongodb://localhost:27017 python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))

from fastapi import HTTPException  # noqa: E402

from routers import live_match_service  # noqa: E402
from services import supervisor_stats_grants as grants  # noqa: E402
from routers.club_agreement_routes import in_force  # noqa: E402

URI = os.getenv("MONGO_TEST_URI", "")
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class ClubAgreementTest(unittest.TestCase):
    def test_only_an_accepted_agreement_inside_its_dates_is_in_force(self):
        deal = {"status": "Active", "start_date": "2026-01-10", "end_date": "2026-02-10"}
        self.assertTrue(in_force(deal, date(2026, 2, 10)))
        self.assertFalse(in_force(deal, date(2026, 1, 9)))
        self.assertFalse(in_force(deal, date(2026, 2, 11)))
        self.assertFalse(in_force({**deal, "status": "Pending"}, date(2026, 1, 20)))


@unittest.skipUnless(URI, "MONGO_TEST_URI is not set")
class SupervisorGrantTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from motor.motor_asyncio import AsyncIOMotorClient
        self.client = AsyncIOMotorClient(URI)
        self.db = self.client["enejistats_grant_tests"]
        await self.client.drop_database("enejistats_grant_tests")

        async def silent(*_args, **_kwargs):
            return None

        async def match(ref):
            return ref, {ref}, {}
        self.saved = (live_match_service.notify, live_match_service.resolve_match, live_match_service._database, grants.price)
        live_match_service.notify, live_match_service.resolve_match = silent, match
        live_match_service._database = grants._database = self.db
        grants.price = lambda _player, heatmap: {"level": "professional", "tokens": 5 if heatmap else 4}

    async def asyncTearDown(self):
        (live_match_service.notify, live_match_service.resolve_match, live_match_service._database, grants.price) = self.saved
        await self.client.drop_database("enejistats_grant_tests")
        self.client.close()

    async def give(self, supervisor, match, player, heatmap=False):
        return await grants.create({"match_id": match, "player_id": player, "entity_type": "player", "tracking_type": "player_only",
                                    "submitted_by_role": "supervisor", "reference_id": f"SG-{supervisor}-{match}-{player}"},
                                   supervisor_id=supervisor, player={}, heatmap=heatmap)

    async def test_a_supervisor_gives_one_player_per_match(self):
        await self.give("S1", "MAT-1", "P1")
        with self.assertRaises(HTTPException) as caught:
            await self.give("S1", "MAT-1", "P2")
        self.assertEqual(caught.exception.detail["code"], "SUPERVISOR_STATS_LIMIT")
        await self.give("S1", "MAT-2", "P2")

    async def test_no_supervisor_can_give_a_player_with_an_outstanding_grant(self):
        await self.give("S1", "MAT-1", "P1")
        with self.assertRaises(HTTPException) as caught:
            await self.give("S2", "MAT-2", "P1")
        self.assertEqual(caught.exception.detail["code"], "PLAYER_HAS_OUTSTANDING_STATS")

    async def test_tokens_are_deducted_once_before_the_statistics_show(self):
        grant = await self.give("S1", "MAT-1", "P1", heatmap=True)
        profiles = [{"player_id": "P1"}]
        await grants.stamp_holds(profiles, [], "MAT-1")
        record = {"_id": "SUB-1", "status": "pending_approval", "players": profiles}
        await self.db["stat_submissions"].insert_one(record)
        await self.db["stat_submission_players"].insert_one({**profiles[0], "submission_id": "SUB-1"})
        await self.db["player_tokens"].insert_one({"player_id": "P1", "balance": 4})
        visible = self.db["stat_submission_players"].count_documents

        await grants.on_submitted(record)
        await grants.on_reviewed(record, True)
        self.assertEqual(await visible(grants.VISIBLE), 0)
        self.assertEqual((await self.db["player_tokens"].find_one({}))["balance"], 4)

        await self.db["player_tokens"].update_one({}, {"$set": {"balance": 12}})
        await grants.settle_due(["P1"])
        await grants.charge(grant)
        self.assertEqual((await self.db["player_tokens"].find_one({}))["balance"], 7)
        self.assertEqual(await visible(grants.VISIBLE), 1)
        await self.give("S2", "MAT-2", "P1")      # cleared: the player can be given stats again
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

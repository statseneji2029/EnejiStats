"""Competitions and levels catalogue (app/catalogue_routes.py): canonical IDs, duplicates, who may delete.

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_catalogue_rules
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from routers import catalogue_routes as catalogue  # noqa: E402
from services import pricing_module  # noqa: E402

LOOP = asyncio.new_event_loop()


def _client(is_admin=True):
    database = AsyncMongoMockClient()["catalogue_test"]

    async def admin(request):
        if not is_admin:
            raise HTTPException(status_code=403, detail="Admin access required")
        return {"user_id": "ADMIN1", "role": "admin"}

    levels = list(pricing_module.PLAYER_LEVELS_CONFIG)
    catalogue.setup({"database": database, "get_admin_user": admin, "PLAYER_LEVELS_CONFIG": levels,
                     "players_collection": database["players"], "clubs_collection": database["clubs"]})
    catalogue._level_cache.clear()
    LOOP.run_until_complete(catalogue.ensure_catalogue())
    app = FastAPI()
    app.include_router(catalogue.router)
    return TestClient(app), database, levels
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class CanonicalIdentityTest(unittest.TestCase):
    def test_spellings_of_one_name_share_one_identity(self):
        keys = {catalogue.canonical_key(name) for name in ("NPFL", "n.p.f.l.", "  The NPFL ", "Npfl")}
        self.assertEqual(keys, {"npfl"})
        self.assertEqual(catalogue.canonical_id("CMP", "npfl"), catalogue.canonical_id("CMP", catalogue.canonical_key("N.P.F.L")))

    def test_different_names_have_different_identities(self):
        self.assertNotEqual(catalogue.canonical_key("Lagos State League"), catalogue.canonical_key("Ogun State League"))


class CompetitionCatalogueTest(unittest.TestCase):
    def test_duplicate_is_refused_and_points_at_the_existing_record(self):
        client, _db, _ = _client()
        first = client.post("/api/admin/catalogue/competitions", json={"name": "Lagos FA Cup"})
        self.assertEqual(first.status_code, 200)
        again = client.post("/api/admin/catalogue/competitions", json={"name": "the lagos f.a. cup"})
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["detail"]["code"], "duplicate")
        self.assertEqual(again.json()["detail"]["existing"]["canonical_id"], first.json()["competition"]["canonical_id"])

    def test_similar_name_needs_confirmation(self):
        client, _db, _ = _client()
        client.post("/api/admin/catalogue/competitions", json={"name": "Lagos State Football League"})
        similar = client.post("/api/admin/catalogue/competitions", json={"name": "Lagos State Footbal League"})
        self.assertEqual(similar.json()["detail"]["code"], "similar")
        confirmed = client.post("/api/admin/catalogue/competitions",
                                json={"name": "Lagos State Footbal League", "confirm_distinct": True})
        self.assertEqual(confirmed.status_code, 200)

    def test_communications_officer_creation_uses_the_same_rule(self):
        client, _db, _ = _client()
        client.post("/api/admin/catalogue/competitions", json={"name": "Unity Cup"})
        with self.assertRaises(HTTPException) as raised:
            LOOP.run_until_complete(catalogue.competition_identity("UNITY  CUP"))
        self.assertEqual(raised.exception.status_code, 409)

    def test_only_a_registered_competition_is_accepted_on_a_match(self):
        client, _db, _ = _client()
        created = client.post("/api/admin/catalogue/competitions", json={"name": "Unity Cup"}).json()["competition"]
        fields = LOOP.run_until_complete(catalogue.competition_fields("unity cup"))
        self.assertEqual(fields, {"competition": "Unity Cup", "competition_id": created["canonical_id"]})
        self.assertEqual(LOOP.run_until_complete(catalogue.competition_fields("")), {})
        with self.assertRaises(HTTPException) as raised:
            LOOP.run_until_complete(catalogue.competition_fields("Made Up Cup"))
        self.assertEqual(raised.exception.status_code, 422)

    def test_existing_records_get_identities_and_old_duplicates_are_hidden(self):
        client, database, _ = _client()
        LOOP.run_until_complete(database["competitions"].insert_many([
            {"name": "Old Cup", "status": "Published"}, {"name": "old cup", "status": "Draft"}]))
        LOOP.run_until_complete(catalogue.ensure_catalogue())
        listed = client.get("/api/catalogue/competitions?q=old").json()["competitions"]
        self.assertEqual([item["name"] for item in listed], ["Old Cup"])
        self.assertTrue(listed[0]["canonical_id"].startswith("CMP-"))

    def test_only_the_admin_can_delete(self):
        client, _db, _ = _client()
        entry = client.post("/api/admin/catalogue/competitions", json={"name": "Unity Cup"}).json()["competition"]
        outsider, _db2, _ = _client(is_admin=False)
        self.assertEqual(outsider.delete(f"/api/admin/catalogue/competitions/{entry['canonical_id']}").status_code, 403)

    def test_admin_delete_removes_the_entry(self):
        client, _db, _ = _client()
        entry = client.post("/api/admin/catalogue/competitions", json={"name": "Unity Cup"}).json()["competition"]
        self.assertEqual(client.delete(f"/api/admin/catalogue/competitions/{entry['canonical_id']}").status_code, 200)
        self.assertEqual(client.get("/api/catalogue/competitions").json()["competitions"], [])


class LevelCatalogueTest(unittest.TestCase):
    def test_platform_levels_are_loaded_into_the_catalogue(self):
        client, _db, _ = _client()
        names = [row["name"] for row in client.get("/api/catalogue/levels").json()["levels"]]
        self.assertEqual(names, list(pricing_module.PLAYER_LEVELS_CONFIG))

    def test_new_level_is_listed_and_priced_at_its_tier(self):
        client, _db, shared = _client()
        created = client.post("/api/admin/catalogue/levels",
                              json={"name": "Grassroots", "pricing_level": "local", "applies_to": ["player"]})
        self.assertEqual(created.status_code, 200)
        self.assertIn("Grassroots", shared)                               # every dashboard's list follows
        self.assertEqual(pricing_module.normalize_level("Grassroots"), "local")
        club_names = [row["name"] for row in client.get("/api/catalogue/levels?applies_to=club").json()["levels"]]
        self.assertNotIn("Grassroots", club_names)

    def test_duplicate_level_is_refused(self):
        client, _db, _ = _client()
        response = client.post("/api/admin/catalogue/levels", json={"name": "semi professional", "pricing_level": "semi_professional"})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"]["code"], "duplicate")

    def test_level_needs_a_pricing_tier(self):
        client, _db, _ = _client()
        self.assertEqual(client.post("/api/admin/catalogue/levels", json={"name": "Youth", "pricing_level": "gold"}).status_code, 422)

    def test_registration_accepts_only_catalogue_levels(self):
        client, _db, _ = _client()
        client.post("/api/admin/catalogue/levels", json={"name": "Grassroots", "pricing_level": "local", "applies_to": ["player"]})
        entry = LOOP.run_until_complete(catalogue.level_entry("grassroots", "player"))
        self.assertEqual(entry["name"], "Grassroots")
        self.assertTrue(entry["level_id"].startswith("LVL-"))
        for name, role in (("Grassroots", "club"), ("Galactic", "player")):
            with self.assertRaises(HTTPException) as raised:
                LOOP.run_until_complete(catalogue.level_entry(name, role))
            self.assertEqual(raised.exception.status_code, 422)

    def test_level_in_use_cannot_be_deleted(self):
        client, database, _ = _client()
        LOOP.run_until_complete(database["players"].insert_one({"player_id": "P1", "player_level": "Academy"}))
        academy = next(row for row in client.get("/api/catalogue/levels").json()["levels"] if row["name"] == "Academy")
        response = client.delete(f"/api/admin/catalogue/levels/{academy['canonical_id']}")
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["detail"]["code"], "in_use")

    def test_unused_level_can_be_deleted_by_the_admin_only(self):
        client, _db, _ = _client()
        created = client.post("/api/admin/catalogue/levels", json={"name": "Veterans", "pricing_level": "other"}).json()["level"]
        outsider, _db2, _ = _client(is_admin=False)
        self.assertEqual(outsider.delete(f"/api/admin/catalogue/levels/{created['canonical_id']}").status_code, 403)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

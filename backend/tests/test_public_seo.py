"""Search-engine rules of the public site: canonical addresses, structured data, sitemaps, privacy.

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_public_seo
"""

# ==============================================================================
# SECTION START: IMPORTS (PART 1)
# ==============================================================================
import asyncio
import json
import re
import sys
import unittest
from pathlib import Path
# SECTION END: IMPORTS (PART 1)

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND / "app"))
# SECTION END: CONFIGURATION AND CONSTANTS

# ==============================================================================
# SECTION START: IMPORTS (PART 2)
# ==============================================================================
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from routers import seo_routes  # noqa: E402
from services import site_pages  # noqa: E402
from core.vite_assets import ViteAssets  # noqa: E402

ORIGIN = "https://example.test"


class _Serializer:
    @staticmethod
    def serialize_value(value):
        return value if isinstance(value, (str, int, float, bool, list, dict, type(None))) else str(value)
# SECTION END: IMPORTS (PART 2)


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _client():
    database = AsyncMongoMockClient()["seo_test"]

    async def seed():
        await database["players"].insert_many([
            {"player_id": "P1", "first_name": "Ada", "last_name": "Obi <b>", "position": "Striker",
             "current_club": "Test United", "club_id": "C1", "state": "Lagos", "photo_url": "/uploads/p1.jpg",
             "password": "secret-hash", "email": "ada@example.test", "phone": "0800"},
            {"player_id": "P2", "first_name": "Hidden", "last_name": "Player", "profile_visible": False},
        ])
        await database["clubs"].insert_many([
            {"club_id": "C1", "club_name": "Test United", "state": "Lagos", "country": "Nigeria", "city": "Ikeja",
             "club_level": "Academy", "founded": "2015", "logo": "/uploads/c1.png",
             "password": "secret-hash", "email": "club@example.test"},
            {"club_id": "C2", "club_name": "Removed FC", "status": "deleted"},
        ])

    asyncio.new_event_loop().run_until_complete(seed())
    site_pages.setup(ViteAssets(BACKEND / "static"), BACKEND / "templates")
    seo_routes.setup_dependencies(
        {"players_collection": database["players"], "clubs_collection": database["clubs"],
         "MongoSerializer": _Serializer, "logger": None},
        profile_page_path=BACKEND / "templates" / "player-profile.html",
        public_site_url=ORIGIN,
    )
    app = FastAPI()
    app.include_router(seo_routes.router)
    return TestClient(app, follow_redirects=False)


def _json_ld(html):
    return [json.loads(block) for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]


class PublicSeoRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import os
        os.environ["PUBLIC_SITE_URL"] = ORIGIN
        cls.http = _client()

    def test_club_page_is_indexable_with_canonical_address_and_team_data(self):
        page = self.http.get("/clubs/C1/test-united")
        self.assertEqual(page.status_code, 200)
        self.assertIn(f'<link rel="canonical" href="{ORIGIN}/clubs/C1/test-united" />', page.text)
        self.assertIn('content="index,follow', page.text)
        self.assertIn("<h1>Test United</h1>", page.text)
        team = next(block for block in _json_ld(page.text) if block.get("@type") == "SportsTeam")
        self.assertEqual(team["name"], "Test United")
        self.assertEqual(team["foundingDate"], "2015")
        self.assertEqual(team["logo"], f"{ORIGIN}/uploads/c1.png")
        self.assertEqual(team["location"]["address"]["addressRegion"], "Lagos")

    def test_club_page_links_to_its_visible_players(self):
        page = self.http.get("/clubs/C1/test-united").text
        self.assertIn('href="/players/P1/ada-obi-b"', page)

    def test_wrong_or_missing_name_in_address_redirects_to_the_canonical_one(self):
        for address in ("/clubs/C1/wrong-name", "/clubs/C1"):
            moved = self.http.get(address)
            self.assertEqual(moved.status_code, 308)
            self.assertEqual(moved.headers["location"], "/clubs/C1/test-united")
        moved = self.http.get("/players/P1")
        self.assertEqual(moved.status_code, 308)
        self.assertEqual(moved.headers["location"], "/players/P1/ada-obi-b")

    def test_player_page_has_profile_data_and_photo(self):
        page = self.http.get("/players/P1/ada-obi-b")
        self.assertEqual(page.status_code, 200)
        profile = next(block for block in _json_ld(page.text) if block.get("@type") == "ProfilePage")
        self.assertEqual(profile["mainEntity"]["@type"], "Person")
        self.assertEqual(profile["mainEntity"]["image"], f"{ORIGIN}/uploads/p1.jpg")
        self.assertIn(f'<meta property="og:image" content="{ORIGIN}/uploads/p1.jpg" />', page.text)
        self.assertIn('href="/clubs/C1/test-united"', page.text)

    def test_names_are_escaped_everywhere(self):
        page = self.http.get("/players/P1/ada-obi-b").text
        self.assertNotIn("Obi <b>", page)
        self.assertIn("Obi &lt;b&gt;", page)

    def test_private_fields_never_reach_a_public_page(self):
        for address in ("/players/P1/ada-obi-b", "/clubs/C1/test-united", "/players", "/clubs"):
            page = self.http.get(address).text
            for secret in ("secret-hash", "ada@example.test", "club@example.test", "0800"):
                self.assertNotIn(secret, page, address)

    def test_hidden_and_removed_profiles_are_not_published(self):
        self.assertEqual(self.http.get("/players/P2/hidden-player").status_code, 404)
        self.assertEqual(self.http.get("/clubs/C2/removed-fc").status_code, 404)
        self.assertNotIn("Hidden Player", self.http.get("/players").text)
        self.assertNotIn("Removed FC", self.http.get("/clubs").text)
        self.assertNotIn("/players/P2", self.http.get("/sitemap-players-1.xml").text)
        self.assertNotIn("/clubs/C2", self.http.get("/sitemap-clubs-1.xml").text)

    def test_directories_link_every_visible_profile(self):
        self.assertIn('href="/players/P1/ada-obi-b"', self.http.get("/players").text)
        self.assertIn('href="/clubs/C1/test-united"', self.http.get("/clubs").text)
        self.assertEqual(self.http.get("/clubs?page=9").status_code, 404)

    def test_sitemap_index_lists_pages_players_and_clubs(self):
        index = self.http.get("/sitemap.xml").text
        for name in ("sitemap-pages.xml", "sitemap-players-1.xml", "sitemap-clubs-1.xml"):
            self.assertIn(f"<loc>{ORIGIN}/{name}</loc>", index)
        self.assertIn(f"<loc>{ORIGIN}/clubs/C1/test-united</loc>", self.http.get("/sitemap-clubs-1.xml").text)
        self.assertIn(f"<loc>{ORIGIN}/players/P1/ada-obi-b</loc>", self.http.get("/sitemap-players-1.xml").text)
        pages = self.http.get("/sitemap-pages.xml").text
        self.assertIn(f"<loc>{ORIGIN}/</loc>", pages)
        self.assertIn(f"<loc>{ORIGIN}/leaderboard</loc>", pages)
        self.assertNotIn("/login", pages)

    def test_robots_allows_profiles_and_blocks_private_areas(self):
        robots = self.http.get("/robots.txt").text
        self.assertIn(f"Sitemap: {ORIGIN}/sitemap.xml", robots)
        self.assertIn("Disallow: /api/", robots)
        self.assertIn("Disallow: /admin", robots)
        self.assertNotIn("Disallow: /players", robots)
        self.assertNotIn("Disallow: /clubs", robots)

    def test_sign_in_page_is_kept_out_of_search_results(self):
        page = site_pages.render("login")
        self.assertIn(b'content="noindex,follow"', page.body)
        self.assertEqual(page.headers["x-robots-tag"], "noindex, follow")

    def test_every_public_page_shell_renders_with_one_h1_and_a_canonical_address(self):
        for name, meta in site_pages.PAGES.items():
            if name == "livescore":
                continue
            html = site_pages.render(name).body.decode()
            self.assertEqual(html.count("<h1"), 1, name)
            self.assertIn(f'<link rel="canonical" href="{site_pages.absolute(meta["path"])}" />', html, name)
            self.assertIn(f"{name}.page-", html, name)  # the page's own script is linked
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

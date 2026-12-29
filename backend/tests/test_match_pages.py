"""Search-engine rules for matches: one readable address per match, old addresses move to it,
every match is listed for crawlers, and Livescore carries today's matches in its first response.

Runs against an in-memory database (mongomock-motor); no network and no real data.
    cd backend && python3 -m unittest tests.test_match_pages
"""

# ==============================================================================
# SECTION START: IMPORTS (PART 1)
# ==============================================================================
import asyncio
import json
import re
import sys
import types
import unittest
from pathlib import Path
# SECTION END: IMPORTS (PART 1)

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS (PART 1)
# ==============================================================================
BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND / "app"))
# SECTION END: CONFIGURATION AND CONSTANTS (PART 1)

# ==============================================================================
# SECTION START: IMPORTS (PART 2)
# ==============================================================================
from fastapi import FastAPI, HTTPException, Request  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from routers import seo_matches  # noqa: E402
from routers import seo_routes  # noqa: E402
from services import site_pages  # noqa: E402
from core.vite_assets import ViteAssets  # noqa: E402
# SECTION END: IMPORTS (PART 2)

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS (PART 2)
# ==============================================================================
ORIGIN = "https://example.test"
RESULT = {
    "match_id": "M1", "home_team": "Test United", "away_team": "Río Wanderers", "home_club_id": "C1", "away_club_id": "",
    "home_score": 2, "away_score": 1, "status": "finished", "match_date": "2026-12-20", "match_time": "16:00",
    "venue": "Ikeja Ground", "competition": "Lagos Cup", "country": "Nigeria", "category": "academy",
    "scorers": [{"team": "home", "player_name": "Ada Obi", "minute": 12, "type": "goal"}],
    "stats": {"home": {"shots": 9}, "away": {"shots": 4}},
    "lineups": {"home": {"starters": [{"player_id": "P1", "player_name": "Ada Obi", "jersey_number": "9", "position": "ST", "role": "starter"}],
                         "substitutes": []}},
    "head_to_head": [],
}


class _Serializer:
    @staticmethod
    def serialize_value(value):
        return value if isinstance(value, (str, int, float, bool, list, dict, type(None))) else str(value)


def _client():
    database = AsyncMongoMockClient()["match_seo_test"]

    async def seed():
        await database["players"].insert_one({"player_id": "P1", "first_name": "Ada", "last_name": "Obi", "club_id": "C1"})
        await database["clubs"].insert_one({"club_id": "C1", "club_name": "Test United", "state": "Lagos"})
        await database["live_matches"].insert_one({
            "match_id": "M1", "aliases": ["REQ-9"], "home_team": "Test United", "away_team": "Río Wanderers",
            "home_club_id": "C1", "score": {"home": 2, "away": 1}, "status": "finished", "match_date": "2026-12-20",
            "match_time": "16:00", "events": [{"key": "goals", "team": "home"}]})
        await database["matches"].insert_many([
            {"match_id": "M1", "home_team": "Test United", "away_team": "Río Wanderers", "match_date": "2026-12-20"},
            {"match_id": "M2", "home_team": "Test United", "away_team": "Abuja Stars", "match_date": "2099-01-05",
             "match_time": "15:00", "status": "scheduled", "home_club_id": "C1"},
            {"match_id": "M3", "home_team": "Gone FC", "away_team": "Abuja Stars", "match_date": "2099-01-06", "status": "cancelled"},
        ])

    asyncio.new_event_loop().run_until_complete(seed())
    site_pages.setup(ViteAssets(BACKEND / "static"), BACKEND / "templates")
    seo_routes.setup_dependencies(
        {"players_collection": database["players"], "clubs_collection": database["clubs"],
         "MongoSerializer": _Serializer, "logger": None},
        profile_page_path=BACKEND / "templates" / "player-profile.html", public_site_url=ORIGIN)
    seo_matches.setup({"database": database, "logger": None}, templates_dir=BACKEND / "templates")

    async def public_match(match_id, request=None, home="", away="", date=""):
        if match_id in ("M1", "REQ-9"):
            return dict(RESULT)
        raise HTTPException(status_code=404, detail="Match not found")

    async def public_matches(day=""):
        return []

    import routers
    stub = types.SimpleNamespace(public_match=public_match, public_matches=public_matches)
    _client.saved = (sys.modules.get("routers.live_match_service"), getattr(routers, "live_match_service", None))
    sys.modules["routers.live_match_service"] = stub
    routers.live_match_service = stub
    app = FastAPI()
    app.include_router(seo_matches.router)

    @app.get("/match-report")
    async def match_report(request: Request):
        return await seo_matches.match_report(request)

    @app.get("/livescore")
    async def livescore(request: Request):
        return await seo_matches.livescore_page(request)

    return TestClient(app, follow_redirects=False)


class MatchPages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import os
        os.environ["PUBLIC_SITE_URL"] = ORIGIN
        cls.client = _client()
        cls.path = "/matches/M1/test-united-vs-rio-wanderers-2026-12-20"

    @classmethod
    def tearDownClass(cls):
        import os
        os.environ.pop("PUBLIC_SITE_URL", None)
        import routers
        saved_module, saved_attribute = getattr(_client, "saved", (None, None))
        sys.modules.pop("routers.live_match_service", None)
        if saved_module is not None:
            sys.modules["routers.live_match_service"] = saved_module
        if saved_attribute is not None:
            routers.live_match_service = saved_attribute
        elif hasattr(routers, "live_match_service"):
            delattr(routers, "live_match_service")

    def test_a_match_has_one_readable_address(self):
        for other in ("/matches/M1", "/matches/M1/wrong-name", "/matches/REQ-9", "/matches/REQ-9/anything"):
            response = self.client.get(other)
            self.assertEqual(response.status_code, 308, other)
            self.assertEqual(response.headers["location"], self.path)

    def test_the_old_query_string_address_moves_to_the_match_address(self):
        response = self.client.get("/match-report?match_id=M1&home=x&away=y")
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response.headers["location"], self.path)

    def test_the_match_page_is_readable_without_scripts(self):
        response = self.client.get(self.path)
        self.assertEqual(response.status_code, 200)
        html = response.text
        self.assertIn("<title>Test United 2–1 Río Wanderers — Match Result | EnejiStats</title>", html)
        self.assertIn(f'<link rel="canonical" href="{ORIGIN}{self.path}"/>', html)
        self.assertIn('content="index,follow', html)
        markup = re.sub(r"<script\b.*?</script>", "", html, flags=re.S)      # the page script also builds a heading
        self.assertEqual(len(re.findall(r"<h1[ >]", markup)), 1)
        self.assertNotIn("__SSR__", html)
        for text in ("Ada Obi 12&#x27; (Test United)", "Ikeja Ground", "Lagos Cup", "Team statistics"):
            self.assertIn(text, html)
        # Internal links to the club and to the player in the lineup.
        self.assertIn('href="/clubs/C1/test-united"', html)
        self.assertIn('href="/players/P1/ada-obi"', html)

    def test_the_match_page_describes_the_event_to_search_engines(self):
        html = self.client.get(self.path).text
        blocks = [json.loads(block) for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html)]
        event = next(block for block in blocks if block.get("@type") == "SportsEvent")
        self.assertEqual(event["name"], "Test United vs Río Wanderers")
        self.assertEqual(event["startDate"], "2026-12-20T16:00:00+01:00")
        self.assertEqual(event["homeTeam"]["url"], f"{ORIGIN}/clubs/C1/test-united")
        self.assertEqual(event["url"], f"{ORIGIN}{self.path}")
        self.assertTrue(any(block.get("@type") == "BreadcrumbList" for block in blocks))

    def test_an_unknown_match_is_not_found(self):
        self.assertEqual(self.client.get("/matches/NOPE").status_code, 404)
        report = self.client.get("/match-report?match_id=NOPE")
        self.assertEqual(report.status_code, 200)
        self.assertIn("noindex", report.headers.get("x-robots-tag", ""))

    def test_every_match_is_listed_once_and_cancelled_ones_are_left_out(self):
        sitemap = self.client.get("/sitemap-matches.xml").text
        self.assertEqual(sitemap.count(f"<loc>{ORIGIN}{self.path}</loc>"), 1)      # tracked record replaces its fixture
        self.assertIn(f"<loc>{ORIGIN}/matches/M2/test-united-vs-abuja-stars-2099-01-05</loc>", sitemap)
        self.assertNotIn("M3", sitemap)
        directory = self.client.get("/matches")
        self.assertEqual(directory.status_code, 200)
        self.assertIn(f'href="{self.path}"', directory.text)
        self.assertIn("Test United 2–1 Río Wanderers", directory.text)
        self.assertEqual(self.client.get("/matches?page=1").status_code, 301)

    def test_livescore_lists_matches_in_its_first_response(self):
        response = self.client.get("/livescore")
        self.assertEqual(response.status_code, 200)
        html = response.text
        self.assertIn(f'href="{self.path}"', html)
        self.assertEqual(html.count('rel="canonical"'), 1)
        self.assertIn(f'<link rel="canonical" href="{ORIGIN}/livescore"/>', html)
        self.assertNotIn("__SSR__", html)

    def test_a_club_page_can_list_its_matches(self):
        rows = asyncio.new_event_loop().run_until_complete(seo_matches.club_matches("C1", "Test United"))
        self.assertEqual([row["match_id"] for row in rows], ["M2", "M1"])
        self.assertEqual(rows[1]["score"], "2–1")
# SECTION END: CONFIGURATION AND CONSTANTS (PART 2)


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

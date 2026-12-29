"""One address per public page (app/seo_canonical.py): no ".html" twins, no second host.

    cd backend && python3 -m unittest tests.test_canonical_addresses
"""

# ==============================================================================
# SECTION START: IMPORTS (PART 1)
# ==============================================================================
import os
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
from fastapi.responses import PlainTextResponse  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from core import seo_canonical  # noqa: E402
from services import site_pages  # noqa: E402


def _client(base_url="https://www.enejistats.test"):
    app = FastAPI()

    @app.get("/about")
    @app.get("/about.html")
    async def about():
        return PlainTextResponse(site_pages.absolute("/about"))

    @app.get("/api/thing.html")
    async def api():
        return PlainTextResponse("api")

    app.add_middleware(seo_canonical.CanonicalAddressMiddleware)
    return TestClient(app, base_url=base_url, follow_redirects=False)


class CanonicalAddressTest(unittest.TestCase):
    def setUp(self):
        os.environ.pop("PUBLIC_SITE_URL", None)

    def tearDown(self):
        os.environ.pop("PUBLIC_SITE_URL", None)

    def test_html_twin_redirects_permanently_and_keeps_the_query(self):
        response = _client().get("/about.html?ref=x")
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response.headers["location"], "/about?ref=x")

    def test_trailing_slash_and_old_names_redirect(self):
        client = _client()
        self.assertEqual(client.get("/about/").headers["location"], "/about")
        self.assertEqual(client.get("/index.html").headers["location"], "/")
        self.assertEqual(client.get("/privacy.html").headers["location"], "/privacy-terms")
        self.assertEqual(client.get("/terms").headers["location"], "/terms-privacy")

    def test_machine_addresses_are_left_alone(self):
        self.assertEqual(_client().get("/api/thing.html").status_code, 200)

    def test_canonical_origin_follows_the_visitors_address_when_none_is_set(self):
        self.assertEqual(_client().get("/about").text, "https://www.enejistats.test/about")

    def test_other_hosts_redirect_to_the_configured_origin(self):
        os.environ["PUBLIC_SITE_URL"] = "https://enejistats.test"
        response = _client().get("/about.html")
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response.headers["location"], "https://enejistats.test/about")
        self.assertEqual(_client("https://enejistats.test").get("/about").text, "https://enejistats.test/about")

    def test_built_pages_have_no_links_to_html_twins(self):
        import re
        pattern = re.compile(r'["\'`]/(about|browse|leaderboard|contact|pricing|register|login|competitions|cookies|privacy|terms)\.html')
        offenders = [str(path.relative_to(BACKEND)) for folder in ("frontend-src/site", "templates")
                     for path in (BACKEND / folder).rglob("*") if path.suffix in (".ts", ".html") and pattern.search(path.read_text(encoding="utf-8"))]
        self.assertEqual(offenders, [])
# SECTION END: IMPORTS (PART 2)


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

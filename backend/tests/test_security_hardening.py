"""Security rules added for production: sign-in attempt limit, cross-site request guard,
private player data, token signing key."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from core import login_guard  # noqa: E402
from core.middleware import CrossSiteRequestGuard, SecurityHeadersMiddleware  # noqa: E402
from routers import player_dashboard_routes as player  # noqa: E402


class SignInAttemptLimit(unittest.TestCase):
    def setUp(self):
        login_guard._failures.clear()

    def test_ten_wrong_passwords_block_that_email_from_that_address(self):
        for _ in range(login_guard.MAX_PER_ACCOUNT):
            login_guard.check("a@x.test", "1.1.1.1")
            login_guard.record_failure("a@x.test", "1.1.1.1")
        with self.assertRaises(HTTPException) as caught:
            login_guard.check("a@x.test", "1.1.1.1")
        self.assertEqual(caught.exception.status_code, 429)
        login_guard.check("b@x.test", "2.2.2.2")            # someone else is not affected

    def test_a_correct_sign_in_clears_the_count(self):
        for _ in range(login_guard.MAX_PER_ACCOUNT - 1):
            login_guard.record_failure("a@x.test", "1.1.1.1")
        login_guard.clear("a@x.test", "1.1.1.1")
        login_guard.record_failure("a@x.test", "1.1.1.1")
        login_guard.check("a@x.test", "1.1.1.1")

    def test_changing_address_does_not_give_unlimited_guesses(self):
        for index in range(login_guard.MAX_PER_EMAIL):
            login_guard.record_failure("a@x.test", f"10.0.0.{index}")
        with self.assertRaises(HTTPException):
            login_guard.check("a@x.test", "10.9.9.9")


def _app():
    app = FastAPI()

    @app.post("/api/thing")
    async def thing():
        return {"ok": True}

    @app.get("/api/thing")
    async def read_thing():
        return {"ok": True}

    app.add_middleware(CrossSiteRequestGuard, allowed_origins=["https://app.example.com"])
    app.add_middleware(SecurityHeadersMiddleware)
    return TestClient(app, base_url="https://enejistats.test")
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class CrossSiteRequests(unittest.TestCase):
    def setUp(self):
        self.client = _app()
        self.cookie = {"Cookie": "auth_token=abc"}

    def test_another_website_cannot_post_with_the_members_cookie(self):
        response = self.client.post("/api/thing", headers={**self.cookie, "Origin": "https://evil.example"})
        self.assertEqual(response.status_code, 403)

    def test_the_site_itself_and_configured_origins_can(self):
        for origin in ("https://enejistats.test", "https://app.example.com"):
            response = self.client.post("/api/thing", headers={**self.cookie, "Origin": origin})
            self.assertEqual(response.status_code, 200, origin)

    def test_requests_without_the_cookie_are_untouched(self):
        # payment gateway callbacks and token-only API clients
        self.assertEqual(self.client.post("/api/thing", headers={"Origin": "https://gateway.example"}).status_code, 200)
        self.assertEqual(self.client.post("/api/thing", headers=self.cookie).status_code, 200)

    def test_reading_is_never_blocked(self):
        response = self.client.get("/api/thing", headers={**self.cookie, "Origin": "https://evil.example"})
        self.assertEqual(response.status_code, 200)

    def test_security_headers_are_sent(self):
        response = self.client.get("/api/thing")
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertEqual(response.headers["x-frame-options"], "SAMEORIGIN")
        self.assertIn("max-age", response.headers["strict-transport-security"])


class PrivatePlayerData(unittest.TestCase):
    PLAYER = {"player_id": "ES-PP-00001", "user_id": "ES-PP-00001"}

    def _allowed(self, user, private):
        try:
            player._authorize_player_scope(user, "ES-PP-00001", self.PLAYER, private=private)
            return True
        except HTTPException as error:
            self.assertEqual(error.status_code, 403)
            return False

    def test_contact_details_and_wallet_are_for_the_player_and_staff_only(self):
        self.assertTrue(self._allowed({"role": "player", "player_id": "ES-PP-00001"}, True))
        self.assertTrue(self._allowed({"role": "admin"}, True))
        self.assertTrue(self._allowed({"role": "supervisor"}, True))
        for role in ("scout", "agent", "club", "dco", "content_manager", "communication_officer", "customer_care"):
            self.assertFalse(self._allowed({"role": role, "user_id": "X-1"}, True), role)
        self.assertFalse(self._allowed({"role": "player", "player_id": "ES-PP-00002"}, True))

    def test_profile_data_stays_readable_by_other_signed_in_roles(self):
        for role in ("scout", "agent", "club"):
            self.assertTrue(self._allowed({"role": role, "user_id": "X-1"}, False), role)
        self.assertFalse(self._allowed({"role": "player", "player_id": "ES-PP-00002"}, False))


class TokenSigningKey(unittest.TestCase):
    def test_the_published_default_key_is_never_used(self):
        from core import config
        self.assertNotEqual(config.SECRET_KEY, config.LEGACY_DEFAULT_SECRET_KEY)
        self.assertGreaterEqual(len(config.SECRET_KEY), 32)
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

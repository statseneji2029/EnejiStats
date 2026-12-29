"""Who is told when the database changes (core/realtime.py)."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from core import realtime  # noqa: E402


class FakeSockets:
    def __init__(self, rooms):
        self.active_connections = {room: [object()] for room in rooms}
        self.sent = []

    async def broadcast(self, message, room):
        self.sent.append((room, json.loads(message)))

    async def send_personal_message(self, message, socket):
        self.sent.append(("personal", json.loads(message)))


def _run(collection, doc, rooms, inserted=True, deleted=False):
    sockets = FakeSockets(rooms)
    realtime._ws, realtime._database = sockets, None
    realtime._pending.clear()
    realtime._last_sent.clear()
    asyncio.run(realtime.handle_change(collection, doc, inserted, deleted))
    return {room: {"topics": sorted(entry["topics"]), "collections": sorted(entry["collections"])}
            for room, entry in realtime._pending.items()}


class WhoIsTold(unittest.TestCase):
    ROOMS = ["user:ES-PP-00001", "user:ES-PC-00001", "user:SCT-ES-00001", "user:admin",
             "role:communication_officer", "role:customer_care", "public"]

    def test_every_account_a_document_names_is_told_and_nobody_else(self):
        pending = _run("agent_contracts", {"_id": "c1", "player_id": "ES-PP-00001", "agent_id": "AGT-ES-00009"}, self.ROOMS)
        self.assertIn("user:ES-PP-00001", pending)
        self.assertNotIn("user:ES-PC-00001", pending)
        self.assertNotIn("user:SCT-ES-00001", pending)
        self.assertNotIn("public", pending)                       # contracts are not a public list

    def test_accounts_inside_nested_lists_are_told(self):
        doc = {"_id": "s1", "club_id": "ES-PC-00001", "players": [{"player_id": "ES-PP-00001"}]}
        pending = _run("club_squads", doc, self.ROOMS)
        self.assertIn("user:ES-PC-00001", pending)
        self.assertIn("user:ES-PP-00001", pending)

    def test_staff_dashboards_hear_about_every_change(self):
        pending = _run("payment_intents", {"_id": "p1", "user_id": "ES-PP-00001"}, self.ROOMS)
        for room in ("user:admin", "role:communication_officer", "role:customer_care"):
            self.assertEqual(pending[room]["collections"], ["payment_intents"])

    def test_public_pages_only_hear_about_public_lists(self):
        self.assertIn("public", _run("competitions", {"_id": "k1"}, self.ROOMS))
        self.assertNotIn("public", _run("support_tickets", {"_id": "t1", "user_id": "ES-PP-00001"}, self.ROOMS))
        self.assertNotIn("public", _run("transactions", {"_id": "x1", "player_id": "ES-PP-00001"}, self.ROOMS))

    def test_a_deletion_reaches_staff_and_public_pages(self):
        pending = _run("competitions", {}, self.ROOMS, inserted=False, deleted=True)
        self.assertIn("user:admin", pending)
        self.assertIn("public", pending)

    def test_housekeeping_and_live_tracking_do_not_reload_dashboards(self):
        self.assertEqual(_run("counters", {"_id": "player"}, self.ROOMS), {})
        self.assertEqual(_run("registration_otps", {"_id": "o1", "email": "a@x.test"}, self.ROOMS), {})
        # heartbeats written every few seconds while a match is tracked
        self.assertNotIn("user:admin", _run("stat_draft_events", {"_id": "e1", "player_id": "ES-PP-00001"}, self.ROOMS))

    def test_a_new_notification_is_pushed_to_its_recipient_only(self):
        sockets = FakeSockets(self.ROOMS)
        realtime._ws = sockets
        realtime._pending.clear()
        asyncio.run(realtime.handle_change("notifications", {"_id": "n1", "user_id": "ES-PP-00001", "title": "Hello"}, True))
        self.assertEqual([m["type"] for room, m in sockets.sent], ["notification"])
        self.assertIn("user:ES-PP-00001", realtime._pending)
        self.assertNotIn("user:ES-PC-00001", realtime._pending)

    def test_a_sync_message_never_carries_data(self):
        sockets = FakeSockets(["user:ES-PP-00001"])
        realtime._ws = sockets
        realtime._pending.clear()
        realtime._last_sent.clear()

        async def scenario():
            await realtime.handle_change("transactions", {"_id": "x1", "player_id": "ES-PP-00001", "amount": 5000}, True)
            task = asyncio.create_task(realtime._flush_loop())
            await asyncio.sleep(realtime.FLUSH_SECONDS + 0.3)
            task.cancel()

        asyncio.run(scenario())
        self.assertEqual(sockets.sent, [("user:ES-PP-00001", {"type": "sync", "topics": [], "collections": ["transactions"]})])
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

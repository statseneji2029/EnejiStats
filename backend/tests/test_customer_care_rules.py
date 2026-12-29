"""Rules of the Customer Care desk and of the rich-text cleaner used by the Communications dashboard.

Run from backend/:  python -m unittest discover -s tests
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from routers import customer_care as cc  # noqa: E402
from routers import communications_officer as co  # noqa: E402

NOW = datetime(2026, 12, 28, 9, 0, tzinfo=timezone.utc)
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class TicketStates(unittest.TestCase):
    def test_a_new_ticket_is_waiting(self):
        self.assertEqual(cc.ticket_state({"status": "open"}), "waiting")
        self.assertEqual(cc.ticket_state({}), "waiting")
        self.assertEqual(cc.ticket_state({"status": "Unresolved"}), "waiting")

    def test_in_progress_without_an_agent_is_still_waiting(self):
        self.assertEqual(cc.ticket_state({"status": "in_progress"}), "waiting")

    def test_a_taken_ticket_is_active(self):
        self.assertEqual(cc.ticket_state({"status": "in_progress", "assigned_agent_id": "ES-CCA-1"}), "active")

    def test_closed_and_escalated_tickets(self):
        self.assertEqual(cc.ticket_state({"status": "Resolved"}), "resolved")
        self.assertEqual(cc.ticket_state({"status": "closed"}), "resolved")
        self.assertEqual(cc.ticket_state({"status": "escalated", "assigned_agent_id": "ES-CCA-1"}), "escalated")


class Ownership(unittest.TestCase):
    def test_only_the_assigned_agent_owns_a_ticket(self):
        ticket = {"assigned_agent_id": "ES-CCA-1"}
        self.assertTrue(cc.is_assigned_to(ticket, ["ES-CCA-1", "abc"]))
        self.assertFalse(cc.is_assigned_to(ticket, ["ES-CCA-2"]))
        self.assertFalse(cc.is_assigned_to({}, ["ES-CCA-1"]))


class Closing(unittest.TestCase):
    def test_closing_needs_an_outcome_and_notes(self):
        for outcome, notes in (("", "Password was reset for the customer."), ("deleted", "Password was reset."), ("resolved", "ok"), ("escalated", "         ")):
            with self.assertRaises(ValueError):
                cc.validate_closing(outcome, notes)

    def test_a_valid_closing_is_accepted(self):
        self.assertEqual(cc.validate_closing(" Resolved ", "  Password was reset.  "), ("resolved", "Password was reset."))
        self.assertEqual(cc.validate_closing("escalated", "Refund needs admin approval.")[0], "escalated")


class Messages(unittest.TestCase):
    def test_empty_and_oversized_messages_are_refused(self):
        for value in ("", "   \n ", None, "x" * (cc.MAX_MESSAGE_CHARS + 1)):
            with self.assertRaises(ValueError):
                cc.clean_message(value)

    def test_a_message_is_trimmed(self):
        self.assertEqual(cc.clean_message("  Hello\r\nthere  "), "Hello\nthere")


class HandlingTime(unittest.TestCase):
    def test_duration_text(self):
        self.assertEqual(cc.duration_text(NOW, NOW + timedelta(minutes=12)), "12m")
        self.assertEqual(cc.duration_text(NOW, NOW + timedelta(hours=1, minutes=5)), "1h 05m")
        self.assertEqual(cc.duration_text(NOW, NOW + timedelta(seconds=20)), "1m")
        self.assertEqual(cc.duration_text(NOW, NOW), "")
        self.assertEqual(cc.duration_text(None, NOW), "")

    def test_naive_and_aware_times_can_be_mixed(self):
        self.assertEqual(cc.duration_text(NOW.replace(tzinfo=None), NOW + timedelta(minutes=30)), "30m")


class RichTextCleaner(unittest.TestCase):
    def test_scripts_and_event_handlers_are_removed(self):
        cleaned = co.sanitize_rich_text('<p onclick="x()">Hi <b>there</b><script>alert(1)</script></p>')
        self.assertEqual(cleaned, "<p>Hi <b>there</b></p>")

    def test_dangerous_links_lose_their_address(self):
        cleaned = co.sanitize_rich_text('<a href="javascript:alert(1)">x</a><a href="https://enejistats.com">ok</a>')
        self.assertNotIn("javascript", cleaned)
        self.assertIn('href="https://enejistats.com"', cleaned)
        self.assertIn('rel="noopener noreferrer"', cleaned)

    def test_images_keep_only_safe_sources(self):
        cleaned = co.sanitize_rich_text('<img src="x" onerror="alert(1)"><img src="/static/images/a.png" alt="a">')
        self.assertEqual(cleaned, '<img src="/static/images/a.png" alt="a" loading="lazy">')

    def test_frames_and_their_content_are_dropped(self):
        self.assertEqual(co.sanitize_rich_text("<iframe src='//evil'>inside</iframe>after"), "after")

    def test_plain_text_is_escaped(self):
        self.assertEqual(co.sanitize_rich_text("5 < 6 & 7"), "5 &lt; 6 &amp; 7")

    def test_structured_sections_lose_markup(self):
        self.assertEqual(co._sanitize_json_strings([{"title": "<b>Precision</b>", "points": ["<i>a</i>"]}]), [{"title": "Precision", "points": ["a"]}])
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

"""
Match request club cards: a club's home ground never carries GPS coordinates,
and every filterable metric is reported under one predictable name.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app"))

from routers import club_dashboard_routes as club  # noqa: E402
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class _Venues:
    def __init__(self, rows):
        self.rows = rows

    async def find_one(self, query):
        wanted = {v for clause in query["$or"] for v in clause.values()}
        return next((r for r in self.rows if r.get("venue_id") in wanted), None)


class HomeVenueTests(unittest.TestCase):
    def setUp(self):
        self._saved = club.venues_collection
        club.venues_collection = _Venues([{
            "venue_id": "VEN-1", "venue_name": "City Arena", "full_address": "1 Arena Road", "country": "Nigeria",
            "country_code": "ng", "state": "Lagos", "lga": "Ikeja", "city": "Ikeja", "venue_type": "Stadium",
            "capacity": 12000, "gps_lat": 6.6, "gps_lng": 3.3,
        }])

    def tearDown(self):
        club.venues_collection = self._saved

    def test_registered_ground_fills_location_without_gps(self):
        venue = asyncio.run(club._club_home_venue({"primary_ground_id": "VEN-1", "stadium": "Old name",
                                                  "stadium_gps_lat": "6.5", "stadium_gps_lng": "3.3"}))
        self.assertTrue(venue["venue_registered"])
        self.assertEqual(venue["venue_id"], "VEN-1")
        self.assertEqual(venue["venue_name"], "City Arena")
        self.assertEqual((venue["venue_city"], venue["venue_lga"], venue["venue_state"], venue["venue_country"]),
                         ("Ikeja", "Ikeja", "Lagos", "Nigeria"))
        self.assertEqual(venue["venue_capacity"], 12000)
        self.assertFalse([key for key in venue if "gps" in key or "lat" in key or "lng" in key])

    def test_unregistered_ground_uses_what_the_club_typed_and_is_not_locked(self):
        venue = asyncio.run(club._club_home_venue({"stadium": "Community Field", "stadium_address": "2 Field Lane",
                                                  "country": "Ghana", "state": "Greater Accra", "city": "Accra"}))
        self.assertFalse(venue["venue_registered"])
        self.assertEqual(venue["venue_id"], "")
        self.assertEqual(venue["venue_name"], "Community Field")
        self.assertEqual(venue["venue_detailed_address"], "2 Field Lane")
        self.assertEqual(venue["venue_country"], "Ghana")


class CardMetricsTests(unittest.TestCase):
    def test_every_filter_metric_is_reported_whatever_the_stored_name(self):
        metrics = club._club_search_metrics({"avg_possession": 58, "goals_for": 1.8, "goals_against": 0.9,
                                             "successful_short_passes": 310, "wins": 10, "matchesPlayed": 16})
        self.assertEqual(set(club._CLUB_SEARCH_METRIC_ALIASES) | {"matches_played", "wins"}, set(metrics))
        self.assertEqual(metrics["possession"], 58)
        self.assertEqual(metrics["goals_scored"], 1.8)
        self.assertEqual(metrics["goals_conceded"], 0.9)
        self.assertEqual(metrics["short_passes"], 310)
        self.assertEqual(metrics["win_rate"], 62.5)
        self.assertEqual(metrics["matches_played"], 16)
        self.assertIsNone(metrics["long_passes"])

    def test_public_card_has_no_contact_details(self):
        card = club._club_public_card({"club_id": "C1", "club_name": "A", "phone": "0801", "email": "a@b.c", "logo": "x.png"})
        self.assertEqual(card["photo_url"], "x.png")
        self.assertFalse({"phone", "email", "contact_phone"} & set(card))
# SECTION END: MODELS AND CLASSES


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    unittest.main()
# SECTION END: ENTRY POINT

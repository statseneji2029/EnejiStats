# Content Manager Dashboard rebuild

URL unchanged: `/content-manager-dashboard`. All API paths stay under `/api/content-manager/*`.

## What changed
- `backend/frontend-src/dashboards/content-manager/` — new self-contained Preact + TypeScript dashboard
  (no shared frontend folders, no demo data). Tabs: Overview, My Players, Find Players, Match Centre
  (Player request, Club request, Linked matches, Request history), Agreements, Social Studio, Notifications.
- `backend/templates/content-manager-dashboard.html` — thin shell; assets come from the Vite manifest.
- `backend/vite.config.ts` — `content-manager` entry added.
- `backend/app/content_manager_dashboard_routes.py` — rewritten. Player and club requests are no longer a
  separate copy of the rules: they call the same functions the player and club dashboards call.
- `backend/app/player_dashboard_routes.py`, `club_dashboard_routes.py` — submit / cancel / matchday /
  quote logic extracted into shared functions (`submit_player_stats_request`, `cancel_player_stats_request`,
  `player_matchday_selections`, `submit_club_stats_request`, `cancel_club_stats_request_for`,
  `club_stats_request_matches`, `club_tracking_quote`). Route behaviour for players and clubs is unchanged,
  except that a duplicate request is now reported as a duplicate even when the wallet is also short.
- `backend/app/main.py` — serves the new shell; drops the legacy unique index
  `unique_match_request` (player_id, home_team, away_team, match_date) on `stats_requests` and ensures the
  `claim_keys` index instead. The old index kept blocking a player whose request had been cancelled and made
  two clubs' requests for one fixture collide.
- `backend/tests/test_content_manager_stats_alignment.py` — new tests.

## Rules now shared by all three dashboards
- One canonical match id (`MAT-…`) per fixture, from `stats_request_alignment.canonical_match_id`.
- One active request per (match, player) and per (match, club); a second attempt from any dashboard gets 409
  with the existing reference.
- Player window 24 h → 3 h before kickoff; club window 48 h → 6 h.
- Player requests are paid from the player's wallet at the player's category rate; club requests from the
  club's wallet at the club's category rate. The manager never pays.
- A content manager may request club stats (team or players) only for registered clubs with an active agreement with them.

## Build
```
cd backend
npm install
node build-dashboards.mjs content-manager     # or: npm run build
python -m pytest tests -q
```
The built files are already included in `backend/static/dist`.

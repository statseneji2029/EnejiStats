# 2026-12-29 — Club Match Centre crash, and a full crash sweep of every dashboard

**Club dashboard → Match Centre would not open.** `tabs/matchcentre/MatchRequests.tsx` — the "Find Clubs" section
(`FindClubs`) read `levelNames` for its Category list, but that value was only loaded in a different component
(`MatchRequestsTab`). Opening the tab threw `ReferenceError: levelNames is not defined`, which blanked the whole
Match Centre (all four sections live on one tab). `FindClubs` now loads the club category names itself. Also removed
an import of `now` from `./logic`, which that file does not export.

**How the rest was checked.** The files marked `@ts-nocheck` are skipped by the type checker, which is why this was
never caught at build time. All 51 of them were checked with that switch removed, looking for names that do not
exist, and every tab and inner section of all ten dashboards (player, club, agent, scout, DCO, supervisor, content
manager, admin, communications officer, customer care) plus the 19 public pages were opened in a real browser against
a local copy of the site, watching for script errors and server errors. No other crash was found. Two further
mistakes of the same kind were fixed:

- `site/pages/competitions/competitions.page.ts` — the payment step of a competition booking used two components,
  `BankTransferWizard` and `CompletionPanel`, that were never written (the older ABU copy has the same gap), so
  "Continue to Payment" showed nothing. Both now exist and use the existing endpoints only:
  `POST /api/public/competitions/{id}/payment/intent`, `/payment/receipt` and `/complete-registration`.
- `site/pages/browse/browse.page.ts` — `useMemo` was used without being taken from the hooks import (in a location
  picker that is not currently shown); added so it cannot crash if that picker is used.

Rebuilt bundles: `club`, `site`.

---

# Payments: OPay aligned, unfinished payments can be continued or cancelled, abandoned intents age out; one privacy rule for every dashboard

## OPay Checkout (compared file by file with the earlier player and club dashboards)
The OPay code of the earlier project (`pricing_module.py`, the payment wizard, the admin gateway settings, the pricing
page, `payment-center.html`) was compared with this project line by line: the routes, the request signing
(HMAC-SHA512 over the key-sorted body), the callback signature (HMAC-SHA3-512) and the amount/currency/reference checks
were already identical. What was wrong around it has been corrected:

- **Country sent to OPay**: the customer's own country was sent with a naira amount, so a customer registered outside
  Nigeria could not open a checkout. The merchant country is sent (`NG`; `OPAY_COUNTRY` or `opay.country` to change it)
  and stored on the intent for the status query.
- **Paid intents were being deleted**: `payment_intents` had a database TTL on `expires_at`. It removed an OPay intent
  30 minutes after it was created — approved ones included, and a late OPay callback then answered "unknown reference" —
  and removed a bank transfer after 48 hours **even when its receipt was waiting for review**. The TTL index is dropped at
  start-up; `app/payment_lifecycle.py` now decides what is removed (below).
- **Flutterwave payments were labelled "OPay"** in the wallet ledger and in errors; the real gateway name is used.
- **Flutterwave checkout logo** pointed at a file that does not exist (`/logo.png`); it uses the brand image.
- **A gateway payment told the customer nothing**: a "Payment Confirmed" notification is written once on settlement.
- **Returning from a cancelled checkout** (`/payment-center?…&cancelled=1`) left the intent open with no way to act on
  it. The page now offers **Continue payment** and **Cancel payment completely**.
- Verifying an already-settled payment three times still credits once (covered by a test).

## Unfinished payments: always visible, always actionable
What was wrong: closing the payment window after the bank details were shown (or leaving OPay/Flutterwave) left a
"pending" intent behind. It stayed on the administrators' register, the customer could do nothing about it, and
opening the window again created another one.

- `GET /api/payment/intents/open` — the caller's payments in progress, each with `can_resume` / `can_cancel`.
- `POST /api/payment/intents/{reference}/resume` — bank transfer: back to the same reference and bank details;
  gateway: back to the checkout page while it is open, otherwise a fresh checkout for the same item.
- `POST /api/payment/intents/{reference}/cancel` — removes the intent, its unsettled history rows and **every
  notification that points at it, for the customer and for the administrators**. Refused once a receipt is uploaded
  (it is under review) and refused if the gateway reports the payment as paid — it is credited instead.
- **Payments in progress** panel (`components/PendingPayments.tsx`, one copy per dashboard, nothing shared): Player and
  Club → Tokens and Notifications; Agent and Scout → Subscription and Notifications; Data officer → Finance → Tokens
  ("Purchases in progress"). Buttons: *Continue & upload receipt* / *Continue payment*, *Cancel payment* (asks once).
- **Payment window**: closing it mid-payment asks *Continue payment / Finish later / Cancel payment*. Asking for the
  same item again continues the open payment instead of creating a second intent.
- A "Payment not completed" notification is written when a payment starts and removed when it is completed,
  cancelled or aged out.
- **Data officer purchases** were stored without the owner, payment type, method or `tx_ref`, and with the receipt as
  `proof_url` on a record still marked "pending": an administrator could never approve them. They are now written like
  every other intent (`pending_review` + `receipt_url`), and older records are corrected on the first ageing pass.

## Smart ageing (`app/payment_lifecycle.py`)
- An intent still waiting for the customer is withdrawn automatically when its window closes:
  gateway checkouts after `PAYMENT_GATEWAY_INTENT_TTL_MINUTES` (60), bank transfers after
  `PAYMENT_BANK_INTENT_TTL_HOURS` (48). **An intent with an uploaded receipt is never withdrawn**, nor is a settled,
  rejected or processing one.
- Bank-transfer customers are reminded once, `PAYMENT_BANK_REMINDER_HOURS` (12) before the window closes.
- Before a gateway intent is discarded the gateway is asked one last time; a paid one is settled, and if the gateway
  cannot be reached the intent is kept for up to 24 more hours.
- A background task runs every `PAYMENT_AGEING_INTERVAL_MINUTES` (10); the admin register and each customer's own list
  also run it before they are read, so the admin dashboard never lists an abandoned intent.
- Each withdrawal leaves one line in `payment_intent_archive` (not shown on any dashboard). If a gateway payment
  completes after the withdrawal, the intent is restored from it and credited.
- Admin → Finance → Payments: an awaiting card says when it is removed automatically; gateway intents read
  "Checkout not completed"; officer receipts show and can be decided.

## One privacy rule (`app/privacy.py`)
What was wrong: with "Show Date of Birth" off, the scout dashboard hid the age (in the browser only — the server still
sent the date of birth), the agent dashboard showed the date of birth and the age, the public player card and profile
header showed the age, the content-manager discovery showed both, and the club squad used a different default.

- `privacy.protect_player()` is applied on the server wherever a player's record leaves for someone else: scout
  (list, search, profile, watchlist, report snapshots), agent (roster, free agents, discovery), club squad, content
  manager discovery, public cards (browse, leaderboard, club squad) and the public profile, search-engine payload.
- Hidden means: no date of birth and no exact age anywhere; only the age range (e.g. "18–20") and `dob_visible: false`.
  A record that never stored the choice counts as hidden, exactly as the player's own toggle shows it.
- An age search (scout, agent, content manager) only matches players who show their date of birth, so narrowing the
  range cannot reveal a hidden age.
- `contact_visible: false` removes phone, WhatsApp, e-mail and address from the same responses.
- The player's own dashboard, administrators and match officials are unaffected. Roster profiles an agent typed in
  (no account behind them) keep the date of birth the agent entered.

**Tests** — `backend/tests/test_payment_lifecycle.py` (stages, continue, cancel, ownership, receipt exemption, ageing,
reminder, OPay checkout against a stand-in for OPay's API, credit-once, late payment after cancelling) and
`backend/tests/test_privacy_rules.py`. `cd backend && python3 -m unittest discover -s tests` → 200 tests pass.

Files: `backend/app/{payment_lifecycle.py (new), privacy.py (new), pricing_module.py, main.py, admin_dashboard_routes.py,
dco_dashboard_routes.py, scout_dashboard_routes.py, agent_dashboard_routes.py, agent_discovery_routes.py,
club_dashboard_routes.py, content_manager_dashboard_routes.py, visitor_public_routes.py, seo_routes.py}`,
`backend/templates/payment-center.html`, the dashboards under `backend/frontend-src/dashboards/{player, club, agent,
scout, dco, admin, content-manager}`, `backend/frontend-src/site/pages/{browse, player-profile}`, rebuilt
`backend/static/dist`. No new package and no new required setting.

---

# Search engines, time-limit alerts, account deletion for every registered role, light and dark themes

## Search engines: players, clubs and matches found by name
What was wrong: Livescore and the match report were filled in only by a script, so the server sent search
engines an empty page, and a match was addressed by a query string (`/match-report?match_id=…`). The player page
script also replaced the title, description and canonical address after loading, and descriptions were cut
in the middle of a word.

- **Every match has its own page**: `/matches/<match id>/<home>-vs-<away>-<date>` (`app/seo_matches.py`). The score,
  scorers, lineups (linked to player profiles), team statistics and previous meetings are in the first response,
  with `SportsEvent` structured data. `/match-report?match_id=…` and `/matches/<id>` move there permanently.
- **`/matches`**: every fixture and result, paginated. **`/sitemap-matches.xml`** lists them and is in `/sitemap.xml`.
- **`/livescore`** now carries today's matches and the latest results in the first response, with a canonical tag.
  Its cards link to the match pages.
- **Player pages**: title `Name — Position, Club | EnejiStats`; a description made of whole sentences; tracked
  totals, recent matches (linked) and teammates (linked) in the first response; `ProfilePage` + `Person` data with
  given/family name, nationality, club, height, weight and the other spellings of the name.
- **Club pages**: title `Club — Squad, Fixtures & Stats, State | EnejiStats`; nickname and full name as
  "also known as"; fixtures and results linked to the match pages.
- The page scripts no longer rewrite the title, description or canonical address.
- **IndexNow** (`app/seo_indexnow.py`): Bing and Yandex are told about new and changed player, club and match pages
  every 30 minutes; the first run sends every public page once. The key file is served at `/indexnow-key.txt`.
  Nothing has to be configured. Admin: `GET /api/admin/seo/indexnow` (last result), `POST` (send everything again).
  Google does not use IndexNow; it reads `/sitemap.xml`.
- After deploying: resubmit `/sitemap.xml` in Google Search Console, Bing Webmaster Tools and Yandex Webmaster.
  New pages appear in results after the search engines have crawled them, which they decide.
- Settings (all optional): `PUBLIC_SITE_URL`, `INDEXNOW_KEY`, `INDEXNOW_ENABLED=false`.
- Before going live with real users set `SEED_DEMO_DATA=false`: the demo players and clubs are public pages and are
  being indexed, and the demo staff accounts use passwords that are written in `app/seed/runner.py`.

## Time limits: countdowns on the cards and warnings ahead of time
Each dashboard has its own `components/Countdown.tsx`, `components/DeadlineCenter.tsx` and `lib/deadlines.ts`.
- A stopwatch chip in the header counts down to the nearest limit and lists every open one, soonest first.
- A warning is shown 24 h, 6 h, 3 h, 1 h, 30 min, 15 min, 5 min and 1 min before a limit, and when the time is up
  (once per visit for each step).
- Countdown chips on the cards turn amber within 24 hours, orange within the hour and red in the last 15 minutes.

| Dashboard | What is counted down |
| --- | --- |
| Player | Stats request with no officer yet (cancelled and refunded at kick-off), request window of a fixture, competition registration, agent and content-manager agreements ending |
| Club | The same for club requests, the request window (48 h to 6 h before kick-off), matchday lineup (until kick-off), competition registration |
| Content Manager | Player and club request windows, requests with no officer, agreements ending |
| Data Collection Officer | Answer an assignment before kick-off, tracking opens (30 min before), submit before the window closes (5 h after) |
| Supervisor | Matches with requests that still need an officer |
| Admin | Paid stats requests with no officer (grouped by match), payment requests about to expire |
| Agent, Scout | Free trial or subscription ending |
| Communications Officer | Competition registration deadlines |

Customer Care has no time-limited work, so it has no chip.

## Account deletion for every role that can register
- New: `app/account_deletion_routes.py` — `GET | POST | DELETE /api/account/deletion` for the signed-in account.
  Scout, agent, data collection officer and supervisor dashboards use it (Account › Security › Danger Zone);
  player and club keep their existing routes. All follow `app/account_deletion.py`.
- Staff accounts (admin, sub-admin, communications officer, customer care, content manager) are refused with 403.
- Requests from every role arrive in Admin › Users › Deletion requests, labelled with the role.

## Light and dark theme on all ten dashboards
- A sun/moon button in every dashboard header. The choice is kept on the device and applied before the page paints.
- `tools/build-dark-themes.mjs` writes `styles/theme-dark.css` for each dashboard from that dashboard's own styles;
  `npm run build` runs it first. Hand corrections go in `styles/theme-dark.extra.css` of the dashboard.
- Light is the default.

## Checked
- Every dashboard has Logout in the header and in the side menu, and Sign out on its blocking error screen.
- `python -m unittest discover -s tests` (168 tests): new `tests/test_match_pages.py`, new role rules in
  `tests/test_account_deletion_rules.py`.
- `npm run build` (type-check and all eleven bundles).

---

# One address per page, performance score rule, competitions and levels catalogue

## Search engines: "alternate version of a canonical page"
Cause: every public page answered on two addresses (`/about` and `/about.html`) and the pages linked to the
`.html` one (about 400 links), while the canonical tag named the other; and the canonical tag named
`enejistats.onrender.com` whatever domain the visitor was on.
- `app/seo_canonical.py` (new): `.html` twins, trailing slashes and old names (`/privacy.html`, `/terms`, `/index.html`)
  answer with a permanent redirect to the one address. API, static files and uploads are untouched.
- Every internal link in `frontend-src/site`, `templates/` and the dashboards now points at the clean address;
  profile share links use `/players/<id>` and `/clubs/<id>`.
- Canonical, Open Graph, sitemap and robots addresses use `PUBLIC_SITE_URL`; when it is not set they use the
  address the visitor is on. `/players?page=1` redirects to `/players`.
- **Set `PUBLIC_SITE_URL`** on the host (e.g. `https://yourdomain.com`): requests on any other host (the
  `onrender.com` address, `www.` or the bare domain) are then redirected to it. `CANONICAL_HOST_REDIRECT=false` turns that off.
- After deploying, resubmit `/sitemap.xml` in Bing Webmaster Tools and Google Search Console.

## Performance score
- `app/performance_engine.py` (new) holds the formula: position weights, success-rate components (passing, duels,
  dribbles, shooting, shot-stopping) once there are enough attempts, diminishing returns on volume, minutes played,
  a bounded 0–10 scale with 6.0 as neutral. The old formula multiplied the score by 90 when minutes were missing.
- A match's performance score is published only when at least 11 players of each team (22 in total) were tracked
  in approved submissions. Otherwise player cards, club cards, content-manager reports and the scout's season score
  carry no score for that match and say why. A club's match score is the average of its participating players.
- Change the rule in `performance_engine.MIN_TRACKED_PER_TEAM`.

## Competitions and levels
- `app/catalogue_routes.py` (new): both lists have a canonical key and ID per entry (`CMP-…`, `LVL-…`). An existing
  name is refused; a similar name must be confirmed. Existing competitions get their ID at start-up; older duplicates
  are kept for their registrations and hidden from the lists.
- Competitions are registered by the Communications Officer (while registering a competition) or the admin
  (Settings › Competitions). Levels are created by the admin (Settings › Levels); the six existing levels are loaded
  into the catalogue on first start. Each level names the pricing tier it is charged at.
- Only the admin can delete. `DELETE /api/co/competitions/{id}` now answers 403 and the button is gone.
- Every competition and level field is a search over the catalogue (`components/CataloguePicker.tsx`, one copy per
  dashboard): admin match form, supervisor assignment, player and content-manager stats requests, officer
  registration, public registration, scout / content-manager / agent / club level filters.
- Matches and stats requests accept only a registered competition (or none) and store `competition_id`;
  registration accepts only a catalogue level and stores `level_id`.

## Tests
`python -m unittest discover -s tests` from `backend/`: `test_canonical_addresses`, `test_performance_rules`,
`test_catalogue_rules` added.

---

# Supervisor-given stats, club agreements, DCO account, Livescore link

- **Supervisor-given stats** (`app/supervisor_stats_grants.py`): a supervisor assigns one player per match who has no
  stats request, heatmap on or off. The stats stay hidden from every screen until the player's level price is deducted.
  A player with an outstanding one cannot be given another. Tokens are taken automatically once the balance is enough;
  set `SUPERVISOR_STATS_AUTO_CHARGE=false` to make the player confirm in the pop-up instead.
- **Club agreements** (`app/club_agreement_routes.py`): a content manager requests stats for clubs with an active agreement;
  the club accepts under Account > Content Manager and its wallet pays.
- **DCO Account tab**: profile, bank account, password, subscription, as on the supervisor dashboard.
- **Livescore** is linked from every public page. Locked player stats never appear in its events.
- Tests: `MONGO_TEST_URI=mongodb://localhost:27017 python -m unittest discover -s tests` (from `backend/`).

# Supervisor dashboard rebuild and officer–supervisor–admin alignment

## Supervisor dashboard
Source: `backend/frontend-src/dashboards/supervisor/` · shell: `backend/templates/supervisor-dashboard.html` ·
build: `npm run build` (or `node build-dashboards.mjs supervisor`). Same URL (`/supervisor-dashboard`); old
tab addresses redirect. The old static pages (`static/supervisor-dashboard/`) are removed.

The previous 21 screens are now 8 tabs: Overview, Live Monitoring, Matches & Assignments, My Officers,
Review, Earnings, Messages (notifications, officer chat, support), Account (profile, bank, password,
subscription).

## Server
New: `app/supervisor_ops.py` (presence, control room, matches, assigning), `app/realtime.py` (WebSocket
"reload this" signals from database changes), `app/pay_rules.py` (one pay calculation for officers and
supervisors). Rewritten: `app/supervisor_dashboard_routes.py`.

Faults fixed:
- Only one officer could ever show as online (presence records collided on a unique index).
- The officer dashboard never sent an online signal; team tracking never sent its location.
- Supervisor assignments did not reach the officer.
- Approved money could be requested twice; supervisor pay ignored the admin's rates; a decided payout could be flipped.
- Supervisors could write match data on an officer's behalf.
- Admin, player and club had no live alerts; admin had no place to read notifications.
- Pop-up windows on admin, club and officer dashboards opened underneath the side menu.

## Rules in use (change in `app/pay_rules.py` / `app/supervisor_ops.py`)
- Pay is per approved player (`PAY_PER_PLAYER = True`); a whole-match record is one unit.
- Supervisors can assign an individual player only when that player has a paid statistics request waiting for an officer.
- Pay is counted per player: one submission covering three players pays three times the rate.
- Team limit 11 officers; 8 active officers per match; 3 players per officer per match; no two matches
  within 3 h 30 min.
- Online = signal in the last 75 seconds.

## Deployment notes
- Live updates use MongoDB change streams on a replica set (Atlas qualifies) and fall back to polling.
- Officers must allow location on their device for the venue check.

---

# Fix notes — DCO dashboard, Livescore and Match Report rebuild

## DCO dashboard (rebuilt in the same pattern as the Player, Club and Admin dashboards)
Source: backend/frontend-src/dashboards/dco/ · built to backend/static/dist/dashboards/dco/ ·
shell: backend/templates/dco-dashboard.html. Tabs: Overview, Assignments, Stats Tracker,
Registration, Finance & Activity, Notifications, Support.

- Assignments: every card (player and club) fills Match, Player/Club, Venue and Request fields
  from the request, the match, the venue and the player/club record. Cards are grouped by fixture.
  Accept / Decline notify the requester and admin. "Matchday lineups" shows both clubs' sheets.
- Stats Tracker: accepted work mounts in the tracker. A club assignment opens the club tracker;
  up to three players of one fixture open together in the player tracker. An open match survives
  a page reload, a lost connection and a closed tab (local copy + server draft).
- Club tracker and lineups: the submitted lineups of both clubs load into the tracker.
  Goal, Assist, Card and Substitution ask for the player (from the players on the field /
  on the bench); every other button only asks for the team. A side with no lineup can still be
  tracked by team. A second yellow sends the player off; a substituted or sent-off player can no
  longer be picked.
- No duplicates: the score is counted only from Goal events, each event has one id, and every
  team counter is the count of its events — so a counter can never drift from the players' sum.
  A retried save or submit is recognised and not stored twice.
- Final whistle: the result is written to the match, every stats request and assignment of that
  match, the club stats, and each lineup player who played gets goals, assists, cards and minutes
  once. A player who was also tracked individually keeps the individual record (no double credit).
- Notifications: DCO, player, club, admin and supervisor are notified on assignment, accept,
  decline, kickoff, full time, submission and "could not track"; each event notifies a person once.
- Finance & Activity, Registration (player, club, venue, bio) and Support are native tabs.

## Livescore and Match Report (backend/templates, next to about.html)
- Both pages were rewritten on one public feed: GET /api/public/live/matches,
  GET /api/public/live/matches/{match_id} and the WebSocket /ws/live.
- Livescore: fixtures, live matches and results by date, with filters and search. Scores, the
  running minute, red cards and full time update without reloading.
- Match Report: scoreboard, scorers, timeline (goals with assists, cards, substitutions),
  team statistics, both lineups with live marks, and a player table — all from tracked data.
- If the live connection drops, both pages reconnect and fall back to refreshing by themselves.
- Shared files: backend/static/css/live-pages.css, backend/static/js/live-common.js.

## Server (backend/app)
- live_match_service.py (new): live match state, public feed, WebSocket, tracking context,
  lineup validation, final-whistle propagation and notifications.
- stats_tracker_routes.py: roster validation and final submission go through the live service;
  assignment list returns every field the cards show.
- dco_dashboard_routes.py: earnings and submissions read both the current and the older records.
- auth.py: venue registration stores GPS coordinates and city.
- main.py: mounts the live service; /stats-tracker, /register-subtab, /venues-subtab,
  /dco-finance-activity and /dco/matchday-lineups now open the matching dashboard tab
  (the last one used an undefined name and returned an error).

## Removed (replaced by the dashboard and the two rebuilt pages)
- backend/static/dco-dashboard/ (old iframe tabs, bridge and scripts)
- backend/templates/stats-tracker.html (+ "stats-tracker.html main"), register-subtab.html,
  venues-subtab.html, dco-finance-activity.html, dco-matchday-lineups.html
- backend/static/livescore.html, backend/static/match-report.html (duplicates of the templates)

## Tests
- backend/tests/test_live_match_rules.py — score from goal events only, team counters,
  second yellow, substitutions, minutes, team totals equal the players' sum.
  Run from backend/:  python -m unittest discover -s tests

## To rebuild the dashboards after editing frontend-src
    cd backend && npm install && npm run build

---

# Fix notes (27 Dec 2026)

Same architecture, same files. Changes made:

## Server (backend/app)
- main.py
  - Scout API and Content Manager API are now mounted (they were never switched on, so the
    scout dashboard and content-manager dashboard had no data source).
  - New page routes: /forgot-password(.html) and /content-manager-dashboard(.html).
  - Page addresses whose template no longer exists (/terms, /privacy, /player, /search,
    /auth, /player-stats, /club-dashboard-stats, ...) now serve the page that replaced them
    instead of "Template not found" (see _TEMPLATE_FALLBACKS).
  - Home redirect now covers content_manager and sub_admin.
  - Agent dashboard CSS/JS routes used an undefined FileResponse; duplicate tab route removed.
  - PasswordHashScrubMiddleware: removes bcrypt hashes from every JSON response.
  - Optional settings: SEED_DEMO_DATA=false skips demo data at startup (default: on, as before).
- auth.py
  - New POST /api/auth/change-password (used by the supervisor settings tab; works for any role).
  - Public club directory no longer returns password / liveness token fields.
  - Password reset clears every legacy password field.
- player_dashboard_routes.py, club_dashboard_routes.py, communications_officer.py
  - Change-password read/wrote a different field than login uses, so it failed for
    registered accounts or silently had no effect. Now aligned with login and reset.
- supervisor_dashboard_routes.py
  - GET /api/supervisor/{id}/profile crashed (await inside sum(...)). Fixed.
- scout_dashboard_routes.py
  - has_agent=true filter ignored null agent ids; projections now exclude all hash fields.
- seed/runner.py
  - Admin demo password can be set with SEED_ADMIN_PASSWORD (default unchanged).

## Pages (backend/templates)
- login.html: "Forgot password" called three addresses that do not exist; now uses
  /api/auth/forgot-password, /verify-reset-code, /reset-password-otp and shows server messages.
- cookies.html, terms-privacy.html: footer links pointed to pages that do not exist.

## Added
- backend/.python-version (3.11.9): the pinned packages do not install on Python 3.13.

## Not changed / still open
- customer_care.py is not in the project, so the customer-care dashboard has no API.
- Match report / livescore: head-to-head, standings and line-up endpoints do not exist
  on the server; those sections stay empty.
- .env holds live keys and is included as supplied. Set these as host environment
  variables; the app does not read the .env file itself.

# Player Dashboard rebuild

The Player Dashboard was rebuilt as a self-contained Preact + TypeScript app
(`backend/frontend-src/dashboards/player/`, see `backend/frontend-src/README.md`).
Same FastAPI backend, same database, same addresses.

## Removed (no longer used by the deployed dashboard)
- templates/stats-tab.html and templates/match-centre.html – they were loaded in iframes; both are
  now tabs inside the dashboard. /stats-tab and /match-centre redirect to those tabs.
- static/enejistats-report.js and static/css/a.css – empty or unreferenced leftovers.
- The 249 KB inline script/style in templates/player-dashboard.html – replaced by a thin shell.
- static/js/payment-wizard.js, static/css/payment-wizard.css and static/js/abu-canonical-directory.js
  are still used by other dashboards and were left in place; the player dashboard has its own copies.

## Server (backend/app)
- vite_assets.py (new) + main.py: hashed asset tags from the Vite manifest, /static/dist served with
  long-lived caching, clear message if the build is missing.
- player_dashboard_routes.py
  - New PATCH /player/{uid}/settings (privacy and notification preferences were never saved).
  - New GET /player/{uid}/competitions/applications ("Applied" now survives a reload).
  - Tokens, notifications, contracts, stats requests and transactions now check that the signed-in
    player owns the record (another player's data returned 200 before).
  - Stats-request price uses the level the player registered at (player_level) instead of "local".
  - Profile now returns the player's saved YouTube videos (they vanished after a reload); the same
    video cannot be added twice.
  - Photo upload validates type and size.

## Dashboard fixes
- Stat cards read `summary` (they read `summary_stats`, which the server never sends, so they showed 0).
- Midfielder profile no longer crashes (missing helper); category badge shows the registered level.
- Match Centre: the home ground fills in automatically and club search now filters (the club
  directory reads `q`, the page sent `search`).
- Competition announcements are marked as seen once closed instead of reappearing on every visit.
- Names are no longer sent to ui-avatars.com; initials are drawn locally.
- Logo path fixed (eneji-stats-branding.png); keyboard and screen-reader support for tabs, menus,
  dialogs, switches and the payment window; phone layout without sideways scrolling.

# Club Dashboard rebuild

The Club Dashboard was rebuilt the same way as the Player Dashboard: a self-contained
Preact + TypeScript app in `backend/frontend-src/dashboards/club/` (own components, state, API
client and styles; nothing shared with the player folder). Same FastAPI backend, same database,
same addresses. Build with `npm run build` in `backend/` (each dashboard is built on its own into
`static/dist/dashboards/<role>/`, then the manifests are merged).

## Removed (no longer used by the deployed dashboard)
- static/club-dashboard/ (iframe tab pages, the 2,977-line club-dashboard.js, shell files).
- templates/matchday-lineup.html – now the Matchday Lineup view inside Match Centre.
  /club/matchday-lineup, /club-dashboard-stats, -squad and -operations redirect to the matching tab.
- The 1,776-line inline script in templates/club-dashboard.html – replaced by a thin shell.

## Server (backend/app)
- club_dashboard_routes.py
  - GET /club/{uid}/squad returns complete player cards: registered position and other positions,
    position group, photo, nationality, age (only when the player shows it), height, weight, foot,
    level, contact, verification, status, date joined and season statistics with recent matches.
    `?include_stats=false` skips the statistics (used by the lineup and pick lists).
  - New PATCH /club/{uid}/profile (nickname, contacts, website, jersey colour, bio).
  - New POST / DELETE /club/{uid}/media/photos – photos were kept only in the browser before.
  - New GET /support/tickets and GET /support/chat/{ticket_id} – the support chat was simulated
    in the browser; tickets and messages are now read from the server.
  - Club search: category and badge are filled from whichever field stores them, text is searched
    literally (a "(" in a name broke the search), club IDs in the ES-… format match exactly.
  - Profile no longer returns the liveness token; badge upload checks type and size.
  - Wing backs are grouped with defenders and attacking midfielders with midfielders.
- main.py: /club-dashboard serves the new shell; legacy club addresses redirect.

## Dashboard fixes
- Match requests follow the server's rules: each club chooses and pays for its own stats request
  (Club + Players, Players Only, Club Only, No Stats) with 6–26 players where players are included.
  The old form never sent the player count, so every "Club + Players" request was rejected.
  Costs come from /match-requests/quote (request or acceptance fee included) on send, counter and accept.
- The other club's phone number can be shown after acceptance (it stayed masked with no way to reveal it).
- Stats Tracking quote names the match, so player places already paid for with the match request
  are credited instead of being charged twice.
- Pop-ups stack correctly (the token confirmation opened behind the request form).
- Token history shows spent tokens with a minus sign (they were shown as "+").
- Browser confirm() boxes replaced with dashboard dialogs; Download PNG no longer shares instead of downloading.
- Print (branded header/footer), Copy Link, Share PNG and Download PNG on Profile and Stats;
  Print Squad and Download CSV on Squad.

## Tests
- backend/tests/test_club_squad_groups.py – position groups, club search category, stats-choice limits.
  Run from backend/: `python -m unittest discover -s tests`

## Needs your settings
- Club photo and badge uploads use the same Cloudinary storage as before; without those keys the
  server answers "File storage service not configured".

# Admin Dashboard rebuild

The Admin Dashboard was rebuilt as a self-contained Preact + TypeScript app
(`backend/frontend-src/dashboards/admin/`, see `backend/frontend-src/README.md`), in the same
pattern as the Player and Club dashboards. Same FastAPI backend, same database, same address
(`/admin-dashboard`). The first load is one 15 KB (gzipped) script; each tab loads when opened.

## What was merged
- 19 menu entries became 7 tabs: Overview, Users, Finance, Operations, Match Centre, Messages, Settings.
- **Payment intents + Payment receipts → Finance › Payments.** One card per payment shows the request,
  a three-step tracker, the uploaded receipt and the decision. Approve / Reject / Not received appear
  only once a receipt is on the card.
- Subscriptions + Trials → one list with a Trials filter and the trial-reminder button.
- Bank details page + the bank fields in Settings → Settings › Bank account (the one account customers
  are shown at checkout).
- The manual "create assignment" form duplicated Stats requests › Assign and was removed.
- Match Centre is a native tab (it was a 225 KB document embedded in an iframe).
- Settings: the seven JSON text boxes are now price tables with inline validation and one save bar.

## Removed (no longer used)
- `backend/static/admin-dashboard/` – 40 legacy tab documents (6 MB), an empty `agent.html` and a stray
  `operations.html now`. Old links to them redirect to the matching section.
- The 400 KB inline script/style in `templates/admin-dashboard.html` – replaced by a thin shell.

## Server (backend/app)
- admin_dashboard_routes.py
  - **Notifications reached the wrong key.** Admin notifications were stored with `user_id` only; the
    player dashboard reads `unique_id` / `player_id`, so players never saw payment, payout or
    background-check decisions. They are now stored under every key the role dashboards read.
  - **Payments use one decision path** (`_decide_payment`) for the intent and receipt routes:
    - approving a bank transfer needs an uploaded receipt (409 otherwise);
    - a payment that was already approved can no longer be rejected (it used to flip to "rejected"
      while the tokens stayed credited);
    - rejecting needs a reason; a simultaneous second decision is refused;
    - every decision sends a dashboard notification and an email (approvals of token purchases sent
      nothing before, and the approval email always said "subscription").
  - Payment list: accepts several statuses and a search term, returns the customer's name and email on
    each payment and a `summary` (counts per step) for the tiles.
  - Settings: saving registration costs without a platform fee crashed (`import math` inside the
    function); the Flutterwave secret key is no longer sent to the browser (blank = keep the saved key).
  - Users list: the total was capped at 2,000 per role and loaded every account on each request; it now
    counts in the database and reads only the page it needs. Token balances come from the wallet.
  - Applicants are told when their application is approved or rejected; users are told when a
    subscription is granted, extended or cancelled and when support replies to a ticket.
  - Broadcasts also create a dashboard notification for each recipient and record how many were reached.
- pricing_routes.py
  - **Token costs could never be saved**: one check required `token_costs.flat.match_request`, another
    removed it from the same request. The per-level match-request table is validated instead.
  - Region pricing for "Asia-Pacific" returned 404 (the hyphen was turned into a space).
- main.py: `/admin-dashboard` serves the thin shell; the old admin page addresses redirect.

## Tests
- `backend/tests/test_admin_payment_rules.py` – payment decision rules, the messages sent to customers,
  notification identity fields and the token-cost check (`python -m unittest discover -s tests`).

## Not changed / still open
- Sub-admins are sent to `/admin-dashboard` after sign-in, but every admin API accepts only the `admin`
  role, so they are returned to the sign-in page. Giving sub-admins scoped access needs a permission
  model on the server; it was not invented here.
- Stats requests are listed by the server without filters, so status, type and search are applied to
  the loaded page (100 requests per page, open requests are always included on page 1).
- Receipt previews are shown for image receipts; PDF receipts open in a new tab.


# Club Account tab + account deletion requests

## Club dashboard → Account
- The Settings view is now one **Account Settings** card in the same order as the player Account tab:
  Edit Profile (badge + details in one form, one Save) → Management Team → Security (password, in a
  pop-up) → Account Information → Danger Zone (Delete Account, Logout). Support stays on its sub-tab.
- New files: `club/tabs/account/DangerZone.tsx`, `club/tabs/account/SecurityModal.tsx`.

## Delete account (player and club)
- Both Account tabs have a **Delete Account** button. It opens a confirmation pop-up with a required
  reason (at least 10 characters); the confirm button stays disabled until the reason is written.
- Nothing is deleted from the player/club side. The request goes to the admin dashboard and the
  account stays active. A waiting request is shown on the tab and can be withdrawn; a declined
  request shows the administrator's reason.
- The player's old "Request Account Deactivation" button is replaced by this flow
  (`player/tabs/account/DangerZone.tsx`). `POST /api/player/{uid}/deactivate` still works as an alias.

## Admin dashboard → Users → Deletion requests
- One card per request with the owner's reason, contact details and dates; counts per status.
- **Delete account** removes the account, wallet and sign-in and emails the owner.
  **Decline** needs a reason; the owner gets a dashboard notification and an email.
- The waiting count appears on the Users menu badge, the sub-tab and the Overview.
  `/admin-dashboard?page=deletions` opens the section.

## Server
- `app/account_deletion.py` (new): rules and storage, collection `account_deletion_requests`.
- `GET | POST | DELETE /api/player/{uid}/account-deletion` and `/api/club/{uid}/account-deletion`.
- `GET /api/admin/account-deletions`, `POST /api/admin/account-deletions/{request_id}/approve|decline`.
- Deleting a user from Users → All users also closes that user's waiting request.

## Tests
- `backend/tests/test_account_deletion_rules.py` – reason required, one waiting request per account,
  withdraw, and who may decide a request.

## Match requests: club cards, automatic form fields and flexible metrics

**Club dashboard → Match Centre → Match Requests**

- **Find Clubs cards** now use the Squad tab card layout (`tabs/matchcentre/ClubCard.tsx`): club badge (initials when a logo is missing or broken), verified tick, level and nickname, flag and location, founding year / league / kit colour, the home ground with its full location (address, city, LGA, state/region, country, pitch type, capacity — GPS coordinates are never sent or shown) and a numbers strip.
- **Numbers strip follows the filters**: every metric with a minimum or maximum set is shown first and highlighted with its range; the usual numbers (Played, Win rate, Scored, Conceded) fill the remaining cells. It is driven by the filter list, so a new filter metric appears on the cards without further changes. Chips above the results list the filters in use.
- **Request form fills itself in** like the stats request form: Home Team / Away Team are read-only and follow "Your Team Position"; the home team's registered ground is loaded and its location fields locked (Change unlocks them; a venue typed by hand is never overwritten); kit colour and contact number come from the club profile and stay editable. A header shows both clubs with badges.
- **Counter-proposals and accepting**: the registered venue stays locked with its saved details, and the club's own kit colour and number are filled in from its profile.
- **Sent / Received cards** show the other club's badge, level and location, the venue name, country, pitch type and capacity.
- **Stats request form**: kit colour and contact number are filled from the club profile (still fixed by the match when one is selected).

**Server (`backend/app/club_dashboard_routes.py`)**

- `GET /api/clubs/search` — each club now carries its resolved home ground (`venue_*`, `venue_registered`, no GPS), `metrics` (one predictable set of numbers, worked out from recorded matches when the profile has none), `founded`, `league`, `division`, `jersey_color`, `country_code`; the stored `logo` is used when no `photo_url` exists.
- `GET /api/club/{uid}/match-requests/form-defaults` — new: the club's own card, kit colour, contact number and home ground for the forms.
- `GET /api/club/{uid}/match-requests/sent|received` — each request carries `opponent_club` (badge, level, location; no contact details).
- Tests: `backend/tests/test_match_request_club_cards.py`.

Files: `club/tabs/matchcentre/{ClubCard.tsx (new), MatchRequests.tsx, StatsTracking.tsx, logic.ts, ui.tsx, matchcentre.css}`, `backend/app/club_dashboard_routes.py`, rebuilt `backend/static/dist`.

## Match positions, registered positions, heatmap, career history and bio updates

**One position rule everywhere** — `backend/app/positions.py` (new) is the single catalogue (GK, LB, LCB, CB, RCB, RB, LWB, RWB, SW, CDM, LDM, RDM, DM, CM, LCM, RCM, CAM, AM, LM, RM, LW, RW, SS, CF, ST, LS, RS). Each dashboard and the public site carry their own copy of the same rules in `lib/positions.ts` (dashboards stay self-contained).

- **Registered profile**: exactly one primary position and any number of secondary positions, shown as `LB (CM, RM)`. The category (Goalkeeper, Defender, Midfielder, Attacker) is always read from the primary position, so it can no longer disagree with it. Applied on the public register page, the data officer's player registration, the player's own profile edit, and every card that shows a player (player, club squad, scout, agent, content manager, supervisor, admin, public profile).
- **Position in a match**: the club's lineup slot is the position for that match. Saving a lineup writes it to the open stats requests and data officer assignments (`match_position`, `lineup_role`, `match_position_source`), so the request, the assignment card, the lineup sheet and the tracker all open with the position actually played, and flag a player who is out of his registered position.
- **Position changes during the match**: in the tracker the data officer changes a player's position at any time; each change is time-stamped and can be undone. The submitted report stores start, final and every position played, and the report reads `LB (CM)` — started at left back, moved to central midfield. Every tracked action is stamped with the position the player held at that moment.
- **Position filters**: a category filter now matches every position in it and a position filter is exact ("CM" no longer also returns LCM and RCM). "Forward" was renamed "Attacker" on the browse page, the leaderboard and the content manager's Discover tab, which is what registration has always saved; older "Forward" records are still found.

**Heatmap** — `components/Heatmap.tsx` + `heatmap.css` (new, in the player, club, scout, agent and content manager dashboards and on the public profile). The default **Overview** shows three upright pitches on a pale card, after the supplied reference: *Minutes by position* (a bubble per position played, sized by minutes), *Heat map* (blue to red) and one group of actions (Defensive by default, switchable) with the main area of activity shaded. Other views: Heat, Actions, Zones and Timeline; filters by position played, action and half; thirds and channels; average position per position played. Points from both halves are turned to one attacking direction before they are drawn.

**Career history** — `backend/app/career_history.py` (new) + `components/CareerHistory.tsx`. Matches, starts, minutes, goals, assists and rating grouped by club → competition → match, and by position, with minutes split between positions when a player moved during a match. A new club starts a new block, most recent first. Shown in the player's Stats tab ("Career History") and beside the heatmap in the other dashboards and on the public profile ("Clubs & Positions").

**Bio and achievements update (data officer)** — one flow for players and clubs (`dco/tabs/registration/BioForm.tsx`, Registration → Player Bio / Club Bio):
- `GET /api/dco/bio-update/quote` shows the price, the officer's balance and what is saved today.
- `POST /api/dco/update-bio` charges once, before saving; refuses an unchanged submission without a charge (409); refuses a short wallet (402); refunds if the save fails; a repeated save with the same key is not charged twice.
- Achievements are separate entries (title, year, type, organiser); duplicates are saved once.
- The price is set by the admin per level under Settings → Token costs → **Bio update** (`bio_update_costs`, default 1 token; 0 makes it free).
- `/api/dco/search-players` no longer returns whole account records.

**Duplicate competition fields** — every dashboard, page and template was checked: each form has one competition field (the catalogue picker). "Match type" (League, Cup, Friendly …) is a different field and was kept.

**Tests** — `backend/tests/test_position_rules.py` (profile format, match positions, timeline, career history, position filters, bio prices) and `backend/tests/test_dco_bio_update.py` (quote, charge once, club price, unchanged, short wallet, invalid content, refund, free update). `python3 -m unittest discover -s tests` → 158 tests pass.

Files: `backend/app/{positions.py, career_history.py (new), auth.py, main.py, pricing_module.py, pricing_routes.py, admin_dashboard_routes.py, player_dashboard_routes.py, club_dashboard_routes.py, dco_dashboard_routes.py, stats_tracker_routes.py, stats_request_alignment.py, matchday_lineup_routes.py, live_match_service.py, supervisor_ops.py, visitor_public_routes.py, content_manager_dashboard_routes.py, scout_dashboard_routes.py, agent_dashboard_routes.py, agent_discovery_routes.py}`, the dashboards under `backend/frontend-src/dashboards/{player, club, dco, content-manager, scout, agent, supervisor, admin}`, `backend/frontend-src/site/{lib, components, pages/register, pages/player-profile, pages/browse, pages/leaderboard}`, rebuilt `backend/static/dist`.

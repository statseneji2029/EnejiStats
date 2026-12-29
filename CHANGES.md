# Stats tracker, deadlines and supervisor update

Everything below keeps the existing architecture (FastAPI + MongoDB, Preact dashboards built by Vite).
No route was removed or renamed; `backend/static/dist` is rebuilt.

## DCO stats tracker (player and club)

* **Kick-off lock.** The match clock cannot be started before the scheduled kick-off: the Start button
  shows the time left, and the server refuses a live clock before kick-off
  (`/api/dco/{id}/widget/live`). The tracking context now returns `kickoff_at`.
* **One-screen layout.** A compact match card (fixture, score, clock), player tabs and metric buttons
  in a fixed number of equal columns, so nothing is wider than the screen. Every metric with an
  outcome shows its successes as a green tick and its failures as a red cross.
* **One-tap recording.** Tapping a metric opens one sheet: each type with a green tick and a red cross
  next to it (`tracker/ChoiceMatrix.tsx`). The club tracker uses the same sheet.
* **Goalkeepers have no Passes button.** Every pass a goalkeeper plays (short pass, long pass, restart)
  is a Distribution. Outfield players keep Passes.
* **The score follows the goals.** A goal recorded for a tracked outfield player counts for their team;
  a goal conceded by a tracked goalkeeper counts for the opposition. The − / + buttons remain for
  every other goal.
* **Undo and redo are whole steps.** A step holds the event (with its time and pitch location), the
  player's field state before and after, and the goal it put on the scoreboard. Undoing a pass removes
  its count, its heatmap point and its score change together; Redo restores all three. A single action
  can also be removed from the action log.
* **Starting / substitute, Sub on / Sub off.** Before anything is recorded the officer sets whether the
  player starts or is on the bench (the club's lineup decides when there is one). Going off, a second
  yellow and a straight red end the player's match: a pop-up counts down 5 seconds and submits that
  player's stats, with Keep tracking, Undo it and Submit now.

## Stats card (player dashboard)

* For goalkeepers the passing fields are gone; Distribution counts every passing action, including
  passes recorded by the earlier tracker.
* Fixed double counting: a pass was added to "passes attempted" twice, a shot on target was also
  counted as off target, and a ground duel was counted as an aerial duel.

## Time limits, one at a time

* An assignment must be accepted or declined **at least 2 hours before kick-off** (work assigned later
  than that keeps 30 minutes, never past kick-off). The server enforces it on accept.
* The assignment card shows one countdown: Respond → Be at the venue → Kick-off → Submit. Tapping or
  hovering a countdown shows what it is for. "Check in at venue" confirms arrival by location.
* Every countdown on every dashboard now explains itself the same way (`components/Countdown.tsx`).

## Supervisor dashboard

* Live monitoring: each officer card shows the officer's next deadline (answer, arrive, kick-off, submit).
* Alerts when an officer has not answered within the time allowed, or is within an hour of it.
* Match detail: find an officer by name, town or state, "Near the venue" and "Free to take work"
  filters, officers already on the match listed first, and the match's cover at a glance.

## Tests

`python -m pytest tests` (233 tests) and `bun test tests/frontend` (17 tests for the tracker engine).

---

# What changed in this clean-up

Nothing about the frontend architecture or framework changed (Preact + TypeScript, Vite,
same pages, same components). Every one of the original 667 distinct routes answers at the
same address with the same behaviour; this was checked by running the original and the
cleaned server side by side on the same database and comparing 676 route/role combinations.

## 1. Live updates (WebSockets)

* `core/realtime.py` watches the whole database and tells open pages which data changed.
* `core/websocket.py`: `/ws/member/{id}` (signed-in, own channel only) and new `/ws/public`.
* All ten dashboards and the public pages (home, about, browse, leaderboard, competitions,
  club profile, player profile, pricing) reload the affected data on their own — no page
  refresh, no spinner, never while a form is being typed in.

## 2. Duplicates removed

* 7 routes were declared twice (the second copy could never run):
  `/api/public/clubs`, `/api/public/countries`, `/api/public/countries/{cc}/regions`,
  `/api/public/countries/{cc}/regions/{region}/subregions`,
  `/api/public/matches/{id}/report`, `/api/subscription/pricing`, `/api/token/pricing`.
* `public_routes.py` (never mounted) deleted.
* 16 collection handles that nothing used were removed, including a `stadiums` collection
  that was created but never read. Two modules wrote to a `dco` collection while the rest of
  the platform uses `dcos`; both now use `dcos`.
* 64 unused names and their dead helpers removed from `main.py`; unused packages removed
  from `requirements.txt` (openai, mux-python, aiosmtplib, requests, python-jose, passlib,
  itsdangerous, aiofiles, python-dateutil, pydantic-settings).

## 3–4. Modular backend with section labels

`main.py` went from one very large file to ~540 lines that only assemble the app. Code moved,
unchanged, into `core/`, `routers/`, `services/`, `locations/`, `seed/` (see README). Every
module carries `# SECTION START:` / `# SECTION END:` labels (650+ sections); the labelling
tool verified each file's program is identical before and after.

## 5. Security and production fixes

* A player's phone, e-mail, wallet, transactions, notifications, contracts and requests could
  be read by any signed-in scout, agent, club, DCO or content manager who knew the player ID.
  They are now for the player (and admin / supervisor) only.
* The sign-up club directory, readable without signing in, returned every club's e-mail and
  phone numbers. Removed from that response.
* Sign-in attempts are limited (10 wrong passwords per account and address in 15 minutes)
  on all three sign-in routes.
* The server no longer falls back to a signing key that was published in the source code.
* Another website can no longer make changes using a signed-in member's cookie.
* Security headers on every response; admin cookie marked secure.
* Server error messages no longer reveal internal details (52 places).
* One-time codes are generated with a cryptographic random source.
* Staff accounts are no longer created with published default passwords when
  `SEED_*_PASSWORD` is set; a start-up warning names accounts still using them.
* API documentation pages are off in production.
* A supervisor's legacy dashboard link that was shadowed by another route works again.

## Tests

216 automated tests pass (197 original + 19 new for the sign-in limit, the cross-site guard,
private player data, the signing key and who is told about each change).

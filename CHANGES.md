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

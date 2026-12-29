# EnejiStats

FastAPI + MongoDB backend that serves the public site and ten role dashboards
(Preact + TypeScript, built by Vite into `backend/static/dist`).

## Run it

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # fill it in — see the comments in the file
npm ci && npm run build         # only after changing anything in frontend-src/
cd app && python main.py        # or: uvicorn main:app --host 0.0.0.0 --port 8000
```

Tests: `pip install -r requirements-dev.txt && python -m pytest tests` (from `backend/`).

Run **one server process**. Live updates and the sign-in attempt limit are held in the
process; several workers would each see only their own connections.

## Backend layout (`backend/app`)

| Folder | What lives there |
| --- | --- |
| `main.py` | Builds the app only: settings, start-up, middleware, static files, router mounts. |
| `core/` | Shared foundations: `config`, `database` (every collection handle, declared once), `security`, `middleware`, `websocket`, `realtime`, `login_guard`, `startup_checks`, `db_indexes`, `storage`, `templating`, helpers. |
| `routers/` | Every HTTP route, one module per dashboard or feature. |
| `services/` | Business rules with no routes: pricing, payments, match lifecycle, privacy, e-mail. |
| `locations/` | Country / region data and its lookup API. |
| `seed/` | First-start staff accounts and optional demo data. |

Every module is divided with `# SECTION START: <name>` … `# SECTION END: <name>` labels.
All 667 routes are unique (method + path); `tests/` covers the rules that decide what the
platform allows, charges and computes.

## Live updates

The server watches the database (MongoDB change streams; it falls back to polling on a
stand-alone MongoDB) and tells each open page *what changed*, never the data itself:

* `/ws/member/{id}` — dashboards. Needs the member's sign-in token; a member can only listen
  to their own channel. Carries notifications and `{"type":"sync","collections":[…]}`.
* `/ws/public` — public pages. Only hears about public lists (players, clubs, competitions,
  matches, pricing).

Each page then reloads just the affected data through its normal, permission-checked API
(`frontend-src/dashboards/*/lib/live.ts`, `frontend-src/site/lib/live.ts`). Reloads are quiet
(no spinner), paced, and held back while someone is typing in a form. Change streams need a
replica set — MongoDB Atlas is one by default.

## Production checklist

1. Set `SECRET_KEY`, `MONGO_URI`, `PUBLIC_SITE_URL`, `CORS_ORIGINS`.
2. Set `SEED_ADMIN_PASSWORD`, `SEED_CO_PASSWORD`, `SEED_CC_PASSWORD` before the first start.
   If the database already has staff accounts using the old published passwords, the server
   logs a warning at start-up naming them — change those passwords.
3. Serve over HTTPS (cookies are marked secure and HSTS is sent).
4. `SEED_DEMO_DATA=false`.

See `CHANGES.md` for everything changed in this clean-up.

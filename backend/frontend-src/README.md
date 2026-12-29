# EnejiStats dashboards (Preact + TypeScript + Vite)

Each dashboard lives in its own folder under `dashboards/` and is fully self-contained:
its own API client, types, state, components, styles and loader. Nothing is shared
between dashboards and there is no `shared/` folder.

```text
backend/
  frontend-src/dashboards/player/    source of the Player Dashboard
    index.tsx                        entry (mounts into #player-dashboard-root)
    PlayerApp.tsx                    shell: header, menu, tab bar, lazy-loaded tabs
    api.ts  types.ts                 typed client for the real FastAPI routes
    state/usePlayerDashboard.ts      data loading, 30s refresh while the page is visible
    components/                      EnejiLoader, Toast, ModalDrawer, ConfirmDialog, DataTable, PaymentWizard ...
    tabs/                            Profile, Stats, Match Centre, Career, Tokens, Notifications, Account
    styles/ player.css               styles scoped to this dashboard
  frontend-src/dashboards/club/      source of the Club Dashboard
    index.tsx                        entry (mounts into #club-dashboard-root)
    ClubApp.tsx                      shell: header, menu, tab bar, lazy-loaded tabs
    api.ts  types.ts  lib/format.ts  typed client for the real FastAPI routes, formatting helpers
    state/useClubDashboard.ts        data loading, 30s refresh while the page is visible
    components/                      its own copies: EnejiLoader, Toast, ModalDrawer, ConfirmDialog, DataTable, PaymentWizard, PrintFrame ...
    tabs/                            Profile, Stats, Squad, Match Centre, Tokens, Media, Notifications, Account
      squad/                         player cards, player sheet, grouping and CSV logic
      stats/                         stats engine and the PNG report card
      matchcentre/                   Stats Tracking, Match Requests, Competitions, lineup/ (Matchday Lineup)
    club.css                         styles scoped to this dashboard
  frontend-src/dashboards/admin/     source of the Admin Dashboard
    index.tsx                        entry (mounts into #app)
    AdminApp.tsx                     shell: header, menu, tab bar, lazy-loaded tabs, work-waiting badges
    api.ts  types.ts  lib/format.ts  typed client for the real FastAPI admin routes, formatting helpers
    state/useAdmin.ts                session context, useLoad (abortable live data), useAction, work queue
    components/                      its own copies: EnejiLoader, Toast, ModalDrawer, ConfirmDialog, DataTable, SubTabs, Views, ui
    tabs/                            Overview, Users, Finance, Operations, Match Centre, Messages, Settings
      users/                         all users + account sheet, pending approvals, background checks, staff
      finance/                       payments (intent + receipt in one card), subscriptions & trials, payouts, tokens
      operations/                    stats requests (assign / bulk assign / token review), assignments, DCO tiers
      matchcentre/                   schedule a match
      messages/                      support inbox, broadcasts
      settings/                      pricing editors, country multipliers, gateways, bank account, validation
    styles/dashboard.css admin.css   styles scoped to this dashboard (.ad-core)
  frontend-src/dashboards/supervisor/ source of the Supervisor Dashboard (.sv-core)
    state/useSupervisor.ts           /ws/member live connection, sync topics, polling fallback
    tabs/                            Overview, Live, Matches, Team, Review, Earnings, Messages, Account
  templates/supervisor-dashboard.html thin Jinja2 shell for the Supervisor Dashboard
  static/dist/                       build output: dashboards/<role>/ per dashboard + .vite/manifest.json
  templates/player-dashboard.html    thin Jinja2 shell; asset tags come from the manifest
  templates/club-dashboard.html      thin Jinja2 shell for the Club Dashboard
  templates/admin-dashboard.html     thin Jinja2 shell for the Admin Dashboard
  build-dashboards.mjs               builds one dashboard at a time, then merges the manifests
  app/vite_assets.py                 reads the manifest, serves /static/dist with long-lived caching
```

## Commands (run inside `backend/`)

| Command | What it does |
| --- | --- |
| `npm install` | install the build tools (once) |
| `npm run build` | write the dark themes, type-check, then build every dashboard into `static/dist/` |
| `npm run theme` | rewrite `styles/theme-dark.css` of every dashboard from its own styles (`tools/build-dark-themes.mjs`) |
| `npm run build -- admin` | build one dashboard only (`player`, `club` or `admin`) |
| `npm run dev` | rebuild on every change |
| `python -m unittest discover -s tests` | backend rule tests |

`static/dist/` is included in this project so the server works without Node.
After changing anything in `frontend-src/`, run `npm run build` and deploy the new `static/dist/`.

## URLs

- `/player-dashboard` (also `/player-dashboard.html`) – the dashboard; `?tab=stats|matchcentre|career|subscription|notifications|account` opens a tab directly.
- `/stats-tab` and `/match-centre` – kept for old links; they redirect to the matching tab.
- `/club-dashboard` (also `/club-dashboard.html`) – the club dashboard; `?tab=stats|squad|match-centre|tokens|media|notifications|account` opens a tab directly, and `?tab=match-centre&view=stats-tracking|match-requests|matchday-lineup|competitions` opens a Match Centre view (`&match_id=` selects the fixture for the lineup).
- `/club/matchday-lineup`, `/club-dashboard-stats`, `/club-dashboard-squad`, `/club-dashboard-operations` – kept for old links; they redirect to the matching tab.
- `/admin-dashboard` (also `/admin-dashboard.html`) – the admin dashboard; `?tab=users|finance|operations|match-centre|messages|settings` opens a tab and `&view=` one of its views (for example `?tab=finance&view=payments`, `?tab=users&view=approvals`, `?tab=settings&view=bank`). The old console's `?page=…` links (`receipts`, `payment-intents`, `payouts`, `stats-requests`, `bg-checks`, `bank-accounts` …) still open the matching section.
- `/payouts`, `/bank-accounts`, `/background-checks`, `/scout-assignments`, `/admin-dashboard2` and `/static/admin-dashboard/tabs/*.html` – kept for old links; they redirect to the matching admin section.

## Adding the next dashboard

1. Create `frontend-src/dashboards/<name>/` with its own `index.tsx`, API client, components and styles (copy nothing by import from another dashboard).
2. Add one line to `DASHBOARDS` in `vite.config.ts`.
3. Add `templates/<name>-dashboard.html` (copy a thin shell) and make its page route in `app/main.py` return `serve_dashboard_shell("<name>")`.
4. `npm run build -- <name>` and deploy the new `static/dist/`.


## Public site (`frontend-src/site/`)

The visitor-facing pages are built by the same Vite setup as the dashboards (`site` entry in `vite.config.ts`).

```
frontend-src/site/
  index.ts                      entry: reads <html data-page> and loads only that page
  site.css                      shared base
  pages/<page>/<page>.page.ts   page logic (Preact + htm, bundled — nothing is loaded from a CDN)
  pages/<page>/<page>.css       page styles
```

`templates/<page>.html` is a thin Jinja2 shell extending `templates/_site_base.html`. `app/site_pages.py`
renders it with the title, description, canonical address, Open Graph / Twitter tags, structured data,
readable content and the hashed build assets of that page.

Search engines (`app/seo_routes.py`):

| Address | What it is |
| --- | --- |
| `/players/<id>/<name>` | player profile, `ProfilePage` + `Person` data |
| `/clubs/<id>/<name>` | club profile, `SportsTeam` data with squad links |
| `/players`, `/clubs` | paginated directories linking every public profile |
| `/sitemap.xml` | sitemap index → `sitemap-pages.xml`, `sitemap-players-N.xml`, `sitemap-clubs-N.xml` |
| `/robots.txt` | allows public pages, blocks dashboards, sign-in and the API |

Settings (host environment): `PUBLIC_SITE_URL` (your real domain — it is used in every canonical address
and sitemap entry), and optionally `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`,
`YANDEX_SITE_VERIFICATION`.

Build: `npm run build` (all) or `node build-dashboards.mjs site`. Tests: `python3 -m unittest discover tests`.

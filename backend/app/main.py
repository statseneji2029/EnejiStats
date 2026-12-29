"""EnejiStats — FastAPI application entry point.

African football statistics platform. This module only assembles the application:

    core/        configuration, database registry, roles, security, storage, realtime
    services/    business rules (pricing, payments, positions, privacy, match lifecycle ...)
    locations/   country / region reference data and lookups
    routers/     one module per dashboard or public area (HTTP and WebSocket routes)
    seed/        idempotent demo data

Route modules receive the shared objects through ``setup(globals())`` /
``_setup_dependencies(globals())``, so every name imported below is part of that contract.

Run with ``uvicorn main:app`` from ``backend/app`` (or ``python main.py``).
"""

# ============================================================
# SECTION START: IMPORT PATH
# ============================================================
import sys as _sys
import pathlib as _pathlib

_APP_DIR = _pathlib.Path(__file__).resolve().parent
if str(_APP_DIR) not in _sys.path:
    _sys.path.insert(0, str(_APP_DIR))
# ============================================================
# SECTION END: IMPORT PATH
# ============================================================


# ============================================================
# SECTION START: STANDARD LIBRARY AND FRAMEWORK IMPORTS
# ============================================================
import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
# ============================================================
# SECTION END: STANDARD LIBRARY AND FRAMEWORK IMPORTS
# ============================================================


# ============================================================
# SECTION START: SHARED SERVICES (re-exported to the route modules)
# ============================================================
from services.email_helper_updated import (
    _email_html, _build_otp_email, _build_trial_email,
    _build_sub_confirm_email, _build_verification_email,
    build_welcome_email, send_email,
    BREVO_API_KEY, FROM_EMAIL, FROM_NAME,
)
from services.pricing_module import (
    PricingService,
    pricing_service,          # singleton shared with every route module
    configure_token_wallet_dependencies,
    register_pricing_routes,  # public /api/public/pricing/* endpoints
    payment_router, setup_payment_api,  # authenticated payment API + intent workflow
    DEFAULT_SUBSCRIPTION_PRICES,
    DEFAULT_SUBSCRIPTION_PLANS,
    DEFAULT_ADMIN_SETTINGS,
    DEFAULT_DCO_RATES,
    DEFAULT_SUPERVISOR_RATES,
    DEFAULT_COUNTRY_MULTIPLIERS,
    REGION_GROUPS,
    get_level_id_prefix,
    normalize_plan_key,
    normalize_level,
    PLAYER_LEVELS_CONFIG,
    POSITIONS_CONFIG,
    BANK_TRANSFER_DETAILS,
)
from locations.location_module import register_location_routes
from services import performance_engine
from services import positions as _positions
from services import site_pages
from core import seo_canonical
from core.vite_assets import ImmutableStaticFiles
from core.startup_checks import check_default_credentials
# ============================================================
# SECTION END: SHARED SERVICES
# ============================================================


# ============================================================
# SECTION START: CORE (configuration, database, roles, security, helpers)
# ============================================================
from core.config import (
    _cloudinary_available,
    ENVIRONMENT, IS_PRODUCTION, API_DOCS_ENABLED, LOG_LEVEL, logger, leaderboard_logger, MONGO_URI,
    LEGACY_DEFAULT_SECRET_KEY, SECRET_KEY_CONFIGURED, SECRET_KEY, ALGORITHM,
    ACCESS_TOKEN_EXPIRE_HOURS, security, cloudinary_url, openai_api_key, FLUTTERWAVE_PUBLIC_KEY,
    FLUTTERWAVE_SECRET_KEY, FLUTTERWAVE_BASE_URL, MONITORING_URLS, CORS_ORIGINS, _APP_DIR,
    _BASE_DIR, _TEMPLATES_DIR, _STATIC_DIR,
)
from core.database import (
    mongo_client, database, players_collection, clubs_collection, scouts_collection,
    agents_collection, dco_collection, supervisors_collection, communication_officers_collection,
    customer_care_collection, admins_collection, content_managers_collection, sub_admins_collection,
    users_collection, dcos_collection, player_stats_collection, match_stats_collection,
    stats_requests_collection, match_requests_collection, match_data_collection,
    match_fixtures_collection, club_squads_collection, competitions_collection,
    dco_assignments_collection, player_tokens_collection, club_tokens_collection,
    scout_tokens_collection, dco_tokens_collection, agent_tokens_collection,
    token_packages_collection, topup_packages_collection, transactions_collection,
    token_transactions_collection, payment_intents_collection, subscriptions_collection,
    subscription_audit_collection, notifications_collection, admin_notifications_collection,
    messages_collection, broadcasts_collection, announcements_collection,
    newsletter_subscribers_collection, contact_collection, contact_messages_collection,
    support_tickets_collection, support_messages_collection, page_content_collection,
    leaderboard_collection, activity_history_collection, platform_settings_collection,
    config_collection, verification_codes_collection, liveness_sessions_collection,
    counters_collection,
)
from core.roles import (
    ROLE_REGISTRY, CANONICAL_ROLES, TOKEN_ELIGIBLE_ROLES, SUBSCRIPTION_ELIGIBLE_ROLES,
    ROLE_COLLECTION_MAP, ROLE_LABELS, ROLE_PERMISSIONS, normalize_role, role_has_permission,
    role_collection, USER_COLLECTIONS,
)
from core.serialization import (
    MongoSerializer, MongoJSONResponse,
)
from core.identifiers import (
    _make_tx_ref, _make_stats_request_ref, _make_club_token_topup_ref, get_next_sequence,
    generate_user_id,
)
from core.storage import (
    _VIDEO_EXTENSIONS, _IMAGE_EXTENSIONS, _DOC_EXTENSIONS, _detect_cloudinary_resource_type,
    _CLOUDINARY_LARGE_FILE_THRESHOLD, _CLOUDINARY_CHUNK_SIZE, upload_to_cloudinary,
)
from core.security import (
    create_access_token, verify_token, hash_password, verify_password, normalize_email,
    build_user_access_token, _find_user_doc, _user_auth_check, get_current_user,
    get_optional_current_user, get_admin_user, get_scout_user, get_agent_user, get_dco_user,
    get_co_user, get_cc_user,
)
from core.stats_helpers import (
    get_token_cost, get_position_category, normalize_stat_key, aggregate_player_stats,
    calculate_performance_score,
)
from core.wallet import (
    credit_tokens, deduct_tokens,
)
from core.users import (
    find_player_by_uid, create_platform_user,
)
from core.db_indexes import (
    initialize_collections,
)
from core.monitoring import (
    ping_platform, auto_ping_task,
)
from core.middleware import (
    _BCRYPT_MARKER_RE, _BCRYPT_VALUE_RE, _strip_password_hashes, PasswordHashScrubMiddleware,
    SecurityHeadersMiddleware, CrossSiteRequestGuard,
)
from core.templating import (
    vite_assets, _TEMPLATE_FALLBACKS, serve_dashboard_shell, serve_html,
)
from core.websocket import (
    PUBLIC_ROOM, MAX_PUBLIC_SOCKETS, ConnectionManager, ws_manager, _may_listen, _serve,
    websocket_public,
)
# ============================================================
# SECTION END: CORE
# ============================================================


# ============================================================
# SECTION START: TOKEN WALLET WIRING
# ============================================================
configure_token_wallet_dependencies(globals())
# ============================================================
# SECTION END: TOKEN WALLET WIRING
# ============================================================


# ============================================================
# SECTION START: APPLICATION LIFESPAN (start-up and shutdown)
# ============================================================
@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting Enejistats API...")
    logger.info(f"  - Environment:  {ENVIRONMENT}")
    logger.info(f"  - MongoDB:      {'OK' if MONGO_URI else 'NOT SET'}")
    logger.info(f"  - Secret key:   {'OK' if SECRET_KEY_CONFIGURED else 'NOT SET (derived key in use)'}")
    logger.info(f"  - Cloudinary:   {'OK' if cloudinary_url else 'NOT SET'}")
    logger.info(f"  - Flutterwave:  {'OK' if FLUTTERWAVE_SECRET_KEY else 'NOT SET'}")
    logger.info(f"  - OPay:         {'OK' if (os.getenv('OPAY_MERCHANT_ID') and os.getenv('OPAY_PUBLIC_KEY') and os.getenv('OPAY_SECRET_KEY')) else 'ADMIN CONFIG / NOT SET'}")
    logger.info(f"  - Brevo API:    {'OK' if BREVO_API_KEY else 'NOT SET'}")
    logger.info(f"  - Email Sender: {FROM_EMAIL}")
    logger.info(f"  - Sender Name:  {FROM_NAME}")

    if not cloudinary_url:
        logger.warning("CLOUDINARY_URL not set — image uploads will fail")

    async def _safe_startup():
        """Keep retrying DB initialization and verified demo seeding in background.

        The API becomes available immediately. A transient outage or a partial
        run never marks seeding complete; idempotent seed steps resume on retry.
        """
        delay = 3
        while True:
            try:
                await mongo_client.admin.command("ping")
                await initialize_collections()
                await _live_match.ensure_indexes()
                await _catalogue.ensure_catalogue()
                # Load the single persisted pricing configuration into the shared
                # pricing service before seed-dependent workflows start.
                pricing_doc = await platform_settings_collection.find_one({"key": "platform"})
                if pricing_doc:
                    fresh_pricing = PricingService.from_db_settings(pricing_doc)
                    pricing_service.__dict__.update(fresh_pricing.__dict__)
                # Demo data loads by default (existing behaviour).  Set
                # SEED_DEMO_DATA=false on a live deployment to skip it.
                if os.getenv("SEED_DEMO_DATA", "true").strip().lower() in ("0", "false", "no", "off"):
                    logger.info("[seed] SEED_DEMO_DATA is off — demo data not loaded")
                    return
                await _run_seed(globals())
                logger.info("[seed] Database demo initialization fully verified")
                return
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.exception("[seed] Database initialization/seed incomplete; retrying in %ss: %s", delay, exc)
                await asyncio.sleep(delay)
                delay = min(delay * 2, 60)

    # Retain every background task on application state for its full lifetime. None is
    # awaited by ASGI startup, so large demo datasets cannot block deployment.
    app.state.demo_seed_task = asyncio.create_task(
        _safe_startup(), name="enejistats-background-demo-seed"
    )

    if MONITORING_URLS:
        app.state.auto_ping_task = asyncio.create_task(auto_ping_task(), name="enejistats-auto-ping")

    try:
        app.state.indexnow_task = asyncio.create_task(_seo_indexnow.run_forever(), name="enejistats-indexnow")
    except Exception:
        logger.exception("IndexNow task was not started")

    try:
        from services import payment_lifecycle
        app.state.payment_ageing_task = asyncio.create_task(payment_lifecycle.run_forever(), name="enejistats-payment-ageing")
    except Exception:
        logger.exception("Payment ageing task was not started")

    app.state.credential_check_task = asyncio.create_task(
        check_default_credentials(globals()), name="enejistats-credential-check"
    )

    logger.info("Application startup complete")

    # Live updates for every dashboard and public page (watches the database, pushes over WebSocket).
    realtime.setup(globals())
    realtime.start()
    yield
    await realtime.stop()
    logger.info("Shutting down Enejistats API...")
    background = [
        getattr(app.state, name, None)
        for name in ("demo_seed_task", "auto_ping_task", "indexnow_task", "payment_ageing_task", "credential_check_task")
    ]
    background = [task for task in background if task is not None and not task.done()]
    for task in background:
        task.cancel()
    if background:
        await asyncio.gather(*background, return_exceptions=True)
    mongo_client.close()
# ============================================================
# SECTION END: APPLICATION LIFESPAN
# ============================================================


# ============================================================
# SECTION START: APPLICATION AND MIDDLEWARE
# ============================================================
app = FastAPI(
    title="Enejistats API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if API_DOCS_ENABLED else None,
    redoc_url="/redoc" if API_DOCS_ENABLED else None,
    openapi_url="/openapi.json" if API_DOCS_ENABLED else None,
)

# Another website cannot act in a signed-in member's name (core/middleware.py).
app.add_middleware(CrossSiteRequestGuard, allowed_origins=CORS_ORIGINS + [os.getenv("PUBLIC_SITE_URL", "")])

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Never send a password hash to a browser (core/middleware.py).
app.add_middleware(PasswordHashScrubMiddleware)

# One address per public page (".html" twins, trailing slashes and other hosts
# answer with a permanent redirect) — see core/seo_canonical.py.
app.add_middleware(seo_canonical.CanonicalAddressMiddleware)

# Browser security headers on every response (core/middleware.py).
app.add_middleware(SecurityHeadersMiddleware)
# ============================================================
# SECTION END: APPLICATION AND MIDDLEWARE
# ============================================================


# ============================================================
# SECTION START: STATIC FILES
# ============================================================
# Old dashboard tab addresses live under /static/...; they are registered BEFORE the
# /static mount because Starlette matches in registration order and a mount registered
# first would swallow them.
from routers import legacy_redirects as _legacy_redirects
app.include_router(_legacy_redirects.router)

# Content-hashed dashboard bundles: registered before the general /static
# mount so they are served with long-lived immutable caching.
app.mount(
    "/static/dist",
    ImmutableStaticFiles(directory=str(_STATIC_DIR / "dist"), check_dir=False),
    name="static-dist",
)
app.mount(
    "/static",
    StaticFiles(directory=str(_STATIC_DIR)),
    name="static",
)
logger.info(f"Static files mounted at '/static' -> {_STATIC_DIR}")
# ============================================================
# SECTION END: STATIC FILES
# ============================================================


# ============================================================
# SECTION START: ROUTER MOUNTS
# Registration order is significant: for two routes with the same method and path the
# first one registered answers. Keep this order when adding a module.
# ============================================================

# -- Real-time channels: /ws/member/{user_id} (signed-in dashboards) and /ws/public (public pages)
from core import websocket as _websocket
from core import realtime
app.include_router(_websocket.router)

# -- Service worker, health, registration configuration, public reference data
from routers import system_routes as _system
app.include_router(_system.router)

# -- HTML pages (public site, dashboards, legacy page addresses)
from routers import page_routes as _pages
app.include_router(_pages.router)

# -- Authentication and registration
from routers import auth as _auth
_auth._setup_dependencies(globals())
app.include_router(_auth.router)
logger.info("auth routes mounted — %d routes", len(_auth.router.routes))

# -- Demo data (idempotent; skipped with SEED_DEMO_DATA=false)
try:
    from seed.runner import run_seed as _run_seed_fn
    async def _run_seed(ctx):
        await _run_seed_fn(ctx)
except ImportError as _seed_import_err:
    logger.warning(f"seed.runner not found — using no-op seed: {_seed_import_err}")
    async def _run_seed(ctx):
        logger.warning("[seed] seed.runner unavailable — no seed data inserted")

# -- Countries, regions and sub-regions
try:
    register_location_routes(app)
    logger.info("location_module routes registered")
except Exception as _le:
    logger.warning(f"location_module registration skipped: {_le}")

# -- Public pricing (/api/public/pricing/*) and the single authenticated payment API
try:
    register_pricing_routes(app)
    setup_payment_api(globals())
    app.include_router(payment_router)
    logger.info("pricing_module pricing + payment routes registered")
except Exception as _pe:
    logger.exception("pricing_module route registration failed: %s", _pe)
    raise

# -- Visitor / public routes
from routers import visitor_public_routes as _vpr
_vpr._setup_dependencies(globals())
app.include_router(_vpr.router)
logger.info("visitor_public_routes mounted — %d routes", len(_vpr.router.routes))

# -- Performance engine (shared by the player, club, scout and content manager dashboards)
performance_engine.setup(globals())

# -- Competitions and player / club levels: one catalogue with canonical IDs
from routers import catalogue_routes as _catalogue
_catalogue.setup(globals())
app.include_router(_catalogue.router)

# -- Player dashboard
from routers import player_dashboard_routes as _pdr
_pdr._setup_dependencies(globals())
app.include_router(_pdr.router)
logger.info("player_dashboard_routes mounted — %d routes", len(_pdr.router.routes))

# -- Search-engine pages: profiles, sitemaps, robots
from routers import seo_routes as _seo
_seo.setup_dependencies(
    globals(),
    profile_page_path=_TEMPLATES_DIR / "player-profile.html",
    # Fixed only when PUBLIC_SITE_URL is set; otherwise each request's own origin is used.
    public_site_url=os.getenv("PUBLIC_SITE_URL", "").strip() or None,
)
app.include_router(_seo.router)

# -- Match pages, fixtures directory and match sitemap (search engines)
from routers import seo_matches as _seo_matches
_seo_matches.setup(globals(), templates_dir=_TEMPLATES_DIR)
app.include_router(_seo_matches.router)

# -- Account deletion requests for scout, agent, data collection officer and supervisor accounts
from routers import account_deletion_routes as _account_deletion_routes
_account_deletion_routes.setup(globals())
app.include_router(_account_deletion_routes.router)

# -- IndexNow: tells Bing and Yandex about new and changed public pages
from routers import seo_indexnow as _seo_indexnow
_seo_indexnow.setup(globals())
app.include_router(_seo_indexnow.router)

# -- Agent dashboard: discovery, then the dashboard itself
from routers import agent_discovery_routes as _agent_disc
_agent_disc._setup_dependencies(globals())
app.include_router(_agent_disc.router)

from routers import agent_dashboard_routes as _agent_dash
_agent_dash._setup_dependencies(globals())
app.include_router(_agent_dash.router)

# -- Club dashboard
from routers import club_dashboard_routes as _cdr
_cdr._setup_dependencies(globals())
app.include_router(_cdr.router)
logger.info("club_dashboard_routes mounted — %d routes", len(_cdr.router.routes))

# -- Match-day lineup management (club-owned, DCO-readable)
from routers import matchday_lineup_routes as _mlr
_mlr._setup_dependencies(globals())
app.include_router(_mlr.router)
logger.info("matchday_lineup_routes mounted — %d routes", len(_mlr.router.routes))

# -- Communications Officer dashboard
from routers import communications_officer as _co
_co._setup_dependencies(globals())
app.include_router(_co.router)

# -- Customer Care dashboard
from routers import customer_care as _cc
_cc._setup_dependencies(globals())
app.include_router(_cc.router)
logger.info("customer_care routes mounted — %d routes", len(_cc.router.routes))

# -- Admin dashboard (also mounts the Match Centre routes)
from routers import admin_dashboard_routes as _admin_dr
_admin_dr._setup_dependencies(globals())
app.include_router(_admin_dr.router)

# -- Pricing management
from routers import pricing_routes as _pricing_r
_pricing_r._setup_dependencies(globals())
app.include_router(_pricing_r.router)
logger.info("pricing_routes mounted — %d routes", len(_pricing_r.router.routes))

# -- Data Collection Officer dashboard
from routers import dco_dashboard_routes as _dco_dashboard
_dco_dashboard._setup_dependencies(globals())
app.include_router(_dco_dashboard.router)
logger.info("dco_dashboard_routes mounted — %d routes", len(_dco_dashboard.router.routes))

# -- Supervisor dashboard
from routers import supervisor_dashboard_routes as _svdr
_svdr._setup_dependencies(globals())
app.include_router(_svdr.router)

# -- Stats tracker (DCO match-day widget)
from routers import stats_tracker_routes as _stats_tracker
_stats_tracker._setup_dependencies(globals())
app.include_router(_stats_tracker.router)
logger.info("stats_tracker_routes mounted — %d routes", len(_stats_tracker.router.routes))

# -- Live match feed (DCO tracker → Livescore / Match Report, WebSocket /ws/live) and DCO notifications
from routers import live_match_service as _live_match
_live_match._setup_dependencies(globals())
app.include_router(_live_match.router)
logger.info("live_match_service mounted — %d routes", len(_live_match.router.routes))

# -- Scout dashboard (watchlist, reports, discovery, notifications)
# Mounted after the core role modules so shared paths keep their existing owner.
from routers import scout_dashboard_routes as _sdr
_sdr._setup_dependencies(globals())
app.include_router(_sdr.router)
logger.info("scout_dashboard_routes mounted — %d routes", len(_sdr.router.routes))

# -- Content manager dashboard and club agreements
from routers import content_manager_dashboard_routes as _cmdr
_cmdr._setup_dependencies(globals())
app.include_router(_cmdr.router)
logger.info("content_manager_dashboard_routes mounted — %d routes", len(_cmdr.router.routes))

from routers import club_agreement_routes as _club_agreements
_club_agreements.setup(globals())
app.include_router(_club_agreements.router, prefix="/api")
# ============================================================
# SECTION END: ROUTER MOUNTS
# ============================================================


# ============================================================
# SECTION START: APPLICATION ENTRY POINT
# ============================================================
if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 8000))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=False)
# ============================================================
# SECTION END: APPLICATION ENTRY POINT
# ============================================================

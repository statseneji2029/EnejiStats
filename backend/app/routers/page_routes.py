"""HTML page routes: public pages, dashboards and legacy page addresses."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse

from core.security import get_optional_current_user
from core.templating import serve_dashboard_shell, serve_html
from services import site_pages


def _seo_routes():
    """Imported on first use: seo_routes is configured by main.py after this module loads."""
    from routers import seo_routes
    return seo_routes


router = APIRouter()
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: ROUTES
# ==============================================================================
@router.head("/")
async def home_head():
    """Accept HEAD / from uptime monitors."""
    return Response(status_code=200)


@router.get("/", response_class=HTMLResponse)
async def home(request: Request):
    try:
        user = await get_optional_current_user(request)

        if user:
            role = user.get("role", "")
            target = {
                "admin": "/admin-dashboard",
                "player": "/player-dashboard",
                "club": "/club-dashboard",
                "agent": "/agent-dashboard",
                "scout": "/scout-dashboard",
                "dco": "/dco-dashboard",
                "supervisor": "/supervisor-dashboard",
                "communication_officer": "/co-dashboard",
                "co": "/co-dashboard",
                "customer_care": "/cc-dashboard",
                "cc": "/cc-dashboard",
                "cc_agent": "/cc-dashboard",
                "content_manager": "/content-manager-dashboard",
                "sub_admin": "/admin-dashboard",
            }.get(role)

            if target:
                return RedirectResponse(url=target)

        return site_pages.render("index")

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Internal server error",
        )


@router.get("/about", response_class=HTMLResponse)
@router.get("/about.html", response_class=HTMLResponse)
async def about_page(request: Request):
    return site_pages.render("about")


@router.get("/browse", response_class=HTMLResponse)
@router.get("/browse.html", response_class=HTMLResponse)
async def browse_page(request: Request):
    return site_pages.render("browse")


@router.get("/leaderboard", response_class=HTMLResponse)
@router.get("/leaderboard.html", response_class=HTMLResponse)
async def leaderboard_page(request: Request):
    return site_pages.render("leaderboard")


@router.get("/contact", response_class=HTMLResponse)
@router.get("/contact.html", response_class=HTMLResponse)
async def contact_page(request: Request):
    return site_pages.render("contact")


@router.get("/pricing", response_class=HTMLResponse)
@router.get("/pricing.html", response_class=HTMLResponse)
async def pricing_page(request: Request):
    return site_pages.render("pricing")


@router.get("/player", response_class=HTMLResponse)
@router.get("/player.html", response_class=HTMLResponse)
async def player_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["player-profile"]["path"], status_code=301)


@router.get("/club-profile", response_class=HTMLResponse)
@router.get("/club-profile.html", response_class=HTMLResponse)
async def club_profile_page(request: Request):
    # /club-profile?id=… moves to the club's own indexable address (/clubs/<id>/<name>).
    moved = await _seo_routes().legacy_club_profile(request)
    return moved or site_pages.render("club-profile")


@router.get("/terms", response_class=HTMLResponse)
@router.get("/terms.html", response_class=HTMLResponse)
async def terms_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["terms-privacy"]["path"], status_code=301)


@router.get("/privacy", response_class=HTMLResponse)
@router.get("/privacy.html", response_class=HTMLResponse)
async def privacy_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["privacy-terms"]["path"], status_code=301)


@router.get("/terms-privacy", response_class=HTMLResponse)
@router.get("/terms-privacy.html", response_class=HTMLResponse)
async def terms_privacy_page():
    return site_pages.render("terms-privacy")


@router.get("/privacy-terms", response_class=HTMLResponse)
@router.get("/privacy-terms.html", response_class=HTMLResponse)
async def privacy_terms_page():
    return site_pages.render("privacy-terms")


@router.get("/venues-subtab", include_in_schema=False)
@router.get("/venues-subtab.html", include_in_schema=False)
async def venues_subtab_page():
    # Venue registration is now a native section of the DCO dashboard.
    return RedirectResponse(url="/dco-dashboard?tab=registration&view=venue", status_code=307)


@router.get("/cookies", response_class=HTMLResponse)
@router.get("/cookies.html", response_class=HTMLResponse)
async def cookies_page(request: Request):
    return site_pages.render("cookies")


@router.get("/competitions", response_class=HTMLResponse)
@router.get("/competitions.html", response_class=HTMLResponse)
async def competitions_page(request: Request):
    return site_pages.render("competitions")


@router.get("/match-report", response_class=HTMLResponse)
@router.get("/match-report.html", response_class=HTMLResponse)
async def match_report_page(request: Request):
    # A match has one address, /matches/<id>/<name>; the old query-string address moves there.
    from routers import seo_matches
    return await seo_matches.match_report(request)


@router.get("/livescore", response_class=HTMLResponse)
@router.get("/livescore.html", response_class=HTMLResponse)
async def livescore_page(request: Request):
    # Today's matches are in the first response so search engines can read and follow them.
    from routers import seo_matches
    return await seo_matches.livescore_page(request)


@router.get("/player-profile", response_class=HTMLResponse)
@router.get("/player-profile.html", response_class=HTMLResponse)
async def player_profile_page(
    request: Request,
    id: str | None = None,
):
    """
    Serve the normal player profile page.

    When a player ID is supplied, preserve the existing SEO/legacy
    profile handling through _seo_routes().legacy_player_profile().
    """
    if id:
        return await _seo_routes().legacy_player_profile(request)

    return site_pages.render("player-profile")


@router.get("/register", response_class=HTMLResponse)
@router.get("/register.html", response_class=HTMLResponse)
async def register_page(request: Request):
    try:
        user = await get_optional_current_user(request)

        if user:
            return RedirectResponse(url="/")

        return site_pages.render("register")

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Internal server error",
        )


@router.get("/login", response_class=HTMLResponse)
@router.get("/login.html", response_class=HTMLResponse)
async def login_page(request: Request):
    try:
        user = await get_optional_current_user(request)

        if user:
            return RedirectResponse(url="/")

        return site_pages.render("login")

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Internal server error",
        )


@router.get("/forgot-password", response_class=HTMLResponse)
@router.get("/forgot-password.html", response_class=HTMLResponse)
async def forgot_password_page(request: Request):
    return site_pages.render("forgot-password")


# Content manager sign-in redirects here (see auth._role_redirect).
@router.get("/content-manager-dashboard", response_class=HTMLResponse)
@router.get("/content-manager-dashboard.html", response_class=HTMLResponse)
async def content_manager_dashboard_page(request: Request):
    # Vite-built Preact dashboard (backend/frontend-src/dashboards/content-manager).
    return serve_dashboard_shell("content-manager")


@router.get("/auth", response_class=HTMLResponse)
@router.get("/auth.html", response_class=HTMLResponse)
async def auth_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["login"]["path"], status_code=301)


@router.get("/search", response_class=HTMLResponse)
@router.get("/search.html", response_class=HTMLResponse)
async def search_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["browse"]["path"], status_code=301)


@router.get("/stats-area", response_class=HTMLResponse)
@router.get("/stats-area.html", response_class=HTMLResponse)
async def stats_area_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["browse"]["path"], status_code=301)


# /stats/browse is retained as an existing alias.
@router.get("/stats/browse", response_class=HTMLResponse)
@router.get("/player-stats", response_class=HTMLResponse)
@router.get("/player-stats.html", response_class=HTMLResponse)
async def player_stats_page(request: Request):
    return RedirectResponse(url=site_pages.PAGES["browse"]["path"], status_code=301)


@router.get("/stats-tracker", include_in_schema=False)
@router.get("/stats-tracker.html", include_in_schema=False)
async def stats_tracker_page():
    # The stats tracker is now a native tab of the DCO dashboard.
    return RedirectResponse(url="/dco-dashboard?tab=tracker", status_code=307)


@router.get("/stats-tab", include_in_schema=False)
@router.get("/stats-tab.html", include_in_schema=False)
async def stats_tab_page(request: Request):
    # The stats page is now a native tab of the player dashboard.
    return RedirectResponse(url="/player-dashboard?tab=stats", status_code=307)


@router.get("/register-subtab", include_in_schema=False)
@router.get("/register-subtab.html", include_in_schema=False)
async def register_subtab_page():
    # Registration is now a native tab of the DCO dashboard.
    return RedirectResponse(url="/dco-dashboard?tab=registration", status_code=307)


@router.get("/dco-finance-activity", include_in_schema=False)
@router.get("/dco-finance-activity.html", include_in_schema=False)
async def dco_finance_activity_page():
    # Finance & Activity is now a native tab of the DCO dashboard.
    return RedirectResponse(url="/dco-dashboard?tab=finance", status_code=307)


@router.get("/payment-center", response_class=HTMLResponse)
@router.get("/payment-center.html", response_class=HTMLResponse)
async def payment_center_page():
    return serve_html("payment-center.html")


@router.get("/payouts", response_class=HTMLResponse)
@router.get("/payouts.html", response_class=HTMLResponse)
async def payouts_page():
    # Now a section of the admin dashboard.
    return RedirectResponse(url="/admin-dashboard?page=payouts", status_code=307)


@router.get("/stats-requests", response_class=HTMLResponse)
@router.get("/stats-requests.html", response_class=HTMLResponse)
async def stats_requests_page():
    # Now a section of the admin dashboard.
    return RedirectResponse(url="/admin-dashboard?page=stats-requests", status_code=307)


@router.get("/scout-assignments", response_class=HTMLResponse)
@router.get("/scout-assignments.html", response_class=HTMLResponse)
async def scout_assignments_page():
    # Now a section of the admin dashboard.
    return RedirectResponse(url="/admin-dashboard?page=assignments", status_code=307)


@router.get("/background-checks", response_class=HTMLResponse)
@router.get("/background-checks.html", response_class=HTMLResponse)
async def background_checks_page():
    # Now a section of the admin dashboard.
    return RedirectResponse(url="/admin-dashboard?page=background", status_code=307)


@router.get("/bank-accounts", response_class=HTMLResponse)
@router.get("/bank-accounts.html", response_class=HTMLResponse)
async def bank_accounts_page():
    # Now a section of the admin dashboard.
    return RedirectResponse(url="/admin-dashboard?page=bank", status_code=307)


@router.get("/match-centre", include_in_schema=False)
@router.get("/match-centre.html", include_in_schema=False)
async def match_centre_page(request: Request):
    # Match Centre is now a native tab of the player dashboard.
    return RedirectResponse(url="/player-dashboard?tab=matchcentre", status_code=307)


@router.get("/club/matchday-lineup", include_in_schema=False)
async def club_matchday_lineup_page(request: Request, match_id: str = ""):
    # The lineup manager is now a native view of the club dashboard's Match Centre.
    # Old links (e.g. notification action URLs) keep working and still open the right match.
    from urllib.parse import urlencode
    params = {"tab": "match-centre", "view": "matchday-lineup"}
    if match_id:
        params["match_id"] = match_id
    return RedirectResponse(url="/club-dashboard?" + urlencode(params), status_code=307)


@router.get("/dco/matchday-lineups", include_in_schema=False)
async def dco_matchday_lineups_page(request: Request, match_id: str = "", assignment_id: str = ""):
    # The lineup viewer is now part of the DCO dashboard's Assignments tab.
    from urllib.parse import urlencode
    params = {"tab": "assignments"}
    if match_id:
        params["match_id"] = match_id
    if assignment_id:
        params["assignment_id"] = assignment_id
    return RedirectResponse(url="/dco-dashboard?" + urlencode(params), status_code=307)


@router.get("/club-results-refined", response_class=HTMLResponse)
@router.get("/club-results-refined.html", response_class=HTMLResponse)
async def club_results_refined_page():
    return serve_html("club-results-refined.html")


@router.get("/club-dashboard-stats", include_in_schema=False)
@router.get("/club-dashboard-stats.html", include_in_schema=False)
async def club_dashboard_stats_page():
    return RedirectResponse(url="/club-dashboard?tab=stats", status_code=307)


@router.get("/club-dashboard-squad", include_in_schema=False)
@router.get("/club-dashboard-squad.html", include_in_schema=False)
async def club_dashboard_squad_page():
    return RedirectResponse(url="/club-dashboard?tab=squad", status_code=307)


@router.get("/club-dashboard-operations", include_in_schema=False)
@router.get("/club-dashboard-operations.html", include_in_schema=False)
async def club_dashboard_operations_page():
    return RedirectResponse(url="/club-dashboard?tab=match-centre", status_code=307)


@router.get("/admin-dashboard", response_class=HTMLResponse)
@router.get("/admin-dashboard.html", response_class=HTMLResponse)
async def admin_dashboard(request: Request):
    return serve_dashboard_shell("admin")


@router.get("/admin-dashboard2", response_class=HTMLResponse)
@router.get("/admin-dashboard2.html", response_class=HTMLResponse)
async def admin_dashboard2(request: Request):
    # The second admin console was merged into /admin-dashboard.
    return RedirectResponse(url="/admin-dashboard", status_code=307)


@router.get("/player-dashboard", response_class=HTMLResponse)
@router.get("/player-dashboard.html", response_class=HTMLResponse)
async def player_dashboard(request: Request, id: str | None = None):
    return serve_dashboard_shell("player")


@router.get("/club-dashboard", response_class=HTMLResponse)
@router.get("/club-dashboard.html", response_class=HTMLResponse)
async def club_dashboard(request: Request):
    return serve_dashboard_shell("club")


@router.get("/scout-dashboard", response_class=HTMLResponse)
@router.get("/scout-dashboard.html", response_class=HTMLResponse)
async def scout_dashboard(request: Request):
    # Vite-built Preact dashboard (backend/frontend-src/dashboards/scout).
    return serve_dashboard_shell("scout")


@router.get("/dco-dashboard", response_class=HTMLResponse)
@router.get("/dco-dashboard.html", response_class=HTMLResponse)
async def dco_dashboard(request: Request):
    return serve_dashboard_shell("dco")


@router.get("/supervisor-dashboard", response_class=HTMLResponse)
@router.get("/supervisor-dashboard.html", response_class=HTMLResponse)
async def supervisor_dashboard(request: Request):
    return serve_dashboard_shell("supervisor")


@router.get("/co-dashboard", response_class=HTMLResponse)
@router.get("/co-dashboard.html", response_class=HTMLResponse)
@router.get("/communication-dashboard", response_class=HTMLResponse)
@router.get("/communications-officer-dashboard", response_class=HTMLResponse)
@router.get("/communications-officer-dashboard.html", response_class=HTMLResponse)
async def co_dashboard(request: Request):
    # Vite-built Preact dashboard (backend/frontend-src/dashboards/co).
    return serve_dashboard_shell("co")


@router.get("/cc-dashboard", response_class=HTMLResponse)
@router.get("/cc-dashboard.html", response_class=HTMLResponse)
@router.get("/customer-care-dashboard", response_class=HTMLResponse)
@router.get("/customer-care-dashboard.html", response_class=HTMLResponse)
async def cc_dashboard(request: Request):
    # Vite-built Preact dashboard (backend/frontend-src/dashboards/cc).
    return serve_dashboard_shell("cc")


@router.get("/agent-dashboard", response_class=HTMLResponse)
@router.get("/agent-dashboard.html", response_class=HTMLResponse)
async def serve_agent_dashboard(request: Request):
    return serve_dashboard_shell("agent")
# SECTION END: ROUTES

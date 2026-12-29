"""Old dashboard tab addresses, redirected to the matching section of the rebuilt dashboards."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from fastapi import APIRouter, HTTPException
from fastapi.responses import RedirectResponse
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
router = APIRouter()
_ADMIN_LEGACY_TAB_PAGES = {
    "admin-overview-dashboard": "overview", "admin-dashboard": "overview",
    "admin-users": "users", "admin-sub-admins": "staff",
    "admin-subscriptions": "subscriptions", "admin-trials": "trials",
    "admin-receipts": "receipts", "admin-payments": "payments",
    "admin-tokens": "tokens", "admin-payouts": "payouts",
    "admin-dco-tiers": "dco-tiers", "admin-stats-requests": "stats-requests",
    "admin-assignments": "assignments", "admin-match-centre": "match-centre",
    "admin-background-checks": "background-checks", "admin-bank-accounts": "bank-accounts",
    "admin-broadcasts": "broadcasts", "admin-support": "support", "admin-settings": "settings",
}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: ROUTES
# ==============================================================================
@router.get("/static/admin-dashboard/tabs/{tab_name}.html", include_in_schema=False)
async def redirect_legacy_admin_tab(tab_name: str):
    page = _ADMIN_LEGACY_TAB_PAGES.get(tab_name) or _ADMIN_LEGACY_TAB_PAGES.get(f"admin-{tab_name}")
    if not page:
        raise HTTPException(status_code=404, detail="Dashboard tab not found")
    return RedirectResponse(url=f"/admin-dashboard?page={page}", status_code=307)


# Old agent / scout tab addresses (those dashboards used iframes and one long
# page) open the matching section of the rebuilt dashboards.
_AGENT_LEGACY_TABS = {
    "overview": "overview", "profile": "account", "players": "players", "reports": "reports",
    "contracts": "contracts", "find": "find", "subscription": "subscription",
    "notifications": "notifications", "assignments": "players",
}


@router.get("/static/agent-dashboard/tabs/{tab_filename}", include_in_schema=False)
async def agent_legacy_tab(tab_filename: str):
    name = tab_filename.removeprefix("agent-").removesuffix(".html")
    return RedirectResponse(f"/agent-dashboard?tab={_AGENT_LEGACY_TABS.get(name, 'overview')}", status_code=302)


_SUPERVISOR_LEGACY_TABS = {
    "overview": "overview", "matchday": "matches", "matchday-control": "matches", "assignments": "matches",
    "sup-assignments": "matches", "monitoring": "live", "live-monitoring": "live", "team": "team", "my-dcos": "team",
    "approvals": "review", "pending-approvals": "review", "history": "review", "submissions-history": "review",
    "earnings": "earnings", "sup-payout": "earnings", "communications": "messages", "notifications": "messages",
    "support": "messages", "profile": "account", "settings": "account", "subscription": "account",
}


@router.get("/static/supervisor-dashboard/tabs/{tab_filename}", include_in_schema=False)
async def supervisor_legacy_tab(tab_filename: str):
    name = tab_filename.removeprefix("supervisor-").removesuffix(".html")
    return RedirectResponse(f"/supervisor-dashboard?tab={_SUPERVISOR_LEGACY_TABS.get(name, 'overview')}", status_code=302)
# SECTION END: ROUTES

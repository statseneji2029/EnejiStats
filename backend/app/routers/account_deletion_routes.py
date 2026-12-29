"""Account deletion requests for every self-registered account type.

    GET    /api/account/deletion     the signed-in account's latest request, or {"request": null}
    POST   /api/account/deletion     {"reason": "..."}  ask for the account to be deleted
    DELETE /api/account/deletion     withdraw a request that has not been decided yet

The signed-in account is taken from the session, never from the address, so one
account can never read or change another account's request. Scout, agent, data
collection officer and supervisor dashboards use these routes; the player and
club dashboards keep their own (/api/player/{uid}/account-deletion and
/api/club/{uid}/account-deletion), which follow the same rules in
account_deletion.py. Staff accounts are refused with 403.

    import account_deletion_routes
    account_deletion_routes.setup(globals())
    app.include_router(account_deletion_routes.router)
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from services import account_deletion
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
router = APIRouter(prefix="/api/account", tags=["Account deletion"])

_ctx: Dict[str, Any] = {}


def setup(main_globals: dict) -> None:
    for name in ("database", "notifications_collection", "get_current_user", "role_collection",
                 "ROLE_COLLECTION_MAP", "logger"):
        _ctx[name] = main_globals.get(name)


class DeletionBody(BaseModel):
    reason: str = ""
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _display_name(user: dict) -> str:
    for key in ("club_name", "full_name", "name"):
        if str(user.get(key) or "").strip():
            return str(user[key]).strip()
    parts = [str(user.get(key) or "").strip() for key in ("first_name", "last_name")]
    return " ".join(part for part in parts if part)


async def _account(request: Request) -> Tuple[dict, str, str, Any, str]:
    """(user, role, public id, role collection, id field) of the signed-in, eligible account."""
    user = await _ctx["get_current_user"](request)
    try:
        role = account_deletion.require_eligible(user.get("role") or user.get("user_type"))
    except account_deletion.DeletionRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    _, id_field = _ctx["ROLE_COLLECTION_MAP"][role]
    public_id = str(user.get(id_field) or user.get("user_id") or user.get("unique_id") or "")
    if not public_id:
        raise HTTPException(status_code=400, detail="Your account has no identifier yet. Please contact support.")
    return user, role, public_id, _ctx["role_collection"](role), id_field


def _account_filter(id_field: str, public_id: str) -> dict:
    return {"$or": [{id_field: public_id}, {"user_id": public_id}]}
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: ROUTES
# ==============================================================================
@router.get("/deletion")
async def get_deletion_request(request: Request):
    _, _, public_id, _, _ = await _account(request)
    return JSONResponse(account_deletion.public_state(
        await account_deletion.latest_request(_ctx["database"], public_id)))


@router.post("/deletion")
async def request_deletion(request: Request, body: Optional[DeletionBody] = None):
    """Record the request with its written reason. The account stays active until an administrator approves it."""
    user, role, public_id, collection, id_field = await _account(request)
    now = _now()
    try:
        record = await account_deletion.submit_request(
            _ctx["database"], _ctx["notifications_collection"], user_id=public_id, user_type=role,
            name=_display_name(user) or public_id, email=str(user.get("email") or ""),
            reason=(body.reason if body else ""), now=now,
        )
        await collection.update_one(
            _account_filter(id_field, public_id), {"$set": {**account_deletion.user_flags(record), "updated_at": now}})
    except account_deletion.DeletionRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    except HTTPException:
        raise
    except Exception:
        if _ctx.get("logger"):
            _ctx["logger"].exception("Account deletion request failed for %s:%s", role, public_id)
        raise HTTPException(status_code=500, detail="Your request could not be submitted. Please try again.")
    return JSONResponse({
        "success": True,
        "message": ("Your account deletion request has been sent to the EnejiStats team. "
                    "Your account stays active until an administrator confirms it."),
        **account_deletion.public_state(record),
    })


@router.delete("/deletion")
async def withdraw_deletion(request: Request):
    """Withdraw a request that has not been decided yet."""
    _, _, public_id, collection, id_field = await _account(request)
    now = _now()
    try:
        record = await account_deletion.withdraw_request(_ctx["database"], public_id, now)
        await collection.update_one(
            _account_filter(id_field, public_id),
            {"$unset": account_deletion.CLEAR_USER_FLAGS, "$set": {"updated_at": now}})
    except account_deletion.DeletionRequestError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
    return JSONResponse({"success": True, "message": "Your deletion request has been withdrawn.",
                         **account_deletion.public_state(record)})
# SECTION END: ROUTES

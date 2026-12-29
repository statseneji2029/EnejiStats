"""Shared seed helpers aligned with the EnejiStats main.py runtime.

The runner injects main.py globals through setup(). No application/auth logic is
reimplemented here: IDs and password hashing are delegated to main.py.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import logging
from datetime import timedelta, datetime, timezone
from typing import Any, Dict
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
logger = logging.getLogger(__name__)
_ctx: Dict[str, Any] = {}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def setup(ctx: Dict[str, Any]) -> None:
    global _ctx
    _ctx = ctx or {}


def now_utc():
    serializer = _ctx.get("MongoSerializer")
    if serializer and hasattr(serializer, "now_utc"):
        return serializer.now_utc()
    fn = _ctx.get("now_utc") or _ctx.get("utc_now")
    if callable(fn):
        return fn()
    return datetime.now(timezone.utc)


def hash_pw(plain: str) -> str:
    fn = _ctx.get("hash_password") or _ctx.get("hash_pw")
    if not callable(fn):
        raise RuntimeError("main.py hash_password() was not injected into seed utils")
    return fn(plain)


async def gen_id(user_type: str, level: str = "") -> str:
    fn = _ctx.get("generate_user_id") or _ctx.get("gen_id")
    if not callable(fn):
        raise RuntimeError("main.py generate_user_id() was not injected into seed utils")
    try:
        value = fn(user_type, level) if level else fn(user_type)
    except TypeError:
        value = fn(user_type)
    import inspect
    if inspect.isawaitable(value):
        value = await value
    if not value:
        raise RuntimeError(f"main.py returned an empty ID for role {user_type}")
    return str(value)


def get_collection(name: str):
    return _ctx.get(name)


async def upsert_token_wallet(token_collection, id_field: str, unique_id: str,
                              balance: int = 5) -> None:
    if token_collection is None or not unique_id:
        return
    now = now_utc()
    existing = await token_collection.find_one({id_field: unique_id})
    if existing:
        return
    await token_collection.insert_one({
        id_field: unique_id,
        "balance": balance,
        "expiry_date": now + timedelta(days=365),
        "created_at": now,
        "updated_at": now,
    })
# SECTION END: HELPERS

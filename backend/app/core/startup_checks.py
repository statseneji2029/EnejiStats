"""Start-up safety checks.

The demo seed creates three staff accounts with published passwords so that a fresh
installation can be opened at once. On a live deployment those passwords must not stay:

    SEED_ADMIN_PASSWORD   administrator          (admin@enejistats.com)
    SEED_CO_PASSWORD      communications officer (co@enejistats.com)
    SEED_CC_PASSWORD      customer care          (cc@enejistats.com)

When one of these variables is set and the account still has its published password, the
password is replaced by the configured one. When it is not set, a warning is logged at every
start until the password has been changed.
"""

# ============================================================
# SECTION START: IMPORTS AND PUBLISHED DEFAULTS
# ============================================================
import asyncio
import os
from typing import Any, Dict

# (e-mail, collection name in main.py, published password, environment variable)
DEFAULT_STAFF_ACCOUNTS = (
    ("admin@enejistats.com", "admins_collection", "admin123", "SEED_ADMIN_PASSWORD"),
    ("co@enejistats.com", "communication_officers_collection", "CO@EnejiStats2026!", "SEED_CO_PASSWORD"),
    ("cc@enejistats.com", "customer_care_collection", "CC@EnejiStats2026!", "SEED_CC_PASSWORD"),
)
_PASSWORD_FIELDS = ("password_hash", "password", "hashed_password", "hashed_pw")
# ============================================================
# SECTION END: IMPORTS AND PUBLISHED DEFAULTS
# ============================================================


# ============================================================
# SECTION START: DEFAULT CREDENTIAL CHECK
# ============================================================
async def check_default_credentials(main_globals: Dict[str, Any], wait_seconds: float = 20.0) -> None:
    """Warn about (or replace) staff passwords that are still the published defaults."""
    logger = main_globals["logger"]
    verify_password = main_globals["verify_password"]
    hash_password = main_globals["hash_password"]
    try:
        await asyncio.sleep(wait_seconds)          # let a first start create the accounts
        for email, collection_name, published, variable in DEFAULT_STAFF_ACCOUNTS:
            collection = main_globals.get(collection_name)
            if collection is None:
                continue
            account = await collection.find_one({"email": email})
            if not account:
                continue
            stored = [account[f] for f in _PASSWORD_FIELDS if isinstance(account.get(f), str) and account[f].strip()]
            if not any(verify_password(published, value.strip()) for value in stored):
                continue
            configured = os.getenv(variable, "").strip()
            if configured and configured != published:
                fresh = hash_password(configured)
                await collection.update_one(
                    {"_id": account["_id"]},
                    {"$set": {field: fresh for field in _PASSWORD_FIELDS if account.get(field)} or {"password_hash": fresh}},
                )
                logger.warning("SECURITY: the published default password of %s was replaced by %s.", email, variable)
            else:
                logger.warning(
                    "SECURITY: %s still has its published default password. Change it now, or set %s "
                    "and restart: anyone who has seen the project files can sign in to this account.",
                    email, variable,
                )
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("Default credential check could not be completed: %s", exc)
# ============================================================
# SECTION END: DEFAULT CREDENTIAL CHECK
# ============================================================

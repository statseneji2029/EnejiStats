"""
pricing_routes.py
=================
EnejiStats — Admin Pricing Management API Routes.

Architecture
------------
- Uses APIRouter (NOT app = FastAPI())
- Module-level placeholders set in _setup_dependencies(main_globals)
- Mount in main.py AFTER admin_dashboard_routes:
      import pricing_routes as _pricing_r
      _pricing_r._setup_dependencies(globals())
      app.include_router(_pricing_r.router)

Endpoints
---------
GET    /api/admin/pricing/config               Full pricing config (subscription, tokens, DCO/sup rates)
PATCH  /api/admin/pricing/config               Update any part of the pricing config (with invariant checks)
GET    /api/admin/pricing/countries            All country multipliers (defaults + overrides)
PATCH  /api/admin/pricing/country/{code}       Update a single country multiplier
DELETE /api/admin/pricing/country/{code}       Reset a country multiplier to the default
GET    /api/admin/pricing/regions              Region groups with current effective multipliers
PATCH  /api/admin/pricing/region/{region}      Apply a multiplier to all countries in a region
POST   /api/admin/pricing/bulk-preview         Preview what a bulk multiplier would produce
POST   /api/admin/pricing/bulk-apply           Commit a bulk price multiplier to the DB
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import asyncio
import copy
import math
import hashlib
import secrets
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
# SECTION END: IMPORTS AND SETUP

# ==============================================================================
# SECTION START: MODULE-LEVEL PLACEHOLDERS — set in _setup_dependencies()
# ==============================================================================

logger                       = None
MongoSerializer              = None
get_admin_user               = None
platform_settings_collection = None
admins_collection            = None
verify_password               = None
activity_history_collection  = None

# pricing_service is replaced at startup with a DB-loaded instance
pricing_service              = None

# Import module-level pricing constants (always available)
# In the top-level import block (where the other pricing_module imports already are):
from services.pricing_module import (
    DEFAULT_COUNTRY_MULTIPLIERS,
    DEFAULT_SUBSCRIPTION_PRICES,
    DEFAULT_DCO_RATES,
    DEFAULT_SUPERVISOR_RATES,
    TOKEN_PACKAGES,
    FLAT_TOKEN_COSTS,
    PLAYER_STATS_REQUEST_TOKENS,
    CLUB_STATS_REQUEST_TOKENS,
    SCOUT_TOKEN_COSTS,
    DCO_TOKEN_COSTS,
    AGENT_TOKEN_COSTS,
    DCO_REGISTRATION_TOKEN_COSTS,
    DCO_BIO_UPDATE_TOKEN_COSTS,
    REGION_GROUPS,
    COUNTRY_CODE_TO_NAME,
    CANONICAL_LEVELS,
    PLAYER_LEVELS_CONFIG,
    CANONICAL_PLAN_KEYS,
    normalize_level,
    normalize_plan_key,
    PricingService,
    _assert_price_invariants,   # ← ADD THIS LINE
)

_DEPS_READY = False
# SECTION END: MODULE-LEVEL PLACEHOLDERS — set in _setup_dependencies()

# ==============================================================================
# SECTION START: ROUTER
# ==============================================================================

router = APIRouter()

DEFAULT_TOKEN_COSTS = {
    "player_stats": PLAYER_STATS_REQUEST_TOKENS,
    "club_stats": CLUB_STATS_REQUEST_TOKENS,
    "flat": FLAT_TOKEN_COSTS,
    "role_costs": {
        "scout": SCOUT_TOKEN_COSTS,
        "dco": DCO_TOKEN_COSTS,
        "agent": AGENT_TOKEN_COSTS,
    },
}
# SECTION END: ROUTER

# ==============================================================================
# SECTION START: DEPENDENCY INJECTION
# ==============================================================================

def _setup_dependencies(main_globals: dict) -> None:
    global _DEPS_READY
    global logger, MongoSerializer, get_admin_user
    global platform_settings_collection, admins_collection
    global activity_history_collection, pricing_service
    global verify_password

    g = main_globals
    logger                       = g.get("logger")
    MongoSerializer              = g.get("MongoSerializer")
    get_admin_user               = g.get("get_admin_user")
    platform_settings_collection = g.get("platform_settings_collection")
    admins_collection            = g.get("admins_collection")
    activity_history_collection  = g.get("activity_history_collection")
    pricing_service              = g.get("pricing_service")
    verify_password               = g.get("verify_password")
    _DEPS_READY = True
    if logger:
        logger.info("[pricing_routes] Dependencies injected — %d routes registered", len(router.routes))
# SECTION END: DEPENDENCY INJECTION


# ==============================================================================
# SECTION START: INTERNAL HELPERS
# ==============================================================================

def _now() -> datetime:
    return MongoSerializer.now_utc()


def _log(actor_id: str, atype: str, desc: str) -> None:
    async def _inner():
        try:
            await activity_history_collection.insert_one({
                "actor_id":    actor_id,
                "actor_role":  "admin",
                "type":        atype,
                "description": desc,
                "created_at":  _now(),
            })
        except Exception:
            pass
    if activity_history_collection is not None:
        asyncio.ensure_future(_inner())


async def _require_admin(request: Request) -> dict:
    """Require the canonical active Admin identity from main.py."""
    if not callable(get_admin_user):
        raise HTTPException(status_code=503, detail="Admin auth service not ready")
    return await get_admin_user(request)

def _admin_record_query(admin: dict) -> dict:
    """Resolve the persisted administrator record for re-authentication."""
    admin_id = str(admin.get("admin_id") or admin.get("user_id") or "")
    email = str(admin.get("email") or "").strip().lower()
    if admin_id:
        # Bind confirmation to the authenticated account's stable public ID;
        # do not allow an email alias to select a different administrator.
        return {"$or": [{"admin_id": admin_id}, {"user_id": admin_id}]}
    if email:
        return {"email": email}
    if admin.get("_id") is not None:
        return {"_id": admin["_id"]}
    raise HTTPException(status_code=401, detail="Authenticated admin identity is incomplete")


def _reauth_digest(token: str) -> str:
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


async def _consume_pricing_reauth(request: Request, admin: dict) -> None:
    """Require a fresh, single-use password confirmation for every pricing write."""
    token = request.headers.get("X-Pricing-Reauth-Token", "").strip()
    if not token or len(token) > 512:
        raise HTTPException(status_code=428, detail="Confirm your administrator password before changing pricing")
    if admins_collection is None:
        raise HTTPException(status_code=503, detail="Administrator store is unavailable")
    query = _admin_record_query(admin)
    record = await admins_collection.find_one(query)
    if not record or not record.get("pricing_reauth_hash"):
        raise HTTPException(status_code=401, detail="Pricing confirmation expired. Please confirm your password again")
    expected = str(record.get("pricing_reauth_hash") or "")
    supplied = _reauth_digest(token)
    expires = record.get("pricing_reauth_expires_at")
    now = _now()
    if expires is not None and getattr(expires, "tzinfo", None) is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if getattr(now, "tzinfo", None) is None:
        now = now.replace(tzinfo=timezone.utc)
    if expected != supplied or not expires or expires <= now:
        raise HTTPException(status_code=401, detail="Pricing confirmation is invalid or expired")
    # Atomic compare-and-consume prevents replay and concurrent reuse.
    result = await admins_collection.update_one(
        {"_id": record.get("_id"), "pricing_reauth_hash": expected,
         "pricing_reauth_expires_at": {"$gt": _now()}},
        {"$unset": {"pricing_reauth_hash": "", "pricing_reauth_expires_at": ""}},
    )
    if not getattr(result, "modified_count", 0):
        raise HTTPException(status_code=401, detail="Pricing confirmation has already been used")


@router.post("/api/admin/pricing/reauth")
async def confirm_pricing_admin(request: Request):
    """Verify the current administrator's password and issue a short-lived, single-use confirmation."""
    admin = await _require_admin(request)
    if admins_collection is None or not callable(verify_password):
        raise HTTPException(status_code=503, detail="Administrator verification service is unavailable")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    password = str((body or {}).get("password") or "")
    email_input = str((body or {}).get("email") or "").strip().lower()
    if not password:
        raise HTTPException(status_code=422, detail="Administrator password is required")
    session_email = str(admin.get("email") or "").strip().lower()
    if email_input and session_email and email_input != session_email:
        raise HTTPException(status_code=401, detail="Enter the email address of the signed-in administrator")
    record = await admins_collection.find_one(_admin_record_query(admin))
    if not record or not record.get("is_active", True):
        raise HTTPException(status_code=403, detail="Administrator account is unavailable")
    stored = record.get("password_hash") or record.get("password") or record.get("hashed_password") or record.get("hashed_pw") or ""
    try:
        valid = bool(stored) and bool(verify_password(password, stored))
    except Exception:
        valid = False
    if not valid:
        raise HTTPException(status_code=401, detail="Administrator password is incorrect")
    token = secrets.token_urlsafe(32)
    expiry = _now() + timedelta(minutes=3)
    await admins_collection.update_one(
        {"_id": record.get("_id")},
        {"$set": {"pricing_reauth_hash": _reauth_digest(token),
                  "pricing_reauth_expires_at": expiry}},
    )
    return JSONResponse({"success": True, "reauth_token": token, "expires_in": 180})


async def _load_platform_doc() -> dict:
    """Load the platform settings document from MongoDB."""
    if platform_settings_collection is None:
        raise HTTPException(status_code=503, detail="Pricing settings database is unavailable")
    try:
        doc = await platform_settings_collection.find_one({"key": "platform"})
    except Exception as exc:
        if logger:
            logger.exception("Failed to read platform pricing settings")
        raise HTTPException(status_code=503, detail="Unable to load pricing settings") from exc
    return doc or {}


async def _save_platform_doc(updates: dict, admin_id: str) -> None:
    global pricing_service
    if platform_settings_collection is None:
        raise HTTPException(status_code=503, detail="Pricing settings database is unavailable")
    updates = copy.deepcopy(updates)
    updates["key"] = "platform"
    updates["updated_at"] = _now()
    updates["updated_by"] = admin_id
    try:
        await platform_settings_collection.update_one(
            {"key": "platform"}, {"$set": updates}, upsert=True
        )
    except Exception as exc:
        if logger:
            logger.exception("Failed to persist pricing settings")
        raise HTTPException(status_code=503, detail="Unable to save pricing settings") from exc
    # Reload the singleton from the updated doc
    doc = await platform_settings_collection.find_one({"key": "platform"})
    if doc:
        new_service = PricingService.from_db_settings(doc)
        # Preserve the shared singleton object: main.py and dashboard routers
        # received this object by reference during startup dependency injection.
        if pricing_service is not None:
            pricing_service.__dict__.update(new_service.__dict__)
        else:
            pricing_service = new_service
        from services import pricing_module as _pm_ref
        _pm_ref.pricing_service = pricing_service
          
def _validate_nonnegative_numbers(value: Any, path: str) -> None:
    """Recursively reject booleans, non-numeric values and negative pricing."""
    if isinstance(value, dict):
        for key, child in value.items():
            _validate_nonnegative_numbers(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _validate_nonnegative_numbers(child, f"{path}[{index}]")
    elif isinstance(value, bool):
        raise HTTPException(status_code=422, detail=f"{path} must be a non-negative number")
    elif isinstance(value, (int, float)):
        if not math.isfinite(float(value)) or float(value) < 0:
            raise HTTPException(status_code=422, detail=f"{path} must be finite and non-negative")
    else:
        raise HTTPException(status_code=422, detail=f"{path} must contain only numeric pricing values")


def _validate_subscription_pricing(prices: Any) -> None:
    if not isinstance(prices, dict):
        raise HTTPException(status_code=422, detail="subscription_pricing must be an object")
    required_roles = ("player", "club", "scout", "agent", "dco")
    for role in required_roles:
        role_data = prices.get(role)
        if not isinstance(role_data, dict):
            raise HTTPException(status_code=422, detail=f"subscription_pricing.{role} is required")
        levelled = role in ("player", "club")
        required_keys = CANONICAL_LEVELS if levelled else ["monthly"]
        if levelled:
            for level in CANONICAL_LEVELS:
                tier = role_data.get(level)
                if not isinstance(tier, dict):
                    raise HTTPException(status_code=422, detail=f"subscription_pricing.{role}.{level} is required")
                for plan in CANONICAL_PLAN_KEYS:
                    value = tier.get(plan)
                    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)) or float(value) <= 0:
                        raise HTTPException(status_code=422, detail=f"Invalid subscription price: {role}/{level}/{plan}")
        else:
            for plan in CANONICAL_PLAN_KEYS:
                value = role_data.get(plan)
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)) or float(value) <= 0:
                    raise HTTPException(status_code=422, detail=f"Invalid subscription price: {role}/{plan}")


def _validate_tier_rates(rates: Any, field_name: str) -> None:
    if not isinstance(rates, dict):
        raise HTTPException(status_code=422, detail=f"{field_name} must be an object")
    for tier in ("tier1", "tier2", "tier3"):
        values = rates.get(tier)
        if not isinstance(values, dict):
            raise HTTPException(status_code=422, detail=f"{field_name}.{tier} is required")
        required = set(CANONICAL_LEVELS) | {"club"}
        if not required.issubset(set(values)):
            raise HTTPException(status_code=422, detail=f"{field_name}.{tier} must define all levels and club")
        _validate_nonnegative_numbers(values, f"{field_name}.{tier}")


def _validate_country_multipliers(values: Any) -> None:
    if not isinstance(values, dict):
        raise HTTPException(status_code=422, detail="country_multipliers must be an object")
    for code, multiplier in values.items():
        code = str(code).upper()
        if code not in COUNTRY_CODE_TO_NAME:
            raise HTTPException(status_code=422, detail=f"Unknown country code: {code}")
        if isinstance(multiplier, bool):
            raise HTTPException(status_code=422, detail=f"Invalid country multiplier for {code}")
        try:
            number = float(multiplier)
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail=f"Invalid country multiplier for {code}")
        if not math.isfinite(number) or not 0.01 <= number <= 100:
            raise HTTPException(status_code=422, detail=f"Country multiplier for {code} must be between 0.01 and 100")


def _validate_token_packages(packages: Any) -> None:
    if not isinstance(packages, dict) or not packages:
        raise HTTPException(status_code=422, detail="token_packages must be a non-empty role map")
    required_roles = {"player", "club", "scout", "agent", "dco"}
    if not required_roles.issubset(set(packages)):
        raise HTTPException(status_code=422, detail=f"token_packages must define: {sorted(required_roles)}")
    for role in ("player", "club"):
        role_levels = packages.get(role) or {}
        missing_levels = set(CANONICAL_LEVELS) - set(role_levels)
        if missing_levels:
            raise HTTPException(status_code=422, detail=f"token_packages.{role} is missing levels: {sorted(missing_levels)}")
    for role in ("scout", "agent", "dco"):
        if "default" not in (packages.get(role) or {}):
            raise HTTPException(status_code=422, detail=f"token_packages.{role}.default is required")
    for role, levels in packages.items():
        if not isinstance(levels, dict) or not levels:
            raise HTTPException(status_code=422, detail=f"token_packages.{role} must be a level/default map")
        for level, rows in levels.items():
            if not isinstance(rows, list) or not rows:
                raise HTTPException(status_code=422, detail=f"token_packages.{role}.{level} must be a non-empty list")
            seen_tokens = set()
            seen_keys = set()
            for index, package in enumerate(rows):
                path = f"token_packages.{role}.{level}[{index}]"
                if not isinstance(package, dict):
                    raise HTTPException(status_code=422, detail=f"{path} must be an object")
                try:
                    tokens = int(package.get("tokens"))
                    price = float(package.get("price", package.get("amount")))
                except (TypeError, ValueError):
                    raise HTTPException(status_code=422, detail=f"{path} requires numeric tokens and price")
                if isinstance(package.get("tokens"), bool) or tokens <= 0 or float(package.get("tokens")) != tokens:
                    raise HTTPException(status_code=422, detail=f"{path}.tokens must be a positive integer")
                if not math.isfinite(price) or price <= 0 or not price.is_integer():
                    raise HTTPException(status_code=422, detail=f"{path}.price must be a positive whole-currency amount")
                if tokens in seen_tokens:
                    raise HTTPException(status_code=422, detail=f"{path} duplicates a token quantity in this package group")
                seen_tokens.add(tokens)
                package_key = str(package.get("key") or f"tokens_{tokens}")
                if package_key in seen_keys:
                    raise HTTPException(status_code=422, detail=f"{path} duplicates package key {package_key}")
                seen_keys.add(package_key)
                if package.get("bonus") is not None:
                    try:
                        bonus = float(package["bonus"])
                        if not math.isfinite(bonus) or bonus < 0:
                            raise ValueError()
                    except (TypeError, ValueError):
                        raise HTTPException(status_code=422, detail=f"{path}.bonus must be finite and non-negative")
                for text_key in ("key", "label"):
                    if package.get(text_key) is not None and not isinstance(package.get(text_key), str):
                        raise HTTPException(status_code=422, detail=f"{path}.{text_key} must be text")


def _validate_token_costs(costs: Any) -> None:
    if not isinstance(costs, dict):
        raise HTTPException(status_code=422, detail="token_costs must be an object")
    required = {"player_stats", "club_stats", "flat"}
    missing = required - set(costs)
    if missing:
        raise HTTPException(status_code=422, detail=f"token_costs is missing: {sorted(missing)}")
    for key in required:
        if not isinstance(costs[key], dict):
            raise HTTPException(status_code=422, detail=f"token_costs.{key} must be an object")
        _validate_nonnegative_numbers(costs[key], f"token_costs.{key}")
    for key in ("player_stats", "club_stats"):
        if not set(CANONICAL_LEVELS).issubset(set(costs[key])):
            raise HTTPException(status_code=422, detail=f"token_costs.{key} must define every canonical level")
    # The flat match_request price was replaced by the per-level
    # token_costs.match_request.send/accept table (see admin_dashboard_routes.
    # _prepare_token_costs), so it is no longer required here. Requiring it made
    # every token-cost save fail, because the same request strips it.
    for action in ("club_match", "heatmap_addon"):
        if action not in costs["flat"]:
            raise HTTPException(status_code=422, detail=f"token_costs.flat.{action} is required")
    match_request = costs.get("match_request")
    if match_request is not None:
        if not isinstance(match_request, dict) or set(match_request) - {"send", "accept"}:
            raise HTTPException(status_code=422, detail="token_costs.match_request must contain only send and accept")
        _validate_nonnegative_numbers(match_request, "token_costs.match_request")
    role_costs = costs.get("role_costs", {})
    if not isinstance(role_costs, dict):
        raise HTTPException(status_code=422, detail="token_costs.role_costs must be an object")
    for role, table in role_costs.items():
        if role not in ("scout", "dco", "agent") or not isinstance(table, dict) or not table:
            raise HTTPException(status_code=422, detail="role_costs supports scout, dco and agent maps")
        _validate_nonnegative_numbers(table, f"token_costs.role_costs.{role}")
# SECTION END: INTERNAL HELPERS


# ==============================================================================
# SECTION START: ENDPOINTS — FULL PRICING CONFIG
# ==============================================================================

@router.get("/api/admin/pricing/config")
async def get_pricing_config(request: Request):
    """
    Return the complete pricing configuration:
    - subscription_pricing (by role, by level, by duration)
    - token_packages (by role, by level)
    - token_costs (player_stats, club_stats, flat)
    - dco_rates (tier1/2/3, by level)
    - supervisor_rates (tier1/2/3, by level)
    - country_multipliers (ISO code → float)
    - metadata (canonical levels, plan keys, region groups)
    """
    await _require_admin(request)
    doc = await _load_platform_doc()

    sub_pricing  = doc.get("subscription_pricing")  or DEFAULT_SUBSCRIPTION_PRICES
    tok_packages = doc.get("token_packages")        or TOKEN_PACKAGES
    tok_costs = copy.deepcopy(DEFAULT_TOKEN_COSTS)
    saved_token_costs = doc.get("token_costs") or {}
    for key, value in saved_token_costs.items():
        if key == "role_costs" and isinstance(value, dict):
            tok_costs["role_costs"].update(value)
        else:
            tok_costs[key] = value
    dco_rates    = doc.get("dco_rates")            or DEFAULT_DCO_RATES
    sup_rates    = doc.get("supervisor_rates")      or DEFAULT_SUPERVISOR_RATES
    country_mult = doc.get("country_multipliers")   or {}

    # Merge defaults with overrides for country display
    merged_countries: Dict[str, Any] = {}
    for code, default_mult in DEFAULT_COUNTRY_MULTIPLIERS.items():
        merged_countries[code] = {
            "code":       code,
            "name":       COUNTRY_CODE_TO_NAME.get(code, code),
            "multiplier": country_mult.get(code, default_mult),
            "is_default": code not in country_mult,
        }
    # Inject any extra overrides not in the default list
    for code, mult in country_mult.items():
        if code not in merged_countries:
            merged_countries[code] = {
                "code":       code,
                "name":       COUNTRY_CODE_TO_NAME.get(code, code),
                "multiplier": mult,
                "is_default": False,
            }

    return JSONResponse({
        "subscription_pricing": sub_pricing,
        "token_packages":       tok_packages,
        "token_costs":          tok_costs,
        "registration_costs":   doc.get("registration_costs") or DCO_REGISTRATION_TOKEN_COSTS,
        "bio_update_costs":     {role: {**levels, **((doc.get("bio_update_costs") or {}).get(role) or {})}
                                 for role, levels in DCO_BIO_UPDATE_TOKEN_COSTS.items()},
        "canonical_levels":     list(CANONICAL_LEVELS),
        "levels":               list(PLAYER_LEVELS_CONFIG),
        "dco_rates":            dco_rates,
        "supervisor_rates":     sup_rates,
        "country_multipliers":  merged_countries,
        "canonical_levels":     CANONICAL_LEVELS,
        "canonical_plan_keys":  CANONICAL_PLAN_KEYS,
        "region_groups":        REGION_GROUPS,
    })


@router.patch("/api/admin/pricing/config")
async def update_pricing_config(request: Request):
    """
    Partial update of pricing configuration.

    Accepts any subset of:
      subscription_pricing, token_packages, token_costs,
      dco_rates, supervisor_rates

    Runs price invariant checks before persisting.
    """
    admin = await _require_admin(request)
    await _consume_pricing_reauth(request, admin)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    if not isinstance(body, dict):
        raise HTTPException(status_code=422, detail="JSON body must be an object")
    allowed = {"subscription_pricing", "token_packages", "token_costs", "registration_costs", "bio_update_costs", "dco_rates", "supervisor_rates"}
    unknown = set(body) - allowed
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unsupported pricing fields: {sorted(unknown)}")
    current_doc = await _load_platform_doc()
    merged = {
        "subscription_pricing": copy.deepcopy(current_doc.get("subscription_pricing") or DEFAULT_SUBSCRIPTION_PRICES),
        "token_packages": copy.deepcopy(current_doc.get("token_packages") or TOKEN_PACKAGES),
        "token_costs": copy.deepcopy(DEFAULT_TOKEN_COSTS),
        "registration_costs": copy.deepcopy(current_doc.get("registration_costs") or DCO_REGISTRATION_TOKEN_COSTS),
        "bio_update_costs": {role: {**levels, **((current_doc.get("bio_update_costs") or {}).get(role) or {})}
                             for role, levels in DCO_BIO_UPDATE_TOKEN_COSTS.items()},
        "dco_rates": copy.deepcopy(current_doc.get("dco_rates") or DEFAULT_DCO_RATES),
        "supervisor_rates": copy.deepcopy(current_doc.get("supervisor_rates") or DEFAULT_SUPERVISOR_RATES),
    }
    for _key, _value in (current_doc.get("token_costs") or {}).items():
        if _key == "role_costs" and isinstance(_value, dict):
            merged["token_costs"]["role_costs"].update(_value)
        else:
            merged["token_costs"][_key] = _value
    updates: Dict[str, Any] = {}

    if "subscription_pricing" in body:
        new_pricing = body["subscription_pricing"]
        # Validate price invariants
        try:
            _validate_subscription_pricing(new_pricing)
            _assert_price_invariants(new_pricing)
        except (AssertionError, KeyError, TypeError, ValueError) as e:
            raise HTTPException(status_code=422, detail=f"Invalid subscription pricing: {e}")
        merged["subscription_pricing"] = new_pricing
        updates["subscription_pricing"] = new_pricing

    if "token_packages" in body:
        _validate_token_packages(body["token_packages"])
        merged["token_packages"] = body["token_packages"]
        updates["token_packages"] = body["token_packages"]

    if "token_costs" in body:
        _validate_token_costs(body["token_costs"])
        merged["token_costs"] = body["token_costs"]
        updates["token_costs"] = body["token_costs"]

    if "registration_costs" in body:
        if not isinstance(body["registration_costs"], dict): raise HTTPException(status_code=422, detail="registration_costs must be an object")
        registration = copy.deepcopy(merged["registration_costs"])
        for role, levels in body["registration_costs"].items():
            if role not in ("player", "club") or not isinstance(levels, dict):
                raise HTTPException(status_code=422, detail="registration_costs must contain player/club level maps")
            for level, amount in levels.items():
                try:
                    canonical = normalize_level(level)
                    numeric = float(amount)
                    if isinstance(amount, bool) or not math.isfinite(numeric) or numeric < 0:
                        raise ValueError()
                except (ValueError, TypeError):
                    raise HTTPException(status_code=422, detail=f"Invalid registration cost: {role}/{level}")
                registration[role][canonical] = numeric
        for role in ("player", "club"):
            if not set(CANONICAL_LEVELS).issubset(set(registration.get(role, {}))):
                raise HTTPException(status_code=422, detail=f"registration_costs.{role} must define every canonical level")
        merged["registration_costs"] = registration
        updates["registration_costs"] = registration

    if "bio_update_costs" in body:
        if not isinstance(body["bio_update_costs"], dict): raise HTTPException(status_code=422, detail="bio_update_costs must be an object")
        bio_costs = copy.deepcopy(merged["bio_update_costs"])
        for role, levels in body["bio_update_costs"].items():
            if role not in ("player", "club") or not isinstance(levels, dict):
                raise HTTPException(status_code=422, detail="bio_update_costs must contain player/club level maps")
            for level, amount in levels.items():
                try:
                    canonical = normalize_level(level)
                    numeric = float(amount)
                    if isinstance(amount, bool) or not math.isfinite(numeric) or numeric < 0:
                        raise ValueError()
                except (ValueError, TypeError):
                    raise HTTPException(status_code=422, detail=f"Invalid bio update cost: {role}/{level}")
                bio_costs[role][canonical] = numeric
        merged["bio_update_costs"] = bio_costs
        updates["bio_update_costs"] = bio_costs

    if "dco_rates" in body:
        _validate_tier_rates(body["dco_rates"], "dco_rates")
        merged["dco_rates"] = body["dco_rates"]
        updates["dco_rates"] = body["dco_rates"]

    if "supervisor_rates" in body:
        _validate_tier_rates(body["supervisor_rates"], "supervisor_rates")
        merged["supervisor_rates"] = body["supervisor_rates"]
        updates["supervisor_rates"] = body["supervisor_rates"]

    if not updates:
        raise HTTPException(status_code=400, detail="No recognised fields provided")

    try:
        _assert_price_invariants(merged["subscription_pricing"])
        # Constructing the service checks that the merged structures are copyable and usable.
        PricingService.from_db_settings(merged)
    except (AssertionError, KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid pricing configuration: {exc}") from exc

    await _save_platform_doc(updates, admin_id)
    # Refresh the shared singleton in place so every injected route sees the saved values.
    try:
        fresh = PricingService.from_db_settings({**merged, **updates})
        pricing_service.__dict__.update(fresh.__dict__)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Pricing was saved but the live pricing service could not be refreshed") from exc
    _log(admin_id, "pricing_config_updated", f"Pricing config updated: {list(updates.keys())}")
    return JSONResponse({"success": True, "updated_fields": list(updates.keys())})
# SECTION END: ENDPOINTS — FULL PRICING CONFIG


# ==============================================================================
# SECTION START: ENDPOINTS — COUNTRY PRICING
# ==============================================================================

@router.get("/api/admin/pricing/countries")
async def get_country_pricing(request: Request):
    """
    Return all country pricing multipliers with names and region group.

    Returns a list sorted by region then country name.
    """
    await _require_admin(request)
    doc = await _load_platform_doc()
    overrides = doc.get("country_multipliers") or {}

    # Build a reverse lookup: code → regions it belongs to
    code_to_regions: Dict[str, List[str]] = {}
    for region_name, codes in REGION_GROUPS.items():
        for c in codes:
            code_to_regions.setdefault(c, []).append(region_name)

    result = []
    for code, default_mult in DEFAULT_COUNTRY_MULTIPLIERS.items():
        result.append({
            "code":         code,
            "name":         COUNTRY_CODE_TO_NAME.get(code, code),
            "multiplier":   overrides.get(code, default_mult),
            "default":      default_mult,
            "is_overridden": code in overrides,
            "regions":      code_to_regions.get(code, []),
        })

    # Sort by primary region name, then country name
    result.sort(key=lambda x: (x["regions"][0] if x["regions"] else "zzz", x["name"]))
    return JSONResponse({
        "countries":      result,
        "total":          len(result),
        "region_groups":  REGION_GROUPS,
    })


@router.patch("/api/admin/pricing/country/{country_code}")
async def update_country_multiplier(country_code: str, request: Request):
    """Update the price multiplier for a single country."""
    admin = await _require_admin(request)
    await _consume_pricing_reauth(request, admin)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    multiplier = body.get("multiplier")
    if multiplier is None:
        raise HTTPException(status_code=400, detail="'multiplier' is required")
    try:
        multiplier = float(multiplier)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="'multiplier' must be a number")
    if not math.isfinite(multiplier) or not 0.01 <= multiplier <= 100:
        raise HTTPException(status_code=422, detail="multiplier must be finite and between 0.01 and 100")

    code = country_code.upper().strip()
    if len(code) != 2 or code not in COUNTRY_CODE_TO_NAME:
        raise HTTPException(status_code=422, detail="Unknown ISO country code")
    doc = await _load_platform_doc()
    country_multipliers = dict(doc.get("country_multipliers") or {})
    country_multipliers[code] = multiplier

    await _save_platform_doc({"country_multipliers": country_multipliers}, admin_id)
    _log(admin_id, "country_pricing_updated", f"Country {code} multiplier → {multiplier}")
    return JSONResponse({
        "success":    True,
        "code":       code,
        "name":       COUNTRY_CODE_TO_NAME.get(code, code),
        "multiplier": multiplier,
    })


@router.delete("/api/admin/pricing/country/{country_code}")
async def reset_country_multiplier(country_code: str, request: Request):
    """Reset a country's multiplier to the platform default."""
    admin = await _require_admin(request)
    await _consume_pricing_reauth(request, admin)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    code = country_code.upper().strip()
    if len(code) != 2 or code not in COUNTRY_CODE_TO_NAME:
        raise HTTPException(status_code=422, detail="Unknown ISO country code")
    doc = await _load_platform_doc()
    country_multipliers = dict(doc.get("country_multipliers") or {})
    country_multipliers.pop(code, None)

    await _save_platform_doc({"country_multipliers": country_multipliers}, admin_id)
    default_mult = DEFAULT_COUNTRY_MULTIPLIERS.get(code, 1.0)
    _log(admin_id, "country_pricing_reset", f"Country {code} multiplier reset to default {default_mult}")
    return JSONResponse({
        "success":     True,
        "code":        code,
        "name":        COUNTRY_CODE_TO_NAME.get(code, code),
        "multiplier":  default_mult,
        "is_default":  True,
    })
# SECTION END: ENDPOINTS — COUNTRY PRICING


# ==============================================================================
# SECTION START: ENDPOINTS — REGION PRICING
# ==============================================================================

@router.get("/api/admin/pricing/regions")
async def get_region_pricing(request: Request):
    """
    Return all region groups with the effective per-country multipliers.
    """
    await _require_admin(request)
    doc = await _load_platform_doc()
    overrides = doc.get("country_multipliers") or {}

    regions = []
    for region_name, codes in REGION_GROUPS.items():
        country_data = []
        for code in codes:
            default_mult = DEFAULT_COUNTRY_MULTIPLIERS.get(code, 1.0)
            country_data.append({
                "code":         code,
                "name":         COUNTRY_CODE_TO_NAME.get(code, code),
                "multiplier":   overrides.get(code, default_mult),
                "is_overridden": code in overrides,
            })
        # Region-level summary: average of effective multipliers
        effective_mults = [c["multiplier"] for c in country_data]
        avg_mult = round(sum(effective_mults) / len(effective_mults), 3) if effective_mults else 1.0
        regions.append({
            "region":           region_name,
            "avg_multiplier":   avg_mult,
            "country_count":    len(codes),
            "countries":        country_data,
        })

    return JSONResponse({"regions": regions, "total": len(regions)})


@router.patch("/api/admin/pricing/region/{region_name}")
async def update_region_multiplier(region_name: str, request: Request):
    """
    Apply a single multiplier to all countries in a named region.

    Body:
      { "multiplier": 1.2, "force_all": false }

    If ``force_all`` is false (default), only countries WITHOUT an existing
    individual override are updated.
    If ``force_all`` is true, all countries in the region are overwritten.
    """
    admin = await _require_admin(request)
    await _consume_pricing_reauth(request, admin)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    # URL-encode spaces: region names may contain spaces
    # Region names may themselves contain a hyphen ("Asia-Pacific"), so the
    # exact name is tried before the hyphen-for-space form used in older links.
    region_name_decoded = region_name if region_name in REGION_GROUPS else region_name.replace("-", " ")
    if region_name_decoded not in REGION_GROUPS:
        raise HTTPException(status_code=404, detail=f"Region '{region_name_decoded}' not found")

    multiplier = body.get("multiplier")
    if multiplier is None:
        raise HTTPException(status_code=400, detail="'multiplier' is required")
    try:
        multiplier = float(multiplier)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="'multiplier' must be a number")
    if not math.isfinite(multiplier) or not 0.01 <= multiplier <= 100:
        raise HTTPException(status_code=422, detail="multiplier must be finite and between 0.01 and 100")

    force_all_value = body.get("force_all", False)
    if not isinstance(force_all_value, bool):
        raise HTTPException(status_code=422, detail="force_all must be a boolean")
    force_all = force_all_value

    doc = await _load_platform_doc()
    country_multipliers = dict(doc.get("country_multipliers") or {})
    codes = REGION_GROUPS[region_name_decoded]
    updated: List[str] = []

    for code in codes:
        if force_all or code not in country_multipliers:
            country_multipliers[code] = multiplier
            updated.append(code)

    await _save_platform_doc({"country_multipliers": country_multipliers}, admin_id)
    _log(admin_id, "region_pricing_updated",
         f"Region '{region_name_decoded}' multiplier → {multiplier} (force_all={force_all}), "
         f"{len(updated)} countries updated")
    return JSONResponse({
        "success":           True,
        "region":            region_name_decoded,
        "multiplier":        multiplier,
        "countries_updated": updated,
        "total_in_region":   len(codes),
    })
# SECTION END: ENDPOINTS — REGION PRICING


# ==============================================================================
# SECTION START: ENDPOINTS — BULK PRICE PREVIEW & APPLY
# ==============================================================================

@router.post("/api/admin/pricing/bulk-preview")
async def bulk_price_preview(request: Request):
    """
    Preview what subscription prices would become for a role/level
    if all base prices were scaled by a multiplier.

    Body:
      {
        "role":       "player",           # required
        "multiplier": 1.1,                # required
        "level":      "professional",     # optional — only for player/club
        "plan_key":   "monthly"           # optional — preview single duration only
      }

    Returns: before/after price map (no DB writes).
    """
    await _require_admin(request)

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    role       = (body.get("role") or "").lower().strip()
    level      = body.get("level")
    plan_key   = body.get("plan_key")
    multiplier = body.get("multiplier")

    if not role:
        raise HTTPException(status_code=400, detail="'role' is required")
    if multiplier is None:
        raise HTTPException(status_code=400, detail="'multiplier' is required")
    try:
        multiplier = float(multiplier)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="'multiplier' must be a number")
    if not math.isfinite(multiplier) or not 0.01 <= multiplier <= 100:
        raise HTTPException(status_code=422, detail="multiplier must be finite and between 0.01 and 100")

    doc = await _load_platform_doc()
    svc = PricingService.from_db_settings(doc)

    try:
        preview = svc.preview_bulk_price_change(role, multiplier, level)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Filter to single plan_key if requested
    if plan_key and preview.get("changes"):
        try:
            pk = normalize_plan_key(plan_key)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        preview["changes"] = {k: v for k, v in preview["changes"].items() if v.get("plan_key", k.split(":")[-1]) == pk}

    return JSONResponse(preview)


@router.post("/api/admin/pricing/bulk-apply")
async def bulk_price_apply(request: Request):
    """
    Commit a bulk price multiplier to the database.

    Body:
      {
        "role":       "player",           # required
        "multiplier": 1.1,                # required
        "level":      null,               # optional — null = apply to all levels
        "plan_key":   null                # optional — null = apply to all durations
      }

    This is a DESTRUCTIVE action — original prices are overwritten.
    The price invariants (quarterly < 3×monthly, annual < 12×monthly)
    are enforced for player and club roles before committing.
    """
    admin = await _require_admin(request)
    await _consume_pricing_reauth(request, admin)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    role       = (body.get("role") or "").lower().strip()
    level      = body.get("level")
    plan_key   = body.get("plan_key")
    multiplier = body.get("multiplier")

    if not role:
        raise HTTPException(status_code=400, detail="'role' is required")
    if multiplier is None:
        raise HTTPException(status_code=400, detail="'multiplier' is required")
    try:
        multiplier = float(multiplier)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="'multiplier' must be a number")
    if not math.isfinite(multiplier) or not 0.01 <= multiplier <= 100:
        raise HTTPException(status_code=422, detail="multiplier must be finite and between 0.01 and 100")

    # Load current config, apply bulk change, validate, persist
    doc = await _load_platform_doc()
    svc = PricingService.from_db_settings(doc)

    try:
        summary = svc.bulk_apply_price_change(role, multiplier, level, plan_key)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # Validate invariants after mutation
    if role in ("player", "club"):
        try:
            _assert_price_invariants(svc._subscription_pricing)
        except AssertionError as e:
            raise HTTPException(status_code=400, detail=f"Price invariant violated: {e}")

    # Persist the mutated pricing
    await _save_platform_doc(
        {"subscription_pricing": svc._subscription_pricing},
        admin_id,
    )
    _log(admin_id, "bulk_price_applied",
         f"Bulk price ×{multiplier} applied to {role}"
         + (f"/{level}" if level else "")
         + (f" [{plan_key}]" if plan_key else ""))

    return JSONResponse({
        "success":    True,
        "role":       role,
        "multiplier": multiplier,
        "summary":    summary,
    })
# SECTION END: ENDPOINTS — BULK PRICE PREVIEW & APPLY
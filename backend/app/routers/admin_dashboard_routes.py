"""
admin_dashboard_routes.py
=========================
EnejiStats — Admin Dashboard API Routes (Merged).

Architecture
------------
- Uses APIRouter (NOT app = FastAPI())
- Match Centre stats-request routes are owned by match_centre_routes.py and mounted there; they are intentionally not duplicated here.
- Match Centre fixture IDs are canonicalised by stats_request_alignment.py and shared with player, club and content-manager stats requests.
- Module-level placeholders set to None at import time
- _setup_dependencies(main_globals) injected from main.py at startup
- Mount in main.py:
      import admin_dashboard_routes as _admin_dr
      _admin_dr._setup_dependencies(globals())
      app.include_router(_admin_dr.router)

Endpoints — exact 1:1 map with every frontend fetch() call
-----------------------------------------------------------
# ── AUTH ─────────────────────────────────────────────────────────────
POST   /api/admin/login
GET    /api/admin/me
GET    /api/auth/me
POST   /api/auth/logout

# ── USERS ────────────────────────────────────────────────────────────
GET    /api/admin/users
GET    /api/admin/users/{uid}
POST   /api/admin/users/{uid}/message
POST   /api/admin/users/{uid}/tokens/credit
POST   /api/admin/users/{uid}/tokens/debit
POST   /api/admin/users/{uid}/{action}          (activate|suspend|unsuspend|verify|delete)

# ── PENDING APPROVALS ────────────────────────────────────────────────
GET    /api/admin/pending-scouts
GET    /api/admin/pending-players
POST   /api/admin/approve-scout/{scout_id}
POST   /api/admin/reject-scout/{scout_id}
POST   /api/admin/approve-player/{player_id}
POST   /api/admin/reject-player/{player_id}

# ── SUB-ADMINS ───────────────────────────────────────────────────────
GET    /api/admin/sub-admins
POST   /api/admin/sub-admins
DELETE /api/admin/sub-admins/{admin_id}

# ── PAYMENT RECEIPTS ─────────────────────────────────────────────────
GET    /api/admin/payment-receipts
GET    /api/admin/payment-receipts/{tx_ref}
POST   /api/admin/payment-receipts/{tx_ref}/approve
POST   /api/admin/payment-receipts/{tx_ref}/reject

# ── PAYMENT INTENTS ──────────────────────────────────────────────────
GET    /api/admin/payment-intents
POST   /api/admin/payment-intents/{tx_ref}/approve
POST   /api/admin/payment-intents/{tx_ref}/reject
POST   /api/admin/payment-intents/{tx_ref}/mark-pnr
POST   /api/admin/payment-intents/{tx_ref}/confirm-payment

# ── PAYMENTS ALIASES (frontend fallback) ─────────────────────────────
POST   /api/admin/payments/{tx_ref}/approve
POST   /api/admin/payments/{tx_ref}/reject
POST   /api/admin/payments/{tx_ref}/mark-pnr
POST   /api/admin/payments/{tx_ref}/confirm-payment

# ── ACCOUNT DELETION REQUESTS ────────────────────────────────────────
GET    /api/admin/account-deletions
POST   /api/admin/account-deletions/{request_id}/approve
POST   /api/admin/account-deletions/{request_id}/decline

# ── SUBSCRIPTIONS ────────────────────────────────────────────────────
GET    /api/admin/subscriptions
POST   /api/admin/subscriptions/grant
POST   /api/admin/subscriptions/{uid}/extend
POST   /api/admin/subscriptions/{uid}/cancel
POST   /api/admin/subscriptions/send-trial-warnings
GET    /api/admin/subscriptions/receipts

# ── TOKENS ───────────────────────────────────────────────────────────
GET    /api/admin/tokens/overview
GET    /api/admin/tokens/history
POST   /api/admin/tokens/credit
POST   /api/admin/tokens/debit
GET    /api/admin/entity-details/{role}/{query}

# ── DCO TIER MANAGEMENT ──────────────────────────────────────────────
GET    /api/admin/tier-management
PATCH  /api/admin/data-scouts/{scout_id}/tier

# ── MESSAGES / BROADCASTS ────────────────────────────────────────────
GET    /api/admin/messages/history
POST   /api/admin/messages/send

# ── SUPPORT TICKETS ──────────────────────────────────────────────────
GET    /api/admin/support/tickets
GET    /api/admin/support/tickets/{ticket_id}
POST   /api/admin/support/tickets/{ticket_id}/reply
PATCH  /api/admin/support/tickets/{ticket_id}/status

# ── PAYOUT REQUESTS ──────────────────────────────────────────────────
GET    /api/admin/payout-requests
POST   /api/admin/payout-requests/{payout_id}/approve
POST   /api/admin/payout-requests/{payout_id}/reject


# ── ASSIGNMENTS ──────────────────────────────────────────────────────
GET    /api/admin/assignments
POST   /api/admin/assignments

# ── BACKGROUND CHECKS ────────────────────────────────────────────────
GET    /api/admin/background-checks
POST   /api/admin/background-checks/{uid}/approve
POST   /api/admin/background-checks/{uid}/reject

# ── BANK DETAILS ─────────────────────────────────────────────────────
GET    /api/admin/bank-details
POST   /api/admin/bank-details
GET    /api/admin/settings/bank     (alias for GET  /api/admin/bank-details)
PATCH  /api/admin/settings/bank     (alias for POST /api/admin/bank-details)

# ── PLATFORM SETTINGS ────────────────────────────────────────────────
GET    /api/admin/settings
PATCH  /api/admin/settings
"""

# ==============================================================================
# SECTION START: START OF FILE
# ==============================================================================

from __future__ import annotations

import asyncio
from html import escape as html_escape
import copy
import json
import os
import math
import re
import secrets
from calendar import monthrange as _mr
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from core import login_guard
from services import account_deletion
from pymongo.errors import DuplicateKeyError
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from locations.location_module import build_venue_location_filter, get_country_name
from services.stats_request_alignment import (
    hydrate_stats_rows, settle_stats_request, close_if_all_work_done, configure_expiry, sweep_expired_requests,
    claim_keys_for, duplicate_claim_detail, find_claims, match_is_cancelled, paid_player_row,
    release_claims, resolve_token_review, sync_claim_keys)
from routers import match_centre_routes as _match_centre_routes
from services import pricing_module as _pricing_module
from services import payment_lifecycle as _payment_lifecycle
from routers import pricing_routes as _pricing_routes
# SECTION END: START OF FILE

# ==============================================================================
# SECTION START: MODULE-LEVEL PLACEHOLDERS — set in _setup_dependencies()
# ==============================================================================

logger = None

# Database handle (for dynamic collection access)
database = None
users_collection = None

# Collections
players_collection                = None
clubs_collection                  = None
scouts_collection                 = None
agents_collection                 = None
dco_collection                    = None
supervisors_collection            = None
# Read by name through ROLE_COLLECTION_MAP (see _role_collections), not referenced directly:
communication_officers_collection = None
customer_care_collection          = None
content_managers_collection       = None
sub_admins_collection             = None
admins_collection                 = None
player_tokens_collection          = None
club_tokens_collection            = None
scout_tokens_collection           = None
dco_tokens_collection             = None
agent_tokens_collection           = None
transactions_collection           = None
token_transactions_collection     = None
notifications_collection          = None
subscriptions_collection          = None
subscription_audit_collection     = None
stats_requests_collection         = None
dco_assignments_collection        = None
support_tickets_collection        = None
support_messages_collection       = None
broadcasts_collection             = None
activity_history_collection       = None
platform_settings_collection      = None
payment_intents_collection        = None
payout_requests_collection        = None

# Core helpers from main.py
MongoSerializer     = None
get_admin_user      = None
credit_tokens       = None
deduct_tokens       = None
send_email          = None
_email_html         = None
pricing_service     = None

# Canonical auth/identity services injected from main.py
verify_password        = None
normalize_email        = None
normalize_role         = None
role_collection        = None
ROLE_COLLECTION_MAP    = None
CANONICAL_ROLES        = None
TOKEN_ELIGIBLE_ROLES   = None
create_platform_user   = None
build_user_access_token = None

# Readiness flag
_DEPS_READY = False
# SECTION END: MODULE-LEVEL PLACEHOLDERS — set in _setup_dependencies()

# ==============================================================================
# SECTION START: ROUTER
# ==============================================================================

router = APIRouter()

# Match Centre is a standalone router mounted under the admin dashboard
# router.  It owns its complete route/logic surface.
router.include_router(_match_centre_routes.router)

@router.on_event("startup")
async def _start_stats_expiry() -> None:
    await sweep_expired_requests()
# SECTION END: ROUTER

# ==============================================================================
# SECTION START: DEPENDENCY INJECTION
# ==============================================================================

def _setup_dependencies(main_globals: dict) -> None:
    """
    Inject all shared objects from main.py globals().
    Call once at startup, before app.include_router().
    """
    global _DEPS_READY
    global logger, MongoSerializer, get_admin_user
    global credit_tokens, deduct_tokens, send_email, _email_html, pricing_service
    global verify_password, normalize_email, normalize_role, role_collection
    global ROLE_COLLECTION_MAP, CANONICAL_ROLES, TOKEN_ELIGIBLE_ROLES
    global create_platform_user, build_user_access_token
    global database, users_collection
    global players_collection, clubs_collection, scouts_collection
    global agents_collection, dco_collection, supervisors_collection
    global communication_officers_collection, customer_care_collection
    global content_managers_collection, sub_admins_collection
    global admins_collection
    global player_tokens_collection, club_tokens_collection
    global scout_tokens_collection, dco_tokens_collection, agent_tokens_collection
    global transactions_collection, token_transactions_collection
    global notifications_collection, subscriptions_collection
    global subscription_audit_collection, stats_requests_collection
    global dco_assignments_collection, support_tickets_collection
    global support_messages_collection, broadcasts_collection
    global activity_history_collection, platform_settings_collection
    global payment_intents_collection, payout_requests_collection

    g = main_globals or {}

    logger                            = g.get("logger")
    MongoSerializer                   = g.get("MongoSerializer")
    get_admin_user                   = g.get("get_admin_user")
    credit_tokens                     = g.get("credit_tokens")
    deduct_tokens                     = g.get("deduct_tokens")
    send_email                        = g.get("send_email")
    _email_html                       = g.get("_email_html")
    pricing_service                   = g.get("pricing_service")
    verify_password                   = g.get("verify_password")
    normalize_email                   = g.get("normalize_email")
    normalize_role                    = g.get("normalize_role")
    role_collection                   = g.get("role_collection")
    ROLE_COLLECTION_MAP               = g.get("ROLE_COLLECTION_MAP")
    CANONICAL_ROLES                   = g.get("CANONICAL_ROLES")
    TOKEN_ELIGIBLE_ROLES              = g.get("TOKEN_ELIGIBLE_ROLES")
    create_platform_user              = g.get("create_platform_user")
    build_user_access_token           = g.get("build_user_access_token")
    database                          = g.get("database")
    users_collection                  = g.get("users_collection")

    players_collection                = g.get("players_collection")
    clubs_collection                  = g.get("clubs_collection")
    scouts_collection                 = g.get("scouts_collection")
    agents_collection                 = g.get("agents_collection")
    dco_collection                    = g.get("dco_collection")
    supervisors_collection            = g.get("supervisors_collection")
    communication_officers_collection = g.get("communication_officers_collection")
    customer_care_collection          = g.get("customer_care_collection")
    content_managers_collection       = g.get("content_managers_collection")
    sub_admins_collection             = g.get("sub_admins_collection")
    admins_collection                 = g.get("admins_collection")
    player_tokens_collection          = g.get("player_tokens_collection")
    club_tokens_collection            = g.get("club_tokens_collection")
    scout_tokens_collection           = g.get("scout_tokens_collection")
    dco_tokens_collection             = g.get("dco_tokens_collection")
    agent_tokens_collection           = g.get("agent_tokens_collection")
    transactions_collection           = g.get("transactions_collection")
    token_transactions_collection     = g.get("token_transactions_collection")
    notifications_collection          = g.get("notifications_collection")
    subscriptions_collection          = g.get("subscriptions_collection")
    subscription_audit_collection     = g.get("subscription_audit_collection")
    stats_requests_collection         = g.get("stats_requests_collection")
    dco_assignments_collection        = g.get("dco_assignments_collection")
    support_tickets_collection        = g.get("support_tickets_collection")
    support_messages_collection       = g.get("support_messages_collection")
    broadcasts_collection             = g.get("broadcasts_collection")
    activity_history_collection       = g.get("activity_history_collection")
    platform_settings_collection      = g.get("platform_settings_collection")
    payment_intents_collection        = g.get("payment_intents_collection")
    payout_requests_collection        = g.get("payout_requests_collection")
    # Match Centre is mounted as a standalone child router.  It receives the
    # application's original main.py dependency namespace directly and does
    # not import this admin module, preventing circular imports.
    _match_centre_routes._setup_dependencies(main_globals)

    configure_expiry(
        requests=stats_requests_collection, assignments=dco_assignments_collection,
        matches=database["matches"] if database is not None else None,
        club_tokens=club_tokens_collection, player_tokens=player_tokens_collection,
        adjust=_pricing_module.adjust_token_wallet,
        ledger=transactions_collection, player_ledger=token_transactions_collection)

    _DEPS_READY = True

    if logger:
        logger.info(
            "[admin_dashboard_routes] Dependencies injected — %d routes registered",
            len(router.routes),
        )
# SECTION END: DEPENDENCY INJECTION


# ==============================================================================
# SECTION START: INTERNAL HELPERS — CORE
# ==============================================================================

async def _require_admin(request: Request) -> dict:
    return await _get_admin_from_request(request)


def _s(doc: Optional[dict]) -> dict:
    if not doc:
        return {}
    return MongoSerializer.serialize_document(doc)


def _ss(docs: List[dict]) -> List[dict]:
    return MongoSerializer.serialize_documents(docs)


def _now() -> datetime:
    return MongoSerializer.now_utc()


def _sv(v) -> Any:
    return MongoSerializer.serialize_value(v)


def _display_name(doc: dict) -> str:
    return (
        doc.get("full_name")
        or doc.get("name")
        or doc.get("club_name")
        or " ".join(filter(None, [
            doc.get("first_name", "") or doc.get("firstName", ""),
            doc.get("last_name", "")  or doc.get("lastName", ""),
        ])).strip()
        or doc.get("email", "")
    )


def _role_col_map() -> Dict[str, tuple]:
    """Return the canonical main.py role → (collection, public-ID field) map."""
    if not ROLE_COLLECTION_MAP:
        return {}
    return {
        role: (globals().get(collection_name), id_field)
        for role, (collection_name, id_field) in ROLE_COLLECTION_MAP.items()
    }


def _token_col(role: str):
    """Resolve a token wallet only when main.py marks the role token-eligible."""
    if not TOKEN_ELIGIBLE_ROLES:
        return None
    try:
        canonical = normalize_role(role)
    except Exception:
        return None
    if canonical not in TOKEN_ELIGIBLE_ROLES:
        return None
    return globals().get(f"{canonical}_tokens_collection")


async def _find_user(uid: str) -> Optional[tuple]:
    """Search all role collections for uid. Returns (doc, role, id_field) or None."""
    for role, (col, id_field) in _role_col_map().items():
        if col is None:
            continue
        doc = await col.find_one({id_field: uid})
        if not doc:
            doc = await col.find_one({"user_id": uid})
        if not doc and len(uid) == 24:
            try:
                doc = await col.find_one({"_id": ObjectId(uid)})
            except Exception:
                pass
        if doc:
            return doc, role, id_field
    return None


def _log(actor_id: str, actor_role: str, atype: str, desc: str) -> None:
    async def _inner():
        try:
            await activity_history_collection.insert_one({
                "actor_id":    actor_id,
                "actor_role":  actor_role,
                "type":        atype,
                "description": desc,
                "created_at":  _now(),
            })
        except Exception:
            pass
    asyncio.ensure_future(_inner())


def _html_email(subject: str, html_inner: str) -> str:
    if _email_html:
        return _email_html(subject, html_inner)
    return html_inner


async def _send_bg(to: str, subject: str, plain: str, html: str) -> None:
    if send_email and to:
        asyncio.ensure_future(send_email(to, subject, plain, html))
# SECTION END: INTERNAL HELPERS — CORE


# ==============================================================================
# SECTION START: INTERNAL HELPERS — EXTENDED
# ==============================================================================

def _require_collection(col, name: str):
    """Raise a 503 if a collection placeholder was not injected."""
    if col is None:
        raise HTTPException(
            status_code=503,
            detail=f"Service unavailable: collection '{name}' not initialised.",
        )
    return col


async def _get_admin_from_request(request: Request) -> dict:
    """Resolve the authenticated administrator through main.py's canonical guard."""
    if get_admin_user is None:
        raise HTTPException(status_code=503, detail="Auth service not ready")
    user = await get_admin_user(request)
    return MongoSerializer.serialize_document(user)


def _sort_time(value: Any) -> datetime:
    """A timezone-aware datetime for sorting records whose created_at may be naive, text or missing."""
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            value = None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return datetime.min.replace(tzinfo=timezone.utc)


def _serialize(doc: dict) -> dict:
    """Serialize a single MongoDB document (alias used by extended routes)."""
    return MongoSerializer.serialize_document(doc)


def _now_utc() -> datetime:
    """Compatibility wrapper around main.py's canonical UTC serializer."""
    return MongoSerializer.now_utc()


def _build_month_filter(month: Optional[str]) -> Optional[dict]:
    """
    Return a MongoDB ``created_at`` range filter for YYYY-MM strings,
    or None when month is falsy.
    """
    if not month:
        return None
    try:
        year, mon = int(month[:4]), int(month[5:7])
        _, last_day = _mr(year, mon)
        start = datetime(year, mon, 1, tzinfo=timezone.utc)
        end   = datetime(year, mon, last_day, 23, 59, 59, tzinfo=timezone.utc)
        return {"$gte": start, "$lte": end}
    except Exception:
        return None


def _notification_identity(user_id: str, user_type: str) -> Dict[str, Any]:
    """Identity fields a notification is stored under.

    The role dashboards look their notifications up by different keys
    (player: unique_id / player_id; club: unique_id / user_id / club_id;
    scout and supervisor: user_id / unique_id), so every one of them is
    written. Writing only user_id, as before, hid admin notifications from
    players.
    """
    uid = str(user_id or "")
    role = str(user_type or "").strip().lower()
    try:
        if normalize_role and role:
            role = normalize_role(role)
    except Exception:
        pass
    fields: Dict[str, Any] = {"user_id": uid, "unique_id": uid, "user_type": role}
    id_field = ((ROLE_COLLECTION_MAP or {}).get(role) or (None, ""))[1]
    if id_field:
        fields[id_field] = uid
    return fields


async def _send_notification(user_id: str, user_type: str,
                             title: str, message: str, notif_type: str,
                             extra: Optional[Dict[str, Any]] = None) -> None:
    """Fire-and-forget dashboard notification (swallows all errors)."""
    try:
        col = notifications_collection
        if col is None or not user_id:
            return
        doc = {
            **_notification_identity(user_id, user_type),
            "title":      title,
            "message":    message,
            "type":       notif_type,
            "read":       False,
            "created_at": _now_utc(),
        }
        if extra:
            doc.update(extra)
        await col.insert_one(doc)
    except Exception:
        pass


async def _notify_user(user_id: str, user_type: str, title: str, message: str,
                       notif_type: str, *, email: str = "", name: str = "",
                       extra: Optional[Dict[str, Any]] = None) -> None:
    """Tell a user about an admin decision: dashboard notification plus email.

    The email address is taken from the caller when known, otherwise from the
    user's own record. Nothing here can fail the admin action that called it.
    """
    await _send_notification(user_id, user_type, title, message, notif_type, extra)
    try:
        if not email and user_id:
            found = await _find_user(str(user_id))
            if found:
                email = found[0].get("email", "") or ""
                name = name or _display_name(found[0])
        if email:
            greeting = f"<p style='color:#94a3b8;font-size:.88rem'>Hi <strong style='color:#f5b800'>{html_escape(name)}</strong>,</p>" if name else ""
            inner = (
                f"<h2 style='margin:0 0 8px;color:#fff'>{html_escape(title)}</h2>{greeting}"
                f"<p style='color:#e2e8f0;font-size:.9rem;white-space:pre-wrap'>{html_escape(message)}</p>"
            )
            await _send_bg(email, f"EnejiStats — {title}", message, _html_email(f"EnejiStats — {title}", inner))
    except Exception:
        pass


async def _attach_user_names(rows: List[dict], id_keys: tuple = ("user_id", "unique_id")) -> List[dict]:
    """Add user_name / user_email to serialized rows that only carry an account ID."""
    cache: Dict[str, tuple] = {}
    for row in rows:
        if row.get("user_name"):
            continue
        uid = next((str(row[k]) for k in id_keys if row.get(k)), "")
        if not uid:
            continue
        if uid not in cache:
            if len(cache) >= 100:
                continue
            try:
                found = await _find_user(uid)
            except Exception:
                found = None
            cache[uid] = (_display_name(found[0]), found[0].get("email", "") or "") if found else ("", "")
        name, email = cache[uid]
        if name:
            row["user_name"] = name
        if email and not row.get("user_email"):
            row["user_email"] = row.get("email") or email
    return rows


async def _find_payment(tx_ref: str) -> Optional[dict]:
    """Look up a payment by tx_ref across intents and transactions."""
    pi_col = payment_intents_collection
    tx_col = transactions_collection

    doc = None
    if pi_col is not None:
        doc = await pi_col.find_one(
            {"$or": [{"tx_ref": tx_ref}, {"_id": _try_oid(tx_ref)}]}
        )
    if doc is None and tx_col is not None:
        doc = await tx_col.find_one(
            {"$or": [{"tx_ref": tx_ref}, {"_id": _try_oid(tx_ref)}]}
        )
    return doc


async def _update_payment(tx_ref: str, update: dict) -> bool:
    """Update a payment document in whichever collection it lives in."""
    pi_col = payment_intents_collection
    tx_col = transactions_collection

    filter_q = {"$or": [{"tx_ref": tx_ref}, {"_id": _try_oid(tx_ref)}]}

    if pi_col is not None:
        res = await pi_col.update_one(filter_q, update)
        if res.matched_count:
            return True

    if tx_col is not None:
        res = await tx_col.update_one(filter_q, update)
        if res.matched_count:
            return True

    return False


def _try_oid(value: str):
    """Return ObjectId(value) or a dummy that will never match."""
    try:
        return ObjectId(value)
    except Exception:
        return ObjectId("000000000000000000000000")


def _coerce_heatmap_admin(value):
    """Normalise various heatmap representations to Python bool or None."""
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return bool(value)
    if isinstance(value, str):
        n = value.strip().lower()
        if n in ('true', 'yes', '1', 'on'):
            return True
        if n in ('false', 'no', '0', 'off', ''):
            return False
    return None



async def _find_user_for_bgcheck(uid: str) -> tuple:
    """
    Look up a user by uid across DCO, scout, and supervisor collections.
    Returns (document, collection, role) or (None, None, None).
    """
    _cols = [
        (dco_collection,         "dco"),
        (scouts_collection,      "scout"),
        (supervisors_collection, "supervisor"),
        (players_collection,     "player"),
        (agents_collection,      "agent"),
    ]
    filter_q = {
        "$or": [
            {"user_id":   uid},
            {"dco_id":    uid},
            {"scout_id":  uid},
            {"player_id": uid},
            {"agent_id":  uid},
            {"_id":       _try_oid(uid)},
        ]
    }
    for col, role in _cols:
        if col is None:
            continue
        doc = await col.find_one(filter_q)
        if doc:
            return doc, col, role
    return None, None, None


_BANK_SETTINGS_KEY = "platform_bank_details"
# SECTION END: INTERNAL HELPERS — EXTENDED


# ==============================================================================
# SECTION START: REPLACE THE ENTIRE _get_bank_document FUNCTION
# ==============================================================================
async def _get_bank_document() -> dict:
    """Retrieve bank details from platform_settings_collection."""
    col = platform_settings_collection

    # Try platform_settings_collection first (preferred)
    if col is not None:
        doc = await col.find_one({"key": _BANK_SETTINGS_KEY})
        if doc:
            return doc

    # Fall back to admin_settings collection via Motor dict-access
    if database is not None:
        try:
            admin_settings_col = database["admin_settings"]   # ← Motor uses [] not .get()
            doc = await admin_settings_col.find_one({"key": "platform"})
            if doc:
                bank = doc.get("bank_transfer") or doc.get("bank_details") or {}
                return {"key": _BANK_SETTINGS_KEY, "bank_details": bank}
        except Exception:
            pass

    return {}
# SECTION END: REPLACE THE ENTIRE _get_bank_document FUNCTION


# ==============================================================================
# SECTION START: PYDANTIC REQUEST MODELS
# ==============================================================================



class PayoutApproveBody(BaseModel):
    transaction_ref: Optional[str] = None
    reference: Optional[str] = None


class PayoutRejectBody(BaseModel):
    reason: Optional[str] = None


class PaymentActionBody(BaseModel):
    reason: Optional[str] = None


class StatsRejectBody(BaseModel):
    reason: Optional[str] = None


class AssignmentBody(BaseModel):
    stats_request_id: str
    assigned_dco_id: Optional[str] = None
    assigned_supervisor_id: Optional[str] = None
    notes: Optional[str] = None


class BankDetailsBody(BaseModel):
    account_name:      Optional[str] = None
    account_number:    Optional[str] = None
    bank_name:         Optional[str] = None
    sort_code:         Optional[str] = None
    swift:             Optional[str] = None
    payment_reference: Optional[str] = None
    instructions:      Optional[str] = None
# SECTION END: PYDANTIC REQUEST MODELS


# ==============================================================================
# SECTION START: AUTH
# ==============================================================================

@router.post("/api/admin/login")
async def admin_login(request: Request):
    """Authenticate an administrator using main.py's canonical password/JWT services."""
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    email = normalize_email(body.get("email", "")) if normalize_email else str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    if not email or not password:
        raise HTTPException(status_code=400, detail="email and password are required")
    client_ip = login_guard.client_ip(request)
    login_guard.check(email, client_ip)

    admin = await _require_collection(admins_collection, "admins_collection").find_one({"email": email})
    if not admin:
        login_guard.record_failure(email, client_ip)
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not admin.get("is_active", True):
        raise HTTPException(status_code=403, detail="Account is suspended")

    stored = admin.get("password_hash") or admin.get("password") or admin.get("hashed_password") or admin.get("hashed_pw") or ""
    if verify_password is None or not stored:
        raise HTTPException(status_code=503, detail="Auth service not ready")
    try:
        valid = verify_password(password, stored)
    except Exception:
        valid = False
    if not valid:
        login_guard.record_failure(email, client_ip)
        raise HTTPException(status_code=401, detail="Invalid credentials")
    login_guard.clear(email, client_ip)

    if build_user_access_token is None:
        raise HTTPException(status_code=503, detail="Auth service not ready")
    canonical_admin = dict(admin)
    canonical_admin["role"] = "admin"
    canonical_admin["user_type"] = "admin"
    canonical_admin.setdefault("admin_id", canonical_admin.get("user_id") or str(canonical_admin.get("_id", "")))
    try:
        token = build_user_access_token(canonical_admin)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Unable to issue access token: {exc}")

    name = (
        admin.get("name")
        or admin.get("admin_name")
        or f"{admin.get('firstName', '')} {admin.get('lastName', '')}".strip()
        or email
    )
    resp = JSONResponse({
        "token": token,
        "access_token": token,
        "role": "admin",
        "user_type": "admin",
        "name": name,
        "admin_id": canonical_admin["admin_id"],
        "user_id": canonical_admin["admin_id"],
        "unique_id": canonical_admin["admin_id"],
    })
    resp.set_cookie("auth_token", token, httponly=True, secure=True, samesite="lax", max_age=86400, path="/")
    return resp


@router.get("/api/admin/me")
async def admin_me(request: Request):
    user = await _get_admin_from_request(request)
    return JSONResponse(_s(user))
# SECTION END: AUTH

# ==============================================================================
# SECTION START: USERS
# ==============================================================================

@router.get("/api/admin/users")
async def list_users(
    request: Request,
    search: str = "",
    q: str = "",
    type: str = "",
    status: str = "",
    page: int = 1,
    limit: int = 15,
):
    await _require_admin(request)
    query = search or q
    page  = max(1, page)
    limit = min(200, max(1, limit))
    skip  = (page - 1) * limit

    if type:
        try:
            target_roles = [_canonical_staff_role(type)]
        except HTTPException:
            raise
    else:
        target_roles = [r for r in (CANONICAL_ROLES or ()) if r != "admin"]

    mongo_filt: Dict[str, Any] = {}
    if query:
        rx = {"$regex": query, "$options": "i"}
        mongo_filt["$or"] = [
            {"email": rx}, {"full_name": rx}, {"name": rx},
            {"first_name": rx}, {"last_name": rx},
            {"firstName": rx}, {"lastName": rx}, {"club_name": rx},
            {"user_id": rx}, {"unique_id": rx},
        ]
        for _, id_field in (ROLE_COLLECTION_MAP or {}).values():
            if id_field not in {"user_id", "unique_id"}:
                mongo_filt["$or"].append({id_field: rx})
    if status == "active":
        mongo_filt["is_active"] = True
    elif status in ("suspended", "inactive"):
        mongo_filt["is_active"] = False
    elif status == "pending":
        mongo_filt["approval_status"] = "pending"

    # Each role keeps its accounts in its own collection. The true total comes from
    # count_documents; only the newest (skip + limit) rows per role are read, which is
    # all a merged newest-first page can ever need.
    all_docs = []
    total = 0
    fetch = skip + limit
    for role in target_roles:
        ci = _role_col_map().get(role)
        if not ci or ci[0] is None:
            continue
        col, id_field = ci
        try:
            total += await col.count_documents(mongo_filt)
            docs = await col.find(mongo_filt).sort("created_at", -1).limit(fetch).to_list(length=fetch)
            for d in docs:
                d["_role"]     = role
                d["_id_field"] = id_field
                all_docs.append(d)
        except Exception:
            pass

    all_docs.sort(key=lambda d: _sort_time(d.get("created_at")), reverse=True)
    paged = all_docs[skip: skip + limit]

    out = []
    for doc in paged:
        role    = doc.pop("_role", "")
        id_fld  = doc.pop("_id_field", "")
        uid     = doc.get(id_fld) or doc.get("user_id") or str(doc.get("_id", ""))
        is_act  = doc.get("is_active", True)
        # The balance lives in the role's token wallet, not on the profile.
        tok_col = _token_col(role)
        if tok_col is not None and id_fld:
            try:
                wallet = await tok_col.find_one({id_fld: doc.get(id_fld)})
                if wallet is not None:
                    doc["token_balance"] = wallet.get("balance", 0)
            except Exception:
                pass
        out.append({
            "uid":           uid,
            "user_id":       uid,
            "role":          role,
            "type":          role,
            "name":          _display_name(doc),
            "email":         doc.get("email", ""),
            "is_active":     is_act,
            "is_verified":   doc.get("is_verified") or doc.get("email_verified"),
            "status":        "active" if is_act else "suspended",
            "created_at":    _sv(doc.get("created_at")),
            "token_balance": doc.get("token_balance") or doc.get("tokens") or 0,
        })

    return JSONResponse({
        "users":       out,
        "total":       total,
        "page":        page,
        "total_pages": max(1, (total + limit - 1) // limit),
    })


@router.get("/api/admin/users/{uid}")
async def get_user_detail(uid: str, request: Request):
    await _require_admin(request)
    result = await _find_user(uid)
    if not result:
        raise HTTPException(status_code=404, detail="User not found")
    doc, role, id_field = result

    tok_col = _token_col(role)
    token_balance, token_expiry = 0, None
    if tok_col is not None:
        wallet = await tok_col.find_one({id_field: doc.get(id_field)})
        if wallet:
            token_balance = wallet.get("balance", 0)
            token_expiry  = _sv(wallet.get("expiry_date"))

    user_uid = doc.get(id_field) or str(doc.get("_id", ""))
    sub = await subscriptions_collection.find_one(
        {"user_id": user_uid, "status": "active"}
    ) if subscriptions_collection is not None else None

    out = _s(doc)
    out.update({
        "role":          role,
        "type":          role,
        "uid":           user_uid,
        "user_id":       user_uid,
        "token_balance": token_balance,
        "token_expiry":  token_expiry,
        "subscription":  _s(sub) if sub else None,
    })
    return JSONResponse(out)


# ORDERING NOTE — FastAPI/Starlette resolves parametric routes in registration order.
# Routes with literal final segments must be registered BEFORE /{uid}/{action} so that
# e.g. POST /users/X/message is not swallowed by the catch-all with action='message'.
# Order here: /message (2-seg literal) → /tokens/credit (3-seg) → /tokens/debit (3-seg)
#             → /{action} catch-all LAST.

@router.post("/api/admin/users/{uid}/message")
async def user_message(uid: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    subject  = (body.get("subject") or "Message from Admin").strip()
    content  = (body.get("message") or body.get("content") or "").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if not content:
        raise HTTPException(status_code=400, detail="message is required")

    result = await _find_user(uid)
    if not result:
        raise HTTPException(status_code=404, detail="User not found")
    doc, role, _ = result
    email = doc.get("email", "")
    name  = _display_name(doc)

    identity = str(doc.get((ROLE_COLLECTION_MAP or {}).get(role, (None, ""))[1] or "") or uid)
    await notifications_collection.insert_one({
        **_notification_identity(identity, role),
        "title":      subject, "message": content,
        "type":       "admin_message", "sent_by": admin_id,
        "read":       False, "created_at": _now(),
    })
    if email:
        inner = (
            f"<h2 style='margin:0 0 8px;color:#fff'>{subject}</h2>"
            f"<p style='color:#94a3b8;font-size:.88rem'>Hi <strong style='color:#f5b800'>{name}</strong>,</p>"
            f"<p style='color:#e2e8f0;font-size:.9rem;white-space:pre-wrap'>{content}</p>"
        )
        await _send_bg(email, subject, content, _html_email(subject, inner))

    _log(admin_id, "admin", "message_sent", f"Sent message to {role}:{uid}")
    return JSONResponse({"success": True, "message": "Message sent"})


@router.post("/api/admin/users/{uid}/tokens/credit")
async def user_token_credit(uid: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    amount   = int(body.get("amount", 0))
    reason   = (body.get("reason") or "Admin credit").strip()
    requested_role = (body.get("user_type") or body.get("role") or "").strip()
    admin_id = admin.get("admin_id") or admin.get("user_id") or admin.get("unique_id") or str(admin.get("_id", ""))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be positive")
    res = await _find_user(uid)
    if not res:
        raise HTTPException(status_code=404, detail="User not found")
    _, role, _ = res
    if requested_role:
        try:
            if (normalize_role(requested_role) if normalize_role else requested_role.lower()) != role:
                raise HTTPException(status_code=422, detail="Role does not match the target user")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid role")
    try:
        out = await credit_tokens(uid, role, amount, admin_id, reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    _log(admin_id, "admin", "token_credit", f"Credited {amount} to {role}:{uid} — {reason}")
    return JSONResponse(out)


@router.post("/api/admin/users/{uid}/tokens/debit")
async def user_token_debit(uid: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    amount   = int(body.get("amount", 0))
    reason   = (body.get("reason") or "Admin debit").strip()
    requested_role = (body.get("user_type") or body.get("role") or "").strip()
    admin_id = admin.get("admin_id") or admin.get("user_id") or admin.get("unique_id") or str(admin.get("_id", ""))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be positive")
    res = await _find_user(uid)
    if not res:
        raise HTTPException(status_code=404, detail="User not found")
    _, role, _ = res
    if requested_role:
        try:
            if (normalize_role(requested_role) if normalize_role else requested_role.lower()) != role:
                raise HTTPException(status_code=422, detail="Role does not match the target user")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid role")
    try:
        out = await deduct_tokens(uid, role, amount, admin_id, reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    _log(admin_id, "admin", "token_debit", f"Debited {amount} from {role}:{uid} — {reason}")
    return JSONResponse(out)


@router.post("/api/admin/users/{uid}/{action}")
async def user_action(uid: str, action: str, request: Request):
    """
    General user action catch-all: activate | suspend | unsuspend | verify | delete.
    MUST be registered AFTER all more-specific POST /users/{uid}/... routes above,
    otherwise FastAPI's registration-order routing will shadow them.
    """
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    reason   = (body.get("reason") or "").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    result = await _find_user(uid)
    if not result:
        raise HTTPException(status_code=404, detail="User not found")
    doc, role, id_field = result
    col = _role_col_map()[role][0]
    doc_id = doc.get(id_field)

    action = action.lower()
    if action == "delete" and role == "admin" and uid == (admin.get("admin_id") or admin.get("user_id") or admin.get("unique_id")):
        raise HTTPException(status_code=400, detail="Cannot delete your own account")

    if action == "activate":
        await col.update_one({id_field: doc_id}, {"$set": {"is_active": True, "updated_at": _now()}})
        _log(admin_id, "admin", "user_activated", f"Activated {role}:{uid}")
        return JSONResponse({"success": True, "message": "User activated"})

    elif action == "suspend":
        await col.update_one(
            {id_field: doc_id},
            {"$set": {"is_active": False, "suspended_at": _now(), "suspend_reason": reason, "updated_at": _now()}},
        )
        _log(admin_id, "admin", "user_suspended", f"Suspended {role}:{uid}" + (f" — {reason}" if reason else ""))
        return JSONResponse({"success": True, "message": "User suspended"})

    elif action == "unsuspend":
        await col.update_one(
            {id_field: doc_id},
            {"$set": {"is_active": True, "unsuspended_at": _now(), "updated_at": _now()},
             "$unset": {"suspended_at": "", "suspend_reason": ""}},
        )
        _log(admin_id, "admin", "user_unsuspended", f"Unsuspended {role}:{uid}")
        return JSONResponse({"success": True, "message": "User unsuspended"})

    elif action == "verify":
        await col.update_one(
            {id_field: doc_id},
            {"$set": {"is_verified": True, "email_verified": True, "verified_at": _now(), "updated_at": _now()}},
        )
        _log(admin_id, "admin", "user_verified", f"Email verified for {role}:{uid}")
        return JSONResponse({"success": True, "message": "User email verified"})

    elif action == "delete":
        await _delete_account(doc, role, id_field, uid)
        if database is not None:
            # A deletion the owner asked for is settled by this direct delete too.
            await database[account_deletion.COLLECTION].update_many(
                {"user_id": {"$in": [uid, str(doc_id)]}, "status": account_deletion.PENDING},
                {"$set": {"status": account_deletion.APPROVED, "decided_at": _now(), "decided_by": admin_id, "updated_at": _now()}},
            )
        _log(admin_id, "admin", "user_deleted", f"Deleted {role}:{uid}" + (f" — {reason}" if reason else ""))
        return JSONResponse({"success": True, "message": "User deleted"})

    else:
        raise HTTPException(status_code=400, detail=f"Unknown action: {action}")


async def _delete_account(doc: dict, role: str, id_field: str, uid: str) -> None:
    """Remove an account record, its token wallet and its login row."""
    col = _role_col_map()[role][0]
    doc_id = doc.get(id_field)
    await col.delete_one({"_id": doc["_id"]})
    tok_col = _token_col(role)
    if tok_col is not None and doc_id:
        await tok_col.delete_many({id_field: doc_id})
    if users_collection is not None:
        ids = [value for value in {uid, str(doc_id or "")} if value]
        await users_collection.delete_many({"$or": [{"user_id": {"$in": ids}}, {"unique_id": {"$in": ids}}]})
# SECTION END: USERS


# ==============================================================================
# SECTION START: ACCOUNT DELETION REQUESTS (from the Account tab of every self-registered role)
# ==============================================================================

@router.get("/api/admin/account-deletions")
async def list_account_deletions(request: Request, status: str = "pending", page: int = 1, limit: int = 20):
    """Deletion requests submitted by players, clubs, scouts, agents, data collection officers and
    supervisors, newest first, with a count per status."""
    await _require_admin(request)
    col = _require_collection(database, "database")[account_deletion.COLLECTION]
    status = (status or "").strip().lower()
    filt: Dict[str, Any] = {"status": status} if status in account_deletion.STATUSES else {}
    page, limit = max(1, page), max(1, min(limit, 100))
    total = await col.count_documents(filt)
    docs = await col.find(filt).sort("requested_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    rows = _ss(docs)
    for row in rows:
        found = await _find_user(str(row.get("user_id") or ""))
        row["account_exists"] = bool(found)
        if found:
            account = found[0]
            row["account"] = {
                "name": _display_name(account), "email": account.get("email", "") or "",
                "phone": account.get("phone", "") or "", "country": account.get("country", "") or "",
                "created_at": _sv(account.get("created_at")), "is_verified": bool(account.get("is_verified")),
                "is_active": account.get("is_active", True) is not False,
                "photo_url": account.get("photo_url") or account.get("profile_photo") or "",
            }
    summary = {name: await col.count_documents({"status": name}) for name in account_deletion.STATUSES}
    return JSONResponse({"requests": rows, "total": total, "page": page, "limit": limit, "summary": summary})


@router.post("/api/admin/account-deletions/{request_id}/{action}")
async def decide_account_deletion(request_id: str, action: str, request: Request):
    """approve → the account is deleted and the owner is emailed; decline → the account stays and the owner is told why."""
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    note = str((body or {}).get("reason") or "").strip()[:500]
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    action = action.lower()
    col = _require_collection(database, "database")[account_deletion.COLLECTION]
    doc = await col.find_one({"request_id": request_id})
    problem = account_deletion.decision_error(doc, action, note)
    if problem:
        raise HTTPException(status_code=404 if not doc else 400, detail=problem)

    uid = str(doc.get("user_id") or "")
    role = str(doc.get("user_type") or "")
    found = await _find_user(uid)
    name = doc.get("user_name", "") or ""
    email = (found[0].get("email", "") if found else "") or doc.get("user_email", "") or ""
    now = _now()

    if action == "approve":
        if found:
            await _delete_account(found[0], found[1], found[2], uid)
        await col.update_one({"_id": doc["_id"]}, {"$set": {
            "status": account_deletion.APPROVED, "decided_at": now, "decided_by": admin_id, "admin_note": note, "updated_at": now}})
        _log(admin_id, "admin", "account_deletion_approved", f"Deleted {role}:{uid} on the owner's request {request_id}")
        if email:
            title = "Your account has been deleted"
            message = ("As you requested, your EnejiStats account has been deleted. "
                       "You can no longer sign in with it. If you did not ask for this, reply to this email straight away.")
            greeting = f"<p style='color:#94a3b8;font-size:.88rem'>Hi <strong style='color:#f5b800'>{html_escape(name)}</strong>,</p>" if name else ""
            inner = f"<h2 style='margin:0 0 8px;color:#fff'>{title}</h2>{greeting}<p style='color:#e2e8f0;font-size:.9rem'>{html_escape(message)}</p>"
            await _send_bg(email, f"EnejiStats — {title}", message, _html_email(f"EnejiStats — {title}", inner))
        return JSONResponse({"success": True, "message": "Account deleted. The owner has been emailed." if email else "Account deleted."})

    await col.update_one({"_id": doc["_id"]}, {"$set": {
        "status": account_deletion.DECLINED, "decided_at": now, "decided_by": admin_id, "admin_note": note, "updated_at": now}})
    if found:
        await _role_col_map()[found[1]][0].update_one(
            {"_id": found[0]["_id"]}, {"$unset": account_deletion.CLEAR_USER_FLAGS, "$set": {"updated_at": now}})
    _log(admin_id, "admin", "account_deletion_declined", f"Declined deletion request {request_id} for {role}:{uid} — {note}")
    await _notify_user(uid, role, "Account deletion request declined",
                       f"Your request to delete your account was not approved, so your account stays active. Reason: {note}",
                       "account_deletion_declined", email=email, name=name)
    return JSONResponse({"success": True, "message": "Request declined. The owner has been notified."})
# SECTION END: ACCOUNT DELETION REQUESTS (from the Account tab of every self-registered role)


# ==============================================================================
# SECTION START: PENDING APPROVALS
# ==============================================================================

@router.get("/api/admin/pending-scouts")
async def pending_scouts(request: Request):
    await _require_admin(request)
    filt = {"approval_status": {"$in": ["pending", None]}}
    docs = await scouts_collection.find(filt).sort("created_at", -1).limit(100).to_list(100)
    return JSONResponse({"scouts": _ss(docs)})


@router.get("/api/admin/pending-players")
async def pending_players(request: Request):
    await _require_admin(request)
    filt = {"approval_status": "pending"}
    docs = await players_collection.find(filt).sort("created_at", -1).limit(100).to_list(100)
    return JSONResponse({"players": _ss(docs)})


async def _approval_update(col, id_field: str, entity_id: str,
                           approved: bool, admin_id: str, reason: str = "") -> bool:
    filt = {id_field: entity_id}
    doc = await col.find_one(filt)
    if not doc:
        return False
    upd = {
        "approval_status": "approved" if approved else "rejected",
        "is_active":       approved,
        "updated_at":      _now(),
    }
    if approved:
        upd["approved_at"] = _now()
        upd["approved_by"] = admin_id
    else:
        upd["rejected_at"]   = _now()
        upd["rejected_by"]   = admin_id
        upd["reject_reason"] = reason
    await col.update_one(filt, {"$set": upd})
    role = "player" if id_field == "player_id" else "dco" if id_field == "dco_id" else "scout"
    if approved:
        await _notify_user(entity_id, role, "Application Approved",
                           "Your EnejiStats application has been approved. You can now sign in and use your dashboard.",
                           "application_approved", email=doc.get("email", "") or "", name=_display_name(doc))
    else:
        await _notify_user(entity_id, role, "Application Not Approved",
                           f"Your EnejiStats application was not approved. Reason: {reason or 'not given'}.",
                           "application_rejected", email=doc.get("email", "") or "", name=_display_name(doc))
    return True


@router.post("/api/admin/approve-scout/{scout_id}")
async def approve_scout(scout_id: str, request: Request):
    admin    = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    ok = await _approval_update(scouts_collection, "scout_id", scout_id, True, admin_id)
    if not ok:
        ok = await _approval_update(dco_collection, "dco_id", scout_id, True, admin_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Scout not found")
    _log(admin_id, "admin", "scout_approved", f"Approved scout: {scout_id}")
    return JSONResponse({"success": True, "message": "Scout approved"})


@router.post("/api/admin/reject-scout/{scout_id}")
async def reject_scout(scout_id: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    reason   = (body.get("reason") or "Application not approved").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    ok = await _approval_update(scouts_collection, "scout_id", scout_id, False, admin_id, reason)
    if not ok:
        ok = await _approval_update(dco_collection, "dco_id", scout_id, False, admin_id, reason)
    if not ok:
        raise HTTPException(status_code=404, detail="Scout not found")
    _log(admin_id, "admin", "scout_rejected", f"Rejected scout: {scout_id} — {reason}")
    return JSONResponse({"success": True, "message": "Scout rejected"})


@router.post("/api/admin/approve-player/{player_id}")
async def approve_player(player_id: str, request: Request):
    admin    = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    ok = await _approval_update(players_collection, "player_id", player_id, True, admin_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Player not found")
    _log(admin_id, "admin", "player_approved", f"Approved player: {player_id}")
    return JSONResponse({"success": True, "message": "Player approved"})


@router.post("/api/admin/reject-player/{player_id}")
async def reject_player(player_id: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    reason   = (body.get("reason") or "Application not approved").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    ok = await _approval_update(players_collection, "player_id", player_id, False, admin_id, reason)
    if not ok:
        raise HTTPException(status_code=404, detail="Player not found")
    _log(admin_id, "admin", "player_rejected", f"Rejected player: {player_id} — {reason}")
    return JSONResponse({"success": True, "message": "Player rejected"})
# SECTION END: PENDING APPROVALS


# ==============================================================================
# SECTION START: STAFF / SUB-ADMINS
# ==============================================================================
# Canonical staff roles created by the admin dashboard.
# CO/CC profiles live in their existing role collections so their
# dedicated dashboards can authenticate them without migration logic.
# Sub-admin/content-manager profiles live in admins_collection, but keep
# their real role value instead of being incorrectly stored as "admin".

_STAFF_ROLE_ALIASES = {
    "communications_officer": "communication_officer",
    "co": "communication_officer",
    "customer_care_officer": "customer_care",
    "cc": "customer_care",
    "subadmin": "sub_admin",
}


def _canonical_staff_role(value: Any) -> str:
    """Normalize staff-role aliases through main.py's canonical role service."""
    key = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    key = _STAFF_ROLE_ALIASES.get(key, key)
    if normalize_role is None:
        return key
    try:
        return normalize_role(key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


def _staff_id_field(role: str) -> str:
    canonical = _canonical_staff_role(role)
    if ROLE_COLLECTION_MAP and canonical in ROLE_COLLECTION_MAP:
        return ROLE_COLLECTION_MAP[canonical][1]
    return "user_id"


def _validate_staff_password(password: str, email: str) -> None:
    """Validate the dashboard's module-specific password complexity requirements."""
    if not password or password != password.strip():
        raise HTTPException(status_code=422, detail="Password cannot start or end with spaces.")
    if len(password) < 10:
        raise HTTPException(status_code=422, detail="Password must be at least 10 characters long.")
    if not re.search(r"[A-Z]", password):
        raise HTTPException(status_code=422, detail="Password must contain at least one uppercase letter.")
    if not re.search(r"[a-z]", password):
        raise HTTPException(status_code=422, detail="Password must contain at least one lowercase letter.")
    if not re.search(r"[0-9]", password):
        raise HTTPException(status_code=422, detail="Password must contain at least one number.")
    if not re.search(r"[^A-Za-z0-9]", password):
        raise HTTPException(status_code=422, detail="Password must contain at least one special character.")
    local = (email or "").split("@")[0].lower()
    if local and local in password.lower():
        raise HTTPException(status_code=422, detail="Password cannot contain your email address.")


async def _staff_insert_document(role: str, body: dict, actor: dict) -> tuple[str, dict]:
    """Create staff through main.py's canonical platform identity service."""
    role = _canonical_staff_role(role)
    allowed = {"communication_officer", "customer_care", "content_manager", "sub_admin", "supervisor"}
    if role not in allowed:
        raise HTTPException(status_code=422, detail=f"Unsupported staff role: {role}")
    if create_platform_user is None:
        raise HTTPException(status_code=503, detail="Canonical user creation service not ready")

    name = (body.get("name") or body.get("full_name") or "").strip()
    email = normalize_email(body.get("email", "")) if normalize_email else str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    state = (body.get("state") or body.get("location") or "").strip()
    lga = (body.get("lga") or "").strip()
    city = (body.get("city") or "").strip()
    phone = (body.get("phone") or "").strip()
    status = (body.get("status") or "active").strip().lower()
    if not name or not email or not password or not state:
        raise HTTPException(status_code=400, detail="name, email, password, and state are required")
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=422, detail="A valid email address is required")
    _validate_staff_password(password, email)
    if status not in {"active", "pending", "suspended", "inactive"}:
        raise HTTPException(status_code=422, detail="Invalid staff status")

    permissions = body.get("permissions")
    if permissions is not None and not isinstance(permissions, list):
        raise HTTPException(status_code=422, detail="permissions must be an array")
    if permissions is not None:
        permissions = sorted({str(x).strip() for x in permissions if str(x).strip()})
    else:
        permissions = []

    parts = name.split()
    first_name = parts[0] if parts else name
    last_name = parts[-1] if len(parts) > 1 else ""
    middle_name = " ".join(parts[1:-1]) if len(parts) > 2 else ""
    actor_id = actor.get("admin_id") or actor.get("user_id") or actor.get("unique_id") or str(actor.get("_id", ""))

    extra_fields = {
        "name": name,
        "full_name": name,
        "phone": phone,
        "country": "Nigeria",
        "state": state,
        "location": state,
        "region": state,
        "lga": lga,
        "city": city,
        "permissions": permissions,
        "is_active": status == "active",
        "account_status": status,
        "email_verified": True,
        "is_verified": True,
        "approval_status": "approved",
        "created_by": actor_id,
        "created_via": "admin_dashboard",
    }
    try:
        doc = await create_platform_user(
            role=role,
            email=email,
            password=password,
            first_name=first_name,
            middle_name=middle_name,
            last_name=last_name,
            extra_fields=extra_fields,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="An account with this identity already exists") from exc

    id_field = _staff_id_field(role)
    user_id = doc.get(id_field) or doc.get("user_id") or doc.get("unique_id")
    if not user_id:
        raise HTTPException(status_code=500, detail="Canonical user creation returned no public ID")
    if users_collection is not None:
        await users_collection.update_one(
            {"user_id": user_id},
            {"$set": {"email_verified": True, "is_active": status == "active", "updated_at": _now()}},
        )
    return str(user_id), doc

@router.get("/api/admin/sub-admins")
async def list_sub_admins(
    request: Request,
    page: int = 1,
    limit: int = 15,
    search: str = "",
    role: str = "",
    state: str = "",
):
    await _require_admin(request)
    page = max(1, page)
    limit = max(1, min(limit, 100))
    search = (search or "").strip().lower()
    role_filter = _canonical_staff_role(role) if role else ""
    state_filter = (state or "").strip()

    role_sources = [
        (r, _role_col_map().get(r, (None, ""))[0])
        for r in ("communication_officer", "customer_care", "content_manager", "sub_admin", "supervisor")
    ]
    docs = []
    for source_role, col in role_sources:
        if col is None or (role_filter and role_filter != source_role):
            continue
        query: Dict[str, Any] = {"role": source_role}
        # Legacy CO/CC rows may not have role set; accept their role-specific IDs.
        if source_role == "communication_officer":
            query = {"$or": [{"role": source_role}, {"co_id": {"$exists": True}}]}
        elif source_role == "customer_care":
            query = {"$or": [{"role": source_role}, {"cc_id": {"$exists": True}}]}
        elif source_role == "supervisor":
            query = {"$or": [{"role": source_role}, {"supervisor_id": {"$exists": True}}]}
        if state_filter:
            query = {"$and": [query, {"$or": [{"state": state_filter}, {"location": state_filter}, {"region": state_filter}]}]}
        if search:
            rx = {"$regex": search, "$options": "i"}
            query = {"$and": [query, {"$or": [{"name": rx}, {"full_name": rx}, {"email": rx}, {"user_id": rx}, {"unique_id": rx}, {"co_id": rx}, {"cc_id": rx}, {"cm_id": rx}, {"sub_admin_id": rx}, {"supervisor_id": rx}]}]}
        rows = await col.find(query, {"password": 0}).to_list(1000)
        for row in rows:
            row["role"] = _canonical_staff_role(row.get("role") or source_role)
            row["state"] = row.get("state") or row.get("location") or row.get("region") or ""
            row["user_id"] = row.get("user_id") or row.get("unique_id") or row.get(_staff_id_field(source_role)) or str(row.get("_id", "")) or str(row.get("_id", ""))
            docs.append(row)

    docs.sort(key=lambda d: d.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    total = len(docs)
    skip = (page - 1) * limit
    page_docs = docs[skip:skip + limit]
    return JSONResponse({
        "admins": _ss(page_docs),
        "sub_admins": _ss(page_docs),
        "staff": _ss(page_docs),
        "total": total,
        "page": page,
        "total_pages": max(1, (total + limit - 1) // limit),
    })


@router.post("/api/admin/sub-admins")
async def create_sub_admin(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    role = _canonical_staff_role(body.get("role") or body.get("staff_role") or body.get("user_type") or "sub_admin")
    user_id, doc = await _staff_insert_document(role, body, admin)

    # Never return password/hash fields to the browser.
    safe = dict(doc)
    safe.pop("password", None)
    safe.pop("password_hash", None)
    safe.pop("hashed_password", None)
    return JSONResponse({
        "success": True,
        "created": True,
        "user_id": user_id,
        "sub_admin_id": user_id if role == "sub_admin" else None,
        "cm_id": user_id if role == "content_manager" else None,
        "role": role,
        "staff": _s(safe),
        "message": f"{role.replace('_', ' ').title()} created successfully",
    }, status_code=201)


@router.delete("/api/admin/sub-admins/{admin_id_param}")
async def delete_sub_admin(admin_id_param: str, request: Request):
    admin = await _require_admin(request)
    current_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if admin_id_param == current_id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")

    # Search all staff stores because the frontend action operates on the
    # unified staff list rather than only the admins collection.
    sources = [
        (role, *_role_col_map().get(role, (None, "")))
        for role in ("communication_officer", "customer_care", "content_manager", "sub_admin", "supervisor")
    ]
    for role, col, id_field in sources:
        if col is None:
            continue
        doc = await col.find_one({"$or": [{id_field: admin_id_param}, {"user_id": admin_id_param}, {"_id": _try_oid(admin_id_param)}]})
        if doc:
            await col.delete_one({"_id": doc["_id"]})
            canonical_id = doc.get(id_field) or doc.get("user_id") or doc.get("unique_id") or admin_id_param
            if users_collection is not None:
                await users_collection.delete_many({"$or": [{"user_id": canonical_id}, {"unique_id": canonical_id}]})
            return JSONResponse({"success": True, "message": f"{role.replace('_', ' ').title()} deleted"})
    raise HTTPException(status_code=404, detail="Staff account not found")
# SECTION END: STAFF / SUB-ADMINS


# ==============================================================================
# SECTION START: PAYMENT SETTLEMENT (single approval implementation)
# ==============================================================================

async def _settle_payment_intent(doc: Dict[str, Any], admin_id: str, tx_ref: str, note: str = "") -> Dict[str, Any]:
    """Idempotently settle a verified bank-transfer intent.

    A conditional pending -> processing transition prevents simultaneous admin
    clicks from crediting the same wallet/subscription twice. If processing
    fails, the intent is returned to receipt_uploaded for safe retry.
    """
    if payment_intents_collection is None or doc.get("_id") is None:
        raise HTTPException(status_code=409, detail="A canonical payment intent is required for settlement")
    current_status = str(doc.get("status") or "").lower()
    if current_status in {"approved", "active", "completed"}:
        return {"already_processed": True, "status": current_status}
    if current_status not in {"pending", "receipt_uploaded", "pending_review"}:
        raise HTTPException(status_code=409, detail=f"Payment cannot be approved from status '{current_status}'")

    claim = await payment_intents_collection.update_one(
        {"_id": doc["_id"], "status": doc.get("status")},
        {"$set": {"status": "processing", "processing_at": _now_utc(), "processing_by": admin_id}},
    )
    if not getattr(claim, "modified_count", 0):
        latest = await payment_intents_collection.find_one({"_id": doc["_id"]})
        latest_status = str((latest or {}).get("status") or "").lower()
        if latest_status in {"approved", "active", "completed"}:
            return {"already_processed": True, "status": latest_status}
        raise HTTPException(status_code=409, detail="This payment is already being processed")

    try:
        payment_type = str(doc.get("payment_type") or doc.get("paymentType") or "").upper()
        # Older records (officer purchases, first-generation top-ups) carry the owner and the
        # kind of payment under other names; payment_lifecycle reads every spelling.
        owner = _payment_lifecycle.owner_of(doc)
        payment_type = payment_type or _payment_lifecycle.payment_type_of(doc)
        raw_role = doc.get("role") or doc.get("user_type") or owner["role"] or ""
        role = normalize_role(raw_role) if normalize_role else str(raw_role).lower()
        user_id = owner["user_id"]
        if not user_id:
            raise ValueError("Payment intent has no associated user ID")
        now = _now_utc()

        if payment_type == "TOKEN_PURCHASE":
            tokens = int(doc.get("tokens") or 0)
            if tokens <= 0:
                raise ValueError("Payment intent has an invalid token quantity")
            if credit_tokens is None:
                raise RuntimeError("Token credit service is unavailable")
            await credit_tokens(user_id, role, tokens, admin_id, f"Verified payment {tx_ref}")
            settlement = {"tokens_credited": tokens}
        elif payment_type == "SUBSCRIPTION":
            plan = str(doc.get("plan") or doc.get("selected_plan") or doc.get("selectedPlan") or "").lower()
            duration_days = {"monthly": 30, "month": 30, "quarterly": 90, "annual": 365, "yearly": 365, "six_month": 180, "6_month": 180}.get(plan)
            if not duration_days:
                raise ValueError(f"Unsupported subscription plan '{plan}'")
            if subscriptions_collection is None:
                raise RuntimeError("Subscription storage is unavailable")
            expires = now + timedelta(days=duration_days)
            # Keep one canonical subscription discoverable through every public
            # identity spelling used by role dashboards (agents use agent_id).
            identity_fields = {"user_id": user_id, "unique_id": user_id,
                               "role": role, "user_type": role}
            if role == "agent":
                identity_fields.update({"agent_id": user_id, "agentId": user_id})
            subscription_filter = {"$or": [
                {field: user_id} for field in ("user_id", "unique_id", "agent_id", "agentId")
            ]}
            await subscriptions_collection.update_one(
                subscription_filter,
                {"$set": {
                    **identity_fields, "plan": plan, "subscription_status": "ACTIVE",
                    "status": "active", "started_at": now, "expires_at": expires,
                    "tx_ref": tx_ref, "updated_at": now,
                }, "$setOnInsert": {"created_at": now}},
                upsert=True,
            )
            # Mirror the activated state on the agent profile for legacy shell
            # banners and account consumers; the subscriptions collection stays
            # the source of truth for the subscription tab.
            if role == "agent" and agents_collection is not None:
                await agents_collection.update_one(
                    {"$or": [{"agent_id": user_id}, {"user_id": user_id}, {"unique_id": user_id}]},
                    {"$set": {"subscription_status": "active", "subscription_plan": plan,
                              "subscription_start_date": now, "subscription_end_date": expires,
                              "updated_at": now}},
                )
            settlement = {"subscription_plan": plan, "expires_at": expires}
        else:
            raise ValueError(f"Unsupported payment type '{payment_type}'")

        await payment_intents_collection.update_one(
            {"_id": doc["_id"], "status": "processing"},
            {"$set": {
                "status": "approved", "approved_at": now, "approved_by": admin_id,
                "admin_note": note, "processed_at": now, "settlement": settlement,
                "updated_at": now,
            }},
        )
        await _payment_lifecycle.clear_open_notice(doc)
        # The receipt-upload flow also creates a transaction-history row before
        # review. Bring that row forward to the final settlement state so the
        # agent's payment history cannot remain stuck at pending_review.
        if transactions_collection is not None:
            await transactions_collection.update_many(
                {"$or": [{"tx_ref": tx_ref}, {"reference": tx_ref}]},
                {"$set": {"status": "approved", "approved_at": now,
                          "approved_by": admin_id, "updated_at": now,
                          "settlement": settlement}},
            )
        return {"already_processed": False, "status": "approved", **settlement}
    except Exception:
        await payment_intents_collection.update_one(
            {"_id": doc["_id"], "status": "processing"},
            {"$set": {"status": "pending_review", "processing_error_at": _now_utc(), "updated_at": _now_utc()}},
        )
        raise
# SECTION END: PAYMENT SETTLEMENT (single approval implementation)


# ============================================================
# ── PAYMENT RECEIPTS ────────────────────────────────────────
# ============================================================

# ==============================================================================
# SECTION START: PAYMENTS — one record per payment (intent + receipt + decision)
# ==============================================================================
#
# A bank-transfer payment moves through three steps on ONE document in
# payment_intents: created ("pending") → receipt uploaded ("pending_review" /
# "receipt_uploaded") → decided ("approved" / "rejected" /
# "payment_not_received"). The former "payment intents" and "payment receipts"
# admin routes read and wrote that same document through two separate code
# paths with different rules; they now share the functions below.

_PAYMENT_REVIEW = ("pending_review", "receipt_uploaded")
_PAYMENT_AWAITING = _payment_lifecycle.AWAITING
_PAYMENT_SETTLED = ("approved", "active", "completed", "successful")
_PAYMENT_DECLINED = ("rejected", "payment_not_received", "failed")


def _payment_status(doc: Optional[dict]) -> str:
    return str((doc or {}).get("status") or "").strip().lower()


def _payment_has_receipt(doc: Optional[dict]) -> bool:
    # receipt_url, or the proof_url written by officer purchases — one rule (payment_lifecycle.py).
    return _payment_lifecycle.has_receipt(doc)


def payment_decision_error(doc: Optional[dict], action: str) -> Optional[str]:
    """Why `action` is not allowed on this payment right now (None when it is).

    approve          needs an uploaded receipt on a bank transfer still under review
    confirm-payment  the same without the receipt requirement (money seen in the bank)
    reject, mark-pnr only before a payment is settled — a settled payment has already
                     credited tokens or activated a subscription
    """
    status = _payment_status(doc)
    if action in ("approve", "confirm-payment"):
        if status in _PAYMENT_SETTLED:
            return None                      # idempotent: reported as already processed
        if status == "processing":
            return "This payment is already being processed"
        if status in _PAYMENT_DECLINED:
            return f"This payment was already closed as '{status}'. Ask the customer to start a new payment."
        if action == "approve":
            method = _payment_lifecycle.method_of(doc)
            if method == "bank_transfer" and not _payment_has_receipt(doc):
                return "The customer has not uploaded a receipt yet, so this payment cannot be approved"
        return None
    if action in ("reject", "mark-pnr"):
        if status in _PAYMENT_SETTLED or status == "processing":
            return "This payment has already been approved and credited, so it can no longer be rejected"
        return None
    return f"Unknown action: {action}"


def _payment_item(doc: dict) -> str:
    kind = str(doc.get("payment_type") or doc.get("paymentType") or doc.get("type") or "").upper()
    if "SUBSCRIPTION" in kind:
        plan = str(doc.get("plan") or doc.get("selected_plan") or "").replace("_", " ")
        return f"{plan} subscription".strip()
    tokens = int(doc.get("tokens") or 0)
    return f"{tokens} token{'s' if tokens != 1 else ''}" if tokens else "token purchase"


def _payment_amount(doc: dict) -> str:
    try:
        return f"₦{float(doc.get('amount') or 0):,.0f}"
    except (TypeError, ValueError):
        return "your payment"


def payment_decision_message(doc: dict, action: str, reason: str = "", settlement: Optional[dict] = None) -> tuple:
    """(title, message, notification type) sent to the customer for a decision."""
    ref = doc.get("tx_ref") or doc.get("reference") or ""
    amount = _payment_amount(doc)
    settlement = settlement or {}
    if action in ("approve", "confirm-payment"):
        if settlement.get("tokens_credited"):
            outcome = f"{int(settlement['tokens_credited'])} tokens have been added to your wallet."
        elif settlement.get("subscription_plan"):
            until = settlement.get("expires_at")
            until_text = f" until {until.strftime('%d %b %Y')}" if hasattr(until, "strftime") else ""
            outcome = f"Your {str(settlement['subscription_plan']).replace('_', ' ')} subscription is now active{until_text}."
        else:
            outcome = f"Your {_payment_item(doc)} is now active."
        return ("Payment Approved", f"Your payment {ref} of {amount} has been confirmed. {outcome}", "payment_approved")
    if action == "reject":
        why = f" Reason: {reason}." if reason else ""
        return ("Payment Rejected",
                f"Your payment {ref} of {amount} for {_payment_item(doc)} could not be verified.{why} "
                "Nothing was credited. You can start a new payment from your dashboard or contact support.",
                "payment_rejected")
    why = f" Note from our team: {reason}." if reason else ""
    return ("Payment Not Received",
            f"We have not received your transfer for payment {ref} of {amount}.{why} "
            "Please check with your bank, then start a new payment or contact support.",
            "payment_not_received")


async def _decide_payment(tx_ref: str, action: str, reason: str, request: Request) -> JSONResponse:
    """Approve, reject or mark a payment as not received, then tell the customer."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    reason = (reason or "").strip()
    if action not in ("approve", "reject", "mark-pnr", "confirm-payment"):
        raise HTTPException(status_code=400, detail=f"Unknown action: {action}")
    doc = await _find_payment(tx_ref)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Payment '{tx_ref}' not found")
    if action == "reject" and not reason:
        raise HTTPException(status_code=422, detail="Give the customer a reason for rejecting this payment")
    problem = payment_decision_error(doc, action)
    if problem:
        raise HTTPException(status_code=409, detail=problem)

    settlement: Dict[str, Any] = {}
    if action in ("approve", "confirm-payment"):
        new_status = "approved"
        settlement = await _settle_payment_intent(doc, admin_id, tx_ref, reason)
        if settlement.get("already_processed"):
            return JSONResponse({"success": True, "tx_ref": tx_ref, "status": settlement.get("status") or "approved",
                                 "action": action, "already_processed": True, "message": "Payment was already approved"})
    else:
        new_status = "rejected" if action == "reject" else "payment_not_received"
        now = _now_utc()
        fields: Dict[str, Any] = {"status": new_status, "updated_at": now, "admin_id": admin_id,
                                  "decided_at": now, "rejected_by": admin_id,
                                  "rejection_reason": reason, "admin_note": reason}
        if action == "reject":
            fields["rejected_at"] = now
        # Conditional on the status read above, so a simultaneous approval cannot be overwritten.
        claimed = False
        if payment_intents_collection is not None and doc.get("_id") is not None:
            result = await payment_intents_collection.update_one(
                {"_id": doc["_id"], "status": doc.get("status")}, {"$set": fields})
            claimed = bool(getattr(result, "modified_count", 0))
            if not claimed and not getattr(result, "matched_count", 0):
                latest = await payment_intents_collection.find_one({"_id": doc["_id"]})
                if latest is not None:
                    raise HTTPException(status_code=409, detail="This payment was changed by someone else; refresh and try again")
        if not claimed and not await _update_payment(tx_ref, {"$set": fields}):
            raise HTTPException(status_code=404, detail=f"Payment '{tx_ref}' not found")
        if transactions_collection is not None:
            try:
                await transactions_collection.update_many(
                    {"$or": [{"tx_ref": tx_ref}, {"reference": tx_ref}], "status": {"$nin": list(_PAYMENT_SETTLED)}},
                    {"$set": {"status": new_status, "updated_at": now, "rejection_reason": reason}})
            except Exception:
                pass

    _owner = _payment_lifecycle.owner_of(doc)
    user_id = _owner["user_id"]
    user_type = str(doc.get("role") or doc.get("user_type") or _owner["role"] or "")
    notified = False
    # A decided payment is no longer "not completed" on the customer's dashboard.
    await _payment_lifecycle.clear_open_notice(doc)
    if user_id:
        title, message, notif_type = payment_decision_message(doc, action, reason, settlement)
        await _notify_user(user_id, user_type, title, message, notif_type, email=doc.get("email", "") or "",
                           extra={"tx_ref": tx_ref, "reference_id": tx_ref})
        notified = True
    _log(admin_id, "admin", f"payment_{action.replace('-', '_')}", f"Payment {tx_ref} → {new_status}" + (f" — {reason}" if reason else ""))
    return JSONResponse({
        "success": True, "tx_ref": tx_ref, "status": new_status, "action": action,
        "notified": notified, "settlement": _s(settlement) if settlement else {},
        "message": {"approved": "Payment approved", "rejected": "Payment rejected"}.get(new_status, "Payment marked as not received"),
    })


async def _payment_summary(base_query: Dict[str, Any]) -> Dict[str, Any]:
    """Counts and amounts per step, for the tiles above the payment cards."""
    out = {"review": 0, "awaiting": 0, "approved": 0, "declined": 0, "total": 0,
           "review_amount": 0, "approved_amount": 0}
    try:
        rows = await payment_intents_collection.aggregate([
            {"$match": base_query},
            {"$group": {"_id": "$status", "count": {"$sum": 1}, "amount": {"$sum": {"$ifNull": ["$amount", 0]}}}},
        ]).to_list(100)
    except Exception:
        return out
    for row in rows:
        status = str(row.get("_id") or "").lower() or "pending"
        count, amount = int(row.get("count") or 0), row.get("amount") or 0
        out["total"] += count
        if status in _PAYMENT_REVIEW:
            out["review"] += count
            out["review_amount"] += amount
        elif status in _PAYMENT_AWAITING:
            out["awaiting"] += count
        elif status in _PAYMENT_SETTLED:
            out["approved"] += count
            out["approved_amount"] += amount
        elif status in _PAYMENT_DECLINED:
            out["declined"] += count
    return out


@router.get("/api/admin/payment-intents")
async def admin_list_payment_intents(
    request: Request,
    status: Optional[str] = None,
    limit:  int           = 200,
    page:   int           = 1,
    month:  Optional[str] = None,
    search: Optional[str] = None,
):
    """
    Payment register: every payment with its receipt and decision.

    status  one status or a comma-separated list (e.g. "pending_review,receipt_uploaded")
    month   YYYY-MM
    search  reference or account ID
    Response: { total, intents, payments, receipts, summary }
    """
    await _require_admin(request)
    col = _require_collection(payment_intents_collection, "payment_intents_collection")
    # The register never lists an abandoned intent: unattended ones (no receipt, payment
    # window closed) are withdrawn before the page is read. Receipts are always kept.
    await _payment_lifecycle.sweep_if_due()
    page, limit = max(1, page), max(1, min(limit, 500))
    base: Dict[str, Any] = {}
    month_filter = _build_month_filter(month)
    if month_filter:
        base["created_at"] = month_filter
    term = (search or "").strip()
    if term:
        rx = {"$regex": re.escape(term), "$options": "i"}
        base["$or"] = [{"tx_ref": rx}, {"reference": rx}, {"intent_id": rx}, {"user_id": rx}, {"unique_id": rx}]
    query = dict(base)
    statuses = [part.strip() for part in str(status or "").split(",") if part.strip() and part.strip() != "all"]
    if len(statuses) == 1:
        query["status"] = statuses[0]
    elif statuses:
        query["status"] = {"$in": statuses}
    total = await col.count_documents(query)
    docs = await col.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(length=limit)
    intents = await _attach_user_names([_serialize(d) for d in docs])
    for item in intents:
        item["has_receipt"] = _payment_has_receipt(item)
        item["receipt_url"] = item.get("receipt_url") or _payment_lifecycle.receipt_of(item)
        item["method"] = _payment_lifecycle.method_of(item)
        item["stage"] = _payment_lifecycle.stage_of(item)
        item["can_decide"] = (item["stage"] == "under_review" and item["has_receipt"])
        closes = _payment_lifecycle.closes_at(item) if item["stage"] == "awaiting_payment" else None
        # When an intent still waiting for the customer is withdrawn automatically.
        item["auto_clears_at"] = closes.isoformat() if closes else ""
    return JSONResponse({"total": total, "page": page, "intents": intents, "payments": intents,
                         "receipts": intents, "summary": await _payment_summary(base)})


@router.get("/api/admin/payment-receipts")
async def list_payment_receipts(request: Request, status: str = "", page: int = 1, limit: int = 50):
    """Same register as /api/admin/payment-intents (kept for existing links)."""
    return await admin_list_payment_intents(request, status=status, limit=limit, page=page)


@router.get("/api/admin/payment-receipts/{tx_ref}")
async def get_receipt(tx_ref: str, request: Request):
    await _require_admin(request)
    doc = await _find_payment(tx_ref)
    if not doc:
        raise HTTPException(status_code=404, detail="Receipt not found")
    return JSONResponse((await _attach_user_names([_s(doc)]))[0])


async def _reason_from(request: Request) -> str:
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        return ""
    return str(body.get("reason") or body.get("note") or "").strip()


@router.post("/api/admin/payment-receipts/{tx_ref}/approve")
async def approve_receipt(tx_ref: str, request: Request):
    return await _decide_payment(tx_ref, "approve", await _reason_from(request), request)


@router.post("/api/admin/payment-receipts/{tx_ref}/reject")
async def reject_receipt(tx_ref: str, request: Request):
    return await _decide_payment(tx_ref, "reject", await _reason_from(request), request)


@router.post("/api/admin/payment-intents/{tx_ref}/approve")
@router.post("/api/admin/payments/{tx_ref}/approve")
async def payment_intent_approve(tx_ref: str, body: PaymentActionBody, request: Request):
    return await _decide_payment(tx_ref, "approve", body.reason or "", request)


@router.post("/api/admin/payment-intents/{tx_ref}/reject")
@router.post("/api/admin/payments/{tx_ref}/reject")
async def payment_intent_reject(tx_ref: str, body: PaymentActionBody, request: Request):
    return await _decide_payment(tx_ref, "reject", body.reason or "", request)


@router.post("/api/admin/payment-intents/{tx_ref}/mark-pnr")
@router.post("/api/admin/payments/{tx_ref}/mark-pnr")
async def payment_intent_mark_pnr(tx_ref: str, body: PaymentActionBody, request: Request):
    return await _decide_payment(tx_ref, "mark-pnr", body.reason or "", request)


@router.post("/api/admin/payment-intents/{tx_ref}/confirm-payment")
@router.post("/api/admin/payments/{tx_ref}/confirm-payment")
async def payment_intent_confirm_payment(tx_ref: str, body: PaymentActionBody, request: Request):
    return await _decide_payment(tx_ref, "confirm-payment", body.reason or "", request)


@router.get("/api/admin/subscriptions")
async def list_subscriptions(
    request: Request,
    status: str = "",
    user_type: str = "",
    page: int = 1,
    limit: int = 15,
):
    await _require_admin(request)
    filt: Dict[str, Any] = {}
    if status:
        filt["status"] = status
    if user_type:
        filt["$or"] = [{"user_type": user_type}, {"role": user_type}]
    page, limit = max(1, page), max(1, min(limit, 200))
    total = await subscriptions_collection.count_documents(filt)
    skip  = (page - 1) * limit
    docs  = await subscriptions_collection.find(filt).sort("started_at", -1).skip(skip).limit(limit).to_list(limit)
    return JSONResponse({
        "subscriptions": await _attach_user_names(_ss(docs)),
        "total":         total,
        "page":          page,
        "total_pages":   max(1, (total + limit - 1) // limit),
    })


# NOTE: /subscriptions/grant and /subscriptions/send-trial-warnings must be
# registered BEFORE /subscriptions/{uid}/extend to avoid FastAPI treating
# "grant" and "send-trial-warnings" as a {uid} path parameter.

@router.post("/api/admin/subscriptions/grant")
async def grant_subscription(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    uid      = (body.get("user_id") or body.get("uid") or "").strip()
    plan     = (body.get("plan") or "").strip()
    days     = int(body.get("days") or 30)
    note     = (body.get("note") or "Admin grant").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if not uid or not plan:
        raise HTTPException(status_code=400, detail="user_id and plan are required")
    result = await _find_user(uid)
    if not result:
        raise HTTPException(status_code=404, detail="User not found")
    _, role, _ = result
    expires_at = _now() + timedelta(days=days)
    await subscriptions_collection.update_one(
        {"user_id": uid},
        {"$set": {"user_id": uid, "user_type": role, "plan": plan, "status": "active",
                  "started_at": _now(), "expires_at": expires_at,
                  "granted_by": admin_id, "grant_note": note, "updated_at": _now()}},
        upsert=True,
    )
    if subscription_audit_collection is not None:
        await subscription_audit_collection.insert_one({
            "user_id": uid, "user_type": role, "action": "grant",
            "plan": plan, "days": days, "note": note, "admin_id": admin_id, "created_at": _now(),
        })
    await _notify_user(uid, role, "Subscription Granted",
                       f"You have been given a {plan.replace('_', ' ')} subscription for {days} days. It is active until {expires_at.strftime('%d %b %Y')}.",
                       "subscription_granted")
    _log(admin_id, "admin", "sub_granted", f"Granted {plan} ({days}d) to {uid}")
    return JSONResponse({"success": True, "message": "Subscription granted", "expires_at": _sv(expires_at)})


@router.post("/api/admin/subscriptions/send-trial-warnings")
async def send_trial_warnings(request: Request):
    admin    = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    async def _inner():
        try:
            for col_name, (col, id_field) in _role_col_map().items():
                if col is None or col_name == "admin":
                    continue
                cursor = col.find({"subscription_status": "trial"})
                async for doc in cursor:
                    email = doc.get("email", "")
                    name  = _display_name(doc)
                    trial_ends = doc.get("trial_ends_at") or _now() + timedelta(days=0)
                    try:
                        if isinstance(trial_ends, str):
                            trial_ends = datetime.fromisoformat(trial_ends.replace("Z", "+00:00"))
                        if trial_ends.tzinfo is None:
                            trial_ends = trial_ends.replace(tzinfo=timezone.utc)
                        days_left = max(0, (trial_ends - _now()).days)
                    except Exception:
                        days_left = 0
                    if email and send_email:
                        inner = (
                            f"<h2 style='color:#f59e0b'>{days_left} Day{'s' if days_left != 1 else ''} Left on Your Free Trial</h2>"
                            f"<p style='color:#94a3b8'>Hi <strong style='color:#f5b800'>{name}</strong>,<br/>"
                            "Your EnejiStats free trial is ending soon. Subscribe to keep access.</p>"
                        )
                        subj = f"EnejiStats — Trial Expires in {days_left} Day{'s' if days_left != 1 else ''}"
                        asyncio.ensure_future(send_email(email, subj, subj, _html_email(subj, inner)))
        except Exception as exc:
            if logger:
                logger.error("[trial_warnings] Error: %s", exc)

    asyncio.ensure_future(_inner())
    _log(admin_id, "admin", "trial_warnings_sent", "Trial warning emails dispatched")
    return JSONResponse({"success": True, "message": "Trial warning emails dispatched"})


@router.post("/api/admin/subscriptions/{uid}/extend")
async def extend_subscription(uid: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    days     = int(body.get("days") or 0)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if days <= 0:
        raise HTTPException(status_code=400, detail="days must be positive")
    sub = await subscriptions_collection.find_one({"user_id": uid})
    if not sub:
        raise HTTPException(status_code=404, detail="No subscription found")
    current = sub.get("expires_at")
    if current:
        if isinstance(current, str):
            try:
                current = datetime.fromisoformat(current.replace("Z", "+00:00"))
            except Exception:
                current = _now()
        if getattr(current, "tzinfo", None) is None:
            current = current.replace(tzinfo=timezone.utc)
        base = max(current, _now())
    else:
        base = _now()
    new_expiry = base + timedelta(days=days)
    await subscriptions_collection.update_one(
        {"user_id": uid},
        {"$set": {"expires_at": new_expiry, "extended_by": admin_id,
                  "extended_at": _now(), "status": "active", "updated_at": _now()}},
    )
    if subscription_audit_collection is not None:
        await subscription_audit_collection.insert_one({
            "user_id": uid,
            "user_type": sub.get("user_type") or sub.get("role") or "",
            "action": "extend",
            "plan": sub.get("plan") or "",
            "days": days,
            "note": f"Subscription extended by {days} days",
            "admin_id": admin_id,
            "created_at": _now(),
        })
    await _notify_user(uid, sub.get("user_type") or sub.get("role") or "", "Subscription Extended",
                       f"Your subscription has been extended by {days} days. It now ends on {new_expiry.strftime('%d %b %Y')}.",
                       "subscription_extended")
    _log(admin_id, "admin", "sub_extended", f"Extended sub for {uid} by {days}d")
    return JSONResponse({"success": True, "message": f"Extended by {days} days", "expires_at": _sv(new_expiry)})


@router.post("/api/admin/subscriptions/{uid}/cancel")
async def cancel_subscription(uid: str, request: Request):
    admin    = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    sub = await subscriptions_collection.find_one({"user_id": uid})
    if not sub:
        raise HTTPException(status_code=404, detail="No subscription found")
    await subscriptions_collection.update_one(
        {"user_id": uid},
        {"$set": {"status": "cancelled", "cancelled_at": _now(), "cancelled_by": admin_id, "updated_at": _now()}},
    )
    if subscription_audit_collection is not None:
        await subscription_audit_collection.insert_one({
            "user_id": uid,
            "user_type": sub.get("user_type") or sub.get("role") or "",
            "action": "cancel",
            "plan": sub.get("plan") or "",
            "days": 0,
            "note": "Subscription cancelled by administrator",
            "admin_id": admin_id,
            "created_at": _now(),
        })
    await _notify_user(uid, sub.get("user_type") or sub.get("role") or "", "Subscription Cancelled",
                       "Your subscription has been cancelled by an administrator. Contact support if you think this is a mistake.",
                       "subscription_cancelled")
    _log(admin_id, "admin", "sub_cancelled", f"Cancelled sub for {uid}")
    return JSONResponse({"success": True, "message": "Subscription cancelled"})


@router.get("/api/admin/subscriptions/receipts")
async def subscriptions_receipts(request: Request, status: str = "", limit: int = 15):
    """Same register as /api/admin/payment-intents (kept for existing links)."""
    return await admin_list_payment_intents(request, status=status, limit=limit, page=1)


@router.get("/api/admin/tokens/overview")
async def tokens_overview(request: Request):
    await _require_admin(request)

    async def _stats(col):
        if col is None:
            return {"wallets": 0, "balance": 0}
        try:
            agg = await col.aggregate([
                {"$group": {"_id": None, "total": {"$sum": "$balance"}, "count": {"$sum": 1}}}
            ]).to_list(1)
            if agg:
                return {"wallets": agg[0]["count"], "balance": agg[0]["total"]}
        except Exception:
            pass
        return {"wallets": 0, "balance": 0}

    p, c, s, d, a = await asyncio.gather(
        _stats(player_tokens_collection),
        _stats(club_tokens_collection),
        _stats(scout_tokens_collection),
        _stats(dco_tokens_collection),
        _stats(agent_tokens_collection),
    )
    total = p["balance"] + c["balance"] + s["balance"] + d["balance"] + a["balance"]
    return JSONResponse({
        "total_tokens_in_circulation": total,
        "total_player_tokens":         p["balance"],
        "total_club_tokens":           c["balance"],
        "total_scout_tokens":          s["balance"],
        "scout_tokens":                s["balance"],
        "total_dco_tokens":            d["balance"],
        "total_agent_tokens":          a["balance"],
        "agent_tokens":                a["balance"],
        "by_type": {
            "player": p["balance"],
            "club":   c["balance"],
            "scout":  s["balance"],
            "dco":    d["balance"],
            "agent":  a["balance"],
        },
        "by_role": {
            "player": p,
            "club":   c,
            "scout":  s,
            "dco":    d,
            "agent":  a,
        },
        "wallet_count": p["wallets"] + c["wallets"] + s["wallets"] + d["wallets"] + a["wallets"],
    })


@router.get("/api/admin/tokens/history")
async def tokens_history(
    request: Request,
    limit: int = 500,
    sort: str = "desc",
    type: str = "",
):
    await _require_admin(request)
    limit = min(2000, max(1, limit))
    filt: Dict[str, Any] = {}
    if type in ("credit", "debit"):
        filt["type"] = type

    sort_dir = -1 if sort in ("desc", "newest") else 1

    # Pull from both transaction collections
    all_txns = []
    for col in [c for c in [transactions_collection, token_transactions_collection] if c is not None]:
        try:
            docs = await col.find(filt).sort("created_at", sort_dir).limit(limit).to_list(limit)
            all_txns.extend(docs)
        except Exception:
            pass

    # Deduplicate by _id
    seen, unique = set(), []
    for doc in all_txns:
        key = str(doc.get("_id", id(doc)))
        if key not in seen:
            seen.add(key)
            unique.append(doc)
    unique.sort(key=lambda d: d.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=(sort_dir == -1))

    return JSONResponse({"transactions": _ss(unique[:limit]), "history": _ss(unique[:limit]), "total": len(unique)})


@router.post("/api/admin/tokens/credit")
async def standalone_token_credit(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    uid      = (body.get("user_id") or body.get("uid") or "").strip()
    amount   = int(body.get("amount") or 0)
    reason   = (body.get("reason") or "Admin credit").strip()
    requested_role = (body.get("user_type") or body.get("role") or "").strip()
    admin_id = admin.get("admin_id") or admin.get("user_id") or admin.get("unique_id") or str(admin.get("_id", ""))
    if not uid or amount <= 0:
        raise HTTPException(status_code=400, detail="user_id and positive amount are required")
    res = await _find_user(uid)
    if not res:
        raise HTTPException(status_code=404, detail="User not found")
    _, role, _ = res
    if requested_role:
        try:
            if (normalize_role(requested_role) if normalize_role else requested_role.lower()) != role:
                raise HTTPException(status_code=422, detail="Role does not match the target user")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid role")
    try:
        out = await credit_tokens(uid, role, amount, admin_id, reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    _log(admin_id, "admin", "token_credit", f"Credited {amount} to {role}:{uid} — {reason}")
    return JSONResponse(out)


@router.post("/api/admin/tokens/debit")
async def standalone_token_debit(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    uid      = (body.get("user_id") or body.get("uid") or "").strip()
    amount   = int(body.get("amount") or 0)
    reason   = (body.get("reason") or "Admin debit").strip()
    requested_role = (body.get("user_type") or body.get("role") or "").strip()
    admin_id = admin.get("admin_id") or admin.get("user_id") or admin.get("unique_id") or str(admin.get("_id", ""))
    if not uid or amount <= 0:
        raise HTTPException(status_code=400, detail="user_id and positive amount are required")
    res = await _find_user(uid)
    if not res:
        raise HTTPException(status_code=404, detail="User not found")
    _, role, _ = res
    if requested_role:
        try:
            if (normalize_role(requested_role) if normalize_role else requested_role.lower()) != role:
                raise HTTPException(status_code=422, detail="Role does not match the target user")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid role")
    try:
        out = await deduct_tokens(uid, role, amount, admin_id, reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    _log(admin_id, "admin", "token_debit", f"Debited {amount} from {role}:{uid} — {reason}")
    return JSONResponse(out)


@router.get("/api/admin/entity-details/{role}/{query}")
async def entity_details(role: str, query: str, request: Request):
    await _require_admin(request)
    try:
        canonical_role = normalize_role(role) if normalize_role else role.strip().lower()
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Unknown role: {role}")
    ci = _role_col_map().get(canonical_role)
    if not ci or ci[0] is None:
        raise HTTPException(status_code=400, detail=f"Unknown role: {role}")
    col, id_field = ci
    doc = await col.find_one({id_field: query})
    if not doc:
        doc = await col.find_one({"email": {"$regex": f"^{query}$", "$options": "i"}})
    if not doc:
        doc = await col.find_one({"$or": [
            {"full_name": {"$regex": query, "$options": "i"}},
            {"name":      {"$regex": query, "$options": "i"}},
        ]})
    if not doc:
        raise HTTPException(status_code=404, detail="Entity not found")
    uid = doc.get(id_field) or str(doc.get("_id", ""))
    tok_col = _token_col(canonical_role)
    wallet = await tok_col.find_one({id_field: uid}) if tok_col is not None else None
    out = _s(doc)
    out["token_balance"] = wallet.get("balance", 0) if wallet else 0
    out["uid"] = uid
    return JSONResponse({"entity": out, "user": out})
# SECTION END: PAYMENTS — one record per payment (intent + receipt + decision)


# ==============================================================================
# SECTION START: DCO TIER MANAGEMENT
# ==============================================================================

@router.get("/api/admin/tier-management")
async def tier_management(request: Request):
    await _require_admin(request)
    settings = await platform_settings_collection.find_one({"key": "dco_tiers"}) if platform_settings_collection is not None else None
    dcos_cursor = dco_collection.find({}).sort("created_at", -1).limit(500) if dco_collection is not None else None
    dcos = _ss(await dcos_cursor.to_list(500)) if dcos_cursor else []
    default_rates = {
        "tier1": {"grassroots": 1500, "academy": 2000, "university": 2000, "semi_professional": 2500, "professional": 3000, "club": 3500},
        "tier2": {"grassroots": 2000, "academy": 2500, "university": 2500, "semi_professional": 3000, "professional": 3500, "club": 4000},
        "tier3": {"grassroots": 2500, "academy": 3000, "university": 3000, "semi_professional": 3500, "professional": 4000, "club": 5000},
    }
    return JSONResponse({
        "dcos":  dcos,
        "tiers": (settings or {}).get("tiers", {}),
        "rates": (settings or {}).get("rates", default_rates),
    })


@router.patch("/api/admin/data-scouts/{scout_id}/tier")
async def change_dco_tier(scout_id: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    direction = (body.get("direction") or "").lower()  # "up" or "down"
    admin_id  = admin.get("admin_id") or str(admin.get("_id", ""))

    doc = await dco_collection.find_one({"dco_id": scout_id}) if dco_collection is not None else None
    if not doc:
        doc = await scouts_collection.find_one({"scout_id": scout_id}) if scouts_collection is not None else None
        col, id_field = scouts_collection, "scout_id"
    else:
        col, id_field = dco_collection, "dco_id"

    if not doc:
        raise HTTPException(status_code=404, detail="Scout/DCO not found")

    current_tier = int(doc.get("tier") or 1)
    if direction == "up":
        new_tier = min(current_tier + 1, 3)
    elif direction == "down":
        new_tier = max(current_tier - 1, 1)
    else:
        new_tier = int(body.get("tier") or current_tier)
        new_tier = max(1, min(3, new_tier))

    await col.update_one(
        {id_field: scout_id},
        {"$set": {"tier": new_tier, "tier_updated_by": admin_id, "tier_updated_at": _now(), "updated_at": _now()}},
    )
    _log(admin_id, "admin", "tier_changed", f"Changed tier for {scout_id}: {current_tier} → {new_tier}")
    if new_tier != current_tier and id_field == "dco_id":
        await _send_notification(scout_id, "dco", "Your Tier Changed",
                                 f"You are now a Tier {new_tier} officer. Your pay rates follow the new tier.",
                                 "tier_changed")
    return JSONResponse({"success": True, "tier": new_tier, "message": f"Tier updated to {new_tier}"})
# SECTION END: DCO TIER MANAGEMENT


# ==============================================================================
# SECTION START: BROADCASTS / MESSAGES
# ==============================================================================

@router.get("/api/admin/messages/history")
async def messages_history(request: Request, limit: int = 20):
    await _require_admin(request)
    limit = min(500, max(1, limit))
    # broadcasts_collection is the canonical store for admin messages
    docs = await broadcasts_collection.find({}).sort("created_at", -1).limit(limit).to_list(limit)
    out = []
    for d in _ss(docs):
        # Normalise fields to what the frontend expects
        d.setdefault("title",   d.get("subject", ""))
        d.setdefault("target",  d.get("recipient_type", "all"))
        d.setdefault("sent_at", d.get("created_at"))
        out.append(d)
    return JSONResponse({"messages": out, "total": len(out)})


@router.post("/api/admin/messages/send")
async def messages_send(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    title   = (body.get("title") or body.get("subject") or "").strip()
    message = (body.get("message") or body.get("content") or "").strip()
    target  = (body.get("target_group") or body.get("recipient_type") or "all").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    if not title or not message:
        raise HTTPException(status_code=400, detail="title and message are required")
    if target != "all" and target not in _BROADCAST_GROUPS:
        raise HTTPException(status_code=422, detail=f"Unknown recipient group: {target}")

    doc = {
        "subject":        title,
        "title":          title,
        "content":        message,
        "message":        message,
        "recipient_type": target,
        "target":         target,
        "sent_by":        admin_id,
        "sent_at":        _now(),
        "created_at":     _now(),
    }
    res = await broadcasts_collection.insert_one(doc)
    asyncio.ensure_future(_broadcast_emails(title, message, target, admin_id, res.inserted_id))
    _log(admin_id, "admin", "broadcast_sent", f"Broadcast '{title}' → {target}")
    return JSONResponse({"success": True, "id": str(res.inserted_id), "message": "Broadcast sent"}, status_code=201)


_BROADCAST_GROUPS = {
    "players": "player", "clubs": "club", "scouts": "scout",
    "agents": "agent", "dcos": "dco", "supervisors": "supervisor",
}


async def _broadcast_emails(title: str, content: str, target: str, admin_id: str,
                            broadcast_id: Any = None) -> None:
    """Deliver a broadcast: a dashboard notification for every recipient, then the emails."""
    try:
        inner = (
            f"<h2 style='color:#fff'>{html_escape(title)}</h2>"
            f"<p style='color:#e2e8f0;white-space:pre-wrap'>{html_escape(content)}</p>"
        )
        html_body = _html_email(title, inner)
        groups = _BROADCAST_GROUPS if target == "all" else {target: _BROADCAST_GROUPS.get(target)}
        emails: List[str] = []
        recipients = 0
        now = _now()
        for _, role in groups.items():
            ci = _role_col_map().get(role) if role else None
            if not ci or ci[0] is None:
                continue
            col, id_field = ci
            docs = await col.find({"is_active": {"$ne": False}}, {"email": 1, id_field: 1, "user_id": 1}).to_list(20000)
            batch = []
            for d in docs:
                uid = d.get(id_field) or d.get("user_id")
                if uid:
                    batch.append({**_notification_identity(str(uid), role), "title": title, "message": content,
                                  "type": "admin_broadcast", "sent_by": admin_id, "read": False, "created_at": now})
                em = d.get("email", "")
                if em and em not in emails:
                    emails.append(em)
            recipients += len(batch)
            if notifications_collection is not None:
                for start in range(0, len(batch), 500):
                    try:
                        await notifications_collection.insert_many(batch[start:start + 500], ordered=False)
                    except Exception:
                        pass
        if broadcast_id is not None:
            try:
                await broadcasts_collection.update_one({"_id": broadcast_id}, {"$set": {"recipient_count": recipients, "email_count": len(emails)}})
            except Exception:
                pass
        for em in emails:
            if send_email:
                try:
                    await send_email(em, title, content, html_body)
                except Exception:
                    pass
    except Exception as exc:
        if logger:
            logger.error("[broadcast_emails] %s", exc)


@router.get("/api/admin/support/tickets")
async def support_tickets_list(
    request: Request,
    status: str = "",
    page: int = 1,
    limit: int = 15,
):
    await _require_admin(request)
    filt = {}
    if status:
        filt["status"] = status
    total = await support_tickets_collection.count_documents(filt)
    skip  = (page - 1) * limit
    docs  = await support_tickets_collection.find(filt).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    open_c     = await support_tickets_collection.count_documents({"status": "open"})
    in_prog_c  = await support_tickets_collection.count_documents({"status": "in_progress"})
    resolved_c = await support_tickets_collection.count_documents({"status": "resolved"})
    enriched: List[dict] = []
    for doc in _ss(docs):
        # Normalise: surface user_role at top level if stored under a different key
        if not doc.get("user_role"):
            doc["user_role"] = doc.get("role") or doc.get("user_type") or ""
        # If still missing, attempt a fast user lookup (best-effort, non-blocking)
        if not doc.get("user_role"):
            uid = doc.get("user_id") or ""
            if uid:
                try:
                    res = await _find_user(uid)
                    if res:
                        _, _role, _ = res
                        doc["user_role"] = _role
                except Exception:
                    pass
        enriched.append(doc)
    return JSONResponse({
        "tickets":     enriched,
        "total":       total,
        "page":        page,
        "total_pages": max(1, (total + limit - 1) // limit),
        "stats": {"open": open_c, "in_progress": in_prog_c, "resolved": resolved_c},
    })


@router.get("/api/admin/support/tickets/{ticket_id}")
async def support_ticket_detail(ticket_id: str, request: Request):
    await _require_admin(request)
    doc = await _get_ticket(ticket_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Ticket not found")
    msgs = []
    if support_messages_collection is not None:
        raw = await support_messages_collection.find({"ticket_id": ticket_id}).sort("created_at", 1).to_list(500)
        msgs = _ss(raw)
    out = _s(doc)
    out["messages"] = msgs
    return JSONResponse({"ticket": out, **out, "messages": msgs})


def _admin_notification_query(admin: dict) -> dict:
    """Notices addressed to "admin" (the whole team) or to this administrator."""
    ids = {"admin"} | {str(admin.get(k)) for k in ("admin_id", "_id", "user_id") if admin.get(k)}
    return {"$or": [{"user_id": {"$in": list(ids)}}, {"unique_id": {"$in": list(ids)}}]}


@router.get("/api/admin/notifications")
async def admin_notifications(request: Request, limit: int = 60):
    admin = await _require_admin(request)
    query = _admin_notification_query(admin)
    rows = await notifications_collection.find(query).sort("created_at", -1).limit(max(1, min(limit, 200))).to_list(200)
    unread = await notifications_collection.count_documents({"$and": [query, {"read": {"$ne": True}}]})
    return JSONResponse({"notifications": _ss(rows), "unread": unread, "me": "admin"})


@router.patch("/api/admin/notifications/read-all")
async def admin_notifications_read_all(request: Request):
    admin = await _require_admin(request)
    result = await notifications_collection.update_many(
        {"$and": [_admin_notification_query(admin), {"read": {"$ne": True}}]},
        {"$set": {"read": True, "read_at": _now_utc()}})
    return JSONResponse({"success": True, "updated": result.modified_count})


@router.patch("/api/admin/notifications/{notif_id}/read")
async def admin_notification_read(notif_id: str, request: Request):
    admin = await _require_admin(request)
    if not ObjectId.is_valid(notif_id):
        raise HTTPException(404, "Notification not found")
    result = await notifications_collection.update_one(
        {"$and": [{"_id": ObjectId(notif_id)}, _admin_notification_query(admin)]},
        {"$set": {"read": True, "read_at": _now_utc()}})
    if not result.matched_count:
        raise HTTPException(404, "Notification not found")
    return JSONResponse({"success": True})


@router.post("/api/admin/support/tickets/{ticket_id}/reply")
async def support_ticket_reply(ticket_id: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    message  = (body.get("message") or "").strip()
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    admin_nm = admin.get("name") or admin.get("full_name") or "Admin"
    if not message:
        raise HTTPException(status_code=400, detail="message is required")
    doc = await _get_ticket(ticket_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Ticket not found")
    msg_doc = {
        "ticket_id":   ticket_id, "sender_id": admin_id,
        "sender_role": "admin",   "sender_name": admin_nm,
        "content":     message,   "created_at": _now(),
    }
    if support_messages_collection is not None:
        await support_messages_collection.insert_one(msg_doc)
    await support_tickets_collection.update_one(
        {"_id": doc["_id"]},
        {"$set": {"status": "in_progress", "last_reply_at": _now(), "last_replied_by": admin_id, "updated_at": _now()}},
    )
    email = doc.get("email", "")
    user_name = doc.get("user_name") or "User"
    subj = f"Re: {doc.get('subject', 'Your Support Ticket')}"
    if email:
        inner = (
            f"<h2 style='color:#fff'>{subj}</h2>"
            f"<p style='color:#94a3b8'>Hi <strong style='color:#f5b800'>{user_name}</strong>,</p>"
            f"<p style='color:#e2e8f0;white-space:pre-wrap'>{message}</p>"
        )
        await _send_bg(email, subj, message, _html_email(subj, inner))
    owner_id = str(doc.get("owner_unique_id") or doc.get("unique_id") or doc.get("user_id") or "")
    if owner_id:
        await _send_notification(owner_id, doc.get("user_role") or doc.get("role") or doc.get("user_type") or "",
                                 "Support Reply", f"Support replied to your ticket \"{doc.get('subject') or ticket_id}\": {message[:240]}",
                                 "support_reply", {"ticket_id": ticket_id, "reference_id": ticket_id})
    _log(admin_id, "admin", "ticket_reply", f"Reply to ticket {ticket_id}")
    return JSONResponse({"success": True, "message": "Reply sent", "msg": _s(msg_doc)})


@router.patch("/api/admin/support/tickets/{ticket_id}/status")
async def support_ticket_status(ticket_id: str, request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    new_status = (body.get("status") or "").strip()
    admin_id   = admin.get("admin_id") or str(admin.get("_id", ""))
    if new_status not in {"open", "in_progress", "resolved", "closed"}:
        raise HTTPException(status_code=400, detail="Invalid status")
    doc = await _get_ticket(ticket_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Ticket not found")
    upd = {"status": new_status, "status_updated_by": admin_id, "status_updated_at": _now(), "updated_at": _now()}
    if new_status == "resolved":
        upd["resolved_at"] = _now()
    await support_tickets_collection.update_one({"_id": doc["_id"]}, {"$set": upd})
    _log(admin_id, "admin", "ticket_status", f"Ticket {ticket_id} → {new_status}")
    return JSONResponse({"success": True, "status": new_status})


async def _get_ticket(ticket_id: str) -> Optional[dict]:
    doc = await support_tickets_collection.find_one({"ticket_id": ticket_id})
    if not doc and len(ticket_id) == 24:
        try:
            doc = await support_tickets_collection.find_one({"_id": ObjectId(ticket_id)})
        except Exception:
            pass
    return doc
# SECTION END: BROADCASTS / MESSAGES


# ============================================================
# ── PAYOUT REQUESTS ─────────────────────────────────────────
# ============================================================

# ==============================================================================
# SECTION START: REPLACE THE ENTIRE payout_requests ENDPOINT
# ==============================================================================
def _payout_collections():
    """Return the canonical and role-specific payout stores exactly once."""
    items = []
    seen = set()
    for col, role_hint in (
        (payout_requests_collection, None),
        (database["dco_payout_requests"] if database is not None else None, "dco"),
        (database["supervisor_payout_requests"] if database is not None else None, "supervisor"),
    ):
        if col is None or id(col) in seen:
            continue
        seen.add(id(col))
        items.append((col, role_hint))
    return items


async def _find_payout_record(payout_id: str):
    clauses = [{"payout_id": payout_id}, {"reference": payout_id}]
    oid = _try_oid(payout_id)
    if oid is not None:
        clauses.append({"_id": oid})
    query = {"$or": clauses}
    for col, role_hint in _payout_collections():
        doc = await col.find_one(query)
        if doc:
            if role_hint and not (doc.get("role") or doc.get("user_type")):
                doc["role"] = role_hint
            return col, query, doc, role_hint
    return None, query, None, None


@router.get("/api/admin/payout-requests")
async def payout_requests(
    request: Request,
    status: str = "",
    role: str = "",
    page: int = 1,
    limit: int = 20,
):
    """List DCO, Supervisor and legacy payout requests in one admin queue."""
    await _require_admin(request)
    page = max(1, page)
    limit = max(1, min(limit, 100))
    roles = {r.strip().lower() for r in role.split(",") if r.strip()}
    rows = []
    total = 0
    fetch_limit = min(max(page * limit, limit), 1000)
    for col, role_hint in _payout_collections():
        query = {"status": status} if status else {}
        try:
            total += await col.count_documents(query)
            docs = await col.find(query).sort("created_at", -1).limit(fetch_limit).to_list(fetch_limit)
        except Exception:
            continue
        for doc in docs:
            inferred_role = (doc.get("user_type") or doc.get("role") or role_hint or ("supervisor" if doc.get("supervisor_id") else "dco" if doc.get("dco_id") else "")).lower()
            if roles and inferred_role not in roles:
                continue
            doc.setdefault("role", inferred_role)
            doc.setdefault("user_type", inferred_role)
            doc.setdefault("payout_id", str(doc.get("_id", "")))
            rows.append(doc)
    rows.sort(key=lambda d: str(d.get("created_at") or d.get("createdAt") or ""), reverse=True)
    total_filtered = len(rows) if roles else total
    start_at = (page - 1) * limit
    page_rows = rows[start_at:start_at + limit]
    serialized = _ss(page_rows)
    return JSONResponse({"payouts": serialized, "payout_requests": serialized, "total": total_filtered, "page": page})


@router.post("/api/admin/payout-requests/{payout_id}/approve")
async def admin_approve_payout(
    payout_id: str,
    body: PayoutApproveBody,
    request: Request,
):
    """Approve a pending payout request."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    col, filter_q, doc, role_hint = await _find_payout_record(payout_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Payout request not found")
    if str(doc.get("status") or "pending").lower() not in ("pending", "processing"):
        raise HTTPException(status_code=409, detail=f"This payout is already {doc.get('status')}")
    filter_q = {"_id": doc["_id"], "status": doc.get("status")}

    tx_ref = (
        body.transaction_ref
        or body.reference
        or f"PAYOUT-APPROVED-{secrets.token_hex(8).upper()}"
    )

    result = await col.update_one(
        filter_q,
        {
            "$set": {
                "status":          "approved",
                "approved_at":     _now_utc(),
                "transaction_ref": tx_ref,
                "admin_id":        admin_id,
                "updated_at":      _now_utc(),
            }
        },
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Payout request not found")

    user_id   = doc.get("user_id") or doc.get("dco_id") or doc.get("supervisor_id") or ""
    user_type = doc.get("user_type") or doc.get("role") or role_hint or ("supervisor" if doc.get("supervisor_id") else "dco")
    if user_id:
        await _send_notification(
            user_id, user_type,
            "Payout Approved",
            f"Your payout of ₦{doc.get('amount', 0):,.2f} has been approved and processed.",
            "payout_approved",
        )

    _log(admin_id, "admin", "payout_approved", f"Approved payout: {payout_id}")
    return JSONResponse({
        "success":         True,
        "payout_id":       payout_id,
        "status":          "approved",
        "transaction_ref": tx_ref,
    })


@router.post("/api/admin/payout-requests/{payout_id}/reject")
async def admin_reject_payout(
    payout_id: str,
    body: PayoutRejectBody,
    request: Request,
):
    """Reject a pending payout request."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    col, filter_q, doc, role_hint = await _find_payout_record(payout_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Payout request not found")
    if str(doc.get("status") or "pending").lower() not in ("pending", "processing"):
        raise HTTPException(status_code=409, detail=f"This payout is already {doc.get('status')}")
    filter_q = {"_id": doc["_id"], "status": doc.get("status")}

    result = await col.update_one(
        filter_q,
        {
            "$set": {
                "status":           "rejected",
                "rejected_at":      _now_utc(),
                "rejection_reason": body.reason or "",
                "admin_id":         admin_id,
                "updated_at":       _now_utc(),
            }
        },
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Payout request not found")

    user_id   = doc.get("user_id") or doc.get("dco_id") or doc.get("supervisor_id") or ""
    user_type = doc.get("user_type") or doc.get("role") or role_hint or ("supervisor" if doc.get("supervisor_id") else "dco")
    if user_id:
        await _send_notification(
            user_id, user_type,
            "Payout Rejected",
            f"Your payout request has been rejected. Reason: {body.reason or 'N/A'}",
            "payout_rejected",
        )

    _log(admin_id, "admin", "payout_rejected", f"Rejected payout: {payout_id}")
    return JSONResponse({
        "success":   True,
        "payout_id": payout_id,
        "status":    "rejected",
        "reason":    body.reason,
    })


# ============================================================
@router.get("/api/admin/dco/available")
async def get_available_dco(
    request: Request,
    country: str = "Nigeria",
    state: str = "",
    lga: str = "",
    city: str = "",
    match_date: str = "",          # ISO date string, e.g. "2025-08-15"
    match_time: str = "",          # "HH:MM" 24-hour
    match_id: str = "",            # canonical fixture ID, used to permit same-fixture player quota
    role: str = "dco",             # "dco" | "supervisor"
    limit: int = 50,
):
    """
    Return DCOs or supervisors available for a match at the given
    country/state/LGA, on the given match_date/time, subject to:

      DCO rules:
        1. No same DCO for overlapping matches within 3 h 30 min.
        2. Max 3 players assigned per DCO per match_date.

      Supervisor rules:
        1. Max 11 DCOs monitored per supervisor per match_date.
    """
    await _require_admin(request)

    role = role.lower()
    if role not in ("dco", "supervisor"):
        raise HTTPException(status_code=400, detail="role must be 'dco' or 'supervisor'")

    col = dco_collection if role == "dco" else supervisors_collection
    id_field = "dco_id" if role == "dco" else "supervisor_id"
    if col is None:
        return JSONResponse({"dcos": [], "supervisors": [], "users": []})

    # ── Build location filter (via location_module — single source of truth) ──
    # Public clients may submit either ISO code (NG) or display name (Nigeria).
    country_filter = get_country_name(country) or country
    loc_filter: dict = build_venue_location_filter(
        country=country_filter, state=state, lga=lga, city=city
    )

    # Fetch matching users
    candidates = _ss(await col.find(loc_filter or {}).sort("created_at", -1).limit(limit * 3).to_list(limit * 3))

    if not candidates or not match_date:
        # No date supplied → skip conflict checks
        result = candidates[:limit]
        key = "dcos" if role == "dco" else "supervisors"
        return JSONResponse({key: result, "users": result})

    # ── Parse match datetime for conflict window ───────────────────
    match_dt = None
    if match_time:
        try:
            match_dt = datetime.fromisoformat(f"{match_date}T{match_time}:00+00:00")
        except Exception:
            pass
    if not match_dt:
        try:
            match_dt = datetime.fromisoformat(f"{match_date}T00:00:00+00:00")
        except Exception:
            pass

    # Conflict window: ±3 h 30 min around the match start
    CONFLICT_WINDOW = timedelta(hours=3, minutes=30)

    # Fetch all existing assignments for this match_date to check conflicts.
    # The status field may be stored in mixed case (e.g. "Pending" from some
    # client paths, "pending" from others), so use a case-insensitive regex
    # rather than $in to match both.
    existing_assignments: list = []
    if stats_requests_collection is not None:
        try:
            existing_assignments = _ss(await stats_requests_collection.find({
                "match_date": match_date,
                "status": {"$regex": "^(pending|assigned)$", "$options": "i"},
            }).to_list(5000))
        except Exception:
            existing_assignments = []

    # Include native Match Centre assignments as well as Stats Request rows.
    # This prevents the same availability rules from being bypassed simply
    # because a DCO was assigned directly to a created match.
    if dco_assignments_collection is not None:
        try:
            native_assignments = await dco_assignments_collection.find({
                "match_date": match_date,
                "status": {"$regex": "^(assigned|accepted|in_progress|pending_approval)$", "$options": "i"},
            }).to_list(5000)
            known = {str(x.get("assignment_id") or x.get("_id") or "") for x in existing_assignments}
            existing_assignments.extend(
                x for x in native_assignments
                if str(x.get("assignment_id") or x.get("_id") or "") not in known
            )
        except Exception:
            pass

    # Build conflict maps
    dco_player_work: dict = {}       # DCO -> unique active player-request identities
    dco_all_times: dict = {}         # DCO -> all active assignment kickoff datetimes
    supervisor_dcos: dict = {}       # supervisor -> set of distinct monitored DCO IDs

    for asgn in existing_assignments:
        d_id = str(asgn.get("assigned_dco_id") or asgn.get("dco_id") or "")
        s_id = str(asgn.get("assigned_supervisor_id") or asgn.get("supervisor_id") or "")
        a_time = str(asgn.get("match_time") or "")
        a_dt = None
        if a_time:
            try:
                a_dt = datetime.fromisoformat(f"{match_date}T{a_time}:00+00:00")
            except Exception:
                pass
        if d_id:
            dco_all_times.setdefault(d_id, []).append((a_dt, str(asgn.get("match_id") or "")))
            kind = str(asgn.get("entity_type") or asgn.get("request_type") or asgn.get("requester_type") or "").lower()
            is_player_work = kind == "player" or bool(asgn.get("player_request_id"))
            if is_player_work:
                identity = str(asgn.get("player_request_id") or asgn.get("request_reference_id") or asgn.get("reference_id") or asgn.get("assignment_id") or asgn.get("_id"))
                dco_player_work.setdefault(d_id, set()).add(identity)
        if s_id and d_id:
            supervisor_dcos.setdefault(s_id, set()).add(d_id)

    # ── Apply conflict rules per candidate ────────────────────────
    result = []
    for c in candidates:
        uid = c.get(id_field) or c.get("user_id") or str(c.get("_id", ""))
        conflict_reason = ""

        if role == "dco":
            player_count = len(dco_player_work.get(str(uid), set()))
            existing_times = dco_all_times.get(str(uid), [])

            # Rule 1: max 3 independently assigned player requests per match date.
            if player_count >= 3:
                conflict_reason = "Max 3 players reached"

            # Rule 2: no overlapping match within ±3h30min for any assigned work.
            if not conflict_reason and match_dt:
                for et, assigned_match_id in existing_times:
                    if match_id and assigned_match_id == match_id:
                        continue
                    if et and abs((match_dt - et).total_seconds()) < CONFLICT_WINDOW.total_seconds():
                        conflict_reason = "Match overlap (< 3h30)"
                        break

        else:  # supervisor
            # Rule: max 11 DCOs per supervisor per match_date
            if len(supervisor_dcos.get(str(uid), set())) >= 11:
                conflict_reason = "Max 11 DCOs reached"

        c["conflict_reason"] = conflict_reason
        result.append(c)

    # Sort: available first, then blocked
    result.sort(key=lambda x: (bool(x.get("conflict_reason")), x.get("name", "")))
    result = result[:limit]

    key = "dcos" if role == "dco" else "supervisors"
    return JSONResponse({key: result, "users": result, "total": len(result)})
# SECTION END: REPLACE THE ENTIRE payout_requests ENDPOINT


# ==============================================================================
# SECTION START: ASSIGNMENTS
# ==============================================================================

@router.get("/api/admin/assignments")
async def assignments(
    request: Request,
    status: str = "",
    limit: int = 20,
    page: int = 1,
):
    await _require_admin(request)
    filt: Dict[str, Any] = {}
    if status:
        filt["status"] = status
    limit = min(200, max(1, limit))
    col   = dco_assignments_collection
    if col is None:
        return JSONResponse({"assignments": [], "total": 0})
    total = await col.count_documents(filt)
    skip  = (page - 1) * limit
    docs  = await col.find(filt).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    return JSONResponse({"assignments": _ss(docs), "total": total, "page": page})


_STATS_VOID = ["Rejected", "rejected", "Cancelled", "cancelled", "Canceled", "canceled"]
_STATS_CLOSED = ["Completed", "completed", *_STATS_VOID]
_ASSIGNMENT_DONE = [*_STATS_CLOSED, "Declined", "declined"]


def _stats_embedded_player(doc: dict, child_ref: str):
    """Resolve an embedded player by persisted child reference or stable legacy key."""
    rows = doc.get("player_requests") or doc.get("player_request_states") or []
    child = next((row for row in rows if str(row.get("reference_id") or row.get("request_id") or "") == str(child_ref)), None)
    if child:
        return child
    parent_id = str(doc.get("request_id") or doc.get("reference_id") or doc.get("_id") or "")
    legacy_prefix = parent_id + "-PLAYER-"
    if str(child_ref).startswith(legacy_prefix):
        player_id = str(child_ref)[len(legacy_prefix):]
        return next((row for row in rows if str(row.get("player_id") or "") == player_id), None)
    return None


async def _find_stats_request(rid: str):
    """Resolve a stored request or an independently addressable embedded player row.

    Embedded child IDs are exposed as ``<parent>::player::<child-ref>``.  The
    parent Mongo document remains the storage unit; the child reference remains
    the independently actionable business identity.
    """
    col = _require_collection(stats_requests_collection, "stats_requests_collection")
    supplied = str(rid or "").strip()
    parent_id, separator, child_ref = supplied.partition("::player::")
    has_virtual = bool(separator)
    clauses = [{"request_id": parent_id}, {"reference_id": parent_id},
               {"referenceId": parent_id}, {"stats_request_id": parent_id}]
    if ObjectId.is_valid(parent_id):
        clauses.append({"_id": ObjectId(parent_id)})
    doc = await col.find_one({"$or": clauses})
    if not doc and not has_virtual:
        # Legacy children can be referenced directly by their own reference.
        doc = await col.find_one({"$or": [
            {"player_requests.reference_id": supplied},
            {"player_requests.request_id": supplied},
            {"player_request_states.reference_id": supplied},
            {"player_request_states.request_id": supplied},
        ]})
        child_ref = supplied if doc else ""
    if not doc:
        raise HTTPException(404, "Stats request not found")
    if has_virtual or child_ref:
        child = _stats_embedded_player(doc, child_ref)
        if child is None:
            raise HTTPException(404, "Player request not found")
        return doc, True
    return doc, False


@router.get("/api/admin/stats-requests/all")
async def admin_list_stats_requests(request: Request, page: int = 1, limit: int = 100):
    """List parent requests and stable, independently actionable player rows."""
    await _require_admin(request)
    col = _require_collection(stats_requests_collection, "stats_requests_collection")
    page, limit = max(1, page), max(1, min(limit, 500))
    await sweep_expired_requests()
    total = await col.count_documents({})
    docs = await col.find({}).sort("_id", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    if page == 1:   # assigned work stays on the tab until settled, however old
        shown = [d["_id"] for d in docs]
        docs += await col.find({"_id": {"$nin": shown}, "token_settled": {"$ne": True},
                                "status": {"$nin": _STATS_CLOSED}}).to_list(2000)
    ids = {str(p) for d in docs for p in [d.get("player_id"), *(d.get("player_ids") or [])] if p}
    for d in docs:
        for row in (d.get("player_requests") or d.get("player_request_states") or []):
            if row.get("player_id"):
                ids.add(str(row["player_id"]))
    names = {}
    if ids and players_collection is not None:
        player_clauses = [{k: {"$in": list(ids)}} for k in ("player_id", "user_id", "unique_id")]
        valid_player_oids = [ObjectId(value) for value in ids if ObjectId.is_valid(value)]
        if valid_player_oids:
            player_clauses.append({"_id": {"$in": valid_player_oids}})
        found = await players_collection.find({"$or": player_clauses}).to_list(max(1, len(ids) * 3))
        for player in found:
            name = player.get("full_name") or player.get("name") or " ".join(filter(None, [player.get("first_name"), player.get("last_name")]))
            for key in ("player_id", "user_id", "unique_id", "_id"):
                if player.get(key) is not None and name:
                    names[str(player[key])] = name

    expanded = []
    for doc in docs:
        parent_id = str(doc.get("request_id") or doc.get("reference_id") or doc.get("_id") or "")
        parent_mongo_id = str(doc.get("_id") or parent_id)
        children = doc.get("player_requests") or doc.get("player_request_states") or []
        # Avoid showing the same player-only club submission twice: its child
        # rows are the actionable units; club-level tracking keeps its parent row.
        tracking = str(doc.get("tracking_type") or "").lower()
        is_player_only_parent = tracking == "player_only" and bool(children)
        flagged = bool(doc.get("token_review_required"))
        if not is_player_only_parent or flagged:
            parent = dict(doc)
            if flagged:      # what each club still has reserved: the most that can be refunded
                parent["token_review_holders"] = _review_holders(doc)
            if parent.get("submitted_by_role") == "player":
                parent.setdefault("requested_by_type", "player")
                parent.setdefault("requested_by_name", parent.get("player_name") or names.get(str(parent.get("player_id"))))
            if parent.get("team_completed_at") and parent.get("status") not in _STATS_CLOSED:
                parent["status"] = "Completed"      # team stats are in; player rows still open
                parent["awaiting_players"] = True
            if parent.get("team_cancelled_at"):
                parent["status"] = "Cancelled"
            expanded.append(parent)
        seen_children = set()
        for child in children:
            player_id = str(child.get("player_id") or "").strip()
            child_ref = str(child.get("reference_id") or child.get("request_id") or "").strip()
            if not child_ref and player_id:
                child_ref = f"{parent_id}-PLAYER-{player_id}"
            if not child_ref or not player_id or child_ref in seen_children:
                continue
            seen_children.add(child_ref)
            child_row = dict(doc)
            # A player row never inherits the club row's personnel.
            for key in (*_STATS_ASSIGNMENT_FIELDS, "token_review_required"):
                child_row.pop(key, None)
            child_row["status"] = "Pending"
            child_row.update(child)
            if doc.get("status") in _STATS_CLOSED and child_row.get("status") not in _STATS_CLOSED:
                child_row["status"] = doc["status"]
            child_row.update({
                "request_id": parent_id + "::player::" + child_ref,
                "action_request_id": parent_id + "::player::" + child_ref,
                "reference_id": child_ref,
                "parent_request_id": parent_id,
                "parent_mongo_id": parent_mongo_id,
                "parent_reference_id": str(doc.get("reference_id") or parent_id),
                "entity_type": "player", "requester_type": "player", "request_type": "player",
                "player_id": player_id,
                "player_name": child.get("player_name") or names.get(player_id) or player_id,
                "requested_by_type": "club",
                "requested_by_name": doc.get("club_name") or doc.get("requested_by_name") or doc.get("club_id") or "Club",
                "club_request_reference_id": str(doc.get("reference_id") or parent_id),
                "submitted_by_role": "club",
                "_embedded_player_request": True,
            })
            expanded.append(child_row)
    venues = getattr(_match_centre_routes, "venues_collection", None)
    if venues is None and database is not None:
        venues = database["venues"]
    await hydrate_stats_rows(
        expanded, players=players_collection, clubs=clubs_collection,
        matches=database["matches"] if database is not None else None, venues=venues,
        dcos=dco_collection, supervisors=supervisors_collection,
        squads=database["matchday_squads"] if database is not None else None,
        lineups=database["matchday_lineups"] if database is not None else None)
    return JSONResponse({"requests": _ss(expanded), "total": total, "page": page})


_STATS_ASSIGNMENT_FIELDS = (
    "assigned_dco_id", "dco_id", "assignee_id", "assigned_scout_id", "assigned_supervisor_id",
    "supervisor_id", "assigned_role", "assigned_at", "assigned_by", "assignment_id",
    "assigned_dco_name", "assigned_supervisor_name",
)


def _player_matchers(child: dict, child_ref: str) -> list:
    matchers = [{"p.reference_id": child_ref}, {"p.request_id": child_ref}]
    if child.get("player_id"):
        matchers.append({"p.player_id": child["player_id"]})
    return matchers


def _open_request(doc_id: Any, excluded: list) -> dict:
    """Filter that stops a write from reopening a settled or closed request."""
    return {"_id": doc_id, "token_settled": {"$ne": True}, "status": {"$nin": excluded}}


async def _set_embedded_player(doc: dict, child_ref: str, fields: dict) -> None:
    """Write fields to one open embedded player in every array that stores it."""
    matchers = _player_matchers(_stats_embedded_player(doc, child_ref) or {}, child_ref)
    written = 0
    for name in ("player_requests", "player_request_states"):
        if doc.get(name):
            result = await stats_requests_collection.update_one(
                _open_request(doc["_id"], _STATS_CLOSED),
                {"$set": {f"{name}.$[p].{k}": v for k, v in fields.items()}},
                array_filters=[{"$and": [{"$or": matchers}, {"p.status": {"$nin": _STATS_CLOSED}}]}])
            written += result.modified_count
    if not written:
        raise HTTPException(409, "This player request was closed or changed meanwhile; refresh and retry")


async def _restore_target(original: dict, embedded: bool, child_ref: str) -> None:
    """Put one request or player row back as it was before an assignment. A request
    cancelled or settled in the meantime is left alone. Claims follow the restored state."""
    keys = _STATS_ASSIGNMENT_FIELDS + ("status", "updated_at")
    source = (_stats_embedded_player(original, child_ref) or {}) if embedded else original
    arrays = [n for n in ("player_requests", "player_request_states") if original.get(n)] if embedded else [""]
    for name in arrays:
        prefix = f"{name}.$[p]." if name else ""
        update: dict = {}
        for key in keys:
            op = "$set" if key in source else "$unset"
            update.setdefault(op, {})[prefix + key] = source.get(key, "")
        options = {}
        if name:
            options["array_filters"] = [{"$and": [
                {"$or": _player_matchers(source, child_ref)}, {"p.status": {"$nin": _STATS_VOID}}]}]
        await stats_requests_collection.update_one(
            _open_request(original["_id"], _STATS_VOID), update, **options)
    await release_claims(stats_requests_collection, original["_id"])


async def _refuse_cancelled_match(doc: dict) -> None:
    status = str(doc.get("match_status") or "").lower()
    matches = database["matches"] if database is not None else None
    if status in ("cancelled", "canceled") or await match_is_cancelled([matches], str(doc.get("match_id") or "")):
        raise HTTPException(409, "This match was cancelled, so its requests cannot be assigned or completed")


def _review_holders(doc: dict) -> dict:
    """{club_id: tokens still reserved} on a request."""
    paid: dict = {}
    for row in [{"club_id": doc.get("token_holder_id") or doc.get("club_id"),
                 "token_cost": doc.get("token_cost")}, *(doc.get("co_token_holders") or [])]:
        if row.get("club_id") and int(row.get("token_cost") or 0):
            club = str(row["club_id"])
            paid[club] = paid.get(club, 0) + int(row["token_cost"])
    return paid


def _unpaid_reason(doc: dict, child: Optional[dict]) -> str:
    """Why a shared-roster player may not be worked on ("" when they may)."""
    if child is None or doc.get("source") != "match_centre":
        return ""
    club = str(child.get("club_id") or "")
    if (not paid_player_row(doc, child) or doc.get("tokens_released_at")
            or club in (doc.get("settled_holders") or [])):
        return "not paid for by their club"
    allowance = (doc.get("player_allowances") or {}).get(club)
    if allowance:    # places handed out on this record plus places spent on separate requests
        ref = child.get("reference_id") or child.get("player_id")
        taken = sum(
            str(c.get("club_id") or "") == club and (c.get("reference_id") or c.get("player_id")) != ref
            and str(c.get("status") or "pending").lower() not in ("pending", *(v.lower() for v in _STATS_VOID), "declined")
            for c in doc.get("player_requests") or doc.get("player_request_states") or [])
        if taken + int(allowance.get("used") or 0) >= int(allowance.get("players") or 0):
            return "beyond the number of players their club paid for"
    return ""


def _wanted_claims(doc: dict, child: Optional[dict]) -> tuple:
    """(player_ids, team_club_ids) that working on this row would cover."""
    if child is not None:
        return ([str(child["player_id"])] if child.get("player_id") else []), []
    keys = claim_keys_for({**doc, "status": "assigned"})
    teams = [k.rsplit("|", 1)[1] for k in keys if k.startswith("T|")]
    return ([] if teams else [k.rsplit("|", 1)[1] for k in keys if k.startswith("P|")]), teams


async def _assignment_blockers(doc: dict, child: Optional[dict]) -> list:
    """Everything that stops this row being assigned: no payment, or another record covers it."""
    reason = _unpaid_reason(doc, child)
    if reason:
        return [{"kind": "player", "player_id": str(child.get("player_id") or ""),
                 "reference_id": child.get("reference_id"), "status": child.get("status") or "Pending",
                 "reason": reason}]
    match_id = str(doc.get("match_id") or "")
    if not match_id:
        return []
    players, teams = _wanted_claims(doc, child)
    club = str((child or {}).get("club_id") or doc.get("token_holder_id") or doc.get("club_id") or "")
    args = {"match_date": doc.get("match_date"), "home_team": doc.get("home_team"),
            "away_team": doc.get("away_team"), "ignore_id": doc.get("_id")}
    blocked = []
    if players:
        blocked += await find_claims(stats_requests_collection, match_id, player_ids=players,
                                     requester_club_ids={club} if club else set(), **args)
    for team in teams:
        blocked += await find_claims(stats_requests_collection, match_id, team_club_id=team, **args)
    return blocked


def _blocked_409(match_id: str, blocked: list) -> HTTPException:
    claimed = [b for b in blocked if "reason" not in b]
    unpaid = [b for b in blocked if "reason" in b]
    detail = duplicate_claim_detail(match_id, claimed) if claimed else {
        "code": "PLAYER_NOT_PAID", "match_id": match_id, "message": ""}
    if unpaid:
        extra = "; ".join(f"player {b['player_id']} is {b['reason']}" for b in unpaid)
        detail["message"] = f"{detail['message']} Cannot assign: {extra}.".strip()
    detail["blocked"] = claimed + unpaid
    return HTTPException(409, detail)


async def _claim_assigned_row(doc: dict, child_ref: str) -> list:
    """After a row was marked assigned or completed: take its claim. Returns what stops it
    (another request won the race); the caller then undoes its own write."""
    conflicts = set(await sync_claim_keys(stats_requests_collection, doc["_id"]))
    fresh = await stats_requests_collection.find_one({"_id": doc["_id"]}) or doc
    child = _stats_embedded_player(fresh, child_ref) if child_ref else None
    players, teams = _wanted_claims(fresh, child)
    match_id = str(fresh.get("match_id") or "")
    lost = [("player", p, f"P|{match_id}|{p}") for p in players] + [
        ("team", t, f"T|{match_id}|{t}") for t in teams]
    blocked = []
    for kind, value, key in lost:
        if key not in conflicts:
            continue
        owner = await stats_requests_collection.find_one({"claim_keys": key}) or {}
        row = next((c for c in owner.get("player_requests") or owner.get("player_request_states") or []
                    if kind == "player" and str(c.get("player_id")) == value), None)
        blocked.append({"kind": kind, ("player_id" if kind == "player" else "club_id"): value,
                        "reference_id": (row or {}).get("reference_id") or owner.get("reference_id"),
                        "status": (row or owner).get("status") or "Pending"})
    reason = _unpaid_reason(fresh, child)     # two assignments may have taken the last paid place
    if reason:
        blocked.append({"kind": "player", "player_id": str(child.get("player_id") or ""),
                        "reference_id": child.get("reference_id"), "status": child.get("status"),
                        "reason": reason})
    return blocked


async def _attach_supervisor(rid: str, supervisor_id: str, admin_id: str) -> dict:
    """Supervisor chosen before a DCO: record it and leave the request pending."""
    clauses = [{"supervisor_id": supervisor_id}, {"user_id": supervisor_id}]
    if ObjectId.is_valid(supervisor_id):
        clauses.append({"_id": ObjectId(supervisor_id)})
    supervisor = None
    if supervisors_collection is not None:
        supervisor = await supervisors_collection.find_one({"$or": clauses})
    if not supervisor:
        raise HTTPException(404, "Selected supervisor was not found")
    if supervisor.get("is_active") is False or str(supervisor.get("status") or "").lower() in {
            "inactive", "suspended", "disabled", "rejected"}:
        raise HTTPException(409, "Selected supervisor is not active")
    doc, embedded = await _find_stats_request(rid)
    child_ref = rid.partition("::player::")[2] or rid
    target = (_stats_embedded_player(doc, child_ref) or {}) if embedded else doc
    if doc.get("status") in _STATS_CLOSED or str(target.get("status") or "pending").lower() != "pending":
        raise HTTPException(409, "This request is no longer pending")
    await _refuse_cancelled_match(doc)
    if embedded and _unpaid_reason(doc, target):
        raise _blocked_409(str(doc.get("match_id") or ""), await _assignment_blockers(doc, target))
    fields = {"supervisor_id": supervisor_id, "assigned_supervisor_id": supervisor_id,
              "updated_at": _now_utc()}
    if embedded:
        await _set_embedded_player(doc, child_ref, fields)
    else:
        result = await stats_requests_collection.update_one(
            _open_request(doc["_id"], _STATS_CLOSED), {"$set": fields})
        if not result.matched_count:
            raise HTTPException(409, "This request was closed meanwhile")
    await _send_notification(supervisor_id, "supervisor", "New Supervision",
                             f"You will supervise stats request {target.get('reference_id') or rid}.",
                             "stats_request_assigned")
    _log(admin_id, "admin", "supervisor_attached", f"Supervisor {supervisor_id} attached to {rid}")
    return {"success": True, "status": "pending", "supervisor_id": supervisor_id}


@router.post("/api/admin/stats-requests/{rid}/assign")
async def admin_assign_stats_request(rid: str, request: Request):
    admin = await _require_admin(request)
    body = await request.json()
    doc, embedded = await _find_stats_request(rid)
    await sweep_expired_requests(only_id=doc["_id"])
    doc, embedded = await _find_stats_request(rid)
    if not embedded and doc.get("status") in _STATS_CLOSED:
        raise HTTPException(409, f"This request is already {doc.get('status')}")
    dco_id = str(body.get("assignee_id") or "").strip()
    supervisor_id = str(body.get("supervisor_id") or "").strip()
    if not dco_id:
        if not supervisor_id:
            raise HTTPException(422, "Select a DCO and/or a supervisor")
        return JSONResponse(await _attach_supervisor(
            rid, supervisor_id, admin.get("admin_id") or str(admin.get("_id", ""))))
    return await admin_create_assignment(AssignmentBody(
        stats_request_id=str(rid), assigned_dco_id=dco_id,
        assigned_supervisor_id=supervisor_id or None, notes=body.get("notes")), request)


async def _close_stats_request(rid: str, request: Request, outcome: str, reason: str = ""):
    """Close once, then settle the tokens once: reject refunds, complete consumes the club reserve."""
    admin = await _require_admin(request)
    doc, embedded = await _find_stats_request(rid)
    if doc.get("token_review_required"):
        raise HTTPException(409, "This request is waiting for a token review; settle it with resolve-tokens")
    if outcome == "Completed":
        await _refuse_cancelled_match(doc)
    if embedded:
        return await _close_embedded_player(doc, rid, outcome, reason, admin)
    result = await settle_stats_request(
        doc, outcome, reason=reason, **_stats_wallets(admin))
    if result == "unknown_payer":
        raise HTTPException(409, "The paying account cannot be identified; settle this request manually.")
    if result == "already_closed":
        raise HTTPException(409, "This request has already been closed")
    if result == "wallet_failed":
        raise HTTPException(409, "The reserved tokens could not be settled, so the request was left open.")
    await _close_assignments({"request_id": str(doc["_id"])}, outcome)
    return JSONResponse({"ok": True, "status": outcome})


def _stats_wallets(admin: dict) -> dict:
    return {"requests": stats_requests_collection, "club_tokens": club_tokens_collection,
            "player_tokens": player_tokens_collection, "adjust": _pricing_module.adjust_token_wallet,
            "actor": admin.get("admin_id") or str(admin.get("_id", ""))}


async def _close_assignments(query: dict, outcome: str) -> None:
    """Closed work must stop counting against DCO and supervisor limits."""
    if dco_assignments_collection is not None:
        await dco_assignments_collection.update_many(     # finished and declined rows keep their history
            {**query, "status": {"$nin": _ASSIGNMENT_DONE}},
            {"$set": {"status": outcome.lower(), "updated_at": _now_utc()}})


async def _close_embedded_player(doc: dict, rid: str, outcome: str, reason: str, admin: dict):
    child_ref = rid.partition("::player::")[2] or rid
    child = _stats_embedded_player(doc, child_ref) or {}
    player_only = str(doc.get("tracking_type") or "").lower() == "player_only"
    if doc.get("status") in _STATS_CLOSED or child.get("status") in _STATS_CLOSED:
        raise HTTPException(409, "This player request has already been closed")
    if outcome == "Rejected" and not player_only and doc.get("source") != "match_centre":
        raise HTTPException(409, "This player is part of a club + players request. Reject the club row to refund it.")
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    # Completing a row that was never assigned creates coverage, so it needs the assignment checks.
    fresh_work = outcome == "Completed" and str(child.get("status") or "pending").lower() == "pending"
    if fresh_work:
        blocked = await _assignment_blockers(doc, child)
        if blocked:
            raise _blocked_409(str(doc.get("match_id") or ""), blocked)
    original = copy.deepcopy(doc)
    await _set_embedded_player(doc, child_ref, {
        "status": outcome, "rejection_reason": reason, "closed_by": admin_id, "updated_at": _now_utc()})
    if fresh_work:
        blocked = await _claim_assigned_row(doc, child_ref)
        if blocked:
            await _restore_target(original, True, child_ref)
            raise _blocked_409(str(doc.get("match_id") or ""), blocked)
    await _close_assignments({"request_reference_id": str(child.get("reference_id") or child_ref)}, outcome)
    if await close_if_all_work_done(doc["_id"], **_stats_wallets(admin)) == "wallet_failed":
        logger.error("Stats request %s: all work done but reserved tokens were not settled", rid)
    return JSONResponse({"ok": True, "status": outcome})


@router.post("/api/admin/stats-requests/{rid}/reject")
async def admin_reject_stats_request(rid: str, request: Request):
    body = await request.json()
    return await _close_stats_request(rid, request, "Rejected", str(body.get("reason") or ""))


@router.post("/api/admin/stats-requests/{rid}/complete")
async def admin_complete_stats_request(rid: str, request: Request):
    return await _close_stats_request(rid, request, "Completed")


@router.post("/api/admin/stats-requests/{rid}/resolve-tokens")
async def admin_resolve_stats_tokens(rid: str, request: Request):
    """Decide the refund on a flagged request; the rest of the reservation is consumed.

    Body: {"refund": tokens | {club_id: tokens}, "reason"?}. A plain number is for the main
    payer only; a second paying club then gets nothing back.
    """
    admin = await _require_admin(request)
    body = await request.json()
    refund = body.get("refund") if isinstance(body, dict) else None
    values = list(refund.values()) if isinstance(refund, dict) else [refund]
    if not values or any(type(v) is not int or v < 0 for v in values):
        raise HTTPException(422, "refund must be a whole number of tokens, or {club_id: tokens}")
    doc, _ = await _find_stats_request(rid)
    if not doc.get("token_review_required"):
        raise HTTPException(409, "This request is not waiting for a token review")
    cancelled = str(doc.get("match_status") or "").lower() in ("cancelled", "canceled")
    team_open = (str(doc.get("status") or "").lower() in ("assigned", "accepted", "in_progress", "pending_approval")
                 and not doc.get("team_completed_at")
                 and str(doc.get("tracking_type") or "").lower() != "player_only")
    players_open = any(str(c.get("status") or "pending").lower() in ("assigned", "accepted", "in_progress", "pending_approval")
                       for c in doc.get("player_requests") or doc.get("player_request_states") or [])
    if not cancelled and (team_open or players_open):
        raise HTTPException(409, "Work on this request is still open. Resolve the tokens after it is finished.")
    wallets = _stats_wallets(admin)
    result = await resolve_token_review(
        doc, refund, reason=str(body.get("reason") or "Token review resolved"),
        ledger=transactions_collection, **wallets)
    if result == "invalid_refund":
        raise HTTPException(422, {"message": "The refund is more than that club has reserved",
                                  "reserved": _review_holders(doc)})
    if result != "closed":
        raise HTTPException(409, f"The tokens could not be settled ({result})")
    await release_claims(stats_requests_collection, doc["_id"])
    _log(wallets["actor"], "admin", "stats_tokens_resolved", f"Token review of {doc.get('reference_id')} resolved")
    return JSONResponse({"ok": True, "status": "Completed"})


@router.post("/api/admin/stats-requests/bulk-assign")
async def admin_bulk_assign_stats_requests(request: Request):
    """Assign several player requests, each with its own DCO and/or supervisor.

    Body: {"assignments": [{"request_id", "dco_id"?, "supervisor_id"?}], "notes"?}
    (the older {"request_ids", "assignee_id", "supervisor_id"} form still works).
    All rows succeed or all are restored.
    """
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    payload = await request.json()
    if not isinstance(payload, dict):
        raise HTTPException(422, "Invalid bulk assignment payload")
    items = payload.get("assignments") or [
        {"request_id": rid, "dco_id": payload.get("assignee_id"), "supervisor_id": payload.get("supervisor_id")}
        for rid in payload.get("request_ids") or []]
    if not isinstance(items, list) or not items or not all(isinstance(i, dict) for i in items):
        raise HTTPException(422, "Select at least one player request")
    plan, seen = [], set()
    for item in items:
        rid = str(item.get("request_id") or "").strip()
        dco_id = str(item.get("dco_id") or "").strip()
        supervisor_id = str(item.get("supervisor_id") or "").strip()
        if not rid or rid in seen:
            raise HTTPException(422, "The selection contains empty or duplicate request IDs")
        if not dco_id and not supervisor_id:
            raise HTTPException(422, "Every selected player needs a DCO and/or a supervisor")
        seen.add(rid)
        doc, embedded = await _find_stats_request(rid)
        await sweep_expired_requests(only_id=doc["_id"])
        doc, embedded = await _find_stats_request(rid)
        child_ref = rid.partition("::player::")[2] or rid
        target = (_stats_embedded_player(doc, child_ref) or {}) if embedded else doc
        kind = str(doc.get("entity_type") or doc.get("request_type") or doc.get("requester_type") or "").lower()
        if not embedded and kind != "player" and doc.get("submitted_by_role") != "player":
            raise HTTPException(422, "Bulk assignment accepts player requests only")
        name = str(target.get("player_name") or target.get("player_id") or rid)
        if doc.get("status") in _STATS_CLOSED or str(target.get("status") or "pending").lower() != "pending":
            raise HTTPException(409, f"{name}: this request is no longer pending")
        plan.append((rid, dco_id, supervisor_id, doc, embedded, child_ref, name))

    # Every unpaid or covered player in the selection is reported together, before anything is written.
    blocked, chosen, match_ids = [], {}, []
    for rid, dco_id, supervisor_id, doc, embedded, child_ref, name in plan:
        await _refuse_cancelled_match(doc)
        child = _stats_embedded_player(doc, child_ref) if embedded else None
        found = await _assignment_blockers(doc, child)
        player_id = str((child or doc).get("player_id") or "")
        key = (str(doc.get("match_id") or ""), player_id)
        if not found and player_id and key in chosen:     # the same player picked from two records
            found = [{"kind": "player", "player_id": player_id, "reference_id": chosen[key], "status": "Pending"}]
        chosen.setdefault(key, (child or doc).get("reference_id"))
        if found:
            blocked += [b for b in found if b not in blocked]
            match_ids.append(key[0])
    if blocked:
        raise _blocked_409(match_ids[0], blocked)

    snapshots = {str(p[3]["_id"]): copy.deepcopy(p[3]) for p in plan}
    dco_before = {}
    if dco_collection is not None:
        for dco_id in {p[1] for p in plan if p[1]}:
            found = await dco_collection.find_one({"$or": [{"dco_id": dco_id}, {"user_id": dco_id}]})
            if found:
                dco_before[dco_id] = found
    created, touched, results = [], [], []
    try:
        for rid, dco_id, supervisor_id, doc, embedded, child_ref, name in plan:
            touched.append((doc["_id"], embedded, child_ref))
            try:
                if not dco_id:
                    results.append(await _attach_supervisor(rid, supervisor_id, admin_id))
                    continue
                # Creating one by one means every limit also counts the rows already in this batch.
                response = await _create_assignment(AssignmentBody(
                    stats_request_id=rid, assigned_dco_id=dco_id,
                    assigned_supervisor_id=supervisor_id or None,
                    notes=str(payload.get("notes") or "")), request, notify=False)
            except HTTPException as exc:
                if isinstance(exc.detail, dict):     # keep the "blocked" list readable
                    raise HTTPException(exc.status_code,
                                        {**exc.detail, "message": f"{name}: {exc.detail.get('message')}"})
                raise HTTPException(exc.status_code, f"{name}: {exc.detail}")
            result = json.loads(response.body.decode("utf-8"))
            created.append(result["assignment_id"])
            results.append(result)
    except Exception:
        await _restore_bulk(snapshots, touched, created, dco_before)
        raise
    for rid, dco_id, *_ in plan:
        if dco_id:
            await _send_notification(dco_id, "dco", "New Assignment",
                                     f"You have been assigned a new stats request (ID: {rid}). Accept or decline at least 2 hours before kickoff.",
                                     "stats_request_assigned")
    return JSONResponse({"success": True, "assigned": len(results), "results": results})


async def _restore_bulk(snapshots: dict, touched: list, created: list, dco_before: dict) -> None:
    if created:
        await dco_assignments_collection.delete_many({"assignment_id": {"$in": created}})
    for doc_id, embedded, child_ref in touched:
        await _restore_target(snapshots[str(doc_id)], embedded, child_ref)
    for before in dco_before.values():
        await dco_collection.update_one(
            {"_id": before["_id"]}, {"$set": {"supervisor_id": before.get("supervisor_id") or ""}})


@router.post("/api/admin/assignments")
async def admin_create_assignment(
    body: AssignmentBody,
    request: Request,
):
    return await _create_assignment(body, request)


async def _create_assignment(body: AssignmentBody, request: Request, notify: bool = True,
                             actor: Optional[dict] = None):
    """
    Manually create a scout / DCO assignment.
    Fallback used by the frontend when the /stats-requests/{id}/assign
    endpoint is unavailable. ``actor`` is set when a supervisor dispatches through
    the same rules (supervisor_ops.assign has already checked who they are).
    """
    admin = actor or await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    asgn_col = _require_collection(dco_assignments_collection, "dco_assignments_collection")
    dco_col = _require_collection(dco_collection, "dco_collection")

    assignee_id = body.assigned_dco_id or body.assigned_supervisor_id or ""
    role = "dco" if body.assigned_dco_id else "supervisor"
    if body.assigned_dco_id:
        dco_clauses = [{"dco_id": body.assigned_dco_id}, {"user_id": body.assigned_dco_id}]
        if ObjectId.is_valid(body.assigned_dco_id):
            dco_clauses.append({"_id": ObjectId(body.assigned_dco_id)})
        selected_dco = await dco_col.find_one({"$or": dco_clauses})
        if not selected_dco:
            raise HTTPException(404, "Selected DCO was not found")
        if selected_dco.get("is_active") is False or str(selected_dco.get("status") or "").lower() in {"inactive", "suspended", "disabled", "rejected"}:
            raise HTTPException(409, "Selected DCO is not active")
    if body.assigned_supervisor_id:
        if supervisors_collection is None:
            raise HTTPException(503, "Supervisor directory is unavailable")
        supervisor_clauses = [{"supervisor_id": body.assigned_supervisor_id}, {"user_id": body.assigned_supervisor_id}]
        if ObjectId.is_valid(body.assigned_supervisor_id):
            supervisor_clauses.append({"_id": ObjectId(body.assigned_supervisor_id)})
        selected_supervisor = await supervisors_collection.find_one({"$or": supervisor_clauses})
        if not selected_supervisor:
            raise HTTPException(404, "Selected supervisor was not found")
        if selected_supervisor.get("is_active") is False or str(selected_supervisor.get("status") or "").lower() in {"inactive", "suspended", "disabled", "rejected"}:
            raise HTTPException(409, "Selected supervisor is not active")

    # Resolve the ID sent by the admin UI. Depending on which table/view
    # launched assignment, it may be Mongo _id, request_id, or reference_id.
    supplied_request_id = str(body.stats_request_id or "").strip()
    parent_lookup, separator, child_ref = supplied_request_id.partition("::player::")
    is_virtual_child = bool(separator)
    lookup_id = parent_lookup if is_virtual_child else supplied_request_id
    request_doc = None
    embedded_player = None
    if stats_requests_collection is not None and lookup_id:
        request_clauses = [
            {"request_id": lookup_id}, {"reference_id": lookup_id},
            {"referenceId": lookup_id}, {"stats_request_id": lookup_id},
        ]
        if ObjectId.is_valid(lookup_id):
            request_clauses.append({"_id": ObjectId(lookup_id)})
        request_doc = await stats_requests_collection.find_one({"$or": request_clauses})
        if request_doc is None and not is_virtual_child:
            request_doc = await stats_requests_collection.find_one({"$or": [
                {"player_requests.reference_id": supplied_request_id},
                {"player_requests.request_id": supplied_request_id},
                {"player_request_states.reference_id": supplied_request_id},
                {"player_request_states.request_id": supplied_request_id},
            ]})
            if request_doc is not None:
                child_ref = supplied_request_id
        if request_doc is not None and (is_virtual_child or child_ref):
            embedded_player = _stats_embedded_player(request_doc, child_ref)
            if embedded_player is None:
                raise HTTPException(404, "Player request not found")
    if stats_requests_collection is not None and request_doc is None:
        raise HTTPException(404, "Stats request not found")

    # Use the persisted Mongo ID as the canonical link when the request is
    # available, while retaining the human-facing reference for old clients.
    canonical_request_id = (
        str(request_doc.get("_id"))
        if request_doc and request_doc.get("_id") is not None
        else lookup_id
    )
    request_reference_id = (
        str((embedded_player or {}).get("reference_id")
            or (embedded_player or {}).get("request_id")
            or (child_ref if embedded_player else "")
            or (request_doc or {}).get("reference_id")
            or (request_doc or {}).get("referenceId")
            or supplied_request_id)
    )
    if request_doc and request_doc.get("_id") is not None:     # direct POST /assignments too
        await sweep_expired_requests(only_id=request_doc["_id"])
        request_doc = await stats_requests_collection.find_one({"_id": request_doc["_id"]})
        if embedded_player:
            embedded_player = _stats_embedded_player(request_doc, child_ref)
    request_scope = embedded_player or request_doc or {}
    # A supervisor picked earlier carries over to the DCO assignment.
    if body.assigned_dco_id and not body.assigned_supervisor_id:
        body.assigned_supervisor_id = request_scope.get("assigned_supervisor_id") or None
    if request_doc:
        parent_status = str(request_doc.get("status") or "Pending").lower()
        if parent_status in {value.lower() for value in _STATS_CLOSED} or (not embedded_player and parent_status == "assigned"):
            raise HTTPException(409, f"This request is already {request_doc.get('status')}")
    if embedded_player:
        child_status = str(embedded_player.get("status") or "Pending").lower()
        if child_status in {value.lower() for value in _STATS_CLOSED} or child_status == "assigned":
            raise HTTPException(409, f"This player request is already {embedded_player.get('status')}")

    if request_doc:
        await _refuse_cancelled_match(request_doc)
        if request_doc.get("token_review_required"):
            raise HTTPException(409, "This request is waiting for a token review and cannot be assigned")
        blocked = await _assignment_blockers(request_doc, embedded_player)
        if blocked:
            raise _blocked_409(str(request_doc.get("match_id") or ""), blocked)
        match_date = str(request_scope.get("match_date") or request_doc.get("match_date") or "")
        player_work = bool(embedded_player) or str(request_scope.get("entity_type") or request_scope.get("request_type") or request_scope.get("requester_type") or "").lower() == "player"
        if body.assigned_dco_id and match_date and player_work:
            active = await asgn_col.find({
                "$and": [
                    {"$or": [{"assigned_dco_id": body.assigned_dco_id}, {"dco_id": body.assigned_dco_id}]},
                    {"match_date": match_date},
                    {"status": {"$nin": ["completed", "Completed", "rejected", "Rejected", "cancelled", "Cancelled", "declined", "Declined"]}},
                    {"$or": [{"entity_type": "player"}, {"request_type": "player"}, {"requester_type": "player"}, {"player_request_id": {"$exists": True}}]},
                ]
            }).to_list(length=1000)
            legacy_active = []
            if stats_requests_collection is not None:
                legacy_active = await stats_requests_collection.find({
                    "$and": [
                        {"$or": [{"assigned_dco_id": body.assigned_dco_id}, {"dco_id": body.assigned_dco_id}]},
                        {"match_date": match_date},
                        {"status": {"$regex": "^(pending|assigned)$", "$options": "i"}},
                        {"$or": [{"entity_type": "player"}, {"request_type": "player"}, {"requester_type": "player"}]},
                    ]
                }).to_list(length=1000)
            active_player_ids = {str(row.get("player_request_id") or row.get("request_reference_id") or row.get("reference_id") or row.get("assignment_id") or row.get("_id")) for row in active}
            active_player_ids.update(str(row.get("reference_id") or row.get("request_id") or row.get("_id")) for row in legacy_active)
            if len(active_player_ids) >= 3:
                raise HTTPException(409, "This DCO has reached the maximum of three player assignments for this match date.")
        # Enforce the existing 3h30 overlap rule on writes as well as availability.
        match_time = str(request_scope.get("match_time") or request_doc.get("match_time") or "")
        match_id = str(request_scope.get("match_id") or request_doc.get("match_id") or "")
        if body.assigned_dco_id and match_date and match_time:
            try:
                candidate_dt = datetime.fromisoformat(f"{match_date[:10]}T{match_time[:5]}:00+00:00")
            except Exception:
                try:
                    candidate_dt = datetime.combine(datetime.strptime(match_date[:10], "%Y-%m-%d").date(), datetime.strptime(match_time, "%I:%M %p").time()).replace(tzinfo=timezone.utc)
                except Exception:
                    candidate_dt = None
            if candidate_dt:
                assigned_rows = await asgn_col.find({
                    "$and": [
                        {"$or": [{"assigned_dco_id": body.assigned_dco_id}, {"dco_id": body.assigned_dco_id}]},
                        {"match_date": match_date},
                        {"status": {"$nin": ["completed", "Completed", "rejected", "Rejected", "cancelled", "Cancelled", "declined", "Declined"]}},
                    ]
                }).to_list(length=2000)
                for assigned in assigned_rows:
                    # A DCO may cover up to three players from the same fixture;
                    # those are one match engagement, not overlapping fixtures.
                    if match_id and str(assigned.get("match_id") or "") == match_id:
                        continue
                    old_time = str(assigned.get("match_time") or "")
                    if not old_time:
                        continue
                    try:
                        old_dt = datetime.fromisoformat(f"{match_date[:10]}T{old_time[:5]}:00+00:00")
                    except Exception:
                        try:
                            old_dt = datetime.combine(datetime.strptime(match_date[:10], "%Y-%m-%d").date(), datetime.strptime(old_time, "%I:%M %p").time()).replace(tzinfo=timezone.utc)
                        except Exception:
                            continue
                    if abs((candidate_dt - old_dt).total_seconds()) < timedelta(hours=3, minutes=30).total_seconds():
                        raise HTTPException(409, "This DCO has another match assignment within the 3 hour 30 minute conflict window.")
        # One DCO never holds both the team request and a player request of a match.
        if body.assigned_dco_id and match_id:
            same_match = await asgn_col.find({"$and": [
                {"$or": [{"assigned_dco_id": body.assigned_dco_id}, {"dco_id": body.assigned_dco_id}]},
                {"match_id": match_id},
                {"status": {"$nin": ["completed", "Completed", "rejected", "Rejected", "cancelled", "Cancelled", "declined", "Declined"]}},
            ]}).to_list(length=200)
            if any((str(row.get("entity_type") or "club") == "player") != player_work for row in same_match):
                raise HTTPException(409, "This DCO already holds the other request type (team or player) for this match.")
            # A DCO submits one match sheet, so it can only go to one supervisor.
            chosen = body.assigned_supervisor_id
            if chosen and any((row.get("assigned_supervisor_id") or chosen) != chosen for row in same_match):
                raise HTTPException(409, "This DCO already has a different supervisor for this match.")
        # A child request is unique by its own reference, not by the parent club ID.
        existing = await asgn_col.find_one({"$or": [
            {"request_reference_id": request_reference_id},
            {"player_request_id": request_reference_id},
            {"reference_id": request_reference_id},
        ]})
        if existing:
            raise HTTPException(409, "This request already has an assignment record; duplicate assignment is not permitted.")
        # A unique index closes the duplicate-submit race across workers. Older
        # duplicate data may prevent index creation; the explicit lookup above
        # remains the compatibility fallback for those installations.
        try:
            await asgn_col.create_index([("request_reference_id", 1)], unique=True,
                                        partialFilterExpression={"request_reference_id": {"$type": "string"}},
                                        name="uniq_stats_assignment_request_reference")
        except Exception:
            pass
        if body.assigned_supervisor_id and match_date:
            monitored = await asgn_col.find({
                "$and": [
                    {"$or": [{"assigned_supervisor_id": body.assigned_supervisor_id}, {"supervisor_id": body.assigned_supervisor_id}]},
                    {"match_date": match_date},
                    {"status": {"$nin": ["completed", "Completed", "rejected", "Rejected", "cancelled", "Cancelled", "declined", "Declined"]}},
                ]
            }).to_list(length=3000)
            legacy_monitored = []
            if stats_requests_collection is not None:
                legacy_monitored = await stats_requests_collection.find({
                    "$and": [
                        {"$or": [{"assigned_supervisor_id": body.assigned_supervisor_id}, {"supervisor_id": body.assigned_supervisor_id}]},
                        {"match_date": match_date},
                        {"status": {"$regex": "^(pending|assigned)$", "$options": "i"}},
                    ]
                }).to_list(length=3000)
            dcos = {str(row.get("assigned_dco_id") or row.get("dco_id") or "") for row in monitored}
            dcos.update(str(row.get("assigned_dco_id") or row.get("dco_id") or "") for row in legacy_monitored)
            dcos.discard("")
            if body.assigned_dco_id not in dcos and len(dcos) >= 11:
                raise HTTPException(409, "This supervisor has reached the maximum of eleven DCOs monitored for this match date.")

    assignment_id = f"ASGN-{secrets.token_hex(6).upper()}"
    assignment_doc = {
        "assignment_id": assignment_id,
        "request_id": canonical_request_id,
        "stats_request_id": canonical_request_id,
        "request_reference_id": request_reference_id,
        "reference_id": request_reference_id,
        "parent_reference_id": str((request_doc or {}).get("reference_id") or ""),
        "parent_request_id": canonical_request_id if embedded_player else "",
        "player_request_id": request_reference_id if embedded_player else "",
        "entity_type": "player" if embedded_player else str((request_doc or {}).get("entity_type") or "club"),
        "request_type": "player" if embedded_player else str((request_doc or {}).get("request_type") or "club"),
        "dco_id": body.assigned_dco_id or "",
        "assigned_dco_id": body.assigned_dco_id or "",
        "supervisor_id": body.assigned_supervisor_id or "",
        "assigned_supervisor_id": body.assigned_supervisor_id or "",
        "assignee_id": assignee_id,
        "role": role,
        "notes": body.notes or "",
        "status": "assigned",
        "admin_id": admin_id,
        "assigned_by": admin_id,
        "assigned_at": _now_utc(),
        "created_at": _now_utc(),
        "updated_at": _now_utc(),
    }
    # Keep the assignment self-describing as a safe fallback if older request
    # documents cannot be fetched by a downstream tracker.
    if request_doc:
        for field in (
            "requester_type", "tracking_type", "club_id", "club_name", "user_id",
            "home_club_id", "away_club_id", "home_team", "away_team", "match_id",
            "match_timezone", "kickoff_at", "match_date", "match_time", "match_type",
            "venue_id", "venue_name", "venue_address", "venue_detailed_address",
            "venue_country", "venue_country_code", "venue_state", "venue_lga", "venue_city",
            "venue_region", "venue_province", "venue_county", "venue_type", "venue_capacity",
            "venue_gps_lat", "venue_gps_lng", "contact_phone", "jersey_color",
            "player_stat_categories", "heatmap", "club_reference_id", "requested_by_type",
            "requested_by_id", "requested_by_name", "submitted_by_role",
        ):
            if request_doc.get(field) is not None:
                assignment_doc[field] = request_doc[field]
        if embedded_player:
            assignment_doc["requester_type"] = "player"
            for field in ("player_id", "player_name", "player_position", "player_category", "player_stat_categories", "heatmap", "match_id", "match_date", "match_time", "home_team", "away_team"):
                if embedded_player.get(field) is not None:
                    assignment_doc[field] = embedded_player[field]
        elif str(request_doc.get("entity_type") or "").lower() == "player":
            for field in ("player_id", "player_name", "player_position", "player_category", "jersey_number", "supervisor_grant"):
                if request_doc.get(field) not in (None, ""):
                    assignment_doc[field] = request_doc[field]
        # DCO, supervisor and tracker read the assignment, so trace the profile onto it.
        if assignment_doc.get("player_id") and (embedded_player or assignment_doc.get("entity_type") == "player"):
            traced = {**assignment_doc, "entity_type": "player"}
            await hydrate_stats_rows([traced], players=players_collection, clubs=clubs_collection)
            for field in ("player_name", "player_position", "player_category", "jersey_number"):
                if traced.get(field):
                    assignment_doc[field] = traced[field]
    try:
        await asgn_col.insert_one(assignment_doc)
    except DuplicateKeyError:
        raise HTTPException(409, "This stats request already has an assignment.")

    # Update the exact resolved request and write every ownership alias used
    # by the DCO dashboard/tracker. Roll back the assignment row if persistence
    # of the corresponding request state fails.
    if stats_requests_collection is not None:
        assignee_fields = {
            "status": "assigned", "assigned_role": role,
            "assigned_at": _now_utc(), "assigned_by": admin_id, "updated_at": _now_utc(),
        }
        if role == "dco":
            assignee_fields.update({
                "dco_id": assignee_id, "assigned_dco_id": assignee_id, "assignee_id": assignee_id,
                "assigned_supervisor_id": body.assigned_supervisor_id or "",
                "supervisor_id": body.assigned_supervisor_id or "",
            })
        else:
            assignee_fields.update({"supervisor_id": assignee_id, "assigned_supervisor_id": assignee_id, "assignee_id": assignee_id})
        original = copy.deepcopy(request_doc)
        wrote = False      # only undo what this call changed, never a concurrent winner's write
        try:
            if request_doc:
                if embedded_player:
                    await _set_embedded_player(request_doc, child_ref, {
                        "reference_id": request_reference_id, "request_id": request_reference_id,
                        "status": "assigned", "assigned_dco_id": body.assigned_dco_id,
                        "dco_id": body.assigned_dco_id, "assignee_id": body.assigned_dco_id,
                        "assigned_supervisor_id": body.assigned_supervisor_id or "",
                        "supervisor_id": body.assigned_supervisor_id or "", "assigned_role": "dco",
                        "assignment_id": assignment_id, "assigned_at": _now_utc(),
                        "assigned_by": admin_id, "updated_at": _now_utc()})
                    wrote = True
                    # Parent remains independently pending if other child/club work is outstanding.
                else:
                    result = await stats_requests_collection.update_one(
                        _open_request(request_doc["_id"], [*_STATS_CLOSED, "assigned"]),
                        {"$set": assignee_fields})
                    if result.matched_count != 1:
                        raise HTTPException(409, "This request was closed or assigned meanwhile")
                    wrote = True
                # A cancellation may have landed between the check and the write.
                await _refuse_cancelled_match(request_doc)
                blocked = await _claim_assigned_row(request_doc, child_ref if embedded_player else "")
                if blocked:
                    raise _blocked_409(str(request_doc.get("match_id") or ""), blocked)
        except Exception:
            await asgn_col.delete_one({"assignment_id": assignment_id})
            if wrote:
                try:
                    await _restore_target(original, bool(embedded_player), child_ref)
                except Exception:
                    logger.exception("Could not reset stats request %s", request_reference_id)
            raise

    # ── FIX 1-B: propagate supervisor_id to the DCO's own document ────────
    # Mirrors Fix 1-A. Admin override is allowed and logged.
    if body.assigned_dco_id and body.assigned_supervisor_id:
        _dco_doc = await dco_col.find_one(
            {
                "$or": [
                    {"dco_id": body.assigned_dco_id},
                    {"user_id": body.assigned_dco_id},
                ]
            }
        )
        if _dco_doc:
            _old_sup = _dco_doc.get("supervisor_id", "")
            if _old_sup and _old_sup != body.assigned_supervisor_id:
                logger.warning(
                    "Admin %s overriding supervisor_id on DCO %s: %s → %s",
                    admin_id,
                    body.assigned_dco_id,
                    _old_sup,
                    body.assigned_supervisor_id,
                )
            await dco_col.update_one(
                {"_id": _dco_doc["_id"]},
                {
                    "$set": {
                        "supervisor_id": body.assigned_supervisor_id,
                        "supervisor_id_source": "admin_assignment",
                        "updated_at": _now_utc(),
                    }
                },
            )
        else:
            logger.warning(
                "admin_create_assignment: DCO %s not found in dco_collection; "
                "supervisor_id not propagated.",
                body.assigned_dco_id,
            )

    if body.assigned_dco_id and body.assigned_supervisor_id and not actor:
        fixture = f"{assignment_doc.get('home_team') or 'Home'} vs {assignment_doc.get('away_team') or 'Away'}"
        await _send_notification(
            body.assigned_supervisor_id, "supervisor", "Officer Assigned Under You",
            f"A data collection officer was assigned to "
            f"{(assignment_doc.get('player_name') + ' · ') if assignment_doc.get('player_name') else ''}{fixture}.",
            "stats_request_assigned", {"match_id": assignment_doc.get("match_id") or ""})

    if assignee_id and notify:
        await _send_notification(
            assignee_id,
            role,
            "New Assignment",
            f"You have been assigned a new stats request (ID: {body.stats_request_id}). Accept or decline at least 2 hours before kickoff.",
            "stats_request_assigned",
        )

    _log(
        admin_id,
        "admin",
        "assignment_created",
        f"Created assignment {assignment_id} for stats request {body.stats_request_id}",
    )

    return JSONResponse({
        "success":          True,
        "assignment_id":    assignment_id,
        "request_id":       canonical_request_id,
        "stats_request_id": canonical_request_id,
        "request_reference_id": request_reference_id,
        "assignee_id":      assignee_id,
        "role":             role,
        "status":           "assigned",
    })
# SECTION END: ASSIGNMENTS


# ==============================================================================
# SECTION START: BACKGROUND CHECKS
# ==============================================================================

@router.get("/api/admin/background-checks")
async def admin_list_background_checks(
    request: Request,
    status: Optional[str] = None,
    page:   int           = 1,
    limit:  int           = 15,
):
    """
    List users with a background check record.

    Checks are stored as bg_check_status / bg_check_submitted_at fields
    on the user documents (DCO, scout, supervisor, player, agent).

    Response: { total, checks: [...], background_checks: [...] }
    """
    await _require_admin(request)

    _check_cols = [
        (dco_collection,         "dco"),
        (scouts_collection,      "scout"),
        (supervisors_collection, "supervisor"),
    ]

    query: Dict[str, Any] = {"bg_check_status": {"$exists": True}}
    if status:
        query["bg_check_status"] = status

    all_checks: List[dict] = []
    total_count = 0

    for col, role in _check_cols:
        if col is None:
            continue
        count = await col.count_documents(query)
        total_count += count
        docs = await col.find(query).sort("bg_check_submitted_at", -1).limit(limit).to_list(length=limit)
        for d in docs:
            serialized = _serialize(d)
            serialized["user_type"] = serialized.get("user_type") or serialized.get("role") or role
            serialized["user_name"] = (
                serialized.get("name")
                or f"{serialized.get('firstName', '')} {serialized.get('lastName', '')}".strip()
            )
            serialized["status"]       = serialized.get("bg_check_status", "pending")
            serialized["submitted_at"] = serialized.get("bg_check_submitted_at") or serialized.get("created_at")
            all_checks.append(serialized)

    all_checks.sort(key=lambda c: c.get("submitted_at") or "", reverse=True)
    skip  = (page - 1) * limit
    paged = all_checks[skip: skip + limit]
    return JSONResponse({"total": total_count, "checks": paged, "background_checks": paged})


@router.post("/api/admin/background-checks/{uid}/approve")
async def admin_approve_background_check(uid: str, request: Request):
    """Approve a user's background check."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    doc, col, role = await _find_user_for_bgcheck(uid)
    if doc is None or col is None:
        raise HTTPException(status_code=404, detail="User not found for background check")

    filter_q = {
        "$or": [
            {"user_id": uid}, {"dco_id": uid}, {"scout_id": uid},
            {"player_id": uid}, {"agent_id": uid},
            {"_id": _try_oid(uid)},
        ]
    }
    await col.update_one(
        filter_q,
        {
            "$set": {
                "bg_check_status":      "approved",
                "bg_check_approved_at": _now_utc(),
                "bg_check_admin_id":    admin_id,
                "updated_at":           _now_utc(),
            }
        },
    )

    await _send_notification(
        uid, role or "user",
        "Background Check Approved",
        "Your background check has been approved. You can now access all platform features.",
        "bg_check_approved",
    )

    _log(admin_id, "admin", "bgcheck_approved", f"Approved background check for {uid}")
    return JSONResponse({"success": True, "user_id": uid, "bg_check_status": "approved"})


@router.post("/api/admin/background-checks/{uid}/reject")
async def admin_reject_background_check(uid: str, body: StatsRejectBody, request: Request):
    """Reject a user's background check."""
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    doc, col, role = await _find_user_for_bgcheck(uid)
    if doc is None or col is None:
        raise HTTPException(status_code=404, detail="User not found for background check")

    filter_q = {
        "$or": [
            {"user_id": uid}, {"dco_id": uid}, {"scout_id": uid},
            {"player_id": uid}, {"agent_id": uid},
            {"_id": _try_oid(uid)},
        ]
    }
    await col.update_one(
        filter_q,
        {
            "$set": {
                "bg_check_status":        "rejected",
                "bg_check_rejected_at":   _now_utc(),
                "bg_check_reject_reason": body.reason or "",
                "bg_check_admin_id":      admin_id,
                "updated_at":             _now_utc(),
            }
        },
    )

    await _send_notification(
        uid, role or "user",
        "Background Check Rejected",
        f"Your background check was rejected. Reason: {body.reason or 'N/A'}",
        "bg_check_rejected",
    )

    _log(admin_id, "admin", "bgcheck_rejected", f"Rejected background check for {uid}")
    return JSONResponse({
        "success":         True,
        "user_id":         uid,
        "bg_check_status": "rejected",
        "reason":          body.reason,
    })
# SECTION END: BACKGROUND CHECKS


# ==============================================================================
# SECTION START: BANK DETAILS
# ==============================================================================

@router.get("/api/admin/bank-details")
async def admin_get_bank_details(request: Request):
    """
    Return the platform bank account details used for payment instructions.

    Response: { success, bank_details: { account_name, account_number, bank_name, ... }, bank: {...} }
    """
    await _require_admin(request)
    doc  = await _get_bank_document()
    bank = doc.get("bank_details") or doc.get("bank") or {}
    return JSONResponse({"success": True, "bank_details": bank, "bank": bank})


@router.post("/api/admin/bank-details")
async def admin_save_bank_details(body: BankDetailsBody, request: Request):
    """
    Save / update the platform bank account details.

    Response: { success, bank_details: {...} }
    """
    admin = await _require_admin(request)
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))

    bank_data = {k: v for k, v in body.model_dump().items() if v is not None}

    # Persist to platform_settings_collection or admin_settings
    col = platform_settings_collection

    if col is not None:
        await col.update_one(
            {"key": _BANK_SETTINGS_KEY},
            {
                "$set": {
                    "key":          _BANK_SETTINGS_KEY,
                    "bank_details": bank_data,
                    "updated_at":   _now_utc(),
                    "admin_id":     admin_id,
                }
            },
            upsert=True,
        )
    elif database is not None:
        try:
            admin_settings_col = database["admin_settings"]   # ← Motor: [] not .get()
            await admin_settings_col.update_one(
                {"key": "platform"},
                {
                    "$set": {
                        "bank_transfer": bank_data,
                        "updated_at":    _now_utc(),
                    }
                },
                upsert=True,
            )
        except Exception:
            pass

    else:
        raise HTTPException(status_code=503, detail="Bank settings database is unavailable")

    _log(admin_id, "admin", "bank_details_saved", "Bank details updated")
    return JSONResponse({"success": True, "bank_details": bank_data})
# SECTION END: BANK DETAILS


# ==============================================================================
# SECTION START: /api/admin/settings/bank aliases
# ==============================================================================
# The frontend falls back to these when /bank-details routes fail.

@router.get("/api/admin/settings/bank")
async def admin_get_settings_bank(request: Request):
    """Alias for GET /api/admin/bank-details."""
    return await admin_get_bank_details(request)


@router.patch("/api/admin/settings/bank")
async def admin_patch_settings_bank(body: BankDetailsBody, request: Request):
    """Alias for POST /api/admin/bank-details."""
    return await admin_save_bank_details(body, request)
# SECTION END: /api/admin/settings/bank aliases


# ============================================================
# ── PLATFORM SETTINGS ────────────────────────────────────────
# ============================================================

# ==============================================================================
# SECTION START: REPLACE _DEFAULT_SETTINGS
# ==============================================================================
_DEFAULT_SETTINGS = {
    "token_packages": _pricing_module.TOKEN_PACKAGES,
    "subscription_pricing": _pricing_module.DEFAULT_SUBSCRIPTION_PRICES,
    "token_costs": _pricing_module.DEFAULT_ADMIN_SETTINGS["token_costs"],
    "registration_costs": _pricing_module.DEFAULT_ADMIN_SETTINGS["registration_costs"],
    "bio_update_costs": _pricing_module.DEFAULT_ADMIN_SETTINGS["bio_update_costs"],
    "dco_rates": _pricing_module.DEFAULT_DCO_RATES,
    "supervisor_rates": _pricing_module.DEFAULT_SUPERVISOR_RATES,
    "country_multipliers": {},
    "bank_transfer": _pricing_module.DEFAULT_ADMIN_SETTINGS["bank_transfer"],
    "flutterwave": _pricing_module.DEFAULT_ADMIN_SETTINGS["flutterwave"],
    "opay": _pricing_module.DEFAULT_ADMIN_SETTINGS["opay"],
    "platform_fee_percent": 0.0,
}


def _with_match_request_table(token_costs: Any, fallback: Any = None) -> Dict[str, Any]:
    """Per-level match_request table (send/accept). Replaces the old flat match_request price."""
    import copy
    costs = copy.deepcopy(token_costs or {})
    if isinstance(costs.get("flat"), dict):
        costs["flat"].pop("match_request", None)
    table = copy.deepcopy(_pricing_module.MATCH_REQUEST_TOKEN_COSTS)
    for source in (fallback, costs.get("match_request")):
        for side in table:
            if isinstance(source, dict) and isinstance(source.get(side), dict):
                table[side].update(source[side])
    costs["match_request"] = table
    return costs


async def _prepare_token_costs(incoming: dict) -> Dict[str, Any]:
    if "match_request" in (incoming.get("flat") or {}):
        raise HTTPException(422, "The flat match_request price was replaced. Edit token_costs.match_request.send/accept by level.")
    sent = incoming.get("match_request")
    if sent is not None:
        if not isinstance(sent, dict) or set(sent) - {"send", "accept"}:
            raise HTTPException(422, "token_costs.match_request must contain only send and accept")
        for side, levels in sent.items():
            if not isinstance(levels, dict) or set(levels) - set(_pricing_module.CANONICAL_LEVELS):
                raise HTTPException(422, f"Invalid levels in match_request.{side}")
            for level, value in levels.items():
                if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                    raise HTTPException(422, f"match_request.{side}.{level} must be a whole number, 0 or more")
    # A save that omits a level keeps the price already stored.
    saved = await platform_settings_collection.find_one({"key": "platform"}) if platform_settings_collection is not None else None
    return _with_match_request_table(incoming, ((saved or {}).get("token_costs") or {}).get("match_request"))


@router.get("/api/admin/settings")
async def get_settings(request: Request):
    await _require_admin(request)
    doc = await platform_settings_collection.find_one({"key": "platform"}) if platform_settings_collection is not None else None
    import copy
    merged = copy.deepcopy(_DEFAULT_SETTINGS)
    if doc:
        for fld in ("token_packages", "subscription_pricing", "token_costs", "registration_costs",
                    "dco_rates", "supervisor_rates", "country_multipliers",
                    "bank_transfer", "flutterwave", "opay", "platform_fee_percent"):
            if fld in doc:
                merged[fld] = copy.deepcopy(doc[fld])
        # Bio update costs: a level the admin has not set yet keeps its default.
        for _role, _levels in (doc.get("bio_update_costs") or {}).items():
            if _role in merged["bio_update_costs"] and isinstance(_levels, dict):
                merged["bio_update_costs"][_role].update(_levels)
    merged["token_costs"] = _with_match_request_table(merged.get("token_costs"))
    opay_cfg = dict(merged.get("opay") or {})
    opay_cfg["secret_key_configured"] = bool(opay_cfg.get("secret_key") or os.getenv("OPAY_SECRET_KEY"))
    opay_cfg["secret_key"] = ""
    merged["opay"] = opay_cfg
    # Secret keys never leave the server: the dashboard only learns whether one is saved.
    fw_cfg = dict(merged.get("flutterwave") or {})
    fw_cfg["secret_key_configured"] = bool(fw_cfg.get("secret_key") or os.getenv("FLUTTERWAVE_SECRET_KEY"))
    fw_cfg["secret_key"] = ""
    merged["flutterwave"] = fw_cfg
    return JSONResponse(merged)


@router.patch("/api/admin/settings")
async def save_settings(request: Request):
    admin = await _require_admin(request)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    if not isinstance(body, dict):
        raise HTTPException(status_code=422, detail="JSON body must be an object")
    admin_id = admin.get("admin_id") or str(admin.get("_id", ""))
    upd: Dict[str, Any] = {"key": "platform", "updated_at": _now(), "updated_by": admin_id}
    _EDITABLE = (
        "token_packages", "subscription_pricing", "token_costs", "registration_costs", "bio_update_costs",
        "dco_rates", "supervisor_rates", "country_multipliers",
        "bank_transfer", "flutterwave", "opay", "platform_fee_percent",
    )
    unknown = set(body) - set(_EDITABLE)
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unsupported settings fields: {sorted(unknown)}")
    pricing_fields = {"token_packages", "subscription_pricing", "token_costs", "registration_costs", "bio_update_costs",
                      "dco_rates", "supervisor_rates", "country_multipliers", "platform_fee_percent"}
    if pricing_fields.intersection(body):
        await _pricing_routes._consume_pricing_reauth(request, admin)
    for fld in _EDITABLE:
        if fld in body:
            upd[fld] = body[fld]
    if "opay" in upd:
        existing_settings = await platform_settings_collection.find_one({"key": "platform"}) if platform_settings_collection is not None else None
        existing_opay = (existing_settings or {}).get("opay") or {}
        opay_update = dict(upd["opay"])
        # Blank secret retains the previously stored value; secrets are never returned by GET.
        if not str(opay_update.get("secret_key") or "").strip():
            opay_update["secret_key"] = existing_opay.get("secret_key") or os.getenv("OPAY_SECRET_KEY", "")
        upd["opay"] = opay_update
    if "flutterwave" in upd and isinstance(upd["flutterwave"], dict):
        existing_settings = await platform_settings_collection.find_one({"key": "platform"}) if platform_settings_collection is not None else None
        fw_update = {k: v for k, v in dict(upd["flutterwave"]).items() if k != "secret_key_configured"}
        for key in ("public_key", "secret_key", "webhook_hash"):
            if key in fw_update and not isinstance(fw_update[key], str):
                raise HTTPException(status_code=422, detail=f"flutterwave.{key} must be a string")
        if not str(fw_update.get("secret_key") or "").strip():      # blank = keep the saved key
            fw_update["secret_key"] = ((existing_settings or {}).get("flutterwave") or {}).get("secret_key", "")
        upd["flutterwave"] = fw_update
    if "opay" in upd and isinstance(upd["opay"], dict):
        upd["opay"] = {k: v for k, v in upd["opay"].items() if k != "secret_key_configured"}
    fee = upd.get("platform_fee_percent")
    if fee is not None:
        if isinstance(fee, bool) or not isinstance(fee, (int, float)) or not math.isfinite(float(fee)) or not 0 <= float(fee) <= 100:
            raise HTTPException(status_code=422, detail="platform_fee_percent must be a finite number from 0 to 100")
    for field in ("token_packages", "subscription_pricing", "token_costs", "registration_costs", "bio_update_costs", "dco_rates", "supervisor_rates", "country_multipliers", "flutterwave", "opay", "bank_transfer"):
        if field in upd and not isinstance(upd[field], dict):
            raise HTTPException(status_code=422, detail=f"{field} must be an object")
    if "opay" in upd:
        opay_cfg = upd["opay"]
        if opay_cfg.get("environment", "sandbox") not in {"sandbox", "production"}:
            raise HTTPException(status_code=422, detail="opay.environment must be sandbox or production")
        if "enabled" in opay_cfg and not isinstance(opay_cfg["enabled"], bool):
            raise HTTPException(status_code=422, detail="opay.enabled must be a boolean")
        for key in ("merchant_id", "public_key", "secret_key", "pay_method", "webhook_url"):
            if key in opay_cfg and not isinstance(opay_cfg[key], str):
                raise HTTPException(status_code=422, detail=f"opay.{key} must be a string")
        if opay_cfg.get("enabled") and not (
            str(opay_cfg.get("merchant_id") or os.getenv("OPAY_MERCHANT_ID") or "").strip()
            and str(opay_cfg.get("public_key") or os.getenv("OPAY_PUBLIC_KEY") or "").strip()
            and str(opay_cfg.get("secret_key") or os.getenv("OPAY_SECRET_KEY") or "").strip()
        ):
            raise HTTPException(status_code=422, detail="OPay cannot be enabled without merchant ID, public key and secret key")
    if "subscription_pricing" in upd:
        try:
            _pricing_routes._validate_subscription_pricing(upd["subscription_pricing"])
            _pricing_module._assert_price_invariants(upd["subscription_pricing"])
        except (AssertionError, KeyError, TypeError) as exc:
            raise HTTPException(status_code=422, detail=f"Invalid subscription pricing: {exc}") from exc
    if "token_packages" in upd:
        _pricing_routes._validate_token_packages(upd["token_packages"])
    if "token_costs" in upd:
        upd["token_costs"] = await _prepare_token_costs(upd["token_costs"])
        _pricing_routes._validate_token_costs(upd["token_costs"])
    if "dco_rates" in upd:
        _pricing_routes._validate_tier_rates(upd["dco_rates"], "dco_rates")
    if "supervisor_rates" in upd:
        _pricing_routes._validate_tier_rates(upd["supervisor_rates"], "supervisor_rates")
    if "country_multipliers" in upd:
        _pricing_routes._validate_country_multipliers(upd["country_multipliers"])
    if "registration_costs" in upd:
        costs = upd["registration_costs"]
        if not isinstance(costs, dict) or not all(role in costs and isinstance(costs[role], dict) for role in ("player", "club")):
            raise HTTPException(status_code=422, detail="registration_costs must contain player and club maps")
        for role in ("player", "club"):
            for level in _pricing_module.CANONICAL_LEVELS:
                value = costs[role].get(level)
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)) or float(value) < 0:
                    raise HTTPException(status_code=422, detail=f"Invalid registration cost for {role}/{level}")
    if "bio_update_costs" in upd:
        costs = upd["bio_update_costs"]
        if not isinstance(costs, dict) or not all(role in costs and isinstance(costs[role], dict) for role in ("player", "club")):
            raise HTTPException(status_code=422, detail="bio_update_costs must contain player and club maps")
        for role in ("player", "club"):
            for level in _pricing_module.CANONICAL_LEVELS:
                value = costs[role].get(level)
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)) or float(value) < 0:
                    raise HTTPException(status_code=422, detail=f"Invalid bio update cost for {role}/{level}")
    if not any(k in upd for k in _EDITABLE):
        raise HTTPException(status_code=400, detail="No recognised settings fields provided")
    if platform_settings_collection is None:
        raise HTTPException(status_code=503, detail="Platform settings database is unavailable")
    try:
        await platform_settings_collection.update_one({"key": "platform"}, {"$set": upd}, upsert=True)
        saved_doc = await platform_settings_collection.find_one({"key": "platform"})
        if saved_doc:
            try:
                fresh_pricing = _pricing_module.PricingService.from_db_settings(saved_doc)
                _pricing_module.pricing_service.__dict__.update(fresh_pricing.__dict__)
            except Exception:
                if logger: logger.exception("Unable to refresh central pricing service after settings save")
    except Exception as exc:
        if logger:
            logger.exception("Failed to save platform settings")
        raise HTTPException(status_code=503, detail="Unable to save platform settings") from exc
    saved = [k for k in _EDITABLE if k in upd]
    _log(admin_id, "admin", "settings_updated", f"Platform settings saved: {saved}")
    return JSONResponse({"success": True, "message": "Settings saved", "updated_fields": saved})
# SECTION END: REPLACE _DEFAULT_SETTINGS

# ==============================================================
# END OF FILE
# ==============================================================
# ============================================================

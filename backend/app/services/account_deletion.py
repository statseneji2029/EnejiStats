"""Account deletion requests — shared by every self-registered account type and the admin dashboard.

Players, clubs, scouts, agents, data collection officers and supervisors (the
roles that can register from the public registration page) can ask for their
account to be deleted. Staff accounts (admin, sub-admin, communications
officer, customer care, content manager) cannot: they are managed by an
administrator.

An account owner never deletes their own account directly. They submit a
request with a written reason; it is stored in ``account_deletion_requests``
and an administrator approves (the account is deleted) or declines it from
Admin dashboard → Users → Deletion requests.

This module only holds the rules and the storage calls. It imports nothing
from the route modules, so each of them can use it without a circular import.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any, Dict, Optional
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
COLLECTION = "account_deletion_requests"
REASON_MIN_LENGTH = 10
REASON_MAX_LENGTH = 500

PENDING = "pending"
APPROVED = "approved"
DECLINED = "declined"
WITHDRAWN = "withdrawn"
STATUSES = (PENDING, APPROVED, DECLINED, WITHDRAWN)

#: Roles that can register from the public registration page, with the name the admin sees.
ROLE_LABELS: Dict[str, str] = {
    "player": "Player", "club": "Club", "scout": "Scout", "agent": "Agent",
    "dco": "Data Collection Officer", "supervisor": "Supervisor",
}
ELIGIBLE_ROLES = frozenset(ROLE_LABELS)
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def is_eligible(role: Any) -> bool:
    """Whether an account of this role may ask for its own deletion."""
    return str(role or "").strip().lower() in ELIGIBLE_ROLES


def require_eligible(role: Any) -> str:
    """The role in its stored form, or a 403 for staff accounts and unknown roles."""
    value = str(role or "").strip().lower()
    if value not in ELIGIBLE_ROLES:
        raise DeletionRequestError(
            "Staff accounts cannot be deleted from the dashboard. Please ask an administrator.", 403)
    return value


class DeletionRequestError(Exception):
    """A rule was broken; ``status_code`` is the HTTP status the route should return."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def clean_reason(reason: Any) -> str:
    """Return the trimmed reason, or raise when it is too short to be deliberate."""
    text = " ".join(str(reason or "").split())
    if len(text) < REASON_MIN_LENGTH:
        raise DeletionRequestError(
            f"Please tell us why you want to delete your account (at least {REASON_MIN_LENGTH} characters)."
        )
    return text[:REASON_MAX_LENGTH]


def decision_error(request_doc: Optional[dict], action: str, note: str = "") -> Optional[str]:
    """Why an administrator may not take ``action`` ('approve' | 'decline') on a request, or None."""
    if not request_doc:
        return "Deletion request not found."
    if action not in ("approve", "decline"):
        return f"Unknown action: {action}"
    status = str(request_doc.get("status") or "").lower()
    if status != PENDING:
        return f"This request has already been {status or 'closed'}."
    if action == "decline" and not str(note or "").strip():
        return "A reason is required when declining a deletion request."
    return None


def public_state(doc: Optional[dict]) -> Dict[str, Any]:
    """What the account owner may see about their latest request."""
    if not doc:
        return {"request": None}

    def _iso(value: Any) -> Any:
        return value.isoformat() if hasattr(value, "isoformat") else value

    return {"request": {
        "request_id":   doc.get("request_id", ""),
        "status":       doc.get("status", ""),
        "reason":       doc.get("reason", ""),
        "requested_at": _iso(doc.get("requested_at")),
        "decided_at":   _iso(doc.get("decided_at")),
        "admin_note":   doc.get("admin_note", ""),
    }}


async def latest_request(database, user_id: str) -> Optional[dict]:
    if database is None or not user_id:
        return None
    docs = await database[COLLECTION].find({"user_id": str(user_id)}).sort("requested_at", -1).limit(1).to_list(1)
    return docs[0] if docs else None


async def submit_request(database, notifications_collection, *, user_id: str, user_type: str,
                         name: str, email: str, reason: Any, now: datetime) -> dict:
    """Store a pending request and tell the administrators. One pending request per account."""
    if database is None:
        raise DeletionRequestError("Service unavailable. Please try again shortly.", 503)
    text = clean_reason(reason)
    col = database[COLLECTION]
    if await col.find_one({"user_id": str(user_id), "status": PENDING}):
        raise DeletionRequestError("You already have a deletion request waiting for an administrator.", 409)

    role_label = ROLE_LABELS.get(str(user_type or "").lower(), "User")
    doc = {
        "request_id":   "DEL-" + secrets.token_hex(5).upper(),
        "user_id":      str(user_id),
        "user_type":    user_type,
        "user_name":    name or str(user_id),
        "user_email":   email or "",
        "reason":       text,
        "status":       PENDING,
        "requested_at": now,
        "updated_at":   now,
    }
    await col.insert_one(doc)

    if notifications_collection is not None:
        try:
            await notifications_collection.insert_one({
                "user_type":  "admin",
                "type":       "account_deletion_request",
                "title":      "Account Deletion Request",
                "message":    f"{role_label} {doc['user_name']} ({user_id}) has asked for their account to be deleted. Reason: {text}",
                "extra_data": {"request_id": doc["request_id"], "user_id": str(user_id), "user_type": user_type,
                               "user_name": doc["user_name"], "reason": text, "requested_at": now.isoformat()},
                "action_url": "/admin-dashboard?page=deletions",
                "read":       False,
                "isRead":     False,
                "created_at": now,
                "createdAt":  now,
            })
        except Exception:
            pass  # the request itself is stored; the admin queue reads the collection
    return doc


async def withdraw_request(database, user_id: str, now: datetime) -> dict:
    """The account owner changes their mind before an administrator decides."""
    if database is None:
        raise DeletionRequestError("Service unavailable. Please try again shortly.", 503)
    col = database[COLLECTION]
    doc = await col.find_one({"user_id": str(user_id), "status": PENDING})
    if not doc:
        raise DeletionRequestError("You have no deletion request waiting.", 404)
    await col.update_one({"_id": doc["_id"], "status": PENDING},
                         {"$set": {"status": WITHDRAWN, "decided_at": now, "updated_at": now}})
    doc.update({"status": WITHDRAWN, "decided_at": now})
    return doc


def user_flags(doc: dict) -> Dict[str, Any]:
    """Fields mirrored on the account record while a request is pending."""
    return {"deletion_requested": True, "deletion_requested_at": doc["requested_at"],
            "deletion_reason": doc["reason"], "deletion_request_id": doc["request_id"]}


CLEAR_USER_FLAGS = {"deletion_requested": "", "deletion_requested_at": "", "deletion_reason": "", "deletion_request_id": "",
                    # written by the earlier player-only "deactivation" request
                    "deactivation_requested": "", "deactivation_requested_at": "", "deactivation_reason": ""}
# SECTION END: HELPERS

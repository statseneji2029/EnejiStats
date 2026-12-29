"""Passwords, access tokens and the request dependencies that identify the signed-in account."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from datetime import timedelta
from typing import Any, Dict, Optional

import bcrypt
import jwt
from bson import ObjectId
from fastapi import HTTPException, Request

from core.config import ACCESS_TOKEN_EXPIRE_HOURS, ALGORITHM, SECRET_KEY
from core.roles import normalize_role, role_collection, ROLE_COLLECTION_MAP, USER_COLLECTIONS
from core.serialization import MongoSerializer
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def create_access_token(
    data: dict,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """
    Create a JWT access token.

    Expected payload keys include:
        - sub
        - user_id
        - unique_id
        - user_type
        - role

    Supported user types:
        - player
        - club
        - scout
        - dco
        - agent
        - supervisor
        - admin
        - communication_officer
        - customer_care
        - content_manager
        - sub_admin
    """

    to_encode = data.copy()

    # One canonical authorization claim. role/user_type are mirrored aliases.
    raw_role = to_encode.get("role") or to_encode.get("user_type")
    canonical_role = normalize_role(raw_role)
    to_encode["role"] = canonical_role
    to_encode["user_type"] = canonical_role
    if "user_id" not in to_encode and "unique_id" in to_encode:
        to_encode["user_id"] = to_encode["unique_id"]
    if "unique_id" not in to_encode and "user_id" in to_encode:
        to_encode["unique_id"] = to_encode["user_id"]
    if "sub" not in to_encode:
        raise ValueError("JWT payload requires 'sub'")

    expire = (
        MongoSerializer.now_utc()
        + (
            expires_delta
            or timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
        )
    )

    to_encode.update({"exp": expire})

    return jwt.encode(
        to_encode,
        SECRET_KEY,
        algorithm=ALGORITHM,
    )


def verify_token(token: str) -> Optional[dict]:
    """
    Verify and decode a JWT access token.

    Returns:
        Payload dictionary if valid.
        None if invalid or expired.
    """

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
        )

        # Validate minimum required claims
        required_fields = {
            "sub",
            "user_type",
            "role",
        }

        if not required_fields.issubset(payload.keys()):
            return None

        role = normalize_role(payload.get("role"))
        user_type = normalize_role(payload.get("user_type"))
        if role != user_type:
            return None
        payload["role"] = role
        payload["user_type"] = role
        if "user_id" not in payload and "unique_id" in payload:
            payload["user_id"] = payload["unique_id"]
        if "unique_id" not in payload and "user_id" in payload:
            payload["unique_id"] = payload["user_id"]
        return payload

    except jwt.ExpiredSignatureError:
        return None

    except (jwt.PyJWTError, ValueError, TypeError):
        return None


def hash_password(password: str) -> str:
    """
    Hash a password using bcrypt.
    """

    return bcrypt.hashpw(
        password.encode("utf-8"),
        bcrypt.gensalt(),
    ).decode("utf-8")


def verify_password(
    plain_password: str,
    hashed_password: str,
) -> bool:
    """
    Verify a plaintext password against its bcrypt hash.
    """

    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8")
            if isinstance(hashed_password, str)
            else hashed_password,
        )

    except Exception:
        return False


def normalize_email(email: str) -> str:
    """Return the canonical storage/login representation for an email address."""
    return str(email or "").strip().lower()


def build_user_access_token(user: Dict[str, Any], expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT from a normalized role document using the canonical claim contract."""
    role = normalize_role(user.get("role") or user.get("user_type"))
    id_field = ROLE_COLLECTION_MAP[role][1]
    canonical_id = user.get(id_field) or user.get("user_id") or user.get("unique_id")
    if not canonical_id:
        raise ValueError(f"User document has no canonical ID for role {role}")
    mongo_sub = user.get("_id")
    if not mongo_sub:
        raise ValueError("User document has no MongoDB _id")
    return create_access_token({
        "sub": str(mongo_sub),
        "user_id": str(canonical_id),
        "unique_id": str(canonical_id),
        "role": role,
        "user_type": role,
    }, expires_delta=expires_delta)


async def _find_user_doc(user_type: str, unique_id: str) -> Optional[dict]:
    """
    Find any supported user by its human-readable ID,
    alternative IDs, or MongoDB ObjectId.

    Supported:
        - player
        - club
        - scout
        - dco
        - agent
    """

    user_type = normalize_role(user_type)

    config = USER_COLLECTIONS.get(user_type)

    if config is None:
        raise ValueError(f"Unsupported user type: {user_type}")

    collection = config["collection"]
    id_field = config["id_field"]

    # Primary ID lookup
    doc = await collection.find_one({id_field: unique_id})
    if doc:
        return doc

    # Alternative ID lookups
    for field in config.get("alt_fields", []):
        doc = await collection.find_one({field: unique_id})
        if doc:
            return doc

    # MongoDB ObjectId lookup
    if len(str(unique_id)) == 24:
        try:
            doc = await collection.find_one(
                {"_id": ObjectId(unique_id)}
            )
            if doc:
                return doc
        except Exception:
            pass

    return None


def _user_auth_check(
    current_user: dict,
    target_user_id: str,
    user_type: str,
    allow_supervisor: bool = True,
) -> bool:
    """
    Authorization helper.

    Admin:
        Full access.

    Supervisor:
        Full access (optional).

    Others:
        May only access their own document.
    """

    role = current_user.get("role", "").lower()

    if role == "admin":
        return True

    if role == "supervisor" and allow_supervisor:
        return True

    config = USER_COLLECTIONS.get(user_type.lower())

    if config is None:
        return False

    possible_ids = [
        current_user.get(config["id_field"]),
        current_user.get("user_id"),
        current_user.get("id"),
    ]

    for uid in possible_ids:
        if uid and str(uid) == str(target_user_id):
            return True

    return False


async def get_current_user(request: Request) -> dict:
    """Resolve the authenticated user through the canonical role registry."""
    token = request.cookies.get("auth_token")
    if not token:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    payload = verify_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid token")

    role = normalize_role(payload.get("role"))
    user_ref = payload.get("sub")
    canonical_id = payload.get("user_id") or payload.get("unique_id")
    if not user_ref and not canonical_id:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    col = role_collection(role)
    user = None
    if user_ref and len(str(user_ref)) == 24:
        try:
            user = await col.find_one({"_id": ObjectId(str(user_ref))})
        except Exception:
            user = None
    if not user and canonical_id:
        _, id_field = ROLE_COLLECTION_MAP[role]
        user = await col.find_one({id_field: canonical_id})
        if not user:
            user = await col.find_one({"user_id": canonical_id})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="Account is inactive")

    normalized = MongoSerializer.serialize_document(user)
    normalized.setdefault("role", role)
    normalized.setdefault("user_type", role)
    normalized.setdefault("user_id", normalized.get(ROLE_COLLECTION_MAP[role][1]))
    normalized.setdefault("unique_id", normalized.get(ROLE_COLLECTION_MAP[role][1]))
    normalized["role"] = role
    normalized["user_type"] = role
    return normalized


async def get_optional_current_user(request: Request) -> Optional[dict]:
    """Return the authenticated user or ``None`` — never raises 401.

    Use in page routes that redirect authenticated users but should still
    render for unauthenticated visitors.
    """
    try:
        return await get_current_user(request)
    except HTTPException:
        return None


async def get_admin_user(request: Request) -> dict:
    """Require role == 'admin'."""
    user = await get_current_user(request)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


async def get_scout_user(request: Request) -> dict:
    """Require role == 'scout'."""
    user = await get_current_user(request)
    if user.get("role") != "scout":
        raise HTTPException(status_code=403, detail="Scout access required")
    return user


async def get_agent_user(request: Request) -> dict:
    """Require role == 'agent'."""
    user = await get_current_user(request)
    if user.get("role") != "agent":
        raise HTTPException(status_code=403, detail="Agent access required")
    return user


async def get_dco_user(request: Request) -> dict:
    """Require role == 'dco'."""
    user = await get_current_user(request)
    if user.get("role") != "dco":
        raise HTTPException(status_code=403, detail="dco access required")
    return user


async def get_co_user(request: Request) -> dict:
    """Require role == 'communication_officer'."""
    user = await get_current_user(request)
    if user.get("role") != "communication_officer":
        raise HTTPException(status_code=403, detail="Communications Officer access required")
    return user


async def get_cc_user(request: Request) -> dict:
    """Require role in ('customer_care', 'cc', 'cc_agent')."""
    user = await get_current_user(request)
    if user.get("role") not in ("customer_care", "cc", "cc_agent"):
        raise HTTPException(status_code=403, detail="Customer Care access required")
    return user
# SECTION END: HELPERS

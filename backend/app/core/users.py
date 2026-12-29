"""Account lookup and creation helpers shared by registration, seeding and the admin tools."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from typing import Any, Dict, Optional

from bson import ObjectId

from core.database import players_collection, users_collection
from core.identifiers import generate_user_id
from core.roles import normalize_role, role_collection, ROLE_COLLECTION_MAP, ROLE_REGISTRY
from core.security import hash_password, normalize_email
from core.serialization import MongoSerializer
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
async def find_player_by_uid(uid: str) -> Optional[dict]:
    """Look up a player document by user_id, player_id, or _id (ObjectId)."""
    player = await players_collection.find_one(
        {"$or": [{"user_id": uid}, {"player_id": uid}]}
    )
    if not player and len(uid) == 24:
        try:
            player = await players_collection.find_one({"_id": ObjectId(uid)})
        except Exception:
            pass
    return player


async def create_platform_user(
    *,
    role: str,
    email: str,
    password: str,
    first_name: str = "",
    last_name: str = "",
    middle_name: str = "",
    player_level: str = "",
    user_id: Optional[str] = None,
    extra_fields: Optional[Dict[str, Any]] = None,
    create_general_account: bool = True,
) -> Dict[str, Any]:
    """Create a platform identity using the canonical role/ID contract.

    All public registration, administrative creation, staff onboarding and seed
    code should converge on this service. It intentionally generates the public
    role ID before insertion and uses the atomic counters collection.
    """
    canonical_role = normalize_role(role)
    normalized_email = normalize_email(email)
    if not normalized_email:
        raise ValueError("Email is required")
    if not password:
        raise ValueError("Password is required")

    collection = role_collection(canonical_role)
    _, id_field = ROLE_COLLECTION_MAP[canonical_role]
    existing = await collection.find_one({"email": normalized_email})
    if existing:
        raise ValueError("A user with this email already exists")
    if create_general_account:
        existing_general = await users_collection.find_one({"email": normalized_email})
        if existing_general:
            raise ValueError("A user with this email already exists")

    canonical_id = user_id or await generate_user_id(canonical_role, player_level)
    now = MongoSerializer.now_utc()
    document: Dict[str, Any] = {
        "user_id": canonical_id,
        id_field: canonical_id,
        "unique_id": canonical_id,
        "role": canonical_role,
        "user_type": canonical_role,
        "email": normalized_email,
        "password_hash": hash_password(password),
        "firstName": (first_name or "").strip(),
        "middleName": (middle_name or "").strip(),
        "lastName": (last_name or "").strip(),
        "is_active": True,
        "email_verified": False,
        "created_at": now,
        "updated_at": now,
    }
    if extra_fields:
        for key, value in extra_fields.items():
            if key not in {"_id", "password", "password_hash", "role", "user_type", id_field, "user_id", "unique_id"}:
                document[key] = value

    result = await collection.insert_one(document)
    document["_id"] = result.inserted_id

    if create_general_account:
        try:
            await users_collection.insert_one({
                "user_id": canonical_id,
                "unique_id": canonical_id,
                "role": canonical_role,
                "user_type": canonical_role,
                "email": normalized_email,
                "is_active": True,
                "email_verified": False,
                "role_collection": ROLE_REGISTRY[canonical_role]["collection_name"],
                "role_id_field": id_field,
                "created_at": now,
                "updated_at": now,
            })
        except Exception:
            # Do not leave a role document without its corresponding general account.
            await collection.delete_one({"_id": result.inserted_id})
            raise

    return MongoSerializer.serialize_document(document)
# SECTION END: HELPERS

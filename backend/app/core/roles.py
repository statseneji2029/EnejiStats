"""Canonical role, identifier and permission registry (single source of truth for every account type)."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from typing import Any, Dict

from core import database as _database_registry
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
ROLE_REGISTRY: Dict[str, Dict[str, Any]] = {
    # Core platform identities. This registry is the single source of truth for
    # role names, collections, public IDs, permissions and eligibility rules.
    "player": {"collection_name": "players_collection", "id_field": "player_id", "id_prefix": None, "token_eligible": True, "subscription_eligible": True},
    "club": {"collection_name": "clubs_collection", "id_field": "club_id", "id_prefix": None, "token_eligible": True, "subscription_eligible": True},
    "scout": {"collection_name": "scouts_collection", "id_field": "scout_id", "id_prefix": "SCT-ES", "token_eligible": True, "subscription_eligible": True},
    "dco": {"collection_name": "dco_collection", "id_field": "dco_id", "id_prefix": "DCO-ES", "token_eligible": True, "subscription_eligible": True},
    "agent": {"collection_name": "agents_collection", "id_field": "agent_id", "id_prefix": "AGT-ES", "token_eligible": True, "subscription_eligible": True},
    "supervisor": {"collection_name": "supervisors_collection", "id_field": "supervisor_id", "id_prefix": "SVR-ES", "token_eligible": False, "subscription_eligible": False},
    "communication_officer": {"collection_name": "communication_officers_collection", "id_field": "co_id", "id_prefix": "ES-COM", "token_eligible": False, "subscription_eligible": False},
    "customer_care": {"collection_name": "customer_care_collection", "id_field": "cc_id", "id_prefix": "ES-CCA", "token_eligible": False, "subscription_eligible": False},
    "admin": {"collection_name": "admins_collection", "id_field": "admin_id", "id_prefix": "ADM", "token_eligible": False, "subscription_eligible": False},
    "content_manager": {"collection_name": "content_managers_collection", "id_field": "cm_id", "id_prefix": "CM-ES", "token_eligible": False, "subscription_eligible": False},
    "sub_admin": {"collection_name": "sub_admins_collection", "id_field": "sub_admin_id", "id_prefix": "SAD-ES", "token_eligible": False, "subscription_eligible": False},
}


CANONICAL_ROLES = frozenset(ROLE_REGISTRY)
TOKEN_ELIGIBLE_ROLES = frozenset(role for role, meta in ROLE_REGISTRY.items() if meta["token_eligible"])
SUBSCRIPTION_ELIGIBLE_ROLES = frozenset(role for role, meta in ROLE_REGISTRY.items() if meta["subscription_eligible"])
ROLE_COLLECTION_MAP: Dict[str, tuple[str, str]] = {
    role: (meta["collection_name"], meta["id_field"])
    for role, meta in ROLE_REGISTRY.items()
}


# Human-facing role metadata is deliberately centralized so dashboards/admin
# tooling cannot silently drift from the authentication contract.
ROLE_LABELS = {
    "player": "Player", "club": "Club", "scout": "Scout", "dco": "Data Collection Officer",
    "agent": "Agent", "supervisor": "Supervisor", "communication_officer": "Communications Officer",
    "customer_care": "Customer Care", "admin": "Admin", "content_manager": "Content Manager", "sub_admin": "Sub-Admin",
}


# Explicit permission matrix: Sub-Admin and Content Manager are not aliases of Admin.
ROLE_PERMISSIONS: Dict[str, frozenset[str]] = {
    "admin": frozenset({"users.read", "users.create", "users.update", "users.delete", "content.read", "content.create", "content.update", "content.publish", "dco.assign", "dco.review", "dco.approve", "payments.read", "payments.approve", "settings.read", "settings.update"}),
    "sub_admin": frozenset({"users.read", "users.create", "users.update", "content.read", "dco.assign", "dco.review", "payments.read", "settings.read"}),
    "content_manager": frozenset({"content.read", "content.create", "content.update", "content.publish"}),
    "dco": frozenset({"dco.review"}),
    "supervisor": frozenset({"dco.review", "dco.approve", "payments.read"}),
    "communication_officer": frozenset({"content.read", "content.create", "content.update"}),
    "customer_care": frozenset(),
    "player": frozenset(), "club": frozenset(), "scout": frozenset(), "agent": frozenset(),
}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def normalize_role(role: str) -> str:
    value = (role or "").strip().lower()
    aliases = {"comms_officer": "communication_officer", "co": "communication_officer", "cc": "customer_care", "cc_agent": "customer_care", "data_collection_officer": "dco"}
    value = aliases.get(value, value)
    if value not in CANONICAL_ROLES:
        raise ValueError(f"Unsupported user role: {role}")
    return value


def role_has_permission(role: str, permission: str) -> bool:
    return permission in ROLE_PERMISSIONS.get(normalize_role(role), frozenset())


def role_collection(role: str):
    canonical = normalize_role(role)
    collection_name, _ = ROLE_COLLECTION_MAP[canonical]
    return getattr(_database_registry, collection_name)


# Backward-compatible public registry expected by route modules.
USER_COLLECTIONS = {
    role: {"collection": role_collection(role), "id_field": meta["id_field"], "alt_fields": ["user_id"]}
    for role, meta in ROLE_REGISTRY.items()
}
# SECTION END: HELPERS

"""Reference numbers and public account identifiers (payment references, sequences, user IDs)."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import uuid

from pymongo import ReturnDocument

from core.database import counters_collection
from core.roles import normalize_role, ROLE_REGISTRY
from services.pricing_module import get_level_id_prefix
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _make_tx_ref(payment_type: str, role: str) -> str:
    """Generate a unique payment transaction reference.

    Format: ``ES-<TYPE>-<ROLE>-<10-HEX-UPPER>``
    """
    prefix     = "TKN" if payment_type == "TOKEN_PURCHASE" else "SUB"
    role_short = {"player": "PLY", "club": "CLB", "scout": "SCT", "agent": "AGT"}.get(role, "USR")
    return f"ES-{prefix}-{role_short}-{uuid.uuid4().hex[:10].upper()}"


def _make_stats_request_ref() -> str:
    """Return a unique stats-request reference.  Format: ``SR-<8-HEX>``."""
    return f"SR-{uuid.uuid4().hex[:8].upper()}"


def _make_club_token_topup_ref() -> str:
    """Return a unique club token top-up reference.  Format: ``CLUB-TKN-<8-HEX>``."""
    return f"CLUB-TKN-{uuid.uuid4().hex[:8].upper()}"


async def get_next_sequence(name: str) -> int:
    result = await counters_collection.find_one_and_update(
        {"_id": name},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return result["seq"]


async def generate_user_id(user_type: str, player_level: str = "") -> str:
    """
    Generate a unique Enejistats platform ID.

    Canonical staff IDs:
        Content Manager       -> CM-ES-00001
        Sub-Admin             -> SAD-ES-00001

    Player IDs:
        Professional       -> ES-PP-00001
        Semi-Professional  -> ES-SP-00001
        Academy            -> ES-AP-00001
        University         -> ES-UP-00001
        Other/Local        -> ES-OP-00001

    Club IDs:
        Professional       -> ES-PC-00001
        Semi-Professional  -> ES-SC-00001
        Academy            -> ES-AC-00001
        University         -> ES-UC-00001
        Other/Local        -> ES-OC-00001

    """

    user_type = normalize_role(user_type)

    ID_CONFIG = {
        "player": {"sequence": "player_id"},
        "club": {"sequence": "club_id"},
    }
    for _role, _meta in ROLE_REGISTRY.items():
        if _role in ID_CONFIG:
            continue
        ID_CONFIG[_role] = {
            "sequence": _meta["id_field"],
            "prefix": _meta["id_prefix"],
        }


    # normalize_role() already resolves all supported compatibility aliases.
    resolved_type = user_type
    config = ID_CONFIG[resolved_type]

    # Player IDs require level-specific prefixes
    if resolved_type == "player":
        sub_prefix = get_level_id_prefix("player", player_level or "other")
        sequence = await get_next_sequence(config["sequence"])
        return f"ES-{sub_prefix}-{sequence:05d}"

    # Club IDs require level-specific prefixes
    if resolved_type == "club":
        sub_prefix = get_level_id_prefix("club", player_level or "other")
        sequence = await get_next_sequence(config["sequence"])
        return f"ES-{sub_prefix}-{sequence:05d}"

    # All remaining user types
    sequence = await get_next_sequence(config["sequence"])
    return f"{config['prefix']}-{sequence:05d}"
# SECTION END: HELPERS

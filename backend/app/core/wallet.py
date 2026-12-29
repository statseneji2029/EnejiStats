"""Token wallet credit / debit entry points (delegating to services.pricing_module)."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from typing import Any, Dict

from services.pricing_module import (
    credit_tokens as _pricing_credit_tokens,
    deduct_tokens as _pricing_deduct_tokens,
)
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
async def credit_tokens(unique_id: str, user_type: str, amount: int, admin_id: str, reason: str) -> Dict[str, Any]:
    """Compatibility wrapper; wallet accounting is implemented in pricing_module."""
    return await _pricing_credit_tokens(unique_id, user_type, amount, admin_id, reason)


async def deduct_tokens(user_id: str, user_type: str, amount: int, admin_id: str, reason: str) -> Dict[str, Any]:
    """Compatibility wrapper; wallet accounting is implemented in pricing_module."""
    return await _pricing_deduct_tokens(user_id, user_type, amount, admin_id, reason)
# SECTION END: HELPERS

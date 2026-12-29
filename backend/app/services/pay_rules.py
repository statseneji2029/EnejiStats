"""
pay_rules.py
============
One place for what an approved piece of tracking work pays, used by both the DCO and the
Supervisor finance screens so the two can never disagree.

* The rates are the ones the admin saves under Settings › Pricing (``dco_rates`` and
  ``supervisor_rates``), read through the shared pricing service.
* Pay is per assignment: a submission covering three players pays three times.
* Money already requested or paid out is no longer "available", so it cannot be asked for twice.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

from typing import Any, Dict, List
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
# Set False to pay once per submission instead of once per player.
PAY_PER_PLAYER = True
# A payout in any of these states has taken its money out of the available balance.
COMMITTED_PAYOUTS = ("pending", "processing", "approved", "paid", "completed")
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _text(value: Any) -> str:
    return str(value or "").strip()


def is_club_work(row: dict) -> bool:
    kind = _text(row.get("entity_type")).lower()
    return kind == "club" or _text(row.get("tracking_type")).lower() == "club"


def level_key(value: Any) -> str:
    text = _text(value).lower().replace("-", "_").replace(" ", "_")
    if not text:
        return "other"
    if "semi" in text:
        return "semi_professional"
    if text.startswith("pro"):
        return "professional"
    for key in ("academy", "university", "local"):
        if key in text:
            return key
    return "local" if "grassroot" in text else "other"


def payable_levels(row: dict) -> List[str]:
    """The level of every payable unit in one submission ("club" for a whole-match record)."""
    if is_club_work(row):
        return ["club"]
    players = [p for p in row.get("players") or [] if isinstance(p, dict)]
    match = row.get("match") if isinstance(row.get("match"), dict) else {}
    fallback = row.get("player_level") or row.get("match_category") or match.get("match_category") \
        or match.get("player_level") or row.get("category")
    if not players or not PAY_PER_PLAYER:
        first = players[0] if players else {}
        return [level_key(first.get("player_level") or first.get("playerLevel") or fallback)]
    return [level_key(p.get("player_level") or p.get("playerLevel") or p.get("category") or fallback) for p in players]


def rate_table(pricing: Any, role: str, tier: Any) -> Dict[str, int]:
    """{level: naira} for one tier, from the admin's saved rates."""
    try:
        number = max(1, min(3, int(float(tier or 1))))
    except (TypeError, ValueError):
        number = 1
    from services import pricing_module
    defaults = pricing_module.DEFAULT_DCO_RATES if role == "dco" else pricing_module.DEFAULT_SUPERVISOR_RATES
    saved = getattr(pricing, "_dco_rates" if role == "dco" else "_supervisor_rates", None) or {}
    merged = {**defaults[f"tier{number}"], **(saved.get(f"tier{number}") or {})}
    return {level: int(value) for level, value in merged.items()}


def amount_for(row: dict, rates: Dict[str, int]) -> float:
    return float(sum(rates.get(level, rates.get("other", 0)) for level in payable_levels(row)))


def balance(earned: float, payouts: List[dict]) -> Dict[str, float]:
    """Totals for the finance cards from the work earned and the payout requests made."""
    requested = paid = 0.0
    for payout in payouts:
        status = _text(payout.get("status")).lower()
        if status not in COMMITTED_PAYOUTS:
            continue
        try:
            value = float(payout.get("amount") or 0)
        except (TypeError, ValueError):
            continue
        if status in ("pending", "processing"):
            requested += value
        else:
            paid += value
    return {
        "total_earned": round(earned, 2),
        "paid_amount": round(paid, 2),
        "requested_amount": round(requested, 2),
        "available_amount": round(max(0.0, earned - paid - requested), 2),
    }
# SECTION END: HELPERS

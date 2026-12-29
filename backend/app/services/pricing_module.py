# ==============================================================================
# SECTION START: pricing_module.py
# EnejiStats — Unified Pricing Module
# Extracted from main.py and extended with:
#   - Country/region-aware price multipliers
#   - Bulk price review helpers
#   - Regional pricing overrides stored in MongoDB
# ==============================================================================

from __future__ import annotations

import copy
import os
import math
import secrets
import json
import hmac
import hashlib
import httpx
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
# SECTION END: pricing_module.py

# ==============================================================================
# SECTION START: Location data — single source of truth
# ==============================================================================
from locations.location_module import COUNTRY_NAMES, validate_country_code
# SECTION END: Location data — single source of truth

# ==============================================================================
# SECTION START: 1. LEVEL NORMALISATION
# ==============================================================================

CANONICAL_LEVELS: List[str] = [
    "professional",
    "semi_professional",
    "academy",
    "university",
    "local",
    "other",
]

#: Every accepted alias → canonical key (case-insensitive after .lower())
LEVEL_ALIAS_MAP: Dict[str, str] = {
    # professional
    "professional":      "professional",
    # semi_professional
    "semi professional": "semi_professional",
    "semi-professional": "semi_professional",
    "semi_professional": "semi_professional",
    "semi-pro":          "semi_professional",
    "semi_pro":          "semi_professional",
    "semiprofessional":  "semi_professional",
    # academy
    "academy":           "academy",
    # university
    "university":        "university",
    # local  (amateur is treated as local)
    "local":             "local",
    "amateur":           "local",
    # other
    "other":             "other",
    "others":            "other",
}


def normalize_level(raw: str) -> str:
    """
    Normalise any accepted level alias to its canonical key.

    Args:
        raw: Raw level string from user input or database.

    Returns:
        Canonical level key (e.g. ``"semi_professional"``).

    Raises:
        ValueError: If the value cannot be mapped.
    """
    if not raw:
        raise ValueError("Level must not be empty.")
    key = raw.strip().lower()
    result = LEVEL_ALIAS_MAP.get(key)
    if result is None:
        raise ValueError(
            f"Unknown level '{raw}'. "
            f"Accepted values: {sorted(LEVEL_ALIAS_MAP.keys())}"
        )
    return result
# SECTION END: 1. LEVEL NORMALISATION


# ==============================================================================
# SECTION START: 2. PLAN KEY NORMALISATION (monthly | quarterly | annual — never six_month)
# ==============================================================================

def account_level(doc: Optional[Dict[str, Any]]) -> str:
    """The registered pricing level of a player or club record. Raises ValueError if none is usable."""
    for key in ("playing_category", "playingCategory", "player_category", "club_level",
                "club_category", "category", "level", "player_level"):
        value = str((doc or {}).get(key) or "").strip().lower()
        for candidate in (value, value.removesuffix(" teams")):
            if candidate in LEVEL_ALIAS_MAP:
                return LEVEL_ALIAS_MAP[candidate]
    raise ValueError("No playing level is set on this account. Update the profile before requesting stats.")


CANONICAL_PLAN_KEYS: List[str] = ["monthly", "quarterly", "annual"]

#: Monthly count per canonical plan key
PLAN_MONTHS: Dict[str, int] = {
    "monthly":   1,
    "quarterly": 3,
    "annual":   12,
}

#: Legacy / misspelled keys → canonical (migration only — never store these)
LEGACY_PLAN_ALIAS_MAP: Dict[str, str] = {
    "six_month": "quarterly",
    "6month":    "quarterly",
    "6-month":   "quarterly",
    "6 month":   "quarterly",
    "yearly":    "annual",
    "year":      "annual",
    "month":     "monthly",
}


def normalize_plan_key(raw: str) -> str:
    """
    Normalise any plan-key alias (including legacy) to canonical.

    Args:
        raw: Raw plan key (e.g. ``"six_month"``, ``"quarterly"``).

    Returns:
        Canonical plan key: ``"monthly"``, ``"quarterly"``, or ``"annual"``.

    Raises:
        ValueError: If the value cannot be mapped.
    """
    if not raw:
        raise ValueError("Plan key must not be empty.")
    key = raw.strip().lower()
    key = LEGACY_PLAN_ALIAS_MAP.get(key, key)
    if key not in PLAN_MONTHS:
        raise ValueError(
            f"Unknown plan key '{raw}'. "
            f"Accepted values: {CANONICAL_PLAN_KEYS}"
        )
    return key
# SECTION END: 2. PLAN KEY NORMALISATION (monthly | quarterly | annual — never six_month)


# ==============================================================================
# SECTION START: 3. ENVIRONMENT / PLATFORM CONSTANTS
# ==============================================================================

BANK_TRANSFER_DETAILS: Dict[str, str] = {
    "bank_name":      os.getenv("PLATFORM_BANK_NAME",      "First Bank of Nigeria"),
    "account_name":   os.getenv("PLATFORM_ACCOUNT_NAME",   "Enejistats Ltd"),
    "account_number": os.getenv("PLATFORM_ACCOUNT_NUMBER", "3078123456"),
}

# Category -> position codes. The catalogue lives in positions.py (one source for every picker).
from services.positions import POSITIONS_CONFIG  # noqa: E402  (re-exported: main.py and auth.py import it from here)

#: Display labels used by the frontend level picker
PLAYER_LEVELS_CONFIG: List[str] = [
    "Professional",
    "Semi-Professional",
    "Academy",
    "University",
    "Local",
    "Other",
]

PLAYER_ID_LEVEL_PREFIXES: Dict[str, str] = {"professional": "PP", "semi_professional": "SP", "academy": "AP", "university": "UP", "local": "OP", "other": "OP"}
CLUB_ID_LEVEL_PREFIXES: Dict[str, str] = {"professional": "PC", "semi_professional": "SC", "academy": "AC", "university": "UC", "local": "OC", "other": "OC"}

def get_level_id_prefix(role: str, level: str) -> str:
    role_key = str(role or "").strip().lower()
    canonical = normalize_level(level or "other")
    table = PLAYER_ID_LEVEL_PREFIXES if role_key == "player" else CLUB_ID_LEVEL_PREFIXES if role_key == "club" else None
    if table is None: raise ValueError(f"Unsupported level-specific ID role: {role_key}")
    return table[canonical]

# Tokens an officer pays to update a registered player's or club's bio and achievements, by level.
DCO_BIO_UPDATE_TOKEN_COSTS: Dict[str, Dict[str, float]] = {
    "player": {"professional": 1.0, "semi_professional": 1.0, "academy": 1.0, "university": 1.0, "local": 1.0, "other": 1.0},
    "club": {"professional": 1.0, "semi_professional": 1.0, "academy": 1.0, "university": 1.0, "local": 1.0, "other": 1.0},
}

# Registration charges are part of the central pricing catalogue.
DCO_REGISTRATION_TOKEN_COSTS: Dict[str, Dict[str, float]] = {
    "player": {"professional": 5.0, "semi_professional": 3.5, "academy": 3.0, "university": 2.0, "local": 2.0, "other": 2.0},
    "club": {"professional": 100.0, "semi_professional": 50.0, "academy": 50.0, "university": 100.0, "local": 20.0, "other": 20.0},
}
# SECTION END: 3. ENVIRONMENT / PLATFORM CONSTANTS


# ==============================================================================
# SECTION START: 4. TOKEN COSTS PER STATS-REQUEST ACTION
#     Keys must always be canonical level keys.
# ==============================================================================

#: Tokens consumed when requesting a *player's* stats (keyed by player level)
PLAYER_STATS_REQUEST_TOKENS: Dict[str, float] = {
    "professional":      3.5,
    "semi_professional": 2.5,
    "academy":           1.5,
    "university":        1.5,
    "local":             1.7,
    "other":             2.0,
}

#: Tokens consumed when requesting a *club's* stats (keyed by club level)
CLUB_STATS_REQUEST_TOKENS: Dict[str, float] = {
    "professional":      20.0,
    "semi_professional": 12.0,
    "academy":            8.0,
    "university":         6.0,
    "local":              5.0,
    "other":              5.0,
}

#: Flat per-action costs that do NOT depend on level
FLAT_TOKEN_COSTS: Dict[str, float] = {
    "club_match":    8.0,
    "heatmap_addon": 1.0,
}

#: Match request fees by club level (same keys as CANONICAL_LEVELS).
#: "send" is paid by the requesting club, "accept" by the receiving club.
MATCH_REQUEST_TOKEN_COSTS: Dict[str, Dict[str, int]] = {
    "send": {
        "professional":      7,
        "semi_professional": 4,
        "academy":           3,
        "university":        2,
        "local":             2,
        "other":             2,
    },
    "accept": {
        "professional":      4,
        "semi_professional": 2,
        "academy":           1,
        "university":        1,
        "local":             1,
        "other":             1,
    },
}
# SECTION END: 4. TOKEN COSTS PER STATS-REQUEST ACTION

# ==============================================================================
# SECTION START: 5. ROLE / LEVEL TOKEN COST TABLES
#     Integer token costs per canonical level key.
# ==============================================================================

#: Integer token cost per player level for a stats request
PLAYER_TOKEN_COSTS: Dict[str, int] = {
    "professional":      4,
    "semi_professional": 3,
    "academy":           2,
    "university":        2,
    "local":             2,
    "other":             2,
}

#: Integer token cost per club level for a stats request
CLUB_TOKEN_COSTS: Dict[str, int] = {
    "professional":      20,
    "semi_professional": 12,
    "academy":            8,
    "university":         6,
    "local":              5,
    "other":              5,
}

#: Flat token cost per scout action (level-independent)
SCOUT_TOKEN_COSTS: Dict[str, int] = {
    "default": 1,
    "other":   1,
}

#: Flat token cost per DCO action (level-independent)
DCO_TOKEN_COSTS: Dict[str, int] = {
    "default": 1,
    "other":   1,
}

#: Flat token cost per agent action (level-independent)
AGENT_TOKEN_COSTS: Dict[str, int] = {
    "default": 1,
    "other":   1,
}

#: Unified role → cost-table mapping (used by get_token_cost())
_ROLE_TOKEN_COSTS: Dict[str, Dict[str, int]] = {
    "player": PLAYER_TOKEN_COSTS,
    "club":   CLUB_TOKEN_COSTS,
    "scout":  SCOUT_TOKEN_COSTS,
    "dco":    DCO_TOKEN_COSTS,
    "agent":  AGENT_TOKEN_COSTS,
}


def get_token_cost(user_type: str, category: str) -> int:
    """
    Return the integer token cost for a given user type and level/category.

    For flat-rate roles (scout, dco, agent) the category is ignored and
    the default cost of 1 is returned.

    Level aliases are automatically normalised (e.g. ``"semi-pro"`` →
    ``"semi_professional"``).
    """
    user_type = user_type.lower().strip()
    category  = (category or "other").lower().strip()

    costs = _ROLE_TOKEN_COSTS.get(user_type)
    if costs is None:
        raise ValueError(
            f"Unsupported user type: '{user_type}'. "
            f"Valid types: {list(_ROLE_TOKEN_COSTS.keys())}"
        )

    result = costs.get(category)
    if result is not None:
        return result

    try:
        canonical = normalize_level(category)
        result = costs.get(canonical)
        if result is not None:
            return result
    except ValueError:
        pass

    return costs.get("other", costs.get("default", 1))
# SECTION END: 5. ROLE / LEVEL TOKEN COST TABLES


# ==============================================================================
# SECTION START: 6. TOKEN PACKAGES (role-aware, level-aware)
# ==============================================================================

#: Shared package tiers for roles without per-level differentiation.
_FLAT_ROLE_PACKAGES: List[Dict[str, Any]] = [
    {"tokens":  1, "price":  1_000, "bonus": None, "label": "Starter"},
    {"tokens":  3, "price":  3_000, "bonus": None, "label": "Basic"},
    {"tokens":  5, "price":  4_500, "bonus": None, "label": "Standard"},
    {"tokens": 10, "price":  9_000, "bonus": None, "label": "Pro"},
    {"tokens": 20, "price": 17_500, "bonus": None, "label": "Elite"},
    {"tokens": 50, "price": 45_000, "bonus": None, "label": "Champion"},
]

#: Shared package tiers for player/club roles (identical across all levels).
_LEVELLED_PACKAGES: List[Dict[str, Any]] = [
    {"tokens":  5, "price":  5_000, "bonus": None, "label": "Starter"},
    {"tokens": 10, "price":  9_500, "bonus": None, "label": "Basic"},
    {"tokens": 20, "price": 18_000, "bonus": None, "label": "Standard"},
    {"tokens": 50, "price": 45_000, "bonus": None, "label": "Pro"},
]

TOKEN_PACKAGES: Dict[str, Dict[str, List[Dict[str, Any]]]] = {
    "player": {level: _LEVELLED_PACKAGES for level in CANONICAL_LEVELS},
    "club":   {level: _LEVELLED_PACKAGES for level in CANONICAL_LEVELS},
    "scout":  {"default": _FLAT_ROLE_PACKAGES},
    "agent":  {"default": _FLAT_ROLE_PACKAGES},
    "dco":    {"default": _FLAT_ROLE_PACKAGES},
}
# SECTION END: 6. TOKEN PACKAGES (role-aware, level-aware)

# ==============================================================================
# SECTION START: 7. SUBSCRIPTION PRICES (source of truth per role / level / duration)
# ==============================================================================

DEFAULT_SUBSCRIPTION_PRICES: Dict[str, Any] = {
    "player": {
        "professional":      {"monthly": 1_500, "quarterly":  3_800, "annual": 12_000},
        "semi_professional": {"monthly": 1_500, "quarterly":  3_800, "annual": 12_000},
        "academy":           {"monthly":   500, "quarterly":  1_200, "annual":  4_000},
        "university":        {"monthly":   500, "quarterly":  1_200, "annual":  4_000},
        "local":             {"monthly":   800, "quarterly":  2_000, "annual":  6_500},
        "other":             {"monthly":   800, "quarterly":  2_000, "annual":  6_500},
    },
    "club": {
        "professional":      {"monthly": 10_000, "quarterly": 27_000, "annual": 100_000},
        "semi_professional": {"monthly":  5_000, "quarterly": 13_500, "annual":  48_000},
        "academy":           {"monthly":  3_000, "quarterly":  8_000, "annual":  30_000},
        "university":        {"monthly":  2_500, "quarterly":  6_750, "annual":  25_000},
        "local":             {"monthly":  2_000, "quarterly":  5_400, "annual":  20_000},
        "other":             {"monthly":  2_000, "quarterly":  5_400, "annual":  20_000},
    },
    "scout": {"monthly": 20_000, "quarterly":  58_500, "annual": 230_000},
    "agent": {"monthly":  5_000, "quarterly":  13_000, "annual":  55_000},
    "dco":   {"monthly":  3_000, "quarterly":   8_500, "annual":  34_000},
}


def _assert_price_invariants(prices: Dict[str, Any]) -> None:
    """Raise AssertionError if any quarterly >= 3×monthly or annual >= 12×monthly."""
    for role, role_data in prices.items():
        if role in ("player", "club"):
            for level, tiers in role_data.items():
                m, q, a = tiers["monthly"], tiers["quarterly"], tiers["annual"]
                assert q < 3 * m, (
                    f"{role}/{level}: quarterly {q:,} must be < 3×monthly ({3*m:,})"
                )
                assert a < 12 * m, (
                    f"{role}/{level}: annual {a:,} must be < 12×monthly ({12*m:,})"
                )
        else:
            m, q, a = role_data["monthly"], role_data["quarterly"], role_data["annual"]
            assert q < 3 * m, (
                f"{role}: quarterly {q:,} must be < 3×monthly ({3*m:,})"
            )
            assert a < 12 * m, (
                f"{role}: annual {a:,} must be < 12×monthly ({12*m:,})"
            )


_assert_price_invariants(DEFAULT_SUBSCRIPTION_PRICES)
# SECTION END: 7. SUBSCRIPTION PRICES (source of truth per role / level / duration)

# ==============================================================================
# SECTION START: 8. SUBSCRIPTION PLANS (served to frontend by /api/subscriptions/plans)
# ==============================================================================

DEFAULT_SUBSCRIPTION_PLANS: Dict[str, List[Dict[str, Any]]] = {
    "player": [
        {"key": "monthly",   "name": "Monthly",   "amount":  1_500, "months":  1, "discount": ""},
        {"key": "quarterly", "name": "Quarterly", "amount":  3_800, "months":  3, "discount": "Save ~16%", "popular": True},
        {"key": "annual",    "name": "Annual",    "amount": 12_000, "months": 12, "discount": "Save ~33%"},
    ],
    "club": [
        {"key": "monthly",   "name": "Monthly",   "amount":  10_000, "months":  1, "discount": ""},
        {"key": "quarterly", "name": "Quarterly", "amount":  27_000, "months":  3, "discount": "Save 10%", "popular": True},
        {"key": "annual",    "name": "Annual",    "amount": 100_000, "months": 12, "discount": "Save ~17%"},
    ],
    "agent": [
        {"key": "monthly",   "name": "Monthly",   "amount":  5_000, "months":  1, "discount": ""},
        {"key": "quarterly", "name": "Quarterly", "amount": 13_000, "months":  3, "discount": "Save ~13%", "popular": True},
        {"key": "annual",    "name": "Annual",    "amount": 55_000, "months": 12, "discount": "Save ~8%"},
    ],
    "scout": [
        {"key": "monthly",   "name": "Monthly",   "amount":  20_000, "months":  1, "discount": ""},
        {"key": "quarterly", "name": "Quarterly", "amount":  58_500, "months":  3, "discount": "Save ~2.5%", "popular": True},
        {"key": "annual",    "name": "Annual",    "amount": 230_000, "months": 12, "discount": "Save ~4%"},
    ],
    "dco": [
        {"key": "monthly",   "name": "Monthly",   "amount":  3_000, "months":  1, "discount": ""},
        {"key": "quarterly", "name": "Quarterly", "amount":  8_500, "months":  3, "discount": "Save ~6%", "popular": True},
        {"key": "annual",    "name": "Annual",    "amount": 34_000, "months": 12, "discount": "Save ~6%"},
    ],
}
# SECTION END: 8. SUBSCRIPTION PLANS (served to frontend by /api/subscriptions/plans)

# ==============================================================================
# SECTION START: 9. DCO / SUPERVISOR RATES (all canonical level keys + club)
# ==============================================================================

DEFAULT_DCO_RATES: Dict[str, Dict[str, int]] = {
    "tier1": {
        "professional":      700,
        "semi_professional": 500,
        "academy":           400,
        "university":        400,
        "local":             400,
        "other":             500,
        "club":            1_400,
    },
    "tier2": {
        "professional":    1_000,
        "semi_professional": 700,
        "academy":           600,
        "university":        600,
        "local":             600,
        "other":             700,
        "club":            2_000,
    },
    "tier3": {
        "professional":    1_400,
        "semi_professional": 1_000,
        "academy":           900,
        "university":        900,
        "local":             900,
        "other":           1_000,
        "club":            2_800,
    },
}

DEFAULT_SUPERVISOR_RATES: Dict[str, Dict[str, int]] = {
    "tier1": {
        "professional":      250,
        "semi_professional": 150,
        "academy":           120,
        "university":        120,
        "local":             120,
        "other":             120,
        "club":              600,
    },
    "tier2": {
        "professional":      400,
        "semi_professional": 250,
        "academy":           200,
        "university":        200,
        "local":             200,
        "other":             200,
        "club":            1_000,
    },
    "tier3": {
        "professional":      600,
        "semi_professional": 400,
        "academy":           300,
        "university":        300,
        "local":             300,
        "other":             300,
        "club":            1_500,
    },
}
# SECTION END: 9. DCO / SUPERVISOR RATES (all canonical level keys + club)

# ==============================================================================
# SECTION START: 10. ADMIN SETTINGS DEFAULTS
# ==============================================================================

DEFAULT_ADMIN_SETTINGS: Dict[str, Any] = {
    "token_packages":       TOKEN_PACKAGES,
    "token_costs": {
        "player_stats": PLAYER_STATS_REQUEST_TOKENS,
        "club_stats":   CLUB_STATS_REQUEST_TOKENS,
        "flat":         FLAT_TOKEN_COSTS,
        "match_request": MATCH_REQUEST_TOKEN_COSTS,
        "role_costs": {
            "scout": SCOUT_TOKEN_COSTS,
            "dco": DCO_TOKEN_COSTS,
            "agent": AGENT_TOKEN_COSTS,
        },
    },
    "registration_costs": DCO_REGISTRATION_TOKEN_COSTS,
    "bio_update_costs": DCO_BIO_UPDATE_TOKEN_COSTS,
    "subscription_pricing": DEFAULT_SUBSCRIPTION_PRICES,
    "dco_rates":            DEFAULT_DCO_RATES,
    "supervisor_rates":     DEFAULT_SUPERVISOR_RATES,
    "bank_transfer": {
        "bank_name":      "",
        "account_number": "",
        "account_name":   "",
    },
    "flutterwave": {
        "public_key":   "",
        "secret_key":   "",
        "webhook_hash": "",
    },
    "opay": {
        "merchant_id": "",
        "public_key": "",
        "secret_key": "",
        "environment": "sandbox",
        "enabled": False,
        "pay_method": "",
        "webhook_url": "",
    },
    "platform_fee_percent": 0.0,
}
# SECTION END: 10. ADMIN SETTINGS DEFAULTS

# ==============================================================================
# SECTION START: 11. COUNTRY / REGION PRICING
# ==============================================================================

DEFAULT_COUNTRY_MULTIPLIERS: Dict[str, float] = {
    # ── West Africa (baseline = Nigeria) ─────────────────────────────────────
    "NG": 1.00,   # Nigeria — baseline
    "GH": 1.10,   # Ghana
    "SN": 1.05,   # Senegal
    "CI": 1.05,   # Côte d'Ivoire
    "BJ": 0.90,   # Benin
    "TG": 0.90,   # Togo
    "ML": 0.85,   # Mali
    "BF": 0.85,   # Burkina Faso
    "GN": 0.85,   # Guinea
    "GW": 0.80,   # Guinea-Bissau
    "SL": 0.80,   # Sierra Leone
    "LR": 0.80,   # Liberia
    "GM": 0.80,   # Gambia
    "MR": 0.80,   # Mauritania
    "NE": 0.80,   # Niger
    "CV": 0.90,   # Cabo Verde
    # ── East Africa ──────────────────────────────────────────────────────────
    "KE": 1.10,   # Kenya
    "TZ": 0.95,   # Tanzania
    "UG": 0.90,   # Uganda
    "RW": 0.90,   # Rwanda
    "ET": 0.80,   # Ethiopia
    "SS": 0.80,   # South Sudan
    "SD": 0.80,   # Sudan
    "DJ": 0.85,   # Djibouti
    "ER": 0.80,   # Eritrea
    "SO": 0.80,   # Somalia
    # ── Central Africa ───────────────────────────────────────────────────────
    "CM": 1.00,   # Cameroon
    "CD": 0.85,   # DR Congo
    "CG": 0.90,   # Congo
    "GA": 1.20,   # Gabon
    "GQ": 1.10,   # Equatorial Guinea
    "CF": 0.75,   # Central African Republic
    "TD": 0.80,   # Chad
    "BI": 0.75,   # Burundi
    # ── Southern Africa ──────────────────────────────────────────────────────
    "ZA": 1.40,   # South Africa
    "BW": 1.20,   # Botswana
    "NA": 1.15,   # Namibia
    "ZM": 0.95,   # Zambia
    "ZW": 0.90,   # Zimbabwe
    "MZ": 0.85,   # Mozambique
    "MW": 0.80,   # Malawi
    "MG": 0.80,   # Madagascar
    "MU": 1.30,   # Mauritius
    "SZ": 0.90,   # Eswatini
    # ── North Africa ─────────────────────────────────────────────────────────
    "EG": 1.00,   # Egypt
    "MA": 1.10,   # Morocco
    "TN": 1.10,   # Tunisia
    "DZ": 1.05,   # Algeria
    "LY": 1.00,   # Libya
    # ── Middle East ──────────────────────────────────────────────────────────
    "SA": 2.50,   # Saudi Arabia
    "AE": 2.50,   # UAE
    "QA": 2.50,   # Qatar
    "KW": 2.30,   # Kuwait
    "BH": 2.20,   # Bahrain
    "JO": 1.50,   # Jordan
    "LB": 1.30,   # Lebanon
    "IQ": 1.10,   # Iraq
    "YE": 0.90,   # Yemen
    # ── Europe ───────────────────────────────────────────────────────────────
    "GB": 3.00,   # United Kingdom
    "DE": 3.00,   # Germany
    "FR": 3.00,   # France
    "IT": 2.80,   # Italy
    "ES": 2.80,   # Spain
    "NL": 3.00,   # Netherlands
    "PT": 2.50,   # Portugal
    "BE": 3.00,   # Belgium
    "CH": 3.50,   # Switzerland
    "AT": 3.00,   # Austria
    "SE": 3.20,   # Sweden
    "NO": 3.50,   # Norway
    "DK": 3.20,   # Denmark
    "FI": 3.00,   # Finland
    "IE": 3.00,   # Ireland
    "GR": 2.30,   # Greece
    "PL": 2.00,   # Poland
    "CZ": 2.00,   # Czechia
    "HU": 1.80,   # Hungary
    "UA": 1.20,   # Ukraine
    "RS": 1.50,   # Serbia
    "HR": 1.80,   # Croatia
    "BA": 1.50,   # Bosnia
    # ── Americas ─────────────────────────────────────────────────────────────
    "US": 3.00,   # United States
    "CA": 2.80,   # Canada
    "BR": 1.80,   # Brazil
    "MX": 1.60,   # Mexico
    "AR": 1.40,   # Argentina
    "CO": 1.30,   # Colombia
    "CL": 1.50,   # Chile
    "VE": 0.90,   # Venezuela
    "UY": 1.50,   # Uruguay
    "JM": 1.30,   # Jamaica
    # ── Asia-Pacific ─────────────────────────────────────────────────────────
    "AU": 2.80,   # Australia
    "NZ": 2.80,   # New Zealand
    "JP": 2.80,   # Japan
    "KR": 2.50,   # South Korea
    "CN": 2.20,   # China
    "IN": 1.20,   # India
    "SG": 2.80,   # Singapore
    "MY": 1.60,   # Malaysia
    "TH": 1.40,   # Thailand
    "ID": 1.20,   # Indonesia
    "PK": 0.90,   # Pakistan
    "BD": 0.85,   # Bangladesh
    "VN": 1.10,   # Vietnam
    # ── Default for unlisted countries ────────────────────────────────────────
    "OTHER": 1.00,
}

#: Named region groups — admin can set one multiplier for an entire group.
REGION_GROUPS: Dict[str, List[str]] = {
    "West Africa":     ["NG", "GH", "SN", "CI", "BJ", "TG", "ML", "BF", "GN", "GW", "SL", "LR", "GM", "MR", "NE", "CV"],
    "East Africa":     ["KE", "TZ", "UG", "RW", "ET", "SS", "SD", "DJ", "ER", "SO"],
    "Central Africa":  ["CM", "CD", "CG", "GA", "GQ", "CF", "TD", "BI"],
    "Southern Africa": ["ZA", "BW", "NA", "ZM", "ZW", "MZ", "MW", "MG", "MU", "SZ"],
    "North Africa":    ["EG", "MA", "TN", "DZ", "LY"],
    "Middle East":     ["SA", "AE", "QA", "KW", "BH", "JO", "LB", "IQ", "YE"],
    "Europe":          ["GB", "DE", "FR", "IT", "ES", "NL", "PT", "BE", "CH", "AT", "SE", "NO", "DK", "FI", "IE", "GR", "PL", "CZ", "HU", "UA", "RS", "HR", "BA"],
    "North America":   ["US", "CA", "MX"],
    "South America":   ["BR", "AR", "CO", "CL", "VE", "UY", "JM"],
    "Asia-Pacific":    ["AU", "NZ", "JP", "KR", "CN", "IN", "SG", "MY", "TH", "ID", "PK", "BD", "VN"],
}

# COUNTRY_CODE_TO_NAME is sourced from location_module (single source of truth)
COUNTRY_CODE_TO_NAME: Dict[str, str] = COUNTRY_NAMES


def get_country_multiplier(
    country_code: str,
    overrides: Optional[Dict[str, float]] = None,
) -> float:
    """
    Return the price multiplier for a given ISO country code.

    Args:
        country_code: ISO-3166-1 alpha-2 code (e.g. ``"NG"``, ``"ZA"``).
        overrides:    Runtime overrides loaded from MongoDB (takes precedence).

    Returns:
        Float multiplier (1.0 = Nigeria baseline).
    """
    code = (country_code or "OTHER").upper().strip()
    if overrides and code in overrides:
        return float(overrides[code])
    return DEFAULT_COUNTRY_MULTIPLIERS.get(code, DEFAULT_COUNTRY_MULTIPLIERS.get("OTHER", 1.0))


def apply_country_multiplier(base_price: int, multiplier: float) -> int:
    """Apply localization multiplier and round to the nearest NGN 50 (legacy policy)."""
    raw = float(base_price) * float(multiplier)
    if not math.isfinite(raw) or raw < 0:
        raise ValueError("Price and multiplier must produce a finite non-negative amount")
    return int(round(raw / 50) * 50)


def calculate_bulk_adjusted_price(base_price: int, multiplier: float) -> int:
    """Adjust an administrator-selected base price without country rounding."""
    raw = float(base_price) * float(multiplier)
    if not math.isfinite(raw) or raw < 0:
        raise ValueError("Price and multiplier must produce a finite non-negative amount")
    return int(round(raw))


def get_country_adjusted_price(
    base_price: int,
    country_code: str,
    overrides: Optional[Dict[str, float]] = None,
) -> int:
    """Apply country multiplier to a base price and return rounded integer."""
    m = get_country_multiplier(country_code, overrides)
    return apply_country_multiplier(base_price, m)
# SECTION END: 11. COUNTRY / REGION PRICING


# ==============================================================================
# SECTION START: 12. PRICING SERVICE
# ==============================================================================

class PricingService:
    """
    Central pricing service — the ONLY place that resolves prices.

    Lifecycle
    ---------
    A module-level singleton ``pricing_service`` is created at import time
    using Python defaults.  On application startup, reload it from MongoDB:

        doc = await db["admin_settings"].find_one({"key": "platform"})
        pricing_service = PricingService.from_db_settings(doc or {})

    When an admin updates settings, call ``PricingService.from_db_settings``
    again and replace the singleton.
    """

    def __init__(self, settings: Optional[Dict[str, Any]] = None) -> None:
        s = copy.deepcopy(settings or {})
        self._token_costs: Dict[str, Any] = copy.deepcopy(s.get("token_costs") or DEFAULT_ADMIN_SETTINGS["token_costs"])
        self._registration_costs: Dict[str, Any] = copy.deepcopy(s.get("registration_costs") or DCO_REGISTRATION_TOKEN_COSTS)
        # Saved values win level by level; a level the admin never set keeps the default.
        self._bio_update_costs: Dict[str, Dict[str, float]] = copy.deepcopy(DCO_BIO_UPDATE_TOKEN_COSTS)
        for _role, _levels in (s.get("bio_update_costs") or {}).items():
            if _role in self._bio_update_costs and isinstance(_levels, dict):
                self._bio_update_costs[_role].update({k: float(v) for k, v in _levels.items() if k in self._bio_update_costs[_role]})
        self._subscription_pricing: Dict[str, Any] = (
            copy.deepcopy(s.get("subscription_pricing") or DEFAULT_SUBSCRIPTION_PRICES)
        )
        self._token_packages: Dict[str, Dict[str, List[Dict[str, Any]]]] = (
            copy.deepcopy(s.get("token_packages") or TOKEN_PACKAGES)
        )
        self._dco_rates: Dict[str, Any] = (
            copy.deepcopy(s.get("dco_rates") or DEFAULT_DCO_RATES)
        )
        self._supervisor_rates: Dict[str, Any] = (
            copy.deepcopy(s.get("supervisor_rates") or DEFAULT_SUPERVISOR_RATES)
        )
        self._country_multipliers: Dict[str, float] = (
            copy.deepcopy(s.get("country_multipliers") or {})
        )
        self._subscription_plans: Dict[str, List[Dict[str, Any]]] = (
            DEFAULT_SUBSCRIPTION_PLANS
        )

    # -- Normalisation helpers -------------------------------------------------

    @staticmethod
    def normalize_level(raw: str) -> str:
        return normalize_level(raw)

    @staticmethod
    def normalize_plan_key(raw: str) -> str:
        return normalize_plan_key(raw)

    # -- Subscription ---------------------------------------------------------

    def get_subscription_price(
        self,
        role: str,
        level: Optional[str],
        plan_key: str,
        country_code: Optional[str] = None,
    ) -> int:
        """
        Return the subscription price (₦, integer) for a role, level, plan
        duration, and optional country.
        """
        role     = role.lower().strip()
        plan_key = self.normalize_plan_key(plan_key)

        pricing = self._subscription_pricing.get(role)
        if pricing is None:
            raise ValueError(
                f"No subscription pricing for role '{role}'. "
                f"Valid roles: {list(self._subscription_pricing.keys())}"
            )

        if role in ("player", "club"):
            if not level:
                raise ValueError(
                    f"'level' is required for subscription pricing of role '{role}'."
                )
            lvl = self.normalize_level(level)
            level_pricing = pricing.get(lvl)
            if level_pricing is None:
                raise ValueError(f"No subscription pricing for {role}/{lvl}.")
            base = int(level_pricing[plan_key])
        else:
            base = int(pricing[plan_key])

        if country_code:
            return get_country_adjusted_price(base, country_code, self._country_multipliers)
        return base

    def get_subscription_plans(
        self,
        role: str,
        level: Optional[str] = None,
        country_code: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Return the ordered plan list for a role, optionally with country pricing."""
        role = role.lower().strip()
        base_plans = self._subscription_plans.get(role)
        if base_plans is None:
            raise ValueError(f"Unsupported subscription role: {role}")
        pricing = self._subscription_pricing.get(role)
        if role in ("player", "club"):
            if not level:
                raise ValueError(f"level is required for {role} pricing")
            lvl = self.normalize_level(level)
            if not isinstance(pricing, dict) or lvl not in pricing:
                raise ValueError(f"No subscription pricing for {role}/{lvl}")

        plans   = copy.deepcopy(base_plans)
        if role in ("player", "club"):
            if level and pricing:
                try:
                    lvl           = self.normalize_level(level)
                    level_pricing = pricing.get(lvl, {})
                    for plan in plans:
                        key = plan["key"]
                        if key in level_pricing:
                            base = int(level_pricing[key])
                            if country_code:
                                base = get_country_adjusted_price(base, country_code, self._country_multipliers)
                            plan["amount"] = base
                            plan["price"]  = base
                except ValueError as exc:
                    raise ValueError(str(exc)) from exc
        else:
            if pricing and isinstance(pricing, dict):
                for plan in plans:
                    key = plan["key"]
                    if key in pricing:
                        base = int(pricing[key])
                        if country_code:
                            base = get_country_adjusted_price(base, country_code, self._country_multipliers)
                        plan["amount"] = base
                        plan["price"]  = base

        return plans

    # -- Token packages -------------------------------------------------------

    def get_token_packages(
        self,
        role: str,
        level: Optional[str] = None,
        country_code: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Return the token package list for a role, optionally with country pricing."""
        role = role.lower().strip()
        role_packages = self._token_packages.get(role)
        if role_packages is None:
            raise ValueError(f"No token packages for role '{role}'.")

        if role in ("player", "club"):
            if not level:
                raise ValueError(f"'level' is required for token packages for role '{role}'.")
            lvl  = self.normalize_level(level)
            tier = role_packages.get(lvl)
            if tier is None:
                raise ValueError(f"No token packages for {role}/{lvl}.")
            pkgs = copy.deepcopy(tier)
        else:
            pkgs = copy.deepcopy(role_packages.get("default", []))

        if country_code:
            mult = get_country_multiplier(country_code, self._country_multipliers)
            pkgs = copy.deepcopy(pkgs)
            for pkg in pkgs:
                pkg["price"] = apply_country_multiplier(pkg["price"], mult)
        return pkgs

    def resolve_payment_intent(
        self,
        role: str,
        payment_type: str,
        selected_plan: Optional[str] = None,
        tokens: Optional[int] = None,
        level: Optional[str] = None,
        country_code: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Resolve a payment intent from canonical server-side pricing.

        The browser selects a plan/package but never supplies the authoritative
        amount. Shared payment APIs call this method for every eligible role.
        """
        role = (role or "").strip().lower()
        kind = (payment_type or "").strip().upper()
        if kind == "SUBSCRIPTION":
            plans = self.get_subscription_plans(role, level, country_code)
            selected = next((p for p in plans if str(p.get("key")) == str(selected_plan)), None)
            if not selected:
                raise ValueError(f"Unknown subscription plan '{selected_plan}' for role '{role}'.")
            amount = int(selected.get("amount") or selected.get("price") or 0)
            if amount <= 0:
                raise ValueError("The selected subscription plan has no valid price.")
            return {"payment_type": kind, "role": role, "plan": selected, "plan_key": selected.get("key"), "tokens": None, "amount": amount}
        if kind == "TOKEN_PURCHASE":
            if tokens is None or int(tokens) <= 0:
                raise ValueError("A positive token quantity is required.")
            packages = self.get_token_packages(role, level, country_code)
            selected = next((p for p in packages if int(p.get("tokens") or 0) == int(tokens)), None)
            if selected_plan:
                selected = next((p for p in packages if str(p.get("key") or f"tokens_{p.get('tokens')}") == str(selected_plan)), selected)
            if not selected:
                raise ValueError(f"Unknown token package for {int(tokens)} token(s).")
            amount = int(selected.get("price") or selected.get("amount") or 0)
            if amount <= 0:
                raise ValueError("The selected token package has no valid price.")
            return {"payment_type": kind, "role": role, "plan": selected, "plan_key": selected.get("key") or f"tokens_{selected.get('tokens')}", "tokens": int(selected.get("tokens") or tokens), "amount": amount}
        raise ValueError("payment_type must be SUBSCRIPTION or TOKEN_PURCHASE.")

    # -- Per-action token costs -----------------------------------------------

    def get_stats_request_cost(self, role: str, level: str) -> float:
        role = role.lower().strip()
        lvl  = self.normalize_level(level)

        if role == "player":
            table: Dict[str, float] = self._token_costs.get("player_stats", {})
        elif role == "club":
            table = self._token_costs.get("club_stats", {})
        else:
            raise ValueError(f"Stats-request cost is only defined for 'player' and 'club', not '{role}'.")

        cost = table.get(lvl)
        if cost is None:
            raise ValueError(f"No stats-request cost defined for {role}/{lvl}.")
        return float(cost)

    def get_token_cost(self, user_type: str, category: str) -> int:
        """Resolve billable cost from persisted config where a configured table exists.

        Integer legacy costs remain the fallback for roles/actions not represented
        in the fractional stats-cost configuration; the debit implementation must
        use the same method to guarantee quote/debit parity.
        """
        role = (user_type or "").strip().lower()
        cat = (category or "other").strip().lower()
        if role in ("player", "club"):
            return int(math.ceil(self.get_stats_request_cost(role, cat)))
        configured_roles = self._token_costs.get("role_costs", {})
        role_table = configured_roles.get(role, {}) if isinstance(configured_roles, dict) else {}
        if isinstance(role_table, dict):
            value = role_table.get(cat, role_table.get("default", role_table.get("other")))
            if value is not None:
                numeric = float(value)
                if not math.isfinite(numeric) or numeric < 0:
                    raise ValueError(f"Invalid configured token cost for {role}/{cat}")
                return int(math.ceil(numeric))
        return get_token_cost(role, cat)

    def get_player_stats_request_quote(self, level: str, heatmap: bool = False) -> Dict[str, Any]:
        """Resolve a player stats request and optional heatmap add-on centrally."""
        base = self.get_token_cost("player", level)
        addon = int(math.ceil(self.get_heatmap_cost())) if heatmap else 0
        return {"role": "player", "level": self.normalize_level(level), "base_cost": base, "heatmap_cost": addon, "total": base + addon}

    def get_club_tracking_costs(self, level: str) -> Dict[str, int]:
        """Return the legacy 60/40 club/player split from the canonical club price."""
        full = max(2, int(math.ceil(self.get_stats_request_cost("club", level))))
        club = max(1, int(full * 0.6))
        player = max(1, full - club)
        return {"club_only": club, "player_only": player, "club_and_players": full}

    def get_club_tracking_cost(self, level: str, tracking_type: str, player_count: int = 0) -> int:
        costs = self.get_club_tracking_costs(level)
        kind = str(tracking_type or "no_tracking").strip().lower()
        if kind == "no_tracking": return 0
        if kind == "club_only": return costs["club_only"]
        if kind == "player_only":
            if player_count < 1: raise ValueError("Select at least one player for player-only tracking.")
            return costs["player_only"] * int(player_count)
        if kind == "club_and_players": return costs["club_only"] + costs["player_only"] * max(0, int(player_count))
        raise ValueError("Unsupported tracking_type.")

    def get_registration_cost(self, role: str, level: str) -> float:
        role = str(role or "").strip().lower()
        if role not in self._registration_costs:
            raise ValueError(f"No DCO registration pricing for role '{role}'.")
        canonical = self.normalize_level(level)
        table = self._registration_costs[role]
        if canonical not in table: raise ValueError(f"No registration price for {role}/{canonical}.")
        return float(table[canonical])

    def get_bio_update_cost(self, role: str, level: str) -> float:
        """Tokens an officer pays to update the bio and achievements of a player or a club."""
        role = str(role or "").strip().lower()
        if role not in self._bio_update_costs:
            raise ValueError(f"No bio update pricing for '{role}'.")
        try:
            canonical = self.normalize_level(level)
        except Exception:
            canonical = "other"
        table = self._bio_update_costs[role]
        return float(table.get(canonical, table.get("other", 0.0)))

    # -- Club stats-tracking quote (Match Centre) ------------------------------

    CLUB_TRACKING_TYPES = ("club_only", "club_and_players", "player_only", "no_tracking")

    def quote_club_tracking(
        self,
        club_level: Optional[str],
        tracking_type: str,
        player_levels: Optional[List[str]] = None,
        player_count: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Full-price token quote for a club stats-tracking request.

        No discount is applied: the club component is the club's level cost and
        every tracked player adds that player's level cost. Costs come from
        ``get_token_cost`` so the quote always matches what is debited.
        Subsidies/bonuses belong to token *purchases* (packages), never here.

        Args:
            club_level:    The requesting club's level (any accepted alias).
            tracking_type: club_only | club_and_players | player_only | no_tracking.
            player_levels: Levels of the tracked players that are known.
            player_count:  Total tracked players; any not covered by
                           ``player_levels`` are priced at the "other" level.
        """
        ttype = (tracking_type or "").strip().lower()
        if ttype not in self.CLUB_TRACKING_TYPES:
            raise ValueError(
                f"Unknown tracking type '{tracking_type}'. "
                f"Accepted values: {list(self.CLUB_TRACKING_TYPES)}"
            )

        def _level(raw: Optional[str]) -> str:
            try:
                return normalize_level(raw or "")
            except ValueError:
                return "other"

        lines: List[Dict[str, Any]] = []

        if ttype in ("club_only", "club_and_players"):
            lvl = _level(club_level)
            amount = self.get_token_cost("club", lvl)
            lines.append({
                "key":       "club_stats",
                "label":     "Club Stats Coverage",
                "level":     lvl,
                "unit_cost": amount,
                "quantity":  1,
                "amount":    amount,
            })

        if ttype in ("club_and_players", "player_only"):
            levels = list(player_levels or [])
            total_players = max(int(player_count or 0), len(levels))
            counts: Dict[str, int] = {}
            for raw in levels:
                lvl = _level(raw)
                counts[lvl] = counts.get(lvl, 0) + 1
            unknown = total_players - len(levels)
            if unknown > 0:
                counts["other"] = counts.get("other", 0) + unknown
            for lvl in CANONICAL_LEVELS:
                qty = counts.get(lvl, 0)
                if qty <= 0:
                    continue
                unit = self.get_token_cost("player", lvl)
                lines.append({
                    "key":       f"player_stats_{lvl}",
                    "label":     f"Player Stats Coverage · {lvl.replace('_', ' ').title()} × {qty}",
                    "level":     lvl,
                    "unit_cost": unit,
                    "quantity":  qty,
                    "amount":    unit * qty,
                })

        return {
            "tracking_type": ttype,
            "lines":         lines,
            "total":         sum(line["amount"] for line in lines),
            "discount":      0,
        }

    def get_flat_cost(self, action: str) -> float:
        flat = self._token_costs.get("flat", FLAT_TOKEN_COSTS)
        cost = flat.get(action)
        if cost is None:
            raise ValueError(
                f"No flat token cost for action '{action}'. "
                f"Valid actions: {list(FLAT_TOKEN_COSTS.keys())}"
            )
        return float(cost)

    def get_match_request_cost(self, level: str = "other", side: str = "send") -> float:
        return float(self.quote_match_request(level, side)["total"])

    def quote_match_request(self, level: str, side: str = "send") -> Dict[str, Any]:
        """Whole-token match request fee for a club level.
        side: "send" (requesting club) or "accept" (receiving club).
        Admin settings may override a level; anything missing uses the default table."""
        if side not in MATCH_REQUEST_TOKEN_COSTS:
            raise ValueError(f"Unknown match request side '{side}'.")
        canonical = normalize_level(level)
        configured = (self._token_costs.get("match_request") or {}).get(side) or {}
        cost = float(configured.get(canonical, MATCH_REQUEST_TOKEN_COSTS[side][canonical]))
        if not math.isfinite(cost) or cost < 0:
            raise ValueError(f"Invalid configured match request cost for {side}/{canonical}")
        return {"side": side, "level": canonical, "total": int(math.ceil(cost))}

    def get_heatmap_cost(self) -> float:
        return self.get_flat_cost("heatmap_addon")

    def get_club_match_cost(self) -> float:
        return self.get_flat_cost("club_match")

    # -- DCO / Supervisor rates -----------------------------------------------

    def get_dco_rate(self, tier: str, level: str) -> int:
        tier = tier.lower().strip()
        tier_data = self._dco_rates.get(tier)
        if tier_data is None:
            raise ValueError(f"Unknown DCO tier '{tier}'.")
        key = "club" if level.lower().strip() == "club" else self.normalize_level(level)
        rate = tier_data.get(key)
        if rate is None:
            raise ValueError(f"No DCO rate for {tier}/{key}.")
        return int(rate)

    def get_supervisor_rate(self, tier: str, level: str) -> int:
        tier = tier.lower().strip()
        tier_data = self._supervisor_rates.get(tier)
        if tier_data is None:
            raise ValueError(f"Unknown supervisor tier '{tier}'.")
        key = "club" if level.lower().strip() == "club" else self.normalize_level(level)
        rate = tier_data.get(key)
        if rate is None:
            raise ValueError(f"No supervisor rate for {tier}/{key}.")
        return int(rate)

    # -- Country pricing helpers -----------------------------------------------

    def get_country_multiplier(self, country_code: str) -> float:
        """Return the effective multiplier for a country code."""
        return get_country_multiplier(country_code, self._country_multipliers)

    def get_all_country_multipliers(self) -> Dict[str, float]:
        """
        Return merged dict: defaults overridden by runtime DB overrides.
        Each entry includes the country name for display.
        """
        merged = dict(DEFAULT_COUNTRY_MULTIPLIERS)
        merged.update(self._country_multipliers)
        return merged

    def set_country_multiplier(self, country_code: str, multiplier: float) -> None:
        """Update a canonical ISO alpha-2 country multiplier."""
        code = str(country_code or "").strip().upper()
        if not validate_country_code(code):
            raise ValueError(f"Unsupported country code: {country_code}")
        self._country_multipliers[code] = float(multiplier)

    def set_region_multiplier(self, region_name: str, multiplier: float) -> None:
        """
        Apply a single multiplier to all countries in a named region group.
        Individual country overrides already in ``_country_multipliers`` are
        NOT overwritten — only countries without a specific override are updated.
        """
        codes = REGION_GROUPS.get(region_name, [])
        for code in codes:
            if code not in self._country_multipliers:
                self._country_multipliers[code] = float(multiplier)

    def bulk_apply_region_multiplier(self, region_name: str, multiplier: float) -> Dict[str, float]:
        """
        Force-apply a multiplier to ALL countries in a region (overwriting individual overrides).
        Returns the dict of affected country codes → new multipliers.
        """
        codes = REGION_GROUPS.get(region_name, [])
        result: Dict[str, float] = {}
        for code in codes:
            self._country_multipliers[code] = float(multiplier)
            result[code] = float(multiplier)
        return result

    def preview_bulk_price_change(
        self,
        role: str,
        multiplier: float,
        level: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Return a preview of what all prices for a role/level would become
        if every base price is multiplied by ``multiplier``.

        Does NOT modify any state — purely informational.
        """
        role = role.lower().strip()
        multiplier = float(multiplier)
        if not math.isfinite(multiplier) or multiplier <= 0:
            raise ValueError("multiplier must be finite and greater than zero")
        preview: Dict[str, Any] = {"role": role, "multiplier": multiplier, "changes": {}}

        pricing = self._subscription_pricing.get(role)
        if pricing is None:
            raise ValueError(f"Unsupported pricing role: {role}")

        if role in ("player", "club"):
            if level is None:
                levels = pricing.items()
            else:
                lvl = self.normalize_level(level)
                levels = [(lvl, pricing.get(lvl, {}))]
            for lvl, level_pricing in levels:
                for plan_key, base in level_pricing.items():
                    preview["changes"][f"{lvl}:{plan_key}"] = {
                        "level": lvl, "plan_key": plan_key, "before": base,
                        "after": calculate_bulk_adjusted_price(base, multiplier),
                    }
        else:
            for plan_key, base in pricing.items():
                preview["changes"][plan_key] = {
                    "before": base,
                    "after":  calculate_bulk_adjusted_price(base, multiplier),
                }
        return preview

    def bulk_apply_price_change(
        self,
        role: str,
        multiplier: float,
        level: Optional[str] = None,
        plan_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Apply a price multiplier to one or all plan durations for a role/level.

        - If ``plan_key`` is supplied, only that duration is updated.
        - If ``level`` is omitted for player/club, all levels are updated.

        Returns a summary of all changes made.
        """
        role = role.lower().strip()
        multiplier = float(multiplier)
        if not math.isfinite(multiplier) or multiplier <= 0:
            raise ValueError("multiplier must be finite and greater than zero")
        summary: Dict[str, Any] = {"role": role, "multiplier": multiplier, "updated": {}}

        pricing = self._subscription_pricing.get(role)
        if pricing is None:
            raise ValueError(f"Unsupported pricing role: {role}")

        if role in ("player", "club"):
            levels_to_update = [self.normalize_level(level)] if level else list(pricing.keys())
            for lvl in levels_to_update:
                level_pricing = pricing.get(lvl, {})
                keys_to_update = [normalize_plan_key(plan_key)] if plan_key else list(level_pricing.keys())
                for pk in keys_to_update:
                    if pk in level_pricing:
                        old = level_pricing[pk]
                        new = calculate_bulk_adjusted_price(old, multiplier)
                        level_pricing[pk] = new
                        summary["updated"].setdefault(lvl, {})[pk] = {"before": old, "after": new}
        else:
            keys_to_update = [normalize_plan_key(plan_key)] if plan_key else list(pricing.keys())
            for pk in keys_to_update:
                if pk in pricing:
                    old = pricing[pk]
                    new = calculate_bulk_adjusted_price(old, multiplier)
                    pricing[pk] = new
                    summary["updated"][pk] = {"before": old, "after": new}

        return summary

    def to_db_dict(self) -> Dict[str, Any]:
        """Return a dict suitable for $set in MongoDB admin_settings."""
        return {
            "subscription_pricing": self._subscription_pricing,
            "token_packages":       self._token_packages,
            "token_costs":          self._token_costs,
            "registration_costs":   self._registration_costs,
            "bio_update_costs":     self._bio_update_costs,
            "dco_rates":            self._dco_rates,
            "supervisor_rates":     self._supervisor_rates,
            "country_multipliers":  self._country_multipliers,
        }

    # -- Factory --------------------------------------------------------------

    @classmethod
    def from_db_settings(cls, doc: Dict[str, Any]) -> "PricingService":
        """Instantiate from a MongoDB admin-settings document."""
        return cls(settings=doc)

    # -- Repr -----------------------------------------------------------------

    def __repr__(self) -> str:
        roles = list(self._subscription_pricing.keys())
        return f"<PricingService roles={roles}>"


# ─────────────────────────────────────────────────────────────────────────────
# Module-level singleton — import everywhere:
#   from pricing_module import pricing_service
#
# Re-seed it from MongoDB on startup:
#   doc = await db["admin_settings"].find_one({"key": "platform"})
#   pricing_service = PricingService.from_db_settings(doc or {})
# ─────────────────────────────────────────────────────────────────────────────

pricing_service: PricingService = PricingService()
# SECTION END: 12. PRICING SERVICE


# ============================================================================
# ROUTE REGISTRATION
# ============================================================================
#
# `register_pricing_routes` is the ONLY public entry point this module
# expects you to call from main.py. It attaches public pricing routes to
# your existing app without touching any existing routes, middleware, or auth.
#
# Usage in main.py (after ``app = FastAPI(...)``):
#
#     from pricing_module import register_pricing_routes, pricing_service
#     register_pricing_routes(app)
#
# The separate pricing route file (if present) continues to use the
# _setup_dependencies() + app.include_router() pattern for its authenticated
# routes and does NOT need to be changed — these two mechanisms are
# independent and complementary.


# ==============================================================================
# SECTION START: 12. AUTHENTICATED PAYMENT API — single route owner
# ==============================================================================

from services import payment_lifecycle as _lifecycle  # noqa: E402  (stages, continue / cancel, automatic ageing)

payment_router = APIRouter(tags=["Payments"])
_PAYMENT_DEPS: Dict[str, Any] = {}


def setup_payment_api(main_globals: Dict[str, Any]) -> None:
    """Inject main.py auth, storage and upload services for payment APIs."""
    required = (
        "get_current_user", "normalize_role", "ROLE_COLLECTION_MAP",
        "TOKEN_ELIGIBLE_ROLES", "SUBSCRIPTION_ELIGIBLE_ROLES",
        "payment_intents_collection", "transactions_collection",
        "notifications_collection", "platform_settings_collection",
        "subscriptions_collection", "agents_collection", "credit_tokens",
        "MongoSerializer", "upload_to_cloudinary", "BANK_TRANSFER_DETAILS",
        "logger",
    )
    missing = [key for key in required if key not in main_globals]
    if missing:
        raise RuntimeError("pricing_module payment setup missing dependencies: " + ", ".join(missing))
    _PAYMENT_DEPS.clear()
    _PAYMENT_DEPS.update({key: main_globals[key] for key in required})
    _lifecycle.setup(main_globals)
    _lifecycle.register_gateway_probe(_probe_gateway_intent)


def _payment_level(user: Dict[str, Any]) -> Optional[str]:
    return (user.get("playing_category") or user.get("playingCategory")
            or user.get("player_category") or user.get("club_level")
            or user.get("club_category") or user.get("category")
            or user.get("level") or user.get("player_level"))


def _payment_country(user: Dict[str, Any]) -> Optional[str]:
    """Resolve an ISO country code from the authenticated account profile."""
    for key in ("country_code", "countryCode", "country_iso2", "country"):
        raw = str(user.get(key) or "").strip().upper()
        if len(raw) == 2 and validate_country_code(raw):
            return raw
    return None


async def _payment_identity(request: Request) -> Dict[str, Any]:
    if not _PAYMENT_DEPS:
        raise HTTPException(status_code=503, detail="Payment service is not initialized")
    try:
        user = await _PAYMENT_DEPS["get_current_user"](request)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Authentication required") from exc
    try:
        role = _PAYMENT_DEPS["normalize_role"](user.get("role") or user.get("user_type") or "")
        id_field = _PAYMENT_DEPS["ROLE_COLLECTION_MAP"][role][1]
    except Exception as exc:
        raise HTTPException(status_code=403, detail="Unsupported account role") from exc
    typed_id = user.get(id_field) or user.get("user_id") or user.get("unique_id")
    if not typed_id:
        raise HTTPException(status_code=401, detail="Authenticated user has no canonical public ID")
    aliases = {str(typed_id)}
    for key in (id_field, "user_id", "unique_id", "_id"):
        if user.get(key):
            aliases.add(str(user[key]))
    return {"user": user, "role": role, "typed_id": str(typed_id), "id_field": id_field,
            "aliases": sorted(aliases),
            "level": _payment_level(user), "country": _payment_country(user)}


@payment_router.get("/api/subscription/pricing")
async def payment_subscription_pricing(request: Request):
    identity = await _payment_identity(request)
    role = identity["role"]
    if role not in _PAYMENT_DEPS["SUBSCRIPTION_ELIGIBLE_ROLES"]:
        raise HTTPException(status_code=403, detail="This role is not eligible for subscriptions")
    try:
        plans = pricing_service.get_subscription_plans(role, identity["level"], identity.get("country"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return JSONResponse({"success": True, "plans": plans, "role": role, "level": identity["level"]})


@payment_router.get("/api/token/pricing")
async def payment_token_pricing(request: Request):
    identity = await _payment_identity(request)
    role = identity["role"]
    if role not in _PAYMENT_DEPS["TOKEN_ELIGIBLE_ROLES"]:
        raise HTTPException(status_code=403, detail="This role is not eligible for token purchases")
    try:
        packages = pricing_service.get_token_packages(role, identity["level"], identity.get("country"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    normalized = []
    for package in packages:
        tokens = int(package.get("tokens") or 0)
        normalized.append({
            **package,
            "key": package.get("key") or f"tokens_{tokens}",
            "label": package.get("label") or f"{tokens} Token{'s' if tokens != 1 else ''}",
            "tokens": tokens,
            "price": package.get("price", package.get("amount", 0)),
            "amount": package.get("amount", package.get("price", 0)),
        })
    return JSONResponse({"success": True, "packages": normalized, "role": role, "level": identity["level"]})


@payment_router.get("/api/bank-details/active")
async def payment_active_bank_details(request: Request):
    await _payment_identity(request)
    details = dict(_PAYMENT_DEPS.get("BANK_TRANSFER_DETAILS") or {})
    settings_col = _PAYMENT_DEPS.get("platform_settings_collection")
    if settings_col is not None:
        try:
            # Match the exact document written by admin_dashboard_routes.py.
            configured = await settings_col.find_one({"key": "platform_bank_details"})
            if not configured:
                configured = await settings_col.find_one({"type": "bank_details", "active": True})
            if configured:
                saved = configured.get("bank_details") or configured.get("bank") or configured
                details = {
                    "bank_name": saved.get("bank_name") or details.get("bank_name", ""),
                    "account_name": saved.get("account_name") or details.get("account_name", ""),
                    "account_number": saved.get("account_number") or details.get("account_number", ""),
                }
        except Exception as exc:
            _PAYMENT_DEPS["logger"].warning("[pricing_module] bank details lookup failed: %s", exc)
    if not details.get("account_number"):
        raise HTTPException(status_code=503, detail="Platform bank transfer details are not configured")
    return JSONResponse({
        "bankName": details.get("bank_name", ""),
        "accountName": details.get("account_name", ""),
        "accountNumber": details.get("account_number", ""),
        "bank_name": details.get("bank_name", ""),
        "account_name": details.get("account_name", ""),
        "account_number": details.get("account_number", ""),
        "currency": "NGN",
    })



def _opay_sorted(value: Any) -> Any:
    """Recursively sort object keys as required by OPay signature generation."""
    if isinstance(value, dict):
        return {key: _opay_sorted(value[key]) for key in sorted(value)}
    if isinstance(value, list):
        return [_opay_sorted(item) for item in value]
    return value


def _opay_body(value: Dict[str, Any]) -> str:
    return json.dumps(_opay_sorted(value), ensure_ascii=False, separators=(",", ":"))


def _opay_signature(payload: Dict[str, Any], secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), _opay_body(payload).encode("utf-8"), hashlib.sha512).hexdigest()


async def _opay_settings() -> Dict[str, Any]:
    col = _PAYMENT_DEPS.get("platform_settings_collection")
    saved = await col.find_one({"key": "platform"}) if col is not None else None
    cfg = dict(DEFAULT_ADMIN_SETTINGS.get("opay") or {})
    if isinstance(saved, dict) and isinstance(saved.get("opay"), dict):
        cfg.update(saved["opay"])
    # Environment variables are supported for deployments that keep secrets outside MongoDB.
    saved_opay = saved.get("opay") if isinstance(saved, dict) and isinstance(saved.get("opay"), dict) else {}
    cfg["merchant_id"] = cfg.get("merchant_id") or os.getenv("OPAY_MERCHANT_ID", "")
    cfg["public_key"] = cfg.get("public_key") or os.getenv("OPAY_PUBLIC_KEY", "")
    cfg["secret_key"] = cfg.get("secret_key") or os.getenv("OPAY_SECRET_KEY", "")
    # An explicit administrator selection wins; deployment environment is the fallback.
    env = str((saved_opay.get("environment") if saved_opay else None)
              or os.getenv("OPAY_ENVIRONMENT") or cfg.get("environment") or "sandbox").strip().lower()
    cfg["environment"] = "production" if env in {"production", "prod", "live"} else "sandbox"
    cfg["enabled"] = cfg.get("enabled") is True
    return cfg


def _opay_intent_country(intent: Dict[str, Any]) -> str:
    """The country an OPay checkout session was created with (needed again for its status query)."""
    return str(intent.get("gateway_country") or intent.get("country") or "NG").strip().upper() or "NG"


def _opay_base(cfg: Dict[str, Any]) -> str:
    return ("https://liveapi.opaycheckout.com" if cfg.get("environment") == "production"
            else "https://testapi.opaycheckout.com")



@payment_router.post("/api/payment/flutterwave/intent")
async def payment_create_flutterwave_intent(request: Request):
    identity = await _payment_identity(request)
    body = await request.json()
    payment_type = str(body.get("paymentType") or "").strip().upper()
    selected_plan = str(body.get("selectedPlan") or "").strip()
    level = body.get("level") or identity["level"]
    role = identity["role"]
    if payment_type == "SUBSCRIPTION" and role not in _PAYMENT_DEPS["SUBSCRIPTION_ELIGIBLE_ROLES"]:
        raise HTTPException(status_code=403, detail="This role is not eligible for subscriptions")
    if payment_type == "TOKEN_PURCHASE" and role not in _PAYMENT_DEPS["TOKEN_ELIGIBLE_ROLES"]:
        raise HTTPException(status_code=403, detail="This role is not eligible for token purchases")
    if payment_type not in {"SUBSCRIPTION", "TOKEN_PURCHASE"}:
        raise HTTPException(status_code=400, detail="Invalid payment type")
    try:
        resolved = pricing_service.resolve_payment_intent(
            role=role, payment_type=payment_type, selected_plan=selected_plan,
            tokens=body.get("tokens"), level=level, country_code=identity.get("country"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    settings_col = _PAYMENT_DEPS.get("platform_settings_collection")
    saved = await settings_col.find_one({"key": "platform"}) if settings_col is not None else None
    fw = dict((saved or {}).get("flutterwave") or {})
    public_key = fw.get("public_key") or os.getenv("FLUTTERWAVE_PUBLIC_KEY", "")
    secret = fw.get("secret_key") or os.getenv("FLUTTERWAVE_SECRET_KEY", "")
    if not public_key or not secret:
        raise HTTPException(status_code=503, detail="Flutterwave is not fully configured")
    now = _PAYMENT_DEPS["MongoSerializer"].now_utc()
    reference = f"ESFW-{now.strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(5).upper()}"
    amount = float(resolved["amount"])
    user = identity["user"]
    origin = str(request.base_url).rstrip("/")
    payload = {
        "tx_ref": reference, "amount": str(amount), "currency": "NGN",
        "redirect_url": f"{origin}/payment-center.html?gateway=flutterwave&reference={reference}",
        "payment_options": "card,banktransfer,ussd",
        "customer": {"email": str(user.get("email") or "customer@enejistats.com"),
                     "name": str(user.get("name") or user.get("full_name") or "EnejiStats Customer")},
        "customizations": {"title": "EnejiStats", "description": f"{payment_type} {selected_plan}",
                           "logo": f"{origin}/static/images/eneji-stats-branding.png"},
        "meta": {"role": role, "user_id": identity["typed_id"], "payment_type": payment_type,
                 "selected_plan": resolved.get("plan_key") or selected_plan, "tokens": resolved.get("tokens")},
    }
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.post("https://api.flutterwave.com/v3/payments", json=payload,
                                     headers={"Authorization": "Bearer " + secret, "Content-Type": "application/json"})
    result = response.json() if response.content else {}
    link = (result.get("data") or {}).get("link")
    if response.status_code not in (200, 201) or result.get("status") != "success" or not link:
        raise HTTPException(status_code=502, detail="Flutterwave could not create the checkout session")
    intent = {
        "intent_id": secrets.token_hex(12), "reference": reference, "tx_ref": reference,
        "payment_type": payment_type, "paymentType": payment_type,
        "selected_plan": resolved.get("plan_key") or selected_plan, "plan": resolved.get("plan_key") or selected_plan,
        "role": role, "user_type": role, "level": level, "country": identity.get("country") or "NG",
        "tokens": resolved.get("tokens"), "amount": amount, "amount_minor": int(round(amount*100)),
        "user_id": identity["typed_id"], "unique_id": identity["typed_id"], "public_id_field": identity["id_field"],
        "status": "pending", "method": "flutterwave", "gateway": "flutterwave",
        "checkout_url": link, "cashier_url": link,
        "created_at": now, "expires_at": now + timedelta(hours=1),
    }
    await _PAYMENT_DEPS["payment_intents_collection"].insert_one(intent)
    await _lifecycle.announce_started(intent)
    return JSONResponse({"success": True, "reference": reference, "tx_ref": reference, "checkout_url": link}, status_code=201)


@payment_router.post("/api/payment/flutterwave/verify")
async def payment_verify_flutterwave(request: Request):
    identity = await _payment_identity(request)
    body = await request.json()
    reference = str(body.get("reference") or body.get("tx_ref") or "").strip()
    transaction_id = str(body.get("transaction_id") or body.get("transactionId") or "").strip()
    if not reference or not transaction_id:
        raise HTTPException(status_code=422, detail="Payment reference and transaction ID are required")
    col = _PAYMENT_DEPS["payment_intents_collection"]
    intent = await col.find_one({"reference": reference, "method": "flutterwave"}) or await _lifecycle.restore(reference, "flutterwave")
    if not intent:
        raise HTTPException(status_code=404, detail="Flutterwave payment reference was not found")
    if intent.get("user_id") != identity["typed_id"] or intent.get("role") != identity["role"]:
        raise HTTPException(status_code=403, detail="Payment does not belong to this account")
    settings_col = _PAYMENT_DEPS.get("platform_settings_collection")
    saved = await settings_col.find_one({"key": "platform"}) if settings_col is not None else None
    fw = dict((saved or {}).get("flutterwave") or {})
    secret = fw.get("secret_key") or os.getenv("FLUTTERWAVE_SECRET_KEY", "")
    if not secret:
        raise HTTPException(status_code=503, detail="Flutterwave verification is not configured")
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.get(f"https://api.flutterwave.com/v3/transactions/{transaction_id}/verify",
                                     headers={"Authorization": "Bearer " + secret})
    result = response.json() if response.content else {}
    data = result.get("data") or {}
    verified = (response.status_code == 200 and result.get("status") == "success"
                and str(data.get("status") or "").lower() == "successful"
                and str(data.get("tx_ref") or "") == reference
                and str(data.get("currency") or "").upper() == "NGN"
                and abs(float(data.get("amount") or 0) - float(intent.get("amount") or 0)) < 0.01)
    if verified:
        settlement = await _settle_verified_gateway_intent(intent, {"transactionId": transaction_id})
        return JSONResponse({"verified": True, "status": data.get("status") or "successful",
                             "reference": reference, "settlement": settlement,
                             "message": "Payment verified and your account has been activated."})
    return JSONResponse({"verified": False, "status": data.get("status") or "unknown", "reference": reference,
                         "can_resume": _lifecycle.can_resume(intent), "can_cancel": _lifecycle.can_cancel(intent)})


@payment_router.get("/api/payment/gateways")
async def payment_gateway_options(request: Request):
    await _payment_identity(request)
    cfg = await _opay_settings()
    settings_col = _PAYMENT_DEPS.get("platform_settings_collection")
    saved = await settings_col.find_one({"key": "platform"}) if settings_col is not None else None
    fw = dict((saved or {}).get("flutterwave") or {})
    fw_public = fw.get("public_key") or os.getenv("FLUTTERWAVE_PUBLIC_KEY", "")
    fw_secret = fw.get("secret_key") or os.getenv("FLUTTERWAVE_SECRET_KEY", "")
    return JSONResponse({"gateways": [
        {"id": "flutterwave", "label": "Flutterwave", "available": bool(fw_public and fw_secret)},
        {"id": "opay", "label": "OPay Checkout", "available": bool(cfg.get("enabled") and cfg.get("merchant_id") and cfg.get("public_key") and cfg.get("secret_key"))},
        {"id": "bank_transfer", "label": "Bank Transfer", "available": True},
    ]})


async def _settle_verified_gateway_intent(intent: Dict[str, Any], gateway_data: Dict[str, Any]) -> Dict[str, Any]:
    """Settle an independently verified online-gateway payment exactly once.

    OPay and Flutterwave charges are activated immediately after provider
    verification. Manual admin review remains reserved for bank-transfer
    evidence, which has no gateway confirmation.
    """
    col = _PAYMENT_DEPS["payment_intents_collection"]
    current = str(intent.get("status") or "").lower()
    if current in {"approved", "active", "completed"}:
        return {"already_processed": True, "status": current}
    claim = await col.update_one(
        {"_id": intent["_id"], "status": "pending"},
        {"$set": {"status": "processing", "processing_at": _PAYMENT_DEPS["MongoSerializer"].now_utc()}},
    )
    if not getattr(claim, "modified_count", 0):
        latest = await col.find_one({"_id": intent["_id"]})
        latest_status = str((latest or {}).get("status") or "").lower()
        if latest_status in {"approved", "active", "completed"}:
            return {"already_processed": True, "status": latest_status}
        if latest_status == "processing":
            return {"already_processing": True, "status": latest_status}
        raise HTTPException(status_code=409, detail=f"This payment cannot be settled from status '{latest_status}'")

    now = _PAYMENT_DEPS["MongoSerializer"].now_utc()
    user_id = str(intent.get("user_id") or intent.get("unique_id") or "")
    role = str(intent.get("role") or intent.get("user_type") or "").lower()
    payment_type = str(intent.get("payment_type") or intent.get("paymentType") or "").upper()
    gateway = str(intent.get("method") or intent.get("gateway") or "online_gateway").lower()
    gateway_name = {"opay": "OPay", "flutterwave": "Flutterwave"}.get(gateway, "gateway")
    entitlement_applied = False
    try:
        if not user_id or not role:
            raise ValueError("Payment intent has no canonical account identity")
        if payment_type == "TOKEN_PURCHASE":
            tokens = int(intent.get("tokens") or 0)
            if tokens <= 0:
                raise ValueError("Token purchase has an invalid token quantity")
            await _PAYMENT_DEPS["credit_tokens"](user_id, role, tokens, gateway, f"Verified {gateway_name} payment {intent.get('reference')}")
            entitlement_applied = True
            settlement = {"tokens_credited": tokens}
        elif payment_type == "SUBSCRIPTION":
            plan = normalize_plan_key(str(intent.get("plan") or intent.get("selected_plan") or intent.get("selectedPlan") or ""))
            duration_days = {"monthly": 30, "quarterly": 90, "annual": 365}[plan]
            expires = now + timedelta(days=duration_days)
            sub_filter = {"$or": [{field: user_id} for field in ("user_id", "unique_id", "agent_id", "agentId")]}
            sub_fields = {"user_id": user_id, "unique_id": user_id, "role": role,
                          "user_type": role, "plan": plan, "status": "active",
                          "subscription_status": "ACTIVE", "started_at": now,
                          "expires_at": expires, "tx_ref": intent.get("reference"), "updated_at": now}
            if role == "agent":
                sub_fields.update({"agent_id": user_id, "agentId": user_id})
            await _PAYMENT_DEPS["subscriptions_collection"].update_one(
                sub_filter, {"$set": sub_fields, "$setOnInsert": {"created_at": now}}, upsert=True,
            )
            entitlement_applied = True
            if role == "agent" and _PAYMENT_DEPS.get("agents_collection") is not None:
                await _PAYMENT_DEPS["agents_collection"].update_one(
                    {"$or": [{"agent_id": user_id}, {"user_id": user_id}, {"unique_id": user_id}]},
                    {"$set": {"subscription_status": "active", "subscription_plan": plan,
                              "subscription_start_date": now, "subscription_end_date": expires,
                              "updated_at": now}},
                )
            settlement = {"subscription_plan": plan, "expires_at": expires}
        else:
            raise ValueError(f"Unsupported payment type '{payment_type}'")

        await col.update_one({"_id": intent["_id"], "status": "processing"}, {"$set": {
            "status": "approved", "approved_at": now, "processed_at": now,
            "gateway_status": "SUCCESS", "gateway_verified": True,
            "gateway_transaction_id": gateway_data.get("transactionId"),
            "settlement": settlement, "updated_at": now,
        }})
        tx_col = _PAYMENT_DEPS.get("transactions_collection")
        if tx_col is not None:
            try:
                await tx_col.update_many({"$or": [{"tx_ref": intent.get("reference")}, {"reference": intent.get("reference")}]},
                                         {"$set": {"status": "approved", "approved_at": now, "updated_at": now,
                                                   "settlement": settlement}})
                existing_tx = await tx_col.find_one({"reference": intent.get("reference"), "method": gateway})
                if not existing_tx:
                    await tx_col.insert_one({"user_id": user_id, "unique_id": user_id, "user_type": role,
                                             "type": "subscription" if payment_type == "SUBSCRIPTION" else "token_purchase",
                                             "payment_type": payment_type, "plan": intent.get("plan"),
                                             "tokens": intent.get("tokens"), "amount": intent.get("amount", 0),
                                             "reference": intent.get("reference"), "tx_ref": intent.get("reference"),
                                             "method": gateway, "status": "approved", "created_at": now,
                                             "approved_at": now})
            except Exception:
                _PAYMENT_DEPS["logger"].exception("[%s] payment settled but transaction history write failed", gateway_name)
        # The "payment not completed" notice is replaced by the confirmation.
        await _lifecycle.clear_open_notice(intent)
        await _lifecycle.notify_settled(intent, settlement)
        return {"already_processed": False, "status": "approved", **settlement}
    except Exception:
        # Never reset to pending after the wallet/subscription has been changed:
        # that could make a retry grant the same entitlement twice.
        if not entitlement_applied:
            await col.update_one({"_id": intent["_id"], "status": "processing"}, {"$set": {
                "status": "pending", "settlement_error_at": _PAYMENT_DEPS["MongoSerializer"].now_utc(),
                "updated_at": _PAYMENT_DEPS["MongoSerializer"].now_utc(),
            }})
        else:
            await col.update_one({"_id": intent["_id"], "status": "processing"}, {"$set": {
                "settlement_error": "Entitlement applied; final status update requires reconciliation",
                "settlement_error_at": _PAYMENT_DEPS["MongoSerializer"].now_utc(),
                "updated_at": _PAYMENT_DEPS["MongoSerializer"].now_utc(),
            }})
        raise


@payment_router.post("/api/payment/opay/intent")
async def payment_create_opay_intent(request: Request):
    identity = await _payment_identity(request)
    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON body") from exc
    payment_type = str(body.get("paymentType") or body.get("payment_type") or "").strip().upper()
    selected_plan = str(body.get("selectedPlan") or body.get("selected_plan") or body.get("plan_key") or "").strip()
    tokens = body.get("tokens")
    level = body.get("level") or identity["level"]
    role = identity["role"]
    if payment_type == "SUBSCRIPTION":
        if role not in _PAYMENT_DEPS["SUBSCRIPTION_ELIGIBLE_ROLES"]:
            raise HTTPException(status_code=403, detail="This role is not eligible for subscriptions")
    elif payment_type == "TOKEN_PURCHASE":
        if role not in _PAYMENT_DEPS["TOKEN_ELIGIBLE_ROLES"]:
            raise HTTPException(status_code=403, detail="This role is not eligible for token purchases")
    else:
        raise HTTPException(status_code=400, detail="paymentType must be SUBSCRIPTION or TOKEN_PURCHASE")
    try:
        resolved = pricing_service.resolve_payment_intent(
            role=role, payment_type=payment_type, selected_plan=selected_plan,
            tokens=tokens, level=level, country_code=identity.get("country"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    cfg = await _opay_settings()
    if not (cfg.get("enabled") and cfg.get("merchant_id") and cfg.get("public_key") and cfg.get("secret_key")):
        raise HTTPException(status_code=503, detail="OPay Checkout is not enabled or its merchant credentials are incomplete")
    now = _PAYMENT_DEPS["MongoSerializer"].now_utc()
    reference = f"ESOP-{now.strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(5).upper()}"
    amount_naira = float(resolved["amount"])
    amount_kobo = int(round(amount_naira * 100))
    user = identity["user"]
    origin = str(request.base_url).rstrip("/")
    name = str(user.get("name") or user.get("full_name") or user.get("username") or "EnejiStats Customer")[:100]
    email = str(user.get("email") or "")
    phone = str(user.get("phone") or user.get("phone_number") or "")
    product_name = ("EnejiStats Subscription" if payment_type == "SUBSCRIPTION" else "EnejiStats Token Purchase")
    # OPay Checkout is called with the country of the merchant account that settles in NGN,
    # not the customer's country: a customer registered elsewhere pays the same naira amount.
    opay_country = str(cfg.get("country") or os.getenv("OPAY_COUNTRY") or "NG").strip().upper() or "NG"
    payload = {
        "country": opay_country,
        "reference": reference,
        "amount": {"total": amount_kobo, "currency": "NGN"},
        "returnUrl": f"{origin}/payment-center.html?gateway=opay&reference={reference}",
        "callbackUrl": f"{origin}/api/payment/opay/callback",
        "cancelUrl": f"{origin}/payment-center.html?gateway=opay&cancelled=1&reference={reference}",
        "expireAt": 30,
        "customerVisitSource": "BROWSER",
        "product": {"name": product_name, "description": f"{role} {payment_type.lower()} {selected_plan}".strip()},
        "userInfo": {"userId": identity["typed_id"], "userName": name, "userEmail": email, "userMobile": phone},
    }
    if cfg.get("pay_method"):
        payload["payMethod"] = str(cfg["pay_method"])
    endpoint = _opay_base(cfg) + "/api/v1/international/cashier/create"
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(endpoint, json=payload, headers={
                "Authorization": "Bearer " + str(cfg["public_key"]),
                "MerchantId": str(cfg["merchant_id"]),
                "Content-Type": "application/json",
                "Accept": "application/json",
            })
        result = response.json() if response.content else {}
        result = result if isinstance(result, dict) else {}
    except Exception as exc:
        _PAYMENT_DEPS["logger"].exception("[OPay] cashier create failed")
        raise HTTPException(status_code=502, detail="Unable to connect to OPay Checkout") from exc
    data = result.get("data") if isinstance(result, dict) else {}
    cashier_url = (data or {}).get("cashierUrl")
    if response.status_code not in (200, 201) or result.get("code") != "00000" or not cashier_url:
        _PAYMENT_DEPS["logger"].error("[OPay] create rejected: HTTP %s code=%s", response.status_code, result.get("code"))
        raise HTTPException(status_code=502, detail=result.get("message") or "OPay could not create the checkout session")
    intent = {
        "intent_id": secrets.token_hex(12), "reference": reference, "tx_ref": reference,
        "payment_type": payment_type, "paymentType": payment_type,
        "selected_plan": resolved.get("plan_key") or selected_plan,
        "selectedPlan": resolved.get("plan_key") or selected_plan,
        "plan": resolved.get("plan_key") or selected_plan,
        "role": role, "user_type": role, "level": level, "country": identity.get("country") or "NG",
        "tokens": resolved.get("tokens"), "amount": amount_naira, "amount_minor": amount_kobo,
        "user_id": identity["typed_id"], "unique_id": identity["typed_id"],
        "public_id_field": identity["id_field"], "status": "pending",
        "method": "opay", "gateway": "opay", "gateway_order_no": (data or {}).get("orderNo"),
        "gateway_country": opay_country,
        "cashier_url": cashier_url, "checkout_url": cashier_url,
        "created_at": now, "expires_at": now + timedelta(minutes=30),
    }
    col = _PAYMENT_DEPS["payment_intents_collection"]
    if col is None:
        raise HTTPException(status_code=503, detail="Payment intent storage is unavailable")
    await col.insert_one(intent)
    await _lifecycle.announce_started(intent)
    return JSONResponse({"success": True, "reference": reference, "tx_ref": reference,
                         "intentId": intent["intent_id"], "checkout_url": cashier_url,
                         "cashierUrl": cashier_url, "amount": amount_naira}, status_code=201)


@payment_router.post("/api/payment/opay/verify")
async def payment_verify_opay(request: Request):
    identity = await _payment_identity(request)
    body = await request.json()
    reference = str(body.get("reference") or body.get("tx_ref") or "").strip()
    if not reference:
        raise HTTPException(status_code=422, detail="Payment reference is required")
    col = _PAYMENT_DEPS["payment_intents_collection"]
    intent = await col.find_one({"reference": reference, "method": "opay"}) or await _lifecycle.restore(reference, "opay")
    if not intent:
        raise HTTPException(status_code=404, detail="OPay payment reference was not found")
    if intent.get("user_id") != identity["typed_id"] or intent.get("role") != identity["role"]:
        raise HTTPException(status_code=403, detail="Payment does not belong to this account")
    if intent.get("status") in {"approved", "active", "completed"}:
        return JSONResponse({"verified": True, "status": "SUCCESS", "already_processed": True,
                             "settlement": {"already_processed": True},
                             "message": "This payment has already been processed."})
    cfg = await _opay_settings()
    status_payload = {"country": _opay_intent_country(intent), "reference": reference}
    signature = _opay_signature(status_payload, str(cfg.get("secret_key") or ""))
    endpoint = _opay_base(cfg) + "/api/v1/international/cashier/status"
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(endpoint, content=_opay_body(status_payload), headers={
                "Authorization": "Bearer " + signature,
                "MerchantId": str(cfg.get("merchant_id") or ""),
                "Content-Type": "application/json", "Accept": "application/json",
            })
        result = response.json() if response.content else {}
        result = result if isinstance(result, dict) else {}
    except Exception as exc:
        _PAYMENT_DEPS["logger"].exception("[OPay] status verification failed")
        raise HTTPException(status_code=502, detail="Unable to verify payment with OPay") from exc
    data = result.get("data") if isinstance(result, dict) else {}
    data = data if isinstance(data, dict) else {}
    status = str(data.get("status") or "").upper()
    paid_minor = int(float((data.get("amount") or {}).get("total") or 0))
    currency = str((data.get("amount") or {}).get("currency") or "NGN").upper()
    valid = (response.status_code == 200 and result.get("code") == "00000"
             and status == "SUCCESS" and currency == "NGN"
             and paid_minor == int(intent.get("amount_minor") or round(float(intent.get("amount") or 0) * 100))
             and str(data.get("reference") or "") == reference)
    if valid:
        settlement = await _settle_verified_gateway_intent(intent, data)
        return JSONResponse({"verified": True, "status": status, "reference": reference,
                             "settlement": settlement,
                             "message": "Payment verified and your account has been activated."})
    return JSONResponse({"verified": False, "status": status or "UNKNOWN", "reference": reference,
                         "can_resume": _lifecycle.can_resume(intent), "can_cancel": _lifecycle.can_cancel(intent),
                         "message": "OPay has not confirmed a matching successful payment."})


@payment_router.post("/api/payment/opay/callback")
async def payment_opay_callback(request: Request):
    """Acknowledge callbacks only after independently verifying the OPay status API."""
    body = await request.json()
    payload = body.get("payload") if isinstance(body, dict) else None
    reference = str((payload or {}).get("reference") or "").strip() if isinstance(payload, dict) else ""
    if not reference:
        raise HTTPException(status_code=400, detail="Missing OPay payment reference")
    col = _PAYMENT_DEPS.get("payment_intents_collection")
    intent = await col.find_one({"reference": reference, "method": "opay"}) if col is not None else None
    if not intent and str(payload.get("status") or "").upper() == "SUCCESS":
        # Paid after the customer cancelled or the intent aged out: bring it back so the money is credited.
        intent = await _lifecycle.restore(reference, "opay")
    if not intent:
        raise HTTPException(status_code=404, detail="Unknown OPay payment reference")
    cfg = await _opay_settings()
    secret = str(cfg.get("secret_key") or "")
    callback_amount = str(payload.get("amount") or "")
    callback_currency = str(payload.get("currency") or "").upper()
    callback_refunded = "t" if payload.get("refunded") is True else "f"
    callback_content = '{{Amount:"{}",Currency:"{}",Reference:"{}",Refunded:{},Status:"{}",Timestamp:"{}",Token:"{}",TransactionID:"{}"}}'.format(
        callback_amount, callback_currency, reference, callback_refunded,
        str(payload.get("status") or ""), str(payload.get("timestamp") or ""),
        str(payload.get("token") or ""), str(payload.get("transactionId") or ""),
    )
    expected_callback_sig = hmac.new(secret.encode("utf-8"), callback_content.encode("utf-8"), hashlib.sha3_512).hexdigest()
    supplied_callback_sig = str(body.get("sha512") or "")
    if not secret or not supplied_callback_sig or not hmac.compare_digest(expected_callback_sig.lower(), supplied_callback_sig.lower()):
        raise HTTPException(status_code=401, detail="Invalid OPay callback signature")
    status_payload = {"country": _opay_intent_country(intent), "reference": reference}
    signature = _opay_signature(status_payload, secret)
    endpoint = _opay_base(cfg) + "/api/v1/international/cashier/status"
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(endpoint, content=_opay_body(status_payload), headers={
            "Authorization": "Bearer " + signature, "MerchantId": str(cfg.get("merchant_id") or ""),
            "Content-Type": "application/json", "Accept": "application/json",
        })
    result = response.json() if response.content else {}
    result = result if isinstance(result, dict) else {}
    data = result.get("data") if isinstance(result, dict) else {}
    data = data if isinstance(data, dict) else {}
    amt = data.get("amount") or {}
    verified = (response.status_code == 200 and result.get("code") == "00000"
                and str(data.get("status") or "").upper() == "SUCCESS"
                and str(amt.get("currency") or "NGN").upper() == "NGN"
                and int(float(amt.get("total") or 0)) == int(intent.get("amount_minor") or 0)
                and str(data.get("reference") or "") == reference)
    if verified:
        await _settle_verified_gateway_intent(intent, data)
    return JSONResponse({"success": True})
# SECTION END: 12. AUTHENTICATED PAYMENT API — single route owner


# ==============================================================================
# SECTION START: Open payments: continue, cancel, and the last check before an intent is discarded
# ==============================================================================

async def _flutterwave_secret() -> str:
    settings_col = _PAYMENT_DEPS.get("platform_settings_collection")
    saved = await settings_col.find_one({"key": "platform"}) if settings_col is not None else None
    return str(dict((saved or {}).get("flutterwave") or {}).get("secret_key") or os.getenv("FLUTTERWAVE_SECRET_KEY", "") or "")


async def _probe_gateway_intent(intent: Dict[str, Any]) -> str:
    """Ask the gateway whether an open checkout was paid: "paid", "unpaid" or "unknown".

    A paid intent is settled here, so neither a cancellation nor the automatic ageing
    can ever discard money the customer has already sent.
    """
    method = _lifecycle.method_of(intent)
    reference = str(intent.get("reference") or intent.get("tx_ref") or "")
    if not reference:
        return "unpaid"
    try:
        if method == "opay":
            cfg = await _opay_settings()
            if not (cfg.get("merchant_id") and cfg.get("secret_key")):
                return "unknown"
            status_payload = {"country": _opay_intent_country(intent), "reference": reference}
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.post(
                    _opay_base(cfg) + "/api/v1/international/cashier/status", content=_opay_body(status_payload),
                    headers={"Authorization": "Bearer " + _opay_signature(status_payload, str(cfg["secret_key"])),
                             "MerchantId": str(cfg["merchant_id"]),
                             "Content-Type": "application/json", "Accept": "application/json"})
            result = response.json() if response.content else {}
            result = result if isinstance(result, dict) else {}
            data = result.get("data") if isinstance(result.get("data"), dict) else {}
            if response.status_code != 200 or result.get("code") != "00000":
                return "unknown"                      # wrong credentials or OPay unavailable: decide nothing
            amount = data.get("amount") or {}
            paid = (str(data.get("status") or "").upper() == "SUCCESS"
                    and str(amount.get("currency") or "NGN").upper() == "NGN"
                    and int(float(amount.get("total") or 0)) == int(intent.get("amount_minor") or round(float(intent.get("amount") or 0) * 100))
                    and str(data.get("reference") or "") == reference)
            if not paid:
                # PENDING: the customer is in the middle of paying at OPay — neither paid nor safely unpaid yet.
                still_paying = str(data.get("status") or "").upper() == "PENDING"
                closes = _lifecycle.checkout_closes_at(intent)
                return "unknown" if still_paying and closes and closes > _lifecycle.now_utc() else "unpaid"
            await _settle_verified_gateway_intent(intent, data)
            return "paid"
        if method == "flutterwave":
            secret = await _flutterwave_secret()
            if not secret:
                return "unknown"
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.get("https://api.flutterwave.com/v3/transactions/verify_by_reference",
                                            params={"tx_ref": reference}, headers={"Authorization": "Bearer " + secret})
            result = response.json() if response.content else {}
            result = result if isinstance(result, dict) else {}
            data = result.get("data") if isinstance(result.get("data"), dict) else {}
            if response.status_code in (400, 404):
                return "unpaid"                       # no transaction was ever made with this reference
            if response.status_code != 200:
                return "unknown"
            paid = (result.get("status") == "success" and str(data.get("status") or "").lower() == "successful"
                    and str(data.get("tx_ref") or "") == reference and str(data.get("currency") or "").upper() == "NGN"
                    and abs(float(data.get("amount") or 0) - float(intent.get("amount") or 0)) < 0.01)
            if not paid:
                return "unpaid"
            if str(intent.get("method") or "").lower() == "flutterwave" and intent.get("payment_type"):
                await _settle_verified_gateway_intent(intent, {"transactionId": str(data.get("id") or "")})
            else:
                # A card top-up from an earlier dashboard version: hold it for an administrator.
                await _PAYMENT_DEPS["payment_intents_collection"].update_one(
                    {"_id": intent["_id"], "status": intent.get("status")},
                    {"$set": {"status": "pending_review", "gateway_verified": True, "method": "flutterwave",
                              "gateway_transaction_id": str(data.get("id") or ""),
                              "admin_note": "Paid at Flutterwave but never credited — confirm to credit the customer.",
                              "updated_at": _lifecycle.now_utc()}})
            return "paid"
    except HTTPException:
        return "unknown"
    except Exception:
        _PAYMENT_DEPS["logger"].exception("[payments] gateway check failed for %s", reference)
        return "unknown"
    return "unpaid"


async def _own_intent(identity: Dict[str, Any], reference: str) -> Dict[str, Any]:
    col = _PAYMENT_DEPS["payment_intents_collection"]
    if col is None:
        raise HTTPException(status_code=503, detail="Payment intent storage is unavailable")
    intent = await col.find_one({"$and": [_lifecycle.reference_filter(reference), _lifecycle.owner_filter(identity["aliases"])]})
    if not intent:
        raise HTTPException(status_code=404, detail="This payment was not found. It may already have been cancelled.")
    return intent


@payment_router.get("/api/payment/intents/open")
async def payment_open_intents(request: Request):
    """The caller's payments that are still in progress, each with what can be done about it."""
    identity = await _payment_identity(request)
    col = _PAYMENT_DEPS["payment_intents_collection"]
    if col is None:
        return JSONResponse({"success": True, "intents": []})
    # Anything this account abandoned is withdrawn before the list is built.
    await _lifecycle.sweep(owner_ids=identity["aliases"], limit=50)
    now = _lifecycle.now_utc()
    docs = await col.find({"$and": [
        _lifecycle.owner_filter(identity["aliases"]),
        {"status": {"$in": list(_lifecycle.AWAITING) + list(_lifecycle.REVIEW) + ["processing"]}},
    ]}).sort("created_at", -1).limit(50).to_list(length=50)
    return JSONResponse({
        "success": True,
        "intents": [_lifecycle.customer_view(doc, now) for doc in docs],
        "bank_window_hours": round(_lifecycle.bank_ttl().total_seconds() / 3600),
        "gateway_window_minutes": round(_lifecycle.gateway_ttl().total_seconds() / 60),
    })


@payment_router.post("/api/payment/intents/{reference}/resume")
async def payment_resume_intent(reference: str, request: Request):
    """Continue a payment that was started and left: where to send the customer next."""
    identity = await _payment_identity(request)
    intent = await _own_intent(identity, reference)
    now = _lifecycle.now_utc()
    view = _lifecycle.customer_view(intent, now)
    stage = view["stage"]
    if stage == "settled":
        return JSONResponse({"success": True, "action": "settled", "intent": view,
                             "message": "This payment has already been confirmed."})
    if stage in ("under_review", "processing"):
        return JSONResponse({"success": True, "action": "under_review", "intent": view,
                             "message": "Your receipt is already with our team. You will be notified once it is confirmed."})
    if stage != "awaiting_payment":
        raise HTTPException(status_code=409, detail="This payment is closed. Start a new payment instead.")
    method = view["method"]
    restart = {"success": True, "action": "restart", "intent": view, "payment_type": view["payment_type"],
               "plan": view["plan"], "tokens": view["tokens"], "method": method}
    if method in _lifecycle.GATEWAYS:
        verdict = await _probe_gateway_intent(intent)
        if verdict == "paid":
            return JSONResponse({"success": True, "action": "settled", "intent": view,
                                 "message": "Your payment was received and your account has been updated."})
        link = str(intent.get("checkout_url") or intent.get("cashier_url") or "")
        closes = _lifecycle.checkout_closes_at(intent)
        if link and closes and closes - now > timedelta(minutes=2):
            return JSONResponse({"success": True, "action": "redirect", "checkout_url": link, "intent": view})
        if verdict == "unknown":
            raise HTTPException(status_code=503, detail="We could not reach the payment provider to check this payment. Please try again in a moment.")
        # The hosted checkout page has closed and nothing was paid: start a fresh one for the same item.
        await _lifecycle.withdraw(intent, "checkout_expired", identity["typed_id"])
        return JSONResponse({**restart, "message": "That checkout page has expired. A new one is being opened for the same item."})
    if _lifecycle.is_abandoned(intent, now):
        await _lifecycle.withdraw(intent, "abandoned", "ageing")
        return JSONResponse({**restart, "message": "That payment request had expired. A new one is being opened for the same item."})
    # The receipt upload accepts the intent id or, for records without one, the payment reference.
    return JSONResponse({"success": True, "action": "bank_transfer", "intent": view,
                         "intentId": str(intent.get("intent_id") or view["reference"]), "reference": view["reference"],
                         "amount": view["amount"], "tokens": view["tokens"], "plan": view["plan"]})


@payment_router.post("/api/payment/intents/{reference}/cancel")
async def payment_cancel_intent(reference: str, request: Request):
    """Cancel an unpaid payment completely: the intent, its history line and its notifications are removed
    from the customer's dashboard and from the administrators' register."""
    identity = await _payment_identity(request)
    intent = await _own_intent(identity, reference)
    stage = _lifecycle.stage_of(intent)
    if stage == "settled":
        raise HTTPException(status_code=409, detail="This payment has already been confirmed and cannot be cancelled.")
    if stage in ("under_review", "processing"):
        raise HTTPException(status_code=409, detail="Your receipt has been submitted and is being reviewed, so this payment can no longer be cancelled here. Contact support if it was sent in error.")
    if stage != "awaiting_payment":
        return JSONResponse({"success": True, "cancelled": True, "reference": reference, "message": "This payment was already closed."})
    if _lifecycle.method_of(intent) in _lifecycle.GATEWAYS:
        verdict = await _probe_gateway_intent(intent)
        if verdict == "paid":
            raise HTTPException(status_code=409, detail="This payment has just been confirmed by the payment provider, so it was not cancelled. Your account has been updated.")
        if verdict == "unknown":
            closes = _lifecycle.checkout_closes_at(intent)
            if closes and closes > _lifecycle.now_utc():
                raise HTTPException(status_code=409, detail="The payment provider reports that this payment is still being processed. Wait a moment, then try again.")
            raise HTTPException(status_code=503, detail="We could not reach the payment provider to confirm that nothing was paid. Please try again in a moment.")
    if not await _lifecycle.withdraw(intent, "cancelled_by_customer", identity["typed_id"]):
        raise HTTPException(status_code=409, detail="This payment changed while it was being cancelled. Refresh and try again.")
    return JSONResponse({"success": True, "cancelled": True, "reference": _lifecycle.reference_of(intent),
                         "message": "Payment cancelled. Nothing was charged and it has been removed from your account."})


@payment_router.post("/api/payment/bank-transfer/intent")
async def payment_create_bank_transfer_intent(request: Request):
    identity = await _payment_identity(request)
    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON body") from exc
    payment_type = str(body.get("paymentType") or body.get("payment_type") or "").strip().upper()
    selected_plan = str(body.get("selectedPlan") or body.get("selected_plan") or body.get("plan_key") or "").strip()
    tokens = body.get("tokens")
    level = body.get("level") or identity["level"]
    role = identity["role"]
    if payment_type == "SUBSCRIPTION":
        if role not in _PAYMENT_DEPS["SUBSCRIPTION_ELIGIBLE_ROLES"]:
            raise HTTPException(status_code=403, detail="This role is not eligible for subscriptions")
    elif payment_type == "TOKEN_PURCHASE":
        if role not in _PAYMENT_DEPS["TOKEN_ELIGIBLE_ROLES"]:
            raise HTTPException(status_code=403, detail="This role is not eligible for token purchases")
    else:
        raise HTTPException(status_code=400, detail="paymentType must be SUBSCRIPTION or TOKEN_PURCHASE")
    try:
        resolved = pricing_service.resolve_payment_intent(
            role=role, payment_type=payment_type, selected_plan=selected_plan,
            tokens=tokens, level=level, country_code=identity.get("country"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    now = _PAYMENT_DEPS["MongoSerializer"].now_utc()
    col = _PAYMENT_DEPS["payment_intents_collection"]
    if col is None:
        raise HTTPException(status_code=503, detail="Payment intent storage is unavailable")
    # One open bank transfer per item: asking again for the same plan continues the
    # payment already started instead of leaving a second, abandoned intent behind.
    plan_key = resolved.get("plan_key") or selected_plan
    async for existing in col.find({"$and": [
            {"user_id": identity["typed_id"], "role": role, "method": "bank_transfer",
             "payment_type": payment_type, "plan": plan_key},
            _lifecycle.abandonable_filter()]}).sort("created_at", -1).limit(5):
        if (_lifecycle.can_resume(existing, now) and existing.get("intent_id")
                and float(existing.get("amount") or 0) == float(int(resolved["amount"]))
                and (existing.get("tokens") or 0) == (resolved.get("tokens") or 0)):
            return JSONResponse({
                "success": True, "intentId": existing["intent_id"], "intent_id": existing["intent_id"],
                "reference": existing.get("reference"), "ref": existing.get("reference"),
                "tx_ref": existing.get("tx_ref") or existing.get("reference"),
                "amount": existing.get("amount"), "tokens": existing.get("tokens"),
                "status": "pending", "resumed": True,
            })
    reference = f"ENST-{now.strftime('%Y%m%d')}-{secrets.token_hex(5).upper()}"
    intent_id = secrets.token_hex(12)
    intent = {
        "intent_id": intent_id, "reference": reference, "tx_ref": reference,
        "payment_type": payment_type, "paymentType": payment_type,
        "selected_plan": resolved.get("plan_key") or selected_plan,
        "selectedPlan": resolved.get("plan_key") or selected_plan,
        "plan": resolved.get("plan_key") or selected_plan,
        "role": role, "user_type": role, "level": level, "country": identity.get("country"),
        "tokens": resolved.get("tokens"), "amount": int(resolved["amount"]),
        "user_id": identity["typed_id"], "unique_id": identity["typed_id"],
        "public_id_field": identity["id_field"], "status": "pending",
        "method": "bank_transfer", "created_at": now,
        "expires_at": now + _lifecycle.bank_ttl(),
    }
    await col.insert_one(intent)
    await _lifecycle.announce_started(intent)
    return JSONResponse({
        "success": True, "intentId": intent_id, "intent_id": intent_id,
        "reference": reference, "ref": reference, "tx_ref": reference,
        "amount": intent["amount"], "tokens": intent["tokens"], "status": "pending",
    }, status_code=201)


@payment_router.post("/api/payment/bank-transfer/receipt")
async def payment_upload_bank_transfer_receipt(request: Request):
    identity = await _payment_identity(request)
    try:
        form = await request.form()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid multipart form data") from exc
    intent_id = str(form.get("intentId") or form.get("intent_id") or form.get("tx_ref") or "").strip()
    receipt_file = form.get("receiptFile") or form.get("file")
    if not intent_id:
        raise HTTPException(status_code=400, detail="intentId is required")
    if receipt_file is None or not callable(getattr(receipt_file, "read", None)):
        raise HTTPException(status_code=400, detail="A receipt file is required")

    col = _PAYMENT_DEPS["payment_intents_collection"]
    intent = await col.find_one({"intent_id": intent_id, "user_id": identity["typed_id"]})
    if intent is None:
        intent = await col.find_one({"tx_ref": intent_id, "user_id": identity["typed_id"]})
    if intent is None:
        raise HTTPException(status_code=404, detail="Payment intent not found")
    if str(intent.get("role") or intent.get("user_type") or "").lower() != identity["role"]:
        raise HTTPException(status_code=403, detail="Payment intent does not belong to this role")
    if intent.get("status") != "pending":
        raise HTTPException(status_code=409, detail="This payment intent has already been submitted or is not pending")
    if _lifecycle.is_abandoned(intent):
        raise HTTPException(status_code=410, detail="This payment intent has expired. Create a new payment request.")

    filename = receipt_file.filename or ""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in {"pdf", "png", "jpg", "jpeg"}:
        raise HTTPException(status_code=400, detail="Only PDF, PNG, JPG and JPEG files are accepted")
    content = await receipt_file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded receipt is empty")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Receipt file must be under 10 MB")

    uploader = _PAYMENT_DEPS.get("upload_to_cloudinary")
    if not callable(uploader):
        raise HTTPException(status_code=503, detail="Receipt upload service is not configured")
    try:
        uploaded = await uploader(content, folder=f"{identity['role']}_receipts", resource_type="auto")
        receipt_url = uploaded.get("secure_url") or uploaded.get("url") if isinstance(uploaded, dict) else str(uploaded or "")
    except Exception as exc:
        _PAYMENT_DEPS["logger"].exception("[pricing_module] receipt upload failed")
        raise HTTPException(status_code=502, detail="Receipt upload failed; please retry") from exc
    if not receipt_url:
        raise HTTPException(status_code=502, detail="Receipt upload did not return a valid file URL")

    now = _PAYMENT_DEPS["MongoSerializer"].now_utc()
    claimed = await col.update_one(
        {"_id": intent["_id"], "status": "pending"},
        {"$set": {"status": "pending_review", "receipt_url": receipt_url,
                  "uploaded_by": identity["typed_id"], "submitted_at": now,
                  "uploaded_at": now, "updated_at": now}},
    )
    if not getattr(claimed, "modified_count", 0):
        raise HTTPException(status_code=409, detail="This payment receipt has already been submitted")
    # A receipt is on file: the payment is no longer "not completed" and is exempt from ageing.
    await _lifecycle.clear_open_notice(intent)
    tx_col = _PAYMENT_DEPS.get("transactions_collection")
    if tx_col is not None:
        await tx_col.insert_one({
            "user_id": identity["typed_id"], "unique_id": identity["typed_id"],
            "user_type": identity["role"],
            "type": "subscription" if intent.get("payment_type") == "SUBSCRIPTION" else "token_purchase",
            "plan": intent.get("plan") or intent.get("selected_plan"),
            "tokens": intent.get("tokens"), "amount": intent.get("amount", 0),
            "reference": intent.get("reference"), "tx_ref": intent.get("tx_ref"),
            "intent_id": intent_id, "receipt_url": receipt_url,
            "status": "pending_review", "created_at": now,
        })
    notif_col = _PAYMENT_DEPS.get("notifications_collection")
    if notif_col is not None:
        try:
            await notif_col.insert_one({
                "user_id": identity["typed_id"], "unique_id": identity["typed_id"],
                "user_type": identity["role"], "type": "payment_submitted",
                "title": "Payment Receipt Submitted",
                "message": f"Your payment receipt ({intent.get('reference')}) is under review.",
                "tx_ref": intent.get("tx_ref") or intent.get("reference"),
                "reference_id": intent.get("reference"),
                "read": False, "created_at": now,
            })
        except Exception as exc:
            _PAYMENT_DEPS["logger"].warning("[pricing_module] payment notification failed: %s", exc)
    return JSONResponse({
        "success": True, "reference": intent.get("reference"),
        "tx_ref": intent.get("tx_ref"), "receipt_url": receipt_url,
        "status": "pending_review", "message": "Receipt submitted for admin verification",
    })


def register_pricing_routes(app: FastAPI) -> None:
    """
    Register public (unauthenticated) pricing API routes on an existing
    FastAPI application.

    Does not create a new FastAPI() instance, does not conflict with any
    existing routes, and does not touch middleware or auth.
    """

    @app.get("/api/public/pricing/registration-config", tags=["Pricing"], summary="Get registration token cost configuration")
    async def get_public_registration_config() -> JSONResponse:
        return JSONResponse({"registration_costs": copy.deepcopy(pricing_service._registration_costs), "bio_update_costs": copy.deepcopy(pricing_service._bio_update_costs), "levels": list(CANONICAL_LEVELS), "level_labels": list(PLAYER_LEVELS_CONFIG)})

    @app.get("/api/public/pricing/registration-cost", tags=["Pricing"], summary="Get DCO registration token cost")
    async def get_public_registration_cost(role: str = Query(...), level: str = Query(...)) -> JSONResponse:
        try:
            cost = pricing_service.get_registration_cost(role, level)
            canonical = pricing_service.normalize_level(level)
        except ValueError as exc:
            return JSONResponse(status_code=400, content={"error": "invalid_input", "message": str(exc)})
        return JSONResponse({"role": role.lower().strip(), "level": canonical, "cost": cost})

    @app.get("/api/public/pricing/bulk-player-stats-quote", tags=["Pricing"], summary="Quote multiple player stats requests")
    async def get_public_bulk_player_stats_quote(levels: str = Query(""), heatmap_flags: str = Query("")) -> JSONResponse:
        level_items = [v.strip() for v in levels.split(",") if v.strip()]
        flags = [v.strip() == "1" for v in heatmap_flags.split(",")]
        try:
            lines = [pricing_service.get_player_stats_request_quote(level, flags[i] if i < len(flags) else False) for i, level in enumerate(level_items)]
        except ValueError as exc:
            return JSONResponse(status_code=400, content={"error": "invalid_input", "message": str(exc)})
        return JSONResponse({"count": len(lines), "lines": lines, "total": sum(int(line["total"]) for line in lines)})

    @app.get("/api/public/pricing/player-stats-quote", tags=["Pricing"], summary="Quote player stats request")
    async def get_public_player_stats_quote(level: str = Query(...), heatmap: bool = Query(False)) -> JSONResponse:
        try:
            quote = pricing_service.get_player_stats_request_quote(level, heatmap)
        except ValueError as exc:
            return JSONResponse(status_code=400, content={"error": "invalid_input", "message": str(exc)})
        return JSONResponse(quote)

    @app.get(
        "/api/public/pricing/plans",
        tags=["Pricing"],
        summary="Get subscription plans for a role",
    )
    async def get_public_subscription_plans(
        role: str = Query(..., description="User role: player, club, scout, agent, dco"),
        level: Optional[str] = Query(None, description="Player/club level (required for player and club roles)"),
        country: Optional[str] = Query(None, description="ISO-3166-1 alpha-2 country code for localised pricing"),
    ) -> JSONResponse:
        """
        Returns the ordered subscription plan list for a role, with amounts
        adjusted for the optional country multiplier.

        Always returns HTTP 200. Returns an empty ``plans`` list for unknown roles.
        """
        try:
            plans = pricing_service.get_subscription_plans(
                role=role,
                level=level,
                country_code=country,
            )
        except ValueError as exc:
            return JSONResponse(
                status_code=400,
                content={"error": "invalid_input", "message": str(exc)},
            )
        return JSONResponse(
            content={
                "role":    role.lower().strip(),
                "level":   level,
                "country": country,
                "plans":   plans,
            },
            status_code=200,
        )

    @app.get(
        "/api/public/pricing/packages",
        tags=["Pricing"],
        summary="Get token packages for a role",
    )
    async def get_public_token_packages(
        role: str = Query(..., description="User role: player, club, scout, agent, dco"),
        level: Optional[str] = Query(None, description="Player/club level (required for player and club roles)"),
        country: Optional[str] = Query(None, description="ISO-3166-1 alpha-2 country code for localised pricing"),
    ) -> JSONResponse:
        """
        Returns the token package list for a role, with prices adjusted for
        the optional country multiplier.

        Returns HTTP 400 if required parameters are missing or invalid.
        """
        try:
            packages = pricing_service.get_token_packages(
                role=role,
                level=level,
                country_code=country,
            )
        except ValueError as exc:
            return JSONResponse(
                status_code=400,
                content={"error": "invalid_input", "message": str(exc)},
            )
        return JSONResponse(
            content={
                "role":     role.lower().strip(),
                "level":    level,
                "country":  country,
                "packages": packages,
            },
            status_code=200,
        )

    @app.get(
        "/api/public/pricing/token-cost",
        tags=["Pricing"],
        summary="Get token cost for a user type and level",
    )
    async def get_public_token_cost(
        user_type: str = Query(..., description="User type: player, club, scout, agent, dco"),
        category: str = Query("other", description="Player/club level or 'other' for flat-rate roles"),
    ) -> JSONResponse:
        """
        Returns the integer token cost for a given user type and level/category.

        For flat-rate roles (scout, dco, agent) the category is ignored.
        """
        try:
            cost = pricing_service.get_token_cost(user_type=user_type, category=category)
        except ValueError as exc:
            return JSONResponse(
                status_code=400,
                content={"error": "invalid_input", "message": str(exc)},
            )
        return JSONResponse(
            content={
                "user_type": user_type.lower().strip(),
                "category":  category,
                "cost":      cost,
            },
            status_code=200,
        )

    @app.get(
        "/api/public/pricing/club-tracking-quote",
        tags=["Pricing"],
        summary="Get the full-price token quote for a club stats-tracking request",
    )
    async def get_public_club_tracking_quote(
        tracking_type: str = Query(..., description="club_only, club_and_players, player_only or no_tracking"),
        club_level: Optional[str] = Query(None, description="Requesting club's level"),
        player_levels: Optional[str] = Query(None, description="Comma-separated levels of the tracked players"),
        player_count: Optional[int] = Query(None, ge=0, le=500, description="Total tracked players (unknown levels are priced as 'other')"),
    ) -> JSONResponse:
        """
        Returns the itemised, undiscounted token cost for a club stats-tracking
        request. Used by the Match Centre for both new stats requests and
        match requests, so the frontend holds no token logic of its own.
        """
        levels = [part.strip() for part in (player_levels or "").split(",") if part.strip()]
        try:
            quote = pricing_service.quote_club_tracking(
                club_level=club_level,
                tracking_type=tracking_type,
                player_levels=levels,
                player_count=player_count,
            )
        except ValueError as exc:
            return JSONResponse(
                status_code=400,
                content={"error": "invalid_input", "message": str(exc), "detail": str(exc)},
            )
        return JSONResponse(content=quote, status_code=200)

    @app.get(
        "/api/public/pricing/config",
        tags=["Pricing"],
        summary="Get full public pricing configuration",
    )
    async def get_public_pricing_config(
        country: Optional[str] = Query(None, description="ISO-3166-1 alpha-2 country code"),
    ) -> JSONResponse:
        """
        Returns the complete public-facing pricing configuration: all
        subscription plans for all roles, all token packages, and the
        resolved country multiplier.

        Suitable for a pricing page that must display all tiers at once.
        """
        multiplier = pricing_service.get_country_multiplier(country or "NG")

        all_plans: Dict[str, Any] = {}
        for role in DEFAULT_SUBSCRIPTION_PLANS:
            if role in ("player", "club"):
                all_plans[role] = {}
                for lvl in CANONICAL_LEVELS:
                    all_plans[role][lvl] = pricing_service.get_subscription_plans(
                        role=role, level=lvl, country_code=country
                    )
            else:
                all_plans[role] = pricing_service.get_subscription_plans(
                    role=role, country_code=country
                )

        all_packages: Dict[str, Any] = {}
        for role in TOKEN_PACKAGES:
            if role in ("player", "club"):
                all_packages[role] = {}
                for lvl in CANONICAL_LEVELS:
                    all_packages[role][lvl] = pricing_service.get_token_packages(
                        role=role, level=lvl, country_code=country
                    )
            else:
                all_packages[role] = pricing_service.get_token_packages(
                    role=role, country_code=country
                )

        return JSONResponse(
            content={
                "country":             country,
                "country_multiplier":  multiplier,
                "subscription_plans":  all_plans,
                "token_packages":      all_packages,
                "token_costs":         copy.deepcopy(pricing_service._token_costs),
                "registration_costs":  copy.deepcopy(pricing_service._registration_costs),
                "bio_update_costs":    copy.deepcopy(pricing_service._bio_update_costs),
                "levels":              PLAYER_LEVELS_CONFIG,
                "canonical_levels":    list(CANONICAL_LEVELS),
                "plan_keys":           CANONICAL_PLAN_KEYS,
            },
            status_code=200,
        )



async def adjust_token_wallet(collection: Any, selector: Dict[str, Any], *, balance_delta: float = 0, locked_delta: float = 0, updated_at: Any = None, minimum_balance: Optional[float] = None):
    """Apply an atomic balance/locked adjustment; all wallet mutation primitives live here."""
    query = selector
    if minimum_balance is not None:
        query = {"$and": [selector, {"balance": {"$gte": minimum_balance}}]}
    increments: Dict[str, float] = {}
    if balance_delta: increments["balance"] = balance_delta
    if locked_delta: increments["locked"] = locked_delta
    update: Dict[str, Any] = {"$inc": increments}
    if updated_at is not None: update["$set"] = {"updated_at": updated_at}
    return await collection.update_one(query, update)


async def charge_wallet_once(collection: Any, wallet_id: Any, tokens: int, key: str, *, keep: int = 0) -> bool:
    """Take ``tokens`` from one wallet at most once per ``key``; ``keep`` tokens must stay behind.
    The wallet records the key in the same write, so a repeat returns True without a second debit."""
    result = await collection.update_one(
        {"_id": wallet_id, "paid_keys": {"$ne": key}, "balance": {"$gte": tokens + keep}},
        {"$inc": {"balance": -tokens}, "$addToSet": {"paid_keys": key},
         "$set": {"updated_at": datetime.now(timezone.utc)}})
    return bool(result.modified_count) or bool(await collection.find_one({"_id": wallet_id, "paid_keys": key}))


async def write_token_ledger(collection: Any, *, key: str, entity: str, owner_id: str, tokens: int,
                             kind: str, description: str, reference: str) -> bool:
    """Write one ledger entry per ``key``, however often it is called.

    ``kind``: "debit" (reserved or spent), "credit" (refunded) or "consume"
    (reserved tokens spent on completion; the balance does not change).
    Returns False if nothing new was written.
    """
    if collection is None or not tokens:
        return False
    now = datetime.now(timezone.utc)
    entry: Dict[str, Any] = {"type": kind, "description": description, "status": "completed", "created_at": now}
    if entity == "player":
        signed = f"+{tokens}" if kind == "credit" else f"-{tokens}"
        entry.update({"player_id": owner_id, "unique_id": owner_id, "user_type": "player", "amount": signed,
                      "tokens_credited" if kind == "credit" else "tokens_debited": tokens,
                      "reference_id": reference})
    else:
        entry.update({"club_id": owner_id, "user_id": owner_id, "entity": "club", "amount": 0,
                      "tokens": tokens, "reference": reference})
    result = await collection.update_one({"_id": key}, {"$setOnInsert": entry}, upsert=True)
    return bool(getattr(result, "upserted_id", None))
# SECTION END: Open payments: continue, cancel, and the last check before an intent is discarded


# ==============================================================================
# SECTION START: Central token-wallet accounting service. Database handles and platform
# identity helpers are injected by main.py to avoid circular imports.
# ==============================================================================
_TOKEN_WALLET_DEPENDENCIES: Dict[str, Any] = {}

def configure_token_wallet_dependencies(dependencies: Dict[str, Any]) -> None:
    required = ("TOKEN_ELIGIBLE_ROLES", "normalize_role", "role_collection", "ROLE_REGISTRY",
                "player_tokens_collection", "club_tokens_collection", "scout_tokens_collection",
                "dco_tokens_collection", "agent_tokens_collection", "transactions_collection",
                "notifications_collection", "MongoSerializer", "logger")
    missing = [name for name in required if name not in dependencies or dependencies[name] is None]
    if missing:
        raise RuntimeError("Token wallet service dependencies missing: " + ", ".join(missing))
    _TOKEN_WALLET_DEPENDENCIES.clear()
    _TOKEN_WALLET_DEPENDENCIES.update({name: dependencies[name] for name in required})
    globals().update(_TOKEN_WALLET_DEPENDENCIES)

async def credit_tokens(
    unique_id: str,
    user_type: str,
    amount: int,
    admin_id: str,
    reason: str,
) -> Dict[str, Any]:
    """
    Credit tokens to a supported platform user.

    Supported:
        - player
        - club
        - scout
        - dco
        - agent

    Unsupported:
        - supervisor
        - admin
    """

    try:
        user_type = normalize_role(user_type)
        if user_type not in TOKEN_ELIGIBLE_ROLES:
            raise ValueError(f"Token credits are not supported for '{user_type}' accounts.")

        _TOKEN_COLS = {
            "player": player_tokens_collection, "club": club_tokens_collection,
            "scout": scout_tokens_collection, "dco": dco_tokens_collection,
            "agent": agent_tokens_collection,
        }
        user_collection = role_collection(user_type)
        id_field = ROLE_REGISTRY[user_type]["id_field"]
        token_collection = _TOKEN_COLS[user_type]

        # Find user
        user = await user_collection.find_one({id_field: unique_id})

        if not user:
            raise ValueError(
                f"{user_type.capitalize()} not found with ID: {unique_id}"
            )

        user_object_id = user["_id"]

        # Find wallet
        token_record = await token_collection.find_one(
            {id_field: unique_id}
        )

        previous_balance = (
            token_record.get("balance", 0)
            if token_record
            else 0
        )

        if token_record is None:
            new_balance = amount
            expiry_date = MongoSerializer.now_utc() + timedelta(days=365)

            await token_collection.insert_one(
                {
                    id_field: unique_id,
                    "balance": new_balance,
                    "expiry_date": expiry_date,
                    "created_at": MongoSerializer.now_utc(),
                    "updated_at": MongoSerializer.now_utc(),
                }
            )

        else:
            new_balance = previous_balance + amount

            expiry_date = token_record.get("expiry_date")

            if expiry_date:
                expiry_date = MongoSerializer.ensure_timezone_aware(
                    expiry_date
                )

            if (
                not expiry_date
                or expiry_date < MongoSerializer.now_utc()
            ):
                expiry_date = (
                    MongoSerializer.now_utc() + timedelta(days=365)
                )

            await adjust_token_wallet(
                token_collection, {"_id": token_record["_id"]},
                balance_delta=amount, updated_at=MongoSerializer.now_utc(),
            )
            await token_collection.update_one(
                {"_id": token_record["_id"]},
                {"$set": {"expiry_date": expiry_date}},
            )

        # Transaction
        transaction = {
            "user_id": user_object_id,
            "unique_id": unique_id,
            "user_type": user_type,
            "type": "credit",
            "amount": amount,
            "description": f"Admin credit: {reason}",
            "balance_before": previous_balance,
            "balance_after": new_balance,
            "admin_id": admin_id,
            "status": "completed",
            "reference": f"ADMIN-CREDIT-{secrets.token_hex(8).upper()}",
            "created_at": MongoSerializer.now_utc(),
        }

        await transactions_collection.insert_one(transaction)

        # Notification
        await notifications_collection.insert_one(
            {
                "user_id": user_object_id,
                "unique_id": unique_id,
                "user_type": user_type,
                "title": "Tokens Credited",
                "message": (
                    f"{amount} tokens have been credited to your account. "
                    f"Reason: {reason}"
                ),
                "type": "token_credit",
                "read": False,
                "created_at": MongoSerializer.now_utc(),
            }
        )

        logger.info(
            f"Admin {admin_id} credited {amount} tokens to "
            f"{user_type}:{unique_id}. New balance: {new_balance}"
        )

        return {
            "success": True,
            "user_id": str(user_object_id),
            "unique_id": unique_id,
            "user_type": user_type,
            "previous_balance": previous_balance,
            "new_balance": new_balance,
            "amount_credited": amount,
            "expiry_date": MongoSerializer.serialize_value(expiry_date),
            "transaction_reference": transaction["reference"],
        }

    except Exception as e:
        logger.error(
            f"Error crediting tokens to {user_type}:{unique_id}: {e}"
        )
        raise


async def deduct_tokens(
    user_id: str,
    user_type: str,
    amount: int,
    admin_id: str,
    reason: str,
) -> Dict[str, Any]:
    """
    Deduct tokens from a supported platform user.

    Supported:
        - player
        - club
        - scout
        - agent
        - dco

    Unsupported:
        - supervisor
        - admin
    """

    try:
        user_type = normalize_role(user_type)
        if user_type not in TOKEN_ELIGIBLE_ROLES:
            raise ValueError(f"Token deductions are not supported for '{user_type}' accounts.")

        _TOKEN_COLS = {
            "player": player_tokens_collection, "agent": agent_tokens_collection,
            "club": club_tokens_collection, "scout": scout_tokens_collection,
            "dco": dco_tokens_collection,
        }
        collection = _TOKEN_COLS[user_type]

        # Fetch token wallet
        token_record = await collection.find_one(
            {f"{user_type}_id": user_id}
        )

        if not token_record:
            raise ValueError(
                f"No token wallet found for {user_type}."
            )

        current_balance = token_record.get("balance", 0)

        if current_balance < amount:
            raise ValueError(
                f"Insufficient balance. Current: {current_balance}, Required: {amount}"
            )

        new_balance = current_balance - amount

        # Update wallet balance
        debit_result = await adjust_token_wallet(
            collection, {"_id": token_record["_id"]}, balance_delta=-amount,
            updated_at=MongoSerializer.now_utc(), minimum_balance=amount,
        )
        if getattr(debit_result, "modified_count", 0) != 1:
            raise ValueError("Token balance changed while processing the debit")

        # Create transaction record
        transaction = {
            "user_id": user_id,
            "user_type": user_type,
            "type": "debit",
            "amount": amount,
            "description": f"Admin deduction: {reason}",
            "balance_before": current_balance,
            "balance_after": new_balance,
            "admin_id": admin_id,
            "status": "completed",
            "reference": f"ADMIN-DEBIT-{secrets.token_hex(8).upper()}",
            "created_at": MongoSerializer.now_utc(),
        }

        await transactions_collection.insert_one(transaction)

        # Notify user
        await notifications_collection.insert_one(
            {
                "user_id": user_id,
                "user_type": user_type,
                "title": "Tokens Deducted",
                "message": (
                    f"{amount} tokens have been deducted from your account.\n"
                    f"Reason: {reason}"
                ),
                "type": "token_debit",
                "read": False,
                "created_at": MongoSerializer.now_utc(),
            }
        )

        logger.info(
            f"Admin {admin_id} deducted {amount} tokens from "
            f"{user_type}:{user_id}. New balance: {new_balance}"
        )

        return {
            "success": True,
            "user_id": user_id,
            "user_type": user_type,
            "previous_balance": current_balance,
            "new_balance": new_balance,
            "amount_deducted": amount,
            "transaction_reference": transaction["reference"],
        }

    except Exception as e:
        logger.error(
            f"Error deducting tokens from {user_type}:{user_id}: {e}"
        )
        raise
# SECTION END: Central token-wallet accounting service. Database handles and platform


# ==============================================================================
# SECTION START: PUBLIC API
# ==============================================================================

__all__ = [
    # Data constants
    "CANONICAL_LEVELS",
    "CANONICAL_PLAN_KEYS",
    "PLAN_MONTHS",
    "LEVEL_ALIAS_MAP",
    "LEGACY_PLAN_ALIAS_MAP",
    "PLAYER_LEVELS_CONFIG",
    "DCO_REGISTRATION_TOKEN_COSTS",
    "DCO_BIO_UPDATE_TOKEN_COSTS",
    "POSITIONS_CONFIG",
    "COUNTRY_CODE_TO_NAME",
    "BANK_TRANSFER_DETAILS",
    # Token cost tables
    "PLAYER_STATS_REQUEST_TOKENS",
    "CLUB_STATS_REQUEST_TOKENS",
    "FLAT_TOKEN_COSTS",
    "MATCH_REQUEST_TOKEN_COSTS",
    "PLAYER_TOKEN_COSTS",
    "CLUB_TOKEN_COSTS",
    "SCOUT_TOKEN_COSTS",
    "DCO_TOKEN_COSTS",
    "AGENT_TOKEN_COSTS",
    "TOKEN_PACKAGES",
    # Subscription data
    "DEFAULT_SUBSCRIPTION_PRICES",
    "DEFAULT_SUBSCRIPTION_PLANS",
    # DCO / supervisor rates
    "DEFAULT_DCO_RATES",
    "DEFAULT_SUPERVISOR_RATES",
    # Admin settings
    "DEFAULT_ADMIN_SETTINGS",
    # Country pricing
    "DEFAULT_COUNTRY_MULTIPLIERS",
    "REGION_GROUPS",
    # Pure functions
    "normalize_level",
    "get_level_id_prefix",
    "normalize_plan_key",
    "get_token_cost",
    "adjust_token_wallet",
    "write_token_ledger",
    "configure_token_wallet_dependencies",
    "credit_tokens",
    "deduct_tokens",
    "get_country_multiplier",
    "apply_country_multiplier",
    "get_country_adjusted_price",
    # Service class + singleton
    "PricingService",
    "pricing_service",
    # Route registration (mirrors location_module pattern)
    "register_pricing_routes",
]
# SECTION END: PUBLIC API
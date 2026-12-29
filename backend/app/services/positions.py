"""
EnejiStats positions — the one place a playing position is named, grouped and displayed.

Two different facts are kept apart everywhere:

* the **registered profile**: one primary position and any number of secondary
  positions, shown as ``LB (CM, RM)``; the category (Goalkeeper, Defender,
  Midfielder, Attacker) is always derived from the primary position;
* the **match**: the position the player started in (from the club's matchday
  lineup) and every position the officer moved them to while tracking, shown
  as ``LB (CM)`` — start outside the bracket, changes inside.

Nothing here reads the database. Route modules import these helpers.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import json
import re
from typing import Any, Dict, Iterable, List, Optional

GOALKEEPER, DEFENDER, MIDFIELDER, ATTACKER = "Goalkeeper", "Defender", "Midfielder", "Attacker"
CATEGORIES: tuple = (GOALKEEPER, DEFENDER, MIDFIELDER, ATTACKER)

#: code -> (full name, category). Order is the order offered in every picker.
POSITION_CATALOGUE: Dict[str, tuple] = {
    "GK":  ("Goalkeeper", GOALKEEPER),
    "LB":  ("Left Back", DEFENDER),
    "LCB": ("Left Centre Back", DEFENDER),
    "CB":  ("Centre Back", DEFENDER),
    "RCB": ("Right Centre Back", DEFENDER),
    "RB":  ("Right Back", DEFENDER),
    "LWB": ("Left Wing Back", DEFENDER),
    "RWB": ("Right Wing Back", DEFENDER),
    "SW":  ("Sweeper", DEFENDER),
    "CDM": ("Central Defensive Midfielder", MIDFIELDER),
    "LDM": ("Left Defensive Midfielder", MIDFIELDER),
    "RDM": ("Right Defensive Midfielder", MIDFIELDER),
    "DM":  ("Defensive Midfielder", MIDFIELDER),
    "CM":  ("Central Midfielder", MIDFIELDER),
    "LCM": ("Left Central Midfielder", MIDFIELDER),
    "RCM": ("Right Central Midfielder", MIDFIELDER),
    "CAM": ("Central Attacking Midfielder", MIDFIELDER),
    "AM":  ("Attacking Midfielder", MIDFIELDER),
    "LM":  ("Left Midfielder", MIDFIELDER),
    "RM":  ("Right Midfielder", MIDFIELDER),
    "LW":  ("Left Winger", ATTACKER),
    "RW":  ("Right Winger", ATTACKER),
    "SS":  ("Second Striker", ATTACKER),
    "CF":  ("Centre Forward", ATTACKER),
    "ST":  ("Striker", ATTACKER),
    "LS":  ("Left Striker", ATTACKER),
    "RS":  ("Right Striker", ATTACKER),
}

#: Category -> codes, for /api/config/positions and every registration picker.
POSITIONS_CONFIG: Dict[str, List[str]] = {
    category: [code for code, (_name, group) in POSITION_CATALOGUE.items() if group == category]
    for category in CATEGORIES
}

_CODE_ALIASES = {
    "G": "GK", "GOALIE": "GK", "D": "CB", "DF": "CB", "DEF": "CB", "M": "CM", "MF": "CM", "MID": "CM",
    "F": "CF", "FW": "CF", "FWD": "CF", "LF": "LW", "RF": "RW", "LWF": "LW", "RWF": "RW", "B2B": "CM",
    "IF": "SS", "DMF": "CDM", "CMF": "CM", "AMF": "CAM", "LMF": "LM", "RMF": "RM", "LCDM": "LDM", "RCDM": "RDM",
    "LAM": "CAM", "RAM": "CAM", "LCF": "LS", "RCF": "RS",
}
_NAME_ALIASES = {
    "goalkeeper": "GK", "goal keeper": "GK", "keeper": "GK",
    "left back": "LB", "left full back": "LB", "left fullback": "LB",
    "right back": "RB", "right full back": "RB", "right fullback": "RB",
    "left centre back": "LCB", "left center back": "LCB", "right centre back": "RCB", "right center back": "RCB",
    "centre back": "CB", "center back": "CB", "central defender": "CB", "centre half": "CB", "defender": "CB",
    "left wing back": "LWB", "right wing back": "RWB", "sweeper": "SW",
    "defensive midfielder": "CDM", "central defensive midfielder": "CDM", "holding midfielder": "CDM",
    "left defensive midfielder": "LDM", "right defensive midfielder": "RDM",
    "central midfielder": "CM", "centre midfielder": "CM", "center midfielder": "CM", "midfielder": "CM",
    "left central midfielder": "LCM", "right central midfielder": "RCM",
    "attacking midfielder": "CAM", "central attacking midfielder": "CAM",
    "left midfielder": "LM", "right midfielder": "RM", "left mid": "LM", "right mid": "RM",
    "left winger": "LW", "left wing": "LW", "right winger": "RW", "right wing": "RW",
    "second striker": "SS", "centre forward": "CF", "center forward": "CF", "forward": "CF",
    "striker": "ST", "attacker": "ST", "left striker": "LS", "right striker": "RS",
}
_CATEGORY_ALIASES = {
    "goalkeeper": GOALKEEPER, "goalkeepers": GOALKEEPER, "gk": GOALKEEPER,
    "defender": DEFENDER, "defenders": DEFENDER, "defence": DEFENDER, "defense": DEFENDER,
    "midfielder": MIDFIELDER, "midfielders": MIDFIELDER, "midfield": MIDFIELDER,
    "attacker": ATTACKER, "attackers": ATTACKER, "attack": ATTACKER, "forward": ATTACKER, "forwards": ATTACKER,
}
HALF_SECONDS = 45 * 60
_SLOT_SUFFIX = re.compile(r"[-_ ]?\d+$")


def canonical(value: Any) -> str:
    """The catalogue code for a code, a lineup slot (``LCM-1``) or a full name; '' when unknown."""
    raw = " ".join(str(value or "").replace("_", " ").split())
    if not raw:
        return ""
    code = _SLOT_SUFFIX.sub("", raw).upper().replace(" ", "")
    if code in POSITION_CATALOGUE:
        return code
    if code in _CODE_ALIASES:
        return _CODE_ALIASES[code]
    return _NAME_ALIASES.get(raw.lower().replace("-", " "), "")


def code_or_raw(value: Any) -> str:
    """Canonical code, or the stored text unchanged for a legacy value outside the catalogue."""
    return canonical(value) or str(value or "").strip()


def is_valid(value: Any) -> bool:
    return bool(canonical(value))


def label(value: Any) -> str:
    code = canonical(value)
    return POSITION_CATALOGUE[code][0] if code else str(value or "").strip()


def category_of(value: Any) -> str:
    """Goalkeeper / Defender / Midfielder / Attacker for a position (or a category name); '' when unknown."""
    code = canonical(value)
    if code:
        return POSITION_CATALOGUE[code][1]
    return _CATEGORY_ALIASES.get(str(value or "").strip().lower(), "")


def is_goalkeeper(value: Any) -> bool:
    return category_of(value) == GOALKEEPER


def search_terms(values: Any) -> List[str]:
    """Every stored value that satisfies a position filter.

    A category ("Attacker", or the older "Forward") matches all of its position codes and the
    category name itself; a position code or name matches that code. Unknown text is kept as typed.
    """
    items = values if isinstance(values, (list, tuple, set)) else [values]
    out: List[str] = []
    for item in items:
        text = str(item or "").strip()
        if not text or text.lower() == "all":
            continue
        code = canonical(text)
        category = "" if code and text.lower() not in _CATEGORY_ALIASES else _CATEGORY_ALIASES.get(text.lower(), "")
        if category:
            out.extend(POSITIONS_CONFIG[category])
            out.append(category)
            if category == ATTACKER:
                out.append("Forward")  # records saved before the category was renamed
        elif code:
            out.append(code)
            out.append(POSITION_CATALOGUE[code][0])
        else:
            out.append(text)
    return list(dict.fromkeys(out))


_SEARCH_FIELDS = ("primary_position", "preferred_position", "preferredPosition", "position", "position_category", "positionCategory")


def search_clauses(values: Any) -> List[Dict[str, Any]]:
    """MongoDB ``$or`` clauses for a position filter: exact, case-insensitive matches only."""
    terms = search_terms(values)
    if not terms:
        return []
    pattern = "^(" + "|".join(re.escape(term) for term in terms) + ")$"
    return [{field: {"$regex": pattern, "$options": "i"}} for field in _SEARCH_FIELDS]


def as_list(value: Any) -> List[str]:
    """A list from a list, a JSON array string or a comma separated string."""
    if value in (None, ""):
        return []
    if isinstance(value, str):
        text = value.strip()
        if text.startswith("["):
            try:
                parsed = json.loads(text)
                value = parsed if isinstance(parsed, list) else [parsed]
            except (TypeError, ValueError):
                value = re.split(r"[,;/|]", text.strip("[]"))
        else:
            value = re.split(r"[,;/|]", text)
    if not isinstance(value, (list, tuple, set)):
        value = [value]
    return [str(item).strip() for item in value if str(item or "").strip()]


def unique_codes(values: Iterable[Any], exclude: Iterable[Any] = ()) -> List[str]:
    """Canonical codes in first-seen order, without repeats and without anything in ``exclude``."""
    seen = {canonical(item) or str(item or "").strip().upper() for item in exclude}
    seen.discard("")
    result: List[str] = []
    for item in values:
        code = code_or_raw(item)
        key = code.upper()
        if code and key not in seen:
            seen.add(key)
            result.append(code)
    return result


def format_positions(primary: Any, others: Iterable[Any] = ()) -> str:
    """``LB (CM, RM)`` — the one display format for a profile and for a match."""
    first = code_or_raw(primary)
    rest = unique_codes(others, exclude=[first])
    if not first:
        return ", ".join(rest)
    return f"{first} ({', '.join(rest)})" if rest else first
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Registered profile
# ==============================================================================

PRIMARY_KEYS = ("primary_position", "preferred_position", "preferredPosition", "position", "playing_position", "main_position")
SECONDARY_KEYS = ("secondary_positions", "secondaryPositions", "other_positions")
CATEGORY_KEYS = ("position_category", "positionCategory", "preferredPositionCategory", "position_group")


def _first(doc: Optional[dict], keys: Iterable[str]) -> Any:
    for key in keys:
        value = (doc or {}).get(key)
        if value not in (None, "", [], {}):
            return value
    return None


def profile_positions(player: Optional[dict]) -> Dict[str, Any]:
    """Primary, secondary, category and display text of a registered player, whatever names the record uses."""
    primary = code_or_raw(_first(player, PRIMARY_KEYS))
    secondary = unique_codes(as_list(_first(player, SECONDARY_KEYS)), exclude=[primary])
    category = category_of(primary) or category_of(_first(player, CATEGORY_KEYS)) or ""
    return {
        "primary_position": primary,
        "secondary_positions": secondary,
        "position_category": category,
        "position_display": format_positions(primary, secondary),
    }


def registration_fields(primary: Any, secondary: Any = None, category: Any = None) -> Dict[str, Any]:
    """The fields saved on a player record. Raises ValueError for anything outside the catalogue.

    Exactly one primary position; any number of secondary positions, none equal to the primary.
    The category always comes from the primary position, so the two can never disagree.
    """
    code = canonical(primary)
    if not code:
        raise ValueError("Choose one primary position from the list (for example LB, CM or ST).")
    chosen = as_list(secondary)
    unknown = [item for item in chosen if not canonical(item)]
    if unknown:
        raise ValueError(f"Unknown secondary position: {', '.join(unknown)}")
    extra = unique_codes(chosen, exclude=[code])
    derived = POSITION_CATALOGUE[code][1]
    return {
        "primary_position": code,
        "preferred_position": code,
        "preferredPosition": code,
        "position": code,
        "secondary_positions": extra,
        "position_category": derived,
        "position_display": format_positions(code, extra),
    }
# SECTION END: Registered profile


# ==============================================================================
# SECTION START: Match positions
# ==============================================================================

def _number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number and number >= 0 else None


def normalise_timeline(raw: Any) -> List[Dict[str, Any]]:
    """Position spells in match order: ``[{position, period, elapsed_seconds, minute}]``.

    Consecutive repeats are merged; entries without a recognisable position are dropped.
    ``elapsed_seconds`` is the running match clock (first half from 0, second half from 45:00).
    """
    rows: List[Dict[str, Any]] = []
    for item in raw if isinstance(raw, (list, tuple)) else []:
        if not isinstance(item, dict):
            continue
        code = code_or_raw(item.get("position") or item.get("to"))
        if not code:
            continue
        period = 2 if str(item.get("period")) in ("2", "2.0") else 1
        seconds = _number(item.get("match_seconds", item.get("matchSeconds")))
        if seconds is None:
            elapsed = _number(item.get("elapsed_seconds", item.get("elapsedSeconds")))
            minute = _number(item.get("minute"))
            if elapsed is not None:
                seconds = elapsed + (HALF_SECONDS if period == 2 else 0)
            elif minute is not None:
                seconds = minute * 60
        seconds = int(seconds or 0)
        rows.append({"position": code, "period": period, "match_seconds": seconds, "minute": int(seconds // 60)})
    rows.sort(key=lambda row: (row["period"], row["match_seconds"]))
    merged: List[Dict[str, Any]] = []
    for row in rows:
        if merged and merged[-1]["position"] == row["position"]:
            continue
        merged.append(row)
    return merged


def match_positions(start: Any = None, timeline: Any = None, final: Any = None, registered: Any = None) -> Dict[str, Any]:
    """Everything a stats report says about where a player played in one match.

    ``start`` is the position from the matchday lineup (or the first spell), ``timeline`` the
    spells the officer recorded, ``final`` the position at the last whistle. Older submissions
    carry only ``start``/``final``; those still produce ``LB (CM)`` when the two differ.
    """
    spells = normalise_timeline(timeline)
    start_code = code_or_raw(start) or (spells[0]["position"] if spells else "") or code_or_raw(final) or code_or_raw(registered)
    if not spells and start_code:
        spells = [{"position": start_code, "period": 1, "match_seconds": 0, "minute": 0}]
    final_code = code_or_raw(final) or (spells[-1]["position"] if spells else start_code)
    played = unique_codes([start_code, *[spell["position"] for spell in spells], final_code])
    changed = [code for code in played if code != start_code]
    return {
        "start_position": start_code,
        "final_position": final_code,
        "positions_played": played,
        "changed_positions": changed,
        "position_changed": bool(changed),
        "position_timeline": spells,
        "position_display": format_positions(start_code, changed),
        "position_category": category_of(start_code),
        "registered_position": code_or_raw(registered),
        "played_out_of_position": bool(start_code and code_or_raw(registered) and start_code != code_or_raw(registered)),
    }


def minutes_by_position(spells: List[Dict[str, Any]], minutes_played: Any) -> Dict[str, int]:
    """Split the minutes a player was on the field across the positions they played.

    Each spell runs until the next one starts; the last runs to the end of the player's time.
    The parts are scaled to add up to ``minutes_played`` exactly, so totals never drift.
    """
    total = int(_number(minutes_played) or 0)
    spells = [spell for spell in spells or [] if spell.get("position")]
    if not spells:
        return {}
    if len(spells) == 1 or total <= 0:
        return {spells[0]["position"]: total}
    starts = [int(spell.get("match_seconds") or 0) / 60 for spell in spells]
    end = max(starts[-1], starts[0] + total)
    lengths = [max(0.0, (starts[index + 1] if index + 1 < len(starts) else end) - starts[index]) for index in range(len(starts))]
    whole = sum(lengths)
    if whole <= 0:
        return {spells[0]["position"]: total}
    result: Dict[str, int] = {}
    assigned = 0
    for index, spell in enumerate(spells):
        share = total - assigned if index == len(spells) - 1 else int(round(total * lengths[index] / whole))
        share = max(0, min(share, total - assigned))
        assigned += share
        result[spell["position"]] = result.get(spell["position"], 0) + share
    return result


def lineup_position_index(lineup: Optional[dict]) -> Dict[str, Dict[str, Any]]:
    """``{player_id: {position, role, jersey_number}}`` from one submitted matchday lineup document."""
    data = (lineup or {}).get("lineup") if isinstance((lineup or {}).get("lineup"), dict) else (lineup or {})
    index: Dict[str, Dict[str, Any]] = {}
    for role, key in (("starter", "starters"), ("substitute", "substitutes")):
        for row in data.get(key) or []:
            if not isinstance(row, dict):
                continue
            pid = str(row.get("player_id") or row.get("id") or "").strip()
            if not pid:
                continue
            code = canonical(row.get("position") or row.get("slot_id") or row.get("slot")) if role == "starter" else ""
            index[pid] = {"position": code, "role": role,
                          "jersey_number": str(row.get("jersey_number") or row.get("jerseyNumber") or row.get("shirt_number") or "").strip()}
    return index
# SECTION END: Match positions

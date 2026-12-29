"""
EnejiStats — one rule for what a player has chosen to hide.

Every route that hands a player's record to somebody else (scouts, agents, clubs,
content managers, the public website) calls ``protect_player`` on the record before
it leaves the server, so a choice made once in the player's Privacy Settings is
honoured identically everywhere. Dashboards never decide this on their own.

The rules
---------
date of birth   shown only when the player switched "Show Date of Birth" on
                (``dob_visible`` is true). When it is off — or was never set — the
                date of birth and the exact age are removed and only the age range
                (e.g. "18–20") is sent, together with ``dob_visible: false``.
contact         phone, WhatsApp, e-mail and street address are removed when the
                player set ``contact_visible`` to false.

The player's own dashboard, administrators and match officials who verify identity
read the record directly and are not affected.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Dict, Iterable, List, Optional
# SECTION END: IMPORTS

# ==============================================================================
# SECTION START: CONFIGURATION AND CONSTANTS
# ==============================================================================
DOB_KEYS = ("dob", "date_of_birth", "dateOfBirth", "birth_date", "birthDate", "birthdate", "birthday", "DOB")
AGE_KEYS = ("age", "player_age", "playerAge")
CONTACT_KEYS = ("phone", "phone_number", "phoneNumber", "whatsapp", "whatsapp_number", "email",
                "detailed_address", "address", "home_address", "guardian_phone", "guardian_email")

# Lower bound of each band; a player aged 18, 19 or 20 is reported as "18–20".
_BANDS = ((0, 14, "Under 15"), (15, 17, "15–17"), (18, 20, "18–20"), (21, 23, "21–23"),
          (24, 26, "24–26"), (27, 29, "27–29"), (30, 34, "30–34"), (35, 200, "35 and over"))

_TRUE = {"true", "1", "yes", "on"}
# SECTION END: CONFIGURATION AND CONSTANTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def _truthy(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value == 1
    return str(value or "").strip().lower() in _TRUE


def _setting(doc: Optional[Dict[str, Any]], key: str) -> Any:
    """A privacy setting, read from the record itself or from its ``settings`` sub-document."""
    doc = doc or {}
    if doc.get(key) is not None:
        return doc.get(key)
    camel = key.split("_")[0] + "".join(part.title() for part in key.split("_")[1:])
    if doc.get(camel) is not None:
        return doc.get(camel)
    nested = doc.get("settings")
    if isinstance(nested, dict) and nested.get(key) is not None:
        return nested.get(key)
    return None


def dob_visible(player: Optional[Dict[str, Any]]) -> bool:
    """True only when the player has switched date-of-birth visibility on.

    A record that never stored the choice counts as hidden — exactly what the
    player's own Privacy Settings toggle shows for such a record.
    """
    value = _setting(player, "dob_visible")
    if value is None and str((player or {}).get("added_by") or "").lower() == "agent":
        # A roster profile an agent created has no account behind it and therefore no
        # Privacy Settings; its date of birth is the one the agent entered.
        return True
    return _truthy(value)


def contact_visible(player: Optional[Dict[str, Any]]) -> bool:
    """Contact details are shared unless the player explicitly switched them off."""
    value = _setting(player, "contact_visible")
    return True if value is None else _truthy(value)


def dob_of(player: Optional[Dict[str, Any]]) -> Any:
    for key in DOB_KEYS:
        value = (player or {}).get(key)
        if value:
            return value
    return None


def age_from(dob: Any, today: Optional[date] = None) -> Optional[int]:
    """Whole years since ``dob`` (a date, datetime or ISO text); None when it cannot be read."""
    if not dob:
        return None
    try:
        if isinstance(dob, datetime):
            born = dob.date()
        elif isinstance(dob, date):
            born = dob
        else:
            born = datetime.fromisoformat(str(dob).strip().replace("Z", "+00:00")[:10]).date()
    except Exception:
        return None
    today = today or datetime.now(timezone.utc).date()
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return age if 0 < age < 100 else None


def age_range(age: Optional[int]) -> str:
    """The band an age falls in, e.g. 19 → "18–20". Empty when the age is unknown."""
    if age is None:
        return ""
    for low, high, label in _BANDS:
        if low <= age <= high:
            return label
    return ""


def visible_dob_filter() -> Dict[str, Any]:
    """Database clause: players whose date of birth may be used to answer an age search.

    Searching by exact age must never reveal the age of a player who hid it, so an
    age filter is always combined with this clause.
    """
    return {"$or": [{"dob_visible": True}, {"dob_visible": "true"}, {"settings.dob_visible": True}]}


def protect_player(record: Any, source: Optional[Dict[str, Any]] = None) -> Any:
    """Apply the player's privacy choices to a record that is about to be sent to someone else.

    ``record`` is the (already serialised) dictionary being returned; it is changed in
    place and returned. ``source`` is the stored player document when ``record`` is a
    reshaped card that no longer carries the privacy settings.
    """
    if not isinstance(record, dict):
        return record
    origin = source if isinstance(source, dict) else record
    shown = dob_visible(origin)
    age = age_from(dob_of(origin) or dob_of(record))
    had_age_key = next((key for key in AGE_KEYS if key in record), None)
    record["dob_visible"] = shown
    record["age_range"] = age_range(age)
    if shown:
        if age is not None and (had_age_key is None or record.get(had_age_key) in (None, "")):
            record[had_age_key or "age"] = age
    else:
        for key in DOB_KEYS:
            if key in record:
                record[key] = ""
        for key in AGE_KEYS:
            if key in record:
                record[key] = None
        record.setdefault("age", None)
        nested = record.get("settings")
        if isinstance(nested, dict):
            for key in DOB_KEYS:
                nested.pop(key, None)
    if not contact_visible(origin):
        record["contact_visible"] = False
        for key in CONTACT_KEYS:
            if key in record:
                record[key] = ""
    return record


def protect_players(records: Iterable[Any]) -> List[Any]:
    return [protect_player(record) for record in records or []]
# SECTION END: HELPERS

"""
Stats requests attached to a match request.

Each side of a negotiation chooses and pays for its OWN stats request:

    requesting club : tracking_type, player_count, token_cost, token_lines, request_fee
    receiving club  : opponent_tracking_type, opponent_player_count,
                      opponent_token_cost, opponent_token_lines

Tokens are reserved (balance -> locked) as soon as a side puts a choice on the table,
adjusted by the difference when it changes, and released if the negotiation ends without
a match. Every amount comes from the central pricing service.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from services.stats_request_alignment import RELEASED_STATUSES, places_taken, sync_claim_keys

MIN_PLAYERS = 6
MAX_PLAYERS = 26          # matchday squad: 11 starters + 15 substitutes

NO_TRACKING = "no_tracking"
PLAYER_TYPES = ("player_only", "club_and_players")
TEAM_TYPES = ("club_only", "club_and_players")
OPTIONS = [
    {"value": "club_and_players", "label": "Club + Players", "description": "Team statistics and individual player statistics.", "needs_players": True},
    {"value": "player_only", "label": "Players Only", "description": "Individual player statistics, no team statistics.", "needs_players": True},
    {"value": "club_only", "label": "Club Only", "description": "Team statistics only.", "needs_players": False},
    {"value": NO_TRACKING, "label": "No Stats", "description": "No statistics for your team. No stats charge.", "needs_players": False},
]
_LABELS = {o["value"]: o["label"] for o in OPTIONS}


def normalise(tracking_type: Any, player_count: Any) -> tuple:
    """Validate one side's choice and return (tracking_type, player_count)."""
    kind = str(tracking_type or NO_TRACKING).strip().lower()
    if kind == "none":
        kind = NO_TRACKING
    if kind not in _LABELS:
        raise ValueError("Unsupported tracking type.")
    if kind not in PLAYER_TYPES:
        return kind, 0
    try:
        number = float(player_count)
        if number != int(number):
            raise ValueError
        count = int(number)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("Enter the number of players to be tracked.")
    if not MIN_PLAYERS <= count <= MAX_PLAYERS:
        raise ValueError(f"Choose between {MIN_PLAYERS} and {MAX_PLAYERS} players to be tracked.")
    return kind, count


def is_requester(doc: dict, club_id: str) -> bool:
    return str(doc.get("requesting_club_id") or doc.get("club_id") or doc.get("user_id") or "") == str(club_id)


def side(doc: dict, requester: bool) -> dict:
    """One side's stored choice. `chosen` is False until that side has decided."""
    p = "" if requester else "opponent_"
    raw = doc.get(f"{p}tracking_type")
    kind = str(raw or NO_TRACKING).strip().lower()
    fee = 0 if doc.get(f"{p}request_fee_consumed_at") else int(doc.get(f"{p}request_fee") or 0)
    return {
        "chosen": raw is not None,
        "tracking_type": NO_TRACKING if kind == "none" else kind,
        "player_count": int(doc.get(f"{p}player_count") or 0),
        "token_cost": int(doc.get(f"{p}token_cost") or 0),
        "token_lines": list(doc.get(f"{p}token_lines") or []),
        "player_tokens": int(doc.get(f"{p}player_tokens") or 0),
        "request_fee": fee,
        "reserved": int(doc.get(f"{p}token_cost") or 0) + fee,
    }


def side_fields(requester: bool, kind: str, count: int, quote: dict) -> dict:
    p = "" if requester else "opponent_"
    return {f"{p}tracking_type": kind, f"{p}player_count": count,
            f"{p}token_cost": quote["total"], f"{p}token_lines": quote["lines"],
            f"{p}player_tokens": quote["player_tokens"]}


def price_choice(quote_club_tracking, level: str, kind: str, count: int) -> dict:
    """Price of one side's choice. No player is named yet, so the pricing service's
    rate for an unnamed player applies."""
    if kind == NO_TRACKING:
        return {"total": 0, "lines": [], "player_tokens": 0}
    quote = quote_club_tracking(level, kind, [], count)
    total = int(quote["total"])
    # "key" and "unit_cost" let a partly assigned request be refunded line by line.
    lines = [{**{k: l[k] for k in ("key", "unit_cost", "quantity") if k in l},
              "label": l["label"], "amount": int(l["amount"])} for l in quote.get("lines") or []]
    # The player share is priced on its own so it can follow the players when they are named.
    players = int(quote_club_tracking(level, "player_only", [], count)["total"]) if kind in PLAYER_TYPES else 0
    return {"total": total, "player_tokens": min(players, total),
            "lines": lines or [{"label": f"{_LABELS[kind]} stats", "amount": total}]}


def match_request_fee(pricing_service: Any, level: str, fee_side: str = "send") -> int:
    """Fee for sending ("send") or accepting ("accept") a match request, from the central
    pricing service. Fails loudly if the service cannot quote it, so a request is never sent free by accident."""
    quote = getattr(pricing_service, "quote_match_request", None)
    if quote is None:
        raise RuntimeError("Pricing service cannot quote the match request fee")
    return int(quote(level, fee_side)["total"])


def agreed_tracking(doc: dict) -> str:
    """What the match as a whole needs, combining both sides."""
    kinds = {side(doc, True)["tracking_type"], side(doc, False)["tracking_type"]}
    team = any(k in TEAM_TYPES for k in kinds)
    players = any(k in PLAYER_TYPES for k in kinds)
    if team and players:
        return "club_and_players"
    return "club_only" if team else "player_only" if players else NO_TRACKING


def with_agreed_tracking(doc: dict) -> dict:
    """Copy of the request as the match and tracking services should read it."""
    kind = agreed_tracking(doc)
    return {**doc, "tracking_type": kind,
            "tracking_requirement": "no_tracking" if kind == NO_TRACKING else "required"}


PHONE_VISIBLE_STATUSES = {"accepted", "approved", "confirmed", "completed", "match_created"}


def public_view(doc: dict, viewer_id: str) -> dict:
    """The request as one participant may see it: own costs, the other side's choice only."""
    requester = is_requester(doc, viewer_id)
    mine, theirs = side(doc, requester), side(doc, not requester)
    hidden = ("token_cost", "token_lines", "player_tokens", "request_fee", "opponent_request_fee", "fee_deduction_due",
              "opponent_token_cost", "opponent_token_lines", "opponent_player_tokens")
    hidden += ("phone_revealed_by", "phone_revealed_at")
    view = {k: v for k, v in doc.items() if k not in hidden}
    # The other club's number leaves the server only after acceptance AND this club's reveal.
    theirs_key = "opponent_contact_phone" if requester else "contact_phone"
    number = str(view.pop(theirs_key, "") or "").strip()
    participant = str(viewer_id) in {str(doc.get(k)) for k in ("requesting_club_id", "club_id", "user_id", "requested_club_id") if doc.get(k)}
    if not participant:
        view.pop("contact_phone", None)
        view.pop("opponent_contact_phone", None)
    accepted = str(doc.get("status") or "").strip().lower() in PHONE_VISIBLE_STATUSES
    revealed = participant and accepted and str(viewer_id) in (doc.get("phone_revealed_by") or [])
    if participant:
        if not accepted:
            view[theirs_key] = "•" * 11          # no real digits during negotiation
        elif number:
            view[theirs_key] = number if revealed else number[:4] + "•" * 7
    view["phone_revealed"] = bool(revealed)
    view["phone_can_reveal"] = bool(participant and accepted and number and not revealed)
    view["stats"] = {
        "mine": {k: mine[k] for k in ("chosen", "tracking_type", "player_count", "reserved")},
        "theirs": {k: theirs[k] for k in ("chosen", "tracking_type", "player_count")},
    }
    return view


def wallet_query(club_id: str) -> dict:
    return {"$or": [{"club_id": club_id}, {"user_id": club_id}]}


async def wallet_balance(wallets: Any, club_id: str) -> int:
    record = await wallets.find_one(wallet_query(club_id))
    return int((record or {}).get("balance", 0) or 0)


def affordability(balance: int, total: int, reserved: int) -> dict:
    due, released = max(0, total - reserved), max(0, reserved - total)
    return {"total": total, "reserved": reserved, "due": due, "released": released,
            "balance": balance, "balance_after": balance - due + released,
            "sufficient": balance >= due, "shortfall": max(0, due - balance)}


def shortfall_detail(required: int, available: int) -> dict:
    return {"code": "INSUFFICIENT_TOKENS", "required": required, "available": available,
            "shortfall": max(0, required - available),
            "message": f"Insufficient tokens. Required: {required}, Available: {available}."}
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: The shared tracking record created when a request is accepted
# ==============================================================================
async def attach_token_holders(requests: Any, record: dict, doc: dict) -> None:
    """Record who reserved what on the tracking record, once, so that the existing
    completion / cancellation rules settle each club's own tokens."""
    sides = [(str(doc.get("requesting_club_id") or doc.get("club_id") or ""), side(doc, True)),
             (str(doc.get("requested_club_id") or ""), side(doc, False))]
    sides = [(cid, s) for cid, s in sides if cid and s["tracking_type"] != NO_TRACKING]
    if not sides:
        return
    payers = [(cid, s) for cid, s in sides if s["token_cost"]]
    allowances = {cid: {"players": s["player_count"], "used": 0, "player_tokens": s["player_tokens"]}
                  for cid, s in sides if s["player_count"]}
    fields = {
        "tracking_type": agreed_tracking(doc),
        "team_holder_ids": [cid for cid, s in sides if s["tracking_type"] in TEAM_TYPES],
        "player_allowances": allowances,
        "token_holder_id": payers[0][0] if payers else None,
        "token_cost": payers[0][1]["token_cost"] if payers else 0,
        "co_token_holders": [{"club_id": cid, "token_cost": s["token_cost"]} for cid, s in payers[1:]],
        "updated_at": datetime.now(timezone.utc),
    }
    # The record may already hold another request's reservation: keep it and add these beside it.
    held = int(record.get("token_cost") or 0)
    if held and str(record.get("source_request_id") or "") != str(doc.get("_id")):
        del fields["token_holder_id"], fields["token_cost"]
        fields["co_token_holders"] = list(record.get("co_token_holders") or []) + [
            {"club_id": cid, "token_cost": s["token_cost"]} for cid, s in payers]
    result = await requests.update_one(
        {"_id": record["_id"], "player_allowances": {"$exists": False}, "token_settled": {"$ne": True}},
        {"$set": fields})
    if result.modified_count == 1:
        # The paying clubs now hold the team claim. A clash is logged, never raised:
        # the money is already recorded and must stay recorded.
        await sync_claim_keys(requests, record["_id"])


def _spendable(club_id: str) -> dict:
    """Places are usable only while their tokens are still reserved on the record."""
    return {"tokens_released_at": None, "status": {"$nin": list(RELEASED_STATUSES)},
            "players_dispatched_at": None,     # a whole-match DCO dispatch used every place
            "match_status": {"$nin": list(RELEASED_STATUSES)}, "token_review_required": None,
            "settled_holders": {"$ne": club_id}}


def _place_free(club_id: str, count: int) -> dict:
    """``$expr`` form of "used + rows taken + count <= paid places", so that the check and
    the spend are one atomic update and an assignment cannot slip in between."""
    def taken(name: str) -> dict:
        return {"$size": {"$filter": {
            "input": {"$ifNull": [f"${name}", []]}, "as": "r",
            "cond": {"$and": [
                {"$eq": ["$$r.club_id", {"$literal": club_id}]},
                {"$not": [{"$in": [{"$ifNull": ["$$r.status", "Pending"]},
                                   ["", "Pending", "pending", *RELEASED_STATUSES]]}]}]}}}}
    base = f"$player_allowances.{club_id}"
    return {"$lte": [
        {"$add": [{"$ifNull": [f"{base}.used", 0]}, count,
                  {"$max": [taken("player_requests"), taken("player_request_states")]}]},
        f"{base}.players"]}


async def prepaid_players(requests: Any, match_id: str, club_id: str, wanted: int) -> Optional[dict]:
    """Player places this club already paid for with its match request and has not used.
    A place is used when it moved to a separate request, or a DCO was given that roster row.
    A whole-match DCO dispatch uses all of them."""
    if not match_id or wanted <= 0:
        return None
    record = await requests.find_one({"match_id": match_id, f"player_allowances.{club_id}": {"$exists": True},
                                      "token_settled": {"$ne": True}, "tokens_released_at": None,
                                      **_spendable(club_id)})
    allowance = ((record or {}).get("player_allowances") or {}).get(club_id)
    if not allowance:
        return None
    total, used, paid = int(allowance["players"]), int(allowance.get("used") or 0), int(allowance.get("player_tokens") or 0)
    count = min(wanted, total - used - places_taken(record, club_id))
    if count <= 0:
        return None
    # Cumulative shares, so rounding never creates or loses a token.
    tokens = paid * (used + count) // total - paid * used // total
    return {"record_id": record["_id"], "club_id": club_id, "count": count, "used": used, "tokens": tokens,
            "primary": str(record.get("token_holder_id") or "") == club_id}


async def move_prepaid(requests: Any, prepaid: dict, undo: bool = False) -> bool:
    """Move the reserved tokens for named players off the tracking record (they then
    travel with the new stats request). `undo` puts them back."""
    cid, sign = prepaid["club_id"], 1 if undo else -1
    used_key = f"player_allowances.{cid}.used"
    before = prepaid["used"] + (prepaid["count"] if undo else 0)
    query = {"_id": prepaid["record_id"], "token_settled": {"$ne": True}, used_key: before}
    if not undo:     # released or assigned places can no longer be spent
        query.update(_spendable(cid))
        query["$expr"] = _place_free(cid, prepaid["count"])
    update = {"$inc": {used_key: -sign * prepaid["count"]}}
    if prepaid["tokens"]:
        if prepaid["primary"]:
            update["$inc"]["token_cost"] = sign * prepaid["tokens"]
        else:
            query["co_token_holders.club_id"] = cid
            update["$inc"]["co_token_holders.$.token_cost"] = sign * prepaid["tokens"]
    result = await requests.update_one(query, update)
    return result.modified_count == 1
# SECTION END: The shared tracking record created when a request is accepted

"""
supervisor_stats_grants.py
==========================
Statistics a supervisor gives to a player who has no stats request.

The grant is an ordinary ``stats_requests`` document, so the officer, supervisor, admin and
settlement code treat it like any other player request. What makes it different is stored on it:

    supervisor_grant   True
    grant_tokens       the player-level price (plus heatmap) the player must pay, fixed when given
    grant_status       reserved  → an officer is assigned
                       submitted → the officer handed the statistics in; they wait for review
                       owed      → approved; hidden until the player's tokens are deducted
                       paid      → tokens deducted, statistics visible
                       waived    → the player was not tracked: nothing to pay
                       void      → withdrawn, declined or cancelled
    grant_slot_key     "<supervisor>|<match>"  unique: one grant per supervisor per match
    grant_player_key   "<player>"              unique while outstanding: one unpaid grant per player

Both limits are unique indexes, so two requests at the same moment cannot both succeed.

The tracker stamps ``payment_hold`` on the player's submission row when it is stored, and every
screen that shows player statistics leaves held rows out. The stamp is removed only after the
player's wallet has been debited, and one grant can debit a wallet only once.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import HTTPException

RESERVED, SUBMITTED, OWED, PAID, WAIVED, VOID = "reserved", "submitted", "owed", "paid", "waived", "void"
OUTSTANDING = (RESERVED, SUBMITTED, OWED)
# Reader filter: add it to every query on stat_submission_players whose result is shown to people.
VISIBLE = {"payment_hold": {"$ne": True}}
# Work nobody handed in this long after kickoff stops blocking the player.
STALE_AFTER = timedelta(hours=48)
# "false" makes the player confirm the payment in the pop-up instead of paying automatically.
AUTO_CHARGE = os.getenv("SUPERVISOR_STATS_AUTO_CHARGE", "true").strip().lower() not in ("0", "false", "no", "off")

_database = None
_logger = None
_pricing = None


def setup(main_globals: dict) -> None:
    global _database, _logger, _pricing
    _database = main_globals["database"]
    _logger = main_globals.get("logger")
    _pricing = main_globals.get("pricing_service")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _fixture(doc: dict) -> str:
    label = f"{doc.get('home_team') or 'Home'} vs {doc.get('away_team') or 'Away'}"
    return f"{label} on {doc['match_date']}" if doc.get("match_date") else label


def _plural(count: int) -> str:
    return f"{count} token{'' if count == 1 else 's'}"


async def _notify(user_id: Any, user_type: str, title: str, message: str, kind: str, key: str,
                  extra: Optional[dict] = None) -> None:
    from routers import live_match_service as live
    await live.notify(_text(user_id), user_type, title, message, kind, key, extra)


async def ensure_indexes() -> None:
    """Both limits depend on these indexes, so a failure is not swallowed."""
    for field in ("grant_slot_key", "grant_player_key"):
        await _database["stats_requests"].create_index(
            [(field, 1)], unique=True, name=f"uniq_{field}", partialFilterExpression={field: {"$type": "string"}})
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: price and limits
# ==============================================================================
def price(player: dict, heatmap: bool) -> dict:
    """The player's own stats-request price: their level, plus the heatmap when it is on."""
    from routers import player_dashboard_routes as players
    if _pricing is None:
        raise HTTPException(503, "Central pricing service is unavailable")
    try:
        quote = _pricing.get_player_stats_request_quote(players._player_pricing_level(player), heatmap)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"level": quote["level"], "tokens": int(quote["total"])}


def slot_key(supervisor_id: str, match_id: str) -> str:
    return f"{supervisor_id}|{match_id}"


async def slot_holder(supervisor_id: str, match_id: str) -> Optional[dict]:
    return await _database["stats_requests"].find_one({"grant_slot_key": slot_key(supervisor_id, match_id)})


async def outstanding(player_ids: List[str]) -> Dict[str, dict]:
    rows = await _database["stats_requests"].find(
        {"grant_player_key": {"$in": [_text(p) for p in player_ids]}}).to_list(length=2000)
    return {_text(r.get("grant_player_key")): r for r in rows}


def blocked_reason(row: dict) -> str:
    """Why a supervisor cannot give this player another grant yet."""
    if row.get("grant_status") == OWED:
        return "Has an unpaid stats debt. New stats can be given once it is cleared."
    if row.get("grant_status") == SUBMITTED:
        return "Already has supervisor-given stats waiting for review and payment."
    return "Already has supervisor-given stats that are still to be tracked and paid."


def limit_error(code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(409, {"code": code, "message": message, **extra})


def slot_error() -> HTTPException:
    return limit_error("SUPERVISOR_STATS_LIMIT",
                       "You have already given stats to one player in this match. The limit is 1 player per match.")


def player_error(name: str, row: Optional[dict]) -> HTTPException:
    return limit_error("PLAYER_HAS_OUTSTANDING_STATS", f"{name}: {blocked_reason(row or {})}")


async def create(doc: dict, *, supervisor_id: str, player: dict, heatmap: bool) -> dict:
    """Store the grant. Raises 409 when the supervisor's match slot or the player is taken."""
    from services.stats_request_alignment import claim_fields, duplicate_claim_detail, find_claims, is_duplicate_key_error
    await ensure_indexes()
    quote = price(player, heatmap)
    pid = _text(doc["player_id"])
    now = _now()
    doc.update({
        "supervisor_grant": True, "grant_status": RESERVED, "grant_tokens": quote["tokens"], "grant_level": quote["level"],
        "grant_supervisor_id": supervisor_id, "grant_slot_key": slot_key(supervisor_id, doc["match_id"]),
        "grant_player_key": pid, "grant_updated_at": now, "heatmap": heatmap,
        # Nothing is reserved or charged now: token_cost stays 0 until the player has paid.
        "token_cost": 0, "token_deducted": False,
        "status": "Pending", "submitted_at": now, "created_at": now, "updated_at": now,
    })
    doc.update(claim_fields(doc))
    try:
        await _database["stats_requests"].insert_one(doc)
    except Exception as exc:
        if not is_duplicate_key_error(exc):
            raise
        if await slot_holder(supervisor_id, doc["match_id"]):
            raise slot_error() from exc
        held = (await outstanding([pid])).get(pid)
        if held:
            raise player_error(doc.get("player_name") or pid, held) from exc
        raise HTTPException(409, duplicate_claim_detail(doc["match_id"], await find_claims(
            _database["stats_requests"], doc["match_id"], player_ids=[pid]))) from exc
    return doc


async def discard(doc: dict) -> None:
    """The officer could not be assigned: the grant never happened."""
    await _database["stats_requests"].delete_one({"_id": doc["_id"], "supervisor_grant": True, "grant_status": RESERVED})


async def void(request_id: Any, reason: str) -> bool:
    """Withdrawn, declined or never tracked. Frees the player and the supervisor's match slot."""
    now = _now()
    result = await _database["stats_requests"].update_one(
        {"_id": request_id, "supervisor_grant": True, "grant_status": RESERVED},
        {"$set": {"status": "Cancelled", "token_settled": True, "grant_status": VOID, "rejection_reason": reason,
                  "cancelled_at": now, "grant_updated_at": now, "updated_at": now},
         "$unset": {"claim_keys": "", "grant_slot_key": "", "grant_player_key": ""}})
    return bool(result.modified_count)


async def expire_stale() -> None:
    """Grants nobody handed in two days after kickoff no longer block the player."""
    limit = _now() - STALE_AFTER
    rows = await _database["stats_requests"].find(
        {"grant_status": RESERVED, "kickoff_at": {"$lt": limit}, "grant_updated_at": {"$lt": limit}}).to_list(length=200)
    for row in rows:
        # The officer's row closes first, so nothing can be handed in for a grant that is gone.
        await _database["dco_assignments"].update_many(
            {"stats_request_id": str(row["_id"]), "status": {"$nin": ["completed", "pending_approval"]}},
            {"$set": {"status": "cancelled", "reason": "Not tracked within 48 hours of kickoff", "updated_at": _now()}})
        if await void(row["_id"], "Not tracked within 48 hours of kickoff"):
            await _notify(row.get("grant_supervisor_id"), "supervisor", "Player Stats Expired",
                          f"No stats were handed in for {row.get('player_name')} in {_fixture(row)}, so the assignment was closed.",
                          "stats_grant_expired", f"grant-expired:{row['_id']}", {"match_id": row.get("match_id")})
# SECTION END: price and limits


# ==============================================================================
# SECTION START: submission
# ==============================================================================
async def stamp_holds(profiles: List[dict], assignment_ids: List[str], match_id: str) -> None:
    """Mark the submitted players whose statistics must be paid for before anyone sees them."""
    pids = [_text(p.get("player_id")) for p in profiles if _text(p.get("player_id"))]
    if not pids:
        return
    clauses: List[dict] = [{"match_id": match_id}] if _text(match_id) else []
    keys: List[dict] = [{"assignment_id": {"$in": assignment_ids}}]
    oids = [ObjectId(a) for a in assignment_ids if ObjectId.is_valid(a)]
    if oids:
        keys.append({"_id": {"$in": oids}})
    linked = await _database["dco_assignments"].find({"$or": keys}, {"stats_request_id": 1}).to_list(length=20)
    ids = [ObjectId(_text(r.get("stats_request_id"))) for r in linked if ObjectId.is_valid(_text(r.get("stats_request_id")))]
    if ids:
        clauses.append({"_id": {"$in": ids}})
    if not clauses:
        return
    grants = await _database["stats_requests"].find(
        {"supervisor_grant": True, "grant_status": {"$in": list(OUTSTANDING)}, "$or": clauses}).to_list(length=50)
    for profile in profiles:
        pid = _text(profile.get("player_id"))
        grant = next((g for g in grants if pid in (_text(g.get("player_id")), _text(g.get("player_user_id")))), None)
        if grant:
            profile["payment_hold"] = True
            profile["grant_request_id"] = grant["_id"]


def held_ids(record: dict) -> List[Any]:
    return [p["grant_request_id"] for p in record.get("players") or [] if isinstance(p, dict)
            and p.get("payment_hold") and p.get("grant_request_id")]


async def without_held(events: List[dict], match_id: str) -> List[dict]:
    """The match's public events without those of players who still have to pay for them."""
    rows = await _database["stats_requests"].find(
        {"match_id": match_id, "grant_status": {"$in": list(OUTSTANDING)}}).to_list(length=50)
    hidden = {_text(r.get(k)).casefold() for r in rows for k in ("player_id", "player_user_id", "player_name")} - {""}
    return [e for e in events if not {_text(e.get(k)).casefold() for k in ("player_id", "player_name")} & hidden]


async def on_submitted(record: dict) -> None:
    """The officer handed the statistics in: tell the player what is needed to see them."""
    for request_id in held_ids(record):
        doc = await _database["stats_requests"].find_one_and_update(
            {"_id": request_id, "grant_status": RESERVED},
            {"$set": {"grant_status": SUBMITTED, "grant_updated_at": _now(), "updated_at": _now()}}, return_document=True)
        if not doc:
            continue
        wallet = await wallet_of(doc)
        need = int(doc.get("grant_tokens") or 0)
        short = max(0, need - wallet["available"])
        ask = f"You have {_plural(wallet['available'])}; top up {_plural(short)} more to see them." if short else \
            "You have enough tokens. They are used when the supervisor approves the stats."
        await _notify(doc["player_id"], "player", "Your Match Was Tracked — Stats Locked",
                      f"Your supervisor had your performance in {_fixture(doc)} tracked. These stats need {_plural(need)} "
                      f"before they appear on your dashboard. {ask}",
                      "stats_locked", f"grant-submitted:{request_id}:{record.get('_id')}",
                      {"match_id": doc.get("match_id"), "reference_id": doc.get("reference_id")})
    if record.get("status") != "pending_approval":      # no supervisor review is due
        await on_reviewed(record, True)


async def on_reviewed(record: dict, approved: bool) -> None:
    for request_id in held_ids(record):
        doc = await _database["stats_requests"].find_one_and_update(
            {"_id": request_id, "grant_status": {"$in": [RESERVED, SUBMITTED]}},
            {"$set": {"grant_status": OWED if approved else RESERVED, "grant_updated_at": _now(), "updated_at": _now()}},
            return_document=True)
        if not doc or not approved:
            continue
        if AUTO_CHARGE and (await charge(doc))["paid"]:
            continue
        wallet = await wallet_of(doc)
        need = int(doc.get("grant_tokens") or 0)
        short = max(0, need - wallet["available"])
        how = f"You have {_plural(wallet['available'])}, so top up {_plural(short)} more." if short else "Open the pop-up to pay and see them."
        extra = {"match_id": doc.get("match_id"), "reference_id": doc.get("reference_id")}
        await _notify(doc["player_id"], "player", "Pay to See Your Match Stats",
                      f"Your stats for {_fixture(doc)} are approved but locked. They need {_plural(need)}. {how}",
                      "stats_locked", f"grant-owed:{request_id}", extra)
        await _notify(doc.get("grant_supervisor_id"), "supervisor", "Player Has an Unpaid Stats Debt",
                      f"{doc.get('player_name')} owes {_plural(need)} for {_fixture(doc)}. No supervisor can give this player "
                      "more stats until it is cleared.", "stats_grant_unpaid", f"grant-owed:{request_id}", extra)
# SECTION END: submission


# ==============================================================================
# SECTION START: payment
# ==============================================================================
async def wallet_of(doc: dict) -> dict:
    """The player's wallet and what is free to spend (older pending requests keep their tokens reserved)."""
    ids = [v for v in dict.fromkeys((_text(doc.get("player_id")), _text(doc.get("player_user_id")))) if v]
    wallet = await _database["player_tokens"].find_one(
        {"$or": [{key: {"$in": ids}} for key in ("player_id", "user_id")]}, sort=[("balance", -1)]) or {}
    pending = await _database["stats_requests"].find(
        {"player_id": {"$in": ids}, "status": {"$in": ["Pending", "Assigned", "pending", "assigned"]},
         "token_deducted": {"$ne": True}, "submitted_by_role": {"$ne": "club"}}, {"token_cost": 1}).to_list(length=200)
    locked = sum(int(r.get("token_cost") or 0) for r in pending)
    balance = int(wallet.get("balance") or 0)
    return {"_id": wallet.get("_id"), "balance": balance, "locked": locked, "available": max(0, balance - locked)}


async def _show(doc: dict) -> None:
    """Paid: the statistics become visible, replacing the summary taken from whole-match tracking."""
    from routers import live_match_service as live
    canonical, aliases, _ = await live.resolve_match(_text(doc.get("match_id")))
    rows = await _database["stat_submission_players"].find({"grant_request_id": doc["_id"]}).to_list(length=20)
    if rows:
        await live._drop_derived_for([_text(r.get("player_id")) for r in rows], [v for v in aliases | {canonical} if v])
    await _database["stat_submission_players"].update_many({"grant_request_id": doc["_id"]}, {"$unset": {"payment_hold": ""}})
    await _database["stat_submissions"].update_many(
        {"players.grant_request_id": doc["_id"]}, {"$unset": {"players.$[p].payment_hold": ""}},
        array_filters=[{"p.grant_request_id": doc["_id"]}])


async def charge(doc: dict) -> dict:
    """Deduct the tokens once, then show the statistics. Safe to repeat after any interruption:
    the wallet remembers which grants it has paid, in the same write that takes the tokens."""
    from services import pricing_module
    doc = await _database["stats_requests"].find_one({"_id": doc["_id"], "supervisor_grant": True}) or {}
    if doc.get("grant_status") == PAID:
        await _show(doc)
        return {"paid": True}
    if doc.get("grant_status") != OWED:
        return {"paid": False}
    need = int(doc.get("grant_tokens") or 0)
    key = str(doc["_id"])
    wallet = await wallet_of(doc)
    if need:
        if wallet["_id"] is None:
            return {"paid": False}
        if not await pricing_module.charge_wallet_once(
                _database["player_tokens"], wallet["_id"], need, key, keep=wallet["locked"]):
            return {"paid": False}
    now = _now()
    first = await _database["stats_requests"].update_one(
        {"_id": doc["_id"], "grant_status": OWED},
        {"$set": {"grant_status": PAID, "token_cost": need, "token_deducted": True, "deducted_from_player_wallet": True,
                  "grant_paid_at": now, "grant_updated_at": now, "updated_at": now},
         "$unset": {"grant_player_key": ""}})
    pid = _text(doc["player_id"])
    if need:
        await pricing_module.write_token_ledger(
            _database["token_transactions"], key=f"GRANT|{key}|{pid}", entity="player", owner_id=pid, tokens=need, kind="debit",
            reference=_text(doc.get("reference_id")), description=f"Supervisor-given match stats — {_fixture(doc)}")
    await _show(doc)
    if first.modified_count:
        extra = {"match_id": doc.get("match_id"), "reference_id": doc.get("reference_id")}
        await _notify(pid, "player", "Your Match Stats Are Unlocked",
                      f"{_plural(need)} deducted. Your stats for {_fixture(doc)} are now on your dashboard.",
                      "stats_unlocked", f"grant-paid:{key}", extra)
        await _notify(doc.get("grant_supervisor_id"), "supervisor", "Player Stats Debt Cleared",
                      f"{doc.get('player_name')} paid for {_fixture(doc)}. This player can be given stats again.",
                      "stats_grant_paid", f"grant-paid:{key}", extra)
    return {"paid": True}


async def settle_due(player_ids: Optional[List[str]] = None) -> None:
    """Charge every debt whose player now has enough tokens."""
    if not AUTO_CHARGE:
        return
    query: Dict[str, Any] = {"grant_status": OWED}
    if player_ids:
        query["player_id"] = {"$in": player_ids}
    for doc in await _database["stats_requests"].find(query).limit(500).to_list(length=500):
        try:
            await charge(doc)
        except Exception:
            if _logger is not None:
                _logger.exception("Supervisor-given stats %s could not be charged", doc.get("reference_id"))


async def sweep() -> None:
    if _database is None:
        return
    await expire_stale()
    # A review that was interrupted before its grant moved on.
    for doc in await _database["stats_requests"].find({"grant_status": SUBMITTED}).limit(500).to_list(length=500):
        record = await _database["stat_submissions"].find_one(
            {"players.grant_request_id": doc["_id"], "status": "approved"})
        if record:
            await on_reviewed(record, True)
    await settle_due()


async def dues(player_ids: List[str]) -> dict:
    """What the player's pop-up shows."""
    await settle_due(player_ids)
    rows = await _database["stats_requests"].find(
        {"player_id": {"$in": player_ids}, "grant_status": {"$in": [SUBMITTED, OWED]}}).sort("grant_updated_at", -1).to_list(length=20)
    wallet = await wallet_of(rows[0]) if rows else {"balance": 0, "available": 0}
    items = []
    for row in rows:
        need = int(row.get("grant_tokens") or 0)
        items.append({
            "reference_id": row.get("reference_id"), "match_id": row.get("match_id"), "home_team": row.get("home_team") or "",
            "away_team": row.get("away_team") or "", "match_date": row.get("match_date") or "", "status": row.get("grant_status"),
            "tokens": need, "level": _text(row.get("grant_level")).replace("_", " "), "heatmap": bool(row.get("heatmap")),
            "supervisor_name": row.get("requested_by_name") or "", "short_by": max(0, need - wallet["available"]),
        })
    return {"dues": items, "available": wallet["available"], "auto_charge": AUTO_CHARGE}


async def pay(player_ids: List[str], reference_id: str) -> dict:
    """The player pays from the pop-up."""
    doc = await _database["stats_requests"].find_one(
        {"player_id": {"$in": player_ids}, "supervisor_grant": True, "reference_id": reference_id})
    if not doc:
        raise HTTPException(404, "These stats were not found")
    if doc.get("grant_status") == SUBMITTED:
        raise HTTPException(409, "The supervisor is still checking these stats. You can pay as soon as they are approved.")
    if doc.get("grant_status") not in (OWED, PAID):
        raise HTTPException(409, "There is nothing to pay for this match")
    if (await charge(doc))["paid"]:
        return {"success": True, "tokens": int(doc.get("grant_tokens") or 0)}
    wallet = await wallet_of(doc)
    need = int(doc.get("grant_tokens") or 0)
    raise HTTPException(402, {"code": "INSUFFICIENT_TOKENS", "required": need, "available": wallet["available"],
                              "message": f"You need {_plural(need)} and have {_plural(wallet['available'])}. Top up to unlock your stats."})
# SECTION END: payment

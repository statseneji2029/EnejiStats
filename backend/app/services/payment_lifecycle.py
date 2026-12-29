"""
EnejiStats — the life of a payment intent, in one place.

A payment intent is the record created when a customer starts paying (bank
transfer, OPay Checkout or Flutterwave) and it lives in ``payment_intents``.
Every dashboard, the payment wizard, the admin register and the background
clean-up read the rules below, so a payment can never be "open" on one screen
and "gone" on another.

Stages
------
awaiting_payment   started, nothing received yet: no receipt, no gateway confirmation.
                   The customer may CONTINUE it or CANCEL it. This is the only stage
                   that can be abandoned.
under_review       a bank-transfer receipt has been uploaded; an administrator decides.
                   Never cancelled by the customer and never aged out.
processing         being settled right now.
settled / closed   approved, or rejected / not received.

Withdrawal
----------
Cancelling (by the customer) and ageing (by the platform) do the same thing:
``withdraw`` removes the intent, its unsettled transaction rows and every
notification that points at it — for the customer and for the administrators —
and keeps one small line in ``payment_intent_archive`` for support enquiries.
A receipt, a gateway confirmation or a settlement makes withdrawal impossible.

Smart ageing
------------
An unattended intent is withdrawn automatically once its payment window closes:
  * gateway checkouts (OPay, Flutterwave)   PAYMENT_GATEWAY_INTENT_TTL_MINUTES  (default 60)
  * bank transfers awaiting a receipt       PAYMENT_BANK_INTENT_TTL_HOURS       (default 48)
A bank-transfer customer is reminded once, PAYMENT_BANK_REMINDER_HOURS (default 12)
before the window closes. Before a gateway intent is discarded the gateway is asked
one last time whether it was paid; a paid intent is settled instead of removed.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import asyncio
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Iterable, List, Optional

AWAITING = ("pending", "intent_created", "awaiting_payment", "awaiting_transfer", "initiated", "created")
REVIEW = ("pending_review", "receipt_uploaded")
SETTLED = ("approved", "active", "completed", "successful", "paid", "success")
DECLINED = ("rejected", "payment_not_received", "failed")
GATEWAYS = ("opay", "flutterwave")

RECEIPT_FIELDS = ("receipt_url", "proof_url", "receipt", "payment_proof_url")
# Fields under which a notification or a transaction row may carry the payment reference.
REFERENCE_FIELDS = ("payment_reference", "tx_ref", "reference", "reference_id", "intent_ref")
NOTICE_TYPE = "payment_intent"

_DEPS: Dict[str, Any] = {}
_gateway_probe: Optional[Callable[[Dict[str, Any]], Awaitable[str]]] = None
_last_sweep: Optional[datetime] = None


def _env_number(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, "") or default)
        return value if value > 0 else default
    except (TypeError, ValueError):
        return default


def gateway_ttl() -> timedelta:
    return timedelta(minutes=_env_number("PAYMENT_GATEWAY_INTENT_TTL_MINUTES", 60))


def bank_ttl() -> timedelta:
    return timedelta(hours=_env_number("PAYMENT_BANK_INTENT_TTL_HOURS", 48))


def bank_reminder_lead() -> timedelta:
    return timedelta(hours=_env_number("PAYMENT_BANK_REMINDER_HOURS", 12))
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Pure rules
# ==============================================================================

def _aware(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def status_of(doc: Optional[Dict[str, Any]]) -> str:
    return str((doc or {}).get("status") or "").strip().lower()


def receipt_of(doc: Optional[Dict[str, Any]]) -> str:
    for field in RECEIPT_FIELDS:
        value = str((doc or {}).get(field) or "").strip()
        if value:
            return value
    return ""


def has_receipt(doc: Optional[Dict[str, Any]]) -> bool:
    return bool(receipt_of(doc))


def reference_of(doc: Optional[Dict[str, Any]]) -> str:
    doc = doc or {}
    return str(doc.get("tx_ref") or doc.get("reference") or doc.get("intent_id") or doc.get("_id") or "")


def references_of(doc: Optional[Dict[str, Any]]) -> List[str]:
    """Every spelling under which other records may point at this intent."""
    doc = doc or {}
    seen: List[str] = []
    for key in ("tx_ref", "reference", "intent_reference", "intent_id"):
        value = str(doc.get(key) or "").strip()
        if value and value not in seen:
            seen.append(value)
    return seen


def method_of(doc: Optional[Dict[str, Any]]) -> str:
    """bank_transfer, opay or flutterwave — also for records written before `method` existed."""
    doc = doc or {}
    method = str(doc.get("method") or doc.get("gateway") or "").strip().lower()
    if method in ("bank", "transfer", "banktransfer"):
        return "bank_transfer"
    if method:
        return method
    if has_receipt(doc) or doc.get("dco_id") or doc.get("plan_id") or doc.get("scout_id"):
        return "bank_transfer"
    if str(doc.get("type") or "") == "token_topup" or doc.get("description") is not None:
        return "flutterwave"      # inline card top-ups of the first player and club dashboards
    return "bank_transfer"


def payment_type_of(doc: Optional[Dict[str, Any]]) -> str:
    doc = doc or {}
    kind = str(doc.get("payment_type") or doc.get("paymentType") or doc.get("type") or "").upper()
    if "SUBSCRIPTION" in kind:
        return "SUBSCRIPTION"
    if "TOKEN" in kind or int(doc.get("tokens") or 0) > 0:
        return "TOKEN_PURCHASE"
    return kind


def owner_of(doc: Optional[Dict[str, Any]]) -> Dict[str, str]:
    """The account an intent belongs to: {user_id, role, id_field}."""
    doc = doc or {}
    role = str(doc.get("role") or doc.get("user_type") or doc.get("entity") or "").strip().lower()
    for field in ("user_id", "unique_id", "player_id", "club_id", "scout_id", "agent_id", "dco_id"):
        value = str(doc.get(field) or "").strip()
        if value:
            if not role and field.endswith("_id") and field not in ("user_id", "unique_id"):
                role = field[:-3]
            return {"user_id": value, "role": role, "id_field": str(doc.get("public_id_field") or (f"{role}_id" if role else ""))}
    return {"user_id": "", "role": role, "id_field": ""}


def stage_of(doc: Optional[Dict[str, Any]]) -> str:
    status = status_of(doc)
    if status in SETTLED:
        return "settled"
    if status in DECLINED or status in ("cancelled", "canceled", "expired", "withdrawn"):
        return "closed"
    if status == "processing":
        return "processing"
    if status in REVIEW or has_receipt(doc):
        return "under_review"
    if status in AWAITING or not status:
        return "awaiting_payment"
    return "closed"


def ttl_of(doc: Optional[Dict[str, Any]]) -> timedelta:
    return gateway_ttl() if method_of(doc) in GATEWAYS else bank_ttl()


def closes_at(doc: Optional[Dict[str, Any]]) -> Optional[datetime]:
    """When an unattended intent is withdrawn. None when the record has no start time."""
    started = _aware((doc or {}).get("created_at") or (doc or {}).get("createdAt"))
    return started + ttl_of(doc) if started else None


def checkout_closes_at(doc: Optional[Dict[str, Any]]) -> Optional[datetime]:
    """Until when the gateway's hosted checkout page of this intent can still be opened."""
    return _aware((doc or {}).get("expires_at"))


def is_abandoned(doc: Optional[Dict[str, Any]], now: Optional[datetime] = None) -> bool:
    """True for an intent nobody completed inside its window. A receipt always exempts it."""
    if stage_of(doc) != "awaiting_payment" or has_receipt(doc):
        return False
    deadline = closes_at(doc)
    return bool(deadline and deadline <= (now or now_utc()))


def can_cancel(doc: Optional[Dict[str, Any]]) -> bool:
    return stage_of(doc) == "awaiting_payment" and not has_receipt(doc)


def can_resume(doc: Optional[Dict[str, Any]], now: Optional[datetime] = None) -> bool:
    return can_cancel(doc) and not is_abandoned(doc, now)


def item_label(doc: Optional[Dict[str, Any]]) -> str:
    doc = doc or {}
    if payment_type_of(doc) == "SUBSCRIPTION":
        raw = doc.get("plan") or doc.get("selected_plan") or doc.get("selectedPlan") or ""
        plan = str(raw.get("key") or raw.get("name") or "" if isinstance(raw, dict) else raw).replace("_", " ").strip()
        return f"{plan.title()} subscription".strip() if plan else "Subscription"
    tokens = int(doc.get("tokens") or 0)
    return f"{tokens} token{'' if tokens == 1 else 's'}" if tokens else "Token purchase"


def _iso(value: Any) -> str:
    moment = _aware(value)
    return moment.isoformat() if moment else ""


def customer_view(doc: Dict[str, Any], now: Optional[datetime] = None) -> Dict[str, Any]:
    """What the owner of an intent sees on their dashboard."""
    now = now or now_utc()
    stage = stage_of(doc)
    method = method_of(doc)
    deadline = closes_at(doc)
    labels = {
        "awaiting_payment": "Awaiting your receipt" if method == "bank_transfer" else "Checkout not completed",
        "under_review": "Receipt under review", "processing": "Being confirmed",
        "settled": "Confirmed", "closed": "Closed",
    }
    plan = doc.get("plan_id") or doc.get("plan") or doc.get("selected_plan") or doc.get("selectedPlan") or doc.get("plan_key") or ""
    return {
        "id": str(doc.get("intent_id") or doc.get("_id") or ""),
        "intent_id": str(doc.get("intent_id") or doc.get("_id") or ""),
        "record_id": str(doc.get("_id") or ""),
        "reference": reference_of(doc),
        "method": method,
        "method_label": {"bank_transfer": "Bank transfer", "opay": "OPay Checkout", "flutterwave": "Flutterwave"}.get(method, method.replace("_", " ").title()),
        "payment_type": payment_type_of(doc),
        "plan": plan if isinstance(plan, str) else str((plan or {}).get("key") or ""),
        "tokens": int(doc.get("tokens") or 0),
        "amount": float(doc.get("amount") or 0),
        "currency": str(doc.get("currency") or "NGN"),
        "item": item_label(doc),
        "status": status_of(doc),
        "stage": stage,
        "stage_label": labels.get(stage, stage.replace("_", " ").title()),
        "has_receipt": has_receipt(doc),
        "can_resume": can_resume(doc, now),
        "can_cancel": can_cancel(doc),
        "created_at": _iso(doc.get("created_at") or doc.get("createdAt")),
        "closes_at": deadline.isoformat() if deadline and stage == "awaiting_payment" else "",
        "level": doc.get("level") or "",
    }


def owner_filter(identifiers: Iterable[str]) -> Dict[str, Any]:
    ids = [str(value) for value in identifiers if str(value or "").strip()]
    fields = ("user_id", "unique_id", "player_id", "club_id", "scout_id", "agent_id", "dco_id")
    return {"$or": [{field: {"$in": ids}} for field in fields]} if ids else {"_id": None}


def reference_filter(reference: str) -> Dict[str, Any]:
    reference = str(reference or "").strip()
    clauses: List[Dict[str, Any]] = [{"tx_ref": reference}, {"reference": reference}, {"intent_id": reference},
                                     {"intent_reference": reference}]
    try:
        from bson import ObjectId
        if ObjectId.is_valid(reference):
            clauses.append({"_id": ObjectId(reference)})
    except Exception:
        pass
    return {"$or": clauses}


def abandonable_filter() -> Dict[str, Any]:
    """Database clause: intents still waiting for the customer, with nothing uploaded."""
    clauses: List[Dict[str, Any]] = [{"status": {"$in": list(AWAITING)}}]
    for field in RECEIPT_FIELDS:
        clauses.append({field: {"$in": [None, ""]}})
    return {"$and": clauses}
# SECTION END: Pure rules


# ==============================================================================
# SECTION START: Storage
# ==============================================================================

def setup(main_globals: Dict[str, Any]) -> None:
    """Receive the collections from main.py (called once at start-up)."""
    database = main_globals.get("database")
    _DEPS.clear()
    _DEPS.update({
        "intents": main_globals.get("payment_intents_collection"),
        "transactions": main_globals.get("transactions_collection"),
        "notifications": main_globals.get("notifications_collection"),
        "admin_notifications": main_globals.get("admin_notifications_collection"),
        "archive": database["payment_intent_archive"] if database is not None else None,
        "logger": main_globals.get("logger"),
    })


def register_gateway_probe(probe: Callable[[Dict[str, Any]], Awaitable[str]]) -> None:
    """``probe(intent)`` asks the gateway about an intent and answers "paid", "unpaid" or "unknown".
    A paid intent is settled by the probe itself."""
    global _gateway_probe
    _gateway_probe = probe


def _log(level: str, message: str, *args: Any) -> None:
    logger = _DEPS.get("logger")
    if logger is not None:
        getattr(logger, level, logger.info)(message, *args)


def _notice_filter(doc: Dict[str, Any]) -> Dict[str, Any]:
    refs = references_of(doc)
    if not refs:
        return {"_id": None}
    return {"$or": [{field: {"$in": refs}} for field in REFERENCE_FIELDS]}


def _identity_fields(doc: Dict[str, Any]) -> Dict[str, Any]:
    owner = owner_of(doc)
    fields = {"user_id": owner["user_id"], "unique_id": owner["user_id"], "user_type": owner["role"]}
    if owner["id_field"]:
        fields[owner["id_field"]] = owner["user_id"]
    return fields


async def announce_started(doc: Dict[str, Any]) -> None:
    """Put the open payment on the customer's notifications (one notice per intent, kept current)."""
    col = _DEPS.get("notifications")
    owner = owner_of(doc)
    reference = reference_of(doc)
    if col is None or not owner["user_id"] or not reference:
        return
    method = method_of(doc)
    amount = f"₦{float(doc.get('amount') or 0):,.0f}"
    if method == "bank_transfer":
        message = (f"You started a bank transfer of {amount} for {item_label(doc)} (reference {reference}) but have not "
                   "uploaded your receipt yet. Open Payments in progress to continue or to cancel it.")
    else:
        message = (f"Your {amount} checkout for {item_label(doc)} (reference {reference}) was not completed. "
                   "Open Payments in progress to continue or to cancel it.")
    now = now_utc()
    try:
        await col.update_one(
            {"type": NOTICE_TYPE, "payment_reference": reference, "user_id": owner["user_id"]},
            {"$set": {**_identity_fields(doc), "type": NOTICE_TYPE, "title": "Payment not completed",
                      "message": message, "payment_reference": reference, "tx_ref": reference,
                      "reference_id": reference, "action": "resume_payment", "updated_at": now},
             "$setOnInsert": {"read": False, "created_at": now}},
            upsert=True)
    except Exception as exc:                                  # a notice must never fail a payment
        _log("warning", "[payments] could not record the open-payment notice: %s", exc)


async def clear_open_notice(doc: Dict[str, Any]) -> None:
    """Remove the "payment not completed" notice once a receipt arrives or the payment settles."""
    col = _DEPS.get("notifications")
    refs = references_of(doc)
    if col is None or not refs:
        return
    try:
        await col.delete_many({"type": NOTICE_TYPE, "payment_reference": {"$in": refs}})
    except Exception as exc:
        _log("warning", "[payments] could not clear the open-payment notice: %s", exc)


async def notify_settled(doc: Dict[str, Any], settlement: Dict[str, Any]) -> None:
    """Tell the customer that a gateway payment was confirmed and what they received."""
    col = _DEPS.get("notifications")
    owner = owner_of(doc)
    if col is None or not owner["user_id"]:
        return
    reference = reference_of(doc)
    amount = f"₦{float(doc.get('amount') or 0):,.0f}"
    if settlement.get("tokens_credited"):
        outcome = f"{int(settlement['tokens_credited'])} tokens have been added to your wallet."
    elif settlement.get("subscription_plan"):
        until = settlement.get("expires_at")
        outcome = (f"Your {str(settlement['subscription_plan']).replace('_', ' ')} subscription is now active"
                   + (f" until {until.strftime('%d %b %Y')}." if hasattr(until, "strftime") else "."))
    else:
        outcome = f"Your {item_label(doc)} is now active."
    try:
        await col.update_one(
            {"type": "payment_approved", "tx_ref": reference, "user_id": owner["user_id"]},
            {"$setOnInsert": {**_identity_fields(doc), "type": "payment_approved", "title": "Payment Confirmed",
                              "message": f"Your payment {reference} of {amount} has been confirmed. {outcome}",
                              "tx_ref": reference, "reference_id": reference, "read": False, "created_at": now_utc()}},
            upsert=True)
    except Exception as exc:
        _log("warning", "[payments] could not record the confirmation notice: %s", exc)


async def withdraw(doc: Dict[str, Any], reason: str, actor: str = "system") -> bool:
    """Remove an unpaid intent everywhere. False when it can no longer be withdrawn
    (a receipt arrived, or it was settled, in the meantime)."""
    intents = _DEPS.get("intents")
    if intents is None or doc.get("_id") is None:
        return False
    guard: Dict[str, Any] = {"_id": doc["_id"], "status": {"$in": list(AWAITING) + [None, ""]}}
    for field in RECEIPT_FIELDS:
        guard[field] = {"$in": [None, ""]}
    result = await intents.delete_one(guard)
    if not getattr(result, "deleted_count", 0):
        return False
    refs = references_of(doc)
    owner = owner_of(doc)
    transactions = _DEPS.get("transactions")
    if transactions is not None and refs:
        try:
            await transactions.delete_many({"$and": [
                {"$or": [{"tx_ref": {"$in": refs}}, {"reference": {"$in": refs}}, {"intent_id": {"$in": refs}}]},
                {"status": {"$nin": list(SETTLED)}}]})
        except Exception as exc:
            _log("warning", "[payments] transaction rows of %s were not removed: %s", refs[0], exc)
    for name in ("notifications", "admin_notifications"):
        col = _DEPS.get(name)
        if col is None or not refs:
            continue
        try:
            await col.delete_many(_notice_filter(doc))
        except Exception as exc:
            _log("warning", "[payments] %s of %s were not removed: %s", name, refs[0], exc)
    archive = _DEPS.get("archive")
    if archive is not None:
        try:
            await archive.insert_one({
                "reference": reference_of(doc), "references": refs, "user_id": owner["user_id"], "role": owner["role"],
                "method": method_of(doc), "payment_type": payment_type_of(doc), "item": item_label(doc),
                "amount": doc.get("amount"), "tokens": doc.get("tokens"), "started_at": doc.get("created_at"),
                "withdrawn_at": now_utc(), "reason": reason, "withdrawn_by": actor,
                # Kept so a gateway payment that completes after the withdrawal can still be credited.
                "snapshot": {key: value for key, value in doc.items() if key != "_id"},
            })
        except Exception as exc:
            _log("warning", "[payments] archive line for %s was not written: %s", reference_of(doc), exc)
    _log("info", "[payments] intent %s withdrawn (%s, by %s)", reference_of(doc), reason, actor)
    return True


async def restore(reference: str, method: str = "") -> Optional[Dict[str, Any]]:
    """Bring back a withdrawn gateway intent whose payment arrived after all.

    Only the gateway's own confirmation leads here (the verify and callback routes);
    the caller still verifies the amount with the gateway before anything is credited.
    """
    intents, archive = _DEPS.get("intents"), _DEPS.get("archive")
    reference = str(reference or "").strip()
    if intents is None or archive is None or not reference:
        return None
    try:
        line = await archive.find_one({"reference": reference, "restored_at": {"$exists": False}}, sort=[("withdrawn_at", -1)])
        snapshot = (line or {}).get("snapshot")
        if not isinstance(snapshot, dict) or (method and method_of(snapshot) != method):
            return None
        snapshot = {**snapshot, "status": "pending", "restored_at": now_utc(), "created_at": now_utc()}
        result = await intents.insert_one(snapshot)
        snapshot["_id"] = result.inserted_id
        await archive.update_one({"_id": line["_id"]}, {"$set": {"restored_at": now_utc()}})
        _log("info", "[payments] intent %s restored after a late gateway confirmation", reference)
        return snapshot
    except Exception as exc:
        _log("warning", "[payments] intent %s could not be restored: %s", reference, exc)
        return None


async def _normalise_legacy_receipts() -> int:
    """Older officer purchases kept an uploaded proof on a record still marked "pending".
    They are under review like every other receipt, so the admin register can decide them."""
    intents = _DEPS.get("intents")
    if intents is None:
        return 0
    changed = 0
    query = {"status": {"$in": list(AWAITING)}, "proof_url": {"$nin": [None, ""]}}
    for doc in await intents.find(query).limit(200).to_list(length=200):
        update = {"status": "pending_review", "receipt_url": doc.get("receipt_url") or doc.get("proof_url"),
                  "submitted_at": doc.get("submitted_at") or doc.get("updated_at") or now_utc()}
        result = await intents.update_one({"_id": doc["_id"], "status": doc.get("status")}, {"$set": update})
        changed += int(getattr(result, "modified_count", 0) or 0)
    return changed


async def _remind(doc: Dict[str, Any], deadline: datetime, now: datetime) -> None:
    intents, col = _DEPS.get("intents"), _DEPS.get("notifications")
    owner = owner_of(doc)
    if intents is None or col is None or not owner["user_id"]:
        return
    claimed = await intents.update_one({"_id": doc["_id"], "reminded_at": {"$exists": False}}, {"$set": {"reminded_at": now}})
    if not getattr(claimed, "modified_count", 0):
        return
    reference = reference_of(doc)
    hours = max(1, round((deadline - now).total_seconds() / 3600))
    await col.update_one(
        {"type": NOTICE_TYPE, "payment_reference": reference, "user_id": owner["user_id"]},
        {"$set": {**_identity_fields(doc), "type": NOTICE_TYPE, "title": "Payment about to be cancelled",
                  "message": (f"Your bank transfer of ₦{float(doc.get('amount') or 0):,.0f} for {item_label(doc)} "
                              f"(reference {reference}) still has no receipt. It will be cancelled automatically in about "
                              f"{hours} hour{'' if hours == 1 else 's'}. Open Payments in progress to upload your receipt or cancel it."),
                  "payment_reference": reference, "tx_ref": reference, "reference_id": reference,
                  "action": "resume_payment", "read": False, "updated_at": now},
         "$setOnInsert": {"created_at": now}},
        upsert=True)


async def sweep(now: Optional[datetime] = None, owner_ids: Optional[Iterable[str]] = None, limit: int = 500) -> Dict[str, int]:
    """Withdraw abandoned intents (and remind bank-transfer customers who are running out of time).

    ``owner_ids`` limits the sweep to one account — used when that account opens its dashboard.
    """
    intents = _DEPS.get("intents")
    out = {"checked": 0, "withdrawn": 0, "settled": 0, "reminded": 0, "kept": 0}
    if intents is None:
        return out
    now = now or now_utc()
    query: Dict[str, Any] = abandonable_filter()
    if owner_ids is not None:
        query = {"$and": [query, owner_filter(owner_ids)]}
    else:
        try:
            await _normalise_legacy_receipts()
        except Exception as exc:
            _log("warning", "[payments] legacy receipt normalisation failed: %s", exc)
    lead = bank_reminder_lead()
    for doc in await intents.find(query).sort("created_at", 1).limit(limit).to_list(length=limit):
        out["checked"] += 1
        try:
            if not is_abandoned(doc, now):
                deadline = closes_at(doc)
                if (deadline and method_of(doc) == "bank_transfer" and not doc.get("reminded_at")
                        and bank_ttl() > lead and deadline - now <= lead):
                    await _remind(doc, deadline, now)
                    out["reminded"] += 1
                continue
            if method_of(doc) in GATEWAYS and _gateway_probe is not None:
                verdict = await _gateway_probe(doc)
                if verdict == "paid":
                    out["settled"] += 1
                    continue
                if verdict == "unknown" and closes_at(doc) and now - closes_at(doc) < timedelta(hours=24):
                    out["kept"] += 1          # gateway unreachable: try again on the next pass
                    continue
            if await withdraw(doc, "abandoned", "ageing"):
                out["withdrawn"] += 1
        except Exception as exc:
            _log("warning", "[payments] ageing skipped %s: %s", reference_of(doc), exc)
    return out


async def sweep_if_due(min_interval_seconds: int = 300) -> None:
    """Sweep at most once per interval; called by the admin register so it never lists an abandoned intent."""
    global _last_sweep
    now = now_utc()
    if _last_sweep and (now - _last_sweep).total_seconds() < min_interval_seconds:
        return
    _last_sweep = now
    try:
        await sweep(now)
    except Exception as exc:
        _log("warning", "[payments] ageing pass failed: %s", exc)


async def run_forever() -> None:
    """Background task started by main.py: one ageing pass every PAYMENT_AGEING_INTERVAL_MINUTES (default 10)."""
    global _last_sweep
    interval = _env_number("PAYMENT_AGEING_INTERVAL_MINUTES", 10) * 60
    await asyncio.sleep(45)                       # let the application finish starting
    while True:
        try:
            _last_sweep = now_utc()
            result = await sweep(_last_sweep)
            if result["withdrawn"] or result["settled"] or result["reminded"]:
                _log("info", "[payments] ageing pass: %s", result)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            _log("warning", "[payments] ageing pass failed: %s", exc)
        await asyncio.sleep(interval)
# SECTION END: Storage

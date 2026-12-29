"""
customer_care.py
================
Customer Care dashboard API (role: customer_care).

The dashboard works on the support tickets every other dashboard already
creates (collections ``support_tickets`` and ``support_messages``; see
club_dashboard_routes.open_support_ticket and admin_dashboard_routes
support routes).  Nothing is copied: an agent takes a waiting ticket,
answers in the same conversation the customer reads, and closes it.

Mounted by main.py:

    import customer_care as _cc
    _cc._setup_dependencies(globals())
    app.include_router(_cc.router)

Rules
-----
- A waiting ticket (status ``open``, no agent) can be taken by one agent only;
  the take is a single conditional update, so two agents cannot both get it.
- Only the agent a ticket is assigned to may reply, add notes, release or close it.
- Closing needs resolution notes (at least 10 characters) and an outcome:
  ``resolved`` or ``escalated`` (handed to the administrators).
- The customer is notified in their dashboard on every reply and on closing.
- Internal notes never reach the customer.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

router = APIRouter(tags=["customer-care"])

database = None
support_tickets_collection = None
support_messages_collection = None
notifications_collection = None
customer_care_collection = None
get_cc_user = None
normalize_role = None
ROLE_COLLECTION_MAP: Dict[str, Any] = {}
MongoSerializer = None
logger = None
_find_user_doc = None
_DEPS_READY = False

AGENT_STATUSES = ("online", "away", "offline")
WAITING_STATUSES = ("open", "pending", "Open", "Pending", "Unresolved", "unresolved")
ACTIVE_STATUSES = ("in_progress", "assigned", "active")
CLOSED_STATUSES = ("resolved", "closed", "escalated", "Resolved", "Closed", "Escalated")
OUTCOMES = ("resolved", "escalated")
MIN_RESOLUTION_CHARS = 10
MAX_MESSAGE_CHARS = 4000
STAFF_ROLES = {"admin", "customer_care", "cc", "cc_agent", "supervisor", "sub_admin", "support", "agent_support"}


def _setup_dependencies(main_globals: dict) -> None:
    """Called once by main.py after its shared objects exist."""
    global database, support_tickets_collection, support_messages_collection, notifications_collection
    global customer_care_collection, get_cc_user, normalize_role, ROLE_COLLECTION_MAP, MongoSerializer
    global logger, _find_user_doc, _DEPS_READY
    if _DEPS_READY:
        return
    database = main_globals.get("database")
    if database is None:
        raise RuntimeError("Database dependency was not injected into customer_care.")
    support_tickets_collection = main_globals.get("support_tickets_collection")
    if support_tickets_collection is None:
        support_tickets_collection = database["support_tickets"]
    support_messages_collection = main_globals.get("support_messages_collection")
    if support_messages_collection is None:
        support_messages_collection = database["support_messages"]
    notifications_collection = main_globals["notifications_collection"]
    customer_care_collection = main_globals["customer_care_collection"]
    get_cc_user = main_globals["get_cc_user"]
    normalize_role = main_globals["normalize_role"]
    ROLE_COLLECTION_MAP = main_globals.get("ROLE_COLLECTION_MAP") or {}
    MongoSerializer = main_globals["MongoSerializer"]
    logger = main_globals["logger"]
    _find_user_doc = main_globals.get("_find_user_doc")
    _DEPS_READY = True
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Pure rules (covered by tests/test_customer_care_rules.py)
# ==============================================================================

def ticket_state(ticket: Dict[str, Any]) -> str:
    """One of ``waiting``, ``active``, ``resolved``, ``escalated`` for any stored status spelling."""
    status = str(ticket.get("status") or "open").strip().lower().replace(" ", "_")
    if status == "escalated":
        return "escalated"
    if status in {"resolved", "closed"}:
        return "resolved"
    if status in {"in_progress", "assigned", "active"} and ticket.get("assigned_agent_id"):
        return "active"
    return "waiting"


def is_assigned_to(ticket: Dict[str, Any], agent_ids: List[str]) -> bool:
    return bool(ticket.get("assigned_agent_id")) and str(ticket.get("assigned_agent_id")) in {str(v) for v in agent_ids if v}


def clean_message(text: Any) -> str:
    """Trim a chat message; empty or oversized messages are refused."""
    value = str(text or "").replace("\r\n", "\n").strip()
    if not value:
        raise ValueError("Write a message first.")
    if len(value) > MAX_MESSAGE_CHARS:
        raise ValueError(f"A message can have at most {MAX_MESSAGE_CHARS} characters.")
    return value


def validate_closing(outcome: Any, notes: Any) -> tuple:
    """Return ``(outcome, notes)`` or raise ValueError with the reason."""
    result = str(outcome or "").strip().lower()
    if result not in OUTCOMES:
        raise ValueError("Choose whether the ticket was resolved or needs to be escalated.")
    summary = str(notes or "").strip()
    if len(summary) < MIN_RESOLUTION_CHARS:
        raise ValueError(f"Describe what was done in at least {MIN_RESOLUTION_CHARS} characters.")
    return result, summary[:2000]


def duration_text(start: Optional[datetime], end: Optional[datetime]) -> str:
    """Handling time such as ``1h 05m`` or ``12m``; an empty string when unknown."""
    if not isinstance(start, datetime) or not isinstance(end, datetime):
        return ""
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    seconds = int((end - start).total_seconds())
    if seconds <= 0:
        return ""
    hours, rest = divmod(seconds, 3600)
    minutes = max(1, rest // 60) if not hours else rest // 60
    return f"{hours}h {minutes:02d}m" if hours else f"{minutes}m"
# SECTION END: Pure rules (covered by tests/test_customer_care_rules.py)


# ==============================================================================
# SECTION START: Helpers
# ==============================================================================

def _now() -> datetime:
    return MongoSerializer.now_utc() if MongoSerializer else datetime.now(timezone.utc)


def _agent_ids(agent: Dict[str, Any]) -> List[str]:
    return list(dict.fromkeys(str(v) for v in (
        agent.get("cc_id"), agent.get("user_id"), agent.get("unique_id"), agent.get("_id"),
    ) if v))


def _agent_id(agent: Dict[str, Any]) -> str:
    return _agent_ids(agent)[0]


def _agent_name(agent: Dict[str, Any]) -> str:
    return (
        agent.get("name") or agent.get("full_name")
        or " ".join(x for x in (agent.get("first_name") or "", agent.get("last_name") or "") if x).strip()
        or agent.get("email") or "Customer Care"
    )


async def _require_agent(request: Request, agent_id: Optional[str] = None) -> Dict[str, Any]:
    agent = await get_cc_user(request)
    if agent_id and agent_id != "me" and agent_id not in _agent_ids(agent):
        raise HTTPException(status_code=403, detail="Access denied")
    return agent


async def _agent_doc_filter(agent: Dict[str, Any]) -> Dict[str, Any]:
    clauses: List[Dict[str, Any]] = [{"cc_id": _agent_id(agent)}, {"user_id": _agent_id(agent)}]
    raw_id = str(agent.get("_id") or "")
    if ObjectId.is_valid(raw_id):
        clauses.append({"_id": ObjectId(raw_id)})
    return {"$or": clauses}


async def _get_ticket(ticket_id: str) -> Dict[str, Any]:
    ticket = await support_tickets_collection.find_one({"ticket_id": ticket_id})
    if not ticket and ObjectId.is_valid(ticket_id):
        ticket = await support_tickets_collection.find_one({"_id": ObjectId(ticket_id)})
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def _ticket_key(ticket: Dict[str, Any]) -> str:
    return str(ticket.get("ticket_id") or ticket.get("_id"))


async def _customer(ticket: Dict[str, Any]) -> Dict[str, Any]:
    """Name and contact details of the account that opened the ticket."""
    role = str(ticket.get("user_type") or ticket.get("user_role") or ticket.get("role") or "").lower()
    found: Optional[dict] = None
    if _find_user_doc is not None and role:
        for candidate in (ticket.get("owner_unique_id"), ticket.get("club_id"), ticket.get("user_id")):
            if not candidate:
                continue
            try:
                found = await _find_user_doc(role, str(candidate))
            except Exception:
                found = None
            if found:
                break
    doc = found or {}
    name = (
        ticket.get("user_name") or doc.get("club_name") or doc.get("full_name") or doc.get("name")
        or " ".join(x for x in (doc.get("first_name") or "", doc.get("last_name") or "") if x).strip()
    )
    return {
        "id": str(ticket.get("owner_unique_id") or doc.get("unique_id") or doc.get("user_id") or ticket.get("club_id") or ticket.get("user_id") or ""),
        "name": name or "Customer",
        "role": role,
        "email": ticket.get("email") or doc.get("email") or "",
        "phone": doc.get("phone") or doc.get("contact_phone") or "",
        "photo": doc.get("avatar") or doc.get("photo_url") or doc.get("logo_url") or doc.get("logo") or "",
        "country": doc.get("country") or "",
        "state": doc.get("state") or "",
    }


def _iso(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return str(value) if value else None


def _ticket_out(ticket: Dict[str, Any], customer: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    opened = ticket.get("opened_at") or ticket.get("created_at")
    return {
        "ticket_id": _ticket_key(ticket),
        "state": ticket_state(ticket),
        "status": str(ticket.get("status") or "open"),
        "topic": ticket.get("category") or ticket.get("subject") or ticket.get("reason") or "General enquiry",
        "reason": ticket.get("reason") or ticket.get("subject") or "",
        "user_type": str(ticket.get("user_type") or ticket.get("user_role") or ""),
        "user_name": (customer or {}).get("name") or ticket.get("user_name") or "",
        "customer": customer,
        "agent_id": str(ticket.get("assigned_agent_id") or ""),
        "agent_name": ticket.get("assigned_agent_name") or ticket.get("agent_name") or "",
        "last_message": ticket.get("last_message") or "",
        "opened_at": _iso(opened),
        "accepted_at": _iso(ticket.get("accepted_at")),
        "updated_at": _iso(ticket.get("updated_at")),
        "closed_at": _iso(ticket.get("closed_at")),
        "duration": ticket.get("duration") or duration_text(opened, ticket.get("closed_at")),
        "resolution_notes": ticket.get("resolution_notes") or "",
        "internal_notes": [
            {"note": n.get("note", ""), "by": n.get("by_name") or n.get("by", ""), "at": _iso(n.get("at"))}
            for n in (ticket.get("internal_notes") or []) if isinstance(n, dict)
        ],
    }


async def _notify_customer(ticket: Dict[str, Any], title: str, message: str, notif_type: str) -> None:
    """Dashboard notification under every key the role dashboards read. Never fails the caller."""
    try:
        owner = str(ticket.get("owner_unique_id") or ticket.get("unique_id") or ticket.get("club_id") or ticket.get("user_id") or "")
        if not owner:
            return
        role = str(ticket.get("user_type") or ticket.get("user_role") or "").lower()
        try:
            role = normalize_role(role) if role else role
        except Exception:
            pass
        doc: Dict[str, Any] = {
            "user_id": owner, "unique_id": owner, "user_type": role,
            "title": title, "message": message, "type": notif_type,
            "ticket_id": _ticket_key(ticket), "reference_id": _ticket_key(ticket),
            "read": False, "created_at": _now(),
        }
        id_field = ((ROLE_COLLECTION_MAP or {}).get(role) or (None, ""))[1]
        if id_field:
            doc[id_field] = owner
        await notifications_collection.insert_one(doc)
    except Exception as exc:  # pragma: no cover - notification must not break support work
        if logger:
            logger.warning("[customer_care] customer notification failed: %s", exc)


async def _own_ticket(request: Request, ticket_id: str, *, allow_closed: bool = False) -> tuple:
    agent = await _require_agent(request)
    ticket = await _get_ticket(ticket_id)
    if not is_assigned_to(ticket, _agent_ids(agent)):
        raise HTTPException(status_code=403, detail="This ticket is not assigned to you.")
    if not allow_closed and ticket_state(ticket) != "active":
        raise HTTPException(status_code=409, detail="This ticket is already closed.")
    return agent, ticket
# SECTION END: Helpers


# ==============================================================================
# SECTION START: Models
# ==============================================================================

class StatusBody(BaseModel):
    status: str


class MessageBody(BaseModel):
    text: str = Field(..., max_length=MAX_MESSAGE_CHARS + 200)


class NoteBody(BaseModel):
    note: str = Field(..., max_length=2000)


class EndBody(BaseModel):
    outcome: str
    notes: str = Field(..., max_length=2200)


class ProfileBody(BaseModel):
    name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
# SECTION END: Models


# ==============================================================================
# SECTION START: Agent profile, availability and numbers
# ==============================================================================

async def _stats(agent: Dict[str, Any]) -> Dict[str, Any]:
    ids = _agent_ids(agent)
    mine = {"assigned_agent_id": {"$in": ids}}
    today = _now().replace(hour=0, minute=0, second=0, microsecond=0)
    waiting = await support_tickets_collection.count_documents({
        "status": {"$in": list(WAITING_STATUSES)},
        "$or": [{"assigned_agent_id": {"$exists": False}}, {"assigned_agent_id": {"$in": [None, ""]}}],
    })
    active = await support_tickets_collection.count_documents({**mine, "status": {"$in": list(ACTIVE_STATUSES)}})
    closed_today = await support_tickets_collection.count_documents({**mine, "status": {"$in": list(CLOSED_STATUSES)}, "closed_at": {"$gte": today}})
    closed_total = await support_tickets_collection.count_documents({**mine, "status": {"$in": list(CLOSED_STATUSES)}})
    escalated = await support_tickets_collection.count_documents({**mine, "status": {"$in": ["escalated", "Escalated"]}})
    rows = await support_tickets_collection.find(
        {**mine, "closed_at": {"$gte": _now() - timedelta(days=30)}}, {"accepted_at": 1, "opened_at": 1, "created_at": 1, "closed_at": 1},
    ).to_list(length=500)
    seconds = []
    for row in rows:
        start = row.get("accepted_at") or row.get("opened_at") or row.get("created_at")
        end = row.get("closed_at")
        if isinstance(start, datetime) and isinstance(end, datetime):
            if start.tzinfo is None:
                start = start.replace(tzinfo=timezone.utc)
            if end.tzinfo is None:
                end = end.replace(tzinfo=timezone.utc)
            gap = (end - start).total_seconds()
            if gap > 0:
                seconds.append(gap)
    average = int(sum(seconds) / len(seconds)) if seconds else 0
    return {
        "waiting": waiting, "active": active, "closed_today": closed_today, "closed_total": closed_total,
        "escalated": escalated, "average_handling_seconds": average,
        "average_handling": duration_text(_now() - timedelta(seconds=average), _now()) if average else "",
    }


@router.get("/api/customer-care/me")
async def cc_me(request: Request):
    agent = await _require_agent(request)
    doc = await customer_care_collection.find_one(await _agent_doc_filter(agent)) or {}
    return JSONResponse({
        "id": _agent_id(agent), "name": _agent_name({**agent, **{k: doc.get(k) for k in ("name", "full_name") if doc.get(k)}}),
        "email": agent.get("email") or "", "phone": doc.get("phone") or agent.get("phone") or "",
        "photo": doc.get("avatar") or doc.get("photo") or agent.get("avatar") or "",
        "status": doc.get("availability") if doc.get("availability") in AGENT_STATUSES else "offline",
        "status_changed_at": _iso(doc.get("availability_changed_at")),
        "stats": await _stats(agent),
    })


@router.patch("/api/customer-care/agents/{agent_id}/status")
async def cc_set_status(agent_id: str, request: Request, body: StatusBody):
    agent = await _require_agent(request, agent_id)
    status = body.status.strip().lower()
    if status not in AGENT_STATUSES:
        raise HTTPException(status_code=400, detail="Status must be online, away or offline.")
    await customer_care_collection.update_one(
        await _agent_doc_filter(agent), {"$set": {"availability": status, "availability_changed_at": _now(), "updated_at": _now()}},
    )
    return JSONResponse({"success": True, "status": status})


@router.patch("/api/customer-care/profile")
async def cc_update_profile(request: Request, body: ProfileBody):
    agent = await _require_agent(request)
    update: Dict[str, Any] = {}
    if body.name is not None:
        name = body.name.strip()
        if len(name) < 2:
            raise HTTPException(status_code=422, detail="Enter your name.")
        update["name"] = name
        update["full_name"] = name
    if body.phone is not None:
        phone = body.phone.strip()
        if phone and not re.fullmatch(r"\+?[0-9 ()\-]{7,20}", phone):
            raise HTTPException(status_code=422, detail="Enter a valid phone number.")
        update["phone"] = phone
    if not update:
        raise HTTPException(status_code=400, detail="Nothing to update.")
    update["updated_at"] = _now()
    result = await customer_care_collection.update_one(await _agent_doc_filter(agent), {"$set": update})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return JSONResponse({"success": True})
# SECTION END: Agent profile, availability and numbers


# ==============================================================================
# SECTION START: Queue
# ==============================================================================

@router.get("/api/customer-care/queue")
async def cc_queue(request: Request):
    """Tickets waiting for an agent, longest wait first."""
    await _require_agent(request)
    rows = await support_tickets_collection.find({
        "status": {"$in": list(WAITING_STATUSES)},
        "$or": [{"assigned_agent_id": {"$exists": False}}, {"assigned_agent_id": {"$in": [None, ""]}}],
    }).sort("created_at", 1).limit(100).to_list(length=100)
    tickets = [_ticket_out(row, await _customer(row)) for row in rows]
    return JSONResponse({"tickets": tickets, "total": len(tickets)})


@router.post("/api/customer-care/queue/{ticket_id}/accept")
async def cc_accept(ticket_id: str, request: Request):
    """Take a waiting ticket. Only one agent can win the same ticket."""
    agent = await _require_agent(request)
    ticket = await _get_ticket(ticket_id)
    now = _now()
    result = await support_tickets_collection.update_one(
        {
            "_id": ticket["_id"], "status": {"$in": list(WAITING_STATUSES)},
            "$or": [{"assigned_agent_id": {"$exists": False}}, {"assigned_agent_id": {"$in": [None, ""]}}],
        },
        {"$set": {
            "status": "in_progress", "assigned_agent_id": _agent_id(agent), "assigned_agent_name": _agent_name(agent),
            "agent_name": _agent_name(agent), "accepted_at": now, "updated_at": now,
            "opened_at": ticket.get("opened_at") or ticket.get("created_at") or now,
            "category": ticket.get("category") or ticket.get("reason") or ticket.get("subject") or "General enquiry",
        }},
    )
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="Another agent has already taken this ticket.")
    ticket = await _get_ticket(ticket_id)
    await _notify_customer(ticket, "Support is with you", f"{_agent_name(agent)} from customer care is now handling your ticket {_ticket_key(ticket)}.", "support_reply")
    return JSONResponse({"success": True, "ticket": _ticket_out(ticket, await _customer(ticket))})
# SECTION END: Queue


# ==============================================================================
# SECTION START: Conversations
# ==============================================================================

@router.get("/api/customer-care/chats")
async def cc_chats(request: Request):
    """Tickets this agent is handling now, most recently active first."""
    agent = await _require_agent(request)
    rows = await support_tickets_collection.find({
        "assigned_agent_id": {"$in": _agent_ids(agent)}, "status": {"$in": list(ACTIVE_STATUSES)},
    }).sort("updated_at", -1).limit(100).to_list(length=100)
    tickets = [_ticket_out(row, await _customer(row)) for row in rows]
    return JSONResponse({"tickets": tickets, "total": len(tickets)})


@router.get("/api/customer-care/chats/{ticket_id}")
async def cc_chat(ticket_id: str, request: Request):
    agent = await _require_agent(request)
    ticket = await _get_ticket(ticket_id)
    # A waiting ticket can be previewed by any agent; a taken one only by its agent.
    if ticket.get("assigned_agent_id") and not is_assigned_to(ticket, _agent_ids(agent)):
        raise HTTPException(status_code=403, detail="This ticket is assigned to another agent.")
    return JSONResponse({"ticket": _ticket_out(ticket, await _customer(ticket))})


@router.get("/api/customer-care/chats/{ticket_id}/messages")
async def cc_messages(ticket_id: str, request: Request):
    agent = await _require_agent(request)
    ticket = await _get_ticket(ticket_id)
    if ticket.get("assigned_agent_id") and not is_assigned_to(ticket, _agent_ids(agent)):
        raise HTTPException(status_code=403, detail="This ticket is assigned to another agent.")
    key = _ticket_key(ticket)
    rows = await support_messages_collection.find({"ticket_id": key}).sort("created_at", 1).limit(1000).to_list(length=1000)
    mine = set(_agent_ids(agent))
    messages = []
    for row in rows:
        role = str(row.get("sender_role") or row.get("sender_type") or "").lower()
        staff = role in STAFF_ROLES
        messages.append({
            "id": str(row.get("_id")),
            "text": row.get("text") or row.get("content") or "",
            "from": "me" if str(row.get("sender_id")) in mine else ("staff" if staff else "customer"),
            "sender_name": row.get("sender_name") or ("Support" if staff else ""),
            "sender_role": role,
            "created_at": _iso(row.get("created_at")),
        })
    return JSONResponse({"ticket_id": key, "state": ticket_state(ticket), "messages": messages})


@router.post("/api/customer-care/chats/{ticket_id}/messages")
async def cc_send_message(ticket_id: str, request: Request, body: MessageBody):
    agent, ticket = await _own_ticket(request, ticket_id)
    try:
        text = clean_message(body.text)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    now = _now()
    message = {
        "ticket_id": _ticket_key(ticket), "sender_id": _agent_id(agent), "sender_role": "customer_care",
        "sender_type": "customer_care", "sender_name": _agent_name(agent), "text": text, "content": text, "created_at": now,
    }
    result = await support_messages_collection.insert_one(message)
    await support_tickets_collection.update_one(
        {"_id": ticket["_id"]},
        {"$set": {"updated_at": now, "last_message": text[:300], "last_reply_at": now, "last_replied_by": _agent_id(agent)}},
    )
    await _notify_customer(ticket, "Support Reply", f"Support replied to your ticket {_ticket_key(ticket)}: {text[:240]}", "support_reply")
    return JSONResponse({"success": True, "message": {
        "id": str(result.inserted_id), "text": text, "from": "me", "sender_name": _agent_name(agent),
        "sender_role": "customer_care", "created_at": _iso(now),
    }}, status_code=201)


@router.post("/api/customer-care/chats/{ticket_id}/notes")
async def cc_add_note(ticket_id: str, request: Request, body: NoteBody):
    """Internal note for colleagues; never shown to the customer."""
    agent, ticket = await _own_ticket(request, ticket_id, allow_closed=True)
    note = body.note.strip()
    if len(note) < 3:
        raise HTTPException(status_code=422, detail="Write the note first.")
    entry = {"note": note, "by": _agent_id(agent), "by_name": _agent_name(agent), "at": _now()}
    await support_tickets_collection.update_one({"_id": ticket["_id"]}, {"$push": {"internal_notes": entry}, "$set": {"updated_at": _now()}})
    return JSONResponse({"success": True, "note": {"note": note, "by": entry["by_name"], "at": _iso(entry["at"])}}, status_code=201)


@router.post("/api/customer-care/chats/{ticket_id}/release")
async def cc_release(ticket_id: str, request: Request):
    """Put a ticket back in the queue for another agent."""
    agent, ticket = await _own_ticket(request, ticket_id)
    now = _now()
    await support_tickets_collection.update_one(
        {"_id": ticket["_id"], "assigned_agent_id": {"$in": _agent_ids(agent)}},
        {"$set": {"status": "open", "updated_at": now, "released_at": now, "released_by": _agent_id(agent)},
         "$unset": {"assigned_agent_id": "", "assigned_agent_name": "", "agent_name": "", "accepted_at": ""}},
    )
    return JSONResponse({"success": True})


@router.post("/api/customer-care/chats/{ticket_id}/end")
async def cc_end(ticket_id: str, request: Request, body: EndBody):
    agent, ticket = await _own_ticket(request, ticket_id)
    try:
        outcome, notes = validate_closing(body.outcome, body.notes)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    now = _now()
    opened = ticket.get("opened_at") or ticket.get("created_at")
    result = await support_tickets_collection.update_one(
        {"_id": ticket["_id"], "status": {"$in": list(ACTIVE_STATUSES)}, "assigned_agent_id": {"$in": _agent_ids(agent)}},
        {"$set": {
            "status": outcome, "resolution_notes": notes, "closed_at": now, "updated_at": now,
            "closed_by": _agent_id(agent), "duration": duration_text(opened, now),
            **({"resolved_at": now} if outcome == "resolved" else {"escalated_at": now}),
        }},
    )
    if not result.modified_count:
        raise HTTPException(status_code=409, detail="This ticket was already closed.")
    key = _ticket_key(ticket)
    if outcome == "resolved":
        await _notify_customer(ticket, "Ticket resolved", f"Your support ticket {key} has been resolved. Open a new ticket if you still need help.", "support_resolved")
    else:
        await _notify_customer(ticket, "Ticket escalated", f"Your support ticket {key} was passed to the administration team, who will follow up.", "support_escalated")
        try:
            await notifications_collection.insert_one({
                "user_id": "admin", "unique_id": "admin", "user_type": "admin", "title": "Support ticket escalated",
                "message": f"{_agent_name(agent)} escalated ticket {key}: {notes[:240]}", "type": "support_ticket",
                "ticket_id": key, "read": False, "created_at": now,
            })
        except Exception as exc:  # pragma: no cover
            if logger:
                logger.warning("[customer_care] escalation notice failed: %s", exc)
    return JSONResponse({"success": True, "status": outcome})
# SECTION END: Conversations


# ==============================================================================
# SECTION START: History
# ==============================================================================

@router.get("/api/customer-care/agents/{agent_id}/history")
async def cc_history(agent_id: str, request: Request, page: int = 1, limit: int = 20, outcome: str = ""):
    agent = await _require_agent(request, agent_id)
    page = max(1, page)
    limit = max(1, min(limit, 50))
    statuses = [s for s in CLOSED_STATUSES if not outcome or s.lower() == outcome.lower() or (outcome.lower() == "resolved" and s.lower() == "closed")]
    query = {"assigned_agent_id": {"$in": _agent_ids(agent)}, "status": {"$in": statuses}}
    total = await support_tickets_collection.count_documents(query)
    rows = await support_tickets_collection.find(query).sort("closed_at", -1).skip((page - 1) * limit).limit(limit).to_list(length=limit)
    tickets = [_ticket_out(row, await _customer(row)) for row in rows]
    return JSONResponse({"tickets": tickets, "total": total, "page": page, "pages": max(1, -(-total // limit))})
# SECTION END: History

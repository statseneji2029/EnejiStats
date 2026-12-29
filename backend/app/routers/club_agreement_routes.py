"""
club_agreement_routes.py
========================
Content management agreements between a content manager and a registered club.

They follow the player agreement: the manager proposes, the club accepts with the 12-character
code EnejiStats sends it, and either side can end it. While an agreement is active and inside its
dates the manager may request statistics for that club and its players; the club's wallet pays.

    content_manager_club_contracts  one document per agreement
        open_key  "<club_id>" while Pending or Active, unique: one content manager per club
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import re
import secrets
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from routers import content_manager_dashboard_routes as cm

router = APIRouter()
_database = None


def setup(main_globals: dict) -> None:
    global _database
    _database = main_globals["database"]


def _col():
    return _database["content_manager_club_contracts"]


class ClubAgreementBody(BaseModel):
    club_id: str = Field(min_length=1, max_length=120)
    title: str = Field(default="Club Content Management Agreement", max_length=120)
    start_date: date
    end_date: date
    responsibilities: str = Field(default="", max_length=600)
    message: str = Field(default="", max_length=800)


class ClubAgreementAnswer(BaseModel):
    contract_id: str
    action: str
    code: str = ""


class ClubAgreementEnd(BaseModel):
    reason: str = Field(default="", max_length=500)


def _today() -> date:
    # The platform's day starts in Lagos (UTC+1).
    return (datetime.utcnow() + timedelta(hours=1)).date()


def in_force(doc: dict, today: Optional[date] = None) -> bool:
    """Accepted, started and not past its end date."""
    day = (today or _today()).isoformat()
    return doc.get("status") == "Active" and str(doc.get("start_date") or "") <= day <= str(doc.get("end_date") or "")


async def _close_expired() -> None:
    await _col().update_many(
        {"status": {"$in": ["Active", "Pending"]}, "end_date": {"$lt": _today().isoformat()}},
        {"$set": {"status": "Expired", "updated_at": cm._now()}, "$unset": {"open_key": ""}})


async def active_agreements(manager_ids: List[str]) -> List[dict]:
    await _close_expired()
    rows = await _col().find({"manager_id": {"$in": manager_ids}, "status": "Active"}).to_list(length=300)
    return [row for row in rows if in_force(row)]


async def _tell(who: str, owner_id: str, kind: str, title: str, message: str, reference: str) -> None:
    key = "club_id" if who == "club" else "manager_id"
    await _database["notifications"].insert_one({
        "unique_id": owner_id, key: owner_id, "user_type": who, "type": kind, "title": title, "message": message,
        "reference_id": reference, "read": False, "created_at": cm._now()})


def _public(doc: dict, *, with_code: bool = False) -> dict:
    out = cm._ser(doc)
    out.pop("open_key", None)
    if not with_code or doc.get("status") != "Pending":
        out.pop("verification_code", None)      # proof of the club's consent: never shown to the manager
    if doc.get("status") == "Active" and not in_force(doc):
        out["starts_later"] = True
    return out


def _club_uid(club: dict) -> str:
    return str(club.get("club_id") or club.get("user_id") or club.get("_id"))


def _club_title(club: dict) -> str:
    return str(club.get("club_name") or club.get("full_name") or club.get("name") or "")


def _club_logo(club: dict) -> str:
    return str(club.get("logo_url") or club.get("logo") or club.get("photo_url") or "")
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: content manager side
# ==============================================================================
@router.get("/content-manager/search-clubs")
async def search_clubs(request: Request, q: str = "", limit: int = 20):
    """Registered clubs the manager can send an agreement to."""
    mine = cm._manager_identity(await cm._auth(request))
    await _close_expired()
    query: Dict[str, Any] = {}
    if q.strip():
        rule = {"$regex": re.escape(q.strip()[:80]), "$options": "i"}
        query = {"$or": [{f: rule} for f in ("club_name", "name", "full_name", "club_id")]}
    clubs = await cm.clubs_collection.find(query).sort("club_name", 1).limit(max(1, min(limit, 50))).to_list(length=50)
    held = {r["open_key"]: r for r in await _col().find(
        {"open_key": {"$in": [_club_uid(c) for c in clubs]}}).to_list(length=50)}
    rows = []
    for club in clubs:
        agreement = held.get(_club_uid(club))
        state = "none" if not agreement else agreement["status"].lower() if agreement["manager_id"] in mine else "taken"
        rows.append({"club_id": _club_uid(club), "club_name": _club_title(club), "logo_url": _club_logo(club),
                     "category": str(club.get("club_category") or club.get("club_level") or club.get("category") or ""),
                     "state": club.get("state") or "", "country": club.get("country") or "", "agreement": state})
    return JSONResponse({"clubs": cm._ser(rows)})


@router.get("/content-manager/club-contracts")
async def manager_club_agreements(request: Request):
    mine = list(cm._manager_identity(await cm._auth(request)))
    await _close_expired()
    rows = await _col().find({"manager_id": {"$in": mine}}).sort("created_at", -1).limit(200).to_list(length=200)
    return JSONResponse({"contracts": [_public(r) for r in rows]})


@router.post("/content-manager/club-contracts")
async def propose_club_agreement(body: ClubAgreementBody, request: Request):
    from services.stats_request_alignment import is_duplicate_key_error
    user = await cm._auth(request)
    club = await cm._club_channel()._resolve_club(body.club_id.strip())
    if not club:
        raise HTTPException(status_code=404, detail="This club is not registered on EnejiStats")
    if not body.title.strip():
        raise HTTPException(status_code=422, detail="Enter an agreement title")
    if body.start_date < _today():
        raise HTTPException(status_code=422, detail="The start date cannot be in the past")
    if body.end_date <= body.start_date:
        raise HTTPException(status_code=422, detail="The end date must be after the start date")
    if (body.end_date - body.start_date).days > 366:
        raise HTTPException(status_code=422, detail="An agreement can run for at most one year")
    await _close_expired()
    await _col().create_index([("open_key", 1)], unique=True, name="uniq_open_club_agreement",
                              partialFilterExpression={"open_key": {"$type": "string"}})
    now, uid = cm._now(), _club_uid(club)
    ref = f"CMC-{now.strftime('%Y%m%d')}-{secrets.token_hex(4).upper()}"
    code, manager = cm._verification_code(), cm._manager_name(user)
    doc = {"contract_id": ref, "open_key": uid, "manager_id": cm._manager_id(user), "manager_name": manager,
           "club_id": uid, "club_name": _club_title(club), "club_logo": _club_logo(club), "title": body.title.strip(),
           "start_date": body.start_date.isoformat(), "end_date": body.end_date.isoformat(),
           "responsibilities": body.responsibilities.strip(), "message": body.message.strip(),
           "verification_code": code, "status": "Pending", "created_at": now, "updated_at": now}
    try:
        await _col().insert_one(doc)
    except Exception as exc:
        if not is_duplicate_key_error(exc):
            raise
        raise HTTPException(status_code=409, detail="This club already has a pending or active agreement with a content manager") from exc
    await _tell("club", uid, "content_manager_contract", "Content Management Agreement",
                f"{manager} sent your club a content management agreement. Accept it under Account → Content Manager "
                f"with this verification code: {code}", ref)
    return JSONResponse({"success": True, "contract": _public(doc)})


@router.post("/content-manager/club-contracts/{contract_id}/terminate")
async def manager_ends_club_agreement(contract_id: str, body: ClubAgreementEnd, request: Request):
    mine = list(cm._manager_identity(await cm._auth(request)))
    return await _end({"contract_id": contract_id, "manager_id": {"$in": mine}}, "content_manager", body.reason.strip())


async def _end(query: dict, by: str, reason: str) -> JSONResponse:
    doc = await _col().find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="Agreement not found")
    if doc["status"] not in (("Active", "Pending") if by == "content_manager" else ("Active",)):
        raise HTTPException(status_code=409, detail="This agreement is already closed")
    status, now = "Terminated" if doc["status"] == "Active" else "Withdrawn", cm._now()
    saved = await _col().find_one_and_update(
        {"_id": doc["_id"], "status": doc["status"]},
        {"$set": {"status": status, "terminated_by": by, "termination_reason": reason, "terminated_at": now, "updated_at": now},
         "$unset": {"open_key": ""}}, return_document=True)
    if not saved:
        raise HTTPException(status_code=409, detail="This agreement has just changed. Refresh and try again.")
    if by == "club":
        await _tell("content_manager", doc["manager_id"], "content_manager_contract_terminated", "Club Agreement Ended",
                    f"{doc['club_name']} ended the content management agreement {doc['contract_id']}.", doc["contract_id"])
    else:
        await _tell("club", doc["club_id"], "content_manager_contract_terminated", "Content Management Agreement Ended",
                    f"{doc['manager_name']} {'ended' if status == 'Terminated' else 'withdrew'} the agreement {doc['contract_id']}.",
                    doc["contract_id"])
    return JSONResponse({"success": True, "contract": _public(saved)})
# SECTION END: content manager side


# ==============================================================================
# SECTION START: club side
# ==============================================================================
async def _own_club(request: Request, uid: str) -> dict:
    """Only the club itself reads the code or answers an agreement."""
    channel = cm._club_channel()
    user = await channel.get_current_user(request)
    if str(user.get("role") or user.get("user_type") or "").strip().lower() != "club":
        raise HTTPException(status_code=403, detail="Club access required")
    channel._require_auth(user, uid)
    club = await channel._resolve_club(uid)
    if not club:
        raise HTTPException(status_code=404, detail="Club not found")
    return club


@router.get("/club/{uid}/content-manager-contracts")
async def club_agreements(uid: str, request: Request):
    club = await _own_club(request, uid)
    await _close_expired()
    rows = await _col().find({"club_id": _club_uid(club)}).sort("created_at", -1).limit(100).to_list(length=100)
    return JSONResponse({"contracts": [_public(r, with_code=True) for r in rows]})


@router.post("/club/{uid}/content-manager-contracts/respond")
async def answer_club_agreement(uid: str, body: ClubAgreementAnswer, request: Request):
    club = await _own_club(request, uid)
    if body.action not in ("accept", "decline"):
        raise HTTPException(status_code=400, detail="Action must be accept or decline")
    await _close_expired()
    doc = await _col().find_one({"contract_id": body.contract_id, "club_id": _club_uid(club)})
    if not doc:
        raise HTTPException(status_code=404, detail="Agreement not found")
    accept, now = body.action == "accept", cm._now()
    if accept and not secrets.compare_digest(body.code.strip().upper().encode(), str(doc["verification_code"]).encode()):
        raise HTTPException(status_code=400, detail="The verification code does not match")
    change: Dict[str, Any] = {"$set": {"status": "Active" if accept else "Declined", "responded_at": now, "updated_at": now}}
    if not accept:
        change["$unset"] = {"open_key": ""}
    saved = await _col().find_one_and_update({"_id": doc["_id"], "status": "Pending"}, change, return_document=True)
    if not saved:
        raise HTTPException(status_code=409, detail="This agreement is no longer pending")
    word = "accepted" if accept else "declined"
    await _tell("content_manager", doc["manager_id"], "content_manager_contract_response", "Club Agreement Response",
                f"{doc['club_name']} {word} the content management agreement {doc['contract_id']}.", doc["contract_id"])
    return JSONResponse({"success": True, "contract": _public(saved), "message": f"Content management agreement {word}"})


@router.post("/club/{uid}/content-manager-contracts/{contract_id}/terminate")
async def club_ends_agreement(uid: str, contract_id: str, body: ClubAgreementEnd, request: Request):
    club = await _own_club(request, uid)
    return await _end({"contract_id": contract_id, "club_id": _club_uid(club)}, "club", body.reason.strip())
# SECTION END: club side

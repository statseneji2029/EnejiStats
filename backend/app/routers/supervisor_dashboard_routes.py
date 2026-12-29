"""
ENEJISTATS — Supervisor Dashboard Routes
==========================================
Every endpoint behind the supervisor dashboard (frontend-src/dashboards/supervisor) and the
officer's side of the supervisor chat. The shared rules (assignments, monitoring, review
data) live in supervisor_ops.py; pay rules live in pay_rules.py.

    GET    /api/supervisor/session
    GET    /api/supervisor/{sid}/overview
    GET    /api/supervisor/{sid}/live-monitoring
    GET    /api/supervisor/{sid}/matches                      GET .../matches/{match_id}
    POST   /api/supervisor/{sid}/matches/{match_id}/assign | give-stats | recruit | release
    GET    /api/supervisor/{sid}/assignments                  POST .../assignments/create
    POST   /api/supervisor/{sid}/assignments/{aid}/withdraw | send
    DELETE /api/supervisor/{sid}/assignments/{aid}/delete
    GET    /api/supervisor/{sid}/dcos                         POST .../dcos/add
    DELETE /api/supervisor/{sid}/dcos/{dco_id}/remove
    GET    /api/supervisor/{sid}/pending-approvals | submissions-history | submissions/{id}
    POST   /api/supervisor/{sid}/submissions/{id}/approve | reject
    GET    /api/supervisor/{sid}/earnings                     GET|POST .../payout-requests
    GET    /api/supervisor/{sid}/notifications                PATCH .../read-all, .../{id}/read
    DELETE /api/supervisor/{sid}/notifications/{id}
    GET    /api/supervisor/{sid}/chat/threads                 GET .../{tid}/messages  POST .../{tid}/send
    GET|POST /api/dco/supervisor-chat
    GET|PATCH profile, POST photo, GET|PATCH withdrawal-account, GET subscription[/history]

/api/support/* (tickets) is owned by club_dashboard_routes.py and /api/auth/* by auth.py.
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
import json
import math
import secrets
from typing import Any, List, Optional

from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from services import pay_rules
from services import supervisor_ops as ops
from services import supervisor_stats_grants as grants
from services.pricing_module import adjust_token_wallet
from services.stats_request_alignment import RELEASED_STATUSES, complete_assignment_work, match_is_cancelled

database = None
get_current_user = None
normalize_role = None
MongoSerializer = None
logger = None
upload_to_cloudinary = None
pricing_service = None
club_tokens_collection = None
player_tokens_collection = None
_DEPS_READY = False

router = APIRouter(prefix="/api", tags=["Supervisor Dashboard"])

_PRIVATE = ("password", "password_hash", "hashed_password", "liveness_token", "reset_code", "reset_token", "otp")


def _setup_dependencies(main_globals: dict) -> None:
    """Called once by main.py after its shared objects exist."""
    global database, get_current_user, normalize_role, MongoSerializer, logger, upload_to_cloudinary
    global pricing_service, club_tokens_collection, player_tokens_collection, _DEPS_READY
    if _DEPS_READY:
        return
    database = main_globals.get("database")
    if database is None:
        raise RuntimeError("Database dependency was not injected into supervisor_dashboard_routes.")
    get_current_user = main_globals["get_current_user"]
    normalize_role = main_globals["normalize_role"]
    MongoSerializer = main_globals["MongoSerializer"]
    logger = main_globals["logger"]
    upload_to_cloudinary = main_globals.get("upload_to_cloudinary")
    pricing_service = main_globals.get("pricing_service")
    club_tokens_collection = main_globals.get("club_tokens_collection")
    if club_tokens_collection is None:
        club_tokens_collection = database["club_tokens"]
    player_tokens_collection = main_globals.get("player_tokens_collection")
    if player_tokens_collection is None:
        player_tokens_collection = database["player_tokens"]
    ops.setup(main_globals)
    grants.setup(main_globals)
    _DEPS_READY = True
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: identity
# ==============================================================================
async def _supervisor_doc(identifier: str) -> dict:
    doc = await database["supervisors"].find_one(ops.id_clauses(identifier, "supervisor_id", "user_id"))
    if not doc:
        raise HTTPException(status_code=404, detail="Supervisor not found")
    return doc


def _role_of(user: dict) -> str:
    try:
        return normalize_role(user.get("role") or user.get("user_type") or "")
    except (ValueError, TypeError):
        return ""


async def _identity(request: Request, supervisor_id: str):
    """(canonical id, every id of this supervisor, record). The owner or an admin only."""
    caller = await get_current_user(request)
    role = _role_of(caller)
    if role not in ("supervisor", "admin"):
        raise HTTPException(status_code=403, detail="Supervisor access required")
    doc = await _supervisor_doc(supervisor_id)
    aliases = ops.aliases_of(doc, "supervisor_id")
    if role == "supervisor":
        mine = {ops.text(caller.get(k)) for k in ("supervisor_id", "user_id", "_id")} - {""}
        if not mine & aliases:
            raise HTTPException(status_code=403, detail="Access denied")
    return ops.first(doc, "supervisor_id", "user_id") or str(doc["_id"]), aliases, doc


def _json(content: Any, status: int = 200) -> JSONResponse:
    return JSONResponse(content=MongoSerializer.serialize_value(content), status_code=status)


def _public(doc: dict) -> dict:
    data = MongoSerializer.serialize_document(doc)
    for key in _PRIVATE:
        data.pop(key, None)
    languages = data.get("languages")
    if isinstance(languages, str) and languages.startswith("["):
        try:
            languages = json.loads(languages)
        except ValueError:
            pass
    if isinstance(languages, list):
        data["languages"] = ", ".join(str(x) for x in languages)
    return data
# SECTION END: identity


# ==============================================================================
# SECTION START: session, profile, account
# ==============================================================================
@router.get("/supervisor/session")
async def get_supervisor_session(request: Request):
    caller = await get_current_user(request)
    if _role_of(caller) != "supervisor":
        raise HTTPException(status_code=403, detail="Supervisor access required")
    doc = await _supervisor_doc(ops.text(caller.get("supervisor_id") or caller.get("user_id") or caller.get("_id")))
    profile = _public(doc)
    profile["supervisor_id"] = ops.first(doc, "supervisor_id", "user_id") or str(doc["_id"])
    return _json({"supervisor_id": profile["supervisor_id"], "user": profile})


class SupervisorProfileUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    languages: Optional[str] = Field(default=None, max_length=200)


@router.get("/supervisor/{supervisor_id}/profile")
async def get_supervisor_profile(supervisor_id: str, request: Request):
    _, aliases, doc = await _identity(request, supervisor_id)
    approved = await database["stat_submissions"].find(
        {"supervisor_id": {"$in": list(aliases)}, "status": "approved"}, {"match_id": 1}).to_list(length=5000)
    profile = _public(doc)
    profile.setdefault("name", ops.person_name(doc))
    profile["dcosCount"] = len(await ops.team_docs(aliases))
    profile["totalApprovals"] = len(approved)
    profile["totalMatchesSupervised"] = len({r.get("match_id") for r in approved if r.get("match_id")})
    return _json(profile)


@router.patch("/supervisor/{supervisor_id}/profile")
async def update_supervisor_profile(supervisor_id: str, request: Request, body: SupervisorProfileUpdate):
    _, _, doc = await _identity(request, supervisor_id)
    updates: dict = {}
    if body.full_name is not None:
        if len(body.full_name.strip()) < 2:
            raise HTTPException(status_code=422, detail="Enter your full name")
        updates["name"] = updates["full_name"] = body.full_name.strip()
    if body.phone is not None:
        updates["phone"] = body.phone.strip()
    if body.languages is not None:
        updates["languages"] = body.languages.strip()
    if updates:
        updates["updated_at"] = ops.now_utc()
        await database["supervisors"].update_one({"_id": doc["_id"]}, {"$set": updates})
    return _json(_public(await database["supervisors"].find_one({"_id": doc["_id"]})))


@router.post("/supervisor/{supervisor_id}/photo")
async def upload_supervisor_photo(supervisor_id: str, request: Request, photo: UploadFile = File(...)):
    sid, _, doc = await _identity(request, supervisor_id)
    if not upload_to_cloudinary:
        raise HTTPException(status_code=503, detail="File upload service unavailable")
    if photo.content_type not in {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"}:
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG, WEBP or GIF image")
    contents = await photo.read()
    if not contents or len(contents) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="The image must be under 10 MB")
    try:
        url = await upload_to_cloudinary(contents, filename=photo.filename or f"{sid}.jpg", resource_type="image",
                                         user_type="supervisor", file_category="photos")
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Photo upload failed for supervisor %s: %s", sid, exc)
        raise HTTPException(status_code=503, detail="Photo upload failed. File storage may not be configured.")
    await database["supervisors"].update_one(
        {"_id": doc["_id"]}, {"$set": {"photo": url, "profileImage": url, "updated_at": ops.now_utc()}})
    return _json({"photo_url": url, "profileImage": url})


class WithdrawalAccountUpdate(BaseModel):
    bank_name: str = Field(min_length=2, max_length=120)
    account_number: str = Field(min_length=6, max_length=34)
    account_name: str = Field(min_length=2, max_length=120)


@router.get("/supervisor/{supervisor_id}/withdrawal-account")
async def get_supervisor_withdrawal_account(supervisor_id: str, request: Request):
    _, _, doc = await _identity(request, supervisor_id)
    saved = doc.get("withdrawal_account") or {}
    return _json({"bank_name": saved.get("bank_name", ""), "account_number": saved.get("account_number", ""),
                  "account_name": saved.get("account_name") or ops.person_name(doc)})


@router.patch("/supervisor/{supervisor_id}/withdrawal-account")
async def update_supervisor_withdrawal_account(supervisor_id: str, request: Request, body: WithdrawalAccountUpdate):
    _, _, doc = await _identity(request, supervisor_id)
    account = {"bank_name": body.bank_name.strip(), "account_number": body.account_number.strip(),
               "account_name": body.account_name.strip(), "updated_at": ops.now_utc().isoformat()}
    if not account["account_number"].replace(" ", "").isalnum():
        raise HTTPException(status_code=422, detail="Enter a valid account number")
    await database["supervisors"].update_one(
        {"_id": doc["_id"]}, {"$set": {"withdrawal_account": account, "updated_at": ops.now_utc()}})
    return _json({"message": "Withdrawal account saved", **account})


@router.get("/supervisor/{supervisor_id}/subscription")
async def get_supervisor_subscription(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    sub = await database["subscriptions"].find_one({"user_id": {"$in": list(aliases)}}, sort=[("created_at", -1)])
    if not sub:
        return _json({"subscription_status": "NOT_REQUIRED"})
    return _json(MongoSerializer.serialize_document(sub))


@router.get("/supervisor/{supervisor_id}/subscription/history")
async def get_supervisor_subscription_history(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    ids = list(aliases)
    history = await database["subscriptions"].find({"user_id": {"$in": ids}}).to_list(length=100)
    references = {h.get("reference") for h in history}
    intents = await database["payment_intents"].find(
        {"user_id": {"$in": ids}, "paymentType": "SUBSCRIPTION",
         "status": {"$in": ["approved", "completed", "pending"]}}).to_list(length=100)
    history += [i for i in intents if i.get("reference") not in references]
    history.sort(key=lambda x: ops.iso(x.get("created_at") or x.get("date")) or "", reverse=True)
    return _json([MongoSerializer.serialize_document(h) for h in history])
# SECTION END: session, profile, account


# ==============================================================================
# SECTION START: overview, monitoring, matches, assignments
# ==============================================================================
@router.get("/supervisor/{supervisor_id}/overview")
async def supervisor_overview(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.overview(aliases))


@router.get("/supervisor/{supervisor_id}/live-monitoring")
async def get_live_monitoring(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.control_room(aliases))


@router.get("/supervisor/{supervisor_id}/matches")
async def supervisor_matches(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    return _json({"matches": await ops.match_list(aliases)})


@router.get("/supervisor/{supervisor_id}/matches/{match_id}")
async def supervisor_match(supervisor_id: str, match_id: str, request: Request):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.match_detail(aliases, match_id, sid))


class AssignBody(BaseModel):
    dco_id: str
    player_ids: List[str] = Field(default_factory=list)
    team: bool = False
    notes: Optional[str] = Field(default="", max_length=500)


class RecruitBody(BaseModel):
    dco_id: str
    standby: bool = False


@router.post("/supervisor/{supervisor_id}/matches/{match_id}/assign")
async def supervisor_assign(supervisor_id: str, match_id: str, request: Request, body: AssignBody):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.assign(request, sid, aliases, match_id, body.dco_id, body.player_ids, body.team,
                                  (body.notes or "").strip()))


class GiveStatsBody(BaseModel):
    dco_id: str
    player_id: str
    heatmap: bool = False
    notes: Optional[str] = Field(default="", max_length=500)


@router.post("/supervisor/{supervisor_id}/matches/{match_id}/give-stats")
async def supervisor_give_stats(supervisor_id: str, match_id: str, request: Request, body: GiveStatsBody):
    """Track one player who has no stats request. The player pays before seeing the statistics."""
    sid, aliases, supervisor = await _identity(request, supervisor_id)
    return _json(await ops.give_stats(request, sid, aliases, ops.person_name(supervisor), match_id, body.dco_id,
                                      body.player_id.strip(), body.heatmap, (body.notes or "").strip()))


@router.post("/supervisor/{supervisor_id}/matches/{match_id}/recruit")
async def supervisor_recruit(supervisor_id: str, match_id: str, request: Request, body: RecruitBody):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.recruit(sid, aliases, match_id, body.dco_id, body.standby))


@router.post("/supervisor/{supervisor_id}/matches/{match_id}/release")
async def supervisor_release(supervisor_id: str, match_id: str, request: Request, body: RecruitBody):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.release(sid, aliases, match_id, body.dco_id))


@router.get("/supervisor/{supervisor_id}/assignments")
async def get_supervisor_assignments(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    rows, _raw = await ops.supervised_work(aliases)
    return _json(rows)


class UnlistedAssignment(BaseModel):
    dco_id: str
    home_team: str = Field(max_length=120)
    away_team: str = Field(max_length=120)
    match_date: str = Field(max_length=10)
    match_time: str = Field(max_length=5)
    venue: Optional[str] = Field(default="", max_length=160)
    venue_state: Optional[str] = Field(default="", max_length=80)
    venue_lga: Optional[str] = Field(default="", max_length=80)
    venue_country: Optional[str] = Field(default="", max_length=80)
    competition: Optional[str] = Field(default="", max_length=120)
    competition_id: Optional[str] = Field(default="", max_length=40)
    notes: Optional[str] = Field(default="", max_length=500)


@router.post("/supervisor/{supervisor_id}/assignments/create")
async def create_supervisor_assignment(supervisor_id: str, request: Request, body: UnlistedAssignment):
    sid, aliases, _ = await _identity(request, supervisor_id)
    payload = body.model_dump()
    # A competition is chosen from the catalogue (catalogue_routes.py), never typed freely.
    from routers import catalogue_routes
    payload.update(await catalogue_routes.competition_fields(payload.get("competition"), payload.pop("competition_id", None)))
    return _json(await ops.create_unlisted(sid, aliases, payload.pop("dco_id"), payload), 201)


@router.post("/supervisor/{supervisor_id}/assignments/{assignment_id}/withdraw")
async def withdraw_supervisor_assignment(supervisor_id: str, assignment_id: str, request: Request):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.withdraw(sid, aliases, assignment_id))


@router.post("/supervisor/{supervisor_id}/assignments/{assignment_id}/send")
async def send_legacy_assignment(supervisor_id: str, assignment_id: str, request: Request):
    sid, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.send_legacy(sid, aliases, assignment_id))


@router.delete("/supervisor/{supervisor_id}/assignments/{assignment_id}/delete")
async def delete_supervisor_assignment(supervisor_id: str, assignment_id: str, request: Request):
    """Removes an old record that never reached the officer."""
    _, aliases, _ = await _identity(request, supervisor_id)
    result = await database["supervisor_assignments"].delete_one(
        {"$and": [ops.id_clauses(assignment_id), {"supervisor_id": {"$in": list(aliases)}},
                  {"status": {"$ne": "completed"}}]})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Record not found")
    return _json({"message": "Record deleted"})
# SECTION END: overview, monitoring, matches, assignments


# ==============================================================================
# SECTION START: team
# ==============================================================================
class AddDCORequest(BaseModel):
    email: str


@router.get("/supervisor/{supervisor_id}/dcos")
async def get_supervisor_dcos(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    return _json(await ops.team_directory(aliases))


@router.post("/supervisor/{supervisor_id}/dcos/add")
async def add_dco_to_supervisor(supervisor_id: str, request: Request, body: AddDCORequest):
    sid, aliases, supervisor = await _identity(request, supervisor_id)
    email = body.email.strip()
    if not email:
        raise HTTPException(status_code=400, detail="Enter the officer's email address")
    dco = await database["dcos"].find_one({"email": {"$in": [email, email.lower()]}})
    if not dco:
        raise HTTPException(status_code=404, detail=f"No officer account uses {email}")
    owner = ops.text(dco.get("supervisor_id"))
    if owner and owner not in aliases:
        raise HTTPException(status_code=409, detail="This officer is already in another supervisor's team")
    if not owner:
        if dco.get("is_active") is False:
            raise HTTPException(status_code=409, detail="This officer's account is not active")
        if len(await ops.team_docs(aliases)) >= ops.MAX_TEAM:
            raise HTTPException(status_code=400, detail="A team can have at most 11 officers")
        await database["dcos"].update_one({"_id": dco["_id"]}, {"$set": {"supervisor_id": sid, "updated_at": ops.now_utc()}})
        key = f"team-add:{sid}:{ops.dco_key(dco)}:{ops.now_utc().timestamp()}"
        await ops.notify(ops.dco_key(dco), "dco", "Added to Supervisor Team",
                         f"You are now in {ops.person_name(supervisor)}'s team.", "team_assignment", key)
    return _json(ops.dco_card(dco))


@router.delete("/supervisor/{supervisor_id}/dcos/{dco_id}/remove")
async def remove_dco_from_supervisor(supervisor_id: str, dco_id: str, request: Request):
    sid, aliases, supervisor = await _identity(request, supervisor_id)
    dco = await ops.find_dco(dco_id)
    if not dco:
        raise HTTPException(status_code=404, detail="Officer not found")
    if ops.text(dco.get("supervisor_id")) not in aliases:
        raise HTTPException(status_code=403, detail="This officer is not in your team")
    await database["dcos"].update_one({"_id": dco["_id"]}, {"$unset": {"supervisor_id": ""}, "$set": {"updated_at": ops.now_utc()}})
    await ops.notify(ops.dco_key(dco), "dco", "Removed from Supervisor Team",
                     f"You are no longer in {ops.person_name(supervisor)}'s team.", "team_removal",
                     f"team-remove:{sid}:{ops.dco_key(dco)}:{ops.now_utc().timestamp()}")
    return _json({"message": "Officer removed from your team"})
# SECTION END: team


# ==============================================================================
# SECTION START: review
# ==============================================================================
PENDING = ["pending_approval", "submitted"]


async def _find_submission(submission_id: str):
    for name in ("stat_submissions", "player_stats"):
        doc = await database[name].find_one(ops.id_clauses(submission_id, "submission_id", "id"))
        if doc:
            return database[name], doc
    return None, None


async def _owned_submission(aliases: set, submission_id: str):
    col, sub = await _find_submission(submission_id)
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    owner = ops.text(sub.get("supervisor_id"))
    if owner and owner not in aliases:
        raise HTTPException(status_code=403, detail="Submission belongs to a different supervisor")
    if not owner:
        dco = await ops.find_dco(ops.first(sub, "dco_id", "scout_id"))
        if not dco or ops.text(dco.get("supervisor_id")) not in aliases:
            raise HTTPException(status_code=403, detail="Submission is not from your team")
    return col, sub


@router.get("/supervisor/{supervisor_id}/pending-approvals")
async def get_pending_approvals(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    rows = await ops.submission_rows(aliases, PENDING)
    return _json([await ops.present_submission(r, detail=False) for r in rows])


@router.get("/supervisor/{supervisor_id}/submissions-history")
async def get_submissions_history(supervisor_id: str, request: Request, status: Optional[str] = None, limit: int = 100):
    _, aliases, _ = await _identity(request, supervisor_id)
    wanted = [status] if status and status != "all" else ["approved", "rejected", "completed", "verified", "paid"]
    rows = await ops.submission_rows(aliases, wanted, max(1, min(limit, 300)))
    return _json([await ops.present_submission(r, detail=False) for r in rows])


@router.get("/supervisor/{supervisor_id}/submissions/{submission_id}")
async def get_submission(supervisor_id: str, submission_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    _, sub = await _owned_submission(aliases, submission_id)
    return _json(await ops.present_submission(sub))


class ApproveSubmissionRequest(BaseModel):
    notes: Optional[str] = Field(default="", max_length=1000)


class RejectSubmissionRequest(BaseModel):
    notes: str = Field(max_length=1000)


def _assignment_ids(sub: dict) -> list:
    return list(dict.fromkeys([str(x) for x in (sub.get("assignment_ids") or []) if x]
                              + ([str(sub["assignment_id"])] if sub.get("assignment_id") else [])))


async def _is_void(assignment_id: str) -> bool:
    keys = ops.id_clauses(assignment_id, "assignment_id", "request_id")
    row = await database["dco_assignments"].find_one(ops.id_clauses(assignment_id, "assignment_id"))
    if row is None:
        row = await database["stats_requests"].find_one(keys)
    return str((row or {}).get("status") or "") in RELEASED_STATUSES


def _fixture_of_submission(sub: dict) -> str:
    match = sub.get("match") or {}
    home = sub.get("home_team") or match.get("home_team_name") or match.get("home_team") or "Home"
    away = sub.get("away_team") or match.get("away_team_name") or match.get("away_team") or "Away"
    return f"{home} vs {away}"


async def _tell_about_review(sub: dict, approved: bool, notes: str) -> None:
    """Officer and admin always; on approval also the players and clubs whose statistics went live."""
    label = _fixture_of_submission(sub)
    sid = str(sub.get("_id"))
    match_id = ops.first(sub, "match_id") or ops.first(sub.get("match"), "match_id")
    extra = {"match_id": match_id, "submission_id": sid}
    stamp = ops.now_utc().timestamp()
    dco_id = ops.first(sub, "dco_id", "scout_id")
    if approved:
        await ops.notify(dco_id, "dco", "Submission Approved", f"Your stats submission for {label} was approved.",
                         "submission_approved", f"submission-approved:{sid}", extra)
    else:
        await ops.notify(dco_id, "dco", "Submission Sent Back",
                         f"Your stats submission for {label} was sent back. Reason: {notes}",
                         "submission_rejected", f"submission-rejected:{sid}:{stamp}", extra)
    await ops.notify("admin", "admin", "Submission Approved" if approved else "Submission Sent Back",
                     f"The supervisor {'approved' if approved else 'sent back'} the statistics for {label}.",
                     "submission_reviewed", f"submission-reviewed:{sid}:{'ok' if approved else stamp}", extra)
    if not approved:
        return

    rows = await database["stat_submission_players"].find({"submission_id": sub.get("_id")}).to_list(length=200)
    for row in rows:
        pid = ops.text(row.get("player_id"))
        if not pid or row.get("grant_request_id"):      # locked stats: supervisor_stats_grants tells the player
            continue
        kind, key = "stats_completed", f"stats-approved:{sid}:{pid}"
        aid = ops.text(row.get("assignment_id"))
        if aid:
            work = await database["dco_assignments"].find_one(ops.id_clauses(aid, "assignment_id")) or {}
            reference = ops.first(work, "player_request_id", "request_reference_id", "reference_id")
            if reference:     # the player dashboard looks for this key, so it is not announced twice
                kind, key = "stats_request_status", f"stats_request_status:{reference}:completed"
        await ops.notify(pid, "player", "Match Statistics Approved",
                         f"Your statistics for {label} are approved and on your Stats page.", kind, key, extra)
    if ops.first(sub, "entity_type") == "club" or ops.first(sub, "tracking_type") == "club":
        live_doc = await database["live_matches"].find_one({"match_id": match_id}) or {}
        lineups = (sub.get("club_tracking") or {}).get("lineups") or {}
        clubs = {ops.text(live_doc.get("home_club_id")), ops.text(live_doc.get("away_club_id"))} \
            | {ops.text((lineups.get(side) or {}).get("club_id")) for side in ("home", "away")}
        for club_id in clubs - {""}:
            await ops.notify(club_id, "club", "Match Statistics Approved",
                             f"The statistics for {label} are approved and on your Stats page.",
                             "match_result", f"stats-approved:{sid}:{club_id}", extra)


@router.post("/supervisor/{supervisor_id}/submissions/{submission_id}/approve")
async def approve_submission(supervisor_id: str, submission_id: str, request: Request, body: ApproveSubmissionRequest):
    sid, aliases, _ = await _identity(request, supervisor_id)
    col, sub = await _owned_submission(aliases, submission_id)
    if sub.get("status") not in PENDING:
        raise HTTPException(status_code=409, detail=f"This submission is already {sub.get('status')}")
    aids = _assignment_ids(sub)
    if not aids:
        linked = await database["dco_assignments"].find(
            {"submission_id": {"$in": [str(sub.get("_id")), sub.get("_id")]}}).to_list(length=50)
        aids = [str(x.get("assignment_id") or x.get("_id")) for x in linked]
    match_id = ops.first(sub, "match_id") or ops.first(sub.get("match"), "match_id")
    if match_id and await match_is_cancelled([database["matches"]], match_id):
        raise HTTPException(status_code=409, detail="This match was cancelled, so it cannot be approved")
    live = [aid for aid in aids if not await _is_void(aid)]
    if aids and not live:
        raise HTTPException(status_code=409, detail="This work was cancelled or closed. Send it back to clear it.")
    now = ops.now_utc()
    changed = await col.update_one(
        {"_id": sub["_id"], "status": {"$in": PENDING}},
        {"$set": {"status": "approved", "supervisor_id": sid, "supervisor_notes": (body.notes or "").strip(),
                  "approved_by": sid, "approved_at": now, "updated_at": now}})
    if not changed.modified_count:
        raise HTTPException(status_code=409, detail="This submission was just reviewed")
    for aid in live:
        await database["dco_assignments"].update_one(
            ops.id_clauses(aid, "assignment_id"), {"$set": {"status": "completed", "approved_at": now, "updated_at": now}})
    # Locked player statistics: takes the player's tokens, or asks for them, before the request closes.
    try:
        await grants.on_reviewed(sub, True)
    except Exception:
        logger.exception("Supervisor-given stats of submission %s were not charged; the sweep retries", sub["_id"])
    for aid in live:      # approval finishes the stats request too, which settles its tokens
        try:
            result = await complete_assignment_work(
                aid, requests=database["stats_requests"], assignments=database["dco_assignments"],
                club_tokens=club_tokens_collection, player_tokens=player_tokens_collection,
                adjust=adjust_token_wallet, actor=sid)
            if result in ("wallet_failed", "unknown_payer"):
                logger.error("Assignment %s approved but its tokens were not settled: %s", aid, result)
        except Exception:
            logger.exception("Could not complete the stats request for assignment %s", aid)
    if match_id:
        await database["matches"].update_one(
            {"match_id": match_id, "tracking_status": "pending_approval"}, {"$set": {"tracking_status": "completed", "updated_at": now}})
        await database["live_matches"].update_one(
            {"match_id": match_id, "submission_id": sub["_id"]}, {"$set": {"submission_status": "approved"}})
    await _tell_about_review(sub, True, "")
    return _json({"message": "Submission approved", "submission_id": submission_id, "status": "approved"})


@router.post("/supervisor/{supervisor_id}/submissions/{submission_id}/reject")
async def reject_submission(supervisor_id: str, submission_id: str, request: Request, body: RejectSubmissionRequest):
    sid, aliases, _ = await _identity(request, supervisor_id)
    notes = body.notes.strip()
    if len(notes) < 5:
        raise HTTPException(status_code=400, detail="Tell the officer what to correct (at least 5 characters)")
    col, sub = await _owned_submission(aliases, submission_id)
    if sub.get("status") not in PENDING:
        raise HTTPException(status_code=409, detail=f"This submission is already {sub.get('status')}")
    now = ops.now_utc()
    changed = await col.update_one(
        {"_id": sub["_id"], "status": {"$in": PENDING}},
        {"$set": {"status": "rejected", "supervisor_id": sid, "supervisor_notes": notes,
                  "rejected_by": sid, "rejected_at": now, "updated_at": now}})
    if not changed.modified_count:
        raise HTTPException(status_code=409, detail="This submission was just reviewed")
    for aid in _assignment_ids(sub):     # work already completed in the same submission is not reopened
        result = await database["dco_assignments"].update_one(
            {"$and": [ops.id_clauses(aid, "assignment_id"), {"status": {"$nin": ["completed", *RELEASED_STATUSES]}}]},
            {"$set": {"status": "rejected", "rejection_reason": notes, "rejected_at": now, "updated_at": now}})
        if not result.matched_count:
            # Match Centre keeps the work on the request. "rejected" would close and refund it there,
            # so it stays with the officer, marked as sent back.
            await database["stats_requests"].update_one(
                {"$and": [ops.id_clauses(aid, "assignment_id", "request_id"),
                          {"status": "pending_approval"}]},
                {"$set": {"status": "accepted", "review_status": "returned", "rejection_reason": notes,
                          "rejected_at": now, "updated_at": now}})
    await grants.on_reviewed(sub, False)
    match_id = ops.first(sub, "match_id")
    if match_id:
        await database["live_matches"].update_one(
            {"match_id": match_id, "submission_id": sub["_id"]}, {"$set": {"submission_status": "rejected"}})
    await _tell_about_review(sub, False, notes)
    return _json({"message": "Submission sent back to the officer", "submission_id": submission_id, "status": "rejected"})
# SECTION END: review


# ==============================================================================
# SECTION START: earnings and payouts
# ==============================================================================
async def _earnings(aliases: set, doc: dict) -> dict:
    tier = ops.first(doc, "tier") or "1"
    rates = pay_rules.rate_table(pricing_service, "supervisor", tier)
    rows: list = []
    for name in ("stat_submissions", "player_stats"):
        rows += await database[name].find(
            {"supervisor_id": {"$in": list(aliases)}, "status": "approved"}).to_list(length=20000)
    rows.sort(key=lambda r: ops.iso(r.get("approved_at") or r.get("submitted_at")) or "", reverse=True)
    names: dict = {}
    activities, earned = [], 0.0
    for row in rows:
        amount = pay_rules.amount_for(row, rates)
        earned += amount
        if len(activities) < 200:
            dco_id = ops.first(row, "dco_id", "scout_id")
            if dco_id not in names:
                names[dco_id] = ops.person_name(await ops.find_dco(dco_id)) or ops.first(row, "dco_name", "scout_name")
            levels = pay_rules.payable_levels(row)
            activities.append({
                "match": _fixture_of_submission(row), "dco_name": names[dco_id], "units": len(levels),
                "category": "Whole match" if levels == ["club"] else ", ".join(sorted({x.replace("_", "-").title() for x in levels})),
                "amount": amount, "date": ops.iso(row.get("approved_at") or row.get("submitted_at")),
            })
    payouts = await database["supervisor_payout_requests"].find(
        {"supervisor_id": {"$in": list(aliases)}}).to_list(length=2000)
    totals = pay_rules.balance(earned, payouts)
    return {**totals, "pending_amount": totals["available_amount"], "tier": int(float(tier)), "rates": rates,
            "activities": activities, "approved_count": len(rows)}


@router.get("/supervisor/{supervisor_id}/earnings")
async def get_supervisor_earnings(supervisor_id: str, request: Request):
    _, aliases, doc = await _identity(request, supervisor_id)
    return _json(await _earnings(aliases, doc))


class PayoutRequestBody(BaseModel):
    amount: float


@router.get("/supervisor/{supervisor_id}/payout-requests")
async def get_payout_requests(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    rows = await database["supervisor_payout_requests"].find(
        {"supervisor_id": {"$in": list(aliases)}}).sort("created_at", -1).to_list(length=300)
    return _json([MongoSerializer.serialize_document(r) for r in rows])


@router.post("/supervisor/{supervisor_id}/payout-requests")
async def create_payout_request(supervisor_id: str, request: Request, body: PayoutRequestBody):
    sid, aliases, doc = await _identity(request, supervisor_id)
    if not math.isfinite(body.amount) or body.amount <= 0:
        raise HTTPException(status_code=400, detail="Enter an amount greater than zero")
    account = doc.get("withdrawal_account") or {}
    if not account.get("account_number"):
        raise HTTPException(status_code=400, detail="Save your bank account before requesting a payout")
    col = database["supervisor_payout_requests"]
    if await col.find_one({"supervisor_id": {"$in": list(aliases)}, "status": "pending"}):
        raise HTTPException(status_code=409, detail="You already have a payout request waiting")
    available = (await _earnings(aliases, doc))["available_amount"]
    if body.amount > available + 0.001:
        raise HTTPException(status_code=400, detail=f"Only ₦{available:,.2f} is available")
    now = ops.now_utc()
    record = {
        "supervisor_id": sid, "amount": round(body.amount, 2), "reference": f"SPAY-{secrets.token_hex(4).upper()}",
        "status": "pending", "bank_name": account.get("bank_name", ""), "account_number": account.get("account_number", ""),
        "account_name": account.get("account_name") or ops.person_name(doc), "supervisor_name": ops.person_name(doc),
        "created_at": now, "updated_at": now,
    }
    await col.insert_one(record)
    await ops.notify("admin", "admin", "Supervisor Payout Request",
                     f"{record['supervisor_name']} requested ₦{record['amount']:,.2f} (ref {record['reference']}).",
                     "payout_request", f"payout:{record['reference']}")
    return _json(MongoSerializer.serialize_document(record), 201)
# SECTION END: earnings and payouts


# ==============================================================================
# SECTION START: notifications
# ==============================================================================
def _notification_query(aliases: set) -> dict:
    ids: list = list(aliases) + [ObjectId(a) for a in aliases if ObjectId.is_valid(a)]
    return {"$or": [{"user_id": {"$in": ids}}, {"unique_id": {"$in": ids}}, {"supervisor_id": {"$in": ids}, "user_type": "supervisor"}]}


def _mine(aliases: set, notif_id: str) -> dict:
    if not ObjectId.is_valid(notif_id):
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"$and": [{"_id": ObjectId(notif_id)}, _notification_query(aliases)]}


@router.get("/supervisor/{supervisor_id}/notifications")
async def get_supervisor_notifications(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    rows = await database["notifications"].find(_notification_query(aliases)).sort("created_at", -1).limit(150).to_list(length=150)
    items = []
    for row in rows:
        item = MongoSerializer.serialize_document(row)
        item["read"] = bool(row.get("read") or row.get("is_read"))
        items.append(item)
    return _json(items)


@router.patch("/supervisor/{supervisor_id}/notifications/read-all")
async def read_all_supervisor_notifications(supervisor_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    result = await database["notifications"].update_many(
        {"$and": [_notification_query(aliases), {"read": {"$ne": True}}]},
        {"$set": {"read": True, "is_read": True, "read_at": ops.now_utc()}})
    return _json({"updated": result.modified_count})


@router.patch("/supervisor/{supervisor_id}/notifications/{notif_id}/read")
async def mark_supervisor_notification_read(supervisor_id: str, notif_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    result = await database["notifications"].update_one(
        _mine(aliases, notif_id), {"$set": {"read": True, "is_read": True, "read_at": ops.now_utc()}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Notification not found")
    return _json({"message": "Notification marked as read"})


@router.delete("/supervisor/{supervisor_id}/notifications/{notif_id}")
async def delete_supervisor_notification(supervisor_id: str, notif_id: str, request: Request):
    _, aliases, _ = await _identity(request, supervisor_id)
    result = await database["notifications"].delete_one(_mine(aliases, notif_id))
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Notification not found")
    return _json({"message": "Notification deleted"})
# SECTION END: notifications


# ==============================================================================
# SECTION START: chat: supervisor ↔ officer
# ==============================================================================
class ChatSendRequest(BaseModel):
    message: str = Field(max_length=2000)


async def _thread_for(sid: str, aliases: set, dco: dict) -> str:
    ids = list(ops.aliases_of(dco, "dco_id", "data_scout_id"))
    thread = await database["supervisor_chat_threads"].find_one({"supervisor_id": {"$in": list(aliases)}, "dco_id": {"$in": ids}})
    return ops.first(thread, "thread_id") if thread else f"{sid}:{ops.dco_key(dco)}"


async def _messages(thread_id: str, reader: str) -> list:
    col = database["supervisor_chat_messages"]
    rows = await col.find({"thread_id": thread_id}).sort("created_at", -1).limit(200).to_list(length=200)
    await col.update_many({"thread_id": thread_id, "sender": {"$ne": reader}, "read": False},
                          {"$set": {"read": True, "read_at": ops.now_utc()}})
    return [{"id": str(r["_id"]), "sender": r.get("sender") or "supervisor", "message": r.get("message") or "",
             "read": bool(r.get("read")), "created_at": ops.iso(r.get("created_at"))} for r in reversed(rows)]


async def _post_message(thread_id: str, sid: str, dco: dict, sender: str, message: str) -> dict:
    message = message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    now = ops.now_utc()
    await database["supervisor_chat_threads"].update_one(
        {"thread_id": thread_id},
        {"$set": {"updated_at": now, "dco_id": ops.dco_key(dco), "dco_name": ops.person_name(dco)},
         "$setOnInsert": {"supervisor_id": sid, "created_at": now}}, upsert=True)
    record = {"thread_id": thread_id, "supervisor_id": sid, "dco_id": ops.dco_key(dco), "sender": sender,
              "message": message, "read": False, "created_at": now, "updated_at": now}
    result = await database["supervisor_chat_messages"].insert_one(record)
    preview = message if len(message) <= 140 else message[:137] + "…"
    if sender == "supervisor":
        await ops.notify(ops.dco_key(dco), "dco", "Message from your Supervisor", preview, "chat_message", f"chat:{result.inserted_id}")
    else:
        await ops.notify(sid, "supervisor", f"Message from {ops.person_name(dco)}", preview, "chat_message",
                         f"chat:{result.inserted_id}", {"dco_id": ops.dco_key(dco)})
    return {"id": str(result.inserted_id), "sender": sender, "message": message, "read": False, "created_at": ops.iso(now)}


@router.get("/supervisor/{supervisor_id}/chat/threads")
async def get_chat_threads(supervisor_id: str, request: Request):
    """One conversation per team officer, whether or not anything has been said yet."""
    sid, aliases, _ = await _identity(request, supervisor_id)
    team = await ops.team_docs(aliases)
    presence = await ops.presence_map(team)
    col = database["supervisor_chat_messages"]
    threads = []
    for dco in team:
        thread_id = await _thread_for(sid, aliases, dco)
        last = await col.find_one({"thread_id": thread_id}, sort=[("created_at", -1)])
        threads.append({
            "thread_id": thread_id, "dco_id": ops.dco_key(dco), "name": ops.person_name(dco),
            "presence": presence.get(ops.dco_key(dco)),
            "last_message": (last or {}).get("message", ""), "last_at": ops.iso((last or {}).get("created_at")),
            "unread": await col.count_documents({"thread_id": thread_id, "sender": {"$ne": "supervisor"}, "read": False}),
        })
    threads.sort(key=lambda t: (-t["unread"], t["last_at"] is None, t["last_at"] or "", t["name"]))
    return _json(threads)


async def _team_thread(sid: str, aliases: set, thread_id: str) -> dict:
    for dco in await ops.team_docs(aliases):
        if await _thread_for(sid, aliases, dco) == thread_id:
            return dco
    raise HTTPException(status_code=404, detail="Conversation not found")


@router.get("/supervisor/{supervisor_id}/chat/threads/{thread_id}/messages")
async def get_chat_messages(supervisor_id: str, thread_id: str, request: Request):
    sid, aliases, _ = await _identity(request, supervisor_id)
    await _team_thread(sid, aliases, thread_id)
    return _json(await _messages(thread_id, "supervisor"))


@router.post("/supervisor/{supervisor_id}/chat/threads/{thread_id}/send")
async def send_chat_message(supervisor_id: str, thread_id: str, request: Request, body: ChatSendRequest):
    sid, aliases, _ = await _identity(request, supervisor_id)
    dco = await _team_thread(sid, aliases, thread_id)
    return _json(await _post_message(thread_id, sid, dco, "supervisor", body.message), 201)


async def _officer_conversation(request: Request):
    user = await get_current_user(request)
    if _role_of(user) != "dco":
        raise HTTPException(status_code=403, detail="DCO access required")
    dco = await ops.find_dco(ops.text(user.get("dco_id") or user.get("user_id") or user.get("_id")))
    if not dco or not ops.text(dco.get("supervisor_id")):
        return dco, None, "", set()
    supervisor = await database["supervisors"].find_one(ops.id_clauses(ops.text(dco["supervisor_id"]), "supervisor_id", "user_id"))
    if not supervisor:
        return dco, None, "", set()
    aliases = ops.aliases_of(supervisor, "supervisor_id")
    sid = ops.first(supervisor, "supervisor_id", "user_id") or str(supervisor["_id"])
    return dco, supervisor, sid, aliases


@router.get("/dco/supervisor-chat")
async def officer_chat(request: Request):
    dco, supervisor, sid, aliases = await _officer_conversation(request)
    if not supervisor:
        return _json({"supervisor": None, "messages": []})
    return _json({
        "supervisor": {"name": ops.person_name(supervisor), "phone": ops.first(supervisor, "phone"),
                       "email": ops.first(supervisor, "email")},
        "messages": await _messages(await _thread_for(sid, aliases, dco), "dco"),
    })


@router.post("/dco/supervisor-chat")
async def officer_chat_send(request: Request, body: ChatSendRequest):
    dco, supervisor, sid, aliases = await _officer_conversation(request)
    if not supervisor:
        raise HTTPException(status_code=409, detail="You do not have a supervisor yet")
    return _json(await _post_message(await _thread_for(sid, aliases, dco), sid, dco, "dco", body.message), 201)
# SECTION END: chat: supervisor ↔ officer

"""
seed/runner.py — Modular seed orchestrator for the Enejistats platform.

Usage (called from main.py lifespan):
    from seed.runner import run_seed
    await run_seed(globals())

Responsibilities:
  - Seed admin account (single, idempotent)
  - Seed clubs, players, scouts, agents, DCOs, supervisors, content managers
  - Generate role-specific IDs using main.py's generate_user_id()
  - Hash passwords using main.py's hash_password()
  - Upsert token wallets for players and clubs
  - Never duplicate existing records (email-unique guard)
  - Never reference Data Scouts (removed from the platform)
"""

# ==============================================================================
# SECTION START: IMPORTS AND SETUP
# ==============================================================================
from __future__ import annotations

import json
import collections
import logging
import os
import secrets
from pathlib import Path
from typing import Any, Dict, List

from . import utils

logger = logging.getLogger(__name__)

_SEED_DATA = Path(__file__).parent / "data"
# SECTION END: IMPORTS AND SETUP


# ==============================================================================
# SECTION START: Public entry point
# ==============================================================================

async def _run_seed_step(label: str, operation, ctx: Dict[str, Any]) -> None:
    """Retry a seed step until it succeeds; inserts are idempotent by email."""
    import asyncio
    attempt, delay = 0, 2
    while True:
        attempt += 1
        try:
            await operation(ctx)
            logger.info("[seed] %s seed step completed on attempt %s", label, attempt)
            return
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if attempt >= 5:
                logger.exception("[seed] %s seed step failed after %s attempts: %s", label, attempt, exc)
                raise RuntimeError(f"Seed step '{label}' failed after {attempt} attempts") from exc
            logger.exception("[seed] %s seed step failed (attempt %s); retrying in %ss: %s", label, attempt, delay, exc)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 20)


async def run_seed(ctx: Dict[str, Any]) -> None:
    """Seed all demo roles and return only after database verification passes."""
    # main.py currently does not declare venues_collection in its top-level
    # registry; the venue registration route persists to the "venues" store.
    # Resolve it from the same application database instead of failing startup.
    if ctx.get("venues_collection") is None and ctx.get("database") is not None:
        ctx["venues_collection"] = ctx["database"]["venues"]
    utils.setup(ctx)
    _validate_seed_files()
    logger.info("[seed] Starting resumable, verified demo-data initialization...")
    steps = [
        ("admin", _seed_admin), ("communications officers", _seed_communications_officers),
        ("customer care agents", _seed_customer_care_agents),
        ("DCOs", _seed_dcos), ("venues", _seed_venues), ("clubs", _seed_clubs),
        ("players", _seed_players), ("scouts", _seed_scouts), ("agents", _seed_agents),
        ("supervisors", _seed_supervisors), ("content managers", _seed_content_managers),
        ("canonical user identities", _sync_canonical_identities),
    ]
    for label, operation in steps:
        await _run_seed_step(label, operation, ctx)
    await _verify_demo_data(ctx)
    logger.info("[seed] VERIFIED: all JSON demo profiles are initialized in MongoDB")



async def _sync_canonical_identities(ctx: Dict[str, Any]) -> None:
    """Align seeded role documents with main.py's create_platform_user schema.

    main.py's canonical service writes both a role collection document and a
    general users_collection identity. Seed records are created with their
    full role-specific registration payloads first; this step adds the exact
    canonical identity aliases and general-account mirror without discarding
    those role-specific fields.
    """
    users_col = ctx.get("users_collection")
    if users_col is None:
        raise RuntimeError("main.py users_collection is required for canonical seed identities")

    role_specs = [
        ("players.json", "player", "players_collection", "player_id", "player_level"),
        ("clubs.json", "club", "clubs_collection", "club_id", "club_level"),
        ("scouts.json", "scout", "scouts_collection", "scout_id", None),
        ("dcos.json", "dco", "dco_collection", "dco_id", None),
        ("agents.json", "agent", "agents_collection", "agent_id", None),
        ("supervisors.json", "supervisor", "supervisors_collection", "supervisor_id", None),
        ("content_managers.json", "content_manager", "content_managers_collection", "cm_id", None),
    ]
    role_collection_names = {
        "player": "players_collection", "club": "clubs_collection",
        "scout": "scouts_collection", "dco": "dco_collection",
        "agent": "agents_collection", "supervisor": "supervisors_collection",
        "content_manager": "content_managers_collection", "admin": "admins_collection",
        "communication_officer": "communication_officers_collection",
        "customer_care": "customer_care_collection",
    }

    accounts = []
    for filename, role, collection_name, id_field, level_field in role_specs:
        collection = _first_collection(ctx, collection_name,
                                       "content_manager_collection" if role == "content_manager" else collection_name)
        if collection is None:
            raise RuntimeError(f"Missing canonical role collection: {collection_name}")
        for rec in _load(filename):
            email = str(rec.get("email", "")).strip().lower()
            doc = await collection.find_one({"email": email})
            if not doc:
                raise RuntimeError(f"Role record missing before canonical identity sync: {role} {email}")
            canonical_id = doc.get(id_field) or doc.get("user_id")
            if not canonical_id:
                level = rec.get(level_field, "") if level_field else ""
                canonical_id = await utils.gen_id(role, level)
            plain_password = rec.get("password")
            password_hash = doc.get("password_hash")
            if not password_hash:
                if not plain_password:
                    raise RuntimeError(f"No password available for canonical identity: {email}")
                password_hash = utils.hash_pw(plain_password)
            now = utils.now_utc()
            await collection.update_one({"_id": doc["_id"]}, {"$set": {
                id_field: canonical_id, "user_id": canonical_id, "unique_id": canonical_id,
                "role": role, "user_type": role, "password_hash": password_hash,
                "firstName": rec.get("first_name", rec.get("firstName", "")),
                "middleName": rec.get("middle_name", rec.get("middleName", "")),
                "lastName": rec.get("last_name", rec.get("lastName", "")),
                "email": email, "is_active": True, "email_verified": True,
                "updated_at": now,
            }})
            accounts.append((email, role, canonical_id, password_hash, now))

    # Built-in demo staff identities seeded outside JSON datasets.
    staff_specs = [
        ("admin@enejistats.com", "admin", "admins_collection", "admin_id", os.getenv("SEED_ADMIN_PASSWORD", "admin123")),
        ("co@enejistats.com", "communication_officer", "communication_officers_collection", "co_id", os.getenv("SEED_CO_PASSWORD", "CO@EnejiStats2026!")),
        ("cc@enejistats.com", "customer_care", "customer_care_collection", "cc_id", os.getenv("SEED_CC_PASSWORD", "CC@EnejiStats2026!")),
    ]
    for email, role, col_name, id_field, password in staff_specs:
        collection = _first_collection(ctx, col_name)
        if collection is None:
            raise RuntimeError(f"Missing staff role collection: {col_name}")
        doc = await collection.find_one({"email": email})
        if not doc:
            raise RuntimeError(f"Expected seeded staff account missing: {email}")
        canonical_id = doc.get(id_field) or doc.get("user_id")
        if not canonical_id:
            canonical_id = await utils.gen_id(role)
        password_hash = doc.get("password_hash") or utils.hash_pw(password)
        now = utils.now_utc()
        await collection.update_one({"_id": doc["_id"]}, {"$set": {
            id_field: canonical_id, "user_id": canonical_id, "unique_id": canonical_id,
            "role": role, "user_type": role, "password_hash": password_hash,
            "email": email, "is_active": True, "email_verified": True,
            "updated_at": now,
        }})
        accounts.append((email, role, canonical_id, password_hash, now))

    for email, role, canonical_id, _password_hash, now in accounts:
        role_collection = role_collection_names[role]
        _, id_field = ctx["ROLE_COLLECTION_MAP"][role]
        identity = {
            "user_id": canonical_id, "unique_id": canonical_id,
            "role": role, "user_type": role, "email": email,
            "is_active": True, "email_verified": True,
            "role_collection": role_collection, "role_id_field": id_field,
            "created_at": now, "updated_at": now,
        }
        existing = await users_col.find_one({"email": email})
        if existing:
            await users_col.update_one({"_id": existing["_id"]}, {"$set": {
                **identity, "created_at": existing.get("created_at", now),
            }})
        else:
            await users_col.insert_one(identity)


def _validate_seed_files() -> None:
    expected = {"clubs.json": 98, "players.json": 3430, "dcos.json": 50,
                "supervisors.json": 50, "scouts.json": 50, "agents.json": 50,
                "content_managers.json": 20, "venues.json": 98}
    loaded = {name: _load(name) for name in expected}
    all_account_emails = []
    for filename, count in expected.items():
        rows = loaded[filename]
        if len(rows) != count:
            raise ValueError(f"{filename}: expected {count} records, found {len(rows)}")
        if filename != "venues.json":
            emails = [str(row.get("email", "")).strip().lower() for row in rows]
            if any(not email for email in emails) or len(set(emails)) != len(emails):
                raise ValueError(f"{filename}: email addresses must be present and unique")
            if any(not row.get("password") for row in rows):
                raise ValueError(f"{filename}: every demo account must have a password")
            all_account_emails.extend(emails)
    if len(all_account_emails) != len(set(all_account_emails)):
        raise ValueError("Demo account email addresses must be globally unique across all role datasets")
    club_names = {row.get("club_name") for row in loaded["clubs.json"]}
    if len(club_names) != len(loaded["clubs.json"]) or None in club_names:
        raise ValueError("Club names must be present and globally unique")
    allowed_levels = {"professional", "semi-professional", "academy", "university", "local"}
    level_counts = collections.Counter(str(row.get("club_level", "")).strip().lower() for row in loaded["clubs.json"])
    if set(level_counts) != allowed_levels or max(level_counts.values()) - min(level_counts.values()) > 1:
        raise ValueError(f"Club levels must cover all auth-configured levels with balanced counts: {dict(level_counts)}")
    venue_by_id = {str(row.get("venue_id", "")): row for row in loaded["venues.json"]}
    secondary_count = 0
    for club in loaded["clubs.json"]:
        primary = venue_by_id.get(str(club.get("primary_ground_id", "")))
        if not primary or club.get("stadium") != primary.get("venue_name") or club.get("stadium_address") != primary.get("full_address"):
            raise ValueError(f"Club {club.get('club_name')} has an invalid primary venue registration reference")
        if club.get("has_secondary_stadium"):
            secondary = venue_by_id.get(str(club.get("secondary_ground_id", "")))
            if not secondary or secondary.get("venue_id") == primary.get("venue_id"):
                raise ValueError(f"Club {club.get('club_name')} has an invalid secondary venue reference")
            if club.get("stadium2") != secondary.get("venue_name") or club.get("stadium2_address") != secondary.get("full_address"):
                raise ValueError(f"Club {club.get('club_name')} secondary venue snapshot does not match the venue record")
            secondary_count += 1
        elif club.get("secondary_ground_id") or club.get("stadium2"):
            raise ValueError(f"Club {club.get('club_name')} has secondary venue data while has_secondary_stadium is false")
    if secondary_count != 22:
        raise ValueError(f"Expected exactly 22 clubs with primary and secondary venues, found {secondary_count}")
    roster = {}
    for row in loaded["players.json"]:
        club_ref = row.get("_club_ref")
        if club_ref not in club_names:
            raise ValueError(f"Player {row.get('email')} references unknown club {club_ref!r}")
        roster[club_ref] = roster.get(club_ref, 0) + 1
        expected_level = next(c["club_level"] for c in loaded["clubs.json"] if c.get("club_name") == club_ref)
        if str(row.get("player_level", "")).strip().lower() != str(expected_level).strip().lower():
            raise ValueError(f"Player {row.get('email')} level does not match club {club_ref}")
    if len(roster) != 98 or any(total != 35 for total in roster.values()):
        raise ValueError("Every one of 98 clubs must have exactly 35 players")
    people_names = []
    for filename in ("players.json", "dcos.json", "supervisors.json", "scouts.json", "agents.json", "content_managers.json"):
        for row in loaded[filename]:
            name = row.get("full_name") or " ".join(filter(None, (row.get("first_name", ""), row.get("middle_name", ""), row.get("last_name", ""))))
            people_names.append(str(name).strip().casefold())
    if any(not name for name in people_names) or len(set(people_names)) != len(people_names):
        raise ValueError("Demo person names must be present and globally unique across every role")
    venue_rows = loaded["venues.json"]
    if len({r.get("venue_name") for r in venue_rows}) != len(venue_rows):
        raise ValueError("Venue names must be unique")
    dco_emails = {r.get("email") for r in loaded["dcos.json"]}
    for venue in venue_rows:
        required = ("venue_name", "venue_type", "country", "full_address", "video_url", "_dco_email")
        if any(not venue.get(field) for field in required):
            raise ValueError(f"Venue record is missing required auth registration fields: {venue.get('venue_name')}")
        if venue["_dco_email"] not in dco_emails:
            raise ValueError(f"Venue references unknown DCO: {venue['_dco_email']}")
    jos_dcos = [r for r in loaded["dcos.json"] if str(r.get("state", "")).strip().lower() == "plateau"]
    jos_supers = [r for r in loaded["supervisors.json"] if str(r.get("state", "")).strip().lower() == "plateau"]
    plateau_cms = [r for r in loaded["content_managers.json"] if str(r.get("state", "")).strip().lower() in {"plateau", "plateau state"}]
    for role_rows, role_name in ((jos_dcos, "DCO"), (jos_supers, "supervisor")):
        geo = collections.Counter(str(r.get("lga", "")).strip().lower() for r in role_rows)
        if geo != {"jos north": 3, "jos south": 1, "bassa": 1}:
            raise ValueError(f"Expected 3 {role_name}s in Jos North, 1 in Jos South and 1 in Bassa; found {dict(geo)}")
    if len(plateau_cms) != 3:
        raise ValueError("Expected exactly 3 Content Managers in Plateau State")


async def _verify_demo_data(ctx: Dict[str, Any]) -> None:
    expected = [("clubs.json", "clubs_collection", 98), ("players.json", "players_collection", 3430),
                ("dcos.json", "dco_collection", 50), ("supervisors.json", "supervisors_collection", 50),
                ("scouts.json", "scouts_collection", 50), ("agents.json", "agents_collection", 50),
                ("content_managers.json", "content_managers_collection", 20),
                ("venues.json", "venues_collection", 98)]
    for filename, collection_name, expected_count in expected:
        collection = ctx.get(collection_name)
        if collection is None and collection_name == "content_managers_collection":
            collection = _first_collection(ctx, "content_managers_collection", "content_manager_collection")
        if collection is None:
            raise RuntimeError(f"Required MongoDB collection unavailable: {collection_name}")
        rows = _load(filename)
        if filename == "venues.json":
            identifiers = [str(row.get("venue_id", "")).strip() for row in rows]
            found = await collection.count_documents({"venue_id": {"$in": identifiers}})
        else:
            emails = [str(row.get("email", "")).strip().lower() for row in rows]
            found = await collection.count_documents({"email": {"$in": emails}})
        if found != expected_count:
            raise RuntimeError(f"Verification failed for {filename}: {found}/{expected_count} records present")
    clubs_col, players_col = ctx.get("clubs_collection"), ctx.get("players_collection")
    club_map = {}
    async for club in clubs_col.find({"email": {"$in": [r["email"] for r in _load("clubs.json")]}}, {"club_id": 1, "club_name": 1}):
        if club.get("club_name") and club.get("club_id"):
            club_map[club["club_name"]] = club["club_id"]
    if len(club_map) != 98:
        raise RuntimeError(f"Only {len(club_map)}/98 demo clubs have valid IDs")
    club_level_map = {r["club_name"]: str(r.get("club_level", "")).casefold() for r in _load("clubs.json")}
    for club_name, club_id in club_map.items():
        count = await players_col.count_documents({"current_club": club_name, "club_id": club_id})
        if count != 35:
            raise RuntimeError(f"Roster verification failed for {club_name}: {count}/35 linked players")
        mismatched = await players_col.count_documents({
            "current_club": club_name, "club_id": club_id,
            "player_level": {"$ne": club_level_map[club_name]},
        })
        if mismatched:
            raise RuntimeError(f"Player level verification failed for {club_name}: {mismatched} mismatched players")
    venues_col = ctx.get("venues_collection")
    venue_map = {}
    async for venue in venues_col.find({}, {"venue_id": 1, "venue_name": 1, "registered_by_dco_id": 1}):
        venue_map[venue.get("venue_name", "")] = venue
    for rec in _load("clubs.json"):
        venue = venue_map.get(rec.get("stadium", ""))
        club = await clubs_col.find_one({"email": rec["email"]}, {"primary_ground_id": 1, "secondary_ground_id": 1, "stadium": 1, "stadium2": 1, "club_level": 1})
        if not venue or not club or club.get("primary_ground_id") != venue.get("venue_id") or club.get("stadium") != venue.get("venue_name"):
            raise RuntimeError(f"Club-to-primary-venue link verification failed: {rec.get('club_name')}")
        if rec.get("has_secondary_stadium"):
            secondary = await venues_col.find_one({"venue_id": rec.get("secondary_ground_id")})
            if not secondary or club.get("secondary_ground_id") != secondary.get("venue_id") or club.get("stadium2") != secondary.get("venue_name"):
                raise RuntimeError(f"Club-to-secondary-venue link verification failed: {rec.get('club_name')}")
        if str(club.get("club_level", "")).lower() != str(rec.get("club_level", "")).lower():
            raise RuntimeError(f"Club level verification failed: {rec.get('club_name')}")
    for dco in _load("dcos.json"):
        stored = await ctx["dco_collection"].find_one({"email": dco["email"]})
        if stored and any(k in stored and stored.get(k) not in (None, "", [], {}) for k in ("venue_id", "venue_ids", "affiliated_venue", "affiliated_venues")):
            raise RuntimeError(f"DCO must not be affiliated to venues: {dco['email']}")
    # Canonical auth identity mirror (main.py create_platform_user contract).
    users_col = ctx.get("users_collection")
    if users_col is None:
        raise RuntimeError("users_collection unavailable; canonical auth identity verification cannot run")
    role_specs = [
        ("players.json", "players_collection", "player_id", "player"),
        ("clubs.json", "clubs_collection", "club_id", "club"),
        ("scouts.json", "scouts_collection", "scout_id", "scout"),
        ("dcos.json", "dco_collection", "dco_id", "dco"),
        ("agents.json", "agents_collection", "agent_id", "agent"),
        ("supervisors.json", "supervisors_collection", "supervisor_id", "supervisor"),
        ("content_managers.json", "content_managers_collection", "cm_id", "content_manager"),
    ]
    for filename, collection_name, id_field, role in role_specs:
        collection = _first_collection(ctx, collection_name,
                                       "content_manager_collection" if role == "content_manager" else collection_name)
        for rec in _load(filename):
            email = str(rec.get("email", "")).strip().lower()
            role_doc = await collection.find_one({"email": email})
            identity = await users_col.find_one({"email": email})
            if not role_doc or not role_doc.get(id_field) or not role_doc.get("password_hash"):
                raise RuntimeError(f"Role document is not auth-compatible: {role} {email}")
            if not identity or identity.get("user_id") != role_doc.get(id_field) or identity.get("role") != role:
                raise RuntimeError(f"Canonical users_collection identity missing/mismatched: {role} {email}")
    for email, role, collection_name, id_field in (
        ("admin@enejistats.com", "admin", "admins_collection", "admin_id"),
        ("co@enejistats.com", "communication_officer", "communication_officers_collection", "co_id"),
        ("cc@enejistats.com", "customer_care", "customer_care_collection", "cc_id"),
    ):
        collection = _first_collection(ctx, collection_name)
        role_doc = await collection.find_one({"email": email}) if collection is not None else None
        identity = await users_col.find_one({"email": email})
        if not role_doc or not role_doc.get(id_field) or not role_doc.get("password_hash"):
            raise RuntimeError(f"Built-in role document is not auth-compatible: {email}")
        if not identity or identity.get("user_id") != role_doc.get(id_field) or identity.get("role") != role:
            raise RuntimeError(f"Built-in canonical identity missing/mismatched: {email}")
# SECTION END: Public entry point


# ==============================================================================
# SECTION START: Helpers
# ==============================================================================

def _load(filename: str) -> List[dict]:
    """Load a JSON seed file from seed/data/."""
    path = _SEED_DATA / filename
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _base_timestamps() -> dict:
    now = utils.now_utc()
    return {"created_at": now, "updated_at": now}


def _auth_common_fields(record: dict) -> dict:
    """Fields persisted by auth.register's shared/common registration block."""
    country = record.get("country") or "Nigeria"
    country_code = record.get("country_code") or {
        "nigeria": "NG", "ghana": "GH", "south africa": "ZA", "kenya": "KE",
        "senegal": "SN", "cameroon": "CM", "ivory coast": "CI", "côte d'ivoire": "CI",
        "portugal": "PT", "spain": "ES", "france": "FR", "germany": "DE",
        "italy": "IT", "england": "GB", "united kingdom": "GB", "netherlands": "NL",
        "belgium": "BE", "scotland": "GB", "wales": "GB",
    }.get(str(country).strip().casefold(), "")
    privacy = record.get("privacy_accepted", record.get("privacy_policy", True))
    terms = record.get("terms_accepted", record.get("terms_of_service", True))
    return {
        "phone": record.get("phone", ""),
        "whatsapp": record.get("whatsapp") or record.get("phone", ""),
        "country": country, "country_code": str(country_code).upper(),
        "state": record.get("state", ""), "lga": record.get("lga", ""),
        "liveness_verified": record.get("liveness_verified", True),
        "liveness_token": record.get("liveness_token", ""),
        "gps_lat": record.get("gps_lat"), "gps_lng": record.get("gps_lng"),
        "gps_acc": record.get("gps_acc"),
        "terms_accepted_at": record.get("terms_accepted_at", ""),
        "privacy_policy": privacy, "privacy_accepted": privacy,
        "terms_of_service": terms, "terms_accepted": terms,
        "legal_acceptance": record.get("legal_acceptance", {}),
        "is_verified": True, "email_verified": True,
    }


def _first_collection(ctx: Dict[str, Any], *names: str):
    """Return the first configured collection name.

    Collection names have changed between EnejiStats deployments.  Keeping
    the aliases here lets the seed runner work with both the current modular
    context and older main.py contexts without creating duplicate stores.
    """
    for name in names:
        collection = ctx.get(name)
        if collection is not None:
            return collection
    return None


async def _new_role_id(role: str, fallback_prefix: str) -> str:
    """Use the application's ID generator, with a safe seed-only fallback."""
    try:
        value = await utils.gen_id(role)
        if value:
            return value
    except Exception:
        logger.warning("[seed] ID generator does not support role %s; using fallback", role)
    return f"{fallback_prefix}-{secrets.token_hex(4).upper()}"


async def _seed_staff_account(
    *,
    ctx: Dict[str, Any],
    collection,
    email: str,
    password_env: str,
    default_password: str,
    role: str,
    account_id_field: str,
    account_id: str,
    name: str,
    phone: str,
    status: str = "available",
) -> None:
    """Insert one idempotent staff account with all auth-compatible aliases."""
    normalized_email = email.strip().lower()
    if await collection.find_one({"email": normalized_email}):
        logger.debug("[seed] %s account already exists: %s", role, normalized_email)
        return

    now = utils.now_utc()
    doc = {
        account_id_field: account_id,
        # These aliases are intentional: the CO and CC auth modules use
        # different historical identifiers when loading the current user.
        "user_id": account_id,
        "agent_id": account_id,
        "customer_care_id": account_id,
        "communication_officer_id": account_id,
        "email": normalized_email,
        "password": utils.hash_pw(os.getenv(password_env, default_password)),
        "role": role,
        "name": name,
        "full_name": name,
        "phone": phone,
        "photo": "",
        "is_active": True,
        "account_status": "active",
        "email_verified": True,
        "status": status,
        "created_at": now,
        "updated_at": now,
    }
    await collection.insert_one(doc)
    logger.info("[seed] %s account created: %s (%s)", role, normalized_email, account_id)


async def _seed_communications_officers(ctx: Dict[str, Any]) -> None:
    """Seed the account consumed by POST /api/co/login and GET /api/co/me."""
    collection = _first_collection(
        ctx,
        "communication_officers_collection",
        "communications_officers_collection",
        "co_collection",
    )
    if collection is None:
        raise RuntimeError("Required communication_officers collection is unavailable")

    account_id = await _new_role_id("communication_officer", "ES-COM")
    await _seed_staff_account(
        ctx=ctx,
        collection=collection,
        email="co@enejistats.com",
        password_env="SEED_CO_PASSWORD",
        default_password=os.getenv("SEED_CO_PASSWORD", "CO@EnejiStats2026!"),
        role="communication_officer",
        account_id_field="co_id",
        account_id=account_id,
        name="EnejiStats Communications Officer",
        phone="+2348000000001",
        status="active",
    )


async def _seed_customer_care_agents(ctx: Dict[str, Any]) -> None:
    """Seed the account consumed by the Customer Care login and agent APIs."""
    collection = _first_collection(
        ctx,
        "customer_care_agents_collection",
        "customer_care_collection",
        "support_agents_collection",
        "customer_care_agents_col",
    )
    if collection is None:
        raise RuntimeError("Required customer-care collection is unavailable")

    account_id = await _new_role_id("customer_care", "ES-CC")
    await _seed_staff_account(
        ctx=ctx,
        collection=collection,
        email="cc@enejistats.com",
        password_env="SEED_CC_PASSWORD",
        default_password=os.getenv("SEED_CC_PASSWORD", "CC@EnejiStats2026!"),
        role="customer_care",
        account_id_field="cc_id",
        account_id=account_id,
        name="EnejiStats Customer Care Agent",
        phone="+2348000000002",
        status="available",
    )
# SECTION END: Helpers


# ==============================================================================
# SECTION START: Admin seed (single account, never from JSON)
# ==============================================================================

async def _seed_admin(ctx: Dict[str, Any]) -> None:
    col = ctx.get("admins_collection")
    if col is None:
        raise RuntimeError("Required collection admins_collection is unavailable")

    email = "admin@enejistats.com"
    if await col.find_one({"email": email}):
        logger.debug("[seed] Admin already exists, skipping")
        return

    admin_id = await utils.gen_id("admin")
    await col.insert_one({
        "admin_id":    admin_id,
        "email":       email,
        "password":    utils.hash_pw(os.getenv("SEED_ADMIN_PASSWORD", "admin123")),
        "role":        "admin",
        "name":        "Admin User",
        "is_active":   True,
        "permissions": ["all"],
        **_base_timestamps(),
    })
    logger.info("[seed] Admin account created: %s (%s)", email, admin_id)
# SECTION END: Admin seed (single account, never from JSON)


# ==============================================================================
# SECTION START: Venue seed — follows POST /api/dco/venues registration document shape
# ==============================================================================

async def _seed_venues(ctx: Dict[str, Any]) -> None:
    venues_col = ctx.get("venues_collection")
    dcos_col = ctx.get("dco_collection")
    if venues_col is None:
        raise RuntimeError("Required seed collection unavailable: venues_collection")
    if dcos_col is None:
        raise RuntimeError("Required seed collection unavailable: dco_collection")

    dco_map = {}
    async for dco in dcos_col.find({}, {"dco_id": 1, "full_name": 1, "email": 1}):
        if dco.get("email"):
            dco_map[str(dco["email"]).strip().lower()] = dco

    for rec in _load("venues.json"):
        venue_id = rec.get("venue_id")
        if not venue_id:
            raise RuntimeError(f"Venue {rec.get('venue_name')} has no canonical venue_id")
        dco = dco_map.get(str(rec.get("_dco_email", "")).strip().lower())
        if not dco:
            raise RuntimeError(f"Venue {venue_id} references an unseeded registering DCO")
        # DCO identity is stored only as registration audit metadata, never as
        # a venue assignment/affiliation on the DCO profile.
        document = {
            "venue_id": venue_id,
            "venue_name": rec.get("venue_name", ""),
            "venue_type": rec.get("venue_type", ""),
            "country": rec.get("country", ""),
            "country_code": str(rec.get("country_code", "")).upper(),
            "state": rec.get("state", ""),
            "region": rec.get("state", rec.get("region", "")),
            "lga": rec.get("lga", ""),
            "full_address": rec.get("full_address", ""),
            "capacity": str(rec.get("capacity", "")),
            "surface_type": rec.get("surface_type", ""),
            "contact_phone": rec.get("contact_phone", ""),
            "notes": rec.get("notes", ""),
            "photo_url": rec.get("photo_url"),
            "video_url": rec.get("video_url", ""),
            "registered_by_dco_id": dco.get("dco_id", ""),
            "registered_by_dco_name": dco.get("full_name", ""),
        }
        if not all(document.get(k) for k in ("venue_name", "venue_type", "country", "full_address", "video_url")):
            raise RuntimeError(f"Venue {venue_id} is missing a required auth registration field")
        existing = await venues_col.find_one({"venue_id": venue_id})
        now = utils.now_utc()
        if existing:
            await venues_col.update_one({"_id": existing["_id"]}, {"$set": {**document, "updated_at": now}})
        else:
            document["created_at"] = now
            document["updated_at"] = now
            await venues_col.insert_one(document)
# SECTION END: Venue seed — follows POST /api/dco/venues registration document shape


# ==============================================================================
# SECTION START: Club seed
# ==============================================================================

async def _seed_clubs(ctx: Dict[str, Any]) -> None:
    col = ctx.get("clubs_collection")
    token_col = ctx.get("club_tokens_collection")
    venues_col = ctx.get("venues_collection")
    if col is None or venues_col is None:
        raise RuntimeError("Required seed collections unavailable: clubs_collection and venues_collection")

    venue_map = {}
    venue_name_map = {}
    projection = {"venue_id": 1, "venue_name": 1, "full_address": 1, "country": 1, "country_code": 1, "state": 1, "lga": 1, "capacity": 1, "surface_type": 1, "photo_url": 1, "gps_lat": 1, "gps_lng": 1}
    async for venue in venues_col.find({}, projection):
        if venue.get("venue_id"):
            venue_map[str(venue["venue_id"])] = venue
        if venue.get("venue_name"):
            venue_name_map[str(venue["venue_name"]).strip().casefold()] = venue

    for rec in _load("clubs.json"):
        email = rec.get("email", "")
        venue = venue_map.get(str(rec.get("primary_ground_id") or "")) or venue_name_map.get(str(rec.get("stadium", "")).strip().casefold())
        if not venue or not venue.get("venue_id"):
            raise RuntimeError(f"Club {rec.get('club_name')} has no registered primary venue")
        secondary = None
        if rec.get("has_secondary_stadium"):
            secondary = venue_map.get(str(rec.get("secondary_ground_id") or ""))
            if not secondary or secondary.get("venue_id") == venue.get("venue_id"):
                raise RuntimeError(f"Club {rec.get('club_name')} has an invalid or duplicate secondary venue reference")
        # Canonical registered venue ID is the exact reference consumed by
        # auth._auth_resolve_registered_venue(primary_ground_id).
        club_fields = {
            "club_name": rec.get("club_name", ""), "club_nickname": rec.get("club_nickname", ""),
            "club_level": rec.get("club_level", "other"), "full_name": rec.get("full_name", rec.get("club_name", "")),
            "city": rec.get("city", ""), "country": venue.get("country", rec.get("country", "")),
            "country_code": venue.get("country_code", ""), "state": venue.get("state", rec.get("state", "")),
            "lga": venue.get("lga", rec.get("lga", "")), "club_email": rec.get("club_email", email),
            "club_phone": rec.get("club_phone", ""), "phone": rec.get("phone", ""), "whatsapp": rec.get("whatsapp", ""),
            "website": rec.get("website", ""), "founded": rec.get("founded", ""),
            "stadium": venue.get("venue_name", ""), "stadium_address": venue.get("full_address", ""),
            "stadium_gps_lat": venue.get("gps_lat", rec.get("stadium_gps_lat")), "stadium_gps_lng": venue.get("gps_lng", rec.get("stadium_gps_lng")),
            "has_secondary_stadium": bool(secondary), "stadium2": (secondary or {}).get("venue_name", ""),
            "stadium2_address": (secondary or {}).get("full_address", ""), "stadium_gps2_lat": (secondary or {}).get("gps_lat"),
            "stadium_gps2_lng": (secondary or {}).get("gps_lng"), "primary_ground_id": venue["venue_id"],
            "secondary_ground_id": (secondary or {}).get("venue_id"),
            "primary_ground": {"id": venue["venue_id"], "venue_id": venue["venue_id"], "name": venue.get("venue_name", ""), "venue_name": venue.get("venue_name", ""), "stadium": venue.get("venue_name", ""), "address": venue.get("full_address", ""), "full_address": venue.get("full_address", ""), "country": venue.get("country", ""), "country_code": venue.get("country_code", ""), "state": venue.get("state", ""), "lga": venue.get("lga", "")},
            "secondary_ground": ({"id": secondary["venue_id"], "venue_id": secondary["venue_id"], "name": secondary.get("venue_name", ""), "venue_name": secondary.get("venue_name", ""), "stadium": secondary.get("venue_name", ""), "address": secondary.get("full_address", ""), "full_address": secondary.get("full_address", ""), "country": secondary.get("country", ""), "country_code": secondary.get("country_code", ""), "state": secondary.get("state", ""), "lga": secondary.get("lga", "")} if secondary else None),
            "secondary_venue_id": (secondary or {}).get("venue_id", ""),
            "secondary_venue_name": (secondary or {}).get("venue_name", ""),
            "secondary_venue_address": (secondary or {}).get("full_address", ""),
            "is_registered": rec.get("is_registered", False),
            "cac_number": rec.get("cac_number", ""), "logo": rec.get("logo", ""),
            "avatar": rec.get("avatar", rec.get("logo", "")), "approval_status": rec.get("approval_status", "approved"),
            "subscription_status": rec.get("subscription_status", "trial"), "liveness_verified": rec.get("liveness_verified", True),
            "liveness_token": rec.get("liveness_token", ""), "gps_lat": rec.get("gps_lat"), "gps_lng": rec.get("gps_lng"),
            "terms_accepted_at": rec.get("terms_accepted_at", ""), "privacy_policy": rec.get("privacy_policy", True),
            "privacy_accepted": rec.get("privacy_policy", True), "terms_of_service": rec.get("terms_of_service", True),
            "terms_accepted": rec.get("terms_of_service", True), "legal_acceptance": rec.get("legal_acceptance", {}),
            "country_code": venue.get("country_code", rec.get("country_code", "")),
            "registered_by": rec.get("registered_by", ""), "registered_by_dco_id": rec.get("registered_by_dco_id", ""),
            "registered_by_dco_name": rec.get("registered_by_dco_name", ""),
            "club_office_gps_lat": rec.get("club_office_gps_lat"), "club_office_gps_lng": rec.get("club_office_gps_lng"),
            "club_office_gps_acc": rec.get("club_office_gps_acc"),
            "role": "club", "is_active": True, "is_verified": True, "email_verified": True,
        }
        club_fields.update(_auth_common_fields(rec))
        existing = await col.find_one({"email": email})
        if existing:
            club_id = existing.get("club_id") or await utils.gen_id("club", rec.get("club_level", "other"))
            await col.update_one({"_id": existing["_id"]}, {"$set": {**club_fields, "club_id": club_id, "updated_at": utils.now_utc()}})
        else:
            club_id = await utils.gen_id("club", rec.get("club_level", "other"))
            now = utils.now_utc()
            doc = {**club_fields, "club_id": club_id, "email": email,
                   "password": utils.hash_pw(rec["password"]), "created_at": now, "updated_at": now}
            await col.insert_one(doc)
            logger.info("[seed] Club inserted: %s (%s)", email, club_id)
        if token_col is not None:
            await utils.upsert_token_wallet(token_col, "club_id", club_id, balance=100)
# SECTION END: Club seed


# ==============================================================================
# SECTION START: Player seed
# ==============================================================================

async def _seed_players(ctx: Dict[str, Any]) -> None:
    col        = ctx.get("players_collection")
    token_col  = ctx.get("player_tokens_collection")
    clubs_col  = ctx.get("clubs_collection")
    if col is None:
        raise RuntimeError("Required seed collection unavailable: players_collection")

    records = _load("players.json")

    # Build a lookup: club_name → club_id (so players point to real club IDs)
    club_map: Dict[str, str] = {}
    if clubs_col is not None:
        async for c in clubs_col.find({}, {"club_id": 1, "club_name": 1}):
            club_map[c.get("club_name", "")] = c.get("club_id", "")

    for rec in records:
        email = rec.get("email", "")
        existing_player = await col.find_one({"email": email})
        if existing_player:
            existing_club_ref = rec.get("_club_ref", "")
            expected_club_id = club_map.get(existing_club_ref, "")
            if not expected_club_id:
                raise RuntimeError(f"Player {email} references a club that has not been seeded: {existing_club_ref}")
            expected_level = next((r.get("club_level", "other") for r in _load("clubs.json") if r.get("club_name") == existing_club_ref), rec.get("player_level", "other"))
            await col.update_one({"_id": existing_player["_id"]}, {"$set": {**_auth_common_fields(rec), "club_id": expected_club_id, "current_club": existing_club_ref, "player_level": expected_level, "updated_at": utils.now_utc()}})
            if token_col is not None and existing_player.get("player_id"):
                await utils.upsert_token_wallet(token_col, "player_id", existing_player["player_id"], balance=rec.get("token_balance", 5))
            continue

        player_level = rec.get("player_level", "other")
        player_id    = await utils.gen_id("player", player_level)
        now          = utils.now_utc()

        club_ref  = rec.get("_club_ref", "")
        club_id   = club_map.get(club_ref, "")
        if not club_id:
            raise RuntimeError(f"Player {email} references an unseeded club: {club_ref}")

        display_name = " ".join(filter(None, [
            rec.get("first_name", ""),
            rec.get("middle_name", ""),
            rec.get("last_name", ""),
        ])).strip() or email

        doc = {
            "player_id":              player_id,
            "role":                   "player",
            "is_active":              True,
            "email_verified":         True,
            "email":                  email,
            "password":               utils.hash_pw(rec["password"]),
            "first_name":             rec.get("first_name", ""),
            "middle_name":            rec.get("middle_name", ""),
            "last_name":              rec.get("last_name", ""),
            "full_name":              display_name,
            "dob":                    rec.get("dob", ""),
            "dob_visible":            rec.get("dob_visible", True),
            "gender":                 rec.get("gender", ""),
            "height":                 rec.get("height", ""),
            "weight":                 rec.get("weight", ""),
            "nationality":            rec.get("nationality", ""),
            "dominant_foot":          rec.get("dominant_foot", ""),
            "player_level":           player_level,
            "position_category":      rec.get("position_category", ""),
            "preferred_position":     rec.get("preferred_position", ""),
            "secondary_positions":    rec.get("secondary_positions", []),
            "club_id":                club_id,
            "current_club":           club_ref,
            "phone":                  rec.get("phone", ""),
            "whatsapp":               rec.get("whatsapp", ""),
            "country":                rec.get("country", ""),
            "country_code":           rec.get("country_code", ""),
            "state":                  rec.get("state", ""),
            "lga":                    rec.get("lga", ""),
            "detailed_address":       rec.get("detailed_address", ""),
            "avatar":                 rec.get("avatar", ""),
            "profile_photo":          rec.get("profile_photo", rec.get("avatar", "")),
            "subscription_status":    rec.get("subscription_status", "trial"),
            "performance_score":      rec.get("performance_score", 0.0),
            "stats_requests_count":   rec.get("stats_requests_count", 0),
            "liveness_verified":      rec.get("liveness_verified", True),
            "liveness_token":         rec.get("liveness_token", ""),
            "gps_lat":                rec.get("gps_lat"),
            "gps_lng":                rec.get("gps_lng"),
            "terms_accepted_at":      rec.get("terms_accepted_at", ""),
            "privacy_policy":         rec.get("privacy_policy", True),
            "privacy_accepted":       rec.get("privacy_policy", True),
            "terms_of_service":       rec.get("terms_of_service", True),
            "terms_accepted":         rec.get("terms_of_service", True),
            "legal_acceptance":       rec.get("legal_acceptance", {}),
            "is_verified":            True,
            "registered_by":          rec.get("registered_by", ""),
            "registered_by_dco_id":   rec.get("registered_by_dco_id", ""),
            "registered_by_dco_name": rec.get("registered_by_dco_name", ""),
            "primary_ground_id":      rec.get("primary_ground_id"),
            "secondary_ground_id":    rec.get("secondary_ground_id"),
            "created_at":             now,
            "updated_at":             now,
        }

        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] Player inserted: %s (%s)", email, player_id)

        if token_col is not None:
            initial_tokens = rec.get("token_balance", 5)
            await utils.upsert_token_wallet(token_col, "player_id", player_id, balance=initial_tokens)
# SECTION END: Player seed


# ==============================================================================
# SECTION START: Scout seed
# ==============================================================================

async def _seed_scouts(ctx: Dict[str, Any]) -> None:
    col       = ctx.get("scouts_collection")
    token_col = ctx.get("scout_tokens_collection")
    if col is None:
        raise RuntimeError("Required seed collection unavailable: scouts_collection")

    records = _load("scouts.json")
    for rec in records:
        email = rec.get("email", "")
        if await col.find_one({"email": email}):
            logger.debug("[seed] Scout already exists: %s", email)
            continue

        scout_id = await utils.gen_id("scout")
        now      = utils.now_utc()

        doc = {
            "scout_id":           scout_id,
            "role":               "scout",
            "is_active":          True,
            "email_verified":     True,
            "email":              email,
            "password":           utils.hash_pw(rec["password"]),
            "full_name":          rec.get("full_name", ""),
            "dob":                rec.get("dob", ""),
            "nationality":        rec.get("nationality", ""),
            "gender":             rec.get("gender", ""),
            "affiliation_type":   rec.get("affiliation_type", ""),
            "affiliated_club":    rec.get("affiliated_club", ""),
            "role_in_org":        rec.get("role_in_org", ""),
            "operating_region":   rec.get("operating_region", ""),
            "years_experience":   rec.get("years_experience", ""),
            "specialization":     rec.get("specialization", ""),
            "linkedin":           rec.get("linkedin", ""),
            "instagram":          rec.get("instagram", ""),
            "bio":                rec.get("bio", ""),
            "avatar":             rec.get("avatar", ""),
            "cv_url":             rec.get("cv_url", ""),
            "phone":              rec.get("phone", ""),
            "whatsapp":           rec.get("whatsapp", ""),
            "country":            rec.get("country", ""),
            "state":              rec.get("state", ""),
            "lga":                rec.get("lga", ""),
            "detailed_address":   rec.get("detailed_address", ""),
            "subscription_status": rec.get("subscription_status", "trial"),
            "liveness_verified":  rec.get("liveness_verified", True),
            "liveness_token":     rec.get("liveness_token", ""),
            "gps_lat":            rec.get("gps_lat"),
            "gps_lng":            rec.get("gps_lng"),
            "terms_accepted_at":  rec.get("terms_accepted_at", ""),
            "privacy_policy":     rec.get("privacy_policy", True),
            "terms_of_service":   rec.get("terms_of_service", True),
            "created_at":         now,
            "updated_at":         now,
        }

        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] Scout inserted: %s (%s)", email, scout_id)

        if token_col is not None:
            await utils.upsert_token_wallet(token_col, "scout_id", scout_id, balance=15)
# SECTION END: Scout seed


# ==============================================================================
# SECTION START: Agent seed
# ==============================================================================

async def _seed_agents(ctx: Dict[str, Any]) -> None:
    col       = ctx.get("agents_collection")
    token_col = ctx.get("agent_tokens_collection")
    if col is None:
        raise RuntimeError("Required seed collection unavailable: agents_collection")

    records = _load("agents.json")
    for rec in records:
        email = rec.get("email", "")
        if await col.find_one({"email": email}):
            logger.debug("[seed] Agent already exists: %s", email)
            continue

        agent_id = await utils.gen_id("agent")
        now      = utils.now_utc()

        doc = {
            "agent_id":                agent_id,
            "role":                    "agent",
            "is_active":               True,
            "email_verified":          True,
            "email":                   email,
            "password":                utils.hash_pw(rec["password"]),
            "full_name":               rec.get("full_name", ""),
            "account_type":            rec.get("account_type", ""),
            "dob":                     rec.get("dob", ""),
            "nationality":             rec.get("nationality", ""),
            "gender":                  rec.get("gender", ""),
            "fifa_license":            rec.get("fifa_license", ""),
            "agency_name":             rec.get("agency_name", ""),
            "registration_number":     rec.get("registration_number", ""),
            "country_of_registration": rec.get("country_of_registration", ""),
            "website":                 rec.get("website", ""),
            "instagram":               rec.get("instagram", ""),
            "linkedin":                rec.get("linkedin", ""),
            "years_experience":        rec.get("years_experience", ""),
            "bio":                     rec.get("bio", ""),
            "avatar":                  rec.get("avatar", ""),
            "cv_url":                  rec.get("cv_url", ""),
            "phone":                   rec.get("phone", ""),
            "whatsapp":                rec.get("whatsapp", ""),
            "country":                 rec.get("country", ""),
            "state":                   rec.get("state", ""),
            "lga":                     rec.get("lga", ""),
            "detailed_address":        rec.get("detailed_address", ""),
            "subscription_status":     rec.get("subscription_status", "trial"),
            "liveness_verified":       rec.get("liveness_verified", True),
            "liveness_token":          rec.get("liveness_token", ""),
            "gps_lat":                 rec.get("gps_lat"),
            "gps_lng":                 rec.get("gps_lng"),
            "terms_accepted_at":       rec.get("terms_accepted_at", ""),
            "privacy_policy":          rec.get("privacy_policy", True),
            "terms_of_service":        rec.get("terms_of_service", True),
            "created_at":              now,
            "updated_at":              now,
        }

        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] Agent inserted: %s (%s)", email, agent_id)

        if token_col is not None:
            await utils.upsert_token_wallet(token_col, "agent_id", agent_id, balance=0)
# SECTION END: Agent seed


# ==============================================================================
# SECTION START: DCO seed
# ==============================================================================

async def _seed_dcos(ctx: Dict[str, Any]) -> None:
    col       = ctx.get("dco_collection")
    token_col = ctx.get("dco_tokens_collection")
    if col is None:
        raise RuntimeError("Required seed collection unavailable: dco_collection")

    records = _load("dcos.json")
    for rec in records:
        email = rec.get("email", "")
        existing = await col.find_one({"email": email})
        if existing:
            # DCOs register venues; they are not assigned or affiliated to them.
            await col.update_one(
                {"_id": existing["_id"]},
                {"$unset": {"venue_id": "", "venue_ids": "", "affiliated_venue": "", "affiliated_venues": ""},
                 "$set": {"full_name": rec.get("full_name", ""), "state": rec.get("state", ""),
                          "lga": rec.get("lga", ""), "country": rec.get("country", ""),
                          "phone": rec.get("phone", ""), "whatsapp": rec.get("whatsapp", ""),
                          "updated_at": utils.now_utc()}}
            )
            continue

        dco_id = await utils.gen_id("dco")
        now    = utils.now_utc()

        doc = {
            "dco_id":           dco_id,
            "role":             "dco",
            "is_active":        True,
            "email_verified":   True,
            "email":            email,
            "password":         utils.hash_pw(rec["password"]),
            "full_name":        rec.get("full_name", ""),
            "dob":              rec.get("dob", ""),
            "gender":           rec.get("gender", ""),
            "languages":        json.dumps(rec.get("languages", []), ensure_ascii=False),
            "education_level":  rec.get("education_level", ""),
            "applicant_type":   "dco",
            "avatar":           rec.get("avatar", ""),
            "phone":            rec.get("phone", ""),
            "whatsapp":         rec.get("whatsapp", ""),
            "country":          rec.get("country", ""),
            "state":            rec.get("state", ""),
            "lga":              rec.get("lga", ""),
            "detailed_address": rec.get("detailed_address", ""),
            "approval_status":  rec.get("approval_status", "approved"),
            "liveness_verified": rec.get("liveness_verified", True),
            "liveness_token":   rec.get("liveness_token", ""),
            "gps_lat":          rec.get("gps_lat"),
            "gps_lng":          rec.get("gps_lng"),
            "terms_accepted_at": rec.get("terms_accepted_at", ""),
            "privacy_policy":   rec.get("privacy_policy", True),
            "terms_of_service": rec.get("terms_of_service", True),
            "created_at":       now,
            "updated_at":       now,
        }

        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] DCO inserted: %s (%s)", email, dco_id)

        if token_col is not None:
            await utils.upsert_token_wallet(token_col, "dco_id", dco_id, balance=0)
# SECTION END: DCO seed


# ==============================================================================
# SECTION START: Content manager seed
# ==============================================================================

async def _seed_content_managers(ctx: Dict[str, Any]) -> None:
    col = _first_collection(ctx, "content_managers_collection", "content_manager_collection")
    if col is None:
        raise RuntimeError("Required content_managers_collection is unavailable")

    for rec in _load("content_managers.json"):
        email = str(rec.get("email", "")).strip().lower()
        if not email:
            logger.warning("[seed] Skipping content manager with missing email")
            continue
        if await col.find_one({"email": email}):
            continue

        cm_id = await utils.gen_id("content_manager")
        now = utils.now_utc()
        name = rec.get("full_name", "")
        doc = {
            "cm_id": cm_id,
            "content_manager_id": cm_id,
            "user_id": cm_id,
            "role": "content_manager",
            "user_type": "content_manager",
            "applicant_type": "content_manager",
            "is_active": True,
            "email_verified": True,
            "email": email,
            "password": utils.hash_pw(rec["password"]),
            "full_name": name,
            "name": name,
            "dob": rec.get("dob", ""),
            "gender": rec.get("gender", ""),
            "languages": rec.get("languages", []),
            "education_level": rec.get("education_level", ""),
            "phone": rec.get("phone", ""),
            "whatsapp": rec.get("whatsapp", ""),
            "country": rec.get("country", ""),
            "state": rec.get("state", ""),
            "lga": rec.get("lga", ""),
            "detailed_address": rec.get("detailed_address", ""),
            "avatar": rec.get("avatar", ""),
            "bio": rec.get("bio", ""),
            "approval_status": rec.get("approval_status", "approved"),
            "subscription_status": rec.get("subscription_status", "trial"),
            "liveness_verified": rec.get("liveness_verified", True),
            "liveness_token": rec.get("liveness_token", ""),
            "gps_lat": rec.get("gps_lat"),
            "gps_lng": rec.get("gps_lng"),
            "terms_accepted_at": rec.get("terms_accepted_at", ""),
            "privacy_policy": rec.get("privacy_policy", True),
            "terms_of_service": rec.get("terms_of_service", True),
            "created_at": now,
            "updated_at": now,
        }
        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] Content manager inserted: %s (%s)", email, cm_id)
# SECTION END: Content manager seed


# ==============================================================================
# SECTION START: Supervisor seed
# ==============================================================================

async def _seed_supervisors(ctx: Dict[str, Any]) -> None:
    col = ctx.get("supervisors_collection")
    if col is None:
        raise RuntimeError("Required seed collection unavailable: supervisors_collection")

    records = _load("supervisors.json")
    for rec in records:
        email = rec.get("email", "")
        if await col.find_one({"email": email}):
            logger.debug("[seed] Supervisor already exists: %s", email)
            continue

        supervisor_id = await utils.gen_id("supervisor")
        now           = utils.now_utc()

        doc = {
            "supervisor_id":       supervisor_id,
            "role":                "supervisor",
            "is_active":           True,
            "email_verified":      True,
            "email":               email,
            "password":            utils.hash_pw(rec["password"]),
            "full_name":           rec.get("full_name", ""),
            "dob":                 rec.get("dob", ""),
            "gender":              rec.get("gender", ""),
            "languages":           json.dumps(rec.get("languages", []), ensure_ascii=False),
            "states_of_operation": rec.get("states_of_operation", []),
            "years_experience":    rec.get("years_experience", ""),
            "education_level":     rec.get("education_level", ""),
            "applicant_type":      "supervisor",
            "avatar":              rec.get("avatar", ""),
            "phone":               rec.get("phone", ""),
            "whatsapp":            rec.get("whatsapp", ""),
            "country":             rec.get("country", ""),
            "state":               rec.get("state", ""),
            "lga":                 rec.get("lga", ""),
            "detailed_address":    rec.get("detailed_address", ""),
            "approval_status":     rec.get("approval_status", "approved"),
            "liveness_verified":   rec.get("liveness_verified", True),
            "liveness_token":      rec.get("liveness_token", ""),
            "gps_lat":             rec.get("gps_lat"),
            "gps_lng":             rec.get("gps_lng"),
            "terms_accepted_at":   rec.get("terms_accepted_at", ""),
            "privacy_policy":      rec.get("privacy_policy", True),
            "terms_of_service":    rec.get("terms_of_service", True),
            "created_at":          now,
            "updated_at":          now,
        }

        doc.update(_auth_common_fields(rec))
        await col.insert_one(doc)
        logger.info("[seed] Supervisor inserted: %s (%s)", email, supervisor_id)
# SECTION END: Supervisor seed

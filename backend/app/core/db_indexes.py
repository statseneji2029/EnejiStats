"""Start-up creation of the database indexes."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from core.config import logger
from core.database import (
    activity_history_collection,
    agent_tokens_collection,
    club_tokens_collection,
    contact_messages_collection,
    database,
    dco_assignments_collection,
    dco_tokens_collection,
    leaderboard_collection,
    liveness_sessions_collection,
    messages_collection,
    newsletter_subscribers_collection,
    notifications_collection,
    payment_intents_collection,
    player_stats_collection,
    player_tokens_collection,
    scout_tokens_collection,
    stats_requests_collection,
    users_collection,
)
from core.roles import role_collection, ROLE_REGISTRY
from services.stats_request_alignment import ensure_stats_request_indexes as _ensure_stats_claim_index


async def initialize_collections():
    try:
        # Identity indexes — every canonical role receives the same uniqueness contract.
        try:
            await users_collection.create_index("email", unique=True, sparse=True)
            await users_collection.create_index("user_id", unique=True, sparse=True)
        except Exception as exc:
            logger.warning("users email uniqueness index could not be created: %s", exc)
        for _role, _meta in ROLE_REGISTRY.items():
            _collection = role_collection(_role)
            for _field, _options in (("email", {"unique": True}), (_meta["id_field"], {"unique": True}), ("user_id", {"sparse": True})): 
                try:
                    await _collection.create_index(_field, **_options)
                except Exception as exc:
                    logger.warning("%s.%s index initialization skipped: %s", _role, _field, exc)
        try:
            await stats_requests_collection.create_index("reference_id", unique=True)
        except Exception:
            pass
        await stats_requests_collection.create_index("player_id")
        await stats_requests_collection.create_index("status")
        await stats_requests_collection.create_index("submitted_at")
        await stats_requests_collection.create_index("assigned_scout")
        # One active coverage per (match, player) and per (match, club) is enforced by the
        # unique ``claim_keys`` index (stats_request_alignment.ensure_stats_request_indexes),
        # which every submit route writes. The older unique index on
        # (player_id, home_team, away_team, match_date) contradicted that rule: it kept
        # blocking a player whose request was Cancelled or Rejected, and it made two club
        # requests for one fixture collide because both store player_id = null.
        try:
            await stats_requests_collection.drop_index("unique_match_request")
            logger.info("Dropped legacy stats_requests index unique_match_request (superseded by claim_keys)")
        except Exception:
            pass     # not present
        try:
            await _ensure_stats_claim_index(stats_requests_collection)
        except Exception as index_error:
            logger.warning("Stats claim index could not be ensured at startup: %s", index_error)
        await player_stats_collection.create_index("player_id")
        await player_stats_collection.create_index("scout_id")
        await player_stats_collection.create_index("match_date")
        await player_stats_collection.create_index("created_at")
        await player_stats_collection.create_index("status")
        try:
            await player_stats_collection.create_index(
                [("player_id", 1), ("home_team", 1), ("away_team", 1), ("match_date", 1)],
                unique=True, name="unique_player_match_stats",
            )
        except Exception:
            pass
        await dco_assignments_collection.create_index("scout_id")
        await dco_assignments_collection.create_index("request_id")
        # Legacy indexes retained during migration so existing assignment documents remain fast.
        await dco_assignments_collection.create_index("scoutId")
        await dco_assignments_collection.create_index("requestId")
        await dco_assignments_collection.create_index("status")
        try:
            await dco_assignments_collection.create_index("assignment_id", unique=True)
        except Exception:
            pass
        try:
            await payment_intents_collection.create_index("tx_ref", unique=True)
        except Exception:
            pass
        await payment_intents_collection.create_index("player_id")
        await payment_intents_collection.create_index("status")
        # Payment intents are no longer deleted by a database TTL on `expires_at`: that
        # removed intents whose receipt was under review, and approved payments, too.
        # payment_lifecycle.py withdraws only unattended intents (never one with a receipt).
        try:
            for _name, _spec in (await payment_intents_collection.index_information()).items():
                if _spec.get("expireAfterSeconds") is not None:
                    await payment_intents_collection.drop_index(_name)
        except Exception as _ttl_exc:
            logger.warning("payment_intents TTL index could not be removed: %s", _ttl_exc)
        await payment_intents_collection.create_index([("status", 1), ("created_at", 1)])
        await payment_intents_collection.create_index("reference")
        await payment_intents_collection.create_index("user_id")
        await database["payment_intent_archive"].create_index("reference")
        try:
            await player_tokens_collection.create_index("player_id", unique=True)
            await club_tokens_collection.create_index("club_id", unique=True)
            await scout_tokens_collection.create_index("scout_id", unique=True)
            await dco_tokens_collection.create_index("dco_id", unique=True)
            await agent_tokens_collection.create_index("agent_id", unique=True)
        except Exception:
            pass
        await activity_history_collection.create_index("player_id")
        await activity_history_collection.create_index("timestamp")
        await activity_history_collection.create_index("scout_id")
        await activity_history_collection.create_index("type")
        await messages_collection.create_index("senderId")
        await messages_collection.create_index("recipientId")
        await messages_collection.create_index("timestamp")
        await notifications_collection.create_index("recipientId")
        await notifications_collection.create_index("timestamp")
        try:
            await newsletter_subscribers_collection.create_index("email", unique=True)
        except Exception:
            pass
        await contact_messages_collection.create_index("timestamp")
        try:
            await leaderboard_collection.create_index(
                [("player_id", 1), ("period_type", 1), ("period", 1)],
                unique=True, name="player_period_unique",
            )
        except Exception:
            pass
        await leaderboard_collection.create_index(
            [("period_type", 1), ("period", 1), ("score", -1)], name="period_score_index"
        )
        await leaderboard_collection.create_index([("updated_at", -1)], name="updated_at_index")
        try:
            await liveness_sessions_collection.create_index("session_id", unique=True)
        except Exception:
            pass
        await liveness_sessions_collection.create_index(
            "created_at", expireAfterSeconds=600, name="liveness_ttl_index"
        )
        logger.info("Collections and indexes initialized successfully")
    except Exception as e:
        logger.error(f"Error initializing collections: {e}")
# SECTION END: IMPORTS

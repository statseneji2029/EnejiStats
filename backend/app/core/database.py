"""MongoDB client and the single registry of every collection handle shared across modules.

A collection is declared here once and injected into the route modules from main.py, so
two modules can never open the same data under two different names.
"""

# ============================================================
# SECTION START: IMPORTS
# ============================================================
from motor.motor_asyncio import AsyncIOMotorClient

from core.config import MONGO_URI
# ============================================================
# SECTION END: IMPORTS
# ============================================================


# ============================================================
# SECTION START: CLIENT AND DATABASE
# ============================================================
mongo_client = AsyncIOMotorClient(
    MONGO_URI,
    serverSelectionTimeoutMS=5000,
    connectTimeoutMS=5000,
    socketTimeoutMS=10000,
)
database = mongo_client.get_database("enejistats")
# ============================================================
# SECTION END: CLIENT AND DATABASE
# ============================================================


# ============================================================
# SECTION START: ACCOUNT COLLECTIONS
# ============================================================
players_collection                   = database["players"]
clubs_collection                     = database["clubs"]
scouts_collection                    = database["scouts"]
agents_collection                    = database["agents"]
dco_collection                       = database["dcos"]
supervisors_collection               = database["supervisors"]
communication_officers_collection    = database["communication_officers"]
customer_care_collection             = database["customer_care"]
admins_collection                    = database["admins"]
content_managers_collection          = database["content_managers"]
sub_admins_collection                = database["sub_admins"]
users_collection                     = database["users"]

# One collection, two names: older helpers ask for ``dcos_collection``.
dcos_collection                      = dco_collection
# ============================================================
# SECTION END: ACCOUNT COLLECTIONS
# ============================================================


# ============================================================
# SECTION START: FOOTBALL AND MATCH COLLECTIONS
# ============================================================
player_stats_collection              = database["player_stats"]
match_stats_collection               = database["match_stats"]
stats_requests_collection            = database["stats_requests"]
match_requests_collection            = database["match_requests"]
match_data_collection                = database["match_data"]
match_fixtures_collection            = database["match_fixtures"]
club_squads_collection               = database["club_squads"]
competitions_collection              = database["competitions"]
dco_assignments_collection           = database["dco_assignments"]
# ============================================================
# SECTION END: FOOTBALL AND MATCH COLLECTIONS
# ============================================================


# ============================================================
# SECTION START: TOKEN, PAYMENT AND SUBSCRIPTION COLLECTIONS
# ============================================================
player_tokens_collection             = database["player_tokens"]
club_tokens_collection               = database["club_tokens"]
scout_tokens_collection              = database["scout_tokens"]
dco_tokens_collection                = database["dco_tokens"]
agent_tokens_collection              = database["agent_tokens"]

token_packages_collection            = database["token_packages"]
topup_packages_collection            = database["topup_packages"]

transactions_collection              = database["transactions"]
token_transactions_collection        = database["token_transactions"]
payment_intents_collection           = database["payment_intents"]

subscriptions_collection             = database["subscriptions"]
subscription_audit_collection        = database["subscription_audit"]
# ============================================================
# SECTION END: TOKEN, PAYMENT AND SUBSCRIPTION COLLECTIONS
# ============================================================


# ============================================================
# SECTION START: COMMUNICATION AND SUPPORT COLLECTIONS
# ============================================================
notifications_collection             = database["notifications"]
admin_notifications_collection       = database["admin_notifications"]
messages_collection                  = database["messages"]
broadcasts_collection                = database["broadcasts"]
announcements_collection             = database["announcements"]
newsletter_subscribers_collection    = database["newsletter_subscribers"]

contact_collection                   = database["contact"]
contact_messages_collection          = database["contact_messages"]

support_tickets_collection           = database["support_tickets"]
support_messages_collection          = database["support_messages"]
# ============================================================
# SECTION END: COMMUNICATION AND SUPPORT COLLECTIONS
# ============================================================


# ============================================================
# SECTION START: WEBSITE, ANALYTICS AND SYSTEM COLLECTIONS
# ============================================================
page_content_collection              = database["page_content"]
leaderboard_collection               = database["leaderboard"]
activity_history_collection          = database["activity_history"]
platform_settings_collection         = database["platform_settings"]
config_collection                    = database["config"]
verification_codes_collection        = database["verification_codes"]
liveness_sessions_collection         = database["liveness_sessions"]
counters_collection                  = database["counters"]
# ============================================================
# SECTION END: WEBSITE, ANALYTICS AND SYSTEM COLLECTIONS
# ============================================================

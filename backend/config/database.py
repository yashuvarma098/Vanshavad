"""
config/database.py
──────────────────
MongoDB Atlas connection using Motor (async driver).

ADDED: ensure_indexes() called on startup.
  - Drops any bad unique indexes (email_1, mobile_1 with unique=True)
  - Creates correct indexes fresh
  - Prevents E11000 duplicate key errors on null fields
"""

import os
import logging
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv()

MONGODB_URL   = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
DATABASE_NAME = os.getenv("DATABASE_NAME", "vanshavad")

logger = logging.getLogger(__name__)
client: AsyncIOMotorClient = None


async def connect_db():
    """Called on app startup — connects to MongoDB and fixes indexes."""
    global client
    client = AsyncIOMotorClient(MONGODB_URL)
    print(f"✅ Connected to MongoDB — database: {DATABASE_NAME}")
    await ensure_indexes()


async def close_db():
    """Called on app shutdown — closes the connection."""
    global client
    if client:
        client.close()
        print("🔌 MongoDB connection closed")


def get_database():
    return client[DATABASE_NAME]


def get_users_collection():
    return get_database()["users"]

def get_members_collection():
    return get_database()["members"]

def get_otps_collection():
    return get_database()["otps"]

def get_certificates_collection():
    return get_database()["certificates"]

def get_trees_collection():
    return get_database()["trees"]


async def ensure_indexes():
    """
    Drops bad indexes and creates correct ones on startup.

    WHY THIS IS NEEDED:
    MongoDB Atlas may have auto-created a unique index on 'email'
    from a previous schema version. Since our registration form
    does not collect email, every user gets email=None, and
    MongoDB rejects the second None as a duplicate key (E11000).

    This function:
    1. Drops email_1 unique index if present
    2. Drops mobile_1 unique index if present
    3. Creates correct indexes:
       - mobile: unique=True, sparse=True
         (sparse=True means documents without mobile are ignored)
       - otps.mobile: unique=True, sparse=True
       - otps.expires_at: TTL index (auto-deletes expired OTPs)
    """
    db = get_database()

    # ── Users collection ──────────────────────────────────────
    users = db["users"]

    # Drop bad email unique index
    try:
        await users.drop_index("email_1")
        logger.warning("Dropped bad unique index: users.email_1")
    except Exception:
        pass   # index didn't exist — fine

    # Drop old mobile unique index (we recreate it with sparse=True)
    try:
        await users.drop_index("mobile_1")
        logger.info("Dropped old mobile_1 index for recreation")
    except Exception:
        pass

    # Create correct mobile index: unique but sparse
    # sparse=True: documents without a mobile field are excluded
    # This prevents issues if any document has mobile=None
    await users.create_index(
        "mobile",
        unique=True,
        sparse=True,
        background=True,
        name="mobile_unique_sparse"
    )
    logger.info("✅ Created users.mobile_unique_sparse index")

    # one VERIFIED account per email (unverified, abandoned sign-ups never block an email)
    try:
        await users.create_index(
            "email", unique=True, background=True, name="email_unique_verified",
            partialFilterExpression={"is_verified": True, "email": {"$type": "string"}},
        )
        logger.info("✅ Created users.email_unique_verified index")
    except Exception as e:      # never stop the server because of this optional safety index
        logger.warning(f"⚠️ Could not create users.email_unique_verified index: {e}")

    # ── OTPs collection ───────────────────────────────────────
    otps = db["otps"]

    # Unique index on mobile (one active OTP per mobile)
    try:
        await otps.drop_index("mobile_1")
    except Exception:
        pass

    await otps.create_index(
        "mobile",
        unique=True,
        sparse=True,
        background=True,
        name="otp_mobile_unique"
    )
    logger.info("✅ Created otps.mobile_unique index")

    # TTL index: auto-delete OTP documents 10 minutes after expires_at
    # This keeps the otps collection clean automatically
    try:
        await otps.drop_index("expires_at_1")
    except Exception:
        pass

    await otps.create_index(
        "expires_at",
        expireAfterSeconds=600,   # delete 10 min after expires_at
        background=True,
        name="otp_ttl"
    )
    logger.info("✅ Created otps.expires_at TTL index")

    # ── Members collection ────────────────────────────────────
    members = db["members"]

    # Index on user_id for fast per-user queries
    await members.create_index(
        "user_id",
        background=True,
        name="member_user_id"
    )

    # Text index for search (first_name, last_name, city, occupation)
    try:
        await members.drop_index("member_text_search")
    except Exception:
        pass

    await members.create_index(
        [
            ("first_name", "text"),
            ("last_name",  "text"),
            ("city",       "text"),
            ("occupation", "text"),
        ],
        name="member_text_search",
        background=True,
    )
    logger.info("✅ Created members text search index")

    # ── Multi-tree support (additive — nothing existing is changed) ──
    try:
        await members.create_index("tree_id", background=True, name="member_tree_id")
        trees = db["trees"]
        await trees.create_index("tree_id", unique=True, background=True, name="tree_id_unique")
        await trees.create_index("owner_id", background=True, name="tree_owner_id")
        # at most ONE default tree per owner
        await trees.create_index(
            "owner_id", unique=True, background=True, name="one_default_tree_per_owner",
            partialFilterExpression={"is_default": True},
        )
    except Exception as e:      # never stop the server because of these indexes
        logger.warning(f"⚠️ Could not create multi-tree indexes: {e}")

    logger.info("✅ All MongoDB indexes verified and correct")
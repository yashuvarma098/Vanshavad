"""
fix_index.py
────────────
One-time script to drop the bad unique email index from MongoDB.
Run once from your backend folder:

    cd D:\project\Vanshavad\backend
    venv\Scripts\activate
    python fix_index.py

Safe to run multiple times — if the index doesn't exist, it just prints a message.
"""

import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
import os

load_dotenv()

MONGODB_URL   = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
DATABASE_NAME = os.getenv("DATABASE_NAME", "vanshavad")


async def fix():
    print(f"Connecting to MongoDB: {MONGODB_URL[:40]}...")
    client = AsyncIOMotorClient(MONGODB_URL)
    db     = client[DATABASE_NAME]
    users  = db["users"]

    # List all current indexes
    print("\nCurrent indexes on users collection:")
    async for idx in users.list_indexes():
        print(f"  {idx['name']}: {idx['key']}")

    # Drop the bad unique email index if it exists
    try:
        await users.drop_index("email_1")
        print("\n✅ Dropped bad index: email_1")
    except Exception as e:
        if "index not found" in str(e).lower() or "27" in str(e):
            print("\n✅ Index email_1 does not exist — nothing to drop.")
        else:
            print(f"\n⚠️  Could not drop email_1: {e}")

    # Also drop mobile_1 unique index if present (same issue for mobile)
    try:
        await users.drop_index("mobile_1")
        print("✅ Dropped index: mobile_1 (will be recreated as non-unique)")
    except Exception:
        pass   # fine if it doesn't exist

    # Recreate mobile index as NON-unique (we need it for fast lookup)
    await users.create_index("mobile", unique=False, sparse=True)
    print("✅ Created non-unique index on mobile field")

    # List indexes after fix
    print("\nIndexes after fix:")
    async for idx in users.list_indexes():
        print(f"  {idx['name']}: {idx['key']}")

    client.close()
    print("\n✅ Done. You can now register multiple users.")


if __name__ == "__main__":
    asyncio.run(fix())
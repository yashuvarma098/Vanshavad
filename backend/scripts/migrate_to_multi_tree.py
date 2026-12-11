"""
scripts/migrate_to_multi_tree.py   (NEW FILE)
─────────────────────────────────────────────
Phase 1 migration: gives every existing account ONE default tree and stamps every
existing member with that tree's tree_id.

SAFE BY DESIGN
    • nothing is deleted and no existing field is changed or removed
    • only adds:  a `trees` document per account  +  `tree_id` on members that have none
    • idempotent: running it again changes nothing
    • --dry-run prints what WOULD happen and writes nothing

USAGE  (take a backup first:  mongodump --db <name> --out D:\\project\\backup_before_multitree)
    cd D:\\project\\Vanshavad\\backend
    venv\\Scripts\\activate
    python scripts/migrate_to_multi_tree.py --dry-run
    python scripts/migrate_to_multi_tree.py

Reads MONGODB_URL and DATABASE_NAME from backend/.env, same as the app.
"""

import os
import sys
from datetime import datetime

from bson import ObjectId


def migrate(db, dry_run=False):
    users, members, trees = db["users"], db["members"], db["trees"]
    stats = {"accounts": 0, "trees_created": 0, "members_stamped": 0, "orphan_members": 0}

    # every account that owns members, plus every registered user (they get a tree even if empty)
    owner_ids = {str(u["_id"]) for u in users.find({}, {"_id": 1})}
    owner_ids |= {o for o in members.distinct("user_id") if o}
    stats["accounts"] = len(owner_ids)

    for uid in sorted(owner_ids):
        user = None
        if ObjectId.is_valid(uid):
            user = users.find_one({"_id": ObjectId(uid)})
        if user is None:
            stats["orphan_members"] += members.count_documents({"user_id": uid})   # members of a deleted account

        tree = trees.find_one({"owner_id": uid, "is_default": True})
        if tree is None:
            base = (user or {}).get("family_name") or (user or {}).get("full_name") or "My"
            oid, now = ObjectId(), datetime.utcnow()
            tree = {"_id": oid, "tree_id": str(oid), "owner_id": uid, "name": f"{base} Family Tree",
                    "description": None, "is_default": True, "created_at": now, "updated_at": now}
            stats["trees_created"] += 1
            if not dry_run:
                trees.insert_one(tree)

        missing = {"user_id": uid, "$or": [{"tree_id": {"$exists": False}}, {"tree_id": None}]}
        n = members.count_documents(missing)
        stats["members_stamped"] += n
        if n and not dry_run:
            members.update_many(missing, {"$set": {"tree_id": tree["tree_id"]}})

    return stats


def verify(db):
    """After a real run: no member may be left without a tree, and no tree may be shared between owners."""
    left = db["members"].count_documents({"$or": [{"tree_id": {"$exists": False}}, {"tree_id": None}]})
    bad = 0
    for t in db["trees"].find({}, {"tree_id": 1, "owner_id": 1}):
        bad += db["members"].count_documents({"tree_id": t["tree_id"], "user_id": {"$ne": t["owner_id"]}})
    return left, bad


if __name__ == "__main__":
    from dotenv import load_dotenv
    from pymongo import MongoClient

    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))
    url = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
    name = os.getenv("DATABASE_NAME", "vanshavad")
    dry = "--dry-run" in sys.argv

    db = MongoClient(url)[name]
    print(f"Database: {name}   mode: {'DRY RUN (nothing is written)' if dry else 'REAL RUN'}")
    s = migrate(db, dry_run=dry)
    print(f"  accounts found        : {s['accounts']}")
    print(f"  default trees to add  : {s['trees_created']}")
    print(f"  members to stamp      : {s['members_stamped']}")
    if s["orphan_members"]:
        print(f"  members whose account no longer exists: {s['orphan_members']} (kept, stamped, not deleted)")
    if not dry:
        left, bad = verify(db)
        print(f"  VERIFY  members without tree_id: {left}   members in a tree of another owner: {bad}")
        print("  OK" if left == 0 and bad == 0 else "  PROBLEM — do not continue, send me this output")
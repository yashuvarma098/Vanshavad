"""
utils/tree_scope.py   (NEW FILE)
────────────────────────────────
Ownership rules for multi-tree support.

DATABASE
    trees    one document per family tree
        tree_id     unique id (string of the document _id)
        owner_id    users._id (string) of the account that owns the tree
        name        shown on the dashboard
        is_default  True for the tree every account already had before multi-tree
    members  gets ONE new field:  tree_id   (members.user_id is NOT changed)

RULES
    • a user can see / change a tree only when trees.owner_id == their user id
    • a tree that is not yours answers 404 (same as "does not exist" — nothing is leaked)
    • no tree_id given  →  the user's default tree  (so today's frontend keeps working)
"""

from datetime import datetime
from typing import Optional

from bson import ObjectId
from fastapi import HTTPException

from config.database import get_members_collection, get_trees_collection


def _default_name(user: dict) -> str:
    base = user.get("family_name") or user.get("full_name") or "My"
    return f"{base} Family Tree"


async def ensure_default_tree(user: dict) -> dict:
    """
    Returns the user's default tree, creating it if needed, and attaches any member
    that still has no tree_id to it (accounts created before multi-tree existed).
    Safe to call many times.
    """
    uid = str(user.get("id") or user.get("_id"))
    trees = get_trees_collection()

    tree = await trees.find_one({"owner_id": uid, "is_default": True})
    if not tree:
        oid = ObjectId()
        now = datetime.utcnow()
        await trees.update_one(
            {"owner_id": uid, "is_default": True},
            {"$setOnInsert": {
                "_id": oid, "tree_id": str(oid), "owner_id": uid,
                "name": _default_name(user), "description": None,
                "is_default": True, "created_at": now, "updated_at": now,
            }},
            upsert=True,
        )
        tree = await trees.find_one({"owner_id": uid, "is_default": True})

    await get_members_collection().update_many(
        {"user_id": uid, "$or": [{"tree_id": {"$exists": False}}, {"tree_id": None}]},
        {"$set": {"tree_id": tree["tree_id"]}},
    )
    return tree


async def get_owned_tree(user: dict, tree_id: str) -> dict:
    """The tree with this id — only if the logged-in user owns it, otherwise 404."""
    not_found = HTTPException(status_code=404, detail="Family tree not found")
    if not tree_id or not ObjectId.is_valid(tree_id):
        raise not_found
    tree = await get_trees_collection().find_one({"tree_id": tree_id, "owner_id": user["id"]})
    if not tree:
        raise not_found
    return tree


async def resolve_tree_id(user: dict, tree_id: Optional[str] = None) -> str:
    """tree_id of the requested tree (ownership checked) or of the default tree when none is given."""
    if tree_id:
        return (await get_owned_tree(user, tree_id))["tree_id"]
    return (await ensure_default_tree(user))["tree_id"]
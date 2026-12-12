"""
routes/trees.py   (NEW FILE)
────────────────────────────
Manage a user's family trees. Every route is scoped to the logged-in user.

  GET    /api/trees                 my trees (with member counts)
  POST   /api/trees                 create a new tree (with its root person — the person the tree starts from)
  GET    /api/trees/{tree_id}       one of my trees
  PUT    /api/trees/{tree_id}       rename / change description
  DELETE /api/trees/{tree_id}       delete a tree and ITS members  (the default tree cannot be deleted)

A tree that belongs to somebody else is answered with 404 — never 403 — so its existence is not revealed.
Members of a tree are handled by the existing /api/members and /api/tree routes (made tree-aware in phase 2).
"""

import re
from datetime import datetime
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from config.database import get_database, get_members_collection, get_trees_collection
from utils.auth import get_current_user
from utils.tree_scope import ensure_default_tree, get_owned_tree

router = APIRouter(prefix="/api/trees", tags=["Family Trees"])

MAX_TREES_PER_USER = 20


class TreeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    description: Optional[str] = Field(None, max_length=300)
    # the person this tree starts from (e.g. "Maternal grandfather"); other people are added around him / her
    root_first_name: str = Field(..., min_length=1, max_length=60)
    root_last_name:  str = Field("", max_length=60)
    root_gender:     Literal["Male", "Female", "Other"]
    root_dob:        Optional[str] = None


class TreeUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    description: Optional[str] = Field(None, max_length=300)


def _out(t: dict, member_count: int) -> dict:
    return {
        "tree_id":      t["tree_id"],
        "owner_id":     t["owner_id"],
        "name":         t["name"],
        "description":  t.get("description"),
        "is_default":   bool(t.get("is_default")),
        "root_member_id": t.get("root_member_id"),
        "member_count": member_count,
        "created_at":   t.get("created_at"),
        "updated_at":   t.get("updated_at"),
    }


async def _counts(owner_id: str) -> dict:
    rows = await get_members_collection().aggregate([
        {"$match": {"user_id": owner_id}},
        {"$group": {"_id": "$tree_id", "n": {"$sum": 1}}},
    ]).to_list(None)
    return {r["_id"]: r["n"] for r in rows}


@router.get("")
async def list_trees(current_user: dict = Depends(get_current_user)):
    await ensure_default_tree(current_user)
    counts = await _counts(current_user["id"])
    out = []
    async for t in get_trees_collection().find({"owner_id": current_user["id"]}).sort(
            [("is_default", -1), ("created_at", 1)]):
        out.append(_out(t, counts.get(t["tree_id"], 0)))
    return {"trees": out, "total": len(out)}


@router.post("", status_code=201)
async def create_tree(body: TreeCreate, current_user: dict = Depends(get_current_user)):
    await ensure_default_tree(current_user)
    trees = get_trees_collection()
    if await trees.count_documents({"owner_id": current_user["id"]}) >= MAX_TREES_PER_USER:
        raise HTTPException(status_code=400, detail=f"You can have at most {MAX_TREES_PER_USER} family trees.")
    name = body.name.strip()
    if await trees.find_one({"owner_id": current_user["id"],
                             "name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}):
        raise HTTPException(status_code=409, detail="You already have a tree with this name.")
    oid, now = ObjectId(), datetime.utcnow()
    tid = str(oid)
    root = await get_members_collection().insert_one({
        "user_id": current_user["id"], "tree_id": tid, "is_self": False,
        "first_name": body.root_first_name.strip(), "last_name": body.root_last_name.strip(),
        "gender": body.root_gender, "dob": body.root_dob or "", "mobile": None, "email": None,
        "occupation": None, "status": "Unmarried", "city": None, "state": None,
        "notes": f"Root of the tree “{name}”.", "photo_url": None, "relations": [],
        "created_at": now, "updated_at": now,
    })
    doc = {"_id": oid, "tree_id": tid, "owner_id": current_user["id"], "name": name,
           "description": body.description, "is_default": False, "root_member_id": str(root.inserted_id),
           "created_at": now, "updated_at": now}
    await trees.insert_one(doc)
    return _out(doc, 1)


@router.get("/{tree_id}")
async def get_tree_info(tree_id: str, current_user: dict = Depends(get_current_user)):
    t = await get_owned_tree(current_user, tree_id)
    n = await get_members_collection().count_documents({"user_id": current_user["id"], "tree_id": tree_id})
    return _out(t, n)


@router.put("/{tree_id}")
async def update_tree(tree_id: str, body: TreeUpdate, current_user: dict = Depends(get_current_user)):
    t = await get_owned_tree(current_user, tree_id)
    changes = {k: v for k, v in body.model_dump().items() if v is not None}
    if "name" in changes:
        changes["name"] = changes["name"].strip()
    if changes:
        changes["updated_at"] = datetime.utcnow()
        await get_trees_collection().update_one({"tree_id": tree_id, "owner_id": current_user["id"]},
                                                {"$set": changes})
    t = await get_owned_tree(current_user, tree_id)
    n = await get_members_collection().count_documents({"user_id": current_user["id"], "tree_id": tree_id})
    return _out(t, n)


@router.delete("/{tree_id}")
async def delete_tree(tree_id: str, current_user: dict = Depends(get_current_user)):
    t = await get_owned_tree(current_user, tree_id)
    if t.get("is_default"):
        raise HTTPException(status_code=400, detail="Your main family tree cannot be deleted.")

    members = get_members_collection()
    ids = [m["_id"] async for m in members.find({"user_id": current_user["id"], "tree_id": tree_id}, {"_id": 1})]
    if ids:
        await members.delete_many({"_id": {"$in": ids}})
        # remove consent links that pointed at the deleted cards
        await get_database()["account_links"].delete_many(
            {"viewer_user_id": current_user["id"], "viewer_member_id": {"$in": [str(i) for i in ids]}})
    await get_trees_collection().delete_one({"tree_id": tree_id, "owner_id": current_user["id"]})
    return {"message": "Family tree deleted", "members_removed": len(ids)}
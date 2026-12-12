"""
routes/members.py
─────────────────
Family member CRUD endpoints:
  POST   /api/members/add          — Add new member
  GET    /api/members              — List all members
  GET    /api/members/{id}         — Get single member
  PUT    /api/members/{id}         — Update member
  DELETE /api/members/{id}         — Delete member
  POST   /api/members/link         — Link relationship
  GET    /api/members/search       — Search members
  GET    /api/members/birthdays    — Upcoming birthdays
"""

from fastapi import APIRouter, HTTPException, status, Depends, Query
from datetime import datetime, date
from bson import ObjectId
from typing import Optional

from models.schemas import (
    MemberCreate, MemberUpdate, MemberResponse,
    MemberListResponse, RelationshipCreate, SuccessResponse
)
from config.database import get_members_collection
from utils.auth import get_current_user
from utils.relations import gender_conflict, reverse_relation
from utils.self_member import ensure_self_member
from utils.tree_scope import ensure_default_tree, get_tree_context
from config.database import get_trees_collection

router = APIRouter(prefix="/api/members", tags=["Members"])


# ── Helper: serialize MongoDB member doc ──────────────────────
def serialize_member(m: dict) -> dict:
    m["id"] = str(m["_id"])
    del m["_id"]
    # Convert ObjectId references in relations to strings
    for rel in m.get("relations", []):
        if "member_id" in rel:
            rel["member_id"] = str(rel["member_id"])
    return m


def _mark_root(m: dict, ctx: dict) -> dict:
    """Display only: the root card of a NON-default tree is shown as the tree's 'self' card."""
    if not ctx["is_default"] and str(m.get("_id", m.get("id"))) == str(ctx["root"]["_id"]):
        m["is_self"] = True
    return m


# ── Helper: determine tree node role + color ──────────────────
def get_node_color(relations: list) -> dict:
    """Returns vis-network color based on relation type."""
    if not relations:
        return {"background": "#EDF7F2", "border": "#1A7A4C"}   # root — green
    rel = relations[0].get("relation_type", "")
    if rel in ["Son", "Daughter", "Grandson", "Granddaughter"]:
        return {"background": "#F0F9FF", "border": "#0369A1"}   # child — blue
    if rel in ["Father", "Mother", "Grandfather", "Grandmother"]:
        return {"background": "#EEF2FF", "border": "#4338CA"}   # parent — purple
    if rel == "Spouse":
        return {"background": "#FFFBEB", "border": "#D97706"}   # spouse — amber
    return {"background": "#F3F4F6", "border": "#6B7280"}       # other — gray


# ══════════════════════════════════════════════════════════════
# POST /api/members/add
# ══════════════════════════════════════════════════════════════
@router.post("/add", response_model=MemberResponse, status_code=201)
async def add_member(
    body: MemberCreate,
    tree_id: Optional[str] = Query(None, description="Which of your family trees (default: your main tree)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Adds a family member and links them into the tree.

    The logged-in user is the root (auto-created). If `related_to` is not sent,
    the new person is linked to the root ("you").

    Placement is decided by the tree layout:
        Father  → LEFT of the person        Mother → RIGHT of the person
        Spouse  → beside   Son/Daughter → below   Brother/Sister → beside the root

    Validation:
      • a relation is required (no floating members)
      • gender must match the relation (Father must be Male, Mother Female …)
      • a person can have only ONE father and ONE mother
      • you can only link to members of your own tree
    """
    members_col = get_members_collection()
    uid         = current_user["id"]
    ctx         = await get_tree_context(current_user, tree_id)     # ownership of the tree is checked here

    if body.relation is None:
        raise HTTPException(
            status_code=400,
            detail="Choose how this person is related to someone in your family tree."
        )

    problem = gender_conflict(body.relation.value, body.gender.value)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    # Who is the new person related to? default → the root (the user)
    if body.related_to:
        try:
            related_oid = ObjectId(body.related_to)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid 'related_to' member id")
        related = await members_col.find_one({"_id": related_oid, "user_id": uid, "tree_id": ctx["tree_id"]})
    else:
        related = ctx["root"]
        related_oid = related["_id"]

    if not related:
        raise HTTPException(status_code=404, detail="The member you are linking to was not found in your tree")

    # one father / one mother per person
    if body.relation.value in ("Father", "Mother") and body.gender.value in ("Male", "Female"):
        parent_ids = [r["member_id"] for r in related.get("relations", [])
                      if r.get("relation_type") in ("Son", "Daughter")]
        if parent_ids:
            async for p in members_col.find({"_id": {"$in": parent_ids}}):
                if p.get("gender") == body.gender.value:
                    role = "father" if body.gender.value == "Male" else "mother"
                    raise HTTPException(
                        status_code=409,
                        detail=f"{related['first_name']} already has a {role} in the tree "
                               f"({p['first_name']} {p['last_name']})."
                    )

    now = datetime.utcnow()
    member_doc = {
        "user_id":    uid,
        "tree_id":    ctx["tree_id"],
        "is_self":    False,
        "first_name": body.first_name,
        "last_name":  body.last_name,
        "gender":     body.gender.value,
        "dob":        body.dob,
        "mobile":     body.mobile,
        "email":      body.email,
        "occupation": body.occupation,
        "status":     body.status.value,
        "city":       body.city,
        "state":      body.state,
        "notes":      body.notes,
        "photo_url":  None,
        "relations":  [{
            "member_id":     related_oid,
            "relation_type": body.relation.value,      # "new person is <relation> of related"
        }],
        "created_at": now,
        "updated_at": now,
    }
    result = await members_col.insert_one(member_doc)

    # reverse entry on the related member (gender-aware: Mother is no longer stored as "Father")
    await members_col.update_one(
        {"_id": related_oid},
        {"$push": {"relations": {
            "member_id":     result.inserted_id,
            "relation_type": reverse_relation(body.relation.value, related.get("gender")),
        }}}
    )

    created = await members_col.find_one({"_id": result.inserted_id})
    return MemberResponse(**serialize_member(created))


# ══════════════════════════════════════════════════════════════
# GET /api/members
# ══════════════════════════════════════════════════════════════
@router.get("", response_model=MemberListResponse)
async def get_members(
    page:  int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    tree_id: Optional[str] = Query(None, description="Which of your family trees (default: your main tree)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Returns paginated list of all family members for this user.

    Query params:
        page  — page number (default 1)
        limit — members per page (default 20, max 100)

    Only returns members belonging to the logged-in user
    (filtered by user_id — each user sees only their family).
    """
    ctx         = await get_tree_context(current_user, tree_id)   # the user always exists as the root
    members_col = get_members_collection()
    skip        = (page - 1) * limit
    flt         = {"user_id": current_user["id"], "tree_id": ctx["tree_id"]}

    # Count total for pagination
    total = await members_col.count_documents(flt)

    # Fetch with pagination, root first, then by creation date
    cursor  = members_col.find(flt).sort([("is_self", -1), ("created_at", 1)]).skip(skip).limit(limit)

    members = []
    async for m in cursor:
        members.append(MemberResponse(**_mark_root(serialize_member(m), ctx)))

    return MemberListResponse(
        members=members,
        total=total,
        page=page,
        limit=limit,
    )


# ══════════════════════════════════════════════════════════════
# GET /api/members/{member_id}
# ══════════════════════════════════════════════════════════════
@router.get("/{member_id}", response_model=MemberResponse)
async def get_member(
    member_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Returns a single member by their MongoDB _id.

    Raises 404 if member not found.
    Raises 403 if member belongs to a different user.
    """
    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID format")

    member = await members_col.find_one({"_id": oid})

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    # Security check — user can only access their own members
    if member["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    out = serialize_member(member)
    root_of = await get_trees_collection().find_one({"tree_id": out.get("tree_id"), "root_member_id": out["id"]})
    if root_of:
        out["is_self"] = True                       # root card of a non-default tree
    return MemberResponse(**out)


# ══════════════════════════════════════════════════════════════
# PUT /api/members/{member_id}
# ══════════════════════════════════════════════════════════════
@router.put("/{member_id}", response_model=MemberResponse)
async def update_member(
    member_id: str,
    body: MemberUpdate,
    current_user: dict = Depends(get_current_user)
):
    """
    Updates a family member's details.

    Only updates fields that are provided (not None).
    Uses $set operator — other fields remain unchanged.

    Example: { "occupation": "Doctor" } only updates occupation.
    """
    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID")

    member = await members_col.find_one({"_id": oid})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    # Build update dict — only include non-None fields
    update_data = {
        k: v for k, v in body.model_dump().items() if v is not None
    }
    update_data["updated_at"] = datetime.utcnow()

    await members_col.update_one({"_id": oid}, {"$set": update_data})

    updated = await members_col.find_one({"_id": oid})
    return MemberResponse(**serialize_member(updated))


# ══════════════════════════════════════════════════════════════
# DELETE /api/members/{member_id}
# ══════════════════════════════════════════════════════════════
@router.delete("/{member_id}", response_model=SuccessResponse)
async def delete_member(
    member_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Deletes a member and removes all references to them
    from other members' relations arrays.

    Steps:
    1. Find and verify the member
    2. Delete the member document
    3. Pull this member's ID from all other members' relations
    """
    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid member ID")

    member = await members_col.find_one({"_id": oid})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Access denied")

    if member.get("is_self"):
        raise HTTPException(
            status_code=400,
            detail="You cannot delete yourself — you are the root of your family tree."
        )

    if await get_trees_collection().find_one({"tree_id": member.get("tree_id"), "root_member_id": str(oid)}):
        raise HTTPException(
            status_code=400,
            detail="This person is the root of the family tree. Delete the whole tree instead."
        )

    # Delete the member
    await members_col.delete_one({"_id": oid})

    # Remove all references to this member from other members of the SAME tree
    await members_col.update_many(
        {"user_id": current_user["id"], "tree_id": member.get("tree_id")},
        {"$pull": {"relations": {"member_id": oid}}}
    )

    return SuccessResponse(message=f"Member deleted successfully")


# ══════════════════════════════════════════════════════════════
# POST /api/members/link
# ══════════════════════════════════════════════════════════════
@router.post("/link", response_model=SuccessResponse)
async def link_relationship(
    body: RelationshipCreate,
    current_user: dict = Depends(get_current_user)
):
    """
    Creates a bidirectional relationship between two members.
    Used when user manually links members from the Relationships page.
    """
    members_col = get_members_collection()

    await ensure_default_tree(current_user)          # stamps tree_id on any older member
    from_id = ObjectId(body.from_member_id)
    to_id   = ObjectId(body.to_member_id)

    # Verify both members exist and belong to this user
    from_m = await members_col.find_one({"_id": from_id, "user_id": current_user["id"]})
    to_m   = await members_col.find_one({"_id": to_id,   "user_id": current_user["id"]})

    if not from_m or not to_m:
        raise HTTPException(status_code=404, detail="One or both members not found")
    if from_m.get("tree_id") != to_m.get("tree_id"):
        raise HTTPException(status_code=400, detail="Both people must be in the same family tree")

    problem = gender_conflict(body.relation_type.value, from_m.get("gender"))
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    # Add relation to from_member
    await members_col.update_one(
        {"_id": from_id},
        {"$push": {"relations": {
            "member_id":    to_id,
            "relation_type": body.relation_type.value,
        }}}
    )

    # Add reverse relation to to_member (gender-aware)
    reverse = reverse_relation(body.relation_type.value, to_m.get("gender"))
    await members_col.update_one(
        {"_id": to_id},
        {"$push": {"relations": {
            "member_id":    from_id,
            "relation_type": reverse,
        }}}
    )

    return SuccessResponse(message="Relationship linked successfully")


# ══════════════════════════════════════════════════════════════
# GET /api/members/search?query=rohit
# ══════════════════════════════════════════════════════════════
@router.get("/search/query", response_model=MemberListResponse)
async def search_members(
    q: str = Query(..., min_length=1),
    tree_id: Optional[str] = Query(None, description="Which of your family trees (default: your main tree)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Full-text search across member names, city, and occupation.
    Uses MongoDB regex search (case-insensitive).

    Example: GET /api/members/search/query?q=rohit
    Returns all members whose name/city/occupation contains "rohit"
    """
    members_col = get_members_collection()
    ctx         = await get_tree_context(current_user, tree_id)

    regex   = {"$regex": q, "$options": "i"}   # case-insensitive
    results = members_col.find({
        "user_id": current_user["id"],
        "tree_id": ctx["tree_id"],
        "$or": [
            {"first_name": regex},
            {"last_name":  regex},
            {"city":       regex},
            {"occupation": regex},
        ]
    })

    members = []
    async for m in results:
        members.append(MemberResponse(**_mark_root(serialize_member(m), ctx)))

    return MemberListResponse(members=members, total=len(members), page=1, limit=100)


# ══════════════════════════════════════════════════════════════
# GET /api/members/birthdays/upcoming
# ══════════════════════════════════════════════════════════════
@router.get("/birthdays/upcoming")
async def get_upcoming_birthdays(
    days: int = Query(30, ge=1, le=365),
    tree_id: Optional[str] = Query(None, description="Which of your family trees (default: your main tree)"),
    current_user: dict = Depends(get_current_user)
):
    """
    Returns members with birthdays in the next N days.

    Steps:
    1. Fetches all members for this user
    2. Parses each member's DOB
    3. Calculates days until next birthday
    4. Returns members whose birthday falls within N days
    5. Sorted by days remaining (nearest first)
    """
    members_col = get_members_collection()
    today       = date.today()
    results     = []

    ctx    = await get_tree_context(current_user, tree_id)
    cursor = members_col.find({"user_id": current_user["id"], "tree_id": ctx["tree_id"]})
    async for m in cursor:
        try:
            dob       = datetime.strptime(m["dob"], "%Y-%m-%d").date()
            next_bday = dob.replace(year=today.year)

            # If birthday already passed this year, use next year
            if next_bday < today:
                next_bday = dob.replace(year=today.year + 1)

            days_left = (next_bday - today).days

            if days_left <= days:
                results.append({
                    "id":         str(m["_id"]),
                    "name":       f"{m['first_name']} {m['last_name']}",
                    "dob":        m["dob"],
                    "days_left":  days_left,
                    "next_bday":  next_bday.strftime("%d %b %Y"),
                })
        except Exception:
            continue   # skip members with invalid DOB format

    results.sort(key=lambda x: x["days_left"])
    return {"birthdays": results, "total": len(results)}
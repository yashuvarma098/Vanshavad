
"""
routes/members.py

Family member CRUD endpoints:
  POST   /api/members/add
  GET    /api/members
  GET    /api/members/{member_id}
  PUT    /api/members/{member_id}
  DELETE /api/members/{member_id}
  POST   /api/members/link
  GET    /api/members/search/query
  GET    /api/members/birthdays/upcoming
"""

from fastapi import APIRouter, HTTPException, Depends, Query
from datetime import datetime, date
from bson import ObjectId
import re

from models.schemas import (
    MemberCreate,
    MemberUpdate,
    MemberResponse,
    MemberListResponse,
    RelationshipCreate,
    SuccessResponse,
)

from config.database import get_members_collection
from utils.auth import get_current_user
from utils.relations import gender_conflict, reverse_relation
from utils.self_member import ensure_self_member


router = APIRouter(prefix="/api/members", tags=["Members"])


# ============================================================
# HELPER FUNCTIONS
# ============================================================

def serialize_member(m: dict) -> dict:
    """Convert MongoDB ObjectIds into strings for API responses."""

    m["id"] = str(m["_id"])
    del m["_id"]

    for rel in m.get("relations", []):
        if "member_id" in rel:
            rel["member_id"] = str(rel["member_id"])

    return m


def get_node_color(relations: list) -> dict:
    """Returns vis-network color based on relationship type."""

    if not relations:
        return {
            "background": "#EDF7F2",
            "border": "#1A7A4C"
        }

    rel = relations[0].get("relation_type", "")

    if rel in ["Son", "Daughter", "Grandson", "Granddaughter"]:
        return {
            "background": "#F0F9FF",
            "border": "#0369A1"
        }

    if rel in ["Father", "Mother", "Grandfather", "Grandmother"]:
        return {
            "background": "#EEF2FF",
            "border": "#4338CA"
        }

    if rel == "Spouse":
        return {
            "background": "#FFFBEB",
            "border": "#D97706"
        }

    return {
        "background": "#F3F4F6",
        "border": "#6B7280"
    }


def has_relationship(member: dict, target_id: ObjectId, relation: str) -> bool:
    """Checks whether an exact relationship already exists."""

    return any(
        str(r.get("member_id")) == str(target_id)
        and r.get("relation_type") == relation
        for r in member.get("relations", [])
    )


async def validate_parent_slot(
    members_col,
    child: dict,
    new_parent_gender: str,
    new_parent_role: str = None,
):
    """
    Ensures a child does not receive two fathers or two mothers.

    A member's relation entry:
        Son/Daughter -> existing parent
    """

    parent_ids = [
        r["member_id"]
        for r in child.get("relations", [])
        if r.get("relation_type") in ("Son", "Daughter")
        and r.get("member_id")
    ]

    if not parent_ids:
        return

    async for parent in members_col.find({
        "_id": {"$in": parent_ids},
        "user_id": child.get("user_id"),
    }):
        stored_role = next(
            (
                rel.get("relation_type")
                for rel in parent.get("relations", [])
                if str(rel.get("member_id")) == str(child["_id"])
                and rel.get("relation_type") in ("Father", "Mother")
            ),
            None,
        )
        if (
            (new_parent_role and stored_role == new_parent_role)
            or parent.get("gender") == new_parent_gender
        ):
            role = (new_parent_role or (
                "Father" if new_parent_gender == "Male" else "Mother"
            )).lower()

            raise HTTPException(
                status_code=409,
                detail=(
                    f"{child['first_name']} already has a {role} "
                    f"in the family tree "
                    f"({parent.get('first_name', '')} "
                    f"{parent.get('last_name', '')})."
                )
            )


# ============================================================
# POST /api/members/add
# ============================================================

@router.post("/add", response_model=MemberResponse, status_code=201)
async def add_member(
    body: MemberCreate,
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()
    uid = current_user["id"]

    # Relationship is compulsory
    if body.relation is None:
        raise HTTPException(
            status_code=400,
            detail="Please select how this person is related to your family."
        )

    relation = body.relation.value
    gender = body.gender.value

    # Validate gender
    problem = gender_conflict(relation, gender)

    if problem:
        raise HTTPException(status_code=400, detail=problem)

    # Find the member to whom the new person is related
    if body.related_to:

        try:
            related_oid = ObjectId(body.related_to)

        except Exception:
            raise HTTPException(
                status_code=400,
                detail="Invalid related_to member ID."
            )

        related = await members_col.find_one({
            "_id": related_oid,
            "user_id": uid
        })

    else:
        related = await ensure_self_member(current_user)

        if not related:
            raise HTTPException(
                status_code=500,
                detail="Unable to initialize your family tree."
            )

        related_oid = related["_id"]

    if not related:
        raise HTTPException(
            status_code=404,
            detail="The selected family member was not found."
        )

    # Prevent a second father or mother
    if relation in ("Father", "Mother"):
        await validate_parent_slot(
            members_col,
            related,
            gender,
            relation,
        )

    now = datetime.utcnow()

    # Create new member
    member_doc = {
        "user_id": uid,
        "is_self": False,
        "first_name": body.first_name,
        "last_name": body.last_name,
        "gender": gender,
        "dob": body.dob,
        "mobile": body.mobile,
        "email": body.email,
        "occupation": body.occupation,
        "status": body.status.value,
        "city": body.city,
        "state": body.state,
        "notes": body.notes,
        "photo_url": None,

        "relations": [{
            "member_id": related_oid,
            "relation_type": relation
        }],

        "created_at": now,
        "updated_at": now
    }

    result = await members_col.insert_one(member_doc)

    # Add reverse relationship to existing member
    reverse = reverse_relation(
        relation,
        related.get("gender")
    )

    await members_col.update_one(
        {
            "_id": related_oid,
            "user_id": uid
        },
        {
            "$addToSet": {
                "relations": {
                    "member_id": result.inserted_id,
                    "relation_type": reverse
                }
            },
            "$set": {
                "updated_at": now
            }
        }
    )

    created = await members_col.find_one({
        "_id": result.inserted_id
    })

    return MemberResponse(**serialize_member(created))


# ============================================================
# GET /api/members
# ============================================================

@router.get("", response_model=MemberListResponse)
async def get_members(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    current_user: dict = Depends(get_current_user)
):

    await ensure_self_member(current_user)

    members_col = get_members_collection()

    skip = (page - 1) * limit

    total = await members_col.count_documents({
        "user_id": current_user["id"]
    })

    cursor = members_col.find({
        "user_id": current_user["id"]
    }).sort([
        ("is_self", -1),
        ("created_at", 1)
    ]).skip(skip).limit(limit)

    members = []

    async for member in cursor:
        members.append(
            MemberResponse(**serialize_member(member))
        )

    return MemberListResponse(
        members=members,
        total=total,
        page=page,
        limit=limit
    )


# ============================================================
# GET /api/members/{member_id}
# ============================================================

@router.get("/{member_id}", response_model=MemberResponse)
async def get_member(
    member_id: str,
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid member ID format."
        )

    member = await members_col.find_one({
        "_id": oid
    })

    if not member:
        raise HTTPException(
            status_code=404,
            detail="Member not found."
        )

    if member.get("user_id") != current_user["id"]:
        raise HTTPException(
            status_code=403,
            detail="Access denied."
        )

    return MemberResponse(**serialize_member(member))


# ============================================================
# PUT /api/members/{member_id}
# ============================================================

@router.put("/{member_id}", response_model=MemberResponse)
async def update_member(
    member_id: str,
    body: MemberUpdate,
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid member ID."
        )

    member = await members_col.find_one({
        "_id": oid
    })

    if not member:
        raise HTTPException(
            status_code=404,
            detail="Member not found."
        )

    if member.get("user_id") != current_user["id"]:
        raise HTTPException(
            status_code=403,
            detail="Access denied."
        )

    update_data = {
        key: value
        for key, value in body.model_dump().items()
        if value is not None
    }

    # Validate gender changes against existing relationships
    new_gender = update_data.get("gender")

    if new_gender is not None:

        if hasattr(new_gender, "value"):
            new_gender = new_gender.value

        # Relationships stored on this member
        for rel in member.get("relations", []):

            problem = gender_conflict(
                rel.get("relation_type", ""),
                new_gender
            )

            if problem:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Gender cannot be changed because it conflicts "
                        "with an existing family relationship. "
                        + problem
                    )
                )

        # Relationships stored by other members that point to this member
        cursor = members_col.find({
            "user_id": current_user["id"],
            "relations.member_id": oid
        })

        async for other in cursor:

            for rel in other.get("relations", []):

                if str(rel.get("member_id")) != str(oid):
                    continue

                reverse = reverse_relation(
                    rel.get("relation_type", ""),
                    new_gender
                )

                problem = gender_conflict(
                    reverse,
                    new_gender
                )

                if problem:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            "Gender cannot be changed because it "
                            "conflicts with an existing reverse "
                            "relationship. " + problem
                        )
                    )

    update_data["updated_at"] = datetime.utcnow()

    await members_col.update_one(
        {
            "_id": oid,
            "user_id": current_user["id"]
        },
        {
            "$set": update_data
        }
    )

    updated = await members_col.find_one({
        "_id": oid
    })

    return MemberResponse(**serialize_member(updated))


# ============================================================
# DELETE /api/members/{member_id}
# ============================================================

@router.delete("/{member_id}", response_model=SuccessResponse)
async def delete_member(
    member_id: str,
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()

    try:
        oid = ObjectId(member_id)

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid member ID."
        )

    member = await members_col.find_one({
        "_id": oid
    })

    if not member:
        raise HTTPException(
            status_code=404,
            detail="Member not found."
        )

    if member.get("user_id") != current_user["id"]:
        raise HTTPException(
            status_code=403,
            detail="Access denied."
        )

    if member.get("is_self"):
        raise HTTPException(
            status_code=400,
            detail="You cannot delete yourself, the root of your family tree."
        )

    # Delete member
    await members_col.delete_one({
        "_id": oid,
        "user_id": current_user["id"]
    })

    # Remove all references to deleted member
    await members_col.update_many(
        {
            "user_id": current_user["id"]
        },
        {
            "$pull": {
                "relations": {
                    "member_id": oid
                }
            }
        }
    )

    return SuccessResponse(
        message="Member deleted successfully."
    )


# ============================================================
# POST /api/members/link
# ============================================================

@router.post("/link", response_model=SuccessResponse)
async def link_relationship(
    body: RelationshipCreate,
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()
    uid = current_user["id"]

    # Validate IDs
    try:
        from_id = ObjectId(body.from_member_id)
        to_id = ObjectId(body.to_member_id)

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid member ID format."
        )

    # Prevent self-relationship
    if from_id == to_id:
        raise HTTPException(
            status_code=400,
            detail="A member cannot be linked to themselves."
        )

    # Find both members
    from_m = await members_col.find_one({
        "_id": from_id,
        "user_id": uid
    })

    to_m = await members_col.find_one({
        "_id": to_id,
        "user_id": uid
    })

    if not from_m or not to_m:
        raise HTTPException(
            status_code=404,
            detail="One or both members were not found in your family tree."
        )

    relation = body.relation_type.value

    # Validate gender of the member described by the relationship
    problem = gender_conflict(
        relation,
        from_m.get("gender")
    )

    if problem:
        raise HTTPException(
            status_code=400,
            detail=problem
        )

    # Determine reverse relationship
    reverse = reverse_relation(
        relation,
        to_m.get("gender")
    )

    # Validate the reverse relationship too
    problem = gender_conflict(
        reverse,
        to_m.get("gender")
    )

    if problem:
        raise HTTPException(
            status_code=400,
            detail=problem
        )

    # Check whether either side already exists
    forward_exists = has_relationship(
        from_m,
        to_id,
        relation
    )

    reverse_exists = has_relationship(
        to_m,
        from_id,
        reverse
    )

    if forward_exists and reverse_exists:
        raise HTTPException(
            status_code=409,
            detail="This relationship already exists."
        )

    # Check the child, not whichever side happens to be the "to" member.
    # This applies whether the request says "A is Father of B" or
    # "B is Son of A".
    if not forward_exists and not reverse_exists:
        if relation in ("Father", "Mother"):
            child, parent, parent_role = to_m, from_m, relation
        elif relation in ("Son", "Daughter"):
            child, parent, parent_role = from_m, to_m, reverse
        else:
            child = parent = parent_role = None

        if parent_role in ("Father", "Mother"):
            await validate_parent_slot(
                members_col,
                child,
                parent.get("gender"),
                parent_role,
            )

    now = datetime.utcnow()

    # Add missing forward relationship
    if not forward_exists:
        await members_col.update_one(
            {
                "_id": from_id,
                "user_id": uid
            },
            {
                "$addToSet": {
                    "relations": {
                        "member_id": to_id,
                        "relation_type": relation
                    }
                },
                "$set": {
                    "updated_at": now
                }
            }
        )

    # Add missing reverse relationship
    if not reverse_exists:
        await members_col.update_one(
            {
                "_id": to_id,
                "user_id": uid
            },
            {
                "$addToSet": {
                    "relations": {
                        "member_id": from_id,
                        "relation_type": reverse
                    }
                },
                "$set": {
                    "updated_at": now
                }
            }
        )

    return SuccessResponse(
        message="Relationship linked successfully."
    )


# ============================================================
# GET /api/members/search/query
# ============================================================

@router.get("/search/query", response_model=MemberListResponse)
async def search_members(
    q: str = Query(..., min_length=1, max_length=100),
    current_user: dict = Depends(get_current_user)
):

    terms = [re.escape(term) for term in q.split() if term]
    if not terms:
        raise HTTPException(status_code=422, detail="Enter at least one search character.")

    members_col = get_members_collection()
    searchable_fields = (
        "first_name", "last_name", "city", "state",
        "occupation", "mobile", "email",
    )
    filters = [
        {
            "$or": [
                {field: {"$regex": term, "$options": "i"}}
                for field in searchable_fields
            ]
        }
        for term in terms
    ]
    results = members_col.find({
        "user_id": current_user["id"],
        "$and": filters,
    }).sort([("is_self", -1), ("created_at", 1)]).limit(100)

    members = []

    async for member in results:
        members.append(
            MemberResponse(**serialize_member(member))
        )

    return MemberListResponse(
        members=members,
        total=len(members),
        page=1,
        limit=100
    )


# ============================================================
# GET /api/members/birthdays/upcoming
# ============================================================

@router.get("/birthdays/upcoming")
async def get_upcoming_birthdays(
    days: int = Query(30, ge=1, le=365),
    current_user: dict = Depends(get_current_user)
):

    members_col = get_members_collection()

    today = date.today()
    results = []

    cursor = members_col.find({
        "user_id": current_user["id"]
    })

    async for member in cursor:

        try:
            dob = datetime.strptime(
                member["dob"],
                "%Y-%m-%d"
            ).date()

            # Handle February 29 in non-leap years
            try:
                next_bday = dob.replace(year=today.year)

            except ValueError:
                next_bday = date(today.year, 2, 28)

            # If birthday already passed, use next year
            if next_bday < today:

                try:
                    next_bday = dob.replace(
                        year=today.year + 1
                    )

                except ValueError:
                    next_bday = date(
                        today.year + 1,
                        2,
                        28
                    )

            days_left = (next_bday - today).days

            if days_left <= days:

                results.append({
                    "id": str(member["_id"]),
                    "name": (
                        f"{member['first_name']} "
                        f"{member['last_name']}"
                    ),
                    "dob": member["dob"],
                    "days_left": days_left,
                    "next_bday": next_bday.strftime("%d %b %Y")
                })

        except (ValueError, TypeError, KeyError):
            continue

    results.sort(
        key=lambda item: item["days_left"]
    )

    return {
        "birthdays": results,
        "total": len(results)
    }

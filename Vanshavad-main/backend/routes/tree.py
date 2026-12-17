"""
routes/tree.py   (UPDATED)
──────────────────────────
  GET  /api/tree                          main family tree (root = the logged-in user)
  GET  /api/tree/member/{member_id}       tree of the clicked member (maps the card to a registered account)
  GET  /api/tree/account/{user_id}        NEW: a registered account's actual tree, fetched by its unique user id
  POST /api/tree/links/request            NEW: ask a registered account to share its tree
  GET  /api/tree/links/incoming           NEW: requests addressed to ME (and who I currently share with)
  POST /api/tree/links/{id}/decide        NEW: allow / decline / stop sharing
  GET  /api/tree/stats                    dashboard statistics

HOW CLICKING "PRIYA" WORKS
    1. the clicked card is Priya's record inside Ram Kumar's tree
    2. utils/account_access.resolve_account maps it to Priya's REGISTERED ACCOUNT → her user id
    3. if Priya has consented → her tree is loaded by that user id  (members.user_id == her id)
    4. if not → only the relationships stored in Ram Kumar's tree are shown, WITH the reason
    Ram Kumar stays highlighted as ROOT in every tree.  Nothing is ever written to a tree.
"""

from datetime import datetime
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from config.database import get_members_collection, get_users_collection
from utils.account_access import (
    authorized_for_account, is_mobile, links_collection, listed_in_account,
    resolve_account, user_by_id,
)
from utils.auth import get_current_user
from utils.family_scope import family_ids
from utils.self_member import ensure_self_member
from utils.tree_layout import compute_layout

router = APIRouter(prefix="/api/tree", tags=["Family Tree"])

# node colours: (background, border)
COLORS = {
    "self":       ("#EDF7F2", "#1A7A4C"),   # you / root  — green
    "paternal":   ("#EEF2FF", "#4338CA"),   # father's side — indigo
    "maternal":   ("#FDF2F8", "#BE185D"),   # mother's side — rose
    "spouse":     ("#FFFBEB", "#D97706"),   # spouse — amber
    "descendant": ("#F0F9FF", "#0369A1"),   # children / grandchildren — sky
    "sibling":    ("#F0FDF4", "#15803D"),
    "other":      ("#F3F4F6", "#6B7280"),
}


async def _load_members(user_id: str):
    """Every member of ONE account (members.user_id == that account's unique user id)."""
    cursor = get_members_collection().find({"user_id": user_id}).sort("created_at", 1)
    members = []
    async for m in cursor:
        members.append({
            "id":         str(m["_id"]),
            "gender":     m.get("gender"),
            "is_self":    bool(m.get("is_self")),          # True only for that account's own root record
            "first_name": m.get("first_name", ""),
            "last_name":  m.get("last_name", ""),
            "occupation": m.get("occupation") or "",
            "photo_url":  m.get("photo_url"),
            "mobile":     m.get("mobile"),
            "status":     m.get("status"),
            "city":       m.get("city"),
            "state":      m.get("state"),
            "relations": [
                {"member_id": str(r.get("member_id")), "relation_type": r.get("relation_type")}
                for r in (m.get("relations") or [])
            ],
        })
    return members


def _serialize(members, layout):
    """Turns members + the computed layout into the nodes / edges the frontend draws."""
    nodes = []
    for m in members:
        p = layout["nodes"][m["id"]]
        bg, border = COLORS.get(p["branch"], COLORS["other"])
        label = f"{m['first_name']}\n{m['last_name']}".strip()
        if m["is_self"]:
            label = "★ " + label
        nodes.append({
            "id":              m["id"],
            "label":           label,
            "x":               p["x"],
            "y":               p["y"],
            "level":           p["level"],
            "branch":          p["branch"],
            "is_self":         m["is_self"],
            "relation":        p["relation"],
            "first_name":      m["first_name"],
            "last_name":       m["last_name"],
            "gender":          m["gender"],
            "occupation":      m["occupation"],
            "photo_url":       m["photo_url"],
            "color":           {"background": bg, "border": border},
            "borderWidth":     4 if m["is_self"] else 2,
            "font":            {"color": "#1F2937", "size": 13 if m["is_self"] else 12, "face": "Segoe UI"},
            "shape":           "ellipse",
            "widthConstraint": 80,
            "title": f"{m['first_name']} {m['last_name']}"
                     + (" (You — root)" if m["is_self"] else "")
                     + (f" · {m['occupation']}" if m["occupation"] else ""),
        })

    edges = []
    for e in layout["edges"]:
        base = {"from": e["from"], "to": e["to"], "kind": e["kind"], "label": e.get("label"),
                "arrows": {"to": {"enabled": False}}}
        if e["kind"] == "parent":
            base.update({"color": {"color": "#9CA3AF"}, "width": 1.6,
                         "smooth": {"type": "cubicBezier", "forceDirection": "vertical", "roundness": 0.5}})
        elif e["kind"] == "spouse":
            base.update({"color": {"color": "#D97706"}, "width": 2, "dashes": True, "smooth": False,
                         "label": "Spouse", "font": {"size": 9, "color": "#B45309", "align": "top"}})
        elif e["kind"] == "sibling":
            base.update({"color": {"color": "#86EFAC"}, "width": 1.4, "dashes": True, "smooth": False})
        else:
            base.update({"color": {"color": "#D1D5DB"}, "width": 1,
                         "smooth": {"type": "curvedCW", "roundness": 0.2},
                         "label": e.get("label") or "", "font": {"size": 9, "color": "#9CA3AF"}})
        edges.append(base)
    return nodes, edges


def _full_name(doc) -> str:
    return f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip()


async def _tree_payload(current_user, owner_id, center_id, *, whole_account, foreign, source, center_label,
                        link_status=None, notice=None, highlight_member_id=None, account_user_id=None):
    """Builds the nodes / edges of ONE account's tree, centred on `center_id`."""
    members = await _load_members(owner_id)
    ids = {m["id"] for m in members}
    if not members or center_id not in ids:
        raise HTTPException(status_code=404, detail="Member not found in your family tree")

    keep = ids if whole_account else set(family_ids(center_id, members))
    subset = [m for m in members if m["id"] in keep]

    # the person highlighted with the ROOT badge is the LOGGED-IN USER wherever he or she appears
    if foreign:
        wanted = highlight_member_id if highlight_member_id in keep else None
        viewer_mobile = current_user.get("mobile")
        marked, display = False, []
        for m in subset:
            if wanted:
                hit = (not marked) and m["id"] == wanted
            else:
                hit = (not marked) and is_mobile(viewer_mobile) and m.get("mobile") == viewer_mobile
            marked = marked or hit
            display.append({**m, "is_self": hit})
    else:
        display = [dict(m) for m in subset]               # the real is_self flag of the viewer's own account

    layout = compute_layout([{**m, "is_self": m["id"] == center_id} for m in subset])
    nodes, edges = _serialize(display, layout)
    for n, m in zip(nodes, display):
        n["label"] = ("★ " if m["is_self"] else "") + f"{m['first_name']}\n{m['last_name']}".strip()
        n["borderWidth"] = 4 if m["is_self"] else 2
        if foreign:                                        # someone else's account: names only, no contact details
            n["profile"] = {"first_name": m["first_name"], "last_name": m["last_name"], "gender": m["gender"],
                            "occupation": m["occupation"], "status": m["status"],
                            "city": m["city"], "state": m["state"]}

    main_root = await get_members_collection().find_one({"user_id": current_user["id"], "is_self": True})
    return {
        "root_id":         center_id,                      # centre of THIS view
        "main_root_id":    str(main_root["_id"]) if main_root else None,
        "source":          source,                         # own_account | linked_account
        "account_user_id": account_user_id,                # the unique user id the tree was fetched by
        "link_status":     link_status,
        "center_label":    center_label,
        "notice":          notice,
        "nodes":           nodes,
        "edges":           edges,
        "generations":     layout["generations"],
        "total_members":   len(subset),
        "has_relations":   len(subset) > 1,
    }


def _center_of(members):
    return next((m["id"] for m in members if m["is_self"]), members[0]["id"] if members else None)


def _notice(status, member):
    first = member.get("first_name", "this person")
    return {
        "not_acknowledged": f"{first} has a registered account. Send a request below to view their own family "
                            "tree — they must allow it first. Until then only the relationships stored in your "
                            "own tree are shown.",
        "pending":          f"You asked {first} to share their family tree. It will open here as soon as they allow it. "
                            "Until then only the relationships stored in your own tree are shown.",
        "declined":         f"{first} has not allowed access to their family tree, so only the relationships stored "
                            "in your own tree are shown.",
        "no_mobile":        f"To open {first}'s own family tree, link their registered account below. "
                            "Until then only the relationships stored in your own tree are shown.",
        "no_account":       f"Nobody is registered with the mobile number saved for {first}. Link their registered "
                            "account below once they have registered.",
    }.get(status)


# ══════════════════════════════════════════════════════════════
# MAIN TREE
# ══════════════════════════════════════════════════════════════
@router.get("")
async def get_family_tree(current_user: dict = Depends(get_current_user)):
    """The MAIN tree. The logged-in user is always its root (created automatically if missing)."""
    await ensure_self_member(current_user)
    members = await _load_members(current_user["id"])
    layout = compute_layout(members)
    nodes, edges = _serialize(members, layout)
    return {
        "root_id":       layout["root_id"],
        "nodes":         nodes,
        "edges":         edges,
        "generations":   layout["generations"],
        "total_members": len(members),
    }


# ══════════════════════════════════════════════════════════════
# CLICKED MEMBER
# ══════════════════════════════════════════════════════════════
@router.get("/member/{member_id}")
async def get_member_family_tree(member_id: str, current_user: dict = Depends(get_current_user)):
    """
    The tree of the member with this id.  Read-only.

      • member of ANOTHER account → readable only if that account consented (else a plain 404)
      • member of MY account with a registered, consenting account → THAT account's tree,
        fetched by its unique user id
      • anything else → only the relationships stored for the member, plus the reason why
        no separate account tree is shown
    """
    if not ObjectId.is_valid(member_id):
        raise HTTPException(status_code=400, detail="Invalid member id")
    viewer_id = current_user["id"]
    doc = await get_members_collection().find_one({"_id": ObjectId(member_id)})
    not_found = HTTPException(status_code=404, detail="Member not found in your family tree")
    if not doc:
        raise not_found
    owner_id = doc["user_id"]
    foreign = owner_id != viewer_id
    if foreign and not await authorized_for_account(current_user, owner_id):
        raise not_found
    await ensure_self_member(current_user)

    link_status, notice = None, None
    if not foreign and not doc.get("is_self"):
        link_status, target, link = await resolve_account(current_user, doc)
        if link_status == "linked":
            target_id = str(target["_id"])
            members = await _load_members(target_id)
            if members:
                return await _tree_payload(
                    current_user, target_id, _center_of(members), whole_account=True, foreign=True,
                    source="linked_account", center_label="Tree owner", link_status="linked",
                    highlight_member_id=(link or {}).get("target_member_id"), account_user_id=target_id)
            link_status = "no_account"
        notice = _notice(link_status, doc)

    return await _tree_payload(
        current_user, owner_id, member_id,
        whole_account=bool(doc.get("is_self")) and not foreign, foreign=foreign,
        source="own_account", center_label="Selected member",
        link_status=link_status, notice=notice)


# ══════════════════════════════════════════════════════════════
# A REGISTERED ACCOUNT, BY ITS UNIQUE USER ID
# ══════════════════════════════════════════════════════════════
@router.get("/account/{user_id}")
async def get_account_tree(user_id: str, current_user: dict = Depends(get_current_user)):
    """
    The actual tree of the account with this unique user id (users._id).
    Allowed for the owner, for an account that APPROVED the viewer, or one that already lists the viewer.
    """
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=400, detail="Invalid user id")
    await ensure_self_member(current_user)
    target = await user_by_id(user_id)
    if not target or not await authorized_for_account(current_user, user_id):
        raise HTTPException(status_code=404, detail="Account not found or not shared with you")
    members = await _load_members(user_id)
    link = await links_collection().find_one(
        {"viewer_user_id": current_user["id"], "target_user_id": user_id, "status": "approved"})
    mine = user_id == current_user["id"]
    return await _tree_payload(
        current_user, user_id, _center_of(members), whole_account=True, foreign=not mine,
        source="own_account" if mine else "linked_account", center_label="Tree owner",
        link_status=None if mine else "linked",
        highlight_member_id=(link or {}).get("target_member_id"), account_user_id=user_id)


# ══════════════════════════════════════════════════════════════
# LINK REQUESTS  (consent)
# ══════════════════════════════════════════════════════════════
class LinkRequestBody(BaseModel):
    member_id: str
    mobile: Optional[str] = None


class DecisionBody(BaseModel):
    action: Literal["allow", "decline", "revoke"]
    member_id: Optional[str] = None


@router.post("/links/request")
async def request_link(body: LinkRequestBody, current_user: dict = Depends(get_current_user)):
    """
    Ask the registered account behind one of MY members to share its tree.
    The account is found by its mobile number (the one saved on the record, or the one typed here);
    the link itself stores that account's unique user id.
    """
    if not ObjectId.is_valid(body.member_id):
        raise HTTPException(status_code=400, detail="Invalid member id")
    doc = await get_members_collection().find_one({"_id": ObjectId(body.member_id), "user_id": current_user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Member not found in your family tree")
    if doc.get("is_self"):
        raise HTTPException(status_code=400, detail="That is you — your tree is already the main tree")

    mobile = body.mobile or doc.get("mobile")
    if not is_mobile(mobile):
        raise HTTPException(status_code=400, detail="Enter the person's 10-digit registered mobile number")
    if mobile == current_user.get("mobile"):
        raise HTTPException(status_code=400, detail="That is your own mobile number")
    target = await get_users_collection().find_one({"mobile": mobile, "is_verified": True})
    if not target:
        raise HTTPException(status_code=404, detail="No registered account uses this mobile number")
    target_id = str(target["_id"])

    links = links_collection()
    now = datetime.utcnow()
    approved_before = await links.find_one(
        {"viewer_user_id": current_user["id"], "target_user_id": target_id, "status": "approved"})
    listed = await listed_in_account(current_user, target_id)
    status = "approved" if (approved_before or listed) else "pending"
    fields = {
        "target_user_id": target_id, "status": status, "decided_at": now if status == "approved" else None,
        "target_member_id": (approved_before or {}).get("target_member_id") or (str(listed["_id"]) if listed else None),
    }
    await links.update_one(
        {"viewer_user_id": current_user["id"], "viewer_member_id": body.member_id},
        {"$set": fields, "$setOnInsert": {"created_at": now}},
        upsert=True)
    return {"status": status, "account_user_id": target_id if status == "approved" else None}


@router.get("/links/incoming")
async def incoming_links(current_user: dict = Depends(get_current_user)):
    """Requests addressed to ME, plus who I already share my tree with."""
    await ensure_self_member(current_user)
    mine = await _load_members(current_user["id"])
    out = []
    async for link in links_collection().find({"target_user_id": current_user["id"]}).sort("created_at", -1):
        requester = await user_by_id(link["viewer_user_id"])
        if not requester:
            continue
        listed_as = None
        try:
            rec = await get_members_collection().find_one({"_id": ObjectId(link["viewer_member_id"])})
            listed_as = _full_name(rec) if rec else None
        except Exception:
            pass
        suggested = next((m["id"] for m in mine if m.get("mobile") and m["mobile"] == requester.get("mobile")), None)
        out.append({
            "link_id": str(link["_id"]), "status": link["status"],
            "requester_name": requester.get("full_name") or "A family member",
            "requester_hint": "••••••" + (requester.get("mobile") or "")[-4:],
            "listed_as": listed_as,
            "target_member_id": link.get("target_member_id") or suggested,
        })
    return {"requests": out, "my_members": [{"id": m["id"], "name": _full_name(m), "is_self": m["is_self"]} for m in mine]}


@router.post("/links/{link_id}/decide")
async def decide_link(link_id: str, body: DecisionBody, current_user: dict = Depends(get_current_user)):
    """Only the account the request is ADDRESSED TO can allow, decline or stop sharing."""
    if not ObjectId.is_valid(link_id):
        raise HTTPException(status_code=400, detail="Invalid link id")
    links = links_collection()
    link = await links.find_one({"_id": ObjectId(link_id), "target_user_id": current_user["id"]})
    if not link:
        raise HTTPException(status_code=404, detail="Request not found")

    update = {"decided_at": datetime.utcnow()}
    if body.action == "allow":
        member_id = body.member_id
        if member_id:
            if not ObjectId.is_valid(member_id) or not await get_members_collection().find_one(
                    {"_id": ObjectId(member_id), "user_id": current_user["id"]}):
                raise HTTPException(status_code=400, detail="That member is not in your tree")
        update.update({"status": "approved", "target_member_id": member_id})
    else:
        update["status"] = "declined" if body.action == "decline" else "revoked"

    # one decision covers every card the requester linked to this account
    await links.update_many(
        {"viewer_user_id": link["viewer_user_id"], "target_user_id": current_user["id"]}, {"$set": update})
    return {"status": update["status"]}


# ══════════════════════════════════════════════════════════════
# STATS
# ══════════════════════════════════════════════════════════════
def _gen_label(level: int) -> str:
    labels = {
        -3: "Great-Grandparents",
        -2: "Grandparents",
        -1: "Parents",
        0:  "Your Generation",
        1:  "Children",
        2:  "Grandchildren",
        3:  "Great-Grandchildren",
    }
    return labels.get(level, f"Ancestor (L{abs(level)})" if level < 0 else f"Descendant (L{level})")


@router.get("/stats")
async def get_tree_stats(current_user: dict = Depends(get_current_user)):
    """Dashboard statistics & analytics computed from the user's real family tree."""
    await ensure_self_member(current_user)
    members_col = get_members_collection()
    uid = current_user["id"]

    raw_docs = []
    async for doc in members_col.find({"user_id": uid}).sort("created_at", 1):
        raw_docs.append(doc)

    total = len(raw_docs)
    total_rels = sum(len(d.get("relations") or []) for d in raw_docs) // 2

    with_dob_docs = [d for d in raw_docs if d.get("dob")]
    oldest = min(with_dob_docs, key=lambda d: d["dob"]) if with_dob_docs else None
    youngest = max(with_dob_docs, key=lambda d: d["dob"]) if with_dob_docs else None

    members_for_layout = await _load_members(uid)
    layout = compute_layout(members_for_layout)

    # Gender & marital breakdowns
    gender_counts = {"Male": 0, "Female": 0, "Other": 0}
    marital_counts = {"Married": 0, "Unmarried": 0, "Widowed": 0, "Divorced": 0}

    with_photo = 0
    with_location = 0
    with_occupation = 0
    with_relations = 0

    for d in raw_docs:
        g = d.get("gender") or "Other"
        gender_counts[g] = gender_counts.get(g, 0) + 1

        st = d.get("status") or "Unmarried"
        marital_counts[st] = marital_counts.get(st, 0) + 1

        if d.get("photo_url"):
            with_photo += 1
        if d.get("city") or d.get("state"):
            with_location += 1
        if d.get("occupation"):
            with_occupation += 1
        if len(d.get("relations") or []) > 0 or d.get("is_self"):
            with_relations += 1

    # Generation breakdown from layout levels
    gen_map = {}
    for mid, node_info in (layout.get("nodes") or {}).items():
        lvl = int(node_info.get("level", 0))
        gen_map[lvl] = gen_map.get(lvl, 0) + 1

    generation_breakdown = [
        {"level": lvl, "label": _gen_label(lvl), "count": gen_map[lvl]}
        for lvl in sorted(gen_map.keys())
    ]

    # Completion metrics (average of 5 profile dimensions across members)
    with_dob = len(with_dob_docs)
    if total > 0:
        dims = [with_dob, with_photo, with_location, with_occupation, with_relations]
        overall_pct = round(sum(dims) / (total * len(dims)) * 100)
    else:
        overall_pct = 0

    # Recent activity feed (sorted by updated_at / created_at descending)
    def _activity_ts(doc):
        return doc.get("updated_at") or doc.get("created_at") or datetime.min

    recent_docs = sorted(raw_docs, key=_activity_ts, reverse=True)[:6]
    recent_activity = []
    for d in recent_docs:
        mid = str(d["_id"])
        created = d.get("created_at")
        updated = d.get("updated_at")
        is_updated = bool(created and updated and (updated - created).total_seconds() > 10)
        if d.get("is_self"):
            action = "Root profile initialized" if not is_updated else "Root profile updated"
        else:
            action = "Profile updated" if is_updated else "Added to family tree"

        node_rel = (layout.get("nodes") or {}).get(mid, {}).get("relation")
        ts = _activity_ts(d)
        recent_activity.append({
            "id":        mid,
            "name":      _full_name(d) or "Member",
            "is_self":   bool(d.get("is_self")),
            "relation":  node_rel or ("You" if d.get("is_self") else "Member"),
            "action":    action,
            "timestamp": ts.isoformat() if ts != datetime.min else None,
        })

    pending_links = await links_collection().count_documents({
        "target_user_id": uid,
        "status": "pending",
    })

    return {
        "total_members":         total,
        "total_relations":       total_rels,
        "generations":           layout["generations"],
        "oldest_member":         _full_name(oldest) if oldest else None,
        "youngest_member":       _full_name(youngest) if youngest else None,
        "gender_breakdown":      gender_counts,
        "marital_breakdown":     marital_counts,
        "generation_breakdown":  generation_breakdown,
        "completion": {
            "overall_pct":     overall_pct,
            "with_dob":        with_dob,
            "with_photo":      with_photo,
            "with_location":   with_location,
            "with_occupation": with_occupation,
            "with_relations":  with_relations,
            "total":           total,
        },
        "recent_activity":       recent_activity,
        "pending_link_requests": pending_links,
    }
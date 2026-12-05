"""
routes/tree.py   (UPDATED)
──────────────────────────
  GET /api/tree                     — the user's MAIN family tree (root = the logged-in user)
  GET /api/tree/member/{member_id}  — the family tree of ONE member, fetched by that member's id
  GET /api/tree/stats               — dashboard statistics

WHAT  GET /api/tree/member/{member_id}  RETURNS
    1. If the member has their OWN registered account (matched by mobile number) and that
       account lists the logged-in user → that account's tree, exactly as stored there.
    2. Otherwise → the relationships stored on that member's record, followed through the
       stored parent / child / spouse / sibling links.  Nothing is inferred or recalculated.
    In both cases the logged-in user is the one marked ROOT, wherever he or she appears.

The endpoint only READS.  No relationship, record or root is ever changed.
"""

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

from config.database import get_members_collection
from utils.account_access import authorized_for_account, linked_account_for_member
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
    """Every member of THIS user (and nobody else's)."""
    cursor = get_members_collection().find({"user_id": user_id}).sort("created_at", 1)
    members = []
    async for m in cursor:
        members.append({
            "id":         str(m["_id"]),
            "gender":     m.get("gender"),
            "is_self":    bool(m.get("is_self")),          # True only for the user's own root record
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


def _is_mobile(v):
    return isinstance(v, str) and len(v) == 10 and v.isdigit()


@router.get("/member/{member_id}")
async def get_member_family_tree(member_id: str, current_user: dict = Depends(get_current_user)):
    """
    The family tree of the member with this id.  Read-only.

    Security
      • a member of the logged-in user's own account → always allowed
      • a member of ANOTHER account → allowed only if that account lists the logged-in user
        (see utils/account_access.py); otherwise the answer is a plain 404, exactly as if
        the id did not exist
    """
    if not ObjectId.is_valid(member_id):
        raise HTTPException(status_code=400, detail="Invalid member id")

    viewer_id = current_user["id"]
    members_col = get_members_collection()
    doc = await members_col.find_one({"_id": ObjectId(member_id)})
    not_found = HTTPException(status_code=404, detail="Member not found in your family tree")
    if not doc:
        raise not_found
    owner_id = doc["user_id"]
    if owner_id != viewer_id and not await authorized_for_account(current_user, owner_id):
        raise not_found

    await ensure_self_member(current_user)            # the viewer's own root always exists

    foreign = owner_id != viewer_id                   # the tree being read belongs to someone else
    source, link_status, notice = "own_account", None, None
    center_label = "Selected member"
    whole_account = bool(doc.get("is_self")) and not foreign

    # does this member have a REAL account of their own?  then show THAT account's tree
    if not foreign and not doc.get("is_self"):
        link_status, linked = await linked_account_for_member(current_user, doc)
        if link_status == "linked":
            owner_id, foreign, source = str(linked["_id"]), True, "linked_account"
            whole_account, center_label = True, "Tree owner"
        elif link_status == "not_acknowledged":
            notice = (f"{doc.get('first_name', '')} {doc.get('last_name', '')} has an account, but it does not "
                      "list you yet, so only the relationships stored in your own tree are shown. "
                      "To open their own tree they need to add you, with your mobile number, to it.")

    members = await _load_members(owner_id)
    if not members:
        raise not_found

    if source == "linked_account":
        center_id = next((m["id"] for m in members if m["is_self"]), members[0]["id"])
    else:
        center_id = member_id
    if center_id not in {m["id"] for m in members}:
        raise not_found

    keep = {m["id"] for m in members} if whole_account else set(family_ids(center_id, members))
    subset = [m for m in members if m["id"] in keep]

    # the person to highlight with the ROOT badge is the LOGGED-IN USER wherever he or she appears
    if foreign:
        marked, display = False, []
        for m in subset:
            hit = (not marked) and _is_mobile(current_user.get("mobile")) and m.get("mobile") == current_user["mobile"]
            marked = marked or hit
            display.append({**m, "is_self": hit})
    else:
        display = [dict(m) for m in subset]           # the real is_self flag of the viewer's own account

    # the layout only needs to know which person is the CENTRE of this view
    layout = compute_layout([{**m, "is_self": m["id"] == center_id} for m in subset])
    nodes, edges = _serialize(display, layout)
    for n, m in zip(nodes, display):
        n["label"] = ("★ " if m["is_self"] else "") + f"{m['first_name']}\n{m['last_name']}".strip()
        n["borderWidth"] = 4 if m["is_self"] else 2
        if foreign:                                    # someone else's account: share names only, not contact details
            n["profile"] = {"first_name": m["first_name"], "last_name": m["last_name"], "gender": m["gender"],
                            "occupation": m["occupation"], "status": m["status"],
                            "city": m["city"], "state": m["state"]}

    main_root = await members_col.find_one({"user_id": viewer_id, "is_self": True})
    return {
        "root_id":       center_id,                    # centre of THIS view
        "main_root_id":  str(main_root["_id"]) if main_root else None,
        "source":        source,                       # own_account | linked_account
        "link_status":   link_status,
        "center_label":  center_label,
        "notice":        notice,
        "nodes":         nodes,
        "edges":         edges,
        "generations":   layout["generations"],
        "total_members": len(subset),
        "has_relations": len(subset) > 1,
    }


@router.get("/stats")
async def get_tree_stats(current_user: dict = Depends(get_current_user)):
    """Dashboard statistics (generations is computed from the real tree)."""
    await ensure_self_member(current_user)
    members_col = get_members_collection()
    uid = current_user["id"]

    total = await members_col.count_documents({"user_id": uid})

    pipeline = [
        {"$match": {"user_id": uid}},
        {"$project": {"rel_count": {"$size": {"$ifNull": ["$relations", []]}}}},
        {"$group": {"_id": None, "total": {"$sum": "$rel_count"}}},
    ]
    rel_result = await members_col.aggregate(pipeline).to_list(1)
    total_rels = rel_result[0]["total"] // 2 if rel_result else 0   # stored in both directions

    with_dob = {"user_id": uid, "dob": {"$exists": True, "$nin": ["", None]}}
    oldest = await members_col.find_one(with_dob, sort=[("dob", 1)])
    youngest = await members_col.find_one(with_dob, sort=[("dob", -1)])

    layout = compute_layout(await _load_members(uid))

    return {
        "total_members":   total,
        "total_relations": total_rels,
        "generations":     layout["generations"],
        "oldest_member":   f"{oldest['first_name']} {oldest['last_name']}" if oldest else None,
        "youngest_member": f"{youngest['first_name']} {youngest['last_name']}" if youngest else None,
    }
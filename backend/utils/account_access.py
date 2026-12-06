"""
utils/account_access.py   (REPLACED)
────────────────────────────────────
Maps a family member to the REAL registered account it stands for — by that account's
unique MongoDB user id — and decides whether the logged-in user may read that account.

DATABASE
    users          one document per account              (_id  = the unique user id)
    members        one document per person               (user_id = the account that owns it)
    account_links  NEW: one document per link request    (created on first use, no migration)

        viewer_user_id    account that wants to look      (Ram Kumar's user id)
        viewer_member_id  the card that was clicked        (Priya, inside Ram Kumar's tree)
        target_user_id    the registered account           (Priya's own user id)   ← the mapping
        target_member_id  which member of the TARGET's tree is the viewer (for the ROOT badge)
        status            pending | approved | declined | revoked

PRIVACY — another account's tree is readable ONLY when its owner has consented:
    • an APPROVED link: the owner clicked "Allow" in her own account, or
    • the owner's tree already lists the viewer (a member carrying the viewer's mobile number)
An explicit "declined" / "revoked" always wins.  Nothing is shared by default, typing someone's
mobile number into a record gives no access, and only the owner can approve a request.
"""

from bson import ObjectId

from config.database import get_database, get_members_collection, get_users_collection


def links_collection():
    return get_database()["account_links"]


def is_mobile(value) -> bool:
    return isinstance(value, str) and len(value) == 10 and value.isdigit()


async def user_by_id(user_id):
    try:
        return await get_users_collection().find_one({"_id": ObjectId(user_id)})
    except Exception:
        return None


async def listed_in_account(viewer: dict, owner_id: str):
    """The owner's tree already contains a member with the viewer's mobile number (implicit consent)."""
    if not is_mobile(viewer.get("mobile")):
        return None
    return await get_members_collection().find_one({"user_id": owner_id, "mobile": viewer["mobile"]})


async def authorized_for_account(viewer: dict, owner_id: str) -> bool:
    """May `viewer` read the tree of account `owner_id`?"""
    if owner_id == viewer["id"]:
        return True
    links = links_collection()
    if await links.find_one({"viewer_user_id": viewer["id"], "target_user_id": owner_id, "status": "approved"}):
        return True
    if await links.find_one({"viewer_user_id": viewer["id"], "target_user_id": owner_id,
                             "status": {"$in": ["declined", "revoked"]}}):
        return False                                   # an explicit "no" beats everything else
    return await listed_in_account(viewer, owner_id) is not None


async def resolve_account(viewer: dict, member: dict):
    """
    Which registered account does `member` (a raw record of the viewer's own tree) stand for?

    Returns (status, target_user_document, link_document):
        linked            account found AND it consented     → its own tree can be opened
        pending           a request was sent, not answered yet
        declined          the owner said no (or stopped sharing)
        not_acknowledged  an account exists (found by the record's mobile) but nothing is allowed yet
        no_mobile         no mobile on the record and no link made
        no_account        nobody is registered with that mobile
    """
    link = await links_collection().find_one(
        {"viewer_user_id": viewer["id"], "viewer_member_id": str(member["_id"])})
    if link:
        target = await user_by_id(link["target_user_id"])
        if target:
            if link["status"] == "approved":
                return "linked", target, link
            if link["status"] == "pending":
                return "pending", target, link
            return "declined", target, link

    mobile = member.get("mobile")
    if not is_mobile(mobile):
        return "no_mobile", None, None
    target = await get_users_collection().find_one({"mobile": mobile, "is_verified": True})
    if not target or str(target["_id"]) == viewer["id"]:
        return "no_account", None, None
    if await listed_in_account(viewer, str(target["_id"])):
        return "linked", target, None
    return "not_acknowledged", target, None
"""
utils/account_access.py   (NEW FILE)
────────────────────────────────────
Finds the REAL account that a family member stands for, and decides whether the
logged-in user may read that account's tree.

HOW THE DATABASE IS ORGANISED
    users    one document per registered account (mobile, full_name ...)
    members  one document per person; members.user_id = the account that owns it
             every account's own record has is_self = True

    Shyamkumar can therefore exist TWICE:
      • as a member record inside Ramkumar's account  (members.user_id = Ramkumar's account)
      • as his own account, with his own tree         (users.mobile = Shyamkumar's mobile)

THE ONLY LINK between the two is the MOBILE NUMBER:
    member.mobile (inside Ramkumar's tree)  ==  users.mobile (Shyamkumar's account)

PRIVACY RULE — an account's tree is shown to another user ONLY when that account
already lists the viewer (a member record carrying the viewer's mobile number).
Without that rule anyone could type a stranger's mobile number into a member record
and read the stranger's family.  The same rule decides whom the viewer is highlighted as.
"""

from config.database import get_members_collection, get_users_collection


def _is_mobile(value) -> bool:
    return isinstance(value, str) and len(value) == 10 and value.isdigit()


async def authorized_for_account(viewer: dict, owner_id: str) -> bool:
    """May `viewer` read the tree of account `owner_id`?"""
    if owner_id == viewer["id"]:
        return True
    if not _is_mobile(viewer.get("mobile")):
        return False
    listed = await get_members_collection().find_one(
        {"user_id": owner_id, "mobile": viewer["mobile"]}
    )
    return listed is not None


async def linked_account_for_member(viewer: dict, member: dict):
    """
    Which registered account does `member` (a record in the viewer's own tree) stand for?

    Returns (status, user_document_or_None):
        "no_mobile"        the record has no mobile number, so no account can be matched
        "no_account"       nobody is registered with that number
        "not_acknowledged" an account exists but it does not list the viewer → not shown
        "linked"           the account exists and lists the viewer → its own tree may be opened
    """
    mobile = member.get("mobile")
    if not _is_mobile(mobile):
        return "no_mobile", None
    user = await get_users_collection().find_one({"mobile": mobile, "is_verified": True})
    if not user or str(user["_id"]) == viewer["id"]:
        return "no_account", None
    if not await authorized_for_account(viewer, str(user["_id"])):
        return "not_acknowledged", user
    return "linked", user
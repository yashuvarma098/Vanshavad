"""
utils/self_member.py   (NEW FILE)
─────────────────────────────────
Makes the logged-in user the ROOT of their own family tree, automatically.

ensure_self_member(user) creates ONE member document flagged is_self=True
(built from the registration details) if it does not exist yet, and returns it.
It is safe to call many times — it never creates a second root.
Called:
  • after OTP verification (login / registration)
  • when the tree is loaded  (so accounts created BEFORE this update also get a root)
"""

from datetime import datetime
from config.database import get_members_collection


def _split_name(full_name: str, family_name: str):
    parts = (full_name or "").split()
    if not parts:
        return "Me", family_name or ""
    first = parts[0]
    last = " ".join(parts[1:]) or (family_name or "")
    return first, last


async def ensure_self_member(user: dict) -> dict:
    """`user` may be the raw users document (_id) or the dict from get_current_user (id)."""
    members = get_members_collection()
    user_id = str(user.get("id") or user.get("_id"))

    existing = await members.find_one({"user_id": user_id, "is_self": True})
    if existing:
        return existing

    first, last = _split_name(user.get("full_name"), user.get("family_name"))
    now = datetime.utcnow()
    doc = {
        "user_id":    user_id,
        "is_self":    True,                      # ← marks the root
        "first_name": first,
        "last_name":  last,
        "gender":     user.get("gender") or "Other",
        "dob":        user.get("dob") or "",
        "mobile":     user.get("mobile"),
        "email":      None,
        "occupation": None,
        "status":     "Unmarried",
        "city":       None,
        "state":      None,
        "notes":      "This is you — the root of your family tree.",
        "photo_url":  None,
        "relations":  [],
        "created_at": now,
        "updated_at": now,
    }
    # one atomic upsert so two simultaneous requests cannot create two roots
    await members.update_one(
        {"user_id": user_id, "is_self": True},
        {"$setOnInsert": doc},
        upsert=True,
    )
    return await members.find_one({"user_id": user_id, "is_self": True})
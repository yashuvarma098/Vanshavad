"""
diagnose_tree_links.py   (UPDATED — put it in the backend folder; it only READS)

    cd D:\\project\\Vanshavad\\backend
    venv\\Scripts\\activate
    python diagnose_tree_links.py 9222222222          <- the logged-in user's mobile number

For every member card in that account it shows what happens when the card is clicked:
    • which REGISTERED account (unique user id) the card maps to — from an explicit link request,
      or from the mobile number saved on the record
    • whether that account has CONSENTED (approved link, or its tree already lists you)
    • therefore whether you see "their own account's tree" or "the relationships stored for them"
"""

import os
import sys


def _mobile(v):
    return isinstance(v, str) and len(v) == 10 and v.isdigit()


def diagnose(db, viewer_mobile):
    users, members, links = db["users"], db["members"], db["account_links"]
    viewer = users.find_one({"mobile": viewer_mobile})
    if not viewer:
        print(f"No account is registered with mobile {viewer_mobile}.")
        return
    vid = str(viewer["_id"])
    mine = list(members.find({"user_id": vid}))
    print(f"\nAccount: {viewer.get('full_name')} ({viewer_mobile})   user_id = {vid}   {len(mine)} member record(s)\n")
    print(f"{'Member':<22}{'Maps to account (user_id)':<34}{'Consent':<18}Clicking the card shows")
    print("-" * 110)
    for m in sorted(mine, key=lambda x: (not x.get("is_self"), x.get("created_at") or 0)):
        name = f"{m.get('first_name', '')} {m.get('last_name', '')}".strip()
        if m.get("is_self"):
            print(f"{name:<22}{'(you)':<34}{'—':<18}the MAIN tree")
            continue
        link = links.find_one({"viewer_user_id": vid, "viewer_member_id": str(m["_id"])})
        target = None
        if link:
            target = users.find_one({"_id": __import__("bson").ObjectId(link["target_user_id"])})
        elif _mobile(m.get("mobile")):
            t = users.find_one({"mobile": m["mobile"], "is_verified": True})
            target = t if t and str(t["_id"]) != vid else None
        if not target:
            why = "no mobile saved and no link request" if not _mobile(m.get("mobile")) and not link else "nobody registered with that number"
            print(f"{name:<22}{'—':<34}{'—':<18}only the relationships stored for them  ({why})")
            continue
        tid = str(target["_id"])
        n = members.count_documents({"user_id": tid})
        listed = members.find_one({"user_id": tid, "mobile": viewer_mobile})
        if link and link["status"] in ("declined", "revoked"):
            consent, shows = "DECLINED", "only stored relationships — the owner said no"
        elif link and link["status"] == "approved":
            consent, shows = "approved", f"their OWN account tree ({n} people)"
        elif listed:
            consent, shows = "tree lists you", f"their OWN account tree ({n} people)"
        elif link and link["status"] == "pending":
            consent, shows = "request pending", "only stored relationships — waiting for them to allow it"
        else:
            consent, shows = "none yet", "only stored relationships — press 'Send request' on the card"
        print(f"{name:<22}{tid:<34}{consent:<18}{shows}")
    print("\nNothing was changed.  Another account's tree opens only after its owner allows it.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python diagnose_tree_links.py <your 10-digit mobile>")
    from dotenv import load_dotenv
    from pymongo import MongoClient
    load_dotenv()
    client = MongoClient(os.getenv("MONGODB_URL"))
    diagnose(client[os.getenv("DATABASE_NAME", "vanshavad")], sys.argv[1])
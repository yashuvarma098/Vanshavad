"""
diagnose_tree_links.py   (NEW — put it in the backend folder, run it once; it only READS)

    cd D:\\project\\Vanshavad\\backend
    venv\\Scripts\\activate
    python diagnose_tree_links.py 9222222222          <- the logged-in user's mobile number

For every member of that account it tells you what happens when the member's card is clicked:
    • which registered account (if any) the card stands for  — matched by MOBILE NUMBER
    • whether that account lists you, which is required before its tree is shown to you
    • therefore whether you will see "their own account's tree" or "the relationships stored for them"
"""

import os
import sys


def diagnose(db, viewer_mobile):
    users, members = db["users"], db["members"]
    viewer = users.find_one({"mobile": viewer_mobile})
    if not viewer:
        print(f"No account is registered with mobile {viewer_mobile}.")
        return
    vid = str(viewer["_id"])
    mine = list(members.find({"user_id": vid}))
    print(f"\nAccount: {viewer.get('full_name')} ({viewer_mobile}) — {len(mine)} member record(s)\n")
    print(f"{'Member':<24}{'Mobile':<13}{'Registered account':<24}{'Lists you?':<12}Clicking the card shows")
    print("-" * 104)
    for m in sorted(mine, key=lambda x: (not x.get("is_self"), x.get("created_at") or 0)):
        name = f"{m.get('first_name', '')} {m.get('last_name', '')}".strip()
        mob = m.get("mobile") or ""
        if m.get("is_self"):
            print(f"{name:<24}{mob or '—':<13}{'(you)':<24}{'—':<12}the MAIN tree")
            continue
        if not (len(mob) == 10 and mob.isdigit()):
            print(f"{name:<24}{'— none —':<13}{'—':<24}{'—':<12}only the relationships stored for them (add their mobile number to link an account)")
            continue
        acct = users.find_one({"mobile": mob, "is_verified": True})
        if not acct or str(acct["_id"]) == vid:
            print(f"{name:<24}{mob:<13}{'none registered':<24}{'—':<12}only the relationships stored for them")
            continue
        listed = members.find_one({"user_id": str(acct["_id"]), "mobile": viewer_mobile})
        n_other = members.count_documents({"user_id": str(acct["_id"])})
        if listed:
            print(f"{name:<24}{mob:<13}{acct.get('full_name', '?') + f' ({n_other})':<24}{'YES':<12}their OWN account's tree ({n_other} people)")
        else:
            print(f"{name:<24}{mob:<13}{acct.get('full_name', '?') + f' ({n_other})':<24}{'NO':<12}only stored relationships — their account must add YOU (mobile {viewer_mobile}) to open it")
    print("\nNothing was changed.  A card opens another account's tree only when ALL of these are true:")
    print("  1. the member record has that person's mobile number")
    print("  2. that person is registered (and verified) with the same number")
    print("  3. their account contains a member record carrying YOUR mobile number")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python diagnose_tree_links.py <your 10-digit mobile>")
    from dotenv import load_dotenv
    from pymongo import MongoClient
    load_dotenv()
    client = MongoClient(os.getenv("MONGODB_URL"))
    diagnose(client[os.getenv("DATABASE_NAME", "vanshavad")], sys.argv[1])
"""
utils/family_scope.py   (REPLACED — now strictly "as stored")
─────────────────────────────────────────────────────────────
Which people appear when a member's own family tree is opened.

NOTHING IS CALCULATED OR GUESSED. Only relationships that are written in the
database are followed.  (The previous version also *inferred* people — the other
parent of a child, brothers and sisters who merely share a parent, a spouse's
children — which showed relationships that were never stored.  Removed.)

Included, all generations (loops, no depth limit, no recursion):
    • the member
    • every ancestor        — followed through stored parent links
    • every descendant      — followed through stored child links
    • stored spouses        of the member, of every ancestor and of every descendant
    • stored brothers / sisters of the member (explicit "Brother" / "Sister" links only)
    • stored indirect links of the member (uncle, nephew, a directly linked grandparent ...)

Nothing else.  If a relationship is not stored, that person is simply not shown.

Safety: only the members passed in are considered; every walk keeps a visited set,
so duplicates and cyclic data (A is the parent of B and B the parent of A) cannot
loop forever; links to members that do not exist are ignored.
"""

from utils.relations import CHILD_TYPES, PARENT_TYPES


def _links(members):
    ids = {m["id"] for m in members}
    parents = {i: set() for i in ids}
    children = {i: set() for i in ids}
    spouses = {i: set() for i in ids}
    siblings = {i: set() for i in ids}
    others = {i: set() for i in ids}

    for m in members:
        a = m["id"]
        for rel in m.get("relations") or []:
            b = str(rel.get("member_id"))
            t = rel.get("relation_type")
            if b not in ids or b == a:
                continue
            if t in CHILD_TYPES:                 # stored: "a is Son/Daughter of b"
                parents[a].add(b)
                children[b].add(a)
            elif t in PARENT_TYPES:              # stored: "a is Father/Mother of b"
                parents[b].add(a)
                children[a].add(b)
            elif t == "Spouse":
                spouses[a].add(b)
                spouses[b].add(a)
            elif t in ("Brother", "Sister"):
                siblings[a].add(b)
                siblings[b].add(a)
            else:                                # Uncle, Aunt, Nephew, direct Grandfather ...
                others[a].add(b)
                others[b].add(a)
    return ids, parents, children, spouses, siblings, others


def _walk(start, step):
    """Everything reachable from `start` by following `step` — iterative, visited-set protected."""
    seen = {start}
    stack = [start]
    while stack:
        node = stack.pop()
        for nxt in step.get(node, ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return seen


def family_ids(focus_id, members):
    """Ids (in the original member order) of everyone stored in `focus_id`'s family tree."""
    ids, parents, children, spouses, siblings, others = _links(members)
    if focus_id not in ids:
        return []

    ancestors = _walk(focus_id, parents) - {focus_id}
    descendants = _walk(focus_id, children) - {focus_id}

    included = {focus_id} | ancestors | descendants
    included |= {s for person in list(included) for s in spouses[person]}   # stored spouses
    included |= siblings[focus_id]                                           # stored siblings
    included |= others[focus_id]                                             # stored indirect links
    return [m["id"] for m in members if m["id"] in included]
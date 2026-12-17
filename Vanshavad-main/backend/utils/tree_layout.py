"""
utils/tree_layout.py   (NEW FILE)
─────────────────────────────────
Pure-Python family-tree layout (no database, no FastAPI) so it can be tested alone.

RULES IMPLEMENTED
  • The logged-in user is the ROOT, always at x = 0, level 0.
  • Ancestors go UP:
        FATHER  → LEFT  of the child        (his whole family line stays on the left)
        MOTHER  → RIGHT of the child        (her whole family line stays on the right)
    This repeats at every level (paternal grandparents left, maternal grandparents right).
    If only one parent is known, the other parent's slot stays empty so the
    father is still on the left and the mother still on the right.
  • Spouse sits right next to the root (right side, same level).
  • Brothers / sisters sit on the left of the root (same level).
  • Children go DOWN, centred under the couple (grandchildren below them).
  • Anyone else (uncles, in-laws, cousins …) is placed at the outer edge of
    their generation row, on the father's or mother's side they came from.
  • Nobody ever overlaps another person.

INPUT   members = [ {"id": str, "gender": "Male|Female|Other",
                     "is_self": bool,
                     "relations": [ {"member_id": str, "relation_type": str} ] } ]
OUTPUT  { "root_id", "nodes": {id: {x, y, level, branch, relation}}, "edges": [...], "generations": int }

relation = how that person is related to the root, e.g. "You", "Father", "Mother",
           "Paternal Grandfather", "Maternal Grandmother", "Wife", "Son", "Sister" ...

branch = "self" | "paternal" (father's side) | "maternal" (mother's side)
         | "spouse" | "descendant" | "sibling" | "other"
"""

from collections import deque

from utils.relations import CHILD_TYPES, PARENT_TYPES, reverse_relation

X_GAP = 170              # horizontal pixels between neighbours
Y_GAP = 150              # vertical pixels between generations
MAX_ANCESTOR_DEPTH = 6   # how many generations above the root are laid out

# generation change when walking an entry "A is T of B" from A to B
_LEVEL_DELTA = {
    "Son": +1, "Daughter": +1,                 # B is A's parent
    "Father": -1, "Mother": -1,                # B is A's child
    "Spouse": 0, "Brother": 0, "Sister": 0,
    "Grandfather": -2, "Grandmother": -2,      # B is A's grandchild
    "Grandson": +2, "Granddaughter": +2,       # B is A's grandparent
    "Uncle": -1, "Aunt": -1,                   # B is A's nephew/niece
    "Nephew": +1, "Niece": +1,                 # B is A's uncle/aunt
}


def _by_gender(gender, male, female, neutral):
    return male if gender == "Male" else female if gender == "Female" else neutral


def _anc_label(depth, slot, branch):
    """Label of an ancestor: depth 1 = parent, 2 = grandparent ..."""
    if depth == 1:
        return "Father" if slot == "father" else "Mother"
    side = "Paternal" if branch == "paternal" else "Maternal"
    if depth == 2:
        base = "Grandfather" if slot == "father" else "Grandmother"
    elif depth == 3:
        base = "Great-Grandfather" if slot == "father" else "Great-Grandmother"
    else:
        base = "Ancestor"
    return f"{side} {base}"


def _desc_label(depth, gender):
    """Label of a descendant: depth 1 = child, 2 = grandchild ..."""
    if depth == 1:
        return _by_gender(gender, "Son", "Daughter", "Child")
    if depth == 2:
        return _by_gender(gender, "Grandson", "Granddaughter", "Grandchild")
    if depth == 3:
        return _by_gender(gender, "Great-Grandson", "Great-Granddaughter", "Great-Grandchild")
    return "Descendant"


def _add(lst, x):
    if x not in lst:
        lst.append(x)


def compute_layout(members):
    if not members:
        return {"root_id": None, "nodes": {}, "edges": [], "generations": 0}

    by_id = {m["id"]: m for m in members}
    ids = [m["id"] for m in members]
    root_id = next((m["id"] for m in members if m.get("is_self")), ids[0])

    # ── 1. Turn the relation entries into a simple graph ─────────────────
    parents = {i: [] for i in ids}       # child  -> [parents]
    spouses = {i: [] for i in ids}
    siblings = {i: [] for i in ids}
    slot_hint = {}                       # (child, parent) -> "father" | "mother"
    other_edges = []                     # uncle / aunt / grandparent ... links
    links = []                           # every (A, B, T) for the fallback walk

    for m in members:
        a = m["id"]
        for rel in m.get("relations", []) or []:
            b = str(rel.get("member_id"))
            t = rel.get("relation_type")
            if b not in by_id or b == a:
                continue
            links.append((a, b, t))
            if t in CHILD_TYPES:                    # A is son/daughter of B
                _add(parents[a], b)
            elif t in PARENT_TYPES:                 # A is father/mother of B
                _add(parents[b], a)
                slot_hint[(b, a)] = "father" if t == "Father" else "mother"
            elif t == "Spouse":
                _add(spouses[a], b)
                _add(spouses[b], a)
            elif t in ("Brother", "Sister"):
                _add(siblings[a], b)
                _add(siblings[b], a)
            else:
                other_edges.append((a, b, t))

    children_of = {i: [] for i in ids}
    for child, ps in parents.items():
        for p in ps:
            _add(children_of[p], child)

    def gender(i):
        return by_id[i].get("gender")

    def parent_slots(child):
        """(father_id, mother_id) of a person. Gender decides the slot first
        (so old wrongly-labelled data still lands on the right side)."""
        father = mother = None
        rest = []
        for p in parents[child]:
            if gender(p) == "Male" and father is None:
                father = p
            elif gender(p) == "Female" and mother is None:
                mother = p
            else:
                rest.append(p)
        for p in rest:
            hint = slot_hint.get((child, p))
            if hint == "father" and father is None:
                father = p
            elif hint == "mother" and mother is None:
                mother = p
            elif father is None:
                father = p
            elif mother is None:
                mother = p
        return father, mother

    pos = {}            # id -> (x_units, level)
    branch = {}
    labels = {root_id: "You"}
    claimed = {root_id}

    # ── 2. Ancestors: father LEFT, mother RIGHT ──────────────────────────
    def build_anc(n, depth, br):
        node = {"id": n, "father": None, "mother": None, "w": 1}
        if depth < MAX_ANCESTOR_DEPTH:
            f, m = parent_slots(n)
            if f and f not in claimed:
                claimed.add(f)
                bf = br or "paternal"
                branch[f] = bf
                labels[f] = _anc_label(depth + 1, "father", bf)
                node["father"] = build_anc(f, depth + 1, bf)
            if m and m not in claimed:
                claimed.add(m)
                bm = br or "maternal"
                branch[m] = bm
                labels[m] = _anc_label(depth + 1, "mother", bm)
                node["mother"] = build_anc(m, depth + 1, bm)
        if node["father"] or node["mother"]:
            fw = node["father"]["w"] if node["father"] else 1   # empty slot = width 1
            mw = node["mother"]["w"] if node["mother"] else 1
            node["w"] = fw + mw
        return node

    def place_anc(node, x_left, level):
        f, m = node["father"], node["mother"]
        if not f and not m:
            cx = x_left + 0.5
        else:
            fw = f["w"] if f else 1
            mw = m["w"] if m else 1
            fx = place_anc(f, x_left, level + 1) if f else x_left + fw / 2
            mx = place_anc(m, x_left + fw, level + 1) if m else x_left + fw + mw / 2
            cx = (fx + mx) / 2
        pos[node["id"]] = (cx, level)
        return cx

    branch[root_id] = "self"
    anc_tree = build_anc(root_id, 0, None)
    place_anc(anc_tree, 0.0, 0)
    shift = pos[root_id][0]                       # put the root at x = 0
    for k in list(pos):
        pos[k] = (pos[k][0] - shift, pos[k][1])

    # ── 3. Spouse(s) right of the root, brothers/sisters left ────────────
    root_spouses = []
    for s in spouses[root_id]:
        if s not in claimed:
            claimed.add(s)
            root_spouses.append(s)
            branch[s] = "spouse"
            labels[s] = _by_gender(gender(s), "Husband", "Wife", "Spouse")
            pos[s] = (float(len(root_spouses)), 0)

    sib_x = 0
    for s in siblings[root_id]:
        if s not in claimed:
            claimed.add(s)
            sib_x -= 1
            branch[s] = "sibling"
            labels[s] = _by_gender(gender(s), "Brother", "Sister", "Sibling")
            pos[s] = (float(sib_x), 0)

    # anyone else who shares the root's father or mother is a brother / sister too
    # (e.g. a "Daughter" added under the mother)
    for p in parent_slots(root_id):
        if not p:
            continue
        for c in children_of[p]:
            if c not in claimed:
                claimed.add(c)
                sib_x -= 1
                branch[c] = "sibling"
                labels[c] = _by_gender(gender(c), "Brother", "Sister", "Sibling")
                pos[c] = (float(sib_x), 0)

    # ── 4. Descendants below, centred under the couple ───────────────────
    def build_desc(n, level):
        sp = None
        for s in spouses[n]:
            if s not in claimed:
                sp = s
                claimed.add(s)
                branch[s] = "spouse"
                labels[s] = (_by_gender(gender(s), "Son-in-law", "Daughter-in-law", "Child's spouse")
                             if -level == 1 else "Spouse")
                break
        couple = [n] + ([sp] if sp else [])
        kids = []
        for p in couple:
            for c in children_of[p]:
                if c not in claimed:
                    claimed.add(c)
                    branch[c] = "descendant"
                    labels[c] = _desc_label(1 - level, gender(c))
                    kids.append(build_desc(c, level - 1))
        w = max(2 if sp else 1, sum(k["w"] for k in kids))
        return {"id": n, "spouse": sp, "kids": kids, "w": w}

    def place_desc(d, x_left, level):
        w = d["w"]
        couple_w = 2 if d["spouse"] else 1
        left = x_left + (w - couple_w) / 2
        pos[d["id"]] = (left + 0.5, level)
        if d["spouse"]:
            pos[d["spouse"]] = (left + 1.5, level)
        total = sum(k["w"] for k in d["kids"])
        cur = x_left + (w - total) / 2
        for k in d["kids"]:
            place_desc(k, cur, level - 1)
            cur += k["w"]

    kids = []
    for p in [root_id] + root_spouses:
        for c in children_of[p]:
            if c not in claimed:
                claimed.add(c)
                branch[c] = "descendant"
                labels[c] = _desc_label(1, gender(c))
                kids.append(build_desc(c, -1))
    total = sum(k["w"] for k in kids)
    cur = (0.5 if root_spouses else 0.0) - total / 2
    for k in kids:
        place_desc(k, cur, -1)
        cur += k["w"]

    # ── 5. Everyone else: outer edge of their generation row ─────────────
    if len(pos) < len(ids):
        adj = {i: [] for i in ids}
        for a, b, t in links:
            d = _LEVEL_DELTA.get(t, 0)
            adj[a].append((b, d))
            adj[b].append((a, -d))

        father0, mother0 = parent_slots(root_id)
        level_of = {root_id: 0}
        side_of = {root_id: 0}
        order = []
        queue = deque([root_id])
        while queue:
            cur_id = queue.popleft()
            for nb, d in adj[cur_id]:
                if nb in level_of:
                    continue
                level_of[nb] = level_of[cur_id] + d
                if cur_id == root_id and nb == father0:
                    side_of[nb] = -1
                elif cur_id == root_id and nb == mother0:
                    side_of[nb] = +1
                else:
                    br = branch.get(cur_id)
                    side_of[nb] = (-1 if br == "paternal" else
                                   +1 if br == "maternal" else side_of[cur_id])
                order.append(nb)
                queue.append(nb)

        for n in order + [i for i in ids if i not in level_of]:
            if n in pos:
                continue
            lvl = level_of.get(n, 0)
            side = side_of.get(n, 0)
            xs = [p[0] for p in pos.values() if p[1] == lvl]
            if not xs:
                x = -1.0 if side < 0 else 1.0
            elif side < 0:
                x = min(xs) - 1
            else:
                x = max(xs) + 1
            pos[n] = (x, lvl)
            branch[n] = "paternal" if side < 0 else "maternal" if side > 0 else "other"
            rel = None
            for a_, b_, t_ in links:
                if a_ == n and b_ == root_id:            # "n is <t_> of root"
                    rel = t_
                    break
                if a_ == root_id and b_ == n:            # "root is <t_> of n"
                    rel = reverse_relation(t_, gender(n))
                    break
            if rel is None:                                # brother/sister of the father or mother
                for a_, b_, t_ in links:
                    if t_ in ("Brother", "Sister") and (
                            (a_ == n and b_ in (father0, mother0)) or
                            (b_ == n and a_ in (father0, mother0))):
                        rel = _by_gender(gender(n), "Uncle", "Aunt", "Relative")
                        break
            if rel is None:                                # parent of the spouse
                for a_, b_, t_ in links:
                    if a_ == n and b_ in spouses[root_id] and t_ in PARENT_TYPES:
                        rel = f"{t_}-in-law"
                        break
                    if b_ == n and a_ in spouses[root_id] and t_ in CHILD_TYPES:
                        rel = _by_gender(gender(n), "Father-in-law", "Mother-in-law", "Parent-in-law")
                        break
            if rel in ("Uncle", "Aunt") and branch[n] in ("paternal", "maternal"):
                rel = ("Paternal " if branch[n] == "paternal" else "Maternal ") + rel
            labels[n] = rel or {"paternal": "Paternal Relative",
                                "maternal": "Maternal Relative"}.get(branch[n], "Relative")

    # ── 6. Edges ─────────────────────────────────────────────────────────
    edges, seen = [], set()

    def add_edge(kind, a, b, label=None):
        key = (kind, frozenset((a, b)))
        if key in seen:
            return
        seen.add(key)
        edges.append({"from": a, "to": b, "kind": kind, "label": label})

    for child, ps in parents.items():
        for p in ps:
            add_edge("parent", p, child)
    for a, ss in spouses.items():
        for b in ss:
            add_edge("spouse", a, b, "Spouse")
    for a, ss in siblings.items():
        for b in ss:
            add_edge("sibling", a, b)
    for a, b, t in other_edges:
        add_edge("other", a, b, t)

    levels = [p[1] for p in pos.values()]
    return {
        "root_id": root_id,
        "nodes": {
            i: {"x": round(p[0] * X_GAP, 1), "y": -p[1] * Y_GAP,
                "level": p[1], "branch": branch.get(i, "other"),
                "relation": labels.get(i, "Relative")}
            for i, p in pos.items()
        },
        "edges": edges,
        "generations": (max(levels) - min(levels) + 1) if levels else 0,
    }
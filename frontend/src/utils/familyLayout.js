/**
 * familyLayout.js   (NEW — place in  frontend/src/utils/familyLayout.js)
 * ─────────────────────────────────────────────────────────────────────
 * Hierarchical family-tree layout calculated from the RELATIONSHIPS
 * returned by GET /api/tree  (nodes + edges).  Pure JavaScript — no React,
 * no hard-coded members, no x / y taken from the server.
 *
 * Input  : nodes  [{ id, gender, is_self, relation? ... }]
 *          edges  [{ from, to, kind: 'parent'|'spouse'|'sibling'|'other', label? }]
 *                 parent : from = parent,  to = child
 *                 other  : "from is <label> of to"   (Grandfather, Uncle, Nephew ...)
 *          rootId the logged-in user
 *
 *          opts    { rootLabel }  text shown on the root card (default "You"); used when a
 *                  member's own family tree is shown with THAT member as the centre
 * Output : { positions: { [id]: { gx, gy, branch, label, detached, group } },
 *            groups:    [{ key, ids }],           // people NOT connected to the root
 *            rootId }
 *   gx = column (1 unit = one card width + gap)   gy = generation row (down = +)
 *
 * RULES
 *   • The user is the ROOT at (0, 0).
 *   • Ancestors go UP.  FATHER → LEFT of the child, MOTHER → RIGHT of the child,
 *     repeated for every generation, so the father's whole family line stays on
 *     the left and the mother's on the right.   (branch: paternal / maternal)
 *   • Spouse beside the root (right), brothers / sisters beside the root (left),
 *     children and grandchildren BELOW, centred under their parents.
 *   • Other relatives (uncles, in-laws, cousins ...) go to the outer edge of their
 *     own generation row, on the father's or mother's side they belong to.
 *   • People who are not connected to the root at all are laid out as their OWN
 *     family trees (top-down) in a separate band underneath — never as one row.
 *   • No two people ever share a position.
 */

const MAX_ANCESTOR_DEPTH = 200;   // effectively unlimited (cycles are stopped by the `claimed` set)

// "A is <label> of B"  →  how many generations A is ABOVE B
const LEVEL_UP = {
  Grandfather: 2, Grandmother: 2, Uncle: 1, Aunt: 1,
  Grandson: -2, Granddaughter: -2, Nephew: -1, Niece: -1,
};

const GENERIC_LABELS = new Set(['', 'Relative', 'Paternal Relative', 'Maternal Relative']);

const byGender = (gender, male, female, neutral) =>
  (gender === 'Male' ? male : gender === 'Female' ? female : neutral);

function ancestorLabel(depth, slot, branch) {
  if (depth === 1) return slot === 'father' ? 'Father' : 'Mother';
  const side = branch === 'paternal' ? 'Paternal' : 'Maternal';
  if (depth === 2) return `${side} ${slot === 'father' ? 'Grandfather' : 'Grandmother'}`;
  if (depth === 3) return `${side} ${slot === 'father' ? 'Great-Grandfather' : 'Great-Grandmother'}`;
  return `${side} Ancestor`;
}

function descendantLabel(depth, gender) {
  if (depth === 1) return byGender(gender, 'Son', 'Daughter', 'Child');
  if (depth === 2) return byGender(gender, 'Grandson', 'Granddaughter', 'Grandchild');
  if (depth === 3) return byGender(gender, 'Great-Grandson', 'Great-Granddaughter', 'Great-Grandchild');
  return 'Descendant';
}

// ══════════════════════════════════════════════════════════════
// 1. Relationship graph
// ══════════════════════════════════════════════════════════════
function buildGraph(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = new Map(ids.map((id, i) => [id, i]));
  const g = { ids, byId, order, parents: {}, children: {}, spouses: {}, siblings: {}, adj: {} };
  ids.forEach((id) => {
    g.parents[id] = []; g.children[id] = []; g.spouses[id] = [];
    g.siblings[id] = []; g.adj[id] = [];
  });
  const add = (arr, x) => { if (!arr.includes(x)) arr.push(x); };

  (edges || []).forEach((e) => {
    const a = e.from;
    const b = e.to;
    if (!byId.has(a) || !byId.has(b) || a === b) return;
    // adj entries are [neighbour, generation change when walking to that neighbour (up = +)]
    if (e.kind === 'parent') {                       // a = parent, b = child
      add(g.parents[b], a); add(g.children[a], b);
      g.adj[a].push([b, -1]); g.adj[b].push([a, +1]);
    } else if (e.kind === 'spouse') {
      add(g.spouses[a], b); add(g.spouses[b], a);
      g.adj[a].push([b, 0]); g.adj[b].push([a, 0]);
    } else if (e.kind === 'sibling') {
      add(g.siblings[a], b); add(g.siblings[b], a);
      g.adj[a].push([b, 0]); g.adj[b].push([a, 0]);
    } else {                                         // "a is <label> of b"
      const up = LEVEL_UP[e.label] || 0;
      g.adj[a].push([b, -up]); g.adj[b].push([a, +up]);
    }
  });
  const byOrder = (x, y) => order.get(x) - order.get(y);
  ids.forEach((id) => { g.children[id].sort(byOrder); g.parents[id].sort(byOrder); });
  return g;
}

function componentsOf(g) {
  const seen = new Set();
  const comps = [];
  g.ids.forEach((start) => {
    if (seen.has(start)) return;
    const comp = [];
    const queue = [start];
    seen.add(start);
    for (let i = 0; i < queue.length; i += 1) {
      const x = queue[i];
      comp.push(x);
      g.adj[x].forEach(([nb]) => { if (!seen.has(nb)) { seen.add(nb); queue.push(nb); } });
    }
    comps.push(comp);
  });
  return comps;
}

// ══════════════════════════════════════════════════════════════
// 2. Descendant blocks (a person + spouse + children below, recursively)
// ══════════════════════════════════════════════════════════════
function makeDescendantTools(g, claimed, branch, labels, metaOf) {
  const gender = (id) => g.byId.get(id).gender;

  const buildDesc = (n, depth, kind) => {
    let spouse = null;
    for (const s of g.spouses[n]) {
      if (!claimed.has(s)) {
        spouse = s;
        claimed.add(s);
        const [br, label] = metaOf(kind, 'spouse', depth, gender(s));
        branch.set(s, br); labels.set(s, label);
        break;
      }
    }
    const kids = [];
    (spouse ? [n, spouse] : [n]).forEach((p) => {
      g.children[p].forEach((c) => {
        if (claimed.has(c)) return;
        claimed.add(c);
        const [br, label] = metaOf(kind, 'kid', depth + 1, gender(c));
        branch.set(c, br); labels.set(c, label);
        kids.push(buildDesc(c, depth + 1, kind));
      });
    });
    const w = Math.max(spouse ? 2 : 1, kids.reduce((s, k) => s + k.w, 0));
    return { id: n, spouse, kids, w };
  };

  // the block occupies the columns [xLeft, xLeft + w]; the couple is centred in it,
  // and the children are centred underneath the couple
  const placeDesc = (d, xLeft, level, pos) => {
    const coupleW = d.spouse ? 2 : 1;
    const left = xLeft + (d.w - coupleW) / 2;
    pos[d.id] = { x: left + 0.5, level };
    if (d.spouse) pos[d.spouse] = { x: left + 1.5, level };
    const total = d.kids.reduce((s, k) => s + k.w, 0);
    let cur = xLeft + (d.w - total) / 2;
    d.kids.forEach((k) => { placeDesc(k, cur, level - 1, pos); cur += k.w; });
  };

  return { buildDesc, placeDesc };
}

// ══════════════════════════════════════════════════════════════
// 3. The tree around the root
// ══════════════════════════════════════════════════════════════
function placeMain(g, root, pos, rootLabel) {
  const gender = (id) => g.byId.get(id).gender;
  const claimed = new Set([root]);
  const branch = new Map([[root, 'self']]);
  const labels = new Map([[root, rootLabel || 'You']]);

  // which parent is the father and which the mother (gender first, then the server's label)
  const hintOf = (id) => {
    const rel = String(g.byId.get(id).relation || '').toLowerCase();
    if (/father/.test(rel)) return 'father';
    if (/mother/.test(rel)) return 'mother';
    return null;
  };
  const parentSlots = (child) => {
    let father = null;
    let mother = null;
    const rest = [];
    g.parents[child].forEach((p) => {
      if (gender(p) === 'Male' && !father) father = p;
      else if (gender(p) === 'Female' && !mother) mother = p;
      else rest.push(p);
    });
    rest.forEach((p) => {
      const hint = hintOf(p);
      if (hint === 'father' && !father) father = p;
      else if (hint === 'mother' && !mother) mother = p;
      else if (!father) father = p;
      else if (!mother) mother = p;
    });
    return [father, mother];
  };

  // ── ancestors: father LEFT, mother RIGHT, at every generation ──────────
  const buildAnc = (n, depth, side) => {
    const node = { id: n, father: null, mother: null, w: 1 };
    if (depth < MAX_ANCESTOR_DEPTH) {
      const [f, m] = parentSlots(n);
      if (f && !claimed.has(f)) {
        claimed.add(f);
        const b = side || 'paternal';
        branch.set(f, b); labels.set(f, ancestorLabel(depth + 1, 'father', b));
        node.father = buildAnc(f, depth + 1, b);
      }
      if (m && !claimed.has(m)) {
        claimed.add(m);
        const b = side || 'maternal';
        branch.set(m, b); labels.set(m, ancestorLabel(depth + 1, 'mother', b));
        node.mother = buildAnc(m, depth + 1, b);
      }
    }
    if (node.father || node.mother) {                 // an empty parent slot still reserves 1 column
      node.w = (node.father ? node.father.w : 1) + (node.mother ? node.mother.w : 1);
    }
    return node;
  };
  const placeAnc = (node, xLeft, level) => {
    const { father: f, mother: m } = node;
    let cx;
    if (!f && !m) {
      cx = xLeft + 0.5;
    } else {
      const fw = f ? f.w : 1;
      const mw = m ? m.w : 1;
      const fx = f ? placeAnc(f, xLeft, level + 1) : xLeft + fw / 2;
      const mx = m ? placeAnc(m, xLeft + fw, level + 1) : xLeft + fw + mw / 2;
      cx = (fx + mx) / 2;
    }
    pos[node.id] = { x: cx, level };
    return cx;
  };
  placeAnc(buildAnc(root, 0, null), 0, 0);
  const shift = pos[root].x;                          // root at column 0
  Object.keys(pos).forEach((id) => { pos[id].x -= shift; });

  // ── spouse(s) to the right of the root ────────────────────────────────
  const spouseIds = [];
  g.spouses[root].forEach((s) => {
    if (claimed.has(s)) return;
    claimed.add(s);
    spouseIds.push(s);
    branch.set(s, 'spouse');
    labels.set(s, byGender(gender(s), 'Husband', 'Wife', 'Spouse'));
    pos[s] = { x: spouseIds.length, level: 0 };
  });

  // ── brothers / sisters: explicit links + anyone sharing the root's father or mother ──
  const siblingIds = [];
  const claimSibling = (s) => {
    if (claimed.has(s)) return;
    claimed.add(s);
    siblingIds.push(s);
    branch.set(s, 'sibling');
    labels.set(s, byGender(gender(s), 'Brother', 'Sister', 'Sibling'));
  };
  g.siblings[root].forEach(claimSibling);
  parentSlots(root).forEach((p) => { if (p) g.children[p].forEach(claimSibling); });

  // ── children & grandchildren below, centred under the couple ─────────
  const metaOf = (kind, role, depth, gnd) => {
    if (kind === 'own') {
      return role === 'kid'
        ? ['descendant', descendantLabel(depth, gnd)]
        : ['spouse', depth === 1 ? byGender(gnd, 'Son-in-law', 'Daughter-in-law', "Child's spouse") : 'Spouse'];
    }
    if (role === 'kid') {
      return ['sibling', depth === 1 ? byGender(gnd, 'Nephew', 'Niece', 'Nephew / Niece')
        : depth === 2 ? byGender(gnd, 'Grand-nephew', 'Grand-niece', 'Relative') : 'Relative'];
    }
    return ['sibling', depth === 0 ? byGender(gnd, 'Brother-in-law', 'Sister-in-law', "Sibling's spouse") : 'Spouse'];
  };
  const { buildDesc, placeDesc } = makeDescendantTools(g, claimed, branch, labels, metaOf);

  const kidBlocks = [];
  [root, ...spouseIds].forEach((p) => {
    g.children[p].forEach((c) => {
      if (claimed.has(c)) return;
      claimed.add(c);
      branch.set(c, 'descendant'); labels.set(c, descendantLabel(1, gender(c)));
      kidBlocks.push(buildDesc(c, 1, 'own'));
    });
  });
  const kidsTotal = kidBlocks.reduce((s, k) => s + k.w, 0);
  let cur = (spouseIds.length ? spouseIds.length / 2 : 0) - kidsTotal / 2;
  const kidsLeft = kidBlocks.length ? cur : Infinity;
  kidBlocks.forEach((k) => { placeDesc(k, cur, -1, pos); cur += k.w; });

  // brothers / sisters (with their own family) sit to the left of everything on the root's row
  let leftBound = Math.min(-0.5, kidsLeft);
  siblingIds.forEach((s) => {
    const block = buildDesc(s, 0, 'sibling');
    placeDesc(block, leftBound - block.w, 0, pos);
    leftBound -= block.w;
  });

  // ── everybody else (uncles, in-laws, cousins ...) → outer edge of their row ──
  const unplaced = Object.keys(g.adj).filter((id) => !pos[id] && g.adj[id].length >= 0);
  const [father0, mother0] = parentSlots(root);
  const lvl = new Map([[root, 0]]);
  const side = new Map([[root, 0]]);
  const queue = [root];
  const order = [];
  for (let i = 0; i < queue.length; i += 1) {
    const at = queue[i];
    g.adj[at].forEach(([nb, d]) => {
      if (lvl.has(nb)) return;
      lvl.set(nb, lvl.get(at) + d);
      if (at === root && nb === father0) side.set(nb, -1);
      else if (at === root && nb === mother0) side.set(nb, 1);
      else {
        const br = branch.get(at);
        side.set(nb, br === 'paternal' ? -1 : br === 'maternal' ? 1 : side.get(at));
      }
      order.push(nb);
      queue.push(nb);
    });
  }
  const rows = new Map();                             // level → used columns
  Object.keys(pos).forEach((id) => {
    if (!rows.has(pos[id].level)) rows.set(pos[id].level, []);
    rows.get(pos[id].level).push(pos[id].x);
  });
  const place = (n) => {
    if (pos[n] || !g.byId.has(n)) return;
    const level = lvl.has(n) ? lvl.get(n) : 0;
    const s = side.has(n) ? side.get(n) : 0;
    const xs = rows.get(level) || [];
    const x = xs.length === 0 ? (s < 0 ? -1 : 1) : (s < 0 ? Math.min(...xs) - 1 : Math.max(...xs) + 1);
    pos[n] = { x, level };
    xs.push(x);
    rows.set(level, xs);
    branch.set(n, s < 0 ? 'paternal' : s > 0 ? 'maternal' : 'other');
    const given = g.byId.get(n).relation;
    labels.set(n, given && !GENERIC_LABELS.has(given) ? given
      : (s < 0 ? 'Paternal Relative' : s > 0 ? 'Maternal Relative' : 'Relative'));
  };
  order.forEach(place);
  unplaced.forEach(place);

  Object.keys(pos).forEach((id) => {
    pos[id].branch = branch.get(id) || 'other';
    pos[id].label = labels.get(id) || 'Relative';
  });
}

// ══════════════════════════════════════════════════════════════
// 4. People NOT connected to the root: their own top-down family trees
// ══════════════════════════════════════════════════════════════
function placeForest(g, comp) {
  const claimed = new Set();
  const branch = new Map();
  const labels = new Map();
  const { buildDesc, placeDesc } = makeDescendantTools(
    g, claimed, branch, labels, () => ['other', 'Not linked yet'],
  );
  const byOrder = (a, b) => g.order.get(a) - g.order.get(b);
  const ordered = comp.slice().sort(byOrder);
  const tops = ordered
    .filter((id) => g.parents[id].length === 0)
    .sort((a, b) => (g.children[b].length - g.children[a].length) || byOrder(a, b));

  const trees = [];
  [...tops, ...ordered].forEach((id) => {
    if (claimed.has(id)) return;
    claimed.add(id);
    trees.push(buildDesc(id, 0, 'forest'));
  });
  const local = {};
  let cur = 0;
  trees.forEach((t) => { placeDesc(t, cur, 0, local); cur += t.w + 0.4; });
  return { pos: local, width: Math.max(1, cur - 0.4) };
}

// ══════════════════════════════════════════════════════════════
// PUBLIC
// ══════════════════════════════════════════════════════════════
export function layoutFamily(nodes, edges, rootId, opts = {}) {
  const result = { positions: {}, groups: [], rootId: null };
  if (!nodes || nodes.length === 0) return result;

  const g = buildGraph(nodes, edges);
  const root = g.byId.has(rootId) ? rootId : (nodes.find((n) => n.is_self) || nodes[0]).id;
  result.rootId = root;

  const comps = componentsOf(g);
  const main = comps.find((c) => c.includes(root));

  const pos = {};
  placeMain(g, root, pos, opts.rootLabel);
  let minX = Infinity;
  let maxX = -Infinity;
  let maxGy = 0;
  main.forEach((id) => {
    const p = pos[id];
    result.positions[id] = { gx: p.x, gy: -p.level, branch: p.branch, label: p.label, detached: false, group: null };
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); maxGy = Math.max(maxGy, -p.level);
  });

  // everyone who is not connected to the root → separate bands underneath
  const detached = comps
    .filter((c) => c !== main)
    .sort((a, b) => (b.length - a.length) || (g.order.get(a[0]) - g.order.get(b[0])));
  if (detached.length) {
    const bands = detached.map((comp) => ({ comp, ...placeForest(g, comp) }));
    const gap = 1;
    const totalW = bands.reduce((s, b) => s + b.width, 0) + gap * (bands.length - 1);
    let cursor = (minX + maxX) / 2 - totalW / 2;
    const rowOffset = maxGy + 2.4;
    bands.forEach((band, i) => {
      const key = `detached-${i}`;
      band.comp.forEach((id) => {
        const p = band.pos[id];
        result.positions[id] = {
          gx: cursor + p.x - 0.0, gy: rowOffset - p.level, branch: 'other',
          label: 'Not linked yet', detached: true, group: key,
        };
      });
      result.groups.push({ key, ids: band.comp });
      cursor += band.width + gap;
    });
  }
  return result;
}
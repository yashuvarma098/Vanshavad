/**
 * FamilyTree.jsx
 * ──────────────
 * Full-page family tree drawn as white profile cards joined by elbow connectors
 * (down → across → down), with click-to-open navigation between family trees.
 *
 * MAIN TREE (default view)
 *   • The logged-in user is the permanent ROOT (green card + ROOT badge).
 *   • FATHER and his whole family line → LEFT (indigo); MOTHER and hers → RIGHT (rose).
 *   • Grandparents above, siblings and spouse beside, children below.
 *   • Positions are calculated from the relationships (utils/familyLayout.js).
 *
 * CLICK ANY CARD → that person's own family tree opens in the SAME area
 *   (parents, grandparents, siblings, spouse, children ... all generations),
 *   fetched from GET /api/tree/member/{id}. This is only a VIEW: the permanent root,
 *   the relationships and the database are never changed.
 *   • "← Back" returns to the main tree instantly (it is kept in memory — no reload).
 *   • The breadcrumb lets you jump back to any earlier person.
 *   • A loading indicator is shown while a tree is being fetched, and a clear message
 *     when a person has no relationships yet.
 *
 * Members not connected to the root yet are shown in a dashed box with a
 * "Link to you" action; grandparents that were linked straight to a grandchild get an
 * "Attach to a parent" action so they appear under the correct parent.
 *
 * LIVE UPDATE: re-fetched when the page opens, on Refresh, and when you return to the tab.
 *
 * API used:  GET /api/tree   GET /api/tree/member/{id}   GET /api/members/{id}
 *            GET /api/photos/{id}   POST /api/members/link (Link to you / Attach)
 */

import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import {
  getFamilyTree, getMemberFamilyTree, getMember, getPhotoUrl, linkRelationship,
  requestAccountLink, getIncomingLinks, decideAccountLink,
} from '../api/services';
import { layoutFamily } from '../utils/familyLayout';

// ══════════════════════════════════════════════════════════════
// GEOMETRY  (pure functions — no React, easy to test)
// ══════════════════════════════════════════════════════════════
export const CARD_W = 150;
export const CARD_H = 112;
export const COL_W  = CARD_W + 54;    // one grid column  (card + gap)
export const ROW_H  = CARD_H + 83;    // one generation row (card + room for connectors)
const PAD       = 60;
const BUS_GAP   = 32;      // how far above a card the horizontal part of a connector runs
const BOX_PAD   = 20;
const BOX_HEAD  = 30;

// Official colour theme (navy / green) with indigo + rose to tell the two sides apart
const THEME = {
  self:       { accent: '#1A7A4C', tint: '#EDF7F2', line: '#1A7A4C' },
  paternal:   { accent: '#4338CA', tint: '#EEF2FF', line: '#4338CA' },
  maternal:   { accent: '#BE185D', tint: '#FDF2F8', line: '#BE185D' },
  spouse:     { accent: '#B45309', tint: '#FFFBEB', line: '#B45309' },
  descendant: { accent: '#0369A1', tint: '#F0F9FF', line: '#0369A1' },
  sibling:    { accent: '#15803D', tint: '#F0FDF4', line: '#15803D' },
  other:      { accent: '#6B7280', tint: '#F3F4F6', line: '#9CA3AF' },
};
const themeOf = (card) => THEME[card.branch] || THEME.other;

const LEGEND = [
  { label: 'You (Root)',    theme: 'self' },
  { label: "Father's side", theme: 'paternal' },
  { label: "Mother's side", theme: 'maternal' },
  { label: 'Spouse',        theme: 'spouse' },
  { label: 'Children',      theme: 'descendant' },
  { label: 'Siblings',      theme: 'sibling' },
];

const MALE_RELATIONS   = ['Father', 'Son', 'Brother', 'Grandfather', 'Grandson', 'Uncle', 'Nephew', 'Spouse'];
const FEMALE_RELATIONS = ['Mother', 'Daughter', 'Sister', 'Grandmother', 'Granddaughter', 'Aunt', 'Niece', 'Spouse'];
const relationsFor = (gender) => (
  gender === 'Male' ? MALE_RELATIONS : gender === 'Female' ? FEMALE_RELATIONS
    : Array.from(new Set([...MALE_RELATIONS, ...FEMALE_RELATIONS]))
);

/**
 * Turns the API's nodes + edges into card positions and connector paths.
 * Returns { width, height, cards, paths, captions, boxes, byId, rootId }.
 */
export function buildGeometry(nodes, edges, rootId, opts = {}) {
  const empty = { width: 0, height: 0, cards: [], paths: [], captions: [], boxes: [], byId: {}, rootId: null };
  if (!nodes || nodes.length === 0) return empty;

  // 1) positions from the relationship hierarchy
  const lay = layoutFamily(nodes, edges, rootId, opts);
  const cards = nodes.map((n) => {
    const p  = lay.positions[n.id];
    const cx = p.gx * COL_W;
    const cy = p.gy * ROW_H;
    return { ...n, branch: p.branch, relation: p.label, detached: p.detached, group: p.group,
             isFocus: n.id === lay.rootId,
             cx, cy, left: cx - CARD_W / 2, top: cy - CARD_H / 2 };
  });

  // 2) dashed boxes around people who are not connected to the root yet
  const boxes = lay.groups.map((gr) => {
    const m = cards.filter((c) => c.group === gr.key);
    const left   = Math.min(...m.map((c) => c.left)) - BOX_PAD;
    const right  = Math.max(...m.map((c) => c.left + CARD_W)) + BOX_PAD;
    const top    = Math.min(...m.map((c) => c.top)) - BOX_PAD - BOX_HEAD;
    const bottom = Math.max(...m.map((c) => c.top + CARD_H)) + BOX_PAD;
    return { key: gr.key, left, top, width: right - left, height: bottom - top, count: m.length };
  });

  // 3) "FATHER'S SIDE" / "MOTHER'S SIDE" captions above the top row of the main tree
  const main = cards.filter((c) => !c.detached);
  const topOfMain = Math.min(...main.map((c) => c.top));
  const captions = [];
  [['paternal', "◄  FATHER'S SIDE"], ['maternal', "MOTHER'S SIDE  ►"]].forEach(([side, text]) => {
    const group = main.filter((c) => c.branch === side);
    if (!group.length) return;
    const cx = (Math.min(...group.map((c) => c.cx)) + Math.max(...group.map((c) => c.cx))) / 2;
    captions.push({ key: side, text, cx, top: topOfMain - 66,
                    color: THEME[side].accent, bg: THEME[side].tint });
  });

  // 4) canvas size, then shift everything so it starts at (PAD, PAD)
  const lefts   = [...cards.map((c) => c.left),  ...boxes.map((b) => b.left)];
  const rights  = [...cards.map((c) => c.left + CARD_W), ...boxes.map((b) => b.left + b.width)];
  const tops    = [...cards.map((c) => c.top),   ...boxes.map((b) => b.top), ...captions.map((c) => c.top)];
  const bottoms = [...cards.map((c) => c.top + CARD_H + 12), ...boxes.map((b) => b.top + b.height)];
  const minX = Math.min(...lefts), maxX = Math.max(...rights);
  const minY = Math.min(...tops),  maxY = Math.max(...bottoms);
  const dx = PAD - minX;
  const dy = PAD - minY;
  cards.forEach((c) => { c.cx += dx; c.cy += dy; c.left += dx; c.top += dy; });
  boxes.forEach((b) => { b.left += dx; b.top += dy; });
  captions.forEach((c) => { c.cx += dx; c.top += dy; });
  const width  = (maxX - minX) + 2 * PAD;
  const height = (maxY - minY) + 2 * PAD;

  // 5) connectors — always elbows: down → across → down
  const byId = {};
  cards.forEach((c) => { byId[c.id] = c; });
  const hasParent = new Set();
  (edges || []).forEach((e) => {
    if (e.kind === 'parent' && byId[e.from] && byId[e.to]) hasParent.add(e.to);
  });

  // upper card → lower card
  const elbow = (a, b) => {
    const aBottom = a.cy + CARD_H / 2;
    const bTop    = b.cy - CARD_H / 2;
    if (aBottom + 16 >= bTop) return null;
    const busY = Math.max(bTop - BUS_GAP, aBottom + 14);
    return `M ${a.cx} ${aBottom} V ${busY} H ${b.cx} V ${bTop}`;
  };
  // cards on the same row: a stub up from each card and one bar across the top
  const bracket = (list) => {
    const busY = Math.min(...list.map((c) => c.top)) - BUS_GAP;
    const xs = list.map((c) => c.cx);
    return `${list.map((c) => `M ${c.cx} ${c.top} V ${busY}`).join(' ')} M ${Math.min(...xs)} ${busY} H ${Math.max(...xs)}`;
  };

  // grandparent / grandchild links that are ALSO drawn through the parents need no extra line
  const childrenOf = new Map();
  (edges || []).forEach((e) => {
    if (e.kind !== 'parent') return;
    if (!childrenOf.has(e.from)) childrenOf.set(e.from, []);
    childrenOf.get(e.from).push(e.to);
  });
  const viaParents = (x, y) => (
    (childrenOf.get(x) || []).some((p) => (childrenOf.get(p) || []).includes(y))
    || (childrenOf.get(y) || []).some((p) => (childrenOf.get(p) || []).includes(x))
  );

  const paths = [];
  (edges || []).forEach((e, i) => {
    const a = byId[e.from];
    const b = byId[e.to];
    if (!a || !b) return;
    const key = `${e.kind}-${e.from}-${e.to}-${i}`;

    if (e.kind === 'parent') {
      const d = elbow(a, b);
      if (d) paths.push({ key, d, color: themeOf(a).line, width: 2 });
    } else if (e.kind === 'spouse') {
      const color = '#B45309';
      if (Math.abs(a.cy - b.cy) < 1) {
        const [l, r] = a.cx < b.cx ? [a, b] : [b, a];
        if (r.cx - l.cx <= COL_W * 1.01) {               // next to each other: one short marriage line
          paths.push({ key, color, width: 2, d: `M ${l.cx + CARD_W / 2} ${l.cy} H ${r.cx - CARD_W / 2}` });
        } else {
          paths.push({ key, color, width: 2, dash: '6 4', d: bracket([l, r]) });
        }
      } else {
        const [up, low] = a.cy < b.cy ? [a, b] : [b, a];
        const d = elbow(up, low);
        if (d) paths.push({ key, d, color, width: 2, dash: '6 4' });
      }
    } else if (e.kind === 'other' && Math.abs(a.cy - b.cy) >= 1 && !viaParents(e.from, e.to)) {   // grandparent / uncle / nephew links
      const [up, low] = a.cy < b.cy ? [a, b] : [b, a];
      const d = elbow(up, low);
      if (d) paths.push({ key, d, color: '#9CA3AF', width: 1.4, dash: '2 4' });
    }
  });

  // brothers & sisters hang from ONE bar (no line between every pair);
  // skipped when all of them already hang from their parents
  const root = new Map();
  const find = (x) => { let r = x; while (root.has(r) && root.get(r) !== r) r = root.get(r); return r; };
  const sibIds = new Set();
  (edges || []).filter((e) => e.kind === 'sibling' && byId[e.from] && byId[e.to]).forEach((e) => {
    sibIds.add(e.from); sibIds.add(e.to);
    const ra = find(e.from);
    const rb = find(e.to);
    if (ra !== rb) root.set(ra, rb);
  });
  const sibGroups = new Map();
  sibIds.forEach((id) => {
    const r = find(id);
    if (!sibGroups.has(r)) sibGroups.set(r, []);
    sibGroups.get(r).push(byId[id]);
  });
  sibGroups.forEach((list) => {
    const rowsOf = {};
    list.forEach((c) => {
      const k = Math.round(c.cy);
      if (!rowsOf[k]) rowsOf[k] = [];
      rowsOf[k].push(c);
    });
    Object.values(rowsOf).forEach((row) => {
      if (row.length < 2 || row.every((c) => hasParent.has(c.id))) return;
      paths.push({ key: `sib-${row[0].id}`, d: bracket(row), color: '#15803D', width: 2 });
    });
  });

  return { width, height, cards, paths, captions, boxes, byId, rootId: lay.rootId };
}

function computeFit(viewport, width, height) {
  if (!viewport || !width || !height) return 1;
  const z = Math.min((viewport.clientWidth - 24) / width,
                     (viewport.clientHeight - 24) / height, 1);
  return Math.max(0.35, Math.round(z * 100) / 100);
}

// ══════════════════════════════════════════════════════════════
// CARD + CANVAS
// ══════════════════════════════════════════════════════════════
function CrownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 18h18l1-11-5 4-5-7-5 7-5-4 1 11z" />
      <rect x="3" y="19.5" width="18" height="2.5" rx="1" />
    </svg>
  );
}

function OpenIcon({ color }) {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="5" r="2.5" /><circle cx="5" cy="19" r="2.5" /><circle cx="19" cy="19" r="2.5" />
      <path d="M12 7.5v4M12 11.5H5v5M12 11.5h7v5" />
    </svg>
  );
}

function NodeCard({ card, selected, onSelect }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const [hover, setHover] = useState(false);
  const theme     = THEME[card.branch] || THEME.other;
  const isRoot    = !!card.is_self;                    // the permanent root of the main tree
  const isFocus   = !!card.isFocus;                    // the person whose tree is being shown
  const clickable = !isFocus;                          // click = open that person's family tree
  const fullName  = `${card.first_name || ''} ${card.last_name || ''}`.trim();
  const initials  = `${(card.first_name || '?')[0]}${(card.last_name || '')[0] || ''}`.toUpperCase();
  const showPhoto = !!card.photo_url && !photoFailed;
  const lifted    = clickable && hover;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={isRoot && clickable ? `Back to ${fullName}'s main tree` : clickable ? `Open ${fullName}'s family tree` : `${fullName} — currently shown`}
      title={clickable ? `Click to open ${fullName}'s family tree` : `${fullName} — ${card.relation}`}
      onClick={() => onSelect(card.id)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(card.id); } }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'absolute', left: card.left, top: card.top,
        width: CARD_W, height: CARD_H, boxSizing: 'border-box', zIndex: lifted ? 3 : 1,
        background: isRoot || isFocus ? theme.tint : '#fff',
        border: `${isRoot || isFocus ? 2 : 1.5}px solid ${theme.accent}`,
        borderTop: `5px solid ${theme.accent}`,
        borderRadius: 12,
        boxShadow: selected || lifted
          ? `0 0 0 3px ${theme.accent}33, 0 8px 18px rgba(13,43,85,0.20)`
          : '0 1px 4px rgba(13,43,85,0.10)',
        transform: lifted ? 'translateY(-3px)' : 'none',
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: '8px 8px 0', cursor: clickable ? 'pointer' : 'default', outline: 'none',
        transition: 'box-shadow 0.15s, transform 0.15s',
      }}
    >
      {/* "opens a tree" marker */}
      {clickable && (
        <div style={{
          position: 'absolute', top: -9, right: -9, width: 20, height: 20, borderRadius: '50%',
          background: lifted ? theme.accent : '#fff', border: `1.5px solid ${theme.accent}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
        }}>
          <OpenIcon color={lifted ? '#fff' : theme.accent} />
        </div>
      )}

      {/* avatar */}
      <div style={{
        width: 44, height: 44, borderRadius: '50%', overflow: 'hidden', flexShrink: 0,
        background: theme.tint, border: `2px solid ${theme.accent}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: theme.accent, fontWeight: 700, fontSize: 15,
      }}>
        {showPhoto
          ? <img src={getPhotoUrl(card.id)} alt={fullName}
              onError={() => setPhotoFailed(true)}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : initials}
      </div>

      {/* name */}
      <div style={{
        marginTop: 6, fontSize: 13, fontWeight: 600, color: '#0D2B55', maxWidth: CARD_W - 16,
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
        {fullName}
      </div>

      {/* relation */}
      <div style={{
        marginTop: 1, fontSize: 11, fontWeight: 600, color: theme.accent, maxWidth: CARD_W - 16,
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
        {card.relation}
      </div>

      {/* ROOT badge (permanent root) — or VIEWING badge for the person whose tree is open */}
      {(isRoot || isFocus) && (
        <div style={{
          position: 'absolute', bottom: -11, left: '50%', transform: 'translateX(-50%)',
          background: isRoot ? '#1A7A4C' : '#0D2B55', color: '#fff', borderRadius: 999, padding: '2px 10px',
          fontSize: 10, fontWeight: 700, letterSpacing: 0.8,
          display: 'flex', alignItems: 'center', gap: 4, boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
        }}>
          {isRoot ? <><CrownIcon /> ROOT</> : 'VIEWING'}
        </div>
      )}
    </div>
  );
}

export function TreeCanvas({ geometry, selectedId, onSelect }) {
  const { width, height, cards, paths, captions, boxes } = geometry;
  return (
    <div style={{ position: 'relative', width, height }}>
      {boxes.map((b) => (
        <div key={b.key} style={{
          position: 'absolute', left: b.left, top: b.top, width: b.width, height: b.height,
          boxSizing: 'border-box', border: '1.5px dashed #9CA3AF', borderRadius: 16,
          background: 'rgba(243,244,246,0.55)', zIndex: 0, pointerEvents: 'none',
        }}>
          <div style={{
            padding: '9px 14px', fontSize: 11, fontWeight: 700, letterSpacing: 0.6, color: '#6B7280',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            NOT LINKED TO YOU YET · {b.count} {b.count === 1 ? 'PERSON' : 'PEOPLE'}
          </div>
        </div>
      ))}
      <svg width={width} height={height}
        style={{ position: 'absolute', left: 0, top: 0, zIndex: 0, pointerEvents: 'none' }}>
        {paths.map((p) => (
          <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth={p.width}
            strokeDasharray={p.dash} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>

      {captions.map((c) => (
        <div key={c.key} style={{
          position: 'absolute', left: c.cx, top: c.top, transform: 'translateX(-50%)', zIndex: 1,
          background: c.bg, color: c.color, border: `1px solid ${c.color}`, borderRadius: 999,
          padding: '4px 14px', fontSize: 11, fontWeight: 700, letterSpacing: 0.8, whiteSpace: 'nowrap',
        }}>
          {c.text}
        </div>
      ))}

      {cards.map((card) => (
        <NodeCard key={card.id} card={card} selected={card.id === selectedId} onSelect={onSelect} />
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// PAGE
// ══════════════════════════════════════════════════════════════
const nameOf = (card) => (card ? `${card.first_name || ''} ${card.last_name || ''}`.trim() : '');

export default function FamilyTree({ onNavigate }) {
  const viewportRef  = useRef(null);
  const cacheRef     = useRef(new Map());      // member id → that member's family-tree payload
  const trailRef     = useRef([]);
  const lastFocusRef = useRef(null);
  const viewDataRef  = useRef(null);

  const [treeData,     setTreeData]     = useState(null);   // the MAIN tree — navigation never changes it
  const [trail,        setTrail]        = useState([]);     // [] = main tree, otherwise [{ id, name }, ...]
  const [viewData,     setViewData]     = useState(null);   // payload of the member being viewed
  const [viewLoading,  setViewLoading]  = useState(null);   // { id, name } while a tree is being fetched
  const [viewError,    setViewError]    = useState('');
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);
  const [error,        setError]        = useState('');
  const [panelMember,  setPanelMember]  = useState(null);
  const [panelLoading, setPanelLoading] = useState(false);
  const [reloadTick,   setReloadTick]   = useState(0);
  const [zoom,         setZoom]         = useState(1);
  const [incoming,     setIncoming]     = useState(null);   // requests addressed to ME

  trailRef.current = trail;

  viewDataRef.current = viewData;

  const mainRootId   = treeData?.root_id || null;                        // the permanent root (you)
  const inMemberView = trail.length > 0 && !!viewData;
  const focusId      = inMemberView ? viewData.root_id : mainRootId;     // centre of what is on screen

  // the MAIN tree is rebuilt only when the main data reloads — never by clicking around
  const mainGeometry = useMemo(
    () => buildGeometry(treeData?.nodes, treeData?.edges, mainRootId),
    [treeData, mainRootId]
  );
  // what is on screen: the main tree, or ONE member's family tree with that member in the centre
  const geometry = useMemo(() => {
    if (!inMemberView) return mainGeometry;
    return buildGeometry(viewData.nodes, viewData.edges, focusId,
      { rootLabel: viewData.center_label || 'Selected member' });
  }, [inMemberView, viewData, focusId, mainGeometry]);
  const { width: gw, height: gh } = geometry;

  // ── member details (side panel) — always for the person in the centre ──
  const loadMember = useCallback(async (id, quiet) => {
    if (!id) return;
    const node = (viewDataRef.current?.nodes || []).find((n) => n.id === id);
    if (node && node.profile) {                   // a member of someone else's account: shared names only
      setPanelMember({ id, ...node.profile, is_self: node.is_self, relations: [] });
      setPanelLoading(false);
      return;
    }
    if (!quiet) setPanelLoading(true);
    try {
      setPanelMember(await getMember(id));
    } catch {
      if (!quiet) setPanelMember(null);
    } finally {
      setPanelLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!focusId) return;
    const changed = lastFocusRef.current !== focusId;
    lastFocusRef.current = focusId;
    loadMember(focusId, !changed);               // quiet re-fetch when only the data refreshed
  }, [focusId, reloadTick, loadMember]);

  // ── the main tree ─────────────────────────────────────────
  const loadTree = useCallback(async (silent) => {
    try {
      const data = await getFamilyTree();
      cacheRef.current.clear();                  // cached member trees may be out of date now
      setTreeData(data);
      setError('');
      setReloadTick((t) => t + 1);
      // keep an open member tree fresh too (e.g. after a new relative was added)
      const last = trailRef.current[trailRef.current.length - 1];
      if (last) {
        try {
          const fresh = await getMemberFamilyTree(last.id);
          cacheRef.current.set(last.id, fresh);
          setViewData(fresh);
        } catch {
          setTrail([]);                          // that member no longer exists → back to the main tree
          setViewData(null);
        }
      }
    } catch {
      if (!silent) setError('Failed to load family tree. Please refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadTree(false); }, [loadTree]);

  // requests other accounts have sent ME (re-read after every reload / decision)
  useEffect(() => {
    let alive = true;
    getIncomingLinks().then((d) => { if (alive) setIncoming(d); }).catch(() => { if (alive) setIncoming(null); });
    return () => { alive = false; };
  }, [reloadTick]);

  // live update: refetch when the user returns to this tab (e.g. after adding a member)
  useEffect(() => {
    const onReturn = () => { if (document.visibilityState === 'visible') loadTree(true); };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [loadTree]);

  // ── navigation ────────────────────────────────────────────
  const goMain = useCallback(() => {             // restore the original tree — nothing is re-fetched
    setTrail([]);
    setViewData(null);
    setViewError('');
  }, []);

  const goBack = useCallback(async () => {      // one step back = the PREVIOUS tree
    const t = trailRef.current;
    if (t.length <= 1) { goMain(); return; }
    const prev = t[t.length - 2];
    setViewError('');
    setViewLoading({ id: prev.id, name: prev.name });
    try {
      let data = cacheRef.current.get(prev.id);
      if (!data) {
        data = await getMemberFamilyTree(prev.id);
        cacheRef.current.set(prev.id, data);
      }
      setTrail(t.slice(0, -1));
      setViewData(data);
    } catch (err) {
      const d = err.response?.data?.detail;
      setViewError(typeof d === 'string' ? d : `Could not load ${prev.name}'s family tree. Please try again.`);
    } finally {
      setViewLoading(null);
    }
  }, [goMain]);

  const openMember = useCallback(async (id) => {
    if (!id || id === focusId || viewLoading) return;
    if (geometry.byId[id]?.is_self) { goMain(); return; }   // the logged-in user (ROOT) = back to the main tree
    const name = nameOf(geometry.byId[id]) || 'this member';
    setViewError('');
    setViewLoading({ id, name });
    try {
      let data = cacheRef.current.get(id);
      if (!data) {
        data = await getMemberFamilyTree(id);
        cacheRef.current.set(id, data);
      }
      const at = trail.findIndex((t) => t.id === id);   // already in the trail → cut back to it (no loops)
      setTrail(at >= 0 ? trail.slice(0, at + 1) : [...trail, { id, name }]);
      setViewData(data);
    } catch (err) {
      const d = err.response?.data?.detail;
      setViewError(typeof d === 'string' ? d : `Could not load ${name}'s family tree. Please try again.`);
    } finally {
      setViewLoading(null);
    }
  }, [focusId, mainRootId, viewLoading, geometry, trail, goMain]);

  useEffect(() => {                              // Esc = Back
    const onKey = (e) => { if (e.key === 'Escape' && trailRef.current.length) goBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goBack]);

  // fit the whole tree on screen whenever its size changes or the window is resized
  useLayoutEffect(() => {
    const fit = () => setZoom(computeFit(viewportRef.current, gw, gh));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [gw, gh]);

  const handleRefresh = () => { setRefreshing(true); loadTree(false); };
  const zoomIn  = () => setZoom((z) => Math.min(1.6, Math.round((z + 0.15) * 100) / 100));
  const zoomOut = () => setZoom((z) => Math.max(0.3, Math.round((z - 0.15) * 100) / 100));
  const zoomFit = () => setZoom(computeFit(viewportRef.current, gw, gh));

  if (loading) return <LoadingScreen />;
  if (error && !treeData) return <ErrorScreen message={error} />;

  const shown        = geometry.cards.length;
  const total        = inMemberView ? shown : (treeData?.total_members || 0);
  const mainRootName = nameOf(mainGeometry.byId[mainRootId]) || 'My';
  const focusName    = nameOf(geometry.byId[focusId]);
  const noRelations  = inMemberView && shown <= 1;

  return (
    <div style={styles.page}>

      {/* Header */}
      <div style={styles.header}>
        <div>
          {inMemberView && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button style={styles.backBtn} onClick={goBack} title="Back to the previous tree (Esc)">
                ← Back to {trail.length > 1 ? `${trail[trail.length - 2].name}'s` : `${mainRootName}'s`} tree
              </button>
              {trail.length > 1 && (
                <button style={styles.backBtn} onClick={goMain} title="Back to the main family tree">
                  Main tree
                </button>
              )}
            </div>
          )}
          <h1 style={styles.title}>{inMemberView ? `${focusName}'s family tree` : 'Family tree'}</h1>
          <p style={styles.sub}>
            {inMemberView
              ? `${viewData.source === 'linked_account'
                  ? `${focusName}'s own family tree, exactly as stored in their account`
                  : `Relationships stored for ${focusName}`} · ${total} member${total === 1 ? '' : 's'}`
              : `${total} member${total === 1 ? '' : 's'} · Click any card to open that person's family tree`}
          </p>
          {inMemberView && viewData.notice && <p style={styles.notice}>{viewData.notice}</p>}
          {trail.length > 1 && (
            <div style={styles.crumbs}>
              <button style={styles.crumbBtn} onClick={goMain}>{mainRootName}'s tree</button>
              {trail.map((t, i) => (
                <span key={t.id}>
                  {' › '}
                  <button
                    style={{ ...styles.crumbBtn, fontWeight: i === trail.length - 1 ? 700 : 500 }}
                    disabled={i === trail.length - 1}
                    onClick={() => openMember(t.id)}
                  >
                    {t.name}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
        <div style={styles.headerRight}>
          <button style={styles.iconBtn} onClick={handleRefresh} title="Refresh tree">
            {refreshing ? '…' : '↻'}
          </button>
          <button style={styles.iconBtn} onClick={zoomIn}  title="Zoom in">+</button>
          <button style={styles.iconBtn} onClick={zoomOut} title="Zoom out">−</button>
          <button style={styles.iconBtn} onClick={zoomFit} title="Fit to screen">⤢</button>
          {onNavigate && (
            <button style={styles.addBtn} onClick={() => onNavigate('Add member')}>
              + Add member
            </button>
          )}
        </div>
      </div>

      {!inMemberView && incoming && incoming.requests.some((r) => r.status === 'pending' || r.status === 'approved') && (
        <IncomingRequests data={incoming} onChanged={() => loadTree(false)} />
      )}

      <div style={styles.body}>
        {/* Tree */}
        <div style={styles.treeWrap}>
          <div ref={viewportRef} style={styles.viewport}>
            <div style={{ width: gw * zoom, height: gh * zoom, margin: 'auto', position: 'relative', flexShrink: 0 }}>
              <div style={{ position: 'absolute', left: 0, top: 0, width: gw, height: gh,
                            transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
                <TreeCanvas geometry={geometry} selectedId={focusId} onSelect={openMember} />
              </div>
            </div>
          </div>

          {/* Loading indicator while another member's tree is fetched */}
          {viewLoading && (
            <div style={styles.loadingOverlay} role="status" aria-live="polite">
              <style>{'@keyframes vt-spin { to { transform: rotate(360deg); } }'}</style>
              <div style={styles.spinRing} />
              <div style={{ marginTop: 12, fontSize: 13, color: '#0D2B55', fontWeight: 600 }}>
                Loading {viewLoading.name}'s family tree…
              </div>
            </div>
          )}

          {/* Error while fetching — the tree on screen stays as it was */}
          {viewError && (
            <div style={styles.errorBanner} role="alert">
              <span>{viewError}</span>
              <button style={styles.errorClose} onClick={() => setViewError('')} aria-label="Dismiss">✕</button>
            </div>
          )}

          {/* Legend */}
          <div style={styles.legend}>
            {LEGEND.map(({ label, theme }) => (
              <div key={label} style={styles.legendItem}>
                <div style={{ ...styles.legendDot, background: THEME[theme].tint, borderColor: THEME[theme].accent }} />
                <span>{label}</span>
              </div>
            ))}
          </div>

          {/* Messages */}
          {noRelations ? (
            <div style={styles.hint}>
              No family relationships are available for <strong>{focusName}</strong> yet.
              Add their parents, spouse or children from <strong>Add member</strong>.
              <button style={styles.hintBtn} onClick={goMain}>← Back to {mainRootName}'s tree</button>
            </div>
          ) : !inMemberView && (total <= 1 || geometry.boxes.length > 0) ? (
            <div style={styles.hint}>
              {geometry.boxes.length > 0 ? (
                <>
                  Some members are <strong>not linked to you yet</strong> (dashed box). Click a person,
                  then press <strong>Link to you</strong> and their whole family joins your tree.
                </>
              ) : (
                <>
                  Your tree starts with you. Add your <strong>father</strong> (shown on the left) and your{' '}
                  <strong>mother</strong> (shown on the right).
                  {onNavigate && (
                    <button style={styles.hintBtn} onClick={() => onNavigate('Add member')}>
                      Add member →
                    </button>
                  )}
                </>
              )}
            </div>
          ) : null}
        </div>

        {/* Side panel — details of the person in the centre of the tree */}
        <div style={styles.panel}>
          {panelLoading ? (
            <div style={styles.panelCenter}><div style={styles.spinner}>⏳</div></div>
          ) : panelMember ? (
            <>
              <MemberPanel member={panelMember} relationLabel={geometry.byId[panelMember.id]?.relation} />
              {mainGeometry.byId[panelMember.id]?.detached && (
                <LinkToYou
                  key={`link-${panelMember.id}`}
                  person={panelMember}
                  rootId={mainRootId}
                  onLinked={() => loadTree(false)}
                />
              )}
              {inMemberView && viewData.source === 'own_account' &&
                ['not_acknowledged', 'no_mobile', 'no_account', 'declined', 'pending'].includes(viewData.link_status) && (
                <AccountLinkBox
                  key={`acct-${viewData.root_id}-${viewData.link_status}`}
                  memberId={viewData.root_id}
                  name={focusName}
                  status={viewData.link_status}
                  onDone={() => loadTree(false)}
                />
              )}
              <AttachGrandparent
                key={`gp-${panelMember.id}`}
                person={panelMember}
                tree={treeData}
                onLinked={() => loadTree(false)}
              />
            </>
          ) : (
            <div style={styles.panelCenter}>
              <div style={{ fontSize: '36px', marginBottom: '10px' }}>👆</div>
              <p style={{ color: '#9CA3AF', fontSize: '13px', textAlign: 'center' }}>
                Click any card in the tree to open that person's family tree
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Member detail panel ───────────────────────────────────────
function MemberPanel({ member, relationLabel }) {
  const fullName = `${member.first_name} ${member.last_name}`;
  const initials = `${member.first_name[0]}${(member.last_name || '')[0] || ''}`.toUpperCase();

  return (
    <div style={{ padding: '18px' }}>
      {/* Avatar + name */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
        <div style={styles.panelAvatar}>{initials}</div>
        <div>
          <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: '15px' }}>{fullName}</div>
          <div style={{ color: '#1A7A4C', fontSize: '12px' }}>
            {member.is_self ? 'You (root of the tree)' : (relationLabel || 'Member')}
          </div>
        </div>
      </div>

      {/* Details */}
      {[
        { l: 'Gender',       v: member.gender },
        { l: 'Date of birth',v: member.dob || '—' },
        { l: 'Occupation',   v: member.occupation || '—' },
        { l: 'Status',       v: member.status },
        { l: 'Location',     v: [member.city, member.state].filter(Boolean).join(', ') || '—' },
        { l: 'Mobile',       v: member.mobile || '—' },
        { l: 'Email',        v: member.email  || '—' },
      ].map(({ l, v }) => (
        <div key={l} style={styles.panelRow}>
          <span style={styles.panelLabel}>{l}</span>
          <span style={styles.panelValue}>{v}</span>
        </div>
      ))}

      {/* Relations */}
      {member.relations?.length > 0 && (
        <div style={{ marginTop: '14px' }}>
          <p style={{ fontSize: '12px', fontWeight: 600, color: '#0D2B55', marginBottom: '8px' }}>
            Linked relationships ({member.relations.length})
          </p>
          {member.relations.map((r, i) => (
            <div key={i} style={styles.relChip}>
              {r.relation_type}
            </div>
          ))}
        </div>
      )}

      {member.notes && (
        <div style={{ marginTop: '14px', padding: '10px', background: '#F9FAFB', borderRadius: '8px', fontSize: '12px', color: '#6B7280' }}>
          <strong style={{ color: '#374151' }}>Notes:</strong> {member.notes}
        </div>
      )}
    </div>
  );
}

// ── Attach an unlinked member (and their whole family) to the logged-in user ──
function LinkToYou({ person, rootId, onLinked }) {
  const [relation, setRelation] = useState('');
  const [busy, setBusy]         = useState(false);
  const [msg, setMsg]           = useState(null);

  const submit = async () => {
    if (!relation || !rootId) return;
    setBusy(true);
    setMsg(null);
    try {
      // "person is <relation> of you"
      await linkRelationship(person.id, rootId, relation);
      setMsg({ ok: true, text: 'Linked! Updating your tree…' });
      onLinked();
    } catch (err) {
      const d = err.response?.data?.detail;
      setMsg({ ok: false, text: typeof d === 'string' ? d : 'Could not link this member. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={styles.linkBox}>
      <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: '13px', marginBottom: '4px' }}>
        Not linked to your tree yet
      </div>
      <p style={{ fontSize: '12px', color: '#6B7280', lineHeight: 1.6, margin: '0 0 10px' }}>
        {person.first_name} belongs to a family that is not connected to you. Choose how{' '}
        {person.first_name} is related to you — their whole family then joins your tree
        (father's side on the left, mother's side on the right).
      </p>
      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
        {person.first_name} is my…
      </label>
      <select
        value={relation}
        onChange={(e) => setRelation(e.target.value)}
        style={styles.linkSelect}
      >
        <option value="">Select relation</option>
        {relationsFor(person.gender).map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      {msg && (
        <div style={{ fontSize: '12px', margin: '8px 0 0', color: msg.ok ? '#065F46' : '#DC2626' }}>
          {msg.text}
        </div>
      )}
      <button
        onClick={submit}
        disabled={!relation || busy}
        style={{ ...styles.linkBtn, opacity: !relation || busy ? 0.6 : 1 }}
      >
        {busy ? 'Linking…' : 'Link to you'}
      </button>
    </div>
  );
}

// ── Ask the REGISTERED ACCOUNT behind a member to share its tree ───────────────────────
function AccountLinkBox({ memberId, name, status, onDone }) {
  const first = (name || 'this person').split(' ')[0];
  const needsMobile = status === 'no_mobile' || status === 'no_account';
  const [mobile, setMobile] = useState('');
  const [busy, setBusy]     = useState(false);
  const [msg, setMsg]       = useState(null);

  const send = async () => {
    if (needsMobile && !/^\d{10}$/.test(mobile)) {
      setMsg({ ok: false, text: `Enter ${first}'s 10-digit registered mobile number.` });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await requestAccountLink(memberId, needsMobile ? mobile : undefined);
      setMsg({ ok: true, text: r.status === 'approved' ? 'Linked! Opening their tree…'
        : `Request sent. ${first} will see it in their own account and can allow it.` });
      onDone();
    } catch (err) {
      const d = err.response?.data?.detail;
      setMsg({ ok: false, text: typeof d === 'string' ? d : 'Could not send the request. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  if (status === 'pending') {
    return (
      <div style={styles.linkBox}>
        <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: '13px', marginBottom: '4px' }}>
          Waiting for {first} to allow it
        </div>
        <p style={{ fontSize: '12px', color: '#6B7280', lineHeight: 1.6, margin: 0 }}>
          Your request was sent. When {first} allows it from their own account, their family tree opens here.
        </p>
        <button style={{ ...styles.linkBtn, background: '#fff', color: '#0D2B55', border: '1px solid #0D2B55' }}
          onClick={onDone}>Check again</button>
      </div>
    );
  }
  return (
    <div style={styles.linkBox}>
      <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: '13px', marginBottom: '4px' }}>
        Open {first}'s own family tree
      </div>
      <p style={{ fontSize: '12px', color: '#6B7280', lineHeight: 1.6, margin: '0 0 10px' }}>
        {status === 'declined'
          ? `${first} has not allowed access. You can send a new request.`
          : `${first} must allow it first. Your request appears in their own account.`}
      </p>
      {needsMobile && (
        <>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
            {first}'s registered mobile number
          </label>
          <input
            value={mobile}
            inputMode="numeric"
            maxLength={10}
            placeholder="10-digit mobile"
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
            style={styles.linkSelect}
          />
        </>
      )}
      {msg && <div style={{ fontSize: '12px', margin: '8px 0 0', color: msg.ok ? '#065F46' : '#DC2626' }}>{msg.text}</div>}
      <button onClick={send} disabled={busy} style={{ ...styles.linkBtn, opacity: busy ? 0.6 : 1 }}>
        {busy ? 'Sending…' : 'Send request'}
      </button>
    </div>
  );
}

// ── Requests addressed to ME: allow / decline / stop sharing ───────────────────────────
function IncomingRequests({ data, onChanged }) {
  const [picked, setPicked] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [error, setError]   = useState('');

  const decide = async (r, action) => {
    setBusyId(r.link_id);
    setError('');
    try {
      await decideAccountLink(r.link_id, action, action === 'allow' ? (picked[r.link_id] ?? r.target_member_id) : undefined);
      onChanged();
    } catch (err) {
      const d = err.response?.data?.detail;
      setError(typeof d === 'string' ? d : 'Could not save your choice. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  // one row per requesting account
  const seen = new Set();
  const rows = data.requests.filter((r) => {
    const key = `${r.requester_name}|${r.requester_hint}|${r.status}`;
    if (seen.has(key) || !(r.status === 'pending' || r.status === 'approved')) return false;
    seen.add(key);
    return true;
  });

  return (
    <div style={styles.requestsBar} role="region" aria-label="Family tree requests">
      {rows.map((r) => (
        <div key={r.link_id} style={styles.requestRow}>
          {r.status === 'pending' ? (
            <>
              <div style={{ flex: 1, minWidth: '260px' }}>
                <strong>{r.requester_name}</strong> ({r.requester_hint}) lists you
                {r.listed_as ? <> as <strong>{r.listed_as}</strong></> : null} and asks to view your family tree.
                <div style={{ fontSize: '12px', color: '#6B7280', marginTop: '2px' }}>
                  Only names, gender, work and place are shared — never phone numbers or dates of birth.
                </div>
              </div>
              <label style={{ fontSize: '12px', color: '#374151' }}>
                Which of your members is {r.requester_name.split(' ')[0]}?{' '}
                <select
                  value={picked[r.link_id] ?? r.target_member_id ?? ''}
                  onChange={(e) => setPicked({ ...picked, [r.link_id]: e.target.value })}
                  style={{ ...styles.linkSelect, width: 'auto', padding: '5px 8px' }}
                >
                  <option value="">Not in my tree</option>
                  {data.my_members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.is_self ? ' (you)' : ''}</option>)}
                </select>
              </label>
              <button style={styles.reqAllow} disabled={busyId === r.link_id} onClick={() => decide(r, 'allow')}>Allow</button>
              <button style={styles.reqDecline} disabled={busyId === r.link_id} onClick={() => decide(r, 'decline')}>Decline</button>
            </>
          ) : (
            <>
              <div style={{ flex: 1 }}>
                Sharing your family tree with <strong>{r.requester_name}</strong>.
              </div>
              <button style={styles.reqDecline} disabled={busyId === r.link_id} onClick={() => decide(r, 'revoke')}>Stop sharing</button>
            </>
          )}
        </div>
      ))}
      {error && <div style={{ color: '#DC2626', fontSize: '12px', marginTop: '6px' }}>{error}</div>}
    </div>
  );
}

// ── Grandparents that were added with the "Grandfather / Grandmother" relation are linked
//    directly to the grandchild, not to a parent — so the tree cannot tell whose parent they
//    are. This finds those cases so they can be attached to the right parent.
const GRAND_UP   = { Grandfather: true, Grandmother: true };      // "from is Grandfather of to"
const GRAND_DOWN = { Grandson: true, Granddaughter: true };       // "from is Grandson of to"

export function grandparentGaps(personId, tree) {
  if (!tree || !tree.nodes) return [];
  const nodes = Object.fromEntries(tree.nodes.map((n) => [n.id, n]));
  const parentsOf = {};
  (tree.edges || []).filter((e) => e.kind === 'parent').forEach((e) => {
    if (!parentsOf[e.to]) parentsOf[e.to] = [];
    parentsOf[e.to].push(e.from);
  });
  const gaps = [];
  (tree.edges || []).filter((e) => e.kind === 'other').forEach((e) => {
    let gp = null;
    let gc = null;
    if (GRAND_UP[e.label]) { gp = e.from; gc = e.to; }
    else if (GRAND_DOWN[e.label]) { gp = e.to; gc = e.from; }
    if (gp !== personId || !nodes[gc]) return;
    const parents = parentsOf[gc] || [];
    if (!parents.length) return;                                      // nobody to attach to yet
    if (parents.some((p) => (parentsOf[p] || []).includes(gp))) return;   // already attached
    gaps.push({ grandchild: nodes[gc], parents: parents.map((p) => nodes[p]).filter(Boolean) });
  });
  return gaps;
}

function AttachGrandparent({ person, tree, onLinked }) {
  const gaps = useMemo(() => grandparentGaps(person.id, tree), [person.id, tree]);
  const [parentId, setParentId] = useState('');
  const [busy, setBusy]         = useState(false);
  const [msg, setMsg]           = useState(null);
  if (!gaps.length) return null;

  const gap  = gaps[0];
  const role = person.gender === 'Female' ? 'Mother' : 'Father';

  const submit = async () => {
    if (!parentId) return;
    setBusy(true);
    setMsg(null);
    try {
      await linkRelationship(person.id, parentId, role);              // "person is Father/Mother of parent"
      setMsg({ ok: true, text: 'Attached! Updating the tree…' });
      onLinked();
    } catch (err) {
      const d = err.response?.data?.detail;
      setMsg({ ok: false, text: typeof d === 'string' ? d : 'Could not attach. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={styles.linkBox}>
      <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: '13px', marginBottom: '4px' }}>
        Grandparent link needs a parent
      </div>
      <p style={{ fontSize: '12px', color: '#6B7280', lineHeight: 1.6, margin: '0 0 10px' }}>
        {person.first_name} is linked directly as {nameOf(gap.grandchild)}'s grandparent, so the tree cannot
        tell whose {role.toLowerCase()} {person.gender === 'Female' ? 'she' : 'he'} is. Choose the parent:
      </p>
      <select value={parentId} onChange={(e) => setParentId(e.target.value)} style={styles.linkSelect}>
        <option value="">Select parent</option>
        {gap.parents.map((p) => (
          <option key={p.id} value={p.id}>{nameOf(p)}{p.relation ? ` (${p.relation})` : ''}</option>
        ))}
      </select>
      {msg && (
        <div style={{ fontSize: '12px', margin: '8px 0 0', color: msg.ok ? '#065F46' : '#DC2626' }}>{msg.text}</div>
      )}
      <button
        onClick={submit}
        disabled={!parentId || busy}
        style={{ ...styles.linkBtn, opacity: !parentId || busy ? 0.6 : 1 }}
      >
        {busy ? 'Attaching…' : `Attach as ${role.toLowerCase()} of this parent`}
      </button>
    </div>
  );
}

function LoadingScreen() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', flexDirection: 'column', gap: '12px' }}>
      <div style={{ fontSize: '32px' }}>🌳</div>
      <p style={{ color: '#6B7280', fontSize: '14px' }}>Loading family tree...</p>
    </div>
  );
}

function ErrorScreen({ message }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', flexDirection: 'column', gap: '12px' }}>
      <div style={{ fontSize: '32px' }}>⚠️</div>
      <p style={{ color: '#EF4444', fontSize: '14px' }}>{message}</p>
      <button onClick={() => window.location.reload()} style={{ padding: '8px 16px', background: '#0D2B55', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>
        Retry
      </button>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────
const styles = {
  page:       { display: 'flex', flexDirection: 'column', height: 'calc(100vh - 52px)', background: '#F7F8FA' },
  header:     { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', background: '#fff', borderBottom: '1px solid #E8E9EC' },
  title:      { fontSize: '18px', fontWeight: 600, color: '#0D2B55' },
  sub:        { fontSize: '12px', color: '#9CA3AF', marginTop: '2px' },
  headerRight:{ display: 'flex', gap: '6px', alignItems: 'center' },
  iconBtn:    { width: '32px', height: '32px', border: '1px solid #E8E9EC', background: '#fff', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  addBtn:     { marginLeft: '8px', height: '32px', padding: '0 14px', background: '#0D2B55', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' },
  body:       { display: 'flex', flex: 1, overflow: 'hidden' },
  treeWrap:   { flex: 1, position: 'relative', minWidth: 0 },
  viewport:   {
    position: 'absolute', top: 16, left: 16, right: 16, bottom: 16, overflow: 'auto', display: 'flex',
    background: '#fff', border: '1px solid #E8E9EC', borderRadius: '12px',
    backgroundImage: 'radial-gradient(#E5E7EB 1px, transparent 1px)', backgroundSize: '22px 22px',
  },
  legend:     { position: 'absolute', bottom: '28px', left: '28px', display: 'flex', gap: '12px', flexWrap: 'wrap', maxWidth: '70%', background: '#fff', padding: '8px 12px', borderRadius: '8px', border: '1px solid #E8E9EC', zIndex: 2 },
  legendItem: { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#6B7280' },
  legendDot:  { width: '10px', height: '10px', borderRadius: '50%', border: '2px solid', flexShrink: 0 },
  hint:       { position: 'absolute', bottom: '28px', right: '28px', maxWidth: '300px', background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1D4ED8', borderRadius: '8px', padding: '10px 14px', fontSize: '12px', lineHeight: 1.6, zIndex: 2 },
  hintBtn:    { display: 'block', marginTop: '6px', background: 'none', border: 'none', padding: 0, color: '#0D2B55', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: '12px', textDecoration: 'underline' },
  panel:      { width: '300px', background: '#fff', borderLeft: '1px solid #E8E9EC', overflowY: 'auto', flexShrink: 0 },
  panelCenter:{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', padding: '24px' },
  panelAvatar:{ width: '48px', height: '48px', borderRadius: '50%', background: '#0D2B55', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 600, fontSize: '15px', flexShrink: 0 },
  panelRow:   { display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #F9FAFB', fontSize: '12px' },
  panelLabel: { color: '#9CA3AF' },
  panelValue: { color: '#374151', fontWeight: 500, textAlign: 'right', maxWidth: '55%' },
  relChip:    { display: 'inline-block', background: '#EDF7F2', color: '#065F46', fontSize: '11px', padding: '2px 8px', borderRadius: '12px', marginRight: '6px', marginBottom: '4px' },
  spinner:    { fontSize: '28px' },
  linkBox:    { margin: '0 18px 18px', padding: '14px', background: '#F9FAFB', border: '1px dashed #9CA3AF', borderRadius: '10px' },
  linkSelect: { width: '100%', padding: '9px 10px', border: '1px solid #D1D5DB', borderRadius: '8px', fontSize: '13px', fontFamily: 'inherit', background: '#fff', boxSizing: 'border-box' },
  linkBtn:    { width: '100%', marginTop: '10px', padding: '10px', background: '#0D2B55', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  backBtn:    { display: 'inline-flex', alignItems: 'center', gap: '6px', marginBottom: '8px', padding: '6px 12px', background: '#fff', color: '#0D2B55', border: '1.5px solid #0D2B55', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  notice:     { margin: '8px 0 0', maxWidth: '640px', padding: '8px 12px', background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1D4ED8', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5 },
  requestsBar:{ padding: '10px 24px', background: '#EFF6FF', borderBottom: '1px solid #BFDBFE', color: '#1E3A8A', fontSize: '13px' },
  requestRow: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '4px 0' },
  reqAllow:   { padding: '7px 16px', background: '#1A7A4C', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  reqDecline: { padding: '7px 16px', background: '#fff', color: '#374151', border: '1px solid #D1D5DB', borderRadius: '8px', fontSize: '13px', cursor: 'pointer', fontFamily: 'inherit' },
  crumbs:     { marginTop: '6px', fontSize: '12px', color: '#9CA3AF' },
  crumbBtn:   { background: 'none', border: 'none', padding: 0, color: '#0D2B55', fontSize: '12px', fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'underline' },
  loadingOverlay: { position: 'absolute', top: 16, left: 16, right: 16, bottom: 16, borderRadius: '12px', background: 'rgba(255,255,255,0.82)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  spinRing:   { width: '38px', height: '38px', border: '4px solid #E5E7EB', borderTopColor: '#0D2B55', borderRadius: '50%', animation: 'vt-spin 0.8s linear infinite' },
  errorBanner:{ position: 'absolute', top: 28, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: '12px', maxWidth: '70%', background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#DC2626', borderRadius: '8px', padding: '10px 14px', fontSize: '13px', zIndex: 6 },
  errorClose: { background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', fontSize: '14px', padding: 0 },
};
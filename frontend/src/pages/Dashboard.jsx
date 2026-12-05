/**
 * Dashboard.jsx
 * ─────────────
 * Main dashboard — fetches real data from FastAPI backend.
 *
 * API calls made:
 *   GET /api/tree/stats              → stat cards
 *   GET /api/tree                    → family tree vis-network
 *   GET /api/members/{id}            → member panel on click
 *   GET /api/members/birthdays/upcoming → birthday reminders
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Network } from 'vis-network';
import { layoutFamily } from '../utils/familyLayout';
import {
  getTreeStats,
  getFamilyTree,
  getMember,
  getUpcomingBirthdays,
  generateCertificate,
  getStoredUser,
} from '../api/services';

export default function Dashboard({ onNavigate }) {
  const [stats,      setStats]      = useState(null);
  const [treeData,   setTreeData]   = useState(null);
  const [birthdays,  setBirthdays]  = useState([]);
  const [member,     setMember]     = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [certLoading,setCertLoading]= useState(false);

  const containerRef = useRef(null);
  const networkRef   = useRef(null);
  const user         = getStoredUser();

  // ── Fetch all dashboard data on mount ─────────────────────
  useEffect(() => {
    const loadAll = async () => {
      try {
        const [statsData, treeData, bdayData] = await Promise.all([
          getTreeStats(),
          getFamilyTree(),
          getUpcomingBirthdays(30),
        ]);
        setStats(statsData);
        setTreeData(treeData);
        setBirthdays(bdayData.birthdays || []);
      } catch (err) {
        console.error('Dashboard load error:', err);
      } finally {
        setLoading(false);
      }
    };
    loadAll();
  }, []);

  // ── Build vis-network when tree data is ready ──────────────
  useEffect(() => {
    if (!treeData || !containerRef.current) return;

    // positions come from the relationship hierarchy (same engine as the Family Tree page):
    // you in the centre, father's side LEFT, mother's side RIGHT, children below
    const lay = layoutFamily(treeData.nodes, treeData.edges, treeData.root_id);
    const nodes = treeData.nodes.map((n) => {
      const p = lay.positions[n.id];
      return p ? { ...n, x: p.gx * 170, y: p.gy * 150 } : n;
    });
    // no straight lines between every brother / sister — the parent connectors already join them
    const edges = treeData.edges.filter((e) => e.kind !== 'sibling');

    const network = new Network(
      containerRef.current,
      { nodes, edges },
      {
        layout: { hierarchical: false },
        physics: { enabled: false },
        interaction: { dragNodes: false, zoomView: false, hover: true },
        nodes: { borderWidth: 2, font: { size: 11, face: 'Segoe UI' } },
      }
    );

    network.on('click', async ({ nodes }) => {
      if (!nodes.length) return;
      try {
        const m = await getMember(nodes[0]);
        setMember(m);
      } catch { /* ignore */ }
    });

    networkRef.current = network;
    return () => network.destroy();
  }, [treeData]);

  // ── Generate certificate ───────────────────────────────────
  const handleCertificate = async () => {
    setCertLoading(true);
    try {
      await generateCertificate({
        family_name:    user?.family_name || 'Family',
        head_member_id: '',
        generations:    3,
      });
    } catch (err) {
      alert('Failed to generate certificate. Please try again.');
    } finally {
      setCertLoading(false);
    }
  };

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:'80vh', flexDirection:'column', gap:'12px' }}>
      <div style={{ fontSize:'32px' }}>🌳</div>
      <p style={{ color:'#9CA3AF' }}>Loading dashboard...</p>
    </div>
  );

  return (
    <main style={styles.main}>

      {/* ── Page header ─────────────────────────────────── */}
      <div style={styles.pageHeader}>
        <div>
          <h1 style={styles.pageTitle}>
            Good morning, {user?.family_name ? `${user.family_name} family` : 'Welcome'} 👋
          </h1>
          <p style={styles.pageSub}>
            {stats?.total_members || 0} members · {stats?.generations || 0} generations recorded
          </p>
        </div>
        <button style={styles.btnPrimary} onClick={() => onNavigate('Add member')}>
          + Add member
        </button>
      </div>

      {/* ── Stat cards ──────────────────────────────────── */}
      <div style={styles.statsGrid}>
        <StatCard icon="👨‍👩‍👧‍👦" value={stats?.total_members   || 0} label="Total members"      trend="+2 this month"     trendColor="#1A7A4C"  bg="#EDF7F2" />
        <StatCard icon="🌳"         value={stats?.generations     || 0} label="Generations"        trend="Grandparent → Grandchild" trendColor="#3730A3"  bg="#EEF2FF" />
        <StatCard icon="🎂"         value={birthdays.length}           label="Upcoming birthdays"  trend={birthdays[0] ? `Next: ${birthdays[0].name.split(' ')[0]} · ${birthdays[0].days_left} days` : 'None soon'} trendColor="#B45309" bg="#FFFBEB" />
        <StatCard icon="📜"         value="Ready"                      label="Vanshavali PDF"      trend="Click to export"   trendColor="#0F766E"  bg="#F0FDF9" valueStyle={{ fontSize:'15px' }} />
      </div>

      {/* ── Tree + Member panel ──────────────────────────── */}
      <div style={styles.midGrid}>

        {/* Tree card */}
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <span style={styles.cardTitle}>🌳 {user?.family_name || 'Family'} tree</span>
            <button style={styles.cardLink} onClick={() => onNavigate('Family tree')}>
              View full →
            </button>
          </div>
          <div ref={containerRef} style={styles.treeCanvas} />
          <div style={styles.legend}>
            {[
              { l:'You',            bg:'#EDF7F2', b:'#1A7A4C' },
              { l:"Father's side",  bg:'#EEF2FF', b:'#4338CA' },
              { l:"Mother's side",  bg:'#FDF2F8', b:'#BE185D' },
              { l:'Spouse',         bg:'#FFFBEB', b:'#D97706' },
              { l:'Children',       bg:'#F0F9FF', b:'#0369A1' },
            ].map(({ l, bg, b }) => (
              <div key={l} style={styles.legendItem}>
                <div style={{ ...styles.legendDot, background: bg, borderColor: b }} />
                {l}
              </div>
            ))}
          </div>
        </div>

        {/* Member panel */}
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <span style={styles.cardTitle}>👤 Selected member</span>
            {member && (
              <span style={{ background:'#EDF7F2', color:'#065F46', fontSize:'11px', fontWeight:600, padding:'2px 8px', borderRadius:'12px' }}>
                {member.is_self ? 'You (root)' : (member.relations?.[0]?.relation_type || 'Member')}
              </span>
            )}
          </div>

          {!member ? (
            <div style={styles.panelEmpty}>
              <div style={{ fontSize:'36px' }}>👆</div>
              <p style={{ color:'#9CA3AF', fontSize:'13px', textAlign:'center', marginTop:'10px' }}>
                Tap a node in the tree to see member details
              </p>
            </div>
          ) : (
            <>
              <div style={{ display:'flex', alignItems:'center', gap:'12px', marginBottom:'14px', paddingBottom:'14px', borderBottom:'1px solid #F3F4F6' }}>
                <div style={styles.avatar}>{member.first_name[0]}{member.last_name[0]}</div>
                <div>
                  <div style={{ fontWeight:600, color:'#0D2B55', fontSize:'14px' }}>
                    {member.first_name} {member.last_name}
                  </div>
                  <div style={{ color:'#1A7A4C', fontSize:'12px' }}>
                    {member.is_self ? 'You (root)' : (member.relations?.[0]?.relation_type || 'Member')}
                  </div>
                </div>
              </div>
              {[
                { l:'Date of birth', v: member.dob },
                { l:'Location',      v: [member.city, member.state].filter(Boolean).join(', ') || '—' },
                { l:'Occupation',    v: member.occupation || '—' },
                { l:'Status',        v: member.status },
                { l:'Photo',         v: member.photo_url ? '✓ Uploaded' : 'Not uploaded' },
              ].map(({ l, v }) => (
                <div key={l} style={styles.detailRow}>
                  <span style={{ color:'#9CA3AF', fontSize:'12px' }}>{l}</span>
                  <span style={{ color: l === 'Photo' && member.photo_url ? '#1A7A4C' : '#374151', fontWeight:500, fontSize:'12px' }}>{v}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {/* ── Quick Actions + Birthdays ────────────────────── */}
      <div style={styles.bottomGrid}>

        {/* Quick actions */}
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <span style={styles.cardTitle}>⚡ Quick actions</span>
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:'7px' }}>
            <ActionBtn cta label={certLoading ? '⏳ Generating...' : '📜 Generate Vanshavali certificate'} onClick={handleCertificate} disabled={certLoading} />
            <ActionBtn label="➕ Add new family member"  onClick={() => onNavigate('Add member')} />
            <ActionBtn label="🔗 Link relationships"     onClick={() => onNavigate('Family tree')} />
            <ActionBtn label="🔍 Search family members"  onClick={() => onNavigate('Search')} />
            <ActionBtn label="👁 View full family tree"  onClick={() => onNavigate('Family tree')} />
          </div>
        </div>

        {/* Birthday reminders */}
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <span style={styles.cardTitle}>🎂 Upcoming birthdays</span>
            <button style={styles.cardLink} onClick={() => onNavigate('Members')}>See all</button>
          </div>

          {birthdays.length === 0 ? (
            <p style={{ color:'#9CA3AF', fontSize:'13px', textAlign:'center', padding:'20px 0' }}>
              No upcoming birthdays in the next 30 days
            </p>
          ) : (
            birthdays.slice(0, 5).map((b) => (
              <div key={b.id} style={styles.bdayRow}>
                <div style={{ display:'flex', alignItems:'center', gap:'10px' }}>
                  <div style={styles.bdayAvatar}>{b.name.split(' ').map(n=>n[0]).join('').slice(0,2)}</div>
                  <div>
                    <div style={{ fontSize:'13px', fontWeight:500, color:'#374151' }}>{b.name}</div>
                    <div style={{ fontSize:'11px', color:'#9CA3AF' }}>{b.next_bday}</div>
                  </div>
                </div>
                <span style={{
                  fontSize:'11px', fontWeight:600, padding:'2px 8px', borderRadius:'12px',
                  background: b.days_left <= 3 ? '#FFFBEB' : '#F3F4F6',
                  color:      b.days_left <= 3 ? '#92400E' : '#6B7280',
                }}>
                  {b.days_left === 0 ? 'Today! 🎉' : b.days_left === 1 ? 'Tomorrow' : `${b.days_left} days`}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </main>
  );
}

// ── Sub-components ────────────────────────────────────────────
function StatCard({ icon, value, label, trend, trendColor, bg, valueStyle = {} }) {
  return (
    <div style={styles.statCard}>
      <div style={{ ...styles.statIcon, background: bg }}>{icon}</div>
      <div style={{ ...styles.statValue, ...valueStyle }}>{value}</div>
      <div style={styles.statLabel}>{label}</div>
      <div style={{ ...styles.statTrend, color: trendColor }}>{trend}</div>
    </div>
  );
}

function ActionBtn({ label, onClick, cta, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        display:'flex', alignItems:'center', gap:'8px', padding:'10px 13px',
        border: cta ? 'none' : '1px solid #E8E9EC',
        borderRadius:'8px', cursor: disabled ? 'default' : 'pointer',
        background: cta ? '#0D2B55' : '#FAFAFA',
        color: cta ? '#fff' : '#374151',
        fontSize:'13px', fontFamily:'inherit', textAlign:'left',
        opacity: disabled ? 0.7 : 1,
        transition:'background 0.15s',
      }}
    >
      {label}
    </button>
  );
}

// ── Styles ────────────────────────────────────────────────────
const styles = {
  main:        { padding:'22px 24px', background:'#F7F8FA', overflowY:'auto' },
  pageHeader:  { display:'flex', justifyContent:'space-between', alignItems:'flex-end', marginBottom:'20px' },
  pageTitle:   { fontSize:'20px', fontWeight:600, color:'#0D2B55' },
  pageSub:     { fontSize:'13px', color:'#9CA3AF', marginTop:'3px' },
  btnPrimary:  { background:'#0D2B55', color:'#fff', border:'none', padding:'9px 18px', borderRadius:'8px', fontSize:'13px', fontWeight:500, cursor:'pointer' },
  statsGrid:   { display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:'12px', marginBottom:'16px' },
  statCard:    { background:'#fff', border:'1px solid #E8E9EC', borderRadius:'12px', padding:'18px' },
  statIcon:    { width:'38px', height:'38px', borderRadius:'10px', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'20px', marginBottom:'12px' },
  statValue:   { fontSize:'28px', fontWeight:600, color:'#0D2B55', lineHeight:1 },
  statLabel:   { fontSize:'12px', color:'#9CA3AF', marginTop:'4px' },
  statTrend:   { fontSize:'11px', marginTop:'7px' },
  midGrid:     { display:'grid', gridTemplateColumns:'1fr 270px', gap:'14px', marginBottom:'14px' },
  card:        { background:'#fff', border:'1px solid #E8E9EC', borderRadius:'12px', padding:'18px' },
  cardHeader:  { display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'14px' },
  cardTitle:   { fontSize:'13px', fontWeight:600, color:'#0D2B55' },
  cardLink:    { fontSize:'12px', color:'#1A7A4C', background:'none', border:'none', cursor:'pointer', fontFamily:'inherit' },
  treeCanvas:  { height:'200px', border:'1px solid #F3F4F6', borderRadius:'8px', background:'#FAFAFA' },
  legend:      { display:'flex', gap:'12px', marginTop:'10px' },
  legendItem:  { display:'flex', alignItems:'center', gap:'5px', fontSize:'11px', color:'#9CA3AF' },
  legendDot:   { width:'10px', height:'10px', borderRadius:'50%', border:'2px solid', flexShrink:0 },
  panelEmpty:  { display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'200px' },
  avatar:      { width:'46px', height:'46px', borderRadius:'50%', background:'#0D2B55', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:600, fontSize:'14px', flexShrink:0 },
  detailRow:   { display:'flex', justifyContent:'space-between', padding:'6px 0', borderBottom:'1px solid #F9FAFB' },
  bottomGrid:  { display:'grid', gridTemplateColumns:'1fr 1fr', gap:'14px' },
  bdayRow:     { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 0', borderBottom:'1px solid #F3F4F6' },
  bdayAvatar:  { width:'30px', height:'30px', borderRadius:'50%', background:'#EEF2FF', color:'#3730A3', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'10px', fontWeight:600 },
};
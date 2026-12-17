/**
 * Dashboard.jsx
 * ─────────────
 * Analytics-focused & Authenticated Dashboard for Vanshavad.
 *
 * Features:
 *   1. Citizen Authentication & Verification Profile Card (Mobile, Aadhaar, JWT session, Password modal)
 *   2. 4 KPI Stat Cards powered by real backend data
 *   3. Analytics Charts:
 *        - Generation Breakdown Bar Chart
 *        - Gender & Marital Status SVG Donut Chart
 *        - Family Profile & Tree Completeness Progress Ring + Bars
 *   4. Interactive Family Tree Snapshot + Selected Member Inspector
 *   5. Recent Activity Feed, Upcoming Birthdays & Quick Actions
 */

import React, { useState, useEffect, useRef } from 'react';
import { Network } from 'vis-network';
import { layoutFamily } from '../utils/familyLayout';
import { useAuth } from '../context/AuthContext';
import {
  getTreeStats,
  getFamilyTree,
  getMember,
  getUpcomingBirthdays,
  generateCertificate,
  changePassword,
} from '../api/services';

export default function Dashboard({ onNavigate, openSecurityOnMount = false, onClearSecurityFlag }) {
  const { user, refreshUser } = useAuth();

  const [stats,       setStats]       = useState(null);
  const [treeData,    setTreeData]    = useState(null);
  const [birthdays,   setBirthdays]   = useState([]);
  const [member,      setMember]      = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [certLoading, setCertLoading] = useState(false);
  const [showMobile,  setShowMobile]  = useState(false);

  // Password modal state
  const [pwdModal,    setPwdModal]    = useState(false);
  const [curPwd,      setCurPwd]      = useState('');
  const [newPwd,      setNewPwd]      = useState('');
  const [confirmPwd,  setConfirmPwd]  = useState('');
  const [pwdLoading,  setPwdLoading]  = useState(false);
  const [pwdError,    setPwdError]    = useState('');
  const [pwdSuccess,  setPwdSuccess]  = useState('');

  const containerRef = useRef(null);
  const networkRef   = useRef(null);

  useEffect(() => {
    if (openSecurityOnMount) {
      setPwdModal(true);
      onClearSecurityFlag?.();
    }
  }, [openSecurityOnMount, onClearSecurityFlag]);

  // ── Fetch all dashboard data ──────────────────────────────
  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [statsData, tData, bdayData] = await Promise.all([
          getTreeStats(),
          getFamilyTree(),
          getUpcomingBirthdays(30),
        ]);
        if (!active) return;
        setStats(statsData);
        setTreeData(tData);
        setBirthdays(bdayData.birthdays || []);
      } catch (err) {
        console.error('Dashboard load error:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAll();
    return () => { active = false; };
  }, []);

  // ── Build vis-network preview when tree data is ready ─────
  useEffect(() => {
    if (!treeData || !containerRef.current) return;

    const lay = layoutFamily(treeData.nodes, treeData.edges, treeData.root_id);
    const nodes = treeData.nodes.map((n) => {
      const p = lay.positions[n.id];
      return p ? { ...n, x: p.gx * 170, y: p.gy * 150 } : n;
    });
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

    network.on('click', async ({ nodes: clicked }) => {
      if (!clicked.length) return;
      try {
        const m = await getMember(clicked[0]);
        setMember(m);
      } catch { /* ignore */ }
    });

    networkRef.current = network;
    return () => network.destroy();
  }, [treeData]);

  // ── Generate certificate ──────────────────────────────────
  const handleCertificate = async () => {
    setCertLoading(true);
    try {
      await generateCertificate({
        family_name:    user?.family_name || 'Family',
        head_member_id: '',
        generations:    Math.max(1, Math.min(6, stats?.generations || 3)),
      });
    } catch {
      alert('Failed to generate certificate. Please try again.');
    } finally {
      setCertLoading(false);
    }
  };

  // ── Change / Set Password ─────────────────────────────────
  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (user?.has_password && !curPwd) {
      setPwdError('Enter your current password.');
      return;
    }
    if (newPwd.length < 6) {
      setPwdError('New password must be at least 6 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('Passwords do not match.');
      return;
    }

    setPwdLoading(true);
    try {
      const res = await changePassword(user?.has_password ? curPwd : null, newPwd);
      setPwdSuccess(res.message || 'Password updated successfully.');
      setCurPwd('');
      setNewPwd('');
      setConfirmPwd('');
      await refreshUser();
    } catch (err) {
      setPwdError(err.response?.data?.detail || 'Failed to update password.');
    } finally {
      setPwdLoading(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '80vh', flexDirection: 'column', gap: '12px' }}>
        <div style={{ fontSize: '36px' }}>🌳</div>
        <p style={{ color: '#6B7280', fontSize: 14 }}>Loading authenticated family analytics...</p>
      </div>
    );
  }

  const greeting = getGreeting();
  const initials = getInitials(user?.full_name || user?.family_name || 'U');
  const maskedMobile = user?.mobile ? `••••••${user.mobile.slice(-4)}` : '—';
  const genList = stats?.generation_breakdown || [];
  const maxGenCount = Math.max(1, ...genList.map((g) => g.count));
  const genderMap = stats?.gender_breakdown || { Male: 0, Female: 0, Other: 0 };
  const maritalMap = stats?.marital_breakdown || {};
  const completion = stats?.completion || {
    overall_pct: 0, with_dob: 0, with_photo: 0, with_location: 0, with_occupation: 0, with_relations: 0, total: 0,
  };
  const recentActivity = stats?.recent_activity || [];

  return (
    <main style={S.main}>

      {/* ── Page Header ──────────────────────────────────── */}
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.pageTitle}>
            {greeting}, {user?.full_name || (user?.family_name ? `${user.family_name} family` : 'Citizen')} 👋
          </h1>
          <p style={S.pageSub}>
            {user?.family_name ? `${user.family_name} Lineage` : 'Family Lineage'} ·{' '}
            {stats?.total_members || 0} members · {stats?.generations || 0} generations recorded
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button style={S.btnSecondary} onClick={handleCertificate} disabled={certLoading}>
            {certLoading ? '⏳ Exporting...' : '📜 Export PDF'}
          </button>
          <button style={S.btnPrimary} onClick={() => onNavigate('Add member')}>
            + Add member
          </button>
        </div>
      </div>

      {/* ── Authentication & Verification Profile Card ───── */}
      <section style={S.authCard}>
        <div style={S.authLeft}>
          <div style={S.authAvatar}>{initials}</div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={S.authName}>{user?.full_name || 'Authenticated Citizen'}</span>
              <span style={S.authRolePill}>Root Account</span>
            </div>
            <div style={S.authMeta}>
              Family: <strong>{user?.family_name || '—'}</strong> · Head: <strong>{user?.head_name || '—'}</strong>
            </div>
            <div style={S.badgeRow}>
              <span style={{ ...S.verBadge, background: user?.is_verified ? '#EDF7F2' : '#FEF2F2', color: user?.is_verified ? '#065F46' : '#B91C1C', borderColor: user?.is_verified ? '#A7F3D0' : '#FECACA' }}>
                {user?.is_verified ? '✓ Mobile Verified' : '⚠ Unverified'} (+91 {showMobile ? user?.mobile : maskedMobile})
                <button
                  type="button"
                  style={S.inlineToggle}
                  onClick={() => setShowMobile((v) => !v)}
                >
                  {showMobile ? 'Hide' : 'Show'}
                </button>
              </span>

              <span style={{ ...S.verBadge, background: user?.aadhaar_verified ? '#EEF2FF' : '#F3F4F6', color: user?.aadhaar_verified ? '#3730A3' : '#4B5563', borderColor: user?.aadhaar_verified ? '#C7D2FE' : '#E5E7EB' }}>
                {user?.aadhaar_verified
                  ? `✓ Identity Verified${user?.aadhaar_last4 ? ` (•••• ${user.aadhaar_last4})` : ''}`
                  : 'Identity Record Linked'}
              </span>

              <span style={{ ...S.verBadge, background: '#F0FDF9', color: '#0F766E', borderColor: '#99F6E4' }}>
                🔐 JWT Session Active
              </span>

              <span style={{ ...S.verBadge, background: user?.has_password ? '#EFF6FF' : '#FFFBEB', color: user?.has_password ? '#1D4ED8' : '#92400E', borderColor: user?.has_password ? '#BFDBFE' : '#FDE68A' }}>
                {user?.has_password ? '🔑 Password Protected' : '⚠ OTP Only (No Password Set)'}
              </span>
            </div>
          </div>
        </div>

        <div style={S.authRight}>
          <div style={S.sessionMeta}>
            <div>Member since: <strong>{formatShortDate(user?.created_at)}</strong></div>
            <div>Last sign in: <strong>{user?.last_login_at ? formatRelativeTime(user.last_login_at) : 'Active now'}</strong></div>
          </div>
          <button
            type="button"
            style={S.secBtn}
            onClick={() => { setPwdError(''); setPwdSuccess(''); setPwdModal(true); }}
          >
            {user?.has_password ? '🔑 Change Password' : '🔑 Set Password'}
          </button>
        </div>
      </section>

      {/* Pending Link Requests Alert */}
      {stats?.pending_link_requests > 0 && (
        <div style={S.alertBanner}>
          <span>
            🔗 You have <strong>{stats.pending_link_requests}</strong> pending family tree sharing request{stats.pending_link_requests > 1 ? 's' : ''}.
          </span>
          <button type="button" style={S.alertBtn} onClick={() => onNavigate('Family tree')}>
            Review Requests →
          </button>
        </div>
      )}

      {/* ── 4 KPI Stat Cards ─────────────────────────────── */}
      <div style={S.statsGrid}>
        <StatCard
          icon="👨‍👩‍👧‍👦"
          value={stats?.total_members || 0}
          label="Total members"
          trend={`${completion.with_relations || 0} connected in tree`}
          trendColor="#1A7A4C"
          bg="#EDF7F2"
        />
        <StatCard
          icon="🌳"
          value={stats?.generations || 0}
          label="Generations"
          trend={
            stats?.oldest_member && stats?.youngest_member && stats.oldest_member !== stats.youngest_member
              ? `${stats.oldest_member.split(' ')[0]} → ${stats.youngest_member.split(' ')[0]}`
              : 'Lineage depth'
          }
          trendColor="#3730A3"
          bg="#EEF2FF"
        />
        <StatCard
          icon="🔗"
          value={stats?.total_relations || 0}
          label="Relationships mapped"
          trend={stats?.total_relations > 0 ? 'Bidirectional family links' : 'Add links in Family Tree'}
          trendColor="#0F766E"
          bg="#F0FDF9"
        />
        <StatCard
          icon="🎂"
          value={birthdays.length}
          label="Upcoming birthdays (30d)"
          trend={birthdays[0] ? `Next: ${birthdays[0].name.split(' ')[0]} · ${birthdays[0].days_left === 0 ? 'Today!' : `${birthdays[0].days_left}d`}` : 'None in next 30 days'}
          trendColor="#B45309"
          bg="#FFFBEB"
        />
      </div>

      {/* ── Analytics Charts Grid ────────────────────────── */}
      <div style={S.analyticsGrid}>

        {/* Chart 1: Generation Distribution */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>📊 Generation breakdown</span>
            <span style={S.cardBadge}>{stats?.generations || 0} levels</span>
          </div>

          {genList.length === 0 ? (
            <div style={S.emptyChart}>Add family members to view generation distribution</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {genList.map((g) => {
                const pct = Math.round((g.count / Math.max(1, stats?.total_members || 1)) * 100);
                const widthPct = Math.max(8, Math.round((g.count / maxGenCount) * 100));
                const barColor = g.level < 0 ? '#4338CA' : g.level === 0 ? '#1A7A4C' : '#0369A1';
                return (
                  <div key={g.level}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                      <span style={{ color: '#374151', fontWeight: 500 }}>{g.label}</span>
                      <span style={{ color: '#6B7280' }}>
                        <strong style={{ color: '#0D2B55' }}>{g.count}</strong> ({pct}%)
                      </span>
                    </div>
                    <div style={S.barTrack}>
                      <div style={{ ...S.barFill, width: `${widthPct}%`, background: barColor }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Chart 2: Gender & Marital Breakdown */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>🧬 Demographics &amp; status</span>
            <span style={S.cardBadge}>{stats?.total_members || 0} total</span>
          </div>

          <GenderDonut genderMap={genderMap} total={stats?.total_members || 0} />

          <div style={{ borderTop: '1px solid #F3F4F6', marginTop: 14, paddingTop: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#6B7280', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.4 }}>
              Marital Status
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(maritalMap).map(([status, count]) => (
                <span key={status} style={S.maritalChip}>
                  {status}: <strong>{count}</strong>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Chart 3: Profile Completeness Progress */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>✅ Record completeness</span>
            <button style={S.cardLink} onClick={() => onNavigate('Members')}>Update →</button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 14 }}>
            <ProgressRing pct={completion.overall_pct || 0} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: '#0D2B55' }}>
                {completion.overall_pct || 0}% Complete
              </div>
              <div style={{ fontSize: 12, color: '#6B7280', lineHeight: 1.4 }}>
                Across {completion.total || 0} family record{completion.total === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[
              { label: 'Date of birth',    count: completion.with_dob,        color: '#1A7A4C' },
              { label: 'Profile photo',    count: completion.with_photo,      color: '#4338CA' },
              { label: 'City / State',     count: completion.with_location,   color: '#0369A1' },
              { label: 'Occupation',       count: completion.with_occupation, color: '#D97706' },
              { label: 'Tree relations',   count: completion.with_relations,  color: '#0F766E' },
            ].map((item) => {
              const tot = Math.max(1, completion.total || 0);
              const pct = Math.round((item.count / tot) * 100);
              return (
                <div key={item.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 3 }}>
                    <span style={{ color: '#4B5563' }}>{item.label}</span>
                    <span style={{ color: '#6B7280' }}>{item.count}/{completion.total || 0}</span>
                  </div>
                  <div style={{ ...S.barTrack, height: 6 }}>
                    <div style={{ ...S.barFill, width: `${pct}%`, background: item.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Tree Snapshot + Selected Member Panel ────────── */}
      <div style={S.midGrid}>
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>🌳 {user?.family_name || 'Family'} tree snapshot</span>
            <button style={S.cardLink} onClick={() => onNavigate('Family tree')}>
              Open interactive tree →
            </button>
          </div>
          <div ref={containerRef} style={S.treeCanvas} />
          <div style={S.legend}>
            {[
              { l: 'You',           bg: '#EDF7F2', b: '#1A7A4C' },
              { l: "Father's side", bg: '#EEF2FF', b: '#4338CA' },
              { l: "Mother's side", bg: '#FDF2F8', b: '#BE185D' },
              { l: 'Spouse',        bg: '#FFFBEB', b: '#D97706' },
              { l: 'Children',      bg: '#F0F9FF', b: '#0369A1' },
            ].map(({ l, bg, b }) => (
              <div key={l} style={S.legendItem}>
                <div style={{ ...S.legendDot, background: bg, borderColor: b }} />
                {l}
              </div>
            ))}
          </div>
        </div>

        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>👤 Selected member</span>
            {member && (
              <span style={{ background: '#EDF7F2', color: '#065F46', fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 12 }}>
                {member.is_self ? 'You (root)' : (member.relations?.[0]?.relation_type || 'Member')}
              </span>
            )}
          </div>

          {!member ? (
            <div style={S.panelEmpty}>
              <div style={{ fontSize: 34 }}>👆</div>
              <p style={{ color: '#9CA3AF', fontSize: 13, textAlign: 'center', marginTop: 10 }}>
                Click any node in the tree snapshot to inspect member details
              </p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, paddingBottom: 14, borderBottom: '1px solid #F3F4F6' }}>
                <div style={S.avatar}>{getInitials(`${member.first_name} ${member.last_name}`)}</div>
                <div>
                  <div style={{ fontWeight: 600, color: '#0D2B55', fontSize: 14 }}>
                    {member.first_name} {member.last_name}
                  </div>
                  <div style={{ color: '#1A7A4C', fontSize: 12 }}>
                    {member.is_self ? 'You (root)' : (member.relations?.[0]?.relation_type || 'Member')}
                  </div>
                </div>
              </div>
              {[
                { l: 'Date of birth', v: member.dob || '—' },
                { l: 'Location',      v: [member.city, member.state].filter(Boolean).join(', ') || '—' },
                { l: 'Occupation',    v: member.occupation || '—' },
                { l: 'Status',        v: member.status || '—' },
                { l: 'Photo',         v: member.photo_url ? '✓ Uploaded' : 'Not uploaded' },
              ].map(({ l, v }) => (
                <div key={l} style={S.detailRow}>
                  <span style={{ color: '#9CA3AF', fontSize: 12 }}>{l}</span>
                  <span style={{ color: l === 'Photo' && member.photo_url ? '#1A7A4C' : '#374151', fontWeight: 500, fontSize: 12 }}>{v}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {/* ── Bottom Grid: Activity Feed + Birthdays + Actions */}
      <div style={S.bottomGrid}>

        {/* Recent Activity Feed */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>🕒 Recent family activity</span>
            <button style={S.cardLink} onClick={() => onNavigate('Members')}>All members →</button>
          </div>

          {recentActivity.length === 0 ? (
            <p style={S.emptyText}>No recent activity recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recentActivity.map((act) => (
                <div key={act.id} style={S.actRow}>
                  <div style={S.actDot} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: '#1F2937' }}>
                      {act.name}{' '}
                      <span style={S.actRelPill}>{act.relation}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6B7280' }}>{act.action}</div>
                  </div>
                  <span style={{ fontSize: 11, color: '#9CA3AF', whiteSpace: 'nowrap' }}>
                    {act.timestamp ? formatRelativeTime(act.timestamp) : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Upcoming Birthdays */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>🎂 Upcoming birthdays</span>
            <button style={S.cardLink} onClick={() => onNavigate('Members')}>See all</button>
          </div>

          {birthdays.length === 0 ? (
            <p style={S.emptyText}>No upcoming birthdays in the next 30 days</p>
          ) : (
            birthdays.slice(0, 5).map((b) => (
              <div key={b.id} style={S.bdayRow}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={S.bdayAvatar}>{getInitials(b.name)}</div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: '#374151' }}>{b.name}</div>
                    <div style={{ fontSize: 11, color: '#9CA3AF' }}>{b.next_bday}</div>
                  </div>
                </div>
                <span style={{
                  fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 12,
                  background: b.days_left <= 3 ? '#FFFBEB' : '#F3F4F6',
                  color:      b.days_left <= 3 ? '#92400E' : '#6B7280',
                }}>
                  {b.days_left === 0 ? 'Today! 🎉' : b.days_left === 1 ? 'Tomorrow' : `${b.days_left} days`}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Quick Actions */}
        <div style={S.card}>
          <div style={S.cardHeader}>
            <span style={S.cardTitle}>⚡ Quick actions</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <ActionBtn cta label={certLoading ? '⏳ Generating...' : '📜 Generate Vanshavali certificate'} onClick={handleCertificate} disabled={certLoading} />
            <ActionBtn label="➕ Add new family member" onClick={() => onNavigate('Add member')} />
            <ActionBtn label="🌳 View & link family tree" onClick={() => onNavigate('Family tree')} />
            <ActionBtn label="🔍 Search family members" onClick={() => onNavigate('Search')} />
            <ActionBtn label="🔑 Account security & password" onClick={() => { setPwdError(''); setPwdSuccess(''); setPwdModal(true); }} />
          </div>
        </div>
      </div>

      {/* ── Password & Account Security Modal ────────────── */}
      {pwdModal && (
        <div style={S.modalOverlay} onClick={() => setPwdModal(false)}>
          <div style={S.modal} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ fontSize: 17, fontWeight: 600, color: '#0D2B55', margin: 0 }}>
                {user?.has_password ? 'Change Account Password' : 'Set Account Password'}
              </h3>
              <button type="button" style={S.closeBtn} onClick={() => setPwdModal(false)}>✕</button>
            </div>
            <p style={{ fontSize: 12.5, color: '#6B7280', marginBottom: 14 }}>
              Account: <strong>+91 {user?.mobile}</strong> · Secured with PBKDF2-SHA256
            </p>

            <form onSubmit={handlePasswordSubmit}>
              {user?.has_password && (
                <>
                  <label style={S.modalLabel}>Current password *</label>
                  <input
                    type="password"
                    style={S.modalInput}
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    placeholder="Enter current password"
                  />
                </>
              )}

              <label style={S.modalLabel}>New password * (min 6 characters)</label>
              <input
                type="password"
                style={S.modalInput}
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="Enter new password"
              />

              <label style={S.modalLabel}>Confirm new password *</label>
              <input
                type="password"
                style={S.modalInput}
                value={confirmPwd}
                onChange={(e) => setConfirmPwd(e.target.value)}
                placeholder="Re-enter new password"
              />

              {pwdError && <div style={S.modalError}>{pwdError}</div>}
              {pwdSuccess && <div style={S.modalSuccess}>{pwdSuccess}</div>}

              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button type="submit" style={{ ...S.btnPrimary, flex: 1 }} disabled={pwdLoading}>
                  {pwdLoading ? 'Saving...' : 'Save Password'}
                </button>
                <button type="button" style={S.btnSecondary} onClick={() => setPwdModal(false)}>
                  Close
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}

// ── Charts & Sub-components ───────────────────────────────────

function GenderDonut({ genderMap, total }) {
  const male = genderMap.Male || 0;
  const female = genderMap.Female || 0;
  const other = genderMap.Other || 0;
  const safeTotal = Math.max(1, total);

  const r = 36;
  const circ = 2 * Math.PI * r;
  const segments = [
    { label: 'Male',   count: male,   color: '#4338CA' },
    { label: 'Female', count: female, color: '#BE185D' },
    { label: 'Other',  count: other,  color: '#0F766E' },
  ];

  let offset = 0;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
      <svg width="92" height="92" viewBox="0 0 92 92" style={{ flexShrink: 0 }}>
        <circle cx="46" cy="46" r={r} fill="none" stroke="#F3F4F6" strokeWidth="12" />
        {total > 0 && segments.map((seg) => {
          const dash = (seg.count / safeTotal) * circ;
          const el = (
            <circle
              key={seg.label}
              cx="46"
              cy="46"
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="12"
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 46 46)"
            />
          );
          offset += dash;
          return el;
        })}
        <text x="46" y="46" textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="700" fill="#0D2B55">
          {total}
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
          return (
            <div key={seg.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#374151' }}>
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: seg.color, display: 'inline-block' }} />
                {seg.label}
              </span>
              <span style={{ color: '#6B7280' }}>
                <strong style={{ color: '#0D2B55' }}>{seg.count}</strong> ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProgressRing({ pct }) {
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, pct)) / 100) * circ;
  return (
    <svg width="70" height="70" viewBox="0 0 70 70" style={{ flexShrink: 0 }}>
      <circle cx="35" cy="35" r={r} fill="none" stroke="#E5E7EB" strokeWidth="7" />
      <circle
        cx="35"
        cy="35"
        r={r}
        fill="none"
        stroke="#1A7A4C"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circ - dash}`}
        transform="rotate(-90 35 35)"
      />
      <text x="35" y="35" textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="700" fill="#0D2B55">
        {pct}%
      </text>
    </svg>
  );
}

function StatCard({ icon, value, label, trend, trendColor, bg }) {
  return (
    <div style={S.statCard}>
      <div style={{ ...S.statIcon, background: bg }}>{icon}</div>
      <div style={S.statValue}>{value}</div>
      <div style={S.statLabel}>{label}</div>
      <div style={{ ...S.statTrend, color: trendColor }}>{trend}</div>
    </div>
  );
}

function ActionBtn({ label, onClick, cta, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '10px 13px',
        border: cta ? 'none' : '1px solid #E8E9EC',
        borderRadius: 8, cursor: disabled ? 'default' : 'pointer',
        background: cta ? '#0D2B55' : '#FAFAFA',
        color: cta ? '#fff' : '#374151',
        fontSize: 13, fontFamily: 'inherit', textAlign: 'left',
        opacity: disabled ? 0.7 : 1,
      }}
    >
      {label}
    </button>
  );
}

// ── Helpers ───────────────────────────────────────────────────
function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function getInitials(name) {
  return (name || 'U')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'U';
}

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatRelativeTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(iso);
}

// ── Styles ────────────────────────────────────────────────────
const S = {
  main:         { padding: '22px 24px', background: '#F7F8FA', overflowY: 'auto' },
  pageHeader:   { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16, gap: 12, flexWrap: 'wrap' },
  pageTitle:    { fontSize: 21, fontWeight: 700, color: '#0D2B55', margin: 0 },
  pageSub:      { fontSize: 13, color: '#6B7280', marginTop: 4 },
  btnPrimary:   { background: '#0D2B55', color: '#fff', border: 'none', padding: '9px 18px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },
  btnSecondary: { background: '#fff', color: '#0D2B55', border: '1px solid #D1D5DB', padding: '9px 15px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' },

  // Auth / Profile card
  authCard:     { background: '#fff', border: '1px solid #E5E7EB', borderLeft: '4px solid #1A7A4C', borderRadius: 12, padding: '16px 20px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  authLeft:     { display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 260 },
  authAvatar:   { width: 52, height: 52, borderRadius: '50%', background: 'linear-gradient(135deg,#0D2B55,#1A7A4C)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 17, flexShrink: 0 },
  authName:     { fontSize: 16, fontWeight: 700, color: '#0D2B55' },
  authRolePill: { fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 12, background: '#EDF7F2', color: '#065F46' },
  authMeta:     { fontSize: 12.5, color: '#6B7280', marginTop: 2 },
  badgeRow:     { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  verBadge:     { fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 14, border: '1px solid', display: 'inline-flex', alignItems: 'center', gap: 6 },
  inlineToggle: { background: 'none', border: 'none', color: '#0D2B55', textDecoration: 'underline', fontSize: 10.5, cursor: 'pointer', padding: 0, fontFamily: 'inherit', fontWeight: 600 },
  authRight:    { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 },
  sessionMeta:  { fontSize: 11.5, color: '#6B7280', textAlign: 'right', lineHeight: 1.5 },
  secBtn:       { background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 600, color: '#0D2B55', cursor: 'pointer', fontFamily: 'inherit' },

  alertBanner:  { background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', borderRadius: 10, padding: '10px 16px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 },
  alertBtn:     { background: '#0D2B55', color: '#fff', border: 'none', borderRadius: 7, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' },

  statsGrid:    { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 16 },
  statCard:     { background: '#fff', border: '1px solid #E8E9EC', borderRadius: 12, padding: 16 },
  statIcon:     { width: 38, height: 38, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, marginBottom: 10 },
  statValue:    { fontSize: 27, fontWeight: 700, color: '#0D2B55', lineHeight: 1.1 },
  statLabel:    { fontSize: 12, color: '#6B7280', marginTop: 4 },
  statTrend:    { fontSize: 11.5, marginTop: 6, fontWeight: 500 },

  analyticsGrid:{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14, marginBottom: 16 },
  card:         { background: '#fff', border: '1px solid #E8E9EC', borderRadius: 12, padding: 18 },
  cardHeader:   { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  cardTitle:    { fontSize: 13.5, fontWeight: 600, color: '#0D2B55' },
  cardBadge:    { fontSize: 11, fontWeight: 600, color: '#4B5563', background: '#F3F4F6', padding: '2px 8px', borderRadius: 12 },
  cardLink:     { fontSize: 12, color: '#1A7A4C', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 },
  barTrack:     { width: '100%', height: 8, background: '#F3F4F6', borderRadius: 99, overflow: 'hidden' },
  barFill:      { height: '100%', borderRadius: 99, transition: 'width 0.35s ease' },
  maritalChip:  { fontSize: 11.5, color: '#374151', background: '#F9FAFB', border: '1px solid #E5E7EB', padding: '4px 9px', borderRadius: 8 },
  emptyChart:   { fontSize: 12.5, color: '#9CA3AF', padding: '28px 0', textAlign: 'center' },

  midGrid:      { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 280px', gap: 14, marginBottom: 16 },
  treeCanvas:   { height: 220, border: '1px solid #F3F4F6', borderRadius: 8, background: '#FAFAFA' },
  legend:       { display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 10 },
  legendItem:   { display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#6B7280' },
  legendDot:    { width: 10, height: 10, borderRadius: '50%', border: '2px solid', flexShrink: 0 },
  panelEmpty:   { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 200 },
  avatar:       { width: 46, height: 46, borderRadius: '50%', background: '#0D2B55', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: 14, flexShrink: 0 },
  detailRow:    { display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #F9FAFB' },

  bottomGrid:   { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 },
  actRow:       { display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 9, borderBottom: '1px solid #F3F4F6' },
  actDot:       { width: 8, height: 8, borderRadius: '50%', background: '#1A7A4C', flexShrink: 0 },
  actRelPill:   { fontSize: 10.5, fontWeight: 600, color: '#0D2B55', background: '#EEF2FF', padding: '1px 6px', borderRadius: 10, marginLeft: 4 },
  bdayRow:      { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #F3F4F6' },
  bdayAvatar:   { width: 30, height: 30, borderRadius: '50%', background: '#EEF2FF', color: '#3730A3', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600 },
  emptyText:    { color: '#9CA3AF', fontSize: 13, textAlign: 'center', padding: '20px 0' },

  // Modal
  modalOverlay: { position: 'fixed', inset: 0, background: 'rgba(13,43,85,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 },
  modal:        { background: '#fff', borderRadius: 12, padding: 24, width: '100%', maxWidth: 420, boxShadow: '0 10px 30px rgba(0,0,0,0.2)' },
  closeBtn:     { background: 'none', border: 'none', fontSize: 18, color: '#6B7280', cursor: 'pointer' },
  modalLabel:   { display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5 },
  modalInput:   { width: '100%', padding: '10px 12px', border: '1px solid #D1D5DB', borderRadius: 8, fontSize: 14, marginBottom: 12, boxSizing: 'border-box', fontFamily: 'inherit' },
  modalError:   { background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#DC2626', fontSize: 12.5, padding: '8px 10px', borderRadius: 7, marginBottom: 10 },
  modalSuccess: { background: '#EDF7F2', border: '1px solid #A7F3D0', color: '#065F46', fontSize: 12.5, padding: '8px 10px', borderRadius: 7, marginBottom: 10 },
};
/**
 * Members.jsx
 * ───────────
 * Shows all family members in a card grid.
 * Features:
 *   - Loads all members from GET /api/members
 *   - Search by name / city / occupation
 *   - Delete a member
 *   - Click any card to view full details
 *   - Link to Add Member page
 */

import React, { useState, useEffect, useRef } from 'react';
import { getMembers, deleteMember, searchMembers, getPhotoUrl } from '../api/services';

export default function Members({ onNavigate }) {
  const [members,  setMembers]  = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState('');
  const [query,    setQuery]    = useState('');
  const [deleting, setDeleting] = useState(null);   // ID of member being deleted
  const [selected, setSelected] = useState(null);   // ID of member detail modal
  const requestId = useRef(0);

  // ── Load members or search as the query changes ───────────
  useEffect(() => {
    const currentRequest = ++requestId.current;
    const term = query.trim();
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const data = term
          ? await searchMembers(term)
          : await getMembers(1, 100);
        if (!cancelled && currentRequest === requestId.current) {
          setMembers(Array.isArray(data.members) ? data.members : []);
        }
      } catch (err) {
        if (!cancelled && currentRequest === requestId.current) {
          const detail = err.response?.data?.detail;
          setError(
            (typeof detail === 'string' && detail) ||
            (Array.isArray(detail) && detail.map((item) => item.msg).filter(Boolean).join(', ')) ||
            (err.response ? 'Could not load family members. Please try again.' : 'Cannot connect to the server. Check that the backend is running.')
          );
          setMembers([]);
        }
      } finally {
        if (!cancelled && currentRequest === requestId.current) setLoading(false);
      }
    }, term ? 250 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const handleSearch = (e) => setQuery(e.target.value);

  // ── Delete ────────────────────────────────────────────────
  const handleDelete = async (memberId, memberName) => {
    if (!window.confirm(`Delete ${memberName} from the family tree? This cannot be undone.`)) return;
    setDeleting(memberId);
    try {
      await deleteMember(memberId);
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
      setSelected((current) => current === memberId ? null : current);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(
        (typeof detail === 'string' && detail) ||
        (err.response ? 'Failed to delete the member. Please try again.' : 'Cannot connect to the server. Check that the backend is running.')
      );
    } finally {
      setDeleting(null);
    }
  };

  // ── Role pill color ───────────────────────────────────────
  const getRolePill = (relations) => {
    if (!relations || relations.length === 0)
      return { label: 'Root', bg: '#EDF7F2', color: '#065F46' };
    const rel = relations[0]?.relation_type || '';
    if (['Son', 'Daughter', 'Grandson', 'Granddaughter'].includes(rel))
      return { label: rel, bg: '#EEF2FF', color: '#3730A3' };
    if (['Father', 'Mother', 'Grandfather', 'Grandmother'].includes(rel))
      return { label: rel, bg: '#F0F9FF', color: '#0369A1' };
    if (rel === 'Spouse')
      return { label: rel, bg: '#FFFBEB', color: '#92400E' };
    return { label: rel || 'Member', bg: '#F3F4F6', color: '#374151' };
  };

  // ── Member detail modal ───────────────────────────────────
  const selectedMember = members.find((m) => m.id === selected);
  const selectedName = selectedMember
    ? [selectedMember.first_name, selectedMember.last_name].filter(Boolean).join(' ') || 'Unnamed member'
    : '';

  if (loading) return <div style={styles.center}><Spinner /></div>;

  return (
    <main style={styles.main}>

      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Family members</h1>
          <p style={styles.sub}>{members.length} members in your family tree</p>
        </div>
        <button style={styles.btnPrimary} onClick={() => onNavigate('Add member')}>
          + Add member
        </button>
      </div>

      {/* Search bar */}
      <div style={styles.searchWrap}>
        <span style={styles.searchIcon}>🔍</span>
        <input
          style={styles.searchInput}
          type="text"
          placeholder="Search by name, city or occupation..."
          value={query}
          onChange={handleSearch}
        />
      </div>

      {error && <p style={styles.error}>{error}</p>}

      {/* Members grid */}
      {members.length === 0 ? (
        <div style={styles.empty}>
          <div style={{ fontSize: '48px' }}>👨‍👩‍👧‍👦</div>
          <p style={{ color: '#6B7280', marginTop: '12px' }}>
            {query ? 'No members match your search.' : 'No members yet. Add your first family member!'}
          </p>
          {!query && (
            <button style={{ ...styles.btnPrimary, marginTop: '16px' }}
              onClick={() => onNavigate('Add member')}>
              Add first member
            </button>
          )}
        </div>
      ) : (
        <div style={styles.grid}>
          {members.map((m) => {
            const pill = getRolePill(m.relations);
            const firstName = String(m.first_name || '').trim();
            const lastName = String(m.last_name || '').trim();
            const fullName = [firstName, lastName].filter(Boolean).join(' ') || 'Unnamed member';
            const initials = `${firstName[0] || ''}${lastName[0] || ''}`.toUpperCase() || 'M';

            return (
              <div key={m.id} style={styles.card}>

                {/* Avatar */}
                <div style={styles.cardTop}>
                  <div style={styles.avatar}>
                    {m.photo_url ? (
                      <img
                        src={getPhotoUrl(m.id)}
                        alt={fullName}
                        style={styles.avatarImg}
                        onError={(e) => { e.target.style.display = 'none'; }}
                      />
                    ) : (
                      <span style={styles.avatarText}>{initials}</span>
                    )}
                  </div>
                  <span style={{ ...styles.pill, background: pill.bg, color: pill.color }}>
                    {pill.label}
                  </span>
                </div>

                {/* Info */}
                <h3 style={styles.memberName}>{fullName}</h3>
                <p style={styles.memberSub}>{m.occupation || '—'}</p>

                {/* Details */}
                <div style={styles.details}>
                  <DetailRow icon="🎂" text={m.dob || '—'} />
                  <DetailRow icon="📍" text={[m.city, m.state].filter(Boolean).join(', ') || '—'} />
                  <DetailRow icon="💍" text={m.status || '—'} />
                </div>

                {/* Actions */}
                <div style={styles.cardActions}>
                  <button style={styles.btnOutline} onClick={() => setSelected(m.id)}>
                    View details
                  </button>
                  <button
                    style={styles.btnDelete}
                    onClick={() => handleDelete(m.id, fullName)}
                    disabled={deleting === m.id}
                  >
                    {deleting === m.id ? '...' : '🗑'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail modal */}
      {selected && selectedMember && (
        <div style={styles.overlay} onClick={() => setSelected(null)}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            <button style={styles.closeBtn} onClick={() => setSelected(null)}>✕</button>
            <h2 style={styles.modalName}>{selectedName}</h2>
            <p style={{ color: '#1A7A4C', fontSize: '13px', marginBottom: '16px' }}>
              {getRolePill(selectedMember.relations).label}
            </p>
            {[
              { l: 'Gender',      v: selectedMember.gender || '—' },
              { l: 'Date of birth', v: selectedMember.dob || '—' },
              { l: 'Mobile',      v: selectedMember.mobile || '—' },
              { l: 'Email',       v: selectedMember.email  || '—' },
              { l: 'Occupation',  v: selectedMember.occupation || '—' },
              { l: 'Status',      v: selectedMember.status || '—' },
              { l: 'City',        v: selectedMember.city   || '—' },
              { l: 'State',       v: selectedMember.state  || '—' },
              { l: 'Notes',       v: selectedMember.notes  || '—' },
            ].map(({ l, v }) => (
              <div key={l} style={styles.modalRow}>
                <span style={styles.modalLabel}>{l}</span>
                <span style={styles.modalValue}>{v}</span>
              </div>
            ))}
            {selectedMember.relations?.length > 0 && (
              <div style={{ marginTop: '12px' }}>
                <p style={{ fontSize: '12px', fontWeight: 600, color: '#0D2B55', marginBottom: '6px' }}>
                  Relationships
                </p>
                {selectedMember.relations.map((r, i) => (
                  <div key={i} style={{ fontSize: '12px', color: '#6B7280', padding: '3px 0' }}>
                    {r.relation_type || 'Related to'}{' '}
                    {members.find((m) => m.id === String(r.member_id))
                      ? `of ${[
                        members.find((m) => m.id === String(r.member_id)).first_name,
                        members.find((m) => m.id === String(r.member_id)).last_name,
                      ].filter(Boolean).join(' ')}`
                      : 'of another family member'}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

// Small helper components
function DetailRow({ icon, text }) {
  return (
    <div style={{ display: 'flex', gap: '6px', fontSize: '12px', color: '#6B7280', padding: '2px 0' }}>
      <span>{icon}</span><span>{text}</span>
    </div>
  );
}

function Spinner() {
  return <div style={{ fontSize: '32px', animation: 'spin 1s linear infinite' }}>⏳</div>;
}

// ── Styles ────────────────────────────────────────────────────
const styles = {
  main:        { padding: '22px 24px', background: '#F7F8FA', minHeight: '100vh' },
  header:      { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '20px' },
  title:       { fontSize: '20px', fontWeight: 600, color: '#0D2B55' },
  sub:         { fontSize: '13px', color: '#9CA3AF', marginTop: '3px' },
  btnPrimary:  { background: '#0D2B55', color: '#fff', border: 'none', padding: '9px 18px', borderRadius: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' },
  btnOutline:  { background: '#fff', color: '#0D2B55', border: '1px solid #E8E9EC', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer', flex: 1 },
  btnDelete:   { background: '#FEF2F2', color: '#EF4444', border: '1px solid #FCA5A5', padding: '6px 10px', borderRadius: '6px', fontSize: '13px', cursor: 'pointer' },
  searchWrap:  { display: 'flex', alignItems: 'center', gap: '8px', background: '#fff', border: '1px solid #E8E9EC', borderRadius: '8px', padding: '8px 14px', marginBottom: '20px' },
  searchIcon:  { fontSize: '15px' },
  searchInput: { border: 'none', outline: 'none', flex: 1, fontSize: '14px', fontFamily: 'inherit', color: '#374151' },
  error:       { color: '#EF4444', fontSize: '13px', marginBottom: '12px' },
  grid:        { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' },
  card:        { background: '#fff', border: '1px solid #E8E9EC', borderRadius: '12px', padding: '18px' },
  cardTop:     { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' },
  avatar:      { width: '52px', height: '52px', borderRadius: '50%', background: '#0D2B55', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarImg:   { width: '100%', height: '100%', objectFit: 'cover' },
  avatarText:  { color: '#fff', fontWeight: 600, fontSize: '16px' },
  pill:        { display: 'inline-block', padding: '2px 8px', borderRadius: '20px', fontSize: '11px', fontWeight: 600 },
  memberName:  { fontSize: '15px', fontWeight: 600, color: '#0D2B55', marginBottom: '2px' },
  memberSub:   { fontSize: '12px', color: '#9CA3AF', marginBottom: '10px' },
  details:     { borderTop: '1px solid #F3F4F6', paddingTop: '10px', marginBottom: '14px', display: 'flex', flexDirection: 'column', gap: '4px' },
  cardActions: { display: 'flex', gap: '8px', alignItems: 'center' },
  empty:       { textAlign: 'center', padding: '60px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center' },
  center:      { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' },
  overlay:     { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modal:       { background: '#fff', borderRadius: '16px', padding: '28px', width: '100%', maxWidth: '440px', position: 'relative', maxHeight: '80vh', overflowY: 'auto' },
  closeBtn:    { position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', fontSize: '16px', cursor: 'pointer', color: '#6B7280' },
  modalName:   { fontSize: '18px', fontWeight: 600, color: '#0D2B55', marginBottom: '4px' },
  modalRow:    { display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #F9FAFB', fontSize: '13px' },
  modalLabel:  { color: '#9CA3AF' },
  modalValue:  { color: '#374151', fontWeight: 500, textAlign: 'right', maxWidth: '60%' },
};
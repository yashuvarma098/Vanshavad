/**
 * Certificate.jsx
 * ───────────────
 * Generates and downloads the Vanshavali PDF certificate.
 * Calls POST /api/certificate/generate
 * Browser automatically downloads the PDF file.
 */

import React, { useState, useEffect } from 'react';
import { generateCertificate, getTreeStats, getStoredUser } from '../api/services';

export default function Certificate() {
  const [loading,    setLoading]    = useState(false);
  const [success,    setSuccess]    = useState(false);
  const [error,      setError]      = useState('');
  const [stats,      setStats]      = useState(null);
  const [familyName, setFamilyName] = useState('');

  // Load stats and prefill family name from stored user
  useEffect(() => {
    const user = getStoredUser();
    if (user?.family_name) setFamilyName(user.family_name);

    getTreeStats().then(setStats).catch(() => {});
  }, []);

  const handleGenerate = async () => {
    if (!familyName.trim()) {
      setError('Please enter your family name');
      return;
    }
    setError('');
    setLoading(true);
    setSuccess(false);

    try {
      await generateCertificate({
        family_name:    familyName.trim(),
        head_member_id: '',
        generations:    3,
      });
      setSuccess(true);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to generate certificate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={styles.main}>
      <div style={styles.title}>
        <h1 style={styles.h1}>Vanshavali Certificate</h1>
        <p style={styles.sub}>Generate your official digital family lineage certificate</p>
      </div>

      <div style={styles.grid}>

        {/* Left — Generate form */}
        <div style={styles.card}>
          <div style={styles.cardHead}>
            <span style={styles.icon}>📜</span>
            <div>
              <h2 style={styles.cardTitle}>Generate Certificate</h2>
              <p style={styles.cardSub}>All family members will be included</p>
            </div>
          </div>

          {/* Stats preview */}
          {stats && (
            <div style={styles.statsRow}>
              <StatChip label="Members"     value={stats.total_members}   color="#EDF7F2" text="#065F46" />
              <StatChip label="Relations"   value={stats.total_relations} color="#EEF2FF" text="#3730A3" />
              <StatChip label="Generations" value={stats.generations}     color="#F0F9FF" text="#0369A1" />
            </div>
          )}

          {/* Family name input */}
          <div style={styles.field}>
            <label style={styles.label}>Family name *</label>
            <input
              style={styles.input}
              type="text"
              placeholder="e.g. Sharma"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
            />
          </div>

          {error   && <p style={styles.error}>{error}</p>}
          {success && (
            <div style={styles.successBox}>
              ✅ Certificate downloaded successfully!
            </div>
          )}

          <button
            style={{ ...styles.btn, opacity: loading ? 0.7 : 1 }}
            onClick={handleGenerate}
            disabled={loading}
          >
            {loading ? '⏳ Generating PDF...' : '⬇ Download Certificate PDF'}
          </button>

          <p style={styles.note}>
            The PDF will be downloaded automatically to your device.
            It includes all family members, their relationships,
            a declaration section, and a digital timestamp.
          </p>
        </div>

        {/* Right — What's included */}
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>What's included</h2>
          <div style={styles.includeList}>
            {[
              { icon: '🏷', text: 'Official certificate header with certificate number' },
              { icon: '👨‍👩‍👧‍👦', text: 'Complete list of all family members' },
              { icon: '🔗', text: 'Member relationships and generations' },
              { icon: '📍', text: 'Location details for each member' },
              { icon: '📅', text: 'Date of birth for all members' },
              { icon: '✍️', text: 'Signature block and declaration' },
              { icon: '🕐', text: 'Digital timestamp of generation' },
              { icon: '🔒', text: 'Issued by Vanshavad Digital Platform' },
            ].map(({ icon, text }) => (
              <div key={text} style={styles.includeRow}>
                <span style={styles.includeIcon}>{icon}</span>
                <span style={{ fontSize: '13px', color: '#374151' }}>{text}</span>
              </div>
            ))}
          </div>

          {/* Preview box */}
          <div style={styles.previewBox}>
            <div style={styles.previewHeader}>VANSHAVAD DIGITAL PLATFORM</div>
            <div style={styles.previewSub}>Vanshavali Certificate — Official Family Lineage Record</div>
            <div style={styles.previewLine} />
            <div style={styles.previewRow}>
              <span style={styles.previewLabel}>Certificate No:</span>
              <span style={styles.previewValue}>VAN-20241015123456</span>
            </div>
            <div style={styles.previewRow}>
              <span style={styles.previewLabel}>Family Name:</span>
              <span style={styles.previewValue}>{familyName || '—'} Family</span>
            </div>
            <div style={styles.previewRow}>
              <span style={styles.previewLabel}>Issued On:</span>
              <span style={styles.previewValue}>{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            </div>
            <div style={{ ...styles.previewLine, marginTop: '8px' }} />
            <p style={{ fontSize: '10px', color: '#9CA3AF', textAlign: 'center', marginTop: '8px' }}>
              PDF Preview — actual document will include full member table
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

function StatChip({ label, value, color, text }) {
  return (
    <div style={{ background: color, borderRadius: '8px', padding: '8px 14px', textAlign: 'center', flex: 1 }}>
      <div style={{ fontSize: '20px', fontWeight: 600, color: text }}>{value}</div>
      <div style={{ fontSize: '11px', color: text, marginTop: '2px' }}>{label}</div>
    </div>
  );
}

const styles = {
  main:         { padding: '22px 24px', background: '#F7F8FA', minHeight: '100vh' },
  title:        { marginBottom: '20px' },
  h1:           { fontSize: '20px', fontWeight: 600, color: '#0D2B55' },
  sub:          { fontSize: '13px', color: '#9CA3AF', marginTop: '3px' },
  grid:         { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' },
  card:         { background: '#fff', border: '1px solid #E8E9EC', borderRadius: '12px', padding: '22px' },
  cardHead:     { display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '18px' },
  icon:         { fontSize: '36px' },
  cardTitle:    { fontSize: '15px', fontWeight: 600, color: '#0D2B55', marginBottom: '2px' },
  cardSub:      { fontSize: '12px', color: '#9CA3AF' },
  statsRow:     { display: 'flex', gap: '8px', marginBottom: '18px' },
  field:        { display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '14px' },
  label:        { fontSize: '12px', fontWeight: 500, color: '#374151' },
  input:        { padding: '10px 12px', border: '1px solid #E8E9EC', borderRadius: '8px', fontSize: '14px', color: '#111', outline: 'none', fontFamily: 'inherit' },
  error:        { color: '#EF4444', fontSize: '13px', marginBottom: '8px' },
  successBox:   { background: '#EDF7F2', border: '1px solid #A7F3D0', borderRadius: '8px', padding: '10px 14px', fontSize: '13px', color: '#065F46', marginBottom: '12px' },
  btn:          { width: '100%', background: '#0D2B55', color: '#fff', border: 'none', padding: '12px', borderRadius: '8px', fontSize: '14px', fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', marginBottom: '14px' },
  note:         { fontSize: '12px', color: '#9CA3AF', lineHeight: '1.6' },
  includeList:  { display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' },
  includeRow:   { display: 'flex', alignItems: 'center', gap: '10px' },
  includeIcon:  { fontSize: '16px', width: '24px', textAlign: 'center', flexShrink: 0 },
  previewBox:   { background: '#F9FAFB', border: '1px solid #E8E9EC', borderRadius: '8px', padding: '14px' },
  previewHeader:{ fontSize: '11px', fontWeight: 700, color: '#0D2B55', textAlign: 'center', marginBottom: '2px' },
  previewSub:   { fontSize: '9px', color: '#1A7A4C', textAlign: 'center', marginBottom: '8px' },
  previewLine:  { height: '1px', background: '#0D2B55', marginBottom: '8px' },
  previewRow:   { display: 'flex', justifyContent: 'space-between', fontSize: '10px', padding: '3px 0' },
  previewLabel: { color: '#0D2B55', fontWeight: 600 },
  previewValue: { color: '#374151' },
};
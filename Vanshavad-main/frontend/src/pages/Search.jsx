/**
 * Search.jsx
 * ──────────
 * Real-time search across all family members.
 * Calls GET /api/members/search/query?q=...
 * Debounced — waits 400ms after typing before calling API.
 */

import React, { useState, useEffect, useRef } from 'react';
import { searchMembers } from '../api/services';

export default function Search() {
  const [query,   setQuery]   = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const debounceRef = useRef(null);
  const requestId = useRef(0);

  // Debounced search — waits 400ms after user stops typing
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const currentRequest = ++requestId.current;
    let active = true;

    if (query.trim().length < 2) {
      setResults([]);
      setSearched(false);
      setLoading(false);
      setError('');
      return;
    }

    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const data = await searchMembers(query.trim());
        if (active && currentRequest === requestId.current) {
          setResults(Array.isArray(data.members) ? data.members : []);
          setSearched(true);
        }
      } catch (err) {
        if (active && currentRequest === requestId.current) {
          const detail = err.response?.data?.detail;
          setError(
            (typeof detail === 'string' && detail) ||
            (err.response ? 'Could not search family members. Please try again.' : 'Cannot connect to the server.')
          );
          setResults([]);
          setSearched(true);
        }
      } finally {
        if (active && currentRequest === requestId.current) setLoading(false);
      }
    }, 400);

    return () => {
      active = false;
      clearTimeout(debounceRef.current);
    };
  }, [query]);

  return (
    <main style={styles.main}>
      <h1 style={styles.title}>Search members</h1>
      <p style={styles.sub}>Search by name, city or occupation</p>

      {/* Search input */}
      <div style={styles.searchBox}>
        <span style={{ fontSize: '18px' }}>🔍</span>
        <input
          style={styles.input}
          type="text"
          placeholder="Type to search... (min 2 characters)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        {query && (
          <button style={styles.clearBtn} onClick={() => { setQuery(''); setResults([]); setSearched(false); }}>✕</button>
        )}
      </div>

      {/* Results */}
      {loading && (
        <div style={styles.center}>
          <p style={{ color: '#9CA3AF' }}>Searching...</p>
        </div>
      )}

      {error && <p style={styles.error} role="alert">{error}</p>}

      {!loading && searched && results.length === 0 && (
        <div style={styles.center}>
          <div style={{ fontSize: '40px' }}>🔎</div>
          <p style={{ color: '#6B7280', marginTop: '12px' }}>
            No members found for "<strong>{query}</strong>"
          </p>
        </div>
      )}

      {!loading && results.length > 0 && (
        <>
          <p style={styles.resultCount}>
            {results.length} result{results.length !== 1 ? 's' : ''} for "{query}"
          </p>
          <div style={styles.resultList}>
            {results.map((m) => {
              const firstName = String(m.first_name || '').trim();
              const lastName = String(m.last_name || '').trim();
              const fullName = [firstName, lastName].filter(Boolean).join(' ') || 'Unnamed member';
              const initials = `${firstName[0] || ''}${lastName[0] || ''}`.toUpperCase() || 'M';
              const relation = m.relations?.[0]?.relation_type || 'Root';

              return (
                <div key={m.id} style={styles.resultCard}>
                  <div style={styles.avatar}>{initials}</div>
                  <div style={styles.info}>
                    <div style={styles.name}>
                      {/* Highlight matching text */}
                      {fullName}
                    </div>
                    <div style={styles.details}>
                      <span>{relation}</span>
                      {m.occupation && <><span style={styles.dot}>·</span><span>{m.occupation}</span></>}
                      {m.city && <><span style={styles.dot}>·</span><span>📍 {m.city}</span></>}
                    </div>
                  </div>
                  <div style={styles.meta}>
                    <span style={styles.dob}>🎂 {m.dob || '—'}</span>
                    <span style={{ ...styles.pill, background: m.status === 'Married' ? '#EDF7F2' : '#EEF2FF', color: m.status === 'Married' ? '#065F46' : '#3730A3' }}>
                      {m.status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {!searched && !loading && (
        <div style={styles.placeholder}>
          <div style={{ fontSize: '64px', marginBottom: '16px' }}>🌳</div>
          <h3 style={{ color: '#374151', fontWeight: 500, marginBottom: '8px' }}>Search your family tree</h3>
          <p style={{ color: '#9CA3AF', fontSize: '13px' }}>
            Search by first name, last name, city, or occupation.<br />
            Results appear as you type.
          </p>
        </div>
      )}
    </main>
  );
}

const styles = {
  main:        { padding: '22px 24px', background: '#F7F8FA', minHeight: '100vh' },
  title:       { fontSize: '20px', fontWeight: 600, color: '#0D2B55', marginBottom: '3px' },
  sub:         { fontSize: '13px', color: '#9CA3AF', marginBottom: '20px' },
  error:       { color: '#DC2626', fontSize: '13px', marginBottom: '12px' },
  searchBox:   { display: 'flex', alignItems: 'center', gap: '10px', background: '#fff', border: '1.5px solid #0D2B55', borderRadius: '12px', padding: '12px 18px', marginBottom: '20px' },
  input:       { flex: 1, border: 'none', outline: 'none', fontSize: '16px', fontFamily: 'inherit', color: '#111' },
  clearBtn:    { background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer', fontSize: '16px', padding: '0' },
  center:      { display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 0' },
  resultCount: { fontSize: '13px', color: '#9CA3AF', marginBottom: '12px' },
  resultList:  { display: 'flex', flexDirection: 'column', gap: '8px' },
  resultCard:  { background: '#fff', border: '1px solid #E8E9EC', borderRadius: '10px', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '14px' },
  avatar:      { width: '44px', height: '44px', borderRadius: '50%', background: '#0D2B55', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, fontSize: '14px', flexShrink: 0 },
  info:        { flex: 1 },
  name:        { fontSize: '15px', fontWeight: 600, color: '#0D2B55', marginBottom: '4px' },
  details:     { display: 'flex', gap: '4px', flexWrap: 'wrap', fontSize: '12px', color: '#6B7280' },
  dot:         { color: '#D1D5DB' },
  meta:        { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' },
  dob:         { fontSize: '11px', color: '#9CA3AF' },
  pill:        { fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '12px' },
  placeholder: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '60px 40px' },
};
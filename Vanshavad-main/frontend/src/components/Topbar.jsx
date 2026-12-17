/**
 * Topbar.jsx — Top navigation bar with live user verification status and logout.
 */
import React from 'react';
import { useAuth } from '../context/AuthContext';

const NAV_LINKS = ['Dashboard', 'Family tree', 'Members', 'Certificate', 'Search'];

export default function Topbar({ activePage, onNavigate, onLogout, notifCount = 0 }) {
  const { user } = useAuth();
  const firstName = user?.full_name?.split(' ')[0] || user?.family_name || 'User';
  const initials  = (
    (user?.full_name?.split(' ')[0]?.[0] || 'U') +
    (user?.family_name?.[0] || '')
  ).toUpperCase();

  return (
    <header className="topbar">
      <div className="topbar-logo" style={{ cursor: 'pointer' }} onClick={() => onNavigate('Dashboard')}>
        Vansha<span>vad</span>
      </div>

      <nav className="topbar-nav">
        {NAV_LINKS.map((link) => (
          <a
            key={link}
            className={activePage === link ? 'active' : ''}
            onClick={() => onNavigate(link)}
          >
            {link}
          </a>
        ))}
      </nav>

      <div className="topbar-end">
        <button
          className="icon-btn"
          aria-label="Notifications"
          title={notifCount > 0 ? `${notifCount} upcoming birthday / request notifications` : 'No new notifications'}
          onClick={() => onNavigate('Dashboard')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          {notifCount > 0 && <span className="notif-badge">{notifCount}</span>}
        </button>

        {user?.is_verified && (
          <span style={{
            fontSize: 11, fontWeight: 600, background: '#EDF7F2', color: '#065F46',
            padding: '3px 8px', borderRadius: 12, border: '1px solid #A7F3D0',
          }}>
            ✓ Verified
          </span>
        )}

        <span style={{ fontSize: 13, color: '#374151', fontWeight: 500 }}>{firstName}</span>

        <div
          className="user-avatar"
          title={`${user?.full_name || ''} (+91 ${user?.mobile || ''})`}
          onClick={() => onNavigate('Settings')}
        >
          {initials}
        </div>

        <button onClick={onLogout} style={{
          background: 'none', border: '1px solid #E8E9EC', borderRadius: 7,
          padding: '5px 10px', cursor: 'pointer', fontSize: 12, color: '#6B7280',
          fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 4,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
            <polyline points="16 17 21 12 16 7"/>
            <line x1="21" y1="12" x2="9" y2="12"/>
          </svg>
          Logout
        </button>
      </div>
    </header>
  );
}
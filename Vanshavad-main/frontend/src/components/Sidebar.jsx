/**
 * Sidebar.jsx — Left sidebar with real badge counts and working routes.
 */
import React from 'react';

function Icon({ path }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {path}
    </svg>
  );
}

const ICONS = {
  dashboard:   <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></>,
  tree:        <><circle cx="12" cy="5" r="3"/><line x1="12" y1="8" x2="12" y2="14"/><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><line x1="9" y1="14" x2="6" y2="14"/><line x1="15" y1="14" x2="18" y2="14"/></>,
  users:       <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
  addUser:     <><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></>,
  link:        <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></>,
  certificate: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><circle cx="10" cy="14" r="2"/><path d="M10 16v4"/></>,
  search:      <><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></>,
  cake:        <><path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v2M12 8v2M17 8v2"/></>,
  settings:    <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
  logout:      <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></>,
};

export default function Sidebar({ activePage, onNavigate, onLogout, birthdayCount = 0, pendingLinks = 0 }) {
  const Item = ({ label, target, icon, badge, badgeVariant = '' }) => (
    <div
      className={`sidebar-item ${activePage === (target || label) ? 'active' : ''}`}
      onClick={() => onNavigate(target || label)}
    >
      <Icon path={ICONS[icon]} />
      {label}
      {badge !== undefined && badge !== null && badge !== 0 && (
        <span className={`sidebar-badge ${badgeVariant}`}>{badge}</span>
      )}
    </div>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-section">Menu</div>
      <Item label="Dashboard"     icon="dashboard" />
      <Item label="Family tree"   icon="tree" badge={pendingLinks > 0 ? pendingLinks : null} />
      <Item label="Members"       icon="users" />
      <Item label="Add member"    icon="addUser" />
      <Item label="Relationships" target="Family tree" icon="link" />

      <div className="sidebar-section">Tools</div>
      <Item label="Certificate"   icon="certificate" badge="PDF" badgeVariant="green" />
      <Item label="Search"        icon="search" />
      <Item label="Birthdays"     target="Dashboard" icon="cake" badge={birthdayCount > 0 ? birthdayCount : null} />

      <div className="sidebar-spacer" />

      <div className="sidebar-section">Account</div>
      <Item label="Security"      target="Settings" icon="settings" />

      <div
        className="sidebar-item"
        onClick={onLogout}
        style={{ color: '#EF4444' }}
      >
        <Icon path={ICONS.logout} />
        Logout
      </div>
    </aside>
  );
}
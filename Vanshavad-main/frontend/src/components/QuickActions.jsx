import React from 'react';

const ACTIONS = [
  {
    label: 'Generate Vanshavali certificate',
    page: 'Certificate',
    cta: true,
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="#4ADE80" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <circle cx="10" cy="14" r="2"/>
        <path d="M10 16v4"/>
      </svg>
    ),
  },
  {
    label: 'Add new family member',
    page: 'Add member',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
        <circle cx="8.5" cy="7" r="4"/>
        <line x1="20" y1="8" x2="20" y2="14"/>
        <line x1="23" y1="11" x2="17" y2="11"/>
      </svg>
    ),
  },
  {
    label: 'Link relationships',
    page: 'Family tree',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
      </svg>
    ),
  },
  {
    label: 'Search family members',
    page: 'Search',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8"/>
        <line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
    ),
  },
  {
    label: 'Upload profile photo',
    page: 'Add member',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="18" height="18" rx="2"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <polyline points="21 15 16 10 5 21"/>
      </svg>
    ),
  },
];

export default function QuickActions() {
  const navigate = (page) => {
    window.dispatchEvent(new CustomEvent('vanshavad:navigate', { detail: page }));
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
          </svg>
          Quick actions
        </div>
      </div>

      <div className="action-list">
        {ACTIONS.map(({ label, icon, cta, page }) => (
          <button
            key={label}
            className={`action-row ${cta ? 'cta' : ''}`}
            onClick={() => navigate(page)}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
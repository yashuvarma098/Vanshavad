import React, { useEffect, useState } from 'react';
import { getUpcomingBirthdays } from '../api/services';

const AVATAR_COLORS = [
  { background: '#EDF7F2', color: '#065F46' },
  { background: '#EEF2FF', color: '#3730A3' },
  { background: '#FDF2F8', color: '#9D174D' },
  { background: '#FFF7ED', color: '#9A3412' },
];

function pillClass(days) {
  if (days <= 3) return 'amber';
  if (days <= 10) return 'blue';
  return 'gray';
}

function daysLabel(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days`;
}

export default function BirthdayReminders() {
  const [birthdays, setBirthdays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getUpcomingBirthdays(30)
      .then((data) => {
        if (active) setBirthdays(Array.isArray(data.birthdays) ? data.birthdays : []);
      })
      .catch((err) => {
        if (!active) return;
        const detail = err.response?.data?.detail;
        setError(
          (typeof detail === 'string' && detail) ||
          (err.response ? 'Could not load birthday reminders.' : 'Cannot connect to the server.')
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, []);

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="#1A7A4C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/>
            <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/>
            <path d="M2 21h20"/>
            <path d="M7 8v2M12 8v2M17 8v2"/>
            <path d="M7 4h.01M12 4h.01M17 4h.01"/>
          </svg>
          Upcoming birthdays
        </div>
        <button
          className="card-link"
          onClick={() => window.dispatchEvent(new CustomEvent('vanshavad:navigate', { detail: 'Members' }))}
        >
          See all
        </button>
      </div>

      <div>
        {loading && <p className="bday-date">Loading birthdays...</p>}
        {error && <p className="bday-date" role="alert">{error}</p>}
        {!loading && !error && birthdays.length === 0 && (
          <p className="bday-date">No birthdays in the next 30 days.</p>
        )}
        {!loading && !error && birthdays.map((birthday, index) => {
          const name = String(birthday.name || 'Family member').trim();
          const initials = name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
          const colors = AVATAR_COLORS[index % AVATAR_COLORS.length];
          const days = Number(birthday.days_left);

          return (
            <div className="bday-row" key={birthday.id}>
              <div className="bday-left">
                <div className="bday-avatar" style={{ background: colors.background, color: colors.color }}>
                  {initials || 'M'}
                </div>
                <div>
                  <div className="bday-name">{name}</div>
                  <div className="bday-date">{birthday.next_bday || birthday.dob || 'Date unavailable'}</div>
                </div>
              </div>
              <span className={`pill ${pillClass(days)}`}>
                {Number.isFinite(days) ? daysLabel(days) : 'Upcoming'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

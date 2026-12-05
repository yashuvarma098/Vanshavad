import React from 'react';
import { upcomingBirthdays } from '../data/familyData';

function pillClass(days) {
  if (days <= 3)  return 'amber';
  if (days <= 10) return 'blue';
  return 'gray';
}

export default function BirthdayReminders() {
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
        <button className="card-link">See all</button>
      </div>

      <div>
        {upcomingBirthdays.map(({ id, name, date, daysLeft, avatarBg, textColor, initials }) => (
          <div className="bday-row" key={id}>
            <div className="bday-left">
              <div
                className="bday-avatar"
                style={{ background: avatarBg, color: textColor }}
              >
                {initials}
              </div>
              <div>
                <div className="bday-name">{name}</div>
                <div className="bday-date">{date}</div>
              </div>
            </div>
            <span className={`pill ${pillClass(daysLeft)}`}>
              {daysLeft === 1 ? 'Tomorrow' : `${daysLeft} days`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
import React from 'react';

export default function StatCard({ icon, value, label, trend, trendColor, iconColor }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${iconColor}`}>
        {icon}
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {trend && (
        <div className={`stat-trend ${trendColor || ''}`}>
          {trend}
        </div>
      )}
    </div>
  );
}
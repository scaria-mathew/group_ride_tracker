import React from 'react';
import './AlertBanner.css';

/**
 * AlertBanner: displays active Stopped / Fell Behind alerts on the live map
 * (matches the amber banner in wireframe 03-live-map.png).
 */
export default function AlertBanner({ alerts = [] }) {
  if (!alerts.length) return null;

  return (
    <div className="alert-banner-stack" role="status" aria-live="polite">
      {alerts.map((alert) => (
        <div key={alert.alertId || `${alert.userId}-${alert.type}`} className="alert-banner-item">
          <span className="alert-banner-icon" aria-hidden="true">⚠️</span>
          <span className="alert-banner-text">{alert.message}</span>
        </div>
      ))}
    </div>
  );
}

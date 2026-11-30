import React from 'react';
import './ConsentScreen.css';

/**
 * ConsentScreen: shown before a member starts sharing their live GPS location.
 * Required by PROJECT_BRIEF.md §7 & §9: clear consent before sharing begins.
 */
export default function ConsentScreen({ groupName, onAccept, onViewOnly }) {
  return (
    <div className="consent-overlay">
      <div className="consent-card">
        <div className="consent-icon" aria-hidden="true">📍</div>
        <h2>Share live location?</h2>
        <p className="consent-desc">
          The ride for <strong>{groupName}</strong> is active. Choose whether to share your live GPS position with approved group members.
        </p>

        <ul className="consent-list">
          <li>Your location is updated every 4 seconds while sharing is on.</li>
          <li>Only approved members of <strong>{groupName}</strong> can see your marker.</li>
          <li>Sharing stops automatically when the leader ends the ride, or when you tap Stop.</li>
        </ul>

        <button
          type="button"
          className="btn btn-teal-solid consent-accept-btn"
          onClick={onAccept}
        >
          Allow &amp; Share Location
        </button>

        <button
          type="button"
          className="btn btn-secondary consent-decline-btn"
          onClick={onViewOnly}
        >
          View Map Without Sharing
        </button>
      </div>
    </div>
  );
}

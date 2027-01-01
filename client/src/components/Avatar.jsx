import React from 'react';
import './Avatar.css';

const AVATAR_PALETTE = ['av-teal', 'av-blue', 'av-orange', 'av-purple', 'av-pink', 'av-cyan'];

function pickColorClass(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

/**
 * WhatsApp-style Avatar: shows uploaded photo if available,
 * otherwise falls back to the first letter of the user's name.
 */
export default function Avatar({ displayName = '?', avatarUrl = null, size = 'md' }) {
  const initial = (displayName.trim().charAt(0) || '?').toUpperCase();
  const colorClass = pickColorClass(displayName);

  return (
    <div className={`grt-avatar grt-avatar-${size} ${!avatarUrl ? colorClass : ''}`}>
      {avatarUrl ? (
        <img src={avatarUrl} alt={displayName} className="grt-avatar-img" />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

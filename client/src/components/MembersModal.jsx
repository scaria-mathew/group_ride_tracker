import React, { useState } from 'react';
import { useModalBackHandler } from '../hooks/useModalBackHandler.js';
import Avatar from './Avatar.jsx';
import './MembersModal.css';

/**
 * MembersModal: bottom-sheet / modal opened from LiveRidePage ("Members" button)
 * so the live map keeps running underneath.
 * - Shows group code (with Copy) and "Ride in progress" status (never "Start ride").
 * - Leader sees "Remove" for non-leader members and "End ride".
 * - Non-leaders see a read-only member list.
 */
export default function MembersModal({
  group,
  members = [],
  currentUserId,
  isLeader,
  onClose,
  onRemoveMember,
  onEndRide,
  onRenameGroup
}) {
  const [copied, setCopied] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  useModalBackHandler(true, onClose);

  const handleCopy = async () => {
    if (!group?.code) return;
    try {
      await navigator.clipboard.writeText(group.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    if (!onRenameGroup) return;
    const trimmed = nameInput.trim();
    if (trimmed.length < 2 || trimmed.length > 50) return;
    setIsSavingName(true);
    try {
      await onRenameGroup(trimmed);
      setIsEditingName(false);
    } finally {
      setIsSavingName(false);
    }
  };

  return (
    <div className="members-modal-backdrop" onClick={onClose}>
      <div className="members-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="members-modal-header">
          <div>
            <span className="ride-progress-pill">Ride in progress</span>
            {isEditingName ? (
              <form className="members-rename-form" onSubmit={handleRenameSubmit}>
                <input
                  type="text"
                  className="members-rename-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={50}
                  autoFocus
                />
                <button type="submit" className="btn-members-rename" disabled={isSavingName}>
                  {isSavingName ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn-members-rename"
                  onClick={() => setIsEditingName(false)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="members-modal-title-row">
                <h2>{group?.name || 'Group Members'}</h2>
                {isLeader && onRenameGroup && (
                  <button
                    type="button"
                    className="btn-members-rename"
                    onClick={() => {
                      setNameInput(group?.name || '');
                      setIsEditingName(true);
                    }}
                  >
                    Edit
                  </button>
                )}
              </div>
            )}
          </div>
          <button type="button" className="members-modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Group Code */}
        {group?.code && (
          <div className="members-modal-code-row">
            <div>
              <div className="code-label">Group code</div>
              <div className="code-value">{group.code.split('').join(' ')}</div>
            </div>
            <button type="button" className="btn-copy-code" onClick={handleCopy}>
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
        )}

        {/* Member List */}
        <div className="members-modal-list">
          <h3>Members ({members.length})</h3>
          {members.map((m) => {
            const isSelf = m.userId === currentUserId;
            const vehicleText = m.vehicleType === 'car' ? 'Car' : 'Bike';
            return (
              <div key={m.userId} className="members-modal-row">
                <div className="member-info">
                  <Avatar displayName={m.displayName} avatarUrl={m.avatarUrl} size="md" />
                  <div>
                    <div className="member-name">
                      {m.displayName} {isSelf && <span className="you-tag">(you)</span>}
                    </div>
                    <div className="member-meta">
                      {vehicleText}{m.role === 'leader' ? ', Leader' : ''}
                    </div>
                  </div>
                </div>

                {isLeader && !isSelf && (
                  <button
                    type="button"
                    className="btn-remove-link"
                    onClick={() => onRemoveMember(m.userId, m.displayName)}
                  >
                    Remove
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Leader-only End Ride button */}
        {isLeader && (
          <div className="members-modal-footer">
            <button type="button" className="btn btn-danger members-end-btn" onClick={onEndRide}>
              End ride
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import React from 'react';
import '../pages/WaitingApprovalPage.css';

/**
 * RemovedNoticeCard: Shown when a member is removed from a group by the leader,
 * giving clear context before they return to Join / Create Group.
 */
export default function RemovedNoticeCard({ groupName, onBack }) {
  return (
    <div className="waiting-page">
      <div className="waiting-card" role="alert">
        <div className="waiting-spinner" aria-hidden="true">🚫</div>
        <h1>You were removed from the group</h1>
        <p className="waiting-subtitle">
          {groupName ? (
            <>The group leader removed you from <strong>{groupName}</strong>.</>
          ) : (
            'The group leader removed you from this group.'
          )}
        </p>
        <button
          type="button"
          className="btn btn-teal-solid waiting-back-btn"
          onClick={onBack}
        >
          Back to Join / Create Group
        </button>
      </div>
    </div>
  );
}

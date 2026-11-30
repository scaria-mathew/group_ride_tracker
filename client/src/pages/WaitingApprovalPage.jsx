import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getGroup } from '../api.js';
import { useSocket } from '../hooks/useSocket.js';
import './WaitingApprovalPage.css';

/**
 * WaitingApprovalPage: shown after a rider submits a join code.
 * The leader must approve them before they can see the group or live map.
 * Listens for Socket.IO 'member:approved' and 'member:removed' events,
 * and also checks status periodically as a fallback.
 */
export default function WaitingApprovalPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const { socket } = useSocket();

  const [groupName, setGroupName] = useState('your group');
  const [statusMessage, setStatusMessage] = useState('');

  // Load initial group status (and poll every 5s in case a socket event was missed)
  useEffect(() => {
    let active = true;

    async function checkStatus() {
      try {
        const data = await getGroup(groupId);
        if (!active) return;

        if (data.group?.name) {
          setGroupName(data.group.name);
        }

        if (data.membership?.status === 'approved') {
          navigate(`/lobby/${groupId}`, { replace: true });
        }
      } catch (err) {
        if (!active) return;
        setStatusMessage(err.message || 'Your request was declined or removed.');
      }
    }

    checkStatus();
    const interval = setInterval(checkStatus, 5000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [groupId, navigate]);

  // Listen for real-time approval or rejection from the leader
  useEffect(() => {
    if (!socket) return;

    const handleApproved = (data) => {
      if (data.groupId === groupId) {
        navigate(`/lobby/${groupId}`, { replace: true });
      }
    };

    const handleRemoved = (data) => {
      if (data.groupId === groupId) {
        setStatusMessage('Your join request was declined by the group leader.');
      }
    };

    socket.on('member:approved', handleApproved);
    socket.on('member:removed', handleRemoved);

    return () => {
      socket.off('member:approved', handleApproved);
      socket.off('member:removed', handleRemoved);
    };
  }, [socket, groupId, navigate]);

  return (
    <div className="waiting-page">
      <div className="waiting-card">
        {!statusMessage ? (
          <>
            <div className="waiting-spinner" aria-hidden="true">⏳</div>
            <h1>Waiting for leader approval</h1>
            <p className="waiting-subtitle">
              Your request to join <strong>{groupName}</strong> has been sent.
              You will enter the lobby automatically once the group leader approves you.
            </p>
          </>
        ) : (
          <>
            <div className="waiting-spinner" aria-hidden="true">🚫</div>
            <h1>Request not approved</h1>
            <p className="waiting-subtitle">{statusMessage}</p>
          </>
        )}

        <button
          type="button"
          className="btn btn-secondary waiting-back-btn"
          onClick={() => navigate('/groups', { replace: true })}
        >
          Back to Join / Create Group
        </button>
      </div>
    </div>
  );
}

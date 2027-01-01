import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../hooks/useSocket.js';
import {
  getGroup,
  updateGroupName,
  approveMember,
  removeMember,
  leaveGroup,
  startRide
} from '../api.js';
import Avatar from '../components/Avatar.jsx';
import ProfileSettingsModal from '../components/ProfileSettingsModal.jsx';
import RemovedNoticeCard from '../components/RemovedNoticeCard.jsx';
import './LobbyPage.css';

/**
 * LobbyPage: Group Lobby screen (matches wireframe 02-group-lobby-leader.png).
 *
 * - Shows group name and 6-character code with a Copy button.
 * - Leader sees Join Requests (Approve / Reject), Remove buttons, and Start Ride.
 * - Non-leader members see the approved member list and wait for the leader to start.
 * - Any member can leave the group.
 * - Real-time Socket.IO updates: member:request, member:approved, member:removed, ride:started.
 */
export default function LobbyPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();

  const [group, setGroup] = useState(null);
  const [membership, setMembership] = useState(null);
  const [members, setMembers] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [copied, setCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isStartingRide, setIsStartingRide] = useState(false);
  const [wasRemoved, setWasRemoved] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);

  const loadGroup = useCallback(async () => {
    try {
      const data = await getGroup(groupId);
      if (data.membership?.status === 'pending') {
        navigate(`/waiting/${groupId}`, { replace: true });
        return;
      }
      if (data.activeRide) {
        navigate(`/ride/${groupId}`, { replace: true });
        return;
      }
      setGroup(data.group);
      setMembership(data.membership);
      setMembers(data.members || []);
      setPendingRequests(data.pendingRequests || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load group');
    } finally {
      setIsLoading(false);
    }
  }, [groupId, navigate]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  // Join the group's Socket.IO room for real-time lobby updates
  useEffect(() => {
    if (!socket || !isConnected || !groupId || !membership || membership.status !== 'approved') {
      return;
    }

    socket.emit('room:join', {
      roomId: groupId,
      userId: user._id,
      displayName: user.displayName,
      vehicleType: user.vehicleType || 'bike'
    });
  }, [socket, isConnected, groupId, membership, user]);

  // Listen for real-time lobby events
  useEffect(() => {
    if (!socket) return;

    const handleMemberRequest = (data) => {
      if (data.groupId !== groupId) return;
      // Refresh group details or append pending request
      loadGroup();
    };

    const handleMemberApproved = (data) => {
      if (data.groupId !== groupId) return;
      loadGroup();
    };

    const handleMemberRemoved = (data) => {
      if (data.groupId !== groupId) return;
      if (data.userId === user._id) {
        setWasRemoved(true);
        return;
      }
      loadGroup();
    };

    const handleRideStarted = (data) => {
      if (data.groupId !== groupId) return;
      navigate(`/ride/${groupId}`, { replace: true });
    };

    const handleGroupUpdated = (data) => {
      if (data.groupId !== groupId) return;
      setGroup((prev) => (prev ? { ...prev, name: data.name } : prev));
    };

    socket.on('member:request', handleMemberRequest);
    socket.on('member:approved', handleMemberApproved);
    socket.on('member:removed', handleMemberRemoved);
    socket.on('ride:started', handleRideStarted);
    socket.on('group:updated', handleGroupUpdated);

    return () => {
      socket.off('member:request', handleMemberRequest);
      socket.off('member:approved', handleMemberApproved);
      socket.off('member:removed', handleMemberRemoved);
      socket.off('ride:started', handleRideStarted);
      socket.off('group:updated', handleGroupUpdated);
    };
  }, [socket, groupId, user._id, navigate, loadGroup]);

  const isLeader = membership?.role === 'leader';

  // Format spaced code like "K 7 M 2 Q X" as in wireframe
  const formattedCode = group?.code ? group.code.split('').join(' ') : '';

  const handleCopyCode = async () => {
    if (!group?.code) return;
    try {
      await navigator.clipboard.writeText(group.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API unavailable
      setCopied(false);
    }
  };

  const handleApprove = async (targetUserId) => {
    setError('');
    try {
      await approveMember(groupId, targetUserId);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRejectOrRemove = async (targetUserId, name, isPending) => {
    const verb = isPending ? 'reject' : 'remove';
    if (!window.confirm(`Are you sure you want to ${verb} ${name}?`)) return;
    setError('');
    try {
      await removeMember(groupId, targetUserId);
      await loadGroup();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStartRide = async () => {
    setError('');
    setIsStartingRide(true);
    try {
      await startRide(groupId);
      navigate(`/ride/${groupId}`, { replace: true });
    } catch (err) {
      setError(err.message);
      setIsStartingRide(false);
    }
  };

  const handleLeaveGroup = async () => {
    const msg = isLeader
      ? 'You are the group leader. Are you sure you want to leave this group?'
      : 'Are you sure you want to leave this group?';
    if (!window.confirm(msg)) return;

    try {
      await leaveGroup(groupId);
      navigate('/groups', { replace: true });
    } catch (err) {
      setError(err.message);
    }
  };

  if (isLoading) {
    return (
      <div className="lobby-page">
        <div className="lobby-container">
          <p className="lobby-loading">Loading group lobby…</p>
        </div>
      </div>
    );
  }

  if (wasRemoved) {
    return (
      <RemovedNoticeCard
        groupName={group?.name}
        onBack={() => navigate('/groups', { replace: true })}
      />
    );
  }

  if (!group) {
    return (
      <div className="lobby-page">
        <div className="lobby-container">
          <div className="lobby-error">⚠️ {error || 'Group not found'}</div>
          <button className="btn btn-secondary" onClick={() => navigate('/groups', { replace: true })}>
            Back to Join / Create Group
          </button>
        </div>
      </div>
    );
  }

  const handleSaveGroupName = async (e) => {
    e.preventDefault();
    const trimmed = editNameValue.trim();
    if (trimmed.length < 2 || trimmed.length > 50) {
      setError('Group name must be between 2 and 50 characters.');
      return;
    }
    setIsSavingName(true);
    setError('');
    try {
      const data = await updateGroupName(groupId, trimmed);
      setGroup((prev) => (prev ? { ...prev, name: data.group.name } : prev));
      setIsEditingName(false);
    } catch (err) {
      setError(err.message || 'Failed to rename group.');
    } finally {
      setIsSavingName(false);
    }
  };

  return (
    <div className="lobby-page">
      {showSettings && (
        <ProfileSettingsModal
          onClose={() => {
            setShowSettings(false);
            loadGroup();
          }}
        />
      )}
      <div className="lobby-container">
        {/* Top bar */}
        <div className="lobby-topbar">
          <div>
            <span className="lobby-eyebrow">Group</span>
            {isEditingName ? (
              <form className="lobby-rename-form" onSubmit={handleSaveGroupName}>
                <input
                  type="text"
                  className="lobby-rename-input"
                  value={editNameValue}
                  onChange={(e) => setEditNameValue(e.target.value)}
                  maxLength={50}
                  autoFocus
                />
                <button type="submit" className="btn-rename-inline" disabled={isSavingName}>
                  {isSavingName ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn-rename-inline"
                  onClick={() => setIsEditingName(false)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="lobby-title-row">
                <h1 className="lobby-title">{group.name}</h1>
                {isLeader && (
                  <button
                    type="button"
                    className="btn-rename-inline"
                    onClick={() => {
                      setEditNameValue(group.name);
                      setIsEditingName(true);
                    }}
                  >
                    Edit
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn-link-muted"
            onClick={() => setShowSettings(true)}
          >
            Settings
          </button>
        </div>

        {/* Group Code Card — matches wireframe */}
        <div className="lobby-code-card">
          <div>
            <div className="code-label">Group code</div>
            <div className="code-value">{formattedCode}</div>
          </div>
          <button
            type="button"
            className="btn-copy-code"
            onClick={handleCopyCode}
          >
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>

        {error && <div className="lobby-error">⚠️ {error}</div>}

        {/* Join Requests (Leader only) — matches wireframe */}
        {isLeader && pendingRequests.length > 0 && (
          <section className="lobby-section">
            <h2 className="lobby-section-title">
              Join requests ({pendingRequests.length})
            </h2>
            <div className="lobby-list">
              {pendingRequests.map((reqUser) => (
                <div key={reqUser.userId} className="lobby-card-row">
                  <div className="member-info">
                    <Avatar displayName={reqUser.displayName} avatarUrl={reqUser.avatarUrl} size="md" />
                    <div>
                      <div className="member-name">{reqUser.displayName}</div>
                      <div className="member-meta">
                        {reqUser.vehicleType === 'car' ? 'Car' : 'Bike'}
                      </div>
                    </div>
                  </div>
                  <div className="request-actions">
                    <button
                      type="button"
                      className="btn-approve"
                      onClick={() => handleApprove(reqUser.userId)}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn-reject"
                      onClick={() => handleRejectOrRemove(reqUser.userId, reqUser.displayName, true)}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Approved Members — matches wireframe */}
        <section className="lobby-section">
          <h2 className="lobby-section-title">Members ({members.length})</h2>
          <div className="lobby-list">
            {members.map((m) => {
              const isSelf = m.userId === user._id;
              const vehicleText = m.vehicleType === 'car' ? 'Car' : 'Bike';

              return (
                <div key={m.userId} className="lobby-card-row">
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
                      onClick={() => handleRejectOrRemove(m.userId, m.displayName, false)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Bottom Actions */}
        <div className="lobby-footer">
          {isLeader ? (
            <>
              <button
                type="button"
                className="btn btn-teal-solid lobby-start-btn"
                onClick={handleStartRide}
                disabled={isStartingRide}
              >
                {isStartingRide ? 'Starting ride…' : 'Start ride'}
              </button>
              <p className="lobby-hint">
                Only the leader sees approve, remove and start.
              </p>
            </>
          ) : (
            <div className="waiting-leader-banner">
              Waiting for the group leader to start the ride…
            </div>
          )}

          <button
            type="button"
            className="btn btn-teal-outline lobby-history-btn"
            onClick={() => navigate(`/history/${groupId}`)}
          >
            Ride history
          </button>

          <button
            type="button"
            className="btn btn-secondary lobby-leave-btn"
            onClick={handleLeaveGroup}
          >
            Leave group
          </button>
        </div>
      </div>
    </div>
  );
}

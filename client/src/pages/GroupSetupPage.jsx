import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { createGroup, joinGroup, deleteMyData } from '../api.js';
import './GroupSetupPage.css';

/**
 * GroupSetupPage: Join an existing group with a 6-character code,
 * or create a new group (matches wireframe 01-join-group.png).
 */
export default function GroupSetupPage({ onGroupJoined }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [code, setCode] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // Join an existing group by 6-character code
  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleaned = code.trim().toUpperCase().replace(/\s+/g, '');
    if (cleaned.length !== 6) {
      setError('Please enter a 6-character group code.');
      return;
    }

    setIsLoading(true);
    try {
      const data = await joinGroup(cleaned);
      if (onGroupJoined) {
        onGroupJoined(data.group, data.membership);
      }
      if (data.membership.status === 'approved') {
        navigate(`/lobby/${data.group._id}`);
      } else {
        navigate(`/waiting/${data.group._id}`);
      }
    } catch (err) {
      setError(err.message || 'Could not join group.');
    } finally {
      setIsLoading(false);
    }
  };

  // Create a new group (caller becomes leader)
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!groupName.trim()) {
      setError('Please enter a group name.');
      return;
    }

    setIsLoading(true);
    try {
      const data = await createGroup(groupName.trim());
      if (onGroupJoined) {
        onGroupJoined(data.group, data.membership);
      }
      navigate(`/lobby/${data.group._id}`);
    } catch (err) {
      setError(err.message || 'Could not create group.');
    } finally {
      setIsLoading(false);
    }
  };

  // Reset profile & delete stored server data with confirmation
  const handleResetProfile = async () => {
    if (!window.confirm('Delete your profile and all stored ride data from the server?')) return;
    try {
      await deleteMyData();
    } catch {
      // Still clear local profile if token was already removed
    }
    logout();
  };

  return (
    <div className="group-setup-page">
      <div className="group-setup-card">
        {/* Top bar showing current rider */}
        <div className="group-setup-userbar">
          <span className="user-pill">
            {user.vehicleType === 'car' ? '🚗' : '🏍️'} {user.displayName}
          </span>
          <button
            type="button"
            className="btn-link-muted"
            onClick={handleResetProfile}
          >
            Reset Profile
          </button>
        </div>

        <h1 className="group-setup-title">Join your group</h1>
        <p className="group-setup-subtitle">
          Enter a 6-character group code or start a new riding group.
        </p>

        {error && <div className="group-setup-error">⚠️ {error}</div>}

        {!showCreateForm ? (
          <form onSubmit={handleJoinSubmit}>
            <div className="form-group">
              <label htmlFor="groupCode">Group code</label>
              <input
                id="groupCode"
                type="text"
                className="form-input code-input"
                placeholder="e.g. K7M2QX"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                maxLength={8}
                autoFocus
              />
            </div>

            <button
              type="submit"
              className="btn btn-teal-solid group-primary-btn"
              disabled={isLoading}
            >
              {isLoading ? 'Sending request…' : 'Request to join'}
            </button>

            <button
              type="button"
              className="btn btn-teal-outline group-secondary-btn"
              onClick={() => {
                setError('');
                setShowCreateForm(true);
              }}
              disabled={isLoading}
            >
              Create a new group
            </button>
          </form>
        ) : (
          <form onSubmit={handleCreateSubmit}>
            <div className="form-group">
              <label htmlFor="groupName">Group name</label>
              <input
                id="groupName"
                type="text"
                className="form-input"
                placeholder="e.g. Kerala Ride Crew"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={40}
                autoFocus
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-teal-solid group-primary-btn"
              disabled={isLoading}
            >
              {isLoading ? 'Creating group…' : 'Create group'}
            </button>

            <button
              type="button"
              className="btn btn-teal-outline group-secondary-btn"
              onClick={() => {
                setError('');
                setShowCreateForm(false);
              }}
              disabled={isLoading}
            >
              Back to join with code
            </button>
          </form>
        )}

        <p className="group-setup-privacy">
          Location is shared only during a ride, and only with approved members.
        </p>
      </div>
    </div>
  );
}

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { getGroup, endRide, approveMember, removeMember } from '../api.js';
import { Map } from '../components/Map.jsx';
import ConsentScreen from '../components/ConsentScreen.jsx';
import './LiveRidePage.css';

/**
 * Format how long ago a timestamp was (e.g. "just now", "12s ago", "2m ago").
 */
function formatLastSeen(timestampMs) {
  if (!timestampMs) return 'waiting';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  return `${diffMin}m ago`;
}

/**
 * LiveRidePage: Active ride real-time tracking map.
 * - Shows ConsentScreen before enabling GPS sharing.
 * - Joins the group Socket.IO room (which seeds last-known positions).
 * - Leader sees an "End ride" button.
 * - Listens for ride:ended and member:removed events.
 */
export default function LiveRidePage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();

  const [group, setGroup] = useState(null);
  const [membership, setMembership] = useState(null);
  const [activeRide, setActiveRide] = useState(null);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [showConsent, setShowConsent] = useState(true);
  const [isSharingLocation, setIsSharingLocation] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [membersMap, setMembersMap] = useState({});
  const [tick, setTick] = useState(0); // forces last-seen timer refresh every 5s

  const userId = user._id;
  const displayName = user.displayName;
  const vehicleType = user.vehicleType || 'bike';

  // Refresh "last seen" labels every 5 seconds
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  // Load group and verify active ride exists
  useEffect(() => {
    getGroup(groupId)
      .then((data) => {
        if (data.membership?.status === 'pending') {
          navigate(`/waiting/${groupId}`, { replace: true });
          return;
        }
        if (!data.activeRide) {
          navigate(`/lobby/${groupId}`, { replace: true });
          return;
        }
        setGroup(data.group);
        setMembership(data.membership);
        setActiveRide(data.activeRide);
        setPendingRequests(data.pendingRequests || []);
      })
      .catch(() => {
        navigate('/groups', { replace: true });
      });
  }, [groupId, navigate]);

  // Join the group's Socket.IO room once connected
  useEffect(() => {
    if (!socket || !isConnected || !groupId || !activeRide) return;

    socket.emit('room:join', {
      roomId: groupId,
      userId,
      displayName,
      vehicleType
    });
  }, [socket, isConnected, groupId, activeRide, userId, displayName, vehicleType]);

  // Listen for real-time location updates, removals, and ride:ended
  useEffect(() => {
    if (!socket) return;

    const handleLocationUpdate = (data) => {
      setMembersMap((prev) => ({
        ...prev,
        [data.userId]: {
          ...data,
          lastSeen: data.receivedAt ? new Date(data.receivedAt).getTime() : Date.now()
        }
      }));
    };

    const handleMemberRemoved = (data) => {
      if (data.groupId !== groupId) return;
      if (data.userId === userId) {
        alert('You were removed from this group.');
        navigate('/groups', { replace: true });
        return;
      }
      setMembersMap((prev) => {
        const updated = { ...prev };
        delete updated[data.userId];
        return updated;
      });
    };

    const handleRideEnded = (data) => {
      if (data.groupId !== groupId) return;
      setIsSharingLocation(false);
      setIsSimulating(false);
      navigate(`/lobby/${groupId}`, { replace: true });
    };

    const handleMemberRequest = (data) => {
      if (data.groupId !== groupId) return;
      setPendingRequests((prev) => {
        if (prev.some((r) => r.userId === data.userId)) return prev;
        return [...prev, data];
      });
    };

    socket.on('location:update', handleLocationUpdate);
    socket.on('member:removed', handleMemberRemoved);
    socket.on('ride:ended', handleRideEnded);
    socket.on('member:request', handleMemberRequest);

    return () => {
      socket.off('location:update', handleLocationUpdate);
      socket.off('member:removed', handleMemberRemoved);
      socket.off('ride:ended', handleRideEnded);
      socket.off('member:request', handleMemberRequest);
    };
  }, [socket, groupId, userId, navigate]);

  const handleLocationEmit = useCallback((pos) => {
    if (!socket || !activeRide) return;

    socket.emit('location:update', {
      rideId: activeRide._id,
      lat: pos.lat,
      lng: pos.lng,
      accuracy: pos.accuracy,
      speed: pos.speed,
      heading: pos.heading,
      sentAt: pos.sentAt
    });

    setMembersMap((prev) => ({
      ...prev,
      [userId]: {
        userId,
        displayName,
        vehicleType,
        lat: pos.lat,
        lng: pos.lng,
        speed: pos.speed,
        receivedAt: new Date().toISOString(),
        lastSeen: Date.now()
      }
    }));
  }, [socket, activeRide, userId, displayName, vehicleType]);

  const { currentPosition, error: geoError } = useGeolocation({
    enabled: isSharingLocation && !isSimulating,
    onLocationUpdate: handleLocationEmit,
    intervalMs: 4000
  });

  // Simulation mode for desktop / stationary testing
  const simIntervalRef = useRef(null);
  useEffect(() => {
    if (!isSimulating) {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
      return;
    }

    let simLat = currentPosition?.lat || 12.9750;
    let simLng = currentPosition?.lng || 77.6090;

    simIntervalRef.current = setInterval(() => {
      simLat += 0.00018 + (Math.random() - 0.5) * 0.00005;
      simLng += 0.00012 + (Math.random() - 0.5) * 0.00005;

      handleLocationEmit({
        lat: simLat,
        lng: simLng,
        accuracy: 8,
        speed: 8.5,
        heading: 45,
        sentAt: new Date().toISOString()
      });
    }, 4000);

    return () => {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    };
  }, [isSimulating, handleLocationEmit, currentPosition]);

  const handleEndRide = async () => {
    if (!activeRide) return;
    if (!window.confirm('End the active ride for everyone in the group?')) return;
    try {
      await endRide(activeRide._id);
      navigate(`/lobby/${groupId}`, { replace: true });
    } catch (err) {
      alert(err.message || 'Failed to end ride');
    }
  };

  const handleApproveRequest = async (targetUserId) => {
    try {
      await approveMember(groupId, targetUserId);
      setPendingRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
    } catch (err) {
      alert(err.message || 'Failed to approve member');
    }
  };

  const handleRejectRequest = async (targetUserId) => {
    try {
      await removeMember(groupId, targetUserId);
      setPendingRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
    } catch (err) {
      alert(err.message || 'Failed to reject request');
    }
  };

  const isLeader = membership?.role === 'leader';
  const memberList = Object.values(membersMap);
  const selfMember = membersMap[userId];

  return (
    <div className="prototype-container" data-tick={tick}>
      {/* Consent screen before sharing GPS */}
      {showConsent && group && (
        <ConsentScreen
          groupName={group.name}
          onAccept={() => {
            setShowConsent(false);
            setIsSharingLocation(true);
          }}
          onViewOnly={() => {
            setShowConsent(false);
            setIsSharingLocation(false);
          }}
        />
      )}

      {/* Top Header */}
      <header className="prototype-header">
        <div className="header-title-group">
          <h1>{group ? group.name : 'Live Ride'}</h1>
          <span className="header-subtitle">
            {displayName} ({vehicleType === 'car' ? 'Car' : 'Bike'})
            {group?.code ? ` • Code: ${group.code}` : ''} &bull; Ride Active
          </span>
        </div>

        <div className="header-badges">
          <span className={`badge ${isConnected ? 'badge-connected' : 'badge-disconnected'}`}>
            <span className="status-dot"></span>
            {isConnected ? 'Connected' : 'Disconnected'}
          </span>

          {(isSharingLocation || isSimulating) && (
            <span className="badge badge-sharing">
              📡 Sharing GPS
            </span>
          )}

          {isLeader && (
            <button
              type="button"
              className="btn btn-danger end-ride-header-btn"
              onClick={handleEndRide}
            >
              End ride
            </button>
          )}
        </div>
      </header>

      {/* Real-time Map */}
      <div className="tracking-view">
        <div className="floating-controls">
          <div className="floating-card">
            <div className="controls-actions">
              <button
                className={`btn ${isSharingLocation ? 'btn-danger' : 'btn-success'}`}
                onClick={() => {
                  if (isSimulating) setIsSimulating(false);
                  setIsSharingLocation(!isSharingLocation);
                }}
              >
                {isSharingLocation ? '⏹️ Stop GPS Sharing' : '📍 Share Real GPS'}
              </button>

              <button
                className={`btn ${isSimulating ? 'btn-danger' : 'btn-secondary'}`}
                onClick={() => {
                  if (isSharingLocation) setIsSharingLocation(false);
                  setIsSimulating(!isSimulating);
                }}
              >
                {isSimulating ? '⏹️ Stop Simulation' : '🧪 Simulate Movement'}
              </button>
            </div>

            {geoError && <div className="error-banner">⚠️ {geoError}</div>}
          </div>

          {/* Leader-only: real-time join request popup banner during an active ride */}
          {isLeader && pendingRequests.length > 0 && (
            <div className="floating-card join-request-banner">
              <div className="join-request-banner-title">
                Join request ({pendingRequests.length})
              </div>
              {pendingRequests.map((reqUser) => (
                <div key={reqUser.userId} className="join-request-banner-row">
                  <span className="join-request-banner-name">
                    {reqUser.vehicleType === 'car' ? '🚗' : '🏍️'} <strong>{reqUser.displayName}</strong> wants to join
                  </span>
                  <div className="join-request-banner-actions">
                    <button
                      type="button"
                      className="btn-banner-approve"
                      onClick={() => handleApproveRequest(reqUser.userId)}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn-banner-reject"
                      onClick={() => handleRejectRequest(reqUser.userId)}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="map-container-area">
          <Map
            members={memberList}
            currentUserId={userId}
            selfPosition={selfMember ? { lat: selfMember.lat, lng: selfMember.lng } : null}
          />
        </div>

        {/* Bottom Members Drawer */}
        <div className="members-drawer">
          <div className="members-drawer-header">
            <h3>Group Vehicles ({memberList.length})</h3>
          </div>
          <div className="members-grid">
            {memberList.length === 0 ? (
              <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                Waiting for GPS coordinates…
              </span>
            ) : (
              memberList.map((m) => (
                <div key={m.userId} className="member-chip">
                  <span className="member-chip-icon">
                    {m.vehicleType === 'car' ? '🚗' : '🏍️'}
                  </span>
                  <span className="member-chip-name">
                    {m.displayName} {m.userId === userId && '(You)'}
                  </span>
                  <span style={{ color: 'var(--color-text-muted)' }}>
                    {m.speed ? `${(m.speed * 3.6).toFixed(0)} km/h` : 'idle'} &bull; {formatLastSeen(m.lastSeen)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

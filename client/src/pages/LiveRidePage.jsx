import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import { getGroup, updateGroupName, endRide, approveMember, removeMember, leaveGroup, getRidePoints, getRideMessages, setRideDestination, clearRideDestination, uploadLocationBatch } from '../api.js';
import { fetchOsrmRoute } from '../services/routing.js';
import { Map } from '../components/Map.jsx';
import ConsentScreen from '../components/ConsentScreen.jsx';
import AlertBanner from '../components/AlertBanner.jsx';
import MembersModal from '../components/MembersModal.jsx';
import SosButton from '../components/SosButton.jsx';
import SosOverlay from '../components/SosOverlay.jsx';
import ChatModal from '../components/ChatModal.jsx';
import QuickChatFab from '../components/QuickChatFab.jsx';
import VehicleIcon from '../components/VehicleIcon.jsx';
import DestinationPicker from '../components/DestinationPicker.jsx';
import ProfileSettingsModal from '../components/ProfileSettingsModal.jsx';
import RemovedNoticeCard from '../components/RemovedNoticeCard.jsx';
import './LiveRidePage.css';

// Single constant for GPS & simulator update interval (test 2000, 4000, 5000, 10000 ms)
const LOCATION_UPDATE_INTERVAL_MS = Number(import.meta.env.VITE_LOCATION_INTERVAL_MS) || 4000;

/**
 * Format how long ago a timestamp was (e.g. "just now", "12s ago", "2m ago", "2h 15m ago").
 */
function formatLastSeen(timestampMs) {
  if (!timestampMs) return 'waiting';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m ago` : `${hrs}h ago`;
}

/**
 * LiveRidePage: Active ride real-time tracking map.
 * - Shows ConsentScreen before enabling GPS sharing.
 * - Idle = member deliberately stopped sharing (emits 'location:stop' -> 'member:idle').
 * - Stale = member was sharing but has had no update for STALE_SECONDS (greyed marker + "Last seen X ago").
 * - Simulator supports distance offset from leader (meters) + speed (m/s), plus
 *   separate "Stop Sharing (Idle)" vs "Simulate Signal Loss" (leads to Stale).
 * - "Members" button opens MembersModal over the running map.
 */
export default function LiveRidePage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();

  const [group, setGroup] = useState(null);
  const [membership, setMembership] = useState(null);
  const [approvedMembers, setApprovedMembers] = useState([]);
  const [activeRide, setActiveRide] = useState(null);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [activeAlerts, setActiveAlerts] = useState([]);
  const [activeSos, setActiveSos] = useState(null);
  const [isSosMinimized, setIsSosMinimized] = useState(false);
  const [showConsent, setShowConsent] = useState(true);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [showChatModal, setShowChatModal] = useState(false);
  const [messages, setMessages] = useState([]);
  const [sosNotices, setSosNotices] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const [destination, setDestination] = useState(null);
  const [plannedRoute, setPlannedRoute] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [showDestPicker, setShowDestPicker] = useState(false);
  const [isPickingOnMap, setIsPickingOnMap] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const [isSharingLocation, setIsSharingLocation] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [showTestMode, setShowTestMode] = useState(false);
  const [simOffsetMeters, setSimOffsetMeters] = useState(0);
  const [simSpeedMps, setSimSpeedMps] = useState(8.5);
  const [membersMap, setMembersMap] = useState({});
  const [tick, setTick] = useState(0);
  const [wasRemoved, setWasRemoved] = useState(false);
  const [isEditingHeaderName, setIsEditingHeaderName] = useState(false);
  const [headerNameInput, setHeaderNameInput] = useState('');
  const [isSavingHeaderName, setIsSavingHeaderName] = useState(false);
  const [messageToast, setMessageToast] = useState(null);
  const [wakeLockDismissed, setWakeLockDismissed] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const userId = user._id;
  const displayName = user.displayName;
  const vehicleType = user.vehicleType || 'bike';

  // Keep screen awake while sharing GPS or simulating during an active ride
  const { notice: wakeLockNotice } = useWakeLock(isSharingLocation || isSimulating);

  // Refresh "last seen" labels every 5 seconds
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  const loadGroupData = useCallback(async () => {
    try {
      const data = await getGroup(groupId);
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
      const membersList = data.members || [];
      setApprovedMembers(membersList);
      setActiveRide(data.activeRide);
      setDestination(data.activeRide.destination || null);
      setPendingRequests(data.pendingRequests || []);

      // Sync latest displayName, vehicleType, avatarUrl and remove anyone no longer approved
      const approvedIds = new Set(membersList.map((m) => m.userId));
      setMembersMap((prev) => {
        const next = {};
        for (const [uid, existing] of Object.entries(prev)) {
          if (approvedIds.has(uid)) {
            next[uid] = existing;
          }
        }
        for (const m of membersList) {
          if (next[m.userId]) {
            next[m.userId] = {
              ...next[m.userId],
              displayName: m.displayName,
              vehicleType: m.vehicleType || 'bike',
              avatarUrl: m.avatarUrl || null
            };
          }
        }
        return next;
      });
    } catch {
      navigate('/groups', { replace: true });
    }
  }, [groupId, navigate]);

  useEffect(() => {
    loadGroupData();
  }, [loadGroupData]);

  // Seed last-known member positions from saved points when joining/reloading an active ride
  useEffect(() => {
    if (!activeRide?._id || approvedMembers.length === 0) return;
    let active = true;
    const approvedIds = new Set(approvedMembers.map((m) => m.userId));
    getRidePoints(activeRide._id)
      .then((data) => {
        if (!active || !data?.members) return;
        setMembersMap((prev) => {
          const next = { ...prev };
          for (const m of data.members) {
            if (approvedIds.has(m.userId) && !next[m.userId] && m.points?.length > 0) {
              const lastPt = m.points[m.points.length - 1];
              next[m.userId] = {
                userId: m.userId,
                displayName: m.displayName,
                vehicleType: m.vehicleType || 'bike',
                avatarUrl: m.avatarUrl || null,
                lat: lastPt.lat,
                lng: lastPt.lng,
                speed: lastPt.speed ?? 0,
                receivedAt: lastPt.receivedAt || lastPt.recordedAt,
                lastSeen: lastPt.receivedAt ? new Date(lastPt.receivedAt).getTime() : Date.now()
              };
            }
          }
          return next;
        });
      })
      .catch(() => {
        // Non-blocking if seed fails
      });
  }, [activeRide?._id, approvedMembers]);

  // Seed chat messages when joining/reloading an active ride
  useEffect(() => {
    if (!activeRide?._id) return;
    let active = true;
    getRideMessages(activeRide._id)
      .then((data) => {
        if (!active) return;
        setMessages(data.messages || []);
        setSosNotices(data.sosNotices || []);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, [activeRide?._id]);

  // Listen for real-time location, alerts, idle/stale, approvals, removals, and ride:ended
  // (Registered before room:join so seeded events on join are never missed)
  useEffect(() => {
    if (!socket) return;

    const handleLocationUpdate = (data) => {
      setMembersMap((prev) => ({
        ...prev,
        [data.userId]: {
          ...data,
          isIdle: Boolean(data.isIdle),
          isStale: false,
          lastSeen: data.receivedAt ? new Date(data.receivedAt).getTime() : Date.now()
        }
      }));
    };

    const handleMemberIdle = (data) => {
      if (data.groupId !== groupId) return;
      setMembersMap((prev) => {
        const existing = prev[data.userId];
        if (!existing) return prev;
        return {
          ...prev,
          [data.userId]: {
            ...existing,
            isIdle: true,
            isStale: false,
            speed: 0
          }
        };
      });
    };

    const handleMemberStale = (data) => {
      if (data.groupId !== groupId) return;
      setMembersMap((prev) => {
        const existing = prev[data.userId];
        if (!existing) return prev;
        return {
          ...prev,
          [data.userId]: {
            ...existing,
            isIdle: false,
            isStale: true
          }
        };
      });
    };

    const handleAlertNew = (alert) => {
      if (alert.groupId !== groupId) return;
      setActiveAlerts((prev) => {
        const filtered = prev.filter(
          (a) => a.alertId !== alert.alertId && !(a.userId === alert.userId && a.type === alert.type)
        );
        return [...filtered, alert];
      });
    };

    const handleAlertCleared = (cleared) => {
      if (cleared.groupId !== groupId) return;
      setActiveAlerts((prev) =>
        prev.filter(
          (a) => a.alertId !== cleared.alertId && !(a.userId === cleared.userId && a.type === cleared.type)
        )
      );
    };

    const handleMemberApproved = (data) => {
      if (data.groupId !== groupId) return;
      loadGroupData();
    };

    const handleMemberRemoved = (data) => {
      if (data.groupId !== groupId) return;
      if (data.userId === userId) {
        setIsSharingLocation(false);
        setIsSimulating(false);
        setWasRemoved(true);
        return;
      }
      setMembersMap((prev) => {
        const updated = { ...prev };
        delete updated[data.userId];
        return updated;
      });
      loadGroupData();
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

    const handleSosNew = (sos) => {
      if (sos.groupId !== groupId) return;
      setActiveSos(sos);
      setIsSosMinimized(false);
      setSosNotices((prev) => [
        ...prev,
        {
          _id: `sos-${sos.alertId}`,
          type: 'sos_notice',
          displayName: sos.displayName,
          createdAt: sos.createdAt || new Date().toISOString()
        }
      ]);
    };

    const handleMessageNew = (msg) => {
      if (msg.groupId !== groupId) return;
      setMessages((prev) => {
        if (prev.some((m) => m._id === msg._id)) return prev;
        return [...prev, msg];
      });
      setUnreadChatCount((c) => (showChatModal ? 0 : c + 1));

      // Show brief pop-up toast for incoming messages from other riders
      if (msg.userId !== userId && !showChatModal) {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setMessageToast({
          id: msg._id,
          displayName: msg.displayName,
          body: msg.body
        });
        toastTimerRef.current = setTimeout(() => {
          setMessageToast(null);
        }, 4500);
      }
    };

    const handleMessageError = (data) => {
      if (data?.error) alert(data.error);
    };

    const handleSosAcked = (data) => {
      if (data.groupId !== groupId) return;
      setActiveSos((prev) => (prev && prev.alertId === data.alertId
        ? { ...prev, acknowledgedBy: data.acknowledgedBy }
        : prev));
    };

    const handleSosResolved = (data) => {
      if (data.groupId !== groupId) return;
      setActiveSos((prev) => (prev && prev.alertId === data.alertId ? null : prev));
      setIsSosMinimized(false);
    };

    const handleSosError = (data) => {
      if (data?.error) alert(data.error);
    };

    const handleDestinationSet = (data) => {
      if (data.groupId !== groupId) return;
      setDestination(data.destination || null);
    };

    const handleGroupUpdated = (data) => {
      if (data.groupId !== groupId) return;
      setGroup((prev) => (prev ? { ...prev, name: data.name } : prev));
    };

    socket.on('location:update', handleLocationUpdate);
    socket.on('member:idle', handleMemberIdle);
    socket.on('member:stale', handleMemberStale);
    socket.on('alert:new', handleAlertNew);
    socket.on('alert:cleared', handleAlertCleared);
    socket.on('member:approved', handleMemberApproved);
    socket.on('member:removed', handleMemberRemoved);
    socket.on('ride:ended', handleRideEnded);
    socket.on('member:request', handleMemberRequest);
    socket.on('sos:new', handleSosNew);
    socket.on('sos:acked', handleSosAcked);
    socket.on('sos:resolved', handleSosResolved);
    socket.on('sos:error', handleSosError);
    socket.on('message:new', handleMessageNew);
    socket.on('message:error', handleMessageError);
    socket.on('destination:set', handleDestinationSet);
    socket.on('group:updated', handleGroupUpdated);

    return () => {
      socket.off('location:update', handleLocationUpdate);
      socket.off('member:idle', handleMemberIdle);
      socket.off('member:stale', handleMemberStale);
      socket.off('alert:new', handleAlertNew);
      socket.off('alert:cleared', handleAlertCleared);
      socket.off('member:approved', handleMemberApproved);
      socket.off('member:removed', handleMemberRemoved);
      socket.off('ride:ended', handleRideEnded);
      socket.off('member:request', handleMemberRequest);
      socket.off('sos:new', handleSosNew);
      socket.off('sos:acked', handleSosAcked);
      socket.off('sos:resolved', handleSosResolved);
      socket.off('sos:error', handleSosError);
      socket.off('message:new', handleMessageNew);
      socket.off('message:error', handleMessageError);
      socket.off('destination:set', handleDestinationSet);
      socket.off('group:updated', handleGroupUpdated);
    };
  }, [socket, groupId, userId, navigate, loadGroupData, showChatModal]);

  // Join the group's Socket.IO room AFTER listeners are attached
  useEffect(() => {
    if (!socket || !isConnected || !groupId || !activeRide) return;

    socket.emit('room:join', {
      roomId: groupId,
      userId,
      displayName,
      vehicleType
    });
  }, [socket, isConnected, groupId, activeRide, userId, displayName, vehicleType]);

  const handleLocationEmit = useCallback((pos) => {
    if (!activeRide) return;

    const pointPayload = {
      rideId: activeRide._id,
      lat: pos.lat,
      lng: pos.lng,
      accuracy: pos.accuracy,
      speed: pos.speed,
      heading: pos.heading,
      sentAt: pos.sentAt
    };

    if (socket && isConnected) {
      socket.emit('location:update', pointPayload);
    } else {
      // Buffer point in localStorage during signal loss (max 500 points)
      try {
        const key = `grt_offline_points_${activeRide._id}`;
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        const updated = [...existing, pointPayload].slice(-500);
        localStorage.setItem(key, JSON.stringify(updated));
        setOfflineQueueCount(updated.length);
      } catch {
        // ignore storage quota errors
      }
    }

    setMembersMap((prev) => ({
      ...prev,
      [userId]: {
        userId,
        displayName,
        vehicleType,
        avatarUrl: user.avatarUrl || null,
        lat: pos.lat,
        lng: pos.lng,
        speed: pos.speed,
        isIdle: false,
        isStale: false,
        receivedAt: new Date().toISOString(),
        lastSeen: Date.now()
      }
    }));
  }, [socket, isConnected, activeRide, userId, displayName, vehicleType]);

  // Flush any offline-buffered points when socket reconnects
  useEffect(() => {
    if (!isConnected || !activeRide?._id) return;
    const key = `grt_offline_points_${activeRide._id}`;
    let queued = [];
    try {
      queued = JSON.parse(localStorage.getItem(key) || '[]');
    } catch {
      queued = [];
    }
    if (!Array.isArray(queued) || queued.length === 0) {
      setOfflineQueueCount(0);
      return;
    }

    uploadLocationBatch(activeRide._id, queued)
      .then(() => {
        localStorage.removeItem(key);
        setOfflineQueueCount(0);
      })
      .catch(() => {
        // Keep queue for next reconnect attempt
      });
  }, [isConnected, activeRide?._id]);

  // Deliberately stop sharing -> emit location:stop so others see "Idle" (not Stale)
  const stopSharingAsIdle = useCallback(() => {
    setIsSharingLocation(false);
    setIsSimulating(false);
    if (socket) {
      socket.emit('location:stop');
    }
    setMembersMap((prev) => {
      const existing = prev[userId];
      if (!existing) return prev;
      return {
        ...prev,
        [userId]: {
          ...existing,
          isIdle: true,
          isStale: false,
          speed: 0
        }
      };
    });
  }, [socket, userId]);

  // Simulate signal loss -> stop emitting updates WITHOUT sending location:stop
  // so the server marks this member Stale after STALE_SECONDS
  const simulateSignalLoss = useCallback(() => {
    setIsSharingLocation(false);
    setIsSimulating(false);
  }, []);

  const { currentPosition, error: geoError } = useGeolocation({
    enabled: isSharingLocation && !isSimulating,
    onLocationUpdate: handleLocationEmit,
    intervalMs: LOCATION_UPDATE_INTERVAL_MS
  });

  // Simulation mode with distance offset from leader (m) and speed (m/s)
  const simIntervalRef = useRef(null);
  const simParamsRef = useRef({ offsetMeters: 0, speedMps: 8.5 });
  useEffect(() => {
    simParamsRef.current = {
      offsetMeters: Number(simOffsetMeters) || 0,
      speedMps: Math.max(0, Number(simSpeedMps) || 0)
    };
  }, [simOffsetMeters, simSpeedMps]);

  useEffect(() => {
    if (!isSimulating) {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
      return;
    }

    const baseLat = currentPosition?.lat || latestOriginRef.current?.lat || 12.9750;
    const baseLng = currentPosition?.lng || latestOriginRef.current?.lng || 77.6090;
    let stepCount = 0;

    const emitSimulatedPoint = () => {
      const { offsetMeters, speedMps } = simParamsRef.current;

      // Use leader's current position as reference if available and not self
      const leaderMember = group?.leaderId && group.leaderId !== userId
        ? membersMap[group.leaderId]
        : null;
      const refLat = leaderMember?.lat ?? baseLat;
      const refLng = leaderMember?.lng ?? baseLng;

      // 1 degree latitude ~= 111,320 meters
      const offsetLatDeg = offsetMeters / 111320;
      // Slight movement along route if speed > 0 and no fixed offset override
      const driftDeg = speedMps > 0 && offsetMeters === 0 ? (stepCount * speedMps * 4) / 111320 : 0;
      stepCount += 1;

      handleLocationEmit({
        lat: refLat - offsetLatDeg + driftDeg,
        lng: refLng,
        accuracy: 8,
        speed: speedMps,
        heading: 0,
        sentAt: new Date().toISOString()
      });
    };

    // Emit immediately on start, then at LOCATION_UPDATE_INTERVAL_MS
    emitSimulatedPoint();
    simIntervalRef.current = setInterval(emitSimulatedPoint, LOCATION_UPDATE_INTERVAL_MS);

    return () => {
      if (simIntervalRef.current) clearInterval(simIntervalRef.current);
    };
  // Note: intentionally omit membersMap from deps so interval doesn't reset every 4s
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSimulating, handleLocationEmit, currentPosition, group?.leaderId, userId]);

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

  const handleLeaveGroup = async () => {
    if (!window.confirm('Leave this group?')) return;
    try {
      setIsSharingLocation(false);
      setIsSimulating(false);
      if (socket) {
        socket.emit('location:stop');
      }
      await leaveGroup(groupId);
      navigate('/groups', { replace: true });
    } catch (err) {
      alert(err.message || 'Failed to leave group');
    }
  };

  const handleRemoveMemberMidRide = async (targetUserId, name) => {
    if (!window.confirm(`Remove ${name} from the group and disconnect them from this ride?`)) return;
    try {
      await removeMember(groupId, targetUserId);
      setMembersMap((prev) => {
        const updated = { ...prev };
        delete updated[targetUserId];
        return updated;
      });
      await loadGroupData();
    } catch (err) {
      alert(err.message || 'Failed to remove member');
    }
  };

  const handleApproveRequest = async (targetUserId) => {
    try {
      await approveMember(groupId, targetUserId);
      setPendingRequests((prev) => prev.filter((r) => r.userId !== targetUserId));
      await loadGroupData();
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

  const handleTriggerSos = () => {
    if (!socket) return;
    const selfPos = membersMap[userId] || currentPosition;
    socket.emit('sos:trigger', {
      lat: selfPos?.lat ?? null,
      lng: selfPos?.lng ?? null
    });
  };

  const handleAckSos = (alertId) => {
    if (!socket) return;
    socket.emit('sos:ack', { alertId });
  };

  const handleResolveSos = (alertId) => {
    if (!socket) return;
    socket.emit('sos:resolve', { alertId });
  };

  const handleSendMessage = (kind, body) => {
    if (!socket) return;
    socket.emit('message:send', { kind, body });
  };

  // Keep latest known origin in a ref so calculateRoute never reads stale {} state
  // while still NOT re-fetching OSRM on every location:update
  const latestOriginRef = useRef(null);
  useEffect(() => {
    const leaderPos = group?.leaderId ? membersMap[group.leaderId] : null;
    const candidate = leaderPos || membersMap[userId] || currentPosition || Object.values(membersMap)[0];
    if (candidate && typeof candidate.lat === 'number' && typeof candidate.lng === 'number') {
      latestOriginRef.current = { lat: candidate.lat, lng: candidate.lng };
    }
  }, [group?.leaderId, membersMap, userId, currentPosition]);

  // Fetch road route ONLY when destination changes or on manual Recalculate tap
  const calculateRoute = useCallback(async (destObj, signal) => {
    if (!destObj) {
      setPlannedRoute(null);
      setRouteError('');
      return;
    }

    const origin = latestOriginRef.current;
    if (!origin) {
      setRouteError('Share GPS or simulate a position to calculate the road route.');
      return;
    }

    setIsLoadingRoute(true);
    setRouteError('');
    try {
      const route = await fetchOsrmRoute(origin.lat, origin.lng, destObj.lat, destObj.lng, signal);
      setPlannedRoute(route);
    } catch (err) {
      if (err.name !== 'AbortError') {
        setPlannedRoute(null);
        setRouteError(err.message || 'Could not load road route.');
      }
    } finally {
      setIsLoadingRoute(false);
    }
  }, []);

  useEffect(() => {
    if (!destination) {
      setPlannedRoute(null);
      setRouteError('');
      return;
    }
    const controller = new AbortController();
    calculateRoute(destination, controller.signal);
    return () => controller.abort();
  }, [destination, calculateRoute]);

  // If destination was set before any GPS position existed, calculate once when first position arrives
  const hasOrigin = Boolean(
    (group?.leaderId && membersMap[group.leaderId]?.lat) ||
    membersMap[userId]?.lat ||
    currentPosition?.lat ||
    Object.values(membersMap)[0]?.lat
  );
  useEffect(() => {
    if (destination && hasOrigin && !plannedRoute && !isLoadingRoute) {
      const controller = new AbortController();
      calculateRoute(destination, controller.signal);
      return () => controller.abort();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOrigin]);

  const handleSetDestination = async (destObj) => {
    if (!activeRide) return;
    try {
      await setRideDestination(activeRide._id, destObj);
      setDestination(destObj);
      setShowDestPicker(false);
      setIsPickingOnMap(false);
    } catch (err) {
      alert(err.message || 'Failed to set destination');
    }
  };

  const handleClearDestination = async () => {
    if (!activeRide) return;
    try {
      await clearRideDestination(activeRide._id);
      setDestination(null);
      setPlannedRoute(null);
      setRouteError('');
      setShowDestPicker(false);
      setIsPickingOnMap(false);
    } catch (err) {
      alert(err.message || 'Failed to clear destination');
    }
  };

  const handleRenameGroup = async (newName) => {
    try {
      const data = await updateGroupName(groupId, newName);
      setGroup((prev) => (prev ? { ...prev, name: data.group.name } : prev));
    } catch (err) {
      alert(err.message || 'Failed to rename group');
    }
  };

  const handleMapPick = (coords) => {
    setIsPickingOnMap(false);
    handleSetDestination({
      name: `Pin (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      lat: coords.lat,
      lng: coords.lng
    });
  };

  const isLeader = membership?.role === 'leader';
  const memberList = Object.values(membersMap);
  const selfMember = membersMap[userId];
  const isMoving = typeof selfMember?.speed === 'number' && selfMember.speed > 5;

  if (wasRemoved) {
    return (
      <RemovedNoticeCard
        groupName={group?.name}
        onBack={() => navigate('/groups', { replace: true })}
      />
    );
  }

  return (
    <div className="prototype-container" data-tick={tick}>
      {showConsent && group && (
        <ConsentScreen
          groupName={group.name}
          onAccept={() => {
            setShowConsent(false);
            setIsSharingLocation(true);
          }}
          onViewOnly={() => {
            setShowConsent(false);
            stopSharingAsIdle();
          }}
        />
      )}

      {showMembersModal && (
        <MembersModal
          group={group}
          members={approvedMembers}
          currentUserId={userId}
          isLeader={isLeader}
          onClose={() => setShowMembersModal(false)}
          onRemoveMember={handleRemoveMemberMidRide}
          onEndRide={handleEndRide}
          onRenameGroup={handleRenameGroup}
        />
      )}

      {activeSos && (
        <SosOverlay
          sos={activeSos}
          currentUserId={userId}
          isLeader={isLeader}
          isMinimized={isSosMinimized}
          onMinimize={() => setIsSosMinimized(true)}
          onReopen={() => setIsSosMinimized(false)}
          onAck={handleAckSos}
          onResolve={handleResolveSos}
        />
      )}

      {showChatModal && group && (
        <ChatModal
          groupName={group.name}
          memberCount={approvedMembers.length}
          currentUserId={userId}
          messages={messages}
          sosNotices={sosNotices}
          isMoving={isMoving}
          onSendMessage={handleSendMessage}
          onClose={() => setShowChatModal(false)}
        />
      )}

      {showDestPicker && isLeader && (
        <DestinationPicker
          currentDestination={destination}
          onSelectDestination={handleSetDestination}
          onStartMapPick={() => {
            setShowDestPicker(false);
            setIsPickingOnMap(true);
          }}
          onClearDestination={handleClearDestination}
          onClose={() => setShowDestPicker(false)}
        />
      )}

      {showSettings && (
        <ProfileSettingsModal
          onClose={() => {
            setShowSettings(false);
            loadGroupData();
          }}
        />
      )}

      {/* Top Header */}
      <header className="prototype-header">
        <div className="header-top-row">
          <div className="header-title-group">
            {isEditingHeaderName ? (
              <form
                className="header-rename-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const trimmed = headerNameInput.trim();
                  if (trimmed.length < 2 || trimmed.length > 50) return;
                  setIsSavingHeaderName(true);
                  try {
                    await handleRenameGroup(trimmed);
                    setIsEditingHeaderName(false);
                  } finally {
                    setIsSavingHeaderName(false);
                  }
                }}
              >
                <input
                  type="text"
                  className="header-rename-input"
                  value={headerNameInput}
                  onChange={(e) => setHeaderNameInput(e.target.value)}
                  maxLength={50}
                  autoFocus
                />
                <button type="submit" className="btn-header-rename" disabled={isSavingHeaderName}>
                  {isSavingHeaderName ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn-header-rename"
                  onClick={() => setIsEditingHeaderName(false)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div className="header-title-row">
                <h1>{group ? group.name : 'Live Ride'}</h1>
                {isLeader && group && (
                  <button
                    type="button"
                    className="btn-header-rename"
                    onClick={() => {
                      setHeaderNameInput(group.name || '');
                      setIsEditingHeaderName(true);
                    }}
                  >
                    Edit
                  </button>
                )}
                <span className={`badge ${isConnected ? 'badge-connected' : 'badge-disconnected'}`}>
                  <span className="status-dot"></span>
                  {isConnected ? 'Live' : 'Offline'}
                </span>
              </div>
            )}
            <span className="header-subtitle">
              {displayName} ({vehicleType === 'car' ? 'Car' : 'Bike'})
              {group?.code && (
                <>
                  {' '}•{' '}
                  <button
                    type="button"
                    className={`btn-header-code ${codeCopied ? 'is-copied' : ''}`}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(group.code);
                        setCodeCopied(true);
                        setTimeout(() => setCodeCopied(false), 1800);
                      } catch {
                        // ignore if clipboard is unavailable
                      }
                    }}
                    title="Tap to copy group code"
                  >
                    {codeCopied ? 'Copied!' : `Code: ${group.code}`}
                  </button>
                </>
              )}{' '}
              &bull; Ride Active
            </span>
          </div>

          <div className="header-status-badges">
            {(isSharingLocation || isSimulating) && (
              <span className="badge badge-sharing">
                <span className="status-dot"></span>
                Sharing GPS
              </span>
            )}

            {offlineQueueCount > 0 && (
              <span className="badge badge-disconnected">
                {offlineQueueCount} queued offline
              </span>
            )}

            {isLeader ? (
              <button
                type="button"
                className="btn btn-danger end-ride-top-btn"
                onClick={handleEndRide}
              >
                End ride
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger end-ride-top-btn"
                onClick={handleLeaveGroup}
              >
                Leave group
              </button>
            )}
          </div>
        </div>

        <div className="header-badges">
          <button
            type="button"
            className={`btn members-header-btn ${isSharingLocation ? 'btn-danger' : 'btn-success'}`}
            onClick={() => {
              if (isSharingLocation) {
                stopSharingAsIdle();
              } else {
                setIsSimulating(false);
                setIsSharingLocation(true);
              }
            }}
          >
            {isSharingLocation ? 'Stop GPS' : 'Share GPS'}
          </button>

          <button
            type="button"
            className={`btn btn-secondary members-header-btn ${showTestMode || isSimulating ? 'btn-test-active' : ''}`}
            onClick={() => setShowTestMode((v) => !v)}
          >
            {showTestMode || isSimulating ? 'Hide test' : 'Test mode'}
          </button>

          {isLeader && !destination && (
            <button
              type="button"
              className="btn btn-secondary members-header-btn btn-set-dest-outline"
              onClick={() => setShowDestPicker(true)}
            >
              Set destination
            </button>
          )}
        </div>

        {destination && (
          <div className="header-destination-bar">
            <div className="header-dest-text">
              <span className="header-dest-name">{destination.name}</span>
              <span className="header-dest-distance">
                {isLoadingRoute
                  ? 'Calculating road route…'
                  : plannedRoute
                    ? `${(plannedRoute.distanceMeters / 1000).toFixed(1)} km`
                    : routeError || 'Road route unavailable'}
              </span>
            </div>
            <div className="header-dest-actions">
              <button
                type="button"
                className="btn-route-refresh"
                onClick={() => calculateRoute(destination)}
                disabled={isLoadingRoute}
                aria-label="Recalculate route"
                title="Recalculate road route"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M21 12a9 9 0 1 1-2.64-6.36"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <path
                    d="M21 3v6h-6"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {isLeader && (
                <button
                  type="button"
                  className="btn-route-refresh"
                  onClick={() => setShowDestPicker(true)}
                  aria-label="Change or clear destination"
                  title="Change or clear destination"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Real-time Map */}
      <div className="tracking-view">
        <div className="floating-controls">
          {(showTestMode || isSimulating || geoError || (wakeLockNotice && !wakeLockDismissed)) && (
            <div className="floating-card">
              {/* Collapsible Simulator / Test Controls */}
              {(showTestMode || isSimulating) && (
                <div className="test-mode-panel test-mode-panel-flush">
                  <div className="controls-actions">
                    {!isSimulating ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setIsSharingLocation(false);
                          setIsSimulating(true);
                        }}
                      >
                        Simulate Movement
                      </button>
                    ) : (
                      <>
                        <button type="button" className="btn btn-danger" onClick={stopSharingAsIdle}>
                          Stop Sharing (Idle)
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={simulateSignalLoss}>
                          Simulate Signal Loss
                        </button>
                      </>
                    )}
                  </div>

                  <div className="sim-params-row">
                    <label className="sim-param">
                      <span>Offset from leader (m):</span>
                      <input
                        type="number"
                        min="0"
                        step="50"
                        value={simOffsetMeters}
                        onChange={(e) => setSimOffsetMeters(e.target.value)}
                      />
                    </label>
                    <label className="sim-param">
                      <span>Speed (m/s):</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={simSpeedMps}
                        onChange={(e) => setSimSpeedMps(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
              )}

              {geoError && <div className="error-banner">{geoError}</div>}
              {wakeLockNotice && !wakeLockDismissed && (
                <div className="wakelock-notice">
                  <span>{wakeLockNotice}</span>
                  <button
                    type="button"
                    className="btn-notice-dismiss"
                    onClick={() => setWakeLockDismissed(true)}
                    aria-label="Dismiss notice"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}

          <AlertBanner alerts={activeAlerts} />

          {messageToast && (
            <button
              type="button"
              className="floating-card message-toast-banner"
              onClick={() => {
                setMessageToast(null);
                setShowChatModal(true);
                setUnreadChatCount(0);
              }}
            >
              <span className="message-toast-sender">💬 {messageToast.displayName}:</span>
              <span className="message-toast-body">{messageToast.body}</span>
            </button>
          )}

          {isPickingOnMap && (
            <div className="floating-card dest-pick-banner">
              <span>Tap anywhere on the map to set the destination</span>
              <button
                type="button"
                className="btn-banner-reject"
                onClick={() => setIsPickingOnMap(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {/* Leader-only: real-time join request popup banner during an active ride */}
          {isLeader && pendingRequests.length > 0 && (
            <div className="floating-card join-request-banner">
              <div className="join-request-banner-title">
                Join request ({pendingRequests.length})
              </div>
              {pendingRequests.map((reqUser) => (
                <div key={reqUser.userId} className="join-request-banner-row">
                  <span className="join-request-banner-name">
                    <strong>{reqUser.displayName}</strong> ({reqUser.vehicleType === 'car' ? 'Car' : 'Bike'}) wants to join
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
            destination={destination}
            plannedRoute={plannedRoute}
            isPickingDestination={isPickingOnMap}
            onMapPick={handleMapPick}
          />
          <button
            type="button"
            className="settings-floating-btn"
            onClick={() => setShowSettings(true)}
            aria-label="Profile & Settings"
            title="Profile & Settings"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M12 15.2A3.2 3.2 0 1 0 12 8.8a3.2 3.2 0 0 0 0 6.4Z"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <SosButton
            memberCount={approvedMembers.length}
            onTriggerSos={handleTriggerSos}
          />
          <QuickChatFab
            unreadCount={unreadChatCount}
            onOpenChat={() => {
              setMessageToast(null);
              setShowChatModal(true);
              setUnreadChatCount(0);
            }}
            onSendQuickMessage={handleSendMessage}
          />
        </div>

        {/* Bottom Members Drawer */}
        <div className="members-drawer">
          <div className="members-drawer-header">
            <h3>Group Vehicles ({memberList.length})</h3>
            {isLeader && (
              <button
                type="button"
                className="btn-manage-members"
                onClick={() => setShowMembersModal(true)}
              >
                Manage
              </button>
            )}
          </div>
          <div className="members-grid">
            {memberList.length === 0 ? (
              <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                Waiting for GPS coordinates…
              </span>
            ) : (
              memberList.map((m) => {
                const isIdle = Boolean(m.isIdle);
                const isStale = !isIdle && (Boolean(m.isStale) || (m.lastSeen && Date.now() - m.lastSeen > 30000));
                return (
                  <div key={m.userId} className={`member-chip ${isStale ? 'member-chip-stale' : ''}`}>
                    <span className="member-chip-vehicle" title={m.vehicleType === 'car' ? 'Car' : 'Bike'}>
                      <VehicleIcon type={m.vehicleType} size={16} />
                    </span>
                    <span className="member-chip-name">
                      {m.displayName} {m.userId === userId && '(You)'}
                    </span>
                    <span className="member-chip-meta">
                      {isIdle
                        ? 'Idle (not sharing)'
                        : isStale
                          ? `Last seen ${formatLastSeen(m.lastSeen)}`
                          : `${m.speed ? `${(m.speed * 3.6).toFixed(0)} km/h` : '0 km/h'} • ${formatLastSeen(m.lastSeen)}`}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

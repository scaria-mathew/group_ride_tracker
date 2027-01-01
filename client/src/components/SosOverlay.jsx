import React from 'react';
import { MapContainer, TileLayer, CircleMarker } from 'react-leaflet';
import './SosOverlay.css';

function timeAgo(isoStr) {
  if (!isoStr) return 'just now';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec} s ago`;
  const totalMin = Math.floor(sec / 60);
  if (totalMin < 60) return `${totalMin} min ago`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min ago` : `${hrs} hr ago`;
}

/**
 * SosOverlay: full-screen SOS alert screen (matches wireframe 06-sos-received.png).
 * - Shows sender name, time ago, mini map of last-known location.
 * - "I'm coming" acknowledges the SOS; "Show on map" minimizes to view the main map.
 * - Only the sender or group leader sees the Resolve / Cancel button.
 */
export default function SosOverlay({
  sos,
  currentUserId,
  isLeader,
  isMinimized,
  onMinimize,
  onReopen,
  onAck,
  onResolve
}) {
  if (!sos) return null;

  const isSender = sos.userId === currentUserId;
  const canResolve = isSender || isLeader;
  const acknowledgedBy = sos.acknowledgedBy || [];
  const hasAcked = acknowledgedBy.some((a) => a.userId === currentUserId);
  const hasCoords = typeof sos.lat === 'number' && typeof sos.lng === 'number';

  // Minimized banner when user tapped "Show on map"
  if (isMinimized) {
    return (
      <button type="button" className="sos-minimized-pill" onClick={onReopen}>
        🚨 Active SOS from {sos.displayName} — Tap to open
      </button>
    );
  }

  return (
    <div className="sos-overlay-screen" role="alertdialog" aria-modal="true">
      <div className="sos-overlay-content">
        {/* Red SOS Header */}
        <div className="sos-alert-header">
          <h1>SOS from {sos.displayName}</h1>
          <p>Needs help, {timeAgo(sos.createdAt)} (alerts your group only)</p>
        </div>

        {/* Mini Map Card */}
        <div className="sos-minimap-card">
          {hasCoords ? (
            <div className="sos-minimap-box">
              <MapContainer
                center={[sos.lat, sos.lng]}
                zoom={15}
                scrollWheelZoom={false}
                dragging={false}
                zoomControl={false}
                attributionControl={false}
              >
                <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                <CircleMarker
                  center={[sos.lat, sos.lng]}
                  radius={10}
                  pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#dc2626', fillOpacity: 1 }}
                />
              </MapContainer>
            </div>
          ) : (
            <div className="sos-minimap-empty">Location coordinates unavailable</div>
          )}
          <div className="sos-minimap-caption">
            <strong>Last known location</strong>
            <span>
              {hasCoords ? `${sos.lat.toFixed(5)}, ${sos.lng.toFixed(5)}` : 'Waiting for GPS'} &bull; updated {timeAgo(sos.createdAt)}
            </span>
          </div>
        </div>

        {/* Actions */}
        {!isSender && (
          <button
            type="button"
            className="btn btn-teal-solid sos-action-btn"
            onClick={() => onAck(sos.alertId)}
            disabled={hasAcked}
          >
            {hasAcked ? "✓ You're on the way" : "I'm coming"}
          </button>
        )}

        <button
          type="button"
          className="btn btn-teal-outline sos-action-btn"
          onClick={onMinimize}
        >
          Show on map
        </button>

        {/* Responders List */}
        <div className="sos-responders-card">
          <div className="sos-responders-title">Responding ({acknowledgedBy.length})</div>
          {acknowledgedBy.length === 0 ? (
            <p className="sos-responders-empty">No one has responded yet.</p>
          ) : (
            acknowledgedBy.map((resp) => (
              <div key={resp.userId} className="sos-responder-row">
                <div className="sos-responder-left">
                  <div className="avatar-circle avatar-blue">
                    {resp.displayName.charAt(0).toUpperCase()}
                  </div>
                  <span className="sos-responder-name">{resp.displayName}</span>
                </div>
                <span className="sos-responder-status">On the way</span>
              </div>
            ))
          )}
        </div>

        {/* Resolve / Cancel (sender or leader only) */}
        {canResolve ? (
          <button
            type="button"
            className="btn btn-danger sos-resolve-btn"
            onClick={() => onResolve(sos.alertId)}
          >
            {isSender ? 'Cancel / Mark Resolved' : 'Mark as Resolved'}
          </button>
        ) : (
          <p className="sos-resolve-hint">
            The sender or the leader can mark this as resolved.
          </p>
        )}
      </div>
    </div>
  );
}

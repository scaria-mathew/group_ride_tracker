import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Polyline, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getGroupRides, getRidePoints, downloadRideCsv } from '../api.js';
import './HistoryPage.css';

// Distinct route colors per member
const ROUTE_COLORS = ['#0d7c66', '#2563eb', '#c2410c', '#7c3aed', '#db2777', '#0891b2'];

function formatDistance(meters) {
  if (!meters || meters < 1000) return `${Math.round(meters || 0)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  if (!seconds || seconds < 60) return `${Math.max(0, Math.round(seconds || 0))} s`;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return hrs > 0 ? `${hrs} h ${String(remMins).padStart(2, '0')} m` : `${mins} min`;
}

function formatRideDate(isoStr) {
  if (!isoStr) return '';
  return new Date(isoStr).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Helper component to auto-fit the Leaflet map bounds to all route coordinates.
 * Handles 0 or 1 points gracefully without crashing fitBounds.
 */
function RouteBoundsController({ allCoords }) {
  const map = useMap();

  useEffect(() => {
    if (!allCoords || allCoords.length === 0) return;
    if (allCoords.length === 1) {
      map.setView(allCoords[0], 15);
      return;
    }
    const bounds = L.latLngBounds(allCoords);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [32, 32] });
    }
  }, [allCoords, map]);

  return null;
}

/**
 * HistoryPage: Ride History & Route View (matches wireframe 07-ride-history.png).
 * Route view only (replay is out of scope per Brief §7 and §13).
 */
export default function HistoryPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();

  const [rides, setRides] = useState([]);
  const [selectedRideId, setSelectedRideId] = useState(null);
  const [rideDetail, setRideDetail] = useState(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [error, setError] = useState('');

  // Load group's ride list
  useEffect(() => {
    let active = true;
    setIsLoadingList(true);

    getGroupRides(groupId)
      .then((data) => {
        if (!active) return;
        const list = data.rides || [];
        setRides(list);
        if (list.length > 0) {
          setSelectedRideId(list[0]._id);
        }
        setError('');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Could not load ride history');
      })
      .finally(() => {
        if (active) setIsLoadingList(false);
      });

    return () => {
      active = false;
    };
  }, [groupId]);

  // Load route points & stats for the selected ride
  useEffect(() => {
    if (!selectedRideId) {
      setRideDetail(null);
      return;
    }

    let active = true;
    setIsLoadingRoute(true);

    getRidePoints(selectedRideId)
      .then((data) => {
        if (!active) return;
        setRideDetail(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Could not load ride points');
      })
      .finally(() => {
        if (active) setIsLoadingRoute(false);
      });

    return () => {
      active = false;
    };
  }, [selectedRideId]);

  // Flatten all coordinates for map bounds
  const allCoords = [];
  if (rideDetail?.members) {
    for (const m of rideDetail.members) {
      for (const pt of m.points) {
        allCoords.push([pt.lat, pt.lng]);
      }
    }
  }

  const totalPointsCount = allCoords.length;

  return (
    <div className="history-page">
      <div className="history-container">
        {/* Header */}
        <div className="history-topbar">
          <h1 className="history-title">Ride history</h1>
          <button
            type="button"
            className="btn btn-secondary history-back-btn"
            onClick={() => navigate(`/lobby/${groupId}`)}
          >
            Back to Lobby
          </button>
        </div>

        {error && <div className="history-error">⚠️ {error}</div>}

        {isLoadingList ? (
          <div className="history-empty-card">Loading rides…</div>
        ) : rides.length === 0 ? (
          <div className="history-empty-card">
            <h2>No rides yet</h2>
            <p>Completed and active rides for this group will appear here.</p>
          </div>
        ) : (
          <>
            {/* Selected Ride Route Map & Stats Card */}
            <div className="history-detail-card">
              <div className="history-map-box">
                {isLoadingRoute ? (
                  <div className="history-map-placeholder">Loading route…</div>
                ) : totalPointsCount === 0 ? (
                  <div className="history-map-placeholder">
                    No GPS points were recorded for this ride.
                  </div>
                ) : (
                  <MapContainer
                    center={allCoords[0]}
                    zoom={14}
                    scrollWheelZoom={true}
                  >
                    <TileLayer
                      attribution='&copy; OpenStreetMap contributors'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <RouteBoundsController allCoords={allCoords} />

                    {rideDetail.members.map((member, idx) => {
                      const color = ROUTE_COLORS[idx % ROUTE_COLORS.length];
                      const positions = member.points.map((p) => [p.lat, p.lng]);

                      return (
                        <React.Fragment key={member.userId}>
                          {positions.length >= 2 && (
                            <Polyline
                              positions={positions}
                              pathOptions={{ color, weight: 4, opacity: 0.9 }}
                            />
                          )}

                          {/* Start marker */}
                          {positions.length >= 1 && (
                            <CircleMarker
                              center={positions[0]}
                              radius={6}
                              pathOptions={{ color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1 }}
                            >
                              <Tooltip>{member.displayName} (Start)</Tooltip>
                            </CircleMarker>
                          )}

                          {/* End marker */}
                          {positions.length >= 2 && (
                            <CircleMarker
                              center={positions[positions.length - 1]}
                              radius={6}
                              pathOptions={{ color: '#0f172a', weight: 2, fillColor: color, fillOpacity: 1 }}
                            >
                              <Tooltip>{member.displayName} (End)</Tooltip>
                            </CircleMarker>
                          )}

                          {/* Stop markers */}
                          {member.stops.map((stop, sIdx) => (
                            <CircleMarker
                              key={`${member.userId}-stop-${sIdx}`}
                              center={[stop.lat, stop.lng]}
                              radius={6}
                              pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#ea580c', fillOpacity: 1 }}
                            >
                              <Tooltip>
                                {member.displayName} stopped ({formatDuration(stop.durationSeconds)})
                              </Tooltip>
                            </CircleMarker>
                          ))}
                        </React.Fragment>
                      );
                    })}
                  </MapContainer>
                )}
              </div>

              {/* Ride Summary Stats */}
              {rideDetail?.ride && (
                <div className="history-summary-body">
                  <div className="history-summary-heading">
                    <div>
                      <h2>{formatRideDate(rideDetail.ride.startedAt)}</h2>
                      <span className="history-member-count">
                        {rideDetail.memberCount} {rideDetail.memberCount === 1 ? 'member' : 'members'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-teal-outline history-export-btn"
                      onClick={() => downloadRideCsv(rideDetail.ride._id).catch((e) => setError(e.message))}
                    >
                      Export CSV
                    </button>
                  </div>

                  {(rideDetail.avgDelayMs !== null || rideDetail.avgAccuracyMeters !== null) && (
                    <p className="history-eval-note">
                      Evaluation: {rideDetail.avgDelayMs !== null ? `Avg delay ${rideDetail.avgDelayMs} ms` : ''}
                      {rideDetail.avgDelayMs !== null && rideDetail.avgAccuracyMeters !== null ? ' • ' : ''}
                      {rideDetail.avgAccuracyMeters !== null ? `Avg GPS accuracy ±${rideDetail.avgAccuracyMeters} m` : ''}
                    </p>
                  )}

                  {totalPointsCount < 2 && (
                    <p className="history-few-points-note">
                      Very few GPS points were recorded ({totalPointsCount} point{totalPointsCount === 1 ? '' : 's'}), so distance is minimal.
                    </p>
                  )}

                  <div className="history-stats-grid">
                    <div className="history-stat-item">
                      <span className="stat-value">{formatDistance(rideDetail.distanceMeters)}</span>
                      <span className="stat-label">Distance</span>
                    </div>
                    <div className="history-stat-item">
                      <span className="stat-value">{formatDuration(rideDetail.ride.durationSeconds)}</span>
                      <span className="stat-label">Duration</span>
                    </div>
                    <div className="history-stat-item">
                      <span className="stat-value">{rideDetail.stopCount}</span>
                      <span className="stat-label">Stops</span>
                    </div>
                  </div>

                  {/* Per-member legend */}
                  {rideDetail.members.length > 0 && (
                    <div className="history-member-legend">
                      {rideDetail.members.map((m, idx) => (
                        <div key={m.userId} className="legend-row">
                          <span className="legend-left">
                            <span
                              className={`legend-dot legend-dot-${idx % ROUTE_COLORS.length}`}
                              aria-hidden="true"
                            />
                            <strong>{m.displayName}</strong> ({m.vehicleType === 'car' ? 'Car' : 'Bike'})
                          </span>
                          <span className="legend-right">
                            {formatDistance(m.distanceMeters)} &bull; {m.stops.length} stop{m.stops.length === 1 ? '' : 's'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Earlier Rides List */}
            <section className="history-list-section">
              <h2 className="history-list-title">Earlier rides</h2>
              <div className="history-list">
                {rides.map((r) => {
                  const isSelected = r._id === selectedRideId;
                  return (
                    <button
                      key={r._id}
                      type="button"
                      className={`history-ride-row ${isSelected ? 'history-ride-row-selected' : ''}`}
                      onClick={() => setSelectedRideId(r._id)}
                    >
                      <div className="history-ride-info">
                        <div className="history-ride-date">
                          {formatRideDate(r.startedAt)} {r.status === 'active' ? '(Active)' : ''}
                        </div>
                        <div className="history-ride-meta">
                          {r.memberCount} {r.memberCount === 1 ? 'member' : 'members'}, {formatDistance(r.distanceMeters)}, {formatDuration(r.durationSeconds)}
                        </div>
                      </div>
                      <span className="history-ride-view-label">
                        {isSelected ? 'Viewing' : 'View'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

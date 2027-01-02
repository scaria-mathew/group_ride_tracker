import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './Map.css';

/**
 * Creates custom Leaflet divIcon with vehicle-specific icons and name labels.
 * Viva note: divIcon avoids broken asset URLs and renders responsive SVGs with badges.
 */
function createVehicleIcon(member, isSelf = false, isStale = false, isIdle = false) {
  const isBike = member.vehicleType === 'bike';
  const isCar = member.vehicleType === 'car';
  const vehicleClass = isBike ? 'marker-bike' : isCar ? 'marker-car' : 'marker-passenger';
  
  // Bike SVG or Car SVG
  const iconSvg = isBike
    ? `<svg class="marker-icon-svg" viewBox="0 0 24 24"><path d="M15.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM5 12c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5zm14-8.5c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5zM10.8 10.5l2.4-3.8c.4-.6 1-1 1.8-1h4v2h-3.4l-1.6 2.6 1.8 1.8c.4.4.9.6 1.4.6h3.6v2h-3.6c-.9 0-1.8-.4-2.4-1l-1.7-1.7-1.9 3.2H8.8l2-4.2z"/></svg>`
    : `<svg class="marker-icon-svg" viewBox="0 0 24 24"><path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/></svg>`;

  const statusSuffix = isIdle ? ' • idle' : isStale ? ' • stale' : '';

  const innerContent = member.avatarUrl
    ? `<img class="marker-avatar-img" src="${member.avatarUrl}" alt="" />`
    : iconSvg;

  const html = `
    <div class="custom-marker ${isSelf ? 'marker-self' : ''} ${isStale ? 'marker-stale' : ''}">
      <div class="marker-label">${member.displayName || 'Rider'}${isSelf ? ' (You)' : ''}${statusSuffix}</div>
      <div class="marker-icon-wrapper ${vehicleClass}">
        ${innerContent}
      </div>
    </div>
  `;

  return L.divIcon({
    className: 'custom-div-icon',
    html,
    iconSize: [140, 60],
    iconAnchor: [70, 58],
    popupAnchor: [0, -54]
  });
}

// Controller component to center map on user coordinates (or group member if self not sharing yet)
// Also switches to Free-pan automatically when the user drags the map.
function MapRecenterController({ center, fallbackCenter, autoFollow, onUserDrag }) {
  const map = useMap();
  const hasCenteredFallbackRef = React.useRef(false);

  useMapEvents({
    dragstart() {
      if (autoFollow && onUserDrag) {
        onUserDrag();
      }
    }
  });

  useEffect(() => {
    if (center && autoFollow) {
      map.panTo(center, { animate: true });
    } else if (!center && fallbackCenter && !hasCenteredFallbackRef.current) {
      hasCenteredFallbackRef.current = true;
      map.setView(fallbackCenter, 15, { animate: true });
    }
  }, [center, fallbackCenter, autoFollow, map]);
  return null;
}

// Custom +/- zoom and Follow/Free-pan controls placed cleanly on the right side
function MapControlsOverlay({ autoFollow, onToggleFollow, hasSelfPosition }) {
  const map = useMap();

  return (
    <div className="map-controls-stack">
      <div className="map-zoom-group">
        <button
          type="button"
          className="map-ctrl-btn"
          onClick={() => map.zoomIn()}
          aria-label="Zoom in"
          title="Zoom in"
        >
          +
        </button>
        <div className="map-ctrl-divider" />
        <button
          type="button"
          className="map-ctrl-btn"
          onClick={() => map.zoomOut()}
          aria-label="Zoom out"
          title="Zoom out"
        >
          −
        </button>
      </div>

      {hasSelfPosition && (
        <button
          type="button"
          className={`map-follow-btn ${autoFollow ? 'map-follow-active' : ''}`}
          onClick={onToggleFollow}
          aria-label={autoFollow ? 'Following GPS (tap for Free pan)' : 'Free pan (tap to Follow GPS)'}
          title={autoFollow ? 'Following GPS (tap for Free pan)' : 'Free pan (tap to Follow GPS)'}
        >
          {autoFollow ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3" fill="currentColor" />
              <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="2" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

// Handles tap-on-map destination picking
function MapClickPicker({ enabled, onPick }) {
  useMapEvents({
    click(e) {
      if (enabled && onPick) {
        onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    }
  });
  return null;
}

function createDestinationIcon(name) {
  const pinSvg = `<svg class="marker-icon-svg" viewBox="0 0 24 24"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>`;
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div class="custom-marker">
        <div class="marker-label marker-dest-label">${name || 'Destination'}</div>
        <div class="marker-icon-wrapper marker-destination">${pinSvg}</div>
      </div>
    `,
    iconSize: [140, 60],
    iconAnchor: [70, 58],
    popupAnchor: [0, -54]
  });
}

export function Map({
  members = [],
  currentUserId,
  selfPosition,
  destination = null,
  plannedRoute = null,
  isPickingDestination = false,
  onMapPick = null
}) {
  const firstMemberWithPos = members.find((m) => typeof m.lat === 'number' && typeof m.lng === 'number');
  const fallbackCenter = firstMemberWithPos ? [firstMemberWithPos.lat, firstMemberWithPos.lng] : null;

  // Default fallback center
  const defaultCenter = selfPosition
    ? [selfPosition.lat, selfPosition.lng]
    : fallbackCenter || [12.9716, 77.5946];

  const [autoFollow, setAutoFollow] = React.useState(true);

  return (
    <div className="map-wrapper">
      <MapContainer
        center={defaultCenter}
        zoom={16}
        zoomControl={false}
        scrollWheelZoom={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapRecenterController
          center={selfPosition ? [selfPosition.lat, selfPosition.lng] : null}
          fallbackCenter={fallbackCenter}
          autoFollow={autoFollow}
          onUserDrag={() => setAutoFollow(false)}
        />

        <MapControlsOverlay
          autoFollow={autoFollow}
          onToggleFollow={() => setAutoFollow((f) => !f)}
          hasSelfPosition={Boolean(selfPosition)}
        />

        <MapClickPicker enabled={isPickingDestination} onPick={onMapPick} />

        {/* Planned road route to destination (solid blue) */}
        {plannedRoute?.coords && plannedRoute.coords.length >= 2 && (
          <Polyline
            key="planned-route"
            positions={plannedRoute.coords}
            pathOptions={{ color: '#2563eb', weight: 5, opacity: 0.85 }}
          />
        )}

        {/* Destination marker */}
        {destination && typeof destination.lat === 'number' && typeof destination.lng === 'number' && (
          <Marker
            key="destination"
            position={[destination.lat, destination.lng]}
            icon={createDestinationIcon(destination.name)}
          >
            <Popup>
              <div className="map-popup-text">
                <strong>Destination:</strong> {destination.name}
              </div>
            </Popup>
          </Marker>
        )}

        {/* Render markers for each member in the room (offset slightly if sharing identical coords) */}
        {members.map((member, idx) => {
          if (typeof member.lat !== 'number' || typeof member.lng !== 'number') return null;
          const isSelf = member.userId === currentUserId;
          const isIdle = Boolean(member.isIdle);
          const isStale = !isIdle && (Boolean(member.isStale) || (member.lastSeen && Date.now() - member.lastSeen > 30000));

          // Check if an earlier member is at virtually the same coordinate (e.g. same-PC multi-tab testing)
          const overlapIndex = members
            .slice(0, idx)
            .filter((m) =>
              typeof m.lat === 'number' &&
              Math.abs(m.lat - member.lat) < 0.00005 &&
              Math.abs(m.lng - member.lng) < 0.00005
            ).length;

          const angle = overlapIndex * (Math.PI / 3);
          const offsetLat = overlapIndex > 0 ? Math.sin(angle) * 0.00018 : 0;
          const offsetLng = overlapIndex > 0 ? Math.cos(angle) * 0.00018 : 0;

          return (
            <Marker
              key={member.userId}
              position={[member.lat + offsetLat, member.lng + offsetLng]}
              icon={createVehicleIcon(member, isSelf, isStale, isIdle)}
            >
              <Popup>
                <div style={{ fontSize: '13px' }}>
                  <strong>{member.displayName}</strong> {isSelf && '(You)'}
                  <br />
                  <span>Vehicle: {member.vehicleType || 'Passenger'}</span>
                  <br />
                  {member.speed !== null && member.speed !== undefined && (
                    <span>Speed: {(member.speed * 3.6).toFixed(1)} km/h<br /></span>
                  )}
                  <span>Last update: {new Date(member.receivedAt || Date.now()).toLocaleTimeString()}</span>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}

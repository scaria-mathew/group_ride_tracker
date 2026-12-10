/**
 * Public OpenStreetMap routing & geocoding helpers (no paid APIs):
 * - Nominatim for place search
 * - OSRM public API for road route geometry, distance, and ETA
 */

/**
 * Search places using Nominatim.
 * Note: browsers automatically send the page Referer header; setting User-Agent
 * in browser fetch() is forbidden by the Fetch spec, so we include a descriptive
 * header/parameter where allowed.
 */
export async function searchNominatim(query, signal) {
  if (!query || !query.trim()) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query.trim())}`;
  const res = await fetch(url, {
    signal,
    headers: {
      Accept: 'application/json'
    }
  });

  if (!res.ok) {
    throw new Error('Place search is temporarily unavailable.');
  }

  const data = await res.json();
  if (!Array.isArray(data)) return [];

  return data.map((item) => ({
    name: item.display_name,
    shortName: item.display_name.split(',')[0].trim(),
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon)
  }));
}

/**
 * Fetch a driving road route between two coordinates using the OSRM public API.
 * Returns { coords: [[lat, lng], ...], distanceMeters, durationSeconds }.
 */
export async function fetchOsrmRoute(fromLat, fromLng, toLat, toLng, signal) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You appear to be offline. Could not calculate road route.');
  }

  const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
  const res = await fetch(url, { signal });

  if (!res.ok) {
    throw new Error('Routing service is temporarily unavailable.');
  }

  const data = await res.json();
  if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
    throw new Error('No road route found to this destination.');
  }

  const route = data.routes[0];
  const rawCoords = route.geometry?.coordinates || [];
  if (rawCoords.length < 2) {
    throw new Error('No road route found to this destination.');
  }

  // OSRM GeoJSON uses [lng, lat]; Leaflet Polyline expects [lat, lng]
  const coords = rawCoords.map(([lng, lat]) => [lat, lng]);

  return {
    coords,
    distanceMeters: Math.round(route.distance || 0),
    durationSeconds: Math.round(route.duration || 0)
  };
}

/**
 * REST API client helpers for Group Ride Tracker.
 *
 * Every authenticated request sends the user's token in the "x-auth-token"
 * header. The token is read from localStorage (saved during profile creation).
 *
 * BCA Viva note: we use the Fetch API (built into browsers) instead of
 * axios to keep dependencies minimal. The Vite dev proxy forwards /api
 * requests to the Express server on port 5000.
 */

const rawApiUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const API_BASE = rawApiUrl ? `${rawApiUrl}/api` : '/api';

// --- Helper: get token from localStorage ---
function getToken() {
  try {
    const saved = localStorage.getItem('grt_user');
    if (saved) {
      return JSON.parse(saved).token;
    }
  } catch {
    // ignore parse errors
  }
  return null;
}

// --- Helper: build headers with optional auth token ---
function authHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) {
    headers['x-auth-token'] = token;
  }
  return headers;
}

// ========== Health ==========

export async function checkServerHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`);
    return await res.json();
  } catch (err) {
    console.error('API health check error:', err);
    return { status: 'error', message: err.message };
  }
}

// ========== Users (M2) ==========

/**
 * POST /api/users — create a new user profile
 * @param {string} displayName
 * @param {string|null} vehicleType - "bike", "car", or null (Passenger)
 * @returns {object} { _id, displayName, vehicleType, token, createdAt }
 */
export async function createUser(displayName, vehicleType, avatarUrl = null) {
  const res = await fetch(`${API_BASE}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName, vehicleType, avatarUrl })
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to create profile');
  }

  return res.json();
}

/**
 * PATCH /api/users/me — update caller's displayName, vehicleType, or avatarUrl
 */
export async function updateProfile(updates) {
  const res = await fetch(`${API_BASE}/users/me`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(updates)
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to update profile');
  }

  return res.json();
}

/**
 * DELETE /api/users/me — delete caller's profile & stored ride data from server
 */
export async function deleteMyData() {
  const res = await fetch(`${API_BASE}/users/me`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to delete stored data');
  }
  return res.json();
}

// ========== Groups (M2) ==========

/**
 * GET /api/groups/my — get caller's active or pending group
 */
export async function getMyGroup() {
  const res = await fetch(`${API_BASE}/groups/my`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to check current group');
  }
  return res.json();
}

/**
 * POST /api/groups — create a new group (caller becomes leader)
 * @param {string} name - group name
 */
export async function createGroup(name) {
  const res = await fetch(`${API_BASE}/groups`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to create group');
  }
  return res.json();
}

/**
 * POST /api/groups/join — request to join a group by code
 * @param {string} code - 6-character group code
 */
export async function joinGroup(code) {
  const res = await fetch(`${API_BASE}/groups/join`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ code })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to join group');
  }
  return res.json();
}

/**
 * GET /api/groups/:id — get group details and members
 */
export async function getGroup(groupId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to fetch group');
  }
  return res.json();
}

/**
 * PATCH /api/groups/:id — update group name (leader only)
 */
export async function updateGroupName(groupId, name) {
  const res = await fetch(`${API_BASE}/groups/${groupId}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ name })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to update group name');
  }
  return res.json();
}

// ========== Members (M2 — coming in next step) ==========

/**
 * POST /api/groups/:id/members/:userId/approve — leader approves a pending member
 */
export async function approveMember(groupId, userId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}/members/${userId}/approve`, {
    method: 'POST',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to approve member');
  }
  return res.json();
}

/**
 * DELETE /api/groups/:id/members/:userId — leader removes/rejects a member
 */
export async function removeMember(groupId, userId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}/members/${userId}`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to remove member');
  }
  return res.json();
}

/**
 * DELETE /api/groups/:id/members/me — member leaves the group voluntarily
 */
export async function leaveGroup(groupId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}/members/me`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to leave group');
  }
  return res.json();
}

// ========== Rides (M2 — coming in next step) ==========

/**
 * POST /api/groups/:id/rides/start — leader starts a ride
 */
export async function startRide(groupId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}/rides/start`, {
    method: 'POST',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to start ride');
  }
  return res.json();
}

/**
 * POST /api/rides/:id/end — leader ends a ride
 */
export async function endRide(rideId) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/end`, {
    method: 'POST',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to end ride');
  }
  return res.json();
}

/**
 * GET /api/groups/:id/rides — list rides for a group (newest first)
 */
export async function getGroupRides(groupId) {
  const res = await fetch(`${API_BASE}/groups/${groupId}/rides`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load ride history');
  }
  return res.json();
}

/**
 * GET /api/rides/:id/points — get saved route points and per-member stats
 */
export async function getRidePoints(rideId, userId = null) {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(`${API_BASE}/rides/${rideId}/points${query}`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load ride route');
  }
  return res.json();
}

/**
 * GET /api/rides/:id/messages — get chat history & SOS notices for a ride
 */
export async function getRideMessages(rideId) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/messages`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to load ride messages');
  }
  return res.json();
}

/**
 * PUT /api/rides/:id/destination — leader sets ride destination
 */
export async function setRideDestination(rideId, { name, lat, lng }) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/destination`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({ name, lat, lng })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to set destination');
  }
  return res.json();
}

/**
 * DELETE /api/rides/:id/destination — leader clears ride destination
 */
export async function clearRideDestination(rideId) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/destination`, {
    method: 'DELETE',
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to clear destination');
  }
  return res.json();
}

/**
 * GET /api/rides/:id/export.csv — download saved ride points as CSV
 */
export async function downloadRideCsv(rideId) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/export.csv`, {
    headers: authHeaders()
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to export CSV');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ride-${rideId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * POST /api/rides/:id/points/batch — upload buffered offline GPS points on reconnect
 */
export async function uploadLocationBatch(rideId, points) {
  const res = await fetch(`${API_BASE}/rides/${rideId}/points/batch`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ points })
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to upload offline points');
  }
  return res.json();
}

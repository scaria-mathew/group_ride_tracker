import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { getMyGroup } from './api.js';
import ProfilePage from './pages/ProfilePage.jsx';
import GroupSetupPage from './pages/GroupSetupPage.jsx';
import WaitingApprovalPage from './pages/WaitingApprovalPage.jsx';
import LobbyPage from './pages/LobbyPage.jsx';
import LiveRidePage from './pages/LiveRidePage.jsx';
import HistoryPage from './pages/HistoryPage.jsx';
import './theme.css';
import './App.css';

/**
 * App: top-level routing component.
 *
 * Flow (M2):
 * 1. No user profile -> /profile (ProfilePage)
 * 2. Has profile -> / checks GET /api/groups/my and redirects to:
 *    - /lobby/:groupId if approved in a group
 *    - /waiting/:groupId if pending approval
 *    - /groups (GroupSetupPage) otherwise
 * 3. When leader starts a ride -> /ride/:groupId (LiveRidePage with ConsentScreen)
 */
export function App() {
  const { user } = useAuth();

  return (
    <Routes>
      <Route
        path="/profile"
        element={user ? <Navigate to="/" replace /> : <ProfilePage />}
      />

      <Route
        path="/groups"
        element={user ? <GroupSetupPage /> : <Navigate to="/profile" replace />}
      />

      <Route
        path="/waiting/:groupId"
        element={user ? <WaitingApprovalPage /> : <Navigate to="/profile" replace />}
      />

      <Route
        path="/lobby/:groupId"
        element={user ? <LobbyPage /> : <Navigate to="/profile" replace />}
      />

      <Route
        path="/ride/:groupId"
        element={user ? <LiveRidePage /> : <Navigate to="/profile" replace />}
      />

      <Route
        path="/history/:groupId"
        element={user ? <HistoryPage /> : <Navigate to="/profile" replace />}
      />

      <Route
        path="/"
        element={user ? <HomeRedirect /> : <Navigate to="/profile" replace />}
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/**
 * HomeRedirect: checks whether the user already belongs to a group
 * and routes them to the right screen.
 */
function HomeRedirect() {
  const [target, setTarget] = useState(null);

  useEffect(() => {
    let active = true;
    getMyGroup()
      .then((data) => {
        if (!active) return;
        if (data.group && data.membership) {
          if (data.membership.status === 'approved') {
            setTarget(`/lobby/${data.group._id}`);
          } else if (data.membership.status === 'pending') {
            setTarget(`/waiting/${data.group._id}`);
          } else {
            setTarget('/groups');
          }
        } else {
          setTarget('/groups');
        }
      })
      .catch(() => {
        if (active) setTarget('/groups');
      });

    return () => {
      active = false;
    };
  }, []);

  if (!target) {
    return (
      <div className="setup-overlay">
        <p style={{ color: 'var(--color-text-muted)' }}>Loading your group…</p>
      </div>
    );
  }

  return <Navigate to={target} replace />;
}

export default App;

import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { createUser } from '../api.js';
import './ProfilePage.css';

/**
 * ProfilePage: first screen the user sees (matches wireframe 01-join-group.png).
 *
 * Layout:
 * - "Join your group" heading
 * - Your name input
 * - Vehicle toggle: Bike / Car / Passenger (pill-style buttons, like wireframe)
 * - Submit button to create profile
 * - Privacy note at the bottom
 *
 * On submit, calls POST /api/users to create the user, then AuthContext.login()
 * stores the token. After that, App.jsx redirects to the join/create group screen.
 */
export default function ProfilePage() {
  const { login } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [vehicleType, setVehicleType] = useState('bike'); // "bike" | "car" | "passenger"
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // Handle form submission — create user profile on the server
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!displayName.trim()) {
      setError('Please enter your name.');
      return;
    }

    setIsLoading(true);
    try {
      // Passenger sends vehicleType as null to the server (per brief §5)
      const serverVehicle = vehicleType === 'passenger' ? null : vehicleType;
      const userData = await createUser(displayName.trim(), serverVehicle);

      // Save user identity in AuthContext (and localStorage)
      login(userData);
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="profile-page">
      <form className="profile-card" onSubmit={handleSubmit}>
        {/* Page heading — matches wireframe */}
        <h1 className="profile-title">Join your group</h1>
        <p className="profile-subtitle">
          Share your live location with your riding group.
        </p>

        {/* Name input */}
        <div className="form-group">
          <label htmlFor="displayName">Your name</label>
          <input
            id="displayName"
            type="text"
            className="form-input"
            placeholder="e.g. Meera, Arjun, Rahul"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={30}
            autoFocus
            required
          />
        </div>

        {/* Vehicle type toggle — Bike / Car (pill buttons like wireframe) */}
        <div className="form-group">
          <label>Vehicle</label>
          <div className="vehicle-toggle">
            <button
              type="button"
              className={`vehicle-btn ${vehicleType === 'bike' ? 'vehicle-btn-active' : ''}`}
              onClick={() => setVehicleType('bike')}
            >
              Bike
            </button>
            <button
              type="button"
              className={`vehicle-btn ${vehicleType === 'car' ? 'vehicle-btn-active' : ''}`}
              onClick={() => setVehicleType('car')}
            >
              Car
            </button>
          </div>
        </div>

        {/* Error message */}
        {error && (
          <div className="profile-error">
            ⚠️ {error}
          </div>
        )}

        {/* Submit button */}
        <button
          type="submit"
          className="btn btn-primary profile-submit-btn"
          disabled={isLoading}
        >
          {isLoading ? 'Creating profile…' : 'Continue'}
        </button>

        {/* Privacy footer — matches wireframe bottom text */}
        <p className="profile-privacy">
          Location is shared only during a ride, and only with approved members.
        </p>
      </form>
    </div>
  );
}

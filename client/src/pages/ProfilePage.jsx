import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { createUser } from '../api.js';
import { resizeImageToAvatar } from '../utils/imageResize.js';
import Avatar from '../components/Avatar.jsx';
import VehicleIcon from '../components/VehicleIcon.jsx';
import './ProfilePage.css';

/**
 * ProfilePage: first screen the user sees.
 * Supports optional profile photo (resizes to 128x128), with WhatsApp-style
 * letter avatar fallback when no photo is chosen.
 */
export default function ProfilePage() {
  const { login } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [vehicleType, setVehicleType] = useState('bike');
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeImageToAvatar(file, 128);
      setAvatarUrl(dataUrl);
    } catch (err) {
      setError(err.message || 'Could not process image.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!displayName.trim()) {
      setError('Please enter your name.');
      return;
    }

    setIsLoading(true);
    try {
      const userData = await createUser(displayName.trim(), vehicleType, avatarUrl);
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
        <h1 className="profile-title">Join your group</h1>
        <p className="profile-subtitle">
          Share your live location with your riding group.
        </p>

        {/* Profile photo picker with letter avatar fallback */}
        <div className="profile-avatar-picker">
          <Avatar displayName={displayName || '?'} avatarUrl={avatarUrl} size="lg" />
          <div className="profile-avatar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="profile-file-hidden"
              onChange={handlePhotoChange}
            />
            <button
              type="button"
              className="btn btn-secondary profile-photo-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              {avatarUrl ? 'Change photo' : 'Add photo (optional)'}
            </button>
            {avatarUrl && (
              <button
                type="button"
                className="btn-link-muted"
                onClick={() => {
                  setAvatarUrl(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>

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

        {/* Vehicle type toggle — Bike / Car */}
        <div className="form-group">
          <label>Vehicle</label>
          <div className="vehicle-toggle">
            <button
              type="button"
              className={`vehicle-btn ${vehicleType === 'bike' ? 'vehicle-btn-active' : ''}`}
              onClick={() => setVehicleType('bike')}
            >
              <VehicleIcon type="bike" size={18} />
              <span>Bike</span>
            </button>
            <button
              type="button"
              className={`vehicle-btn ${vehicleType === 'car' ? 'vehicle-btn-active' : ''}`}
              onClick={() => setVehicleType('car')}
            >
              <VehicleIcon type="car" size={18} />
              <span>Car</span>
            </button>
          </div>
        </div>

        {error && <div className="profile-error">{error}</div>}

        <button
          type="submit"
          className="btn btn-primary profile-submit-btn"
          disabled={isLoading}
        >
          {isLoading ? 'Creating profile…' : 'Continue'}
        </button>

        <p className="profile-privacy">
          Location is shared only during a ride, and only with approved members.
        </p>
      </form>
    </div>
  );
}

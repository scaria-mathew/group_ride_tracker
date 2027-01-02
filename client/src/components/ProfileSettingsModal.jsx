import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useModalBackHandler } from '../hooks/useModalBackHandler.js';
import { updateProfile, deleteMyData } from '../api.js';
import { resizeImageToAvatar } from '../utils/imageResize.js';
import Avatar from './Avatar.jsx';
import VehicleIcon from './VehicleIcon.jsx';
import './ProfileSettingsModal.css';

/**
 * ProfileSettingsModal: edit name, vehicle, profile photo (with letter fallback),
 * switch theme (Light / Dark / Auto 6 AM - 6 PM), or delete stored profile data.
 */
export default function ProfileSettingsModal({ onClose }) {
  const { user, updateUser, logout } = useAuth();
  const { themeMode, setThemeMode } = useTheme();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [vehicleType, setVehicleType] = useState(user?.vehicleType || 'bike');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);
  const initialThemeRef = useRef(themeMode);

  const handleCancel = () => {
    setThemeMode(initialThemeRef.current);
    onClose();
  };

  useModalBackHandler(true, handleCancel);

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

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');

    if (!displayName.trim()) {
      setError('Name cannot be empty.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateProfile({
        displayName: displayName.trim(),
        vehicleType,
        avatarUrl
      });
      updateUser(updated);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm('Delete your profile and all stored ride data from the server?')) return;
    try {
      await deleteMyData();
    } catch {
      // ignore if token already gone
    }
    logout();
  };

  return (
    <div className="settings-modal-backdrop" onClick={handleCancel}>
      <div className="settings-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="settings-sheet-handle" aria-hidden="true" />
        <div className="settings-modal-header">
          <h2>Profile &amp; Settings</h2>
          <button type="button" className="settings-modal-close" onClick={handleCancel} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSave}>
          {/* Photo */}
          <div className="settings-avatar-row">
            <Avatar displayName={displayName || '?'} avatarUrl={avatarUrl} size="lg" />
            <div className="settings-avatar-btns">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="profile-file-hidden"
                onChange={handlePhotoChange}
              />
              <button
                type="button"
                className="btn btn-secondary settings-photo-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                {avatarUrl ? 'Change photo' : 'Add photo'}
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

          {/* Name */}
          <div className="form-group">
            <label htmlFor="settingsName">Name</label>
            <input
              id="settingsName"
              type="text"
              className="form-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={30}
              required
            />
          </div>

          {/* Vehicle */}
          <div className="form-group">
            <label>Vehicle</label>
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-item ${vehicleType === 'bike' ? 'segmented-item-active' : ''}`}
                onClick={() => setVehicleType('bike')}
              >
                <VehicleIcon type="bike" size={18} />
                <span>Bike</span>
              </button>
              <button
                type="button"
                className={`segmented-item ${vehicleType === 'car' ? 'segmented-item-active' : ''}`}
                onClick={() => setVehicleType('car')}
              >
                <VehicleIcon type="car" size={18} />
                <span>Car</span>
              </button>
            </div>
          </div>

          {/* Theme Mode */}
          <div className="form-group">
            <label>Appearance</label>
            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-item ${themeMode === 'auto' ? 'segmented-item-active' : ''}`}
                onClick={() => setThemeMode('auto')}
              >
                Auto
              </button>
              <button
                type="button"
                className={`segmented-item ${themeMode === 'light' ? 'segmented-item-active' : ''}`}
                onClick={() => setThemeMode('light')}
              >
                Light
              </button>
              <button
                type="button"
                className={`segmented-item ${themeMode === 'dark' ? 'segmented-item-active' : ''}`}
                onClick={() => setThemeMode('dark')}
              >
                Dark
              </button>
            </div>
            <span className="settings-hint">Auto switches at 6 AM &amp; 6 PM</span>
          </div>

          {error && <div className="settings-error">{error}</div>}

          <button type="submit" className="btn btn-teal-solid settings-save-btn" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </button>
        </form>

        <div className="settings-danger-zone">
          <button
            type="button"
            className="settings-delete-row"
            onClick={handleDeleteAccount}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V6h12Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Delete profile &amp; stored data</span>
          </button>
        </div>
      </div>
    </div>
  );
}

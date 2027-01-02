import React, { useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { updateProfile, deleteMyData } from '../api.js';
import { resizeImageToAvatar } from '../utils/imageResize.js';
import Avatar from './Avatar.jsx';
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
  const [selectedTheme, setSelectedTheme] = useState(themeMode);
  const [isSaving, setIsSaving] = useState(false);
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
      setThemeMode(selectedTheme);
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
    <div className="settings-modal-backdrop" onClick={onClose}>
      <div className="settings-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="settings-modal-header">
          <h2>Profile &amp; Settings</h2>
          <button type="button" className="settings-modal-close" onClick={onClose} aria-label="Close">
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

          {/* Theme Mode */}
          <div className="form-group">
            <label>Appearance</label>
            <div className="theme-toggle-row">
              <button
                type="button"
                className={`theme-pill ${selectedTheme === 'auto' ? 'theme-pill-active' : ''}`}
                onClick={() => setSelectedTheme('auto')}
              >
                Auto (6 AM–6 PM)
              </button>
              <button
                type="button"
                className={`theme-pill ${selectedTheme === 'light' ? 'theme-pill-active' : ''}`}
                onClick={() => setSelectedTheme('light')}
              >
                Light
              </button>
              <button
                type="button"
                className={`theme-pill ${selectedTheme === 'dark' ? 'theme-pill-active' : ''}`}
                onClick={() => setSelectedTheme('dark')}
              >
                Dark
              </button>
            </div>
          </div>

          {error && <div className="settings-error">{error}</div>}

          <button type="submit" className="btn btn-teal-solid settings-save-btn" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </button>
        </form>

        <div className="settings-danger-zone">
          <button
            type="button"
            className="btn btn-secondary settings-delete-btn"
            onClick={handleDeleteAccount}
          >
            Delete profile &amp; stored data
          </button>
        </div>
      </div>
    </div>
  );
}

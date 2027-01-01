import React from 'react';

/**
 * Minimalist monochrome vehicle icons (car front view / motorcycle side view).
 * Uses currentColor so it adapts automatically to light and dark themes.
 */
export default function VehicleIcon({ type = 'bike', size = 16 }) {
  if (type === 'car') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="Car"
      >
        {/* Roof & Windshield */}
        <path
          d="M5.5 11L7.3 5.8C7.6 4.9 8.4 4.3 9.4 4.3H14.6C15.6 4.3 16.4 4.9 16.7 5.8L18.5 11"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Body */}
        <rect
          x="3.5"
          y="10.8"
          width="17"
          height="6.4"
          rx="1.6"
          stroke="currentColor"
          strokeWidth="2.1"
        />
        {/* Headlights */}
        <circle cx="7.5" cy="14" r="1.2" fill="currentColor" />
        <circle cx="16.5" cy="14" r="1.2" fill="currentColor" />
        {/* Wheels */}
        <path
          d="M5.5 17.2V19.7M18.5 17.2V19.7"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Bike"
    >
      {/* Rear & Front Wheels */}
      <circle cx="6" cy="16" r="3.4" stroke="currentColor" strokeWidth="2.1" />
      <circle cx="18.2" cy="16" r="3.4" stroke="currentColor" strokeWidth="2.1" />
      {/* Frame, Seat & Fork */}
      <path
        d="M3.5 10.5H7.2L10.5 14.5H13.8L15.5 9.2M13.2 6.8H15.2L18.2 16"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Tank / Body line */}
      <path
        d="M9.5 11.2C11 9.8 13.4 9.6 15.2 10.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* Headlight */}
      <rect x="17" y="8" width="2.4" height="2" rx="0.6" fill="currentColor" />
    </svg>
  );
}

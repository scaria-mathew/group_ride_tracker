import React, { useState, useRef, useEffect } from 'react';
import './SosButton.css';

const HOLD_DURATION_MS = 3000;

/**
 * SosButton: floating red SOS button + 3-second hold-to-send modal
 * (matches wireframes 03-live-map.png and 05-send-sos.png).
 *
 * - Requires holding for 3 seconds to prevent accidental alerts.
 * - Explicitly states it alerts your group only and does NOT call emergency services.
 */
export default function SosButton({ memberCount = 1, onTriggerSos }) {
  const [isOpen, setIsOpen] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0); // 0 to 100
  const [isHolding, setIsHolding] = useState(false);
  const timerRef = useRef(null);
  const startTimeRef = useRef(0);

  const stopHold = () => {
    setIsHolding(false);
    setHoldProgress(0);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const startHold = (e) => {
    e.preventDefault();
    if (isHolding) return;
    setIsHolding(true);
    startTimeRef.current = Date.now();

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);

      if (elapsed >= HOLD_DURATION_MS) {
        stopHold();
        setIsOpen(false);
        onTriggerSos();
      }
    }, 50);
  };

  return (
    <>
      <button
        type="button"
        className="sos-floating-btn"
        onClick={() => setIsOpen(true)}
        aria-label="Send SOS to group"
      >
        SOS
      </button>

      {isOpen && (
        <div className="sos-modal-backdrop" onClick={() => { stopHold(); setIsOpen(false); }}>
          <div className="sos-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="sos-modal-title">Send SOS to your group?</h2>
            <p className="sos-modal-subtitle">
              Your live location and a help alert go to all {memberCount} members.
            </p>

            {/* 3-second hold circle button */}
            <div className="sos-hold-wrapper">
              <div
                className="sos-hold-ring"
                style={{
                  background: `conic-gradient(#dc2626 ${holdProgress}%, #fee2e2 ${holdProgress}% 100%)`
                }}
              >
                <button
                  type="button"
                  className={`sos-hold-circle ${isHolding ? 'sos-hold-active' : ''}`}
                  onMouseDown={startHold}
                  onMouseUp={stopHold}
                  onMouseLeave={stopHold}
                  onTouchStart={startHold}
                  onTouchEnd={stopHold}
                  onTouchCancel={stopHold}
                >
                  {isHolding ? 'Keep holding…' : 'Hold to send'}
                </button>
              </div>
            </div>

            <p className="sos-hold-hint">
              Hold for 3 seconds. This prevents accidental alerts.
            </p>

            <div className="sos-disclaimer-box">
              <strong>Note:</strong> this alerts your group only. It does not call an ambulance or the police.
            </div>

            <button
              type="button"
              className="btn btn-teal-outline sos-cancel-btn"
              onClick={() => {
                stopHold();
                setIsOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}

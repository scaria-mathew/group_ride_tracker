import { useState, useEffect, useRef } from 'react';

/**
 * Custom hook to keep the device screen awake during an active ride
 * using the Screen Wake Lock API (navigator.wakeLock).
 *
 * Features:
 * - Re-acquires the wake lock automatically when the tab becomes visible again.
 * - Handles unsupported browsers or non-HTTPS contexts gracefully without crashing,
 *   returning a short `notice` string that the UI can display.
 * - Releases the lock cleanly on unmount or when `enabled` becomes false.
 */
export function useWakeLock(enabled = false) {
  const isSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [isActive, setIsActive] = useState(false);
  const [notice, setNotice] = useState('');
  const sentinelRef = useRef(null);

  useEffect(() => {
    if (!enabled) {
      if (sentinelRef.current) {
        sentinelRef.current.release().catch(() => {});
        sentinelRef.current = null;
      }
      setIsActive(false);
      setNotice('');
      return;
    }

    if (!isSupported) {
      setIsActive(false);
      setNotice('Screen Wake Lock is not supported in this browser. Keep your screen on manually during the ride.');
      return;
    }

    let cancelled = false;

    async function acquireLock() {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        setIsActive(true);
        setNotice('');

        sentinel.addEventListener('release', () => {
          if (!cancelled) {
            setIsActive(false);
          }
        });
      } catch (err) {
        if (cancelled) return;
        setIsActive(false);
        // Common on non-HTTPS contexts or when battery saver blocks wake lock
        setNotice('Could not keep screen awake (HTTPS required or blocked by device).');
      }
    }

    acquireLock();

    // Re-acquire the wake lock when the user switches back to this tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        acquireLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinelRef.current) {
        sentinelRef.current.release().catch(() => {});
        sentinelRef.current = null;
      }
      setIsActive(false);
    };
  }, [enabled, isSupported]);

  return { isSupported, isActive, notice };
}

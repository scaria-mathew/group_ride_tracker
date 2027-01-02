import { useEffect, useRef } from 'react';

/**
 * Intercepts browser/Android back-swipe (popstate) while a modal is open
 * so swiping back closes the modal instead of navigating away from the ride.
 */
export function useModalBackHandler(isOpen, onClose) {
  const closedByPopRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    closedByPopRef.current = false;

    window.history.pushState({ modal: true }, '');

    const handlePopState = () => {
      closedByPopRef.current = true;
      onCloseRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (!closedByPopRef.current && window.history.state?.modal) {
        window.history.back();
      }
    };
  }, [isOpen]);
}

import { useEffect, useRef } from 'react';

/**
 * Intercepts browser/Android back-swipe (popstate) while a modal is open
 * so swiping back closes the modal instead of navigating away from the ride.
 * Uses a deferred pushState + unique modalToken so React 18 StrictMode's
 * double-mount in dev does not immediately fire popstate and close the modal.
 */
export function useModalBackHandler(isOpen, onClose) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const modalToken = `modal-${Date.now()}-${Math.random()}`;
    let closedByPop = false;
    let isCleanedUp = false;

    const timer = setTimeout(() => {
      if (isCleanedUp) return;
      window.history.pushState({ modalToken }, '');
    }, 0);

    const handlePopState = () => {
      closedByPop = true;
      onCloseRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      isCleanedUp = true;
      clearTimeout(timer);
      window.removeEventListener('popstate', handlePopState);
      if (!closedByPop && window.history.state?.modalToken === modalToken) {
        window.history.back();
      }
    };
  }, [isOpen]);
}

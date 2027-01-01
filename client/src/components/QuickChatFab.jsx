import React, { useState, useRef, useEffect } from 'react';
import './QuickChatFab.css';

const QUICK_MESSAGES = [
  'Need a break',
  'Fuel stop',
  'Slow down',
  'Wait for me',
  'All OK',
  'Turn back?'
];

/**
 * QuickChatFab:
 * - Short tap: opens the full ChatModal.
 * - Press & hold (>= 220ms): smoothly fans out quick messages beside the icon;
 *   swipe/hover over a message and release to send immediately.
 */
export default function QuickChatFab({
  unreadCount = 0,
  onOpenChat,
  onSendQuickMessage
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [highlightedMsg, setHighlightedMsg] = useState(null);

  const holdTimerRef = useRef(null);
  const isHoldingRef = useRef(false);
  const highlightedRef = useRef(null);

  const clearHoldTimer = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;

    const handlePointerMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const pill = el?.closest?.('[data-quick-msg]');
      const msg = pill ? pill.getAttribute('data-quick-msg') : null;
      highlightedRef.current = msg;
      setHighlightedMsg(msg);
    };

    const handlePointerUp = () => {
      const chosen = highlightedRef.current;
      setIsMenuOpen(false);
      setHighlightedMsg(null);
      highlightedRef.current = null;
      isHoldingRef.current = false;
      if (chosen && onSendQuickMessage) {
        onSendQuickMessage('quick', chosen);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isMenuOpen, onSendQuickMessage]);

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    isHoldingRef.current = false;
    highlightedRef.current = null;
    clearHoldTimer();

    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true;
      setIsMenuOpen(true);
    }, 220);
  };

  const handlePointerUpButton = () => {
    clearHoldTimer();
    if (!isHoldingRef.current && !isMenuOpen) {
      onOpenChat?.();
    }
  };

  return (
    <div className="quick-chat-fab-wrap">
      {isMenuOpen && (
        <div className="quick-chat-fan" role="menu" aria-label="Quick messages">
          <div className="quick-chat-hint">Swipe &amp; release to send</div>
          {QUICK_MESSAGES.map((msg) => (
            <div
              key={msg}
              data-quick-msg={msg}
              role="menuitem"
              className={`quick-chat-pill ${highlightedMsg === msg ? 'is-highlighted' : ''}`}
            >
              {msg}
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className={`chat-floating-btn ${isMenuOpen ? 'is-holding' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUpButton}
        onPointerCancel={clearHoldTimer}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Open group chat or hold for quick messages"
        title="Tap to chat • Hold & swipe for quick message"
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M5 3.5H19C20.6569 3.5 22 4.84315 22 6.5V15.5C22 17.1569 20.6569 18.5 19 18.5H8.2L4.1 21.8C3.55 22.24 2.75 21.85 2.75 21.15V6.5C2.75 4.84315 4.09315 3.5 5.75 3.5H5Z"
            fill="currentColor"
          />
          <rect x="6.5" y="7.5" width="11" height="2.2" rx="1.1" fill="var(--color-surface)" />
          <rect x="6.5" y="12" width="6.2" height="2.2" rx="1.1" fill="var(--color-surface)" />
        </svg>
        {unreadCount > 0 && (
          <span className="chat-unread-badge">{unreadCount}</span>
        )}
      </button>
    </div>
  );
}

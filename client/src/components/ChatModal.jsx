import React, { useState, useRef, useEffect } from 'react';
import { useModalBackHandler } from '../hooks/useModalBackHandler.js';
import './ChatModal.css';

const QUICK_MESSAGES = [
  'Need a break',
  'Fuel stop',
  'Slow down',
  'Wait for me',
  'All OK',
  'Turn back?'
];

function formatMsgTime(isoStr) {
  if (!isoStr) return '';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  return `${Math.floor(sec / 60)} min ago`;
}

/**
 * ChatModal: Group chat & one-tap quick messages (matches wireframe 04-chat-quick-messages.png).
 * - Shows chat bubbles (others left, self right in teal) + inline SOS notices.
 * - 2x3 grid of one-tap quick messages.
 * - Free-text typing is disabled while moving (speed > 5 m/s).
 */
export default function ChatModal({
  groupName,
  memberCount,
  currentUserId,
  messages = [],
  sosNotices = [],
  isMoving = false,
  onSendMessage,
  onClose
}) {
  const [text, setText] = useState('');
  const threadEndRef = useRef(null);
  useModalBackHandler(true, onClose);

  // Combine chat messages and SOS notices in chronological order
  const timeline = [
    ...messages.map((m) => ({ ...m, itemType: 'message' })),
    ...sosNotices.map((s) => ({ ...s, itemType: 'sos_notice' }))
  ].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  useEffect(() => {
    if (threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [timeline.length]);

  const handleTextSubmit = (e) => {
    e.preventDefault();
    if (isMoving || !text.trim()) return;
    onSendMessage('text', text.trim());
    setText('');
  };

  return (
    <div className="chat-modal-backdrop" onClick={onClose}>
      <div className="chat-modal-sheet" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="chat-modal-header">
          <div>
            <h2>Group chat</h2>
            <p className="chat-modal-subtitle">
              {groupName}, {memberCount} {memberCount === 1 ? 'member' : 'members'}
            </p>
          </div>
          <button type="button" className="chat-modal-close" onClick={onClose} aria-label="Close chat">
            ✕
          </button>
        </div>

        {/* Messages & SOS notices thread */}
        <div className="chat-thread">
          {timeline.length === 0 ? (
            <p className="chat-empty-hint">
              No messages yet. Tap a quick message below to update the group.
            </p>
          ) : (
            timeline.map((item) => {
              if (item.itemType === 'sos_notice') {
                return (
                  <div key={item._id} className="chat-sos-pill">
                    {item.displayName} sent an SOS, {formatMsgTime(item.createdAt)}
                  </div>
                );
              }

              const isSelf = item.userId === currentUserId;
              return (
                <div
                  key={item._id}
                  className={`chat-bubble-row ${isSelf ? 'chat-row-self' : 'chat-row-other'}`}
                >
                  {!isSelf && <span className="chat-sender-name">{item.displayName}</span>}
                  <div className={`chat-bubble ${isSelf ? 'chat-bubble-self' : 'chat-bubble-other'}`}>
                    {item.body}
                  </div>
                </div>
              );
            })
          )}
          <div ref={threadEndRef} />
        </div>

        {/* One-tap Quick Messages Grid (2x3) */}
        <div className="chat-quick-section">
          <div className="chat-quick-label">Quick messages</div>
          <div className="chat-quick-grid">
            {QUICK_MESSAGES.map((preset) => (
              <button
                key={preset}
                type="button"
                className="chat-quick-btn"
                onClick={() => onSendMessage('quick', preset)}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Text input — disabled while moving */}
          <form className="chat-text-form" onSubmit={handleTextSubmit}>
            <input
              type="text"
              className="chat-text-input"
              placeholder={isMoving ? 'Typing is off while moving' : 'Type a message (stationary only)…'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={isMoving}
              maxLength={200}
            />
            {!isMoving && (
              <button type="submit" className="btn btn-teal-solid chat-send-btn" disabled={!text.trim()}>
                Send
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

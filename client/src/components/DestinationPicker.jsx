import React, { useState, useEffect } from 'react';
import { useModalBackHandler } from '../hooks/useModalBackHandler.js';
import { searchNominatim } from '../services/routing.js';
import './DestinationPicker.css';

/**
 * DestinationPicker: leader-only modal to search a destination via Nominatim
 * (debounced 400ms), switch to tap-on-map picking, or clear the destination.
 */
export default function DestinationPicker({
  currentDestination,
  onSelectDestination,
  onStartMapPick,
  onClearDestination,
  onClose
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  useModalBackHandler(true, onClose);

  // Debounced Nominatim search (400ms) with AbortController cleanup
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      setSearchError('');
      try {
        const items = await searchNominatim(trimmed, controller.signal);
        setResults(items);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setSearchError(err.message || 'Search failed');
          setResults([]);
        }
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className="dest-modal-backdrop" onClick={onClose}>
      <div className="dest-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="dest-sheet-handle" aria-hidden="true" />
        <div className="dest-modal-header">
          <h2>Set destination</h2>
          <button type="button" className="dest-modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Search box */}
        <div className="dest-search-group">
          <input
            type="text"
            className="dest-search-input"
            placeholder="Search place or landmark…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </div>

        {isSearching && <p className="dest-status-text">Searching…</p>}
        {searchError && <p className="dest-error-text">⚠️ {searchError}</p>}

        {results.length > 0 && (
          <div className="dest-results-list">
            {results.map((item, idx) => (
              <button
                key={`${item.lat}-${item.lng}-${idx}`}
                type="button"
                className="dest-result-row"
                onClick={() => onSelectDestination({ name: item.shortName, lat: item.lat, lng: item.lng })}
              >
                <span className="dest-result-title">{item.shortName}</span>
                <span className="dest-result-full">{item.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Map pick & Clear actions */}
        <div className="dest-actions-list">
          <button
            type="button"
            className="dest-list-action"
            onClick={onStartMapPick}
          >
            Pick on map
          </button>

          {currentDestination && (
            <button
              type="button"
              className="dest-list-action dest-list-action-danger"
              onClick={onClearDestination}
            >
              Clear destination
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

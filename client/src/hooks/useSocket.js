import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

/**
 * Custom hook to manage a single Socket.IO connection lifecycle.
 * React 18 strict mode may mount components twice in development;
 * this hook ensures clean connection and disconnection without leaks.
 */
const DEFAULT_SOCKET_URL = import.meta.env.VITE_API_URL || window.location.origin;

export function useSocket(serverUrl = DEFAULT_SOCKET_URL) {
  const socketRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Read saved user token so the server can authenticate this socket
    let token = null;
    try {
      const saved = localStorage.getItem('grt_user');
      if (saved) token = JSON.parse(saved).token;
    } catch {
      // ignore parse errors
    }

    // In dev mode with Vite proxy, connecting to origin will be proxied to server
    const socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      auth: { token }
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log(`[Socket] Connected with ID: ${socket.id}`);
      setIsConnected(true);
    });

    socket.on('disconnect', (reason) => {
      console.log(`[Socket] Disconnected: ${reason}`);
      setIsConnected(false);
    });

    socket.on('connect_error', (err) => {
      console.error(`[Socket] Connection error:`, err.message);
    });

    // Cleanup: disconnect socket when component unmounts
    return () => {
      console.log('[Socket] Cleaning up socket connection...');
      socket.disconnect();
      socketRef.current = null;
      setIsConnected(false);
    };
  }, [serverUrl]);

  return {
    socket: socketRef.current,
    isConnected
  };
}

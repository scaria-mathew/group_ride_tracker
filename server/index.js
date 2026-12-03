import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';

import { config } from './config.js';
import { connectDB } from './db.js';
import { registerLocationHandlers } from './sockets/locationHandler.js';
import usersRouter from './routes/users.js';
import groupsRouter from './routes/groups.js';
import membersRouter from './routes/members.js';
import ridesRouter from './routes/rides.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);

// Parse comma-separated CORS origins from env (supports deployed URL + local dev)
const allowedOrigins = config.corsOrigins
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

// Security and middleware
app.use(helmet({
  contentSecurityPolicy: false // Disabled for Leaflet tile images and local dev
}));

app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : true,
  credentials: true
}));

app.use(express.json());

// Basic API Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Group Ride Tracker API is running',
    timestamp: new Date().toISOString()
  });
});

// --- REST API Routes (M2) ---
app.use('/api/users', usersRouter);
app.use('/api/groups', groupsRouter);
app.use('/api/groups', membersRouter);
app.use('/api', ridesRouter);

// Production: serve built frontend from client/dist
if (config.nodeEnv === 'production') {
  const clientDistPath = path.join(__dirname, '../client/dist');
  app.use(express.static(clientDistPath));

  // Express 5-safe SPA fallback (avoids path-to-regexp '*' error)
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/socket.io')) {
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    }
    next();
  });
}

// Socket.IO configuration (WebSocket with polling fallback for Render/Railway)
const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Share io instance with Express routes so REST endpoints can emit socket events
app.set('io', io);

// Register socket handlers
registerLocationHandlers(io);

// Start server listening, then initiate DB connection
server.listen(config.port, () => {
  console.log(`[Server] Group Ride Tracker running on http://localhost:${config.port}`);
  console.log(`[Server] Environment: ${config.nodeEnv}`);
  console.log(
    `[Config] Alert thresholds -> ` +
    `FELL_BEHIND_DISTANCE_M=${config.alerts.behindDistanceThresholdMeters}m, ` +
    `FELL_BEHIND_SECONDS=${config.alerts.behindDurationMs / 1000}s, ` +
    `STOPPED_SPEED_MS=${config.alerts.stoppedSpeedThresholdMps}m/s, ` +
    `STOPPED_SECONDS=${config.alerts.stoppedDurationMs / 1000}s, ` +
    `STALE_SECONDS=${config.staleMemberTimeoutMs / 1000}s`
  );
});

connectDB();

export { app, server, io };

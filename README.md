# Real-Time Group Tracking System (MERN)

A web application designed for motorcycle riders and road vehicles traveling in a group. Group members share live GPS locations during a ride, and all participants can monitor everyone on a single real-time map with name tags, vehicle types (Bike, Car, Passenger), speed, and last-seen timestamps.

> **Academic Project Note (BCA Final Year):** Built with simple, readable, and well-commented code. No overly complex state libraries or extraneous abstractions.

---

## Current Status: Milestone 4 Complete (All Milestones Done)

- [x] **M1 Prototype:** Express backend with Socket.IO, MongoDB connected via Mongoose, Leaflet map with OpenStreetMap tiles, live GPS location sharing (`useGeolocation`), simulated movement testing mode, and real-time multi-client updates.
- [x] **M2 Groups and Roles:** Profile creation (Bike / Car) with token auth, group creation with random 6-character code, rate-limited join requests with waiting-for-approval screen, leader-only approve/reject/remove, leave group, ride start/end, GPS sharing consent screen, last-known position seeding on join, and server-enforced permission checks.
- [x] **M3 Alerts, History & SOS:**
  - Stopped (1.5 m/s, 180 s) and Fell Behind (1500 m from leader, 60 s) alerts with server timer, recovery (`alert:cleared`), stale markers (30 s), Wake Lock, and mid-ride Members sheet.
  - Simple SOS end-to-end (3 s hold button, group-only disclaimer, "I'm coming" acknowledgement, server-enforced sender/leader resolve).
  - Ride history & route view (saved routes per member on Leaflet map with distance, duration, stops, and earlier rides list).
  - Destination & planned road route (Section 7a): leader-only destination search/map-pick and solid blue OSRM road route with distance and ETA.
- [x] **M4 Quick Messages, Evaluation & Deployment:**
  - One-tap quick messages (`Need a break`, `Fuel stop`, `Slow down`, `Wait for me`, `All OK`, `Turn back?`) shown as chat bubbles with inline SOS notices and moving-rider typing block (`speed > 5 m/s`).
  - Evaluation metrics (average update delay `ms` and GPS accuracy `m`) and CSV export (`GET /api/rides/:id/export.csv` + **Export CSV** button on HistoryPage).
  - Offline location buffering: queues unsent GPS points in `localStorage` during signal loss and batch-uploads via `POST /api/rides/:id/points/batch` on reconnect.
  - Production single-app deployment config ready for Render/Railway (deploy when ready).

---

## Windows Step-by-Step Setup Guide

Follow these steps to run the application locally on **Windows (PowerShell / Command Prompt)**.

### Step 1: Install Node.js
1. Download Node.js LTS (version 18 or newer; v20+ recommended) from the official website: [https://nodejs.org/](https://nodejs.org/)
2. Run the Windows `.msi` installer and follow the setup wizard (make sure the checkbox to add Node.js and npm to `PATH` is checked).
3. Open PowerShell and verify the installation:
   ```powershell
   node -v
   npm -v
   ```

### Step 2: Set up MongoDB (MongoDB Atlas or Local MongoDB)

#### Option A: Free MongoDB Atlas Cluster (Cloud - Recommended)
1. Go to [https://www.mongodb.com/cloud/atlas/register](https://www.mongodb.com/cloud/atlas/register) and sign up for a free account.
2. Create a new project and build a cluster choosing the **M0 Free Tier**.
3. Under **Security > Database Access**:
   - Click **Add New Database User**.
   - Choose **Password** authentication.
   - Enter a username (e.g., `grt_user`) and a secure password.
   - Set privileges to **Read and write to any database**.
4. Under **Security > Network Access**:
   - Click **Add IP Address**.
   - Choose **Allow Access from Anywhere** (`0.0.0.0/0`) or add your current IP address.
5. Under **Deployment > Database**:
   - Click **Connect** next to your cluster.
   - Choose **Drivers** (Node.js).
   - Copy the connection string. It will look like:
     ```text
     mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/group_ride_tracker?retryWrites=true&w=majority
     ```
   - Replace `<username>` and `<password>` with your database user credentials.

#### Option B: Local MongoDB (Windows Service)
If you have MongoDB Community Server installed on Windows:
```text
mongodb://localhost:27017/group_ride_tracker
```

### Step 3: Configure Environment Variables
Copy `.env.example` to create your `.env` file in the project root:
```powershell
Copy-Item .env.example .env
```

Open `.env` and configure your variables:
```env
# Server listening port
PORT=5000

# MongoDB Connection String (from Step 2)
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/group_ride_tracker?retryWrites=true&w=majority

# Client URL (for CORS during development)
CLIENT_URL=http://localhost:5173

# Node Environment
NODE_ENV=development
```

### Step 4: Install Dependencies and Start the App

1. **Install backend dependencies:**
   ```powershell
   npm install
   ```

2. **Install frontend dependencies:**
   ```powershell
   npm install --prefix client
   ```

3. **Start the backend server:**
   ```powershell
   npm run server
   ```
   *The server starts on `http://localhost:5000`.*

4. **In a second terminal window, start the frontend:**
   ```powershell
   npm run client
   ```
   *Vite opens on `http://localhost:5173`.*

---

## Testing Real-Time Location Sharing

### Desktop / Dual Browser Testing
1. Open `http://localhost:5173` in a browser window.
   - Enter your name: `Rider 1`.
   - Select vehicle: `Motorcycle`.
   - Click **Join Live Map**.
2. Open an Incognito window or a second browser tab at `http://localhost:5173`.
   - Enter your name: `Rider 2`.
   - Select vehicle: `Car`.
   - Click **Join Live Map**.
3. In Rider 1's window, click **🧪 Simulate Movement**.
4. Switch to Rider 2's window: you will immediately see Rider 1's motorcycle icon moving across the map in real time!

### Phone Testing & Secure Context (HTTPS)
> **Important Note on Geolocation:** The browser Geolocation API (`navigator.geolocation.watchPosition`) is restricted to **Secure Contexts (HTTPS)** or `localhost`. If you access your PC's IP address (`http://192.168.x.x:5173`) from a mobile phone, the phone's browser will block GPS access.

To test with real phone GPS during development on Windows:
1. Use a free HTTPS tunnel like **Cloudflare Tunnel** or **ngrok**:
   ```powershell
   # Using cloudflared (recommended, no account required)
   cloudflared tunnel --url http://localhost:5173
   
   # Or using ngrok
   ngrok http 5173
   ```
2. Open the provided `https://...` URL on your phone browser.
3. Tap **Allow** when prompted for Location permissions.
4. Tap **📍 Share Real GPS**. Both your phone and laptop will reflect your live GPS movement on the map every 4 seconds.

---

## Running Automated Tests

To run the Milestone 1 and Milestone 2 integration & permission tests:
```powershell
npm test
```

To run the Milestone 3 AlertEngine tests (1500 m Fell Behind, Stopped, Stale, and recovery):
```powershell
node server/test-m3-alerts.js
```

### Overriding Alert Thresholds for Testing
All alert thresholds in `server/config.js` can be overridden via environment variables so you can test Stopped and Fell Behind in seconds:
```powershell
# PowerShell example:
$env:FELL_BEHIND_DISTANCE_M='50'; $env:FELL_BEHIND_SECONDS='10'; $env:STOPPED_SECONDS='20'; npm run server
```
```bash
# Bash / Linux / macOS example:
FELL_BEHIND_DISTANCE_M=50 FELL_BEHIND_SECONDS=10 STOPPED_SECONDS=20 npm run server
```
The active thresholds are logged once at server startup.

---

## Screen Wake Lock Limitation
- During an active ride, `useWakeLock` requests the **Screen Wake Lock API** (`navigator.wakeLock`) and automatically re-acquires it when you return to the browser tab.
- **Limitation:** Wake Lock only works over **HTTPS** (or `localhost`) and is not supported on all mobile browsers (e.g., older iOS Safari versions). If unsupported or blocked, the app continues tracking normally and displays a small non-blocking notice.

---

## OSRM & Nominatim Public API Limits (Section 7a)
- **Nominatim (Place Search):** Debounced (400 ms) to respect Nominatim's public usage policy (max 1 request/second). Heavy use or missing `Referer` may be rate-limited.
- **OSRM (Road Route):** Uses the free `router.project-osrm.org` demo server (no SLA, subject to rate limits). To avoid excessive requests, routes are fetched **only** when the destination changes or when you tap **Recalculate** — never on every GPS update.
- If either service is offline or rate-limited, the app shows a short notice and continues live GPS tracking without crashing.

---

## Deploying for Testing (Render or Railway)

In production, Express serves the built React app (`client/dist`) and handles Socket.IO on the same domain, so you only need to deploy **one service**.

### Step 1: Prepare MongoDB Atlas
1. Create a free **M0** cluster on [MongoDB Atlas](https://www.mongodb.com/cloud/atlas).
2. Add a database user and allow network access (`0.0.0.0/0` if required by your host, or restrict to your host's outbound IP range where practical).
3. Copy your `MONGODB_URI` connection string.
4. **Security note:** Use a strong, unique database user password, restrict the Atlas network access list where practical, and **never commit** your `.env` file or real connection string to Git.

### Step 2: Deploy on Render (Web Service) or Railway
1. Push your repository to GitHub.
2. Create a new **Web Service** (Render) or **Project from GitHub** (Railway).
3. Set the **Build Command**:
   ```bash
   npm install && npm install --prefix client && npm run build
   ```
4. Set the **Start Command**:
   ```bash
   npm start
   ```
5. Set the **Required Environment Variables** in your host's dashboard:
   - `NODE_ENV` = `production`
   - `MONGODB_URI` = `<your MongoDB Atlas connection string>`
   - `PORT` *(automatically provided by Render/Railway)*

   **Optional Environment Variables:**
   - `CORS_ORIGIN` / `CLIENT_URL`: only needed if hosting the React client on a different domain. When Express serves `client/dist` from the same origin, leaving these unset uses same-origin defaults automatically.
   - `VITE_API_URL`: only needed if building the client for a separate backend host (defaults to `/api` and `window.location.origin`).
   - `FELL_BEHIND_DISTANCE_M`, `FELL_BEHIND_SECONDS`, `STOPPED_SPEED_MS`, `STOPPED_SECONDS`, `STALE_SECONDS`: optional alert threshold overrides for testing.

### Important Hosting Notes
- **HTTPS is automatic:** Both Render and Railway give you an `https://...` URL, which is **required** for real phone GPS (`navigator.geolocation`) and **Screen Wake Lock** to work.
- **Free tier sleep:** Render's free tier spins down after ~15 minutes of inactivity, so the first request after a pause may take 30–50 seconds to wake up.
- **Single instance:** Keep the service at 1 instance so the in-memory alert timer runs once per ride.

---

## Tech Stack & Architecture

- **Frontend:** React.js (Vite), plain CSS (`theme.css`), `react-leaflet`, OpenStreetMap tiles.
- **Backend:** Node.js, Express.js, Socket.IO.
- **Database:** MongoDB (Atlas free tier) with Mongoose.
- **Location & Sensors:** Browser Geolocation API (`watchPosition`), Screen Wake Lock API, custom `useGeolocation`, `useWakeLock`, and `useSocket` hooks.

### Additional Socket.IO Events (beyond Brief §6)
In addition to the core events listed in `PROJECT_BRIEF.md` §6, the implementation uses these helper events:
- **Client → Server:** `room:join`, `location:stop` (deliberate stop sharing → Idle state).
- **Server → Clients:**
  - `sos:acked` — broadcasts updated `acknowledgedBy` list when a member taps "I'm coming".
  - `sos:error` — sends permission or validation error back to the caller (e.g. non-sender/non-leader trying to resolve).
  - `alert:cleared` — clears an active Stopped or Fell Behind banner when a member recovers or goes Idle.
  - `member:idle` — marks a member as deliberately Idle (distinct from `member:stale` signal loss).
  - `member:joined` / `member:left` / `room:error` — room presence and membership validation errors.

# Real-Time Group Tracking System (MERN)

A web application designed for motorcycle riders and road vehicles traveling in a group. Group members share live GPS locations during a ride, and all participants can monitor everyone on a single real-time map with name tags, vehicle types (Bike, Car, Passenger), speed, and last-seen timestamps.

> **Academic Project Note (BCA Final Year):** Built with simple, readable, and well-commented code. No overly complex state libraries or extraneous abstractions.

---

## Current Status: Milestone 2 (M2 Groups and Roles) Complete

- [x] **M1 Prototype:** Express backend with Socket.IO, MongoDB connected via Mongoose, Leaflet map with OpenStreetMap tiles, live GPS location sharing (`useGeolocation`), simulated movement testing mode, and real-time multi-client updates.
- [x] **M2 Groups and Roles:** Profile creation (Bike / Car) with token auth, group creation with random 6-character code, rate-limited join requests with waiting-for-approval screen, leader-only approve/reject/remove, leave group, ride start/end, GPS sharing consent screen, last-known position seeding on join, and server-enforced permission checks.
- [ ] **M3 Alerts, History & SOS:** Stopped and fallen-behind alerts, route saving, press-and-hold SOS alert flow.
- [ ] **M4 Quick Messages & Deployment:** One-tap glanceable messages, CSV performance export, production hosting on Render/Railway.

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

---

## Tech Stack & Architecture

- **Frontend:** React.js (Vite), plain CSS (`theme.css`), `react-leaflet`, OpenStreetMap tiles.
- **Backend:** Node.js, Express.js, Socket.IO.
- **Database:** MongoDB (Atlas free tier) with Mongoose.
- **Location & Sensors:** Browser Geolocation API (`watchPosition`), custom `useGeolocation` and `useSocket` hooks.

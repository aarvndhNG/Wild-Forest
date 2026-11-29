# Wild Forest

An open-world 3D multiplayer island survival game built with **Three.js (WebGL)**, **Vite**, **Node.js**, and **Socket.IO**.

## Project Structure (5-Stage Architecture)

```text
wild-forest/
├── package.json
├── vite.config.js
├── render.yaml
├── .gitignore
├── README.md
├── shared/
│   ├── protocol.js          # Modes, vehicle specs, weather types, Socket.IO events
│   └── worldMath.js         # Deterministic seeded PRNG, island heightmap, biomes
├── server/
│   ├── index.js             # Express + Socket.IO server, /health, LAN IP printer, WebRTC relay
│   └── roomManager.js       # 5-player rooms, passwords, reconnects, host migration, validation
├── client/                  # (Added in Stages 2–5)
│   ├── index.html
│   ├── public/
│   └── src/
│       ├── main.js
│       ├── world/           # Terrain chunks, water shader, weather, foliage instancing
│       ├── player/          # Controller, third/first-person camera, animations
│       ├── vehicles/        # Motorbike, bicycle, outboard boat (with passenger seat)
│       ├── survival/        # Gathering, crafting, building, wildlife, hunger/thirst/temp
│       ├── network/         # Socket.IO sync, client prediction, interpolation, WebRTC fallback
│       └── ui/              # HUD, world save/load, full settings menu, mobile touch layout
└── tests/
    └── *.test.js
```

## Local Development

```bash
npm install
# Terminal 1: Start Socket.IO backend
npm start
# Terminal 2: Start Vite dev server (proxies /socket.io and /health to :3000)
npm run dev
```

## Offline / LAN Mode (Same Wi-Fi)

```bash
npm run build
npm run lan
```

The server binds to `0.0.0.0` and prints your machine's local Wi-Fi IPv4 address (for example `http://192.168.1.42:3000`). Friends on the same Wi-Fi open that URL in their browser and join your room code.

### WebRTC Peer-to-Peer Fallback (Browser Limitations)
The server includes a `webrtc:signal` relay so clients can establish `RTCDataChannel` connections. Note the real-world browser limitations:
- WebRTC still requires a signaling server (or manual SDP copy/paste) to exchange initial offers/ICE candidates.
- Across different networks (4G/5G or strict symmetric NATs), direct P2P can fail without a paid TURN relay server; Socket.IO over Render WebSockets is the reliable default for long-distance friends.

## Render.com Deployment (Step-by-Step)

1. Push this repository to GitHub.
2. Open [dashboard.render.com](https://dashboard.render.com) → **New +** → **Web Service** (or **Blueprint** to auto-read `render.yaml`).
3. Configure:
   - **Runtime:** `Node`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
4. **Environment Variables:**
   - `NODE_ENV=production`
   - `PORT` is automatically injected by Render (`server/index.js` reads `process.env.PORT`).
5. **WebSocket Notes:** Render supports `wss://` WebSockets natively on Web Services with no extra configuration. On Render's Free plan, the service sleeps after 15 minutes of inactivity; the client pings `/health` on load with a wake-up screen while the instance boots (~30–50s).

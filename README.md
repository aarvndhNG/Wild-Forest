# Wild Forest

An open-world 3D multiplayer island survival game built with **Three.js (WebGL)**, **Vite**, **Node.js**, and **Socket.IO**.

## Project Structure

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
│   └── roomManager.js       # 5-player rooms, passwords, reconnects, host migration, speed validation
├── client/
│   ├── index.html
│   └── src/
│       ├── main.js
│       ├── styles/main.css
│       ├── audio/SoundManager.js
│       ├── input/GamepadAndTouch.js
│       ├── player/{PlayerAvatar,PlayerController}.js
│       ├── storage/WorldStorage.js
│       ├── survival/{SurvivalSystem,WildlifeSystem,BuildingSystem}.js
│       ├── ui/{SettingsStore,SettingsModal}.js
│       ├── vehicles/VehicleSystem.js
│       └── world/{WorldGenerator,EnvironmentSystem}.js
└── tests/
    └── wildForest.test.js
```

## Current Networking Model
- Clients simulate movement locally and send transforms at 20 Hz; the server validates speed caps, sends `player:correction` on invalid jumps/teleports, and broadcasts snapshots at 20 Hz with client-side interpolation for remote players and vehicles.
- Full input-driven client prediction/reconciliation is planned for Stage 3.
- The server includes a `webrtc:signal` relay for future P2P fallback; across different NATs/4G networks, Socket.IO over Render WebSockets (`wss://`) is the reliable transport.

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

## Assets & Licenses
- All 3D meshes (humanoid characters, animals, vehicles, trees, rocks, plants, buildings) and procedural textures (terrain detail, wood planks, fern fronds, nametags) are **100% procedurally generated in-engine** using Three.js primitives and Canvas 2D—no external copyrighted assets are used.
- **Optional Skinned Character (`client/public/models/survivor.glb`)**: You can drop any CC0 glTF/GLB rigged character (e.g. Quaternius / Kenney) with `idle`, `walk`, `run`, `jump`, `fall`, `swim`, `drive`, `attack`, `gather`, `hurt`, `death` clips at `client/public/models/survivor.glb`; `PlayerAvatar.js` will load it via `GLTFLoader` + `AnimationMixer` automatically and fall back to the procedural two-segment rig when absent.

## Render.com Deployment

1. Push this repository to GitHub.
2. Open [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint** (or **Web Service**).
3. Configure:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
4. **Environment Variables:** `NODE_ENV=production` (`PORT` is injected automatically by Render).

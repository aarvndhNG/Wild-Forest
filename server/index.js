import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { SOCKET_EVENTS } from '../shared/protocol.js';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT) || 3000;
const IS_LAN_MODE = process.argv.includes('--lan');

function getLocalLanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const iface of Object.values(nets)) {
    for (const net of iface || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

export function createWildForestApp() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: '*' },
    pingInterval: 10000,
    pingTimeout: 20000,
  });

  const roomManager = new RoomManager();

  // Render health check & wake-up endpoint
  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      game: 'Wild Forest',
      rooms: roomManager.rooms.size,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Serve Vite production bundle in production (or when dist/ exists)
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
      if (err) {
        res.status(200).send(
          'Wild Forest API server is running. Run "npm run build" for production or "npm run dev" for Vite dev mode.'
        );
      }
    });
  });

  io.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.NET_PING, (payload) => {
      if (payload && typeof payload === 'object') {
        if (typeof payload.lastPingMs === 'number') {
          roomManager.setPlayerPing(socket.id, payload.lastPingMs);
        }
        socket.emit(SOCKET_EVENTS.NET_PONG, payload.ts);
      } else {
        socket.emit(SOCKET_EVENTS.NET_PONG, payload);
      }
    });

    socket.on(SOCKET_EVENTS.CREATE_ROOM, (payload = {}) => {
      const { room, player } = roomManager.createRoom({
        socketId: socket.id,
        playerName: payload.name,
        playerColor: payload.color,
        options: payload.options,
      });

      socket.join(room.code);
      socket.emit(SOCKET_EVENTS.ROOM_JOINED, {
        selfId: socket.id,
        reconnectToken: player.reconnectToken,
        room: roomManager.serializeRoom(room),
      });
    });

    socket.on(SOCKET_EVENTS.JOIN_ROOM, (payload = {}) => {
      const result = roomManager.joinRoom({
        socketId: socket.id,
        code: payload.code,
        password: payload.password,
        playerName: payload.name,
        playerColor: payload.color,
      });

      if (result.error) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: result.error });
        return;
      }

      const { room, player } = result;
      socket.join(room.code);
      socket.emit(SOCKET_EVENTS.ROOM_JOINED, {
        selfId: socket.id,
        reconnectToken: player.reconnectToken,
        room: roomManager.serializeRoom(room),
      });
      socket.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(room));
      io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        system: true,
        text: `${player.name} joined the island.`,
      });
    });

    socket.on(SOCKET_EVENTS.RECONNECT_ROOM, (payload = {}) => {
      const result = roomManager.reconnectPlayer({
        socketId: socket.id,
        code: payload.code,
        reconnectToken: payload.reconnectToken,
      });

      if (result.error) {
        socket.emit(SOCKET_EVENTS.ROOM_ERROR, { message: result.error });
        return;
      }

      const { room, player } = result;
      socket.join(room.code);
      socket.emit(SOCKET_EVENTS.ROOM_JOINED, {
        selfId: socket.id,
        reconnectToken: player.reconnectToken,
        room: roomManager.serializeRoom(room),
      });
      io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        system: true,
        text: `${player.name} reconnected.`,
      });
    });

    socket.on(SOCKET_EVENTS.KICK_PLAYER, ({ targetId } = {}) => {
      const res = roomManager.kickPlayer(socket.id, targetId);
      if (!res) return;
      const targetSock = io.sockets.sockets.get(targetId);
      if (targetSock) {
        targetSock.emit(SOCKET_EVENTS.ROOM_ERROR, { message: 'You were kicked from the room by the host.' });
        targetSock.leave(res.room.code);
      }
      io.to(res.room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        system: true,
        text: `${res.kickedPlayer.name} was kicked by the host.`,
      });
      io.to(res.room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(res.room));
    });

    socket.on(SOCKET_EVENTS.UPDATE_ROOM_SETTINGS, (patch = {}) => {
      const room = roomManager.updateRoomSettings(socket.id, patch);
      if (!room) return;
      io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        system: true,
        text: `Host updated room settings (PvP: ${room.settings.pvp ? 'ON' : 'OFF'}).`,
      });
      io.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(room));
    });

    socket.on(SOCKET_EVENTS.PLAYER_INPUT, (payload) => {
      roomManager.queuePlayerInput(socket.id, payload);
    });

    socket.on(SOCKET_EVENTS.PLAYER_MELEE, (payload) => {
      if (!roomManager.checkRateLimit(socket.id, 'melee', 6, 1000)) return;
      const res = roomManager.handleMeleeHit(socket.id, payload);
      if (res) {
        io.to(res.room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(res.room));
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_RESPAWN, () => {
      const res = roomManager.respawnPlayer(socket.id);
      if (res) {
        socket.emit(SOCKET_EVENTS.PLAYER_CORRECTION, {
          x: res.player.x,
          y: res.player.y,
          z: res.player.z,
          ackSeq: res.player.lastAckSeq,
        });
        io.to(res.room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(res.room));
      }
    });

    socket.on(SOCKET_EVENTS.VEHICLE_INTERACT, ({ vehicleId } = {}) => {
      if (!roomManager.checkRateLimit(socket.id, 'veh', 4, 1000)) return;
      const res = roomManager.handleVehicleInteract(socket.id, vehicleId);
      if (res) {
        io.to(res.room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(res.room));
      }
    });

    socket.on(SOCKET_EVENTS.STRUCTURE_PLACE, (structure) => {
      if (!roomManager.checkRateLimit(socket.id, 'place', 4, 2000)) return;
      const res = roomManager.validateAndAddStructure(socket.id, structure);
      if (res) {
        io.to(res.room.code).emit(SOCKET_EVENTS.STRUCTURE_PLACE, res.item);
      }
    });

    socket.on(SOCKET_EVENTS.STRUCTURE_REMOVE, ({ id } = {}) => {
      const room = roomManager.getRoomForSocket(socket.id);
      if (!room || !id) return;
      room.structures = room.structures.filter((s) => s.id !== id);
      io.to(room.code).emit(SOCKET_EVENTS.STRUCTURE_REMOVE, { id });
    });

    socket.on(SOCKET_EVENTS.RESOURCE_HIT, ({ id } = {}) => {
      if (!roomManager.checkRateLimit(socket.id, 'res', 6, 1000)) return;
      const res = roomManager.hitResourceNode(socket.id, id);
      if (res) {
        io.to(res.room.code).emit(SOCKET_EVENTS.RESOURCE_HIT, { id: res.id, depleted: true });
      }
    });

    socket.on(SOCKET_EVENTS.CHEST_INTERACT, (payload = {}) => {
      const out = roomManager.handleChestInteract(socket.id, payload);
      if (out) {
        io.to(out.room.code).emit(SOCKET_EVENTS.CHEST_INTERACT, {
          structureId: out.chest.id,
          items: out.chest.items,
        });
      }
    });

    socket.on(SOCKET_EVENTS.MOB_HIT, ({ mobId, damage } = {}) => {
      if (!roomManager.checkRateLimit(socket.id, 'mob', 8, 1000)) return;
      const out = roomManager.handleMobHit(socket.id, mobId, damage);
      if (out?.res?.killed) {
        io.to(out.room.code).emit(SOCKET_EVENTS.MOB_KILLED, {
          mobId: out.res.id,
          kind: out.res.kind,
          killerId: socket.id,
        });
      }
    });

    socket.on(SOCKET_EVENTS.SPEAR_THROW, (payload = {}) => {
      if (!roomManager.checkRateLimit(socket.id, 'spear', 4, 1000)) return;
      const room = roomManager.getRoomForSocket(socket.id);
      const player = room?.players.get(socket.id);
      if (!room || !player) return;
      io.to(room.code).emit(SOCKET_EVENTS.SPEAR_THROW, {
        ownerId: socket.id,
        x: player.x,
        y: player.y + 1.4,
        z: player.z,
        yaw: Number(payload.yaw) || player.rotY,
        pitch: Number(payload.pitch) || 0,
      });
    });

    socket.on(SOCKET_EVENTS.PING_MARKER, (marker) => {
      const room = roomManager.getRoomForSocket(socket.id);
      const player = room?.players.get(socket.id);
      if (!room || !player || !marker) return;
      const entry = {
        id: `${socket.id}_${Date.now()}`,
        playerName: player.name,
        color: player.color,
        x: Number(marker.x) || 0,
        y: Number(marker.y) || 0,
        z: Number(marker.z) || 0,
        createdAt: Date.now(),
      };
      room.pingMarkers.push(entry);
      io.to(room.code).emit(SOCKET_EVENTS.PING_MARKER, entry);
    });

    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, ({ text } = {}) => {
      if (!roomManager.checkRateLimit(socket.id, 'chat', 5, 5000)) return;
      const room = roomManager.getRoomForSocket(socket.id);
      const player = room?.players.get(socket.id);
      if (!room || !player) return;
      const clean = String(text || '').trim().slice(0, 140);
      if (!clean) return;
      io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        name: player.name,
        color: player.color,
        text: clean,
      });
    });

    // WebRTC peer-to-peer signaling relay for optional P2P fallback
    socket.on(SOCKET_EVENTS.WEBRTC_SIGNAL, ({ targetId, signal } = {}) => {
      if (!targetId || !signal) return;
      io.to(targetId).emit(SOCKET_EVENTS.WEBRTC_SIGNAL, {
        fromId: socket.id,
        signal,
      });
    });

    socket.on('disconnect', () => {
      const info = roomManager.handleDisconnect(socket.id, (room, expiredPlayer) => {
        io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
          system: true,
          text: `${expiredPlayer.name} timed out.`,
        });
        io.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(room));
      });

      if (info) {
        const { room, player, migratedHostId } = info;
        if (migratedHostId) {
          const newHost = room.players.get(migratedHostId);
          io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
            system: true,
            text: `${newHost?.name || 'A survivor'} is now the room host.`,
          });
        } else {
          io.to(room.code).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
            system: true,
            text: `${player.name} disconnected (30s reconnect window).`,
          });
        }
        io.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, roomManager.serializeRoom(room));
      }
    });
  });

  // 30Hz authoritative physics simulation + 20Hz quantized snapshot broadcast
  const SIM_MS = 1000 / 30;
  const SNAPSHOT_MS = 50;
  const simTimer = setInterval(() => {
    roomManager.stepAllRooms(SIM_MS / 1000);
  }, SIM_MS);

  const tickTimer = setInterval(() => {
    const serverTime = Date.now();
    for (const room of roomManager.rooms.values()) {
      if (room.players.size === 0) continue;
      const playersSnap = Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        vx: Math.round(p.phys.vx * 100) / 100,
        vy: Math.round(p.phys.vy * 100) / 100,
        vz: Math.round(p.phys.vz * 100) / 100,
        rotY: Math.round(p.rotY * 1000) / 1000,
        anim: p.anim,
        ackSeq: p.lastAckSeq,
        vehicleId: p.vehicleId,
        seat: p.seat,
        hp: Math.round(p.hp),
        alive: p.alive,
      }));
      const vehiclesSnap = Array.from(room.vehicles.values()).map((v) => roomManager.serializeVehicle(v));
      const mobsSnap = room.wildlife.serializeMobs();
      io.to(room.code).emit(SOCKET_EVENTS.WORLD_TICK, {
        t: serverTime,
        worldTime: Math.round(room.worldTime * 1000) / 1000,
        weather: room.weather,
        players: playersSnap,
        vehicles: vehiclesSnap,
        mobs: mobsSnap,
      });
    }
  }, SNAPSHOT_MS);

  server.on('close', () => {
    clearInterval(simTimer);
    clearInterval(tickTimer);
    roomManager.cleanup();
  });

  return { app, server, io, roomManager };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const { server } = createWildForestApp();
  const host = IS_LAN_MODE ? '0.0.0.0' : '0.0.0.0';
  server.listen(PORT, host, () => {
    console.log(`\nWild Forest server listening on port ${PORT}`);
    console.log(`Local: http://localhost:${PORT}`);
    if (IS_LAN_MODE) {
      const ips = getLocalLanAddresses();
      console.log('\nLAN / Wi-Fi Mode Active — Share one of these addresses with friends on the same Wi-Fi:');
      for (const ip of ips) {
        console.log(`  -> http://${ip}:${PORT}`);
      }
    }
  });
}

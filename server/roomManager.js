import crypto from 'node:crypto';
import {
  GAME_MODES,
  ISLAND_RADIUS,
  MAX_ROOM_PLAYERS,
  VEHICLE_SPECS,
  WEATHER_TYPES,
} from '../shared/protocol.js';
import { getTerrainHeight } from '../shared/worldMath.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_MS = 30000;
const MAX_WALK_SPEED = 14; // generous ceiling for sprint + slope + latency jitter

function generateRoomCode(existingRooms) {
  for (let i = 0; i < 64; i++) {
    let code = '';
    for (let j = 0; j < 5; j++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

function sanitizeName(name) {
  const clean = String(name || 'Survivor').trim().slice(0, 18);
  return clean || 'Survivor';
}

function sanitizeColor(color) {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#38bdf8';
}

function clampToWorld(val) {
  const limit = ISLAND_RADIUS + 40;
  return Math.max(-limit, Math.min(limit, Number(val) || 0));
}

function createStarterVehicles(seed) {
  const bikeX = 6;
  const bikeZ = 6;
  const cycleX = -6;
  const cycleZ = 5;
  const boatX = 35;
  const boatZ = -18; // Inside the inland lake, connected to the river

  return new Map([
    [
      'veh_motorbike_1',
      {
        id: 'veh_motorbike_1',
        type: 'motorbike',
        x: bikeX,
        y: getTerrainHeight(seed, bikeX, bikeZ),
        z: bikeZ,
        rotY: 0,
        fuel: 100,
        hp: 100,
        driverId: null,
        passengerId: null,
      },
    ],
    [
      'veh_bicycle_1',
      {
        id: 'veh_bicycle_1',
        type: 'bicycle',
        x: cycleX,
        y: getTerrainHeight(seed, cycleX, cycleZ),
        z: cycleZ,
        rotY: 0.4,
        fuel: 100,
        hp: 100,
        driverId: null,
        passengerId: null,
      },
    ],
    [
      'veh_boat_1',
      {
        id: 'veh_boat_1',
        type: 'boat',
        x: boatX,
        y: 0.1,
        z: boatZ,
        rotY: Math.PI,
        fuel: 100,
        hp: 100,
        driverId: null,
        passengerId: null,
      },
    ],
  ]);
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.socketToRoom = new Map();
  }

  createRoom({ socketId, playerName, playerColor, options = {} }) {
    const code = generateRoomCode(this.rooms);
    const modeId = GAME_MODES[options.mode] ? options.mode : 'survival';
    const modeDefaults = GAME_MODES[modeId];
    const seed = Number.isFinite(Number(options.seed))
      ? Number(options.seed)
      : Math.floor(100000 + Math.random() * 900000);

    const room = {
      code,
      password: options.password ? String(options.password).slice(0, 32) : '',
      seed,
      hostId: socketId,
      mode: modeId,
      settings: {
        pvp: Boolean(options.pvp),
        friendlyFire: Boolean(options.friendlyFire),
        difficulty: ['easy', 'normal', 'hard'].includes(options.difficulty) ? options.difficulty : 'normal',
        dayLengthSeconds: Number(options.dayLengthSeconds) || modeDefaults.dayLengthSeconds,
        enemiesEnabled: options.enemiesEnabled ?? modeDefaults.enemiesEnabled,
        hungerEnabled: options.hungerEnabled ?? modeDefaults.hungerEnabled,
        thirstEnabled: options.thirstEnabled ?? modeDefaults.thirstEnabled,
        temperatureEnabled: options.temperatureEnabled ?? modeDefaults.temperatureEnabled,
        loseItemsOnDeath: Boolean(options.loseItemsOnDeath),
      },
      worldTime: 75, // Start in morning light
      weather: 'clear',
      nextWeatherChangeAt: Date.now() + 90000,
      players: new Map(),
      disconnectedPlayers: new Map(),
      vehicles: createStarterVehicles(seed),
      structures: Array.isArray(options.savedStructures) ? options.savedStructures : [],
      depletedResources: new Set(Array.isArray(options.depletedResources) ? options.depletedResources : []),
      pingMarkers: [],
      nextStructureId: 1,
    };

    const player = this.createPlayer(socketId, playerName, playerColor, seed);
    room.players.set(socketId, player);
    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, code);

    return { room, player };
  }

  joinRoom({ socketId, code, password = '', playerName, playerColor }) {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) return { error: `Room "${cleanCode}" not found.` };
    if (room.password && room.password !== String(password)) {
      return { error: 'Incorrect room password.' };
    }
    if (room.players.size >= MAX_ROOM_PLAYERS) {
      return { error: `Room is full (max ${MAX_ROOM_PLAYERS} players).` };
    }

    const player = this.createPlayer(socketId, playerName, playerColor, room.seed);
    room.players.set(socketId, player);
    this.socketToRoom.set(socketId, cleanCode);

    return { room, player };
  }

  reconnectPlayer({ socketId, code, reconnectToken }) {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) return { error: 'Room no longer exists.' };

    const saved = room.disconnectedPlayers.get(reconnectToken);
    if (!saved) return { error: 'Reconnect session expired.' };

    clearTimeout(saved.expireTimer);
    room.disconnectedPlayers.delete(reconnectToken);

    const player = saved.player;
    player.id = socketId;
    player.lastMovedAt = Date.now();
    room.players.set(socketId, player);
    this.socketToRoom.set(socketId, cleanCode);

    return { room, player };
  }

  createPlayer(socketId, name, color, seed) {
    const spawnAngle = Math.random() * Math.PI * 2;
    const x = Math.cos(spawnAngle) * 3.5;
    const z = Math.sin(spawnAngle) * 3.5;
    return {
      id: socketId,
      reconnectToken: crypto.randomUUID(),
      name: sanitizeName(name),
      color: sanitizeColor(color),
      x,
      y: getTerrainHeight(seed, x, z),
      z,
      rotY: 0,
      anim: 'idle',
      vehicleId: null,
      seat: null,
      hp: 100,
      hunger: 100,
      thirst: 100,
      stamina: 100,
      temperature: 37.0,
      alive: true,
      lastMovedAt: Date.now(),
    };
  }

  getRoomForSocket(socketId) {
    const code = this.socketToRoom.get(socketId);
    return code ? this.rooms.get(code) || null : null;
  }

  validateAndApplyPlayerState(socketId, payload = {}) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player) return null;

    const now = Date.now();
    const dt = Math.max(0.016, Math.min(0.5, (now - player.lastMovedAt) / 1000));
    player.lastMovedAt = now;

    const nextX = clampToWorld(payload.x);
    const nextZ = clampToWorld(payload.z);
    const nextY = Number(payload.y) || getTerrainHeight(room.seed, nextX, nextZ);

    // Server-authoritative speed cap check (scales with vehicle max speed if driving)
    let maxAllowedSpeed = MAX_WALK_SPEED;
    if (player.vehicleId && player.seat === 'driver') {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        const spec = VEHICLE_SPECS[veh.type];
        maxAllowedSpeed = (spec?.boostSpeed || 30) * 1.35;
      }
    }

    const distMoved = Math.hypot(nextX - player.x, nextZ - player.z);
    const maxStepDist = maxAllowedSpeed * dt + 2.5; // +2.5m tolerance for bursty packets
    if (distMoved <= maxStepDist) {
      player.x = nextX;
      player.y = nextY;
      player.z = nextZ;
    }

    player.rotY = Number(payload.rotY) || 0;
    player.anim = typeof payload.anim === 'string' ? payload.anim.slice(0, 16) : 'idle';

    // Sync vehicle transform when player is the driver
    if (player.vehicleId && player.seat === 'driver') {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        veh.x = player.x;
        veh.y = player.y;
        veh.z = player.z;
        veh.rotY = player.rotY;
        if (typeof payload.vehicleFuel === 'number') {
          veh.fuel = Math.max(0, Math.min(100, payload.vehicleFuel));
        }
        // Keep passenger synced with boat
        if (veh.passengerId) {
          const passenger = room.players.get(veh.passengerId);
          if (passenger) {
            passenger.x = veh.x;
            passenger.y = veh.y;
            passenger.z = veh.z;
            passenger.rotY = veh.rotY;
          }
        }
      }
    }

    return room;
  }

  handleVehicleInteract(socketId, vehicleId) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player) return null;

    // Exit current vehicle
    if (player.vehicleId) {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        if (veh.driverId === socketId) veh.driverId = null;
        if (veh.passengerId === socketId) veh.passengerId = null;
      }
      player.vehicleId = null;
      player.seat = null;
      return { room, action: 'exit' };
    }

    // Enter target vehicle
    const veh = room.vehicles.get(vehicleId);
    if (!veh) return null;
    if (Math.hypot(veh.x - player.x, veh.z - player.z) > 6.5) return null;

    const spec = VEHICLE_SPECS[veh.type];
    if (!veh.driverId) {
      veh.driverId = socketId;
      player.vehicleId = veh.id;
      player.seat = 'driver';
      return { room, action: 'enter', seat: 'driver', vehicle: veh };
    }
    if (spec.seats > 1 && !veh.passengerId) {
      veh.passengerId = socketId;
      player.vehicleId = veh.id;
      player.seat = 'passenger';
      return { room, action: 'enter', seat: 'passenger', vehicle: veh };
    }
    return null;
  }

  handleDisconnect(socketId, onExpire) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    this.socketToRoom.delete(socketId);
    room.players.delete(socketId);

    if (!player) return null;

    // Vacate any vehicle seat
    if (player.vehicleId) {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        if (veh.driverId === socketId) veh.driverId = null;
        if (veh.passengerId === socketId) veh.passengerId = null;
      }
      player.vehicleId = null;
      player.seat = null;
    }

    // Host migration if the host disconnected
    let migratedHostId = null;
    if (room.hostId === socketId && room.players.size > 0) {
      room.hostId = room.players.keys().next().value;
      migratedHostId = room.hostId;
    }

    // Keep player slot briefly for reconnects
    const expireTimer = setTimeout(() => {
      room.disconnectedPlayers.delete(player.reconnectToken);
      if (room.players.size === 0 && room.disconnectedPlayers.size === 0) {
        this.rooms.delete(room.code);
      }
      onExpire?.(room, player);
    }, RECONNECT_GRACE_MS);

    room.disconnectedPlayers.set(player.reconnectToken, { player, expireTimer });

    return { room, player, migratedHostId };
  }

  stepAllRooms(dtSeconds) {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) continue;

      const dayLen = Math.max(60, room.settings.dayLengthSeconds || 300);
      room.worldTime = (room.worldTime + (dtSeconds / dayLen) * 24) % 24;

      if (now >= room.nextWeatherChangeAt) {
        room.weather = WEATHER_TYPES[Math.floor(Math.random() * WEATHER_TYPES.length)];
        room.nextWeatherChangeAt = now + 75000 + Math.random() * 60000;
      }

      // Expire old quick-ping markers (> 8s)
      room.pingMarkers = room.pingMarkers.filter((m) => now - m.createdAt < 8000);
    }
  }

  serializeRoom(room) {
    return {
      code: room.code,
      hasPassword: Boolean(room.password),
      seed: room.seed,
      hostId: room.hostId,
      mode: room.mode,
      settings: room.settings,
      worldTime: Number(room.worldTime.toFixed(3)),
      weather: room.weather,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        rotY: Number(p.rotY.toFixed(3)),
        anim: p.anim,
        vehicleId: p.vehicleId,
        seat: p.seat,
        hp: p.hp,
        alive: p.alive,
      })),
      vehicles: Array.from(room.vehicles.values()),
      structures: room.structures,
      depletedResources: Array.from(room.depletedResources),
      pingMarkers: room.pingMarkers,
    };
  }
}

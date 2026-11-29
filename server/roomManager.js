import crypto from 'node:crypto';
import {
  GAME_MODES,
  ISLAND_RADIUS,
  MAX_ROOM_PLAYERS,
  MAX_STRUCTURES_PER_ROOM,
  VEHICLE_SPECS,
  WEATHER_TYPES,
} from '../shared/protocol.js';
import { getTerrainHeight, getWorldFeatures } from '../shared/worldMath.js';
import {
  FIXED_DT,
  createPhysicsWorld,
  createPlayerPhysicsState,
  createVehiclePhysicsState,
  stepBoatPhysics,
  stepLandVehiclePhysics,
  stepPlayerPhysics,
} from '../shared/physics.js';
import { WildlifeSim } from '../shared/wildlifeSim.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_MS = 30000;
const SIM_DT = 1 / 30; // 30Hz authoritative server step (2x 60Hz substeps)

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

function quantize(n, factor = 100) {
  return Math.round((Number(n) || 0) * factor) / factor;
}

function createStarterVehicles(seed, savedVehicles = null) {
  const f = getWorldFeatures(seed);
  const baseList = Array.isArray(savedVehicles) && savedVehicles.length > 0
    ? savedVehicles
    : [
        { id: 'veh_motorbike_1', type: 'motorbike', x: f.bikeSpawn.x, y: getTerrainHeight(seed, f.bikeSpawn.x, f.bikeSpawn.z), z: f.bikeSpawn.z, rotY: 0, fuel: 100, hp: 100 },
        { id: 'veh_bicycle_1', type: 'bicycle', x: f.cycleSpawn.x, y: getTerrainHeight(seed, f.cycleSpawn.x, f.cycleSpawn.z), z: f.cycleSpawn.z, rotY: 0.4, fuel: 100, hp: 100 },
        { id: 'veh_boat_1', type: 'boat', x: f.boatSpawn.x, y: 0.1, z: f.boatSpawn.z, rotY: Math.PI, fuel: 100, hp: 100 },
      ];

  return new Map(
    baseList.map((v) => [
      v.id,
      {
        ...v,
        phys: createVehiclePhysicsState(v),
        driverId: null,
        passengerId: null,
      },
    ])
  );
}

function createStarterStructures(seed, savedStructures = null) {
  if (Array.isArray(savedStructures) && savedStructures.length > 0) {
    return savedStructures.slice(0, MAX_STRUCTURES_PER_ROOM).map((s) => ({ ...s }));
  }
  return [
    {
      id: 'str_1',
      type: 'campfire',
      x: 0,
      y: getTerrainHeight(seed, 0, -4),
      z: -4,
      rotY: 0,
      ownerId: 'world',
    },
  ];
}

function computeNextStructureId(structures) {
  let maxId = 0;
  for (const s of structures) {
    const match = /^str_(\d+)$/.exec(String(s.id || ''));
    if (match) maxId = Math.max(maxId, Number(match[1]));
  }
  return maxId + 1;
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.socketToRoom = new Map();
    this.rateLimits = new Map(); // socketId -> Map<bucket, number[]>
  }

  checkRateLimit(socketId, bucket, maxCount, windowMs) {
    const now = Date.now();
    let buckets = this.rateLimits.get(socketId);
    if (!buckets) {
      buckets = new Map();
      this.rateLimits.set(socketId, buckets);
    }
    let stamps = buckets.get(bucket) || [];
    stamps = stamps.filter((t) => now - t < windowMs);
    if (stamps.length >= maxCount) return false;
    stamps.push(now);
    buckets.set(bucket, stamps);
    return true;
  }

  createRoom({ socketId, playerName, playerColor, options = {} }) {
    const code = generateRoomCode(this.rooms);
    const modeId = GAME_MODES[options.mode] ? options.mode : 'survival';
    const modeDefaults = GAME_MODES[modeId];
    const seed = Number.isFinite(Number(options.seed))
      ? Number(options.seed)
      : Math.floor(100000 + Math.random() * 900000);

    const worldSim = createPhysicsWorld(seed);
    const structures = createStarterStructures(seed, options.savedStructures);
    for (const s of structures) worldSim.addStructureCollider(s);

    const initialWorldTime = Number.isFinite(Number(options.worldTime))
      ? ((Number(options.worldTime) % 24) + 24) % 24
      : 7.5;

    const room = {
      code,
      password: options.password ? String(options.password).slice(0, 32) : '',
      seed,
      worldSim,
      wildlife: new WildlifeSim(seed, worldSim, {
        enemiesEnabled: options.enemiesEnabled ?? modeDefaults.enemiesEnabled,
        difficulty: ['easy', 'normal', 'hard'].includes(options.difficulty) ? options.difficulty : 'normal',
      }),
      simTimeSec: 0,
      hostId: socketId,
      mode: modeId,
      settings: {
        pvp: Boolean(options.pvp),
        difficulty: ['easy', 'normal', 'hard'].includes(options.difficulty) ? options.difficulty : 'normal',
        dayLengthSeconds: Math.max(60, Number(options.dayLengthSeconds) || modeDefaults.dayLengthSeconds),
        enemiesEnabled: options.enemiesEnabled ?? modeDefaults.enemiesEnabled,
        hungerEnabled: options.hungerEnabled ?? modeDefaults.hungerEnabled,
        thirstEnabled: options.thirstEnabled ?? modeDefaults.thirstEnabled,
        temperatureEnabled: options.temperatureEnabled ?? modeDefaults.temperatureEnabled,
        staminaEnabled: options.staminaEnabled ?? true,
        loseItemsOnDeath: Boolean(options.loseItemsOnDeath),
      },
      worldTime: initialWorldTime,
      weather: 'clear',
      nextWeatherChangeAt: Date.now() + 90000,
      players: new Map(),
      disconnectedPlayers: new Map(),
      vehicles: createStarterVehicles(seed, options.savedVehicles),
      structures,
      depletedResources: new Set(Array.isArray(options.depletedResources) ? options.depletedResources.slice(0, 500) : []),
      pingMarkers: [],
      nextStructureId: computeNextStructureId(structures),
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
    room.players.set(socketId, player);
    this.socketToRoom.set(socketId, cleanCode);

    return { room, player };
  }

  createPlayer(socketId, name, color, seed) {
    const spawnAngle = Math.random() * Math.PI * 2;
    const x = Math.cos(spawnAngle) * 3.5;
    const z = Math.sin(spawnAngle) * 3.5;
    const phys = createPlayerPhysicsState(seed, x, z);
    return {
      id: socketId,
      reconnectToken: crypto.randomUUID(),
      name: sanitizeName(name),
      color: sanitizeColor(color),
      phys,
      x: phys.x,
      y: phys.y,
      z: phys.z,
      rotY: 0,
      anim: 'idle',
      lastAckSeq: 0,
      inputQueue: [],
      latestInput: { forward: 0, strafe: 0, sprint: false, jumpPressed: false, jumpHeld: false, yaw: 0, throttle: 0, steer: 0, boost: false, brake: false },
      history: [], // 200ms lag-compensation ring buffer
      vehicleId: null,
      seat: null,
      hp: 100,
      hunger: 100,
      thirst: 100,
      stamina: 100,
      temperature: 37.0,
      alive: true,
      pingMs: 0,
    };
  }

  getRoomForSocket(socketId) {
    const code = this.socketToRoom.get(socketId);
    return code ? this.rooms.get(code) || null : null;
  }

  queuePlayerInput(socketId, payload = {}) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player) return null;

    // Input-command schema validation & clamping
    const cmd = {
      seq: Math.max(0, Number(payload.seq) || 0),
      forward: Math.max(-1, Math.min(1, Number(payload.forward) || 0)),
      strafe: Math.max(-1, Math.min(1, Number(payload.strafe) || 0)),
      sprint: Boolean(payload.sprint),
      jumpPressed: Boolean(payload.jumpPressed),
      jumpHeld: Boolean(payload.jumpHeld),
      yaw: Number.isFinite(Number(payload.yaw)) ? Number(payload.yaw) : player.rotY,
      throttle: Math.max(-1, Math.min(1, Number(payload.throttle) || 0)),
      steer: Math.max(-1, Math.min(1, Number(payload.steer) || 0)),
      boost: Boolean(payload.boost),
      brake: Boolean(payload.brake),
    };

    if (cmd.seq > player.lastAckSeq) {
      player.lastAckSeq = cmd.seq;
    }
    player.latestInput = cmd;
    player.inputQueue.push(cmd);
    if (player.inputQueue.length > 16) player.inputQueue.shift();

    return room;
  }

  respawnPlayer(socketId) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player) return null;

    if (player.vehicleId) {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        if (veh.driverId === socketId) veh.driverId = null;
        if (veh.passengerId === socketId) veh.passengerId = null;
      }
      player.vehicleId = null;
      player.seat = null;
    }

    const y = room.worldSim.heightfield.sampleHeight(0, 0);
    player.phys.x = 0;
    player.phys.y = y;
    player.phys.z = 0;
    player.phys.vx = 0;
    player.phys.vy = 0;
    player.phys.vz = 0;
    player.x = 0;
    player.y = y;
    player.z = 0;
    player.hp = 100;
    player.hunger = 80;
    player.thirst = 80;
    player.stamina = 100;
    player.temperature = 37.0;
    player.alive = true;

    return { room, player };
  }

  /**
   * Lag-compensated melee/PvP hit check (~200ms rewind).
   */
  handleMeleeHit(socketId, { targetId, rewindMs = 100 } = {}) {
    const room = this.getRoomForSocket(socketId);
    if (!room || !room.settings.pvp) return null;
    const attacker = room.players.get(socketId);
    const victim = room.players.get(targetId);
    if (!attacker || !victim || !attacker.alive || !victim.alive) return null;

    const targetTime = Date.now() - Math.min(250, Math.max(0, Number(rewindMs) || 0));
    let vx = victim.x;
    let vz = victim.z;
    for (let i = victim.history.length - 1; i >= 0; i--) {
      if (victim.history[i].t <= targetTime) {
        vx = victim.history[i].x;
        vz = victim.history[i].z;
        break;
      }
    }

    if (Math.hypot(attacker.x - vx, attacker.z - vz) > 4.2) return null;
    victim.hp = Math.max(0, victim.hp - 18);
    if (victim.hp === 0) victim.alive = false;
    return { room, victim };
  }

  handleVehicleInteract(socketId, vehicleId) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player) return null;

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

    const veh = room.vehicles.get(vehicleId);
    if (!veh) return null;
    if (Math.hypot(veh.phys.x - player.x, veh.phys.z - player.z) > 6.5) return null;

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

  validateAndAddStructure(socketId, structure) {
    const room = this.getRoomForSocket(socketId);
    const player = room?.players.get(socketId);
    if (!room || !player || !structure) return null;
    if (room.structures.length >= MAX_STRUCTURES_PER_ROOM) return null;

    const sx = Math.round(Number(structure.x) / 3.6) * 3.6;
    const sz = Math.round(Number(structure.z) / 3.6) * 3.6;
    if (!Number.isFinite(sx) || !Number.isFinite(sz)) return null;
    if (Math.hypot(sx - player.x, sz - player.z) > 12) return null;

    const normal = room.worldSim.heightfield.sampleNormal(sx, sz);
    if (normal.y < 0.78) return null; // too steep for stable placement

    const validTypes = ['campfire', 'foundation', 'wall', 'roof', 'door', 'chest'];
    if (!validTypes.includes(structure.type)) return null;

    // Prevent overlapping same-type structure at same snapped cell
    for (const existing of room.structures) {
      if (existing.type === structure.type && Math.hypot(existing.x - sx, existing.z - sz) < 1.2) {
        return null;
      }
    }

    const item = {
      id: `str_${room.nextStructureId++}`,
      type: structure.type,
      x: quantize(sx),
      y: quantize(room.worldSim.heightfield.sampleHeight(sx, sz)),
      z: quantize(sz),
      rotY: quantize(structure.rotY, 1000),
      items: structure.type === 'chest' ? { wood: 0, stone: 0 } : undefined,
      ownerId: socketId,
    };
    room.structures.push(item);
    room.worldSim.addStructureCollider(item);
    return { room, item };
  }

  hitResourceNode(socketId, resId) {
    const room = this.getRoomForSocket(socketId);
    const player = room?.players.get(socketId);
    if (!room || !player || !resId) return null;
    if (room.depletedResources.has(resId)) return null;

    const col = room.worldSim.spatial.byId.get(resId)?.col;
    if (!col || Math.hypot(col.x - player.x, col.z - player.z) > 6.5) return null;

    room.depletedResources.add(resId);
    room.worldSim.spatial.remove(resId);
    return { room, id: resId, depleted: true };
  }

  handleDisconnect(socketId, onExpire) {
    this.rateLimits.delete(socketId);
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    this.socketToRoom.delete(socketId);
    room.players.delete(socketId);

    if (!player) return null;

    if (player.vehicleId) {
      const veh = room.vehicles.get(player.vehicleId);
      if (veh) {
        if (veh.driverId === socketId) veh.driverId = null;
        if (veh.passengerId === socketId) veh.passengerId = null;
      }
      player.vehicleId = null;
      player.seat = null;
    }

    let migratedHostId = null;
    if (room.hostId === socketId && room.players.size > 0) {
      room.hostId = room.players.keys().next().value;
      migratedHostId = room.hostId;
    }

    const expireTimer = setTimeout(() => {
      room.disconnectedPlayers.delete(player.reconnectToken);
      if (room.players.size === 0 && room.disconnectedPlayers.size === 0) {
        this.rooms.delete(room.code);
      }
      onExpire?.(room, player);
    }, RECONNECT_GRACE_MS);
    expireTimer.unref?.();

    room.disconnectedPlayers.set(player.reconnectToken, { player, expireTimer });

    return { room, player, migratedHostId };
  }

  cleanup() {
    for (const room of this.rooms.values()) {
      for (const saved of room.disconnectedPlayers.values()) {
        clearTimeout(saved.expireTimer);
      }
      room.disconnectedPlayers.clear();
    }
    this.rooms.clear();
    this.socketToRoom.clear();
    this.rateLimits.clear();
  }

  stepAllRooms(dtSeconds = SIM_DT) {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) continue;

      room.simTimeSec += dtSeconds;
      const dayLen = Math.max(60, room.settings.dayLengthSeconds || 300);
      room.worldTime = (room.worldTime + (dtSeconds / dayLen) * 24) % 24;

      if (now >= room.nextWeatherChangeAt) {
        room.weather = WEATHER_TYPES[Math.floor(Math.random() * WEATHER_TYPES.length)];
        room.nextWeatherChangeAt = now + 75000 + Math.random() * 60000;
      }

      // Step authoritative player & vehicle physics (2 x 60Hz substeps per 30Hz tick)
      for (const p of room.players.values()) {
        if (!p.alive) continue;
        const cmd = p.inputQueue.shift() || p.latestInput;

        if (p.vehicleId && p.seat === 'driver') {
          const veh = room.vehicles.get(p.vehicleId);
          if (veh) {
            for (let s = 0; s < 2; s++) {
              if (veh.type === 'boat') {
                stepBoatPhysics(veh.phys, cmd, room.worldSim, room.simTimeSec, room.weather, FIXED_DT);
              } else {
                stepLandVehiclePhysics(veh.phys, { ...cmd, stamina: p.stamina }, room.worldSim, room.weather, FIXED_DT);
              }
            }
            veh.x = veh.phys.x;
            veh.y = veh.phys.y;
            veh.z = veh.phys.z;
            veh.rotY = veh.phys.rotY;
            veh.fuel = veh.phys.fuel;
            veh.hp = veh.phys.hp;

            p.x = veh.x;
            p.y = veh.y + (veh.type === 'boat' ? 0.72 : 0.92);
            p.z = veh.z;
            p.rotY = veh.rotY;
            p.anim = 'drive';
          }
        } else if (p.vehicleId) {
          p.anim = 'drive';
        } else if (!p.vehicleId) {
          const canSprint = !room.settings.staminaEnabled || p.stamina > 2;
          for (let s = 0; s < 2; s++) {
            stepPlayerPhysics(p.phys, { ...cmd, canSprint }, room.worldSim, FIXED_DT);
          }
          p.x = p.phys.x;
          p.y = p.phys.y;
          p.z = p.phys.z;
          p.rotY = Number.isFinite(cmd.bodyYaw) ? cmd.bodyYaw : cmd.yaw;
          p.anim = p.phys.anim;

          if (room.settings.staminaEnabled) {
            if (p.anim === 'sprint' || p.phys.inWater) p.stamina = Math.max(0, p.stamina - 10 * dtSeconds);
            else p.stamina = Math.min(100, p.stamina + 14 * dtSeconds);
          }
        }

        p.history.push({ t: now, x: p.x, z: p.z });
        if (p.history.length > 15) p.history.shift();
      }

      // Sync boat passenger position
      for (const veh of room.vehicles.values()) {
        if (veh.passengerId) {
          const pass = room.players.get(veh.passengerId);
          if (pass) {
            pass.x = veh.x;
            pass.y = veh.y + 0.72;
            pass.z = veh.z;
            pass.rotY = veh.rotY;
          }
        }
      }

      room.pingMarkers = room.pingMarkers.filter((m) => now - m.createdAt < 8000);
      room.wildlife.step(dtSeconds, Array.from(room.players.values()), room.worldTime, (player, dmg) => {
        player.hp = Math.max(0, player.hp - dmg);
        if (player.hp <= 0) player.alive = false;
      });
    }
  }

  handleMobHit(socketId, mobId, damage) {
    const room = this.getRoomForSocket(socketId);
    if (!room) return null;
    const player = room.players.get(socketId);
    if (!player || !player.alive) return null;
    const mob = room.wildlife.mobs.find((m) => m.id === mobId);
    if (!mob || Math.hypot(mob.x - player.x, mob.z - player.z) > 6.5) return null;
    const clampedDmg = Math.max(1, Math.min(50, Number(damage) || 10));
    const res = room.wildlife.hitMob(mobId, clampedDmg);
    return res ? { room, res } : null;
  }

  handleChestInteract(socketId, { structureId, itemId, delta } = {}) {
    const room = this.getRoomForSocket(socketId);
    if (!room || !structureId || !itemId) return null;
    const player = room.players.get(socketId);
    if (!player) return null;
    const chest = room.structures.find((s) => s.id === structureId && s.type === 'chest');
    if (!chest || Math.hypot(chest.x - player.x, chest.z - player.z) > 5.5) return null;
    if (!chest.items) chest.items = {};
    const cur = chest.items[itemId] || 0;
    const step = delta > 0 ? 1 : -1;
    if (step < 0 && cur <= 0) return null;
    chest.items[itemId] = Math.max(0, Math.min(999, cur + step));
    return { room, chest };
  }

  serializeVehicle(v) {
    return {
      id: v.id,
      type: v.type,
      x: quantize(v.phys.x),
      y: quantize(v.phys.y),
      z: quantize(v.phys.z),
      rotY: quantize(v.phys.rotY, 1000),
      pitch: quantize(v.phys.pitch, 1000),
      roll: quantize(v.phys.roll, 1000),
      steerAngle: quantize(v.phys.steerAngle, 100),
      fuel: quantize(v.phys.fuel, 10),
      hp: Math.round(v.phys.hp),
      driverId: v.driverId,
      passengerId: v.passengerId,
    };
  }

  setPlayerPing(socketId, pingMs) {
    const room = this.getRoomForSocket(socketId);
    const p = room?.players.get(socketId);
    if (p && Number.isFinite(pingMs)) {
      p.pingMs = Math.max(0, Math.min(9999, Math.round(pingMs)));
    }
  }

  kickPlayer(hostSocketId, targetId) {
    const room = this.getRoomForSocket(hostSocketId);
    if (!room || room.hostId !== hostSocketId || !targetId || targetId === hostSocketId) return null;
    const target = room.players.get(targetId);
    if (!target) return null;
    room.players.delete(targetId);
    this.socketToRoom.delete(targetId);
    return { room, kickedPlayer: target };
  }

  updateRoomSettings(hostSocketId, patch = {}) {
    const room = this.getRoomForSocket(hostSocketId);
    if (!room || room.hostId !== hostSocketId) return null;
    if (typeof patch.pvp === 'boolean') room.settings.pvp = patch.pvp;
    return room;
  }

  serializeRoom(room) {
    return {
      code: room.code,
      hasPassword: Boolean(room.password),
      seed: room.seed,
      hostId: room.hostId,
      mode: room.mode,
      settings: room.settings,
      worldTime: quantize(room.worldTime, 1000),
      weather: room.weather,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        x: quantize(p.x),
        y: quantize(p.y),
        z: quantize(p.z),
        vx: quantize(p.phys.vx),
        vy: quantize(p.phys.vy),
        vz: quantize(p.phys.vz),
        rotY: quantize(p.rotY, 1000),
        anim: p.anim,
        ackSeq: p.lastAckSeq,
        vehicleId: p.vehicleId,
        seat: p.seat,
        hp: Math.round(p.hp),
        alive: p.alive,
        pingMs: Math.round(p.pingMs || 0),
      })),
      vehicles: Array.from(room.vehicles.values()).map((v) => this.serializeVehicle(v)),
      mobs: room.wildlife.serializeMobs(),
      structures: room.structures,
      depletedResources: Array.from(room.depletedResources),
      pingMarkers: room.pingMarkers,
    };
  }
}

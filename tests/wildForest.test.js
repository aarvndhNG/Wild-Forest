import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { getTerrainHeight, getBiomeAt, getWaveHeight, getWorldFeatures } from '../shared/worldMath.js';
import {
  FIXED_DT,
  createPhysicsWorld,
  createPlayerPhysicsState,
  createVehiclePhysicsState,
  stepBoatPhysics,
  stepLandVehiclePhysics,
  stepPlayerPhysics,
} from '../shared/physics.js';
import { SOCKET_EVENTS } from '../shared/protocol.js';
import { RoomManager } from '../server/roomManager.js';
import { createWildForestApp } from '../server/index.js';
import { migrateWorldSave, SAVE_SCHEMA_VERSION } from '../client/src/storage/WorldStorage.js';
import { NetPredictor, SnapshotBuffer } from '../client/src/network/NetClient.js';

test('worldMath terrain height is deterministic for same seed', () => {
  const h1 = getTerrainHeight(987654, 24.5, -18.2);
  const h2 = getTerrainHeight(987654, 24.5, -18.2);
  assert.equal(h1, h2);
  assert.equal(getBiomeAt(987654, 300, 300), 'water');
});

test('RoomManager enforces max 5 players, password, starter campfire, and structure id seeding', () => {
  const rm = new RoomManager();
  const { room } = rm.createRoom({
    socketId: 's1',
    playerName: 'Host',
    options: {
      password: 'secret',
      mode: 'escape',
      pvp: true,
      difficulty: 'hard',
      dayLengthSeconds: 180,
      hungerEnabled: false,
    },
  });

  // Fix #4: online room gets starter campfire even with no savedStructures
  assert.equal(room.structures.length, 1);
  assert.equal(room.structures[0].type, 'campfire');
  assert.equal(room.nextStructureId, 2);

  // Fix #5: room options are applied
  assert.equal(room.settings.pvp, true);
  assert.equal(room.settings.difficulty, 'hard');
  assert.equal(room.settings.dayLengthSeconds, 180);
  assert.equal(room.settings.hungerEnabled, false);
  assert.equal(room.worldTime, 7.5);

  const badJoin = rm.joinRoom({ socketId: 's2', code: room.code, password: 'wrong', playerName: 'P2' });
  assert.ok(badJoin.error);

  for (let i = 2; i <= 5; i++) {
    const okJoin = rm.joinRoom({ socketId: `s${i}`, code: room.code, password: 'secret', playerName: `P${i}` });
    assert.ok(!okJoin.error);
  }
  const fullJoin = rm.joinRoom({ socketId: 's6', code: room.code, password: 'secret', playerName: 'P6' });
  assert.ok(fullJoin.error);

  const disc = rm.handleDisconnect('s1');
  assert.equal(disc.migratedHostId, 's2');
  rm.cleanup();
});

test('RoomManager seeds nextStructureId from loaded saves and keeps vehicle transform separate from seat', () => {
  const rm = new RoomManager();
  const { room } = rm.createRoom({
    socketId: 's1',
    playerName: 'Host',
    options: {
      savedStructures: [
        { id: 'str_1', type: 'campfire', x: 0, y: 2, z: -4, rotY: 0 },
        { id: 'str_7', type: 'wall', x: 2, y: 2, z: -4, rotY: 0 },
      ],
    },
  });
  assert.equal(room.nextStructureId, 8);

  rm.handleVehicleInteract('s1', 'veh_motorbike_1');
  const res = rm.validateAndApplyPlayerState('s1', {
    x: 6.5,
    y: 3.1, // driver seat y
    z: 6.5,
    rotY: 0.5,
    vehicleState: { x: 6.5, y: 2.18, z: 6.5, rotY: 0.5, fuel: 95 },
  });
  assert.equal(res.corrected, null);
  const veh = room.vehicles.get('veh_motorbike_1');
  assert.equal(veh.y, 2.18);
  assert.equal(veh.fuel, 95);

  // Teleport rejected with correction, respawn resets server position
  const badMove = rm.validateAndApplyPlayerState('s1', { x: 150, y: 5, z: 150 });
  assert.ok(badMove.corrected);
  const respawned = rm.respawnPlayer('s1');
  assert.equal(respawned.player.x, 0);
  assert.equal(respawned.player.z, 0);
  rm.cleanup();
});

test('WorldStorage migrates v1 saves to v2 schema', () => {
  const v1 = { seed: 555111, mode: 'story', structures: [{ id: 'str_1', type: 'campfire' }] };
  const migrated = migrateWorldSave(v1);
  assert.equal(migrated.version, SAVE_SCHEMA_VERSION);
  assert.equal(migrated.migratedFrom, 1);
  assert.equal(migrated.worldTime, 7.5);
  assert.ok(migrated.inventory);
  assert.ok(migrated.vitals);
});

test('Stage 1 physics is deterministic, enforces colliders, and reaches buoyancy equilibrium', () => {
  const w1 = createPhysicsWorld(424242);
  const w2 = createPhysicsWorld(424242);
  const p1 = createPlayerPhysicsState(424242, 0, 0);
  const p2 = createPlayerPhysicsState(424242, 0, 0);

  for (let i = 0; i < 60; i++) {
    const inp = { forward: 1, strafe: 0.3, sprint: true, canSprint: true, jumpPressed: i === 5, jumpHeld: false, yaw: 0.4 };
    stepPlayerPhysics(p1, inp, w1, FIXED_DT);
    stepPlayerPhysics(p2, inp, w2, FIXED_DT);
  }
  assert.equal(p1.x, p2.x);
  assert.equal(p1.y, p2.y);
  assert.equal(p1.z, p2.z);

  // Spatial hash collider blocks walking through a placed wall
  w1.addStructureCollider({ id: 'str_wall_test', type: 'wall', x: 0, y: p1.y, z: 2, rotY: 0 });
  const hits = w1.spatial.query(0, 2, 2);
  assert.ok(hits.some((c) => c.id === 'str_wall_test'));

  // Buoyancy equilibrium in deep water (35, -18 is in the inland lake)
  const swimmer = createPlayerPhysicsState(424242, 35, -18);
  for (let i = 0; i < 180; i++) {
    stepPlayerPhysics(swimmer, { forward: 0, strafe: 0, yaw: 0 }, w1, FIXED_DT);
  }
  assert.equal(swimmer.inWater, true);
  assert.ok(swimmer.y > -1.3 && swimmer.y < 0.0);
});

test('Stage 2 vehicle physics: boat 4-point buoyancy, storm waves, and motorbike crash damage', () => {
  const world = createPhysicsWorld(424242);

  // Storm waves are larger than clear waves
  const clearW = Math.abs(getWaveHeight(10, 5, 1.0, 'clear'));
  const stormW = Math.abs(getWaveHeight(10, 5, 1.0, 'storm'));
  assert.ok(stormW >= clearW);

  // Boat reaches buoyancy equilibrium in the lake
  const boat = createVehiclePhysicsState({ id: 'b1', type: 'boat', x: 35, y: 1.5, z: -18, rotY: 0, fuel: 100, hp: 100 });
  for (let i = 0; i < 180; i++) {
    stepBoatPhysics(boat, { throttle: 0.5, steer: 0.2, boost: false }, world, i * FIXED_DT, 'clear', FIXED_DT);
  }
  assert.ok(boat.y > -0.6 && boat.y < 0.8);
  assert.ok(boat.fuel < 100);

  // Motorbike accelerates and takes crash damage if hitting a wall at high speed
  const bike = createVehiclePhysicsState({ id: 'm1', type: 'motorbike', x: 0, y: 2, z: 0, rotY: 0, fuel: 100, hp: 100 });
  world.addStructureCollider({ id: 'str_crash_wall', type: 'wall', x: 0, y: 2, z: 12, rotY: 0 });
  let maxCrash = 0;
  for (let i = 0; i < 120; i++) {
    stepLandVehiclePhysics(bike, { throttle: 1, steer: 0, boost: true, brake: false }, world, 'clear', FIXED_DT);
    if (bike.crashDamage > maxCrash) maxCrash = bike.crashDamage;
  }
  assert.ok(maxCrash > 0 || bike.hp < 100);
});

test('Stage 3 prediction/reconciliation under simulated lag & SnapshotBuffer interpolation', () => {
  const world = createPhysicsWorld(424242);
  const predictor = new NetPredictor();
  const clientPhys = createPlayerPhysicsState(424242, 0, 0);
  const serverPhys = createPlayerPhysicsState(424242, 0, 0);

  // Client sends 6 inputs ahead of server ack
  const cmds = [];
  for (let i = 0; i < 6; i++) {
    const inp = { forward: 1, strafe: 0, sprint: false, canSprint: true, jumpPressed: false, jumpHeld: false, yaw: 0 };
    const cmd = predictor.recordInput(inp);
    cmds.push(cmd);
    stepPlayerPhysics(clientPhys, inp, world, FIXED_DT);
  }

  // Server has only processed the first 3 inputs
  for (let i = 0; i < 3; i++) {
    stepPlayerPhysics(serverPhys, cmds[i], world, FIXED_DT);
  }

  const err = predictor.reconcile(
    { x: serverPhys.x, y: serverPhys.y, z: serverPhys.z, vx: serverPhys.vx, vy: serverPhys.vy, vz: serverPhys.vz, ackSeq: cmds[2].seq },
    clientPhys,
    world
  );
  assert.ok(err < 0.2);
  assert.equal(predictor.pendingInputs.length, 3);

  // SnapshotBuffer interpolates smoothly halfway between t=1000 and t=1100
  const sb = new SnapshotBuffer(100, 150);
  sb.push('p1', 1000, { x: 0, y: 2, z: 0, rotY: 0 });
  sb.push('p1', 1100, { x: 10, y: 2, z: 0, rotY: 1 });
  const sample = sb.sample('p1', 1150); // renderTime = 1050
  assert.equal(sample.x, 5);
});

test('Stage 4 seed-driven features, grid-snapped structures, and resource depletion', () => {
  const f1 = getWorldFeatures(111111);
  const f2 = getWorldFeatures(999999);
  assert.notEqual(f1.lakeX, f2.lakeX);
  assert.ok(getTerrainHeight(111111, f1.boatSpawn.x, f1.boatSpawn.z) < 0);

  const rm = new RoomManager();
  const { room } = rm.createRoom({ socketId: 's1', playerName: 'Builder' });
  const placed = rm.validateAndAddStructure('s1', { type: 'wall', x: 3.1, z: 3.9, rotY: 0 });
  assert.ok(placed);
  assert.equal(placed.item.x, 3.6);
  assert.equal(placed.item.z, 3.6);

  // Overlapping same-type structure at snapped cell is rejected
  const dup = rm.validateAndAddStructure('s1', { type: 'wall', x: 3.4, z: 3.7, rotY: 0 });
  assert.equal(dup, null);
  rm.cleanup();
});

test('Socket.IO server /health, room join, respawn correction, and ping marker flow', async () => {
  const { server } = createWildForestApp();
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);

    const c1 = ioc(url, { transports: ['websocket'] });
    await new Promise((resolve) => c1.once('connect', resolve));

    const joined1 = new Promise((resolve) => c1.once(SOCKET_EVENTS.ROOM_JOINED, resolve));
    c1.emit(SOCKET_EVENTS.CREATE_ROOM, { name: 'Alice', options: { mode: 'survival' } });
    const j1 = await joined1;
    assert.equal(j1.room.players.length, 1);
    assert.equal(j1.room.structures.length, 1);

    const c2 = ioc(url, { transports: ['websocket'] });
    await new Promise((resolve) => c2.once('connect', resolve));
    const joined2 = new Promise((resolve) => c2.once(SOCKET_EVENTS.ROOM_JOINED, resolve));
    c2.emit(SOCKET_EVENTS.JOIN_ROOM, { code: j1.room.code, name: 'Bob' });
    const j2 = await joined2;
    assert.equal(j2.room.players.length, 2);

    const markerPromise = new Promise((resolve) => c2.once(SOCKET_EVENTS.PING_MARKER, resolve));
    c1.emit(SOCKET_EVENTS.PING_MARKER, { x: 10, y: 2, z: -5 });
    const marker = await markerPromise;
    assert.equal(marker.x, 10);

    const correctionPromise = new Promise((resolve) => c1.once(SOCKET_EVENTS.PLAYER_CORRECTION, resolve));
    c1.emit(SOCKET_EVENTS.PLAYER_RESPAWN);
    const corr = await correctionPromise;
    assert.equal(corr.x, 0);
    assert.equal(corr.z, 0);

    c1.disconnect();
    c2.disconnect();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

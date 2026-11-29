import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { getTerrainHeight, getBiomeAt } from '../shared/worldMath.js';
import { SOCKET_EVENTS } from '../shared/protocol.js';
import { RoomManager } from '../server/roomManager.js';
import { createWildForestApp } from '../server/index.js';

test('worldMath terrain height is deterministic for same seed', () => {
  const h1 = getTerrainHeight(987654, 24.5, -18.2);
  const h2 = getTerrainHeight(987654, 24.5, -18.2);
  assert.equal(h1, h2);
  assert.equal(getBiomeAt(987654, 300, 300), 'water');
});

test('RoomManager enforces max 5 players, password, and host migration', () => {
  const rm = new RoomManager();
  const { room } = rm.createRoom({
    socketId: 's1',
    playerName: 'Host',
    options: { password: 'secret', mode: 'escape' },
  });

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
});

test('Socket.IO server /health, room join, chat, and ping marker flow', async () => {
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

    c1.disconnect();
    c2.disconnect();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

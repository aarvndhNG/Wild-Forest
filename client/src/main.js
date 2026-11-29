import * as THREE from 'three';
import { io } from 'socket.io-client';
import { ISLAND_RADIUS, SOCKET_EVENTS, VEHICLE_SPECS } from '../../shared/protocol.js';
import { getTerrainHeight } from '../../shared/worldMath.js';
import { WorldGenerator } from './world/WorldGenerator.js';
import { EnvironmentSystem } from './world/EnvironmentSystem.js';
import { PlayerAvatar } from './player/PlayerAvatar.js';
import { PlayerController } from './player/PlayerController.js';
import { VehicleSystem } from './vehicles/VehicleSystem.js';
import { SoundManager } from './audio/SoundManager.js';
import { SurvivalSystem, SURVIVAL_ITEMS, SURVIVAL_RECIPES } from './survival/SurvivalSystem.js';
import { WildlifeSystem } from './survival/WildlifeSystem.js';
import { BuildingSystem } from './survival/BuildingSystem.js';
import { loadSettings } from './ui/SettingsStore.js';
import { SettingsModal } from './ui/SettingsModal.js';
import { listSavedWorlds, saveWorldState, deleteSavedWorld, exportWorldJson } from './storage/WorldStorage.js';
import { GamepadAndTouch } from './input/GamepadAndTouch.js';

const canvas = document.getElementById('game-canvas');
const wakeupOverlay = document.getElementById('wakeup-overlay');
const titleOverlay = document.getElementById('title-overlay');
const titleError = document.getElementById('title-error');
const hud = document.getElementById('hud');
const hudRoom = document.getElementById('hud-room');
const hudClock = document.getElementById('hud-clock');
const hudWeather = document.getElementById('hud-weather');
const hudFps = document.getElementById('hud-fps');
const hudPing = document.getElementById('hud-ping');
const hudVehicle = document.getElementById('hud-vehicle');
const hudVehName = document.getElementById('hud-veh-name');
const hudVehSpeed = document.getElementById('hud-veh-speed');
const hudVehFuel = document.getElementById('hud-veh-fuel');
const interactPrompt = document.getElementById('interact-prompt');
const btnCamToggle = document.getElementById('btn-cam-toggle');
const hudObjective = document.getElementById('hud-objective');
const barHp = document.getElementById('bar-hp');
const barHunger = document.getElementById('bar-hunger');
const barThirst = document.getElementById('bar-thirst');
const barStamina = document.getElementById('bar-stamina');
const hudTemp = document.getElementById('hud-temp');
const hotbarEl = document.getElementById('hotbar');
const toastEl = document.getElementById('toast-msg');
const craftOverlay = document.getElementById('craft-overlay');
const craftListEl = document.getElementById('craft-list');
const craftBagSummary = document.getElementById('craft-bag-summary');
const endOverlay = document.getElementById('end-overlay');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
const chatLog = document.getElementById('chat-log');
const chatInput = document.getElementById('chat-input');
const crosshairEl = document.getElementById('crosshair');
const mobileControlsEl = document.getElementById('mobile-controls');
const savedWorldsListEl = document.getElementById('saved-worlds-list');

const userSettings = loadSettings();
const inputHelper = new GamepadAndTouch();
const pingBeacons = []; // { mesh, x, z, color, expiresAt }
let currentSeed = 123456;
let currentMode = 'survival';
let currentRoomCode = 'OFFLINE';

const isTouchDevice = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
if (isTouchDevice) mobileControlsEl.hidden = false;

function appendChat({ name, color, text, system }) {
  const div = document.createElement('div');
  if (system) {
    div.style.color = '#94a3b8';
    div.textContent = text;
  } else {
    div.innerHTML = `<strong style="color:${color || '#4ade80'}">${name}:</strong> `;
    div.appendChild(document.createTextNode(text));
  }
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function addPingBeacon(marker) {
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 18, 8),
    new THREE.MeshBasicMaterial({ color: marker.color || '#38bdf8', transparent: true, opacity: 0.75 })
  );
  beam.position.set(marker.x, (marker.y || 0) + 9, marker.z);
  scene.add(beam);
  pingBeacons.push({ mesh: beam, x: marker.x, z: marker.z, color: marker.color, expiresAt: performance.now() + 8000 });
}

function applyAllSettings(s) {
  applyQualityPreset(s.graphics.preset);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, s.graphics.preset === 'low' ? 1 : 1.5) * (s.graphics.renderScale || 1));
  renderer.shadowMap.enabled = Boolean(s.graphics.shadows);
  if (world) world.viewDistanceChunks = s.graphics.viewDistance || 3;
  sound.setVolumes({ master: s.audio.master, sfx: s.audio.effects });
  minimapCanvas.hidden = !s.ui.minimap;
  crosshairEl.hidden = !s.ui.crosshair;
  hudFps.parentElement.hidden = !s.network.showPerf;
  document.documentElement.style.filter = s.ui.colorblind === 'none' ? '' : 'contrast(1.08) saturate(0.85)';
}

const settingsModal = new SettingsModal(
  userSettings,
  applyAllSettings,
  () => {
    if (!survival || !buildings) return;
    const payload = {
      id: `world_${currentSeed}`,
      seed: currentSeed,
      mode: currentMode,
      inventory: survival.inventory,
      structures: Array.from(buildings.structures.values()).map(({ id, type, x, y, z, rotY }) => ({ id, type, x, y, z, rotY })),
    };
    saveWorldState(payload);
    exportWorldJson(payload);
    showToast('World saved & exported!');
  }
);

document.getElementById('btn-open-settings-title').addEventListener('click', () => settingsModal.open());
document.getElementById('btn-settings-toggle').addEventListener('click', () => settingsModal.open());

function renderSavedWorlds() {
  const list = listSavedWorlds();
  savedWorldsListEl.innerHTML = '';
  if (list.length === 0) {
    savedWorldsListEl.innerHTML = '<span class="muted" style="margin:0">No saved worlds yet.</span>';
    return;
  }
  for (const w of list) {
    const row = document.createElement('div');
    row.className = 'saved-world-row';
    row.innerHTML = `<span>Seed ${w.seed} (${w.mode})</span>`;
    const btns = document.createElement('div');
    btns.style.display = 'flex';
    btns.style.gap = '6px';
    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'btn-mini';
    loadBtn.textContent = 'Load';
    loadBtn.addEventListener('click', () => {
      const name = document.getElementById('input-name').value.trim() || 'Survivor';
      wakeServerAndConnect(() => {
        socket.emit(SOCKET_EVENTS.CREATE_ROOM, {
          name,
          options: { seed: w.seed, mode: w.mode, savedStructures: w.structures },
        });
      });
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-mini';
    delBtn.textContent = 'Del';
    delBtn.addEventListener('click', () => {
      deleteSavedWorld(w.id);
      renderSavedWorlds();
    });
    btns.append(loadBtn, delBtn);
    row.appendChild(btns);
    savedWorldsListEl.appendChild(row);
  }
}
renderSavedWorlds();

document.getElementById('btn-import-world').addEventListener('click', () => {
  document.getElementById('file-import-world').click();
});
document.getElementById('file-import-world').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.seed) {
      saveWorldState({ ...data, id: data.id || `world_${data.seed}` });
      renderSavedWorlds();
    }
  } catch {
    showToast('Invalid world JSON file');
  }
});

// --- Renderer & Scene ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 550);
const env = new EnvironmentSystem(scene);

let world = null;
let controller = null;
let localAvatar = null;
let vehicles = null;
let survival = null;
let wildlife = null;
let buildings = null;
const sound = new SoundManager();
const staminaRef = { value: 100 };
let toastTimer = null;
let localVehicleId = null;
let localSeat = null;
let socket = null;
let selfId = null;
let worldTime = 8.0;
let weather = 'clear';
let currentQuality = 'auto';
const remotePlayers = new Map(); // id -> { avatar, targetPos, currentPos, targetRotY }

function applyQualityPreset(preset) {
  let effective = preset;
  if (preset === 'auto') {
    const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    effective = isMobile ? 'low' : 'high';
  }
  currentQuality = effective;

  if (effective === 'low') {
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = false;
    if (world) world.viewDistanceChunks = 2;
  } else if (effective === 'medium') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.2));
    renderer.shadowMap.enabled = true;
    if (world) world.viewDistanceChunks = 2;
  } else {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, effective === 'ultra' ? 2 : 1.5));
    renderer.shadowMap.enabled = true;
    if (world) world.viewDistanceChunks = effective === 'ultra' ? 4 : 3;
  }
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2200);
}

function renderHotbar() {
  if (!survival) return;
  hotbarEl.innerHTML = '';
  survival.hotbar.forEach((itemId, idx) => {
    const item = SURVIVAL_ITEMS[itemId];
    const qty = survival.inventory[itemId] || 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hotbar-slot${survival.selectedSlot === idx ? ' active' : ''}`;
    btn.innerHTML = `<span>${item?.icon || '?'}</span><span class="slot-qty">${qty > 0 ? qty : ''}</span>`;
    btn.title = `${idx + 1}: ${item?.name || itemId}`;
    btn.addEventListener('click', () => {
      survival.selectedSlot = idx;
      renderHotbar();
    });
    hotbarEl.appendChild(btn);
  });
}

function renderCraftingMenu() {
  if (!survival || !buildings) return;
  const nearFire = buildings.isNearCampfire(controller.position);
  craftBagSummary.textContent =
    `Wood: ${survival.inventory.wood || 0} · Stone: ${survival.inventory.stone || 0} · Herbs: ${survival.inventory.plant || 0} · Meat: ${survival.inventory.raw_meat || 0} · Fish: ${survival.inventory.raw_fish || 0}`;

  craftListEl.innerHTML = '';
  for (const r of SURVIVAL_RECIPES) {
    const reqs = Object.entries(r.inputs).map(([k, v]) => `${v} ${k}`).join(', ');
    const card = document.createElement('div');
    card.className = 'craft-item';
    card.innerHTML = `<strong>${SURVIVAL_ITEMS[r.out]?.icon || ''} ${r.name}</strong><span class="muted" style="margin:0">${reqs}</span>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = r.needsFire && !nearFire ? 'Need Campfire' : 'Craft';
    btn.addEventListener('click', () => {
      const res = survival.craft(r.id, nearFire);
      showToast(res.ok ? `Crafted ${res.name}!` : res.reason);
      renderHotbar();
      renderCraftingMenu();
    });
    card.appendChild(btn);
    craftListEl.appendChild(card);
  }
}

function startWorld(seed, roomLabel, initialVehicles = null, roomData = null) {
  titleOverlay.hidden = true;
  wakeupOverlay.hidden = true;
  endOverlay.hidden = true;
  hud.hidden = false;
  hudRoom.textContent = roomLabel;

  const modeId = roomData?.mode || document.getElementById('select-mode').value || 'survival';
  const settings = roomData?.settings || userSettings.gameplay;
  currentSeed = seed;
  currentMode = modeId;
  currentRoomCode = roomLabel;

  world = new WorldGenerator(scene, seed);
  applyAllSettings(userSettings);

  controller = new PlayerController(camera, canvas, seed);
  localAvatar = new PlayerAvatar({ showNametag: false });
  scene.add(localAvatar.root);

  survival = new SurvivalSystem(modeId, settings);
  wildlife = new WildlifeSystem(scene, seed, settings.enemiesEnabled ?? true, settings.difficulty || 'normal');
  buildings = new BuildingSystem(scene);
  if (roomData?.structures) buildings.syncAll(roomData.structures);
  else {
    buildings.addStructure({ id: 'base_fire', type: 'campfire', x: 0, y: getTerrainHeight(seed, 0, -4), z: -4, rotY: 0 });
  }

  vehicles = new VehicleSystem(scene, seed);
  if (initialVehicles) {
    vehicles.syncFromRoom(initialVehicles, selfId);
  } else {
    vehicles.syncFromRoom([
      { id: 'veh_motorbike_1', type: 'motorbike', x: 6, y: getTerrainHeight(seed, 6, 6), z: 6, rotY: 0, fuel: 100, hp: 100, driverId: null, passengerId: null },
      { id: 'veh_bicycle_1', type: 'bicycle', x: -6, y: getTerrainHeight(seed, -6, 5), z: 5, rotY: 0.4, fuel: 100, hp: 100, driverId: null, passengerId: null },
      { id: 'veh_boat_1', type: 'boat', x: 35, y: 0.1, z: -18, rotY: Math.PI, fuel: 100, hp: 100, driverId: null, passengerId: null },
    ], 'local');
  }
  renderHotbar();
}

async function wakeServerAndConnect(actionFn) {
  titleError.hidden = true;
  wakeupOverlay.hidden = false;

  const customUrl = document.getElementById('input-server-url')?.value.trim() || userSettings.network.serverUrl || '';
  const baseUrl = customUrl ? customUrl.replace(/\/$/, '') : '';

  try {
    await fetch(`${baseUrl}/health`);
  } catch {
    // Proceed to socket connect which retries automatically
  }

  if (!socket) {
    socket = baseUrl ? io(baseUrl) : io();
    socket.on('connect', () => {
      actionFn();
    });
    socket.on(SOCKET_EVENTS.ROOM_JOINED, (data) => {
      selfId = data.selfId;
      worldTime = data.room.worldTime;
      weather = data.room.weather;
      startWorld(data.room.seed, data.room.code, data.room.vehicles, data.room);
    });
    socket.on(SOCKET_EVENTS.STRUCTURE_PLACE, (structure) => {
      buildings?.addStructure(structure);
    });
    socket.on(SOCKET_EVENTS.STRUCTURE_REMOVE, ({ id }) => {
      buildings?.removeStructure(id);
    });
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, (msg) => {
      appendChat(msg);
    });
    socket.on(SOCKET_EVENTS.PING_MARKER, (marker) => {
      addPingBeacon(marker);
    });
    socket.on(SOCKET_EVENTS.ROOM_STATE, (room) => {
      if (!vehicles) return;
      vehicles.syncFromRoom(room.vehicles, selfId);
      const me = room.players.find((p) => p.id === selfId);
      if (me) {
        localVehicleId = me.vehicleId;
        localSeat = me.seat;
      }
    });
    socket.on(SOCKET_EVENTS.ROOM_ERROR, ({ message }) => {
      wakeupOverlay.hidden = true;
      titleError.textContent = message;
      titleError.hidden = false;
    });
    socket.on(SOCKET_EVENTS.WORLD_TICK, (tick) => {
      worldTime = tick.worldTime;
      weather = tick.weather;
      if (vehicles && tick.vehicles) {
        vehicles.syncFromRoom(tick.vehicles, localSeat === 'driver' ? selfId : null);
      }
      for (const p of tick.players) {
        if (p.id === selfId) continue;
        let entry = remotePlayers.get(p.id);
        if (!entry) {
          const avatar = new PlayerAvatar({ name: p.name, color: p.color, showNametag: true });
          scene.add(avatar.root);
          entry = {
            avatar,
            currentPos: new THREE.Vector3(p.x, p.y, p.z),
            targetPos: new THREE.Vector3(p.x, p.y, p.z),
            targetRotY: p.rotY,
            anim: p.anim,
          };
          remotePlayers.set(p.id, entry);
        }
        entry.targetPos.set(p.x, p.y, p.z);
        entry.targetRotY = p.rotY;
        entry.anim = p.anim;
      }
    });
    socket.on(SOCKET_EVENTS.NET_PONG, (ts) => {
      hudPing.textContent = `${Math.round(performance.now() - ts)} ms`;
    });
    setInterval(() => {
      if (socket?.connected) socket.emit(SOCKET_EVENTS.NET_PING, performance.now());
    }, 2000);
  } else if (socket.connected) {
    actionFn();
  }
}

document.getElementById('btn-create').addEventListener('click', () => {
  const name = document.getElementById('input-name').value.trim() || 'Survivor';
  const mode = document.getElementById('select-mode').value;
  wakeServerAndConnect(() => {
    socket.emit(SOCKET_EVENTS.CREATE_ROOM, { name, options: { mode } });
  });
});

document.getElementById('btn-join').addEventListener('click', () => {
  const name = document.getElementById('input-name').value.trim() || 'Survivor';
  const code = document.getElementById('input-room-code').value.trim().toUpperCase();
  const password = document.getElementById('input-room-pass').value;
  wakeServerAndConnect(() => {
    socket.emit(SOCKET_EVENTS.JOIN_ROOM, { code, password, name });
  });
});

document.getElementById('btn-solo').addEventListener('click', () => {
  startWorld(Math.floor(100000 + Math.random() * 900000), 'OFFLINE');
});

btnCamToggle.addEventListener('click', () => {
  if (!controller) return;
  const m = controller.toggleCameraMode();
  btnCamToggle.textContent = `Cam: ${m === 'first' ? '1st' : '3rd'} (V)`;
});

document.getElementById('btn-craft-toggle').addEventListener('click', () => {
  if (!survival) return;
  craftOverlay.hidden = !craftOverlay.hidden;
  if (!craftOverlay.hidden) {
    document.exitPointerLock?.();
    renderCraftingMenu();
  }
});
document.getElementById('btn-craft-close').addEventListener('click', () => {
  craftOverlay.hidden = true;
});
document.getElementById('btn-respawn').addEventListener('click', () => {
  if (!survival || !controller) return;
  if (survival.respawn()) {
    controller.position.set(0, getTerrainHeight(controller.seed, 0, 0), 0);
    endOverlay.hidden = true;
    renderHotbar();
  }
});

function performGatherOrAttack() {
  if (!survival || !controller || !wildlife) return;
  const equipped = survival.getEquippedItem();
  const dmg = equipped === 'spear' ? 28 : equipped === 'axe' ? 18 : 10;
  const hitAnimal = wildlife.hitNearest(controller.position, dmg);
  if (hitAnimal) {
    sound.playHit('meat');
    if (hitAnimal.killed) {
      survival.hunts += 1;
      survival.addItem('raw_meat', 2);
      showToast(`Hunted ${hitAnimal.kind}! +2 Raw Meat`);
      renderHotbar();
    } else {
      showToast(`Hit ${hitAnimal.kind} (${hitAnimal.hp} HP left)`);
    }
    return;
  }

  if (buildings?.toggleNearestDoor(controller.position)) {
    showToast('Toggled Door');
    return;
  }

  if (survival.drinkNearWater(controller.position, controller.seed)) {
    showToast('Drank fresh water (+35 Thirst)');
    return;
  }

  // Gather nearby wood, stone, or plants/berries
  const roll = Math.random();
  if (roll < 0.45) {
    const qty = equipped === 'axe' ? 2 : 1;
    survival.addItem('wood', qty);
    sound.playHit('wood');
    showToast(`Gathered +${qty} Wood`);
  } else if (roll < 0.75) {
    const qty = equipped === 'pick' ? 2 : 1;
    survival.addItem('stone', qty);
    sound.playHit('rock');
    showToast(`Mined +${qty} Stone`);
  } else {
    survival.addItem('berry', 1);
    survival.addItem('plant', 1);
    sound.playHit('wood');
    showToast('Foraged +1 Berries & +1 Herbs');
  }
  renderHotbar();
}

chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.code === 'Enter' && chatInput.value.trim()) {
    const text = chatInput.value.trim();
    chatInput.value = '';
    if (socket?.connected) socket.emit(SOCKET_EVENTS.CHAT_MESSAGE, { text });
    else appendChat({ name: 'You', color: '#4ade80', text });
  }
});

function dropPingMarker() {
  if (!controller) return;
  const marker = { x: controller.position.x, y: controller.position.y, z: controller.position.z, color: '#38bdf8' };
  if (socket?.connected) socket.emit(SOCKET_EVENTS.PING_MARKER, marker);
  else addPingBeacon(marker);
  showToast('Pinged location!');
}

document.getElementById('btn-ping-marker').addEventListener('click', dropPingMarker);
document.getElementById('m-btn-gather')?.addEventListener('pointerdown', (e) => { e.preventDefault(); performGatherOrAttack(); });
document.getElementById('m-btn-jump')?.addEventListener('pointerdown', (e) => { e.preventDefault(); controller?.keys.add('Space'); });
document.getElementById('m-btn-jump')?.addEventListener('pointerup', () => controller?.keys.delete('Space'));
document.getElementById('m-btn-veh')?.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
});
document.getElementById('m-btn-use')?.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
});

window.addEventListener('keydown', (e) => {
  if (!controller || !vehicles || document.activeElement === chatInput) return;
  if (e.code === 'KeyG') dropPingMarker();
  if (e.code >= 'Digit1' && e.code <= 'Digit6' && survival) {
    survival.selectedSlot = Number(e.code.slice(5)) - 1;
    renderHotbar();
  }
  if (e.code === 'KeyC' && survival) {
    craftOverlay.hidden = !craftOverlay.hidden;
    if (!craftOverlay.hidden) {
      document.exitPointerLock?.();
      renderCraftingMenu();
    }
  }
  if (e.code === 'KeyE') {
    performGatherOrAttack();
  }
  if (e.code === 'KeyQ' && survival && buildings) {
    const activeVeh = localVehicleId ? vehicles.vehicles.get(localVehicleId) : null;
    const nearFire = buildings.isNearCampfire(controller.position);
    const res = survival.useSelected(controller.position, controller.seed, nearFire, activeVeh, (placeType) => {
      const px = controller.position.x - Math.sin(controller.yaw) * 3.2;
      const pz = controller.position.z - Math.cos(controller.yaw) * 3.2;
      const structure = {
        id: `local_${Date.now()}`,
        type: placeType,
        x: px,
        y: getTerrainHeight(controller.seed, px, pz),
        z: pz,
        rotY: controller.yaw,
      };
      buildings.addStructure(structure);
      if (socket?.connected) socket.emit(SOCKET_EVENTS.STRUCTURE_PLACE, structure);
    });
    if (res.msg) showToast(res.msg);
    renderHotbar();
  }
  if (e.code === 'KeyF') {
    sound.init();
    if (socket?.connected) {
      const targetId = localVehicleId || vehicles.findNearestVehicle(controller.position)?.id;
      if (targetId) socket.emit(SOCKET_EVENTS.VEHICLE_INTERACT, { vehicleId: targetId });
    } else {
      // Offline mode enter/exit
      if (localVehicleId) {
        const v = vehicles.vehicles.get(localVehicleId);
        if (v) v.driverId = null;
        localVehicleId = null;
        localSeat = null;
        vehicles.speed = 0;
      } else {
        const v = vehicles.findNearestVehicle(controller.position);
        if (v) {
          v.driverId = 'local';
          localVehicleId = v.id;
          localSeat = 'driver';
        }
      }
    }
  }
  if (e.code === 'KeyH' && localVehicleId) {
    const v = vehicles.vehicles.get(localVehicleId);
    if (v) sound.playHorn(v.type);
  }
});

// --- Main Loop ---
const timer = new THREE.Timer();
timer.connect(document);
let fpsFrames = 0;
let fpsTime = 0;
let lastNetSend = 0;

function drawMinimap() {
  if (!controller) return;
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  minimapCtx.clearRect(0, 0, w, h);

  // Island circle
  minimapCtx.fillStyle = 'rgba(34, 197, 94, 0.2)';
  minimapCtx.beginPath();
  minimapCtx.arc(w / 2, h / 2, (w * 0.42), 0, Math.PI * 2);
  minimapCtx.fill();

  const toMap = (wx, wz) => [
    w / 2 + (wx / (ISLAND_RADIUS * 1.25)) * (w / 2),
    h / 2 + (wz / (ISLAND_RADIUS * 1.25)) * (h / 2),
  ];

  // Vehicles
  if (vehicles) {
    minimapCtx.fillStyle = '#f59e0b';
    for (const v of vehicles.vehicles.values()) {
      const [mx, my] = toMap(v.mesh.position.x, v.mesh.position.z);
      minimapCtx.fillRect(mx - 2.5, my - 2.5, 5, 5);
    }
  }

  // Remote players
  minimapCtx.fillStyle = '#38bdf8';
  for (const r of remotePlayers.values()) {
    const [mx, my] = toMap(r.currentPos.x, r.currentPos.z);
    minimapCtx.beginPath();
    minimapCtx.arc(mx, my, 3.5, 0, Math.PI * 2);
    minimapCtx.fill();
  }

  // Local player
  const [px, py] = toMap(controller.position.x, controller.position.z);
  minimapCtx.fillStyle = '#ffffff';
  minimapCtx.beginPath();
  minimapCtx.arc(px, py, 4.5, 0, Math.PI * 2);
  minimapCtx.fill();
}

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
  const now = performance.now();

  fpsFrames += 1;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    hudFps.textContent = `${Math.round(fpsFrames / fpsTime)} FPS`;
    fpsFrames = 0;
    fpsTime = 0;
  }

  if (controller && world && localAvatar && vehicles) {
    // Remove expired ping beacons
    for (let i = pingBeacons.length - 1; i >= 0; i--) {
      if (now >= pingBeacons[i].expiresAt) {
        scene.remove(pingBeacons[i].mesh);
        pingBeacons.splice(i, 1);
      }
    }

    // Virtual joystick & gamepad directional injection
    const gp = inputHelper.pollGamepad(userSettings.controls.gamepadEnabled);
    if (inputHelper.joy.active) {
      controller.keys.delete('KeyW'); controller.keys.delete('KeyS');
      controller.keys.delete('KeyA'); controller.keys.delete('KeyD');
      if (inputHelper.joy.y < -0.25) controller.keys.add('KeyW');
      if (inputHelper.joy.y > 0.25) controller.keys.add('KeyS');
      if (inputHelper.joy.x < -0.25) controller.keys.add('KeyA');
      if (inputHelper.joy.x > 0.25) controller.keys.add('KeyD');
    } else if (gp) {
      if (gp.moveY < -0.2) controller.keys.add('KeyW'); else controller.keys.delete('KeyW');
      if (gp.moveY > 0.2) controller.keys.add('KeyS'); else controller.keys.delete('KeyS');
      if (gp.moveX < -0.2) controller.keys.add('KeyA'); else controller.keys.delete('KeyA');
      if (gp.moveX > 0.2) controller.keys.add('KeyD'); else controller.keys.delete('KeyD');
      if (gp.lookX !== 0) controller.yaw -= gp.lookX * 2.2 * dt;
      if (gp.lookY !== 0) controller.pitch = THREE.MathUtils.clamp(controller.pitch - gp.lookY * 1.6 * dt, -1.25, 0.85);
    }

    let activeVehicle = localVehicleId ? vehicles.vehicles.get(localVehicleId) : null;

    if (activeVehicle && localSeat === 'driver') {
      const driveInfo = vehicles.stepLocalDriving(dt, localVehicleId, controller.keys, weather, staminaRef);
      const seatPos = vehicles.getSeatWorldPosition(localVehicleId, 'driver');
      if (seatPos) controller.position.copy(seatPos);
      controller.yaw = activeVehicle.mesh.rotation.y;
      controller.updateVehicleCamera(activeVehicle.mesh, activeVehicle.type, driveInfo.speed, driveInfo.boosting, dt);

      const spec = VEHICLE_SPECS[activeVehicle.type];
      sound.updateEngine(activeVehicle.type, driveInfo.speed / spec.maxSpeed, true);
      hudVehicle.hidden = false;
      hudVehName.textContent = spec.label.toUpperCase();
      hudVehSpeed.textContent = `${Math.round(Math.abs(driveInfo.speed) * 3.6)} km/h`;
      hudVehFuel.textContent = spec.usesFuel ? `Fuel ${Math.round(activeVehicle.fuel)}%` : `Stamina ${Math.round(staminaRef.value)}%`;
      interactPrompt.hidden = true;
    } else if (activeVehicle && localSeat === 'passenger') {
      const seatPos = vehicles.getSeatWorldPosition(localVehicleId, 'passenger');
      if (seatPos) controller.position.copy(seatPos);
      controller.updateVehicleCamera(activeVehicle.mesh, activeVehicle.type, 0, false, dt);
      sound.updateEngine(activeVehicle.type, 0, false);
      hudVehicle.hidden = false;
      hudVehName.textContent = 'PASSENGER';
      hudVehSpeed.textContent = 'Riding';
      hudVehFuel.textContent = '[F] Exit';
      interactPrompt.hidden = true;
    } else {
      controller.update(dt);
      staminaRef.value = Math.min(100, staminaRef.value + 12 * dt);
      sound.updateEngine('none', 0, false);
      hudVehicle.hidden = true;

      const nearVeh = vehicles.findNearestVehicle(controller.position);
      if (nearVeh) {
        const spec = VEHICLE_SPECS[nearVeh.type];
        interactPrompt.textContent = `[F] Enter ${spec.label}`;
        interactPrompt.hidden = false;
      } else {
        interactPrompt.hidden = true;
      }
    }

    vehicles.interpolateRemote(dt, localSeat === 'driver' ? localVehicleId : null);

    localAvatar.root.visible = controller.cameraMode === 'third' || Boolean(localVehicleId);
    localAvatar.root.position.copy(controller.position);
    localAvatar.root.rotation.y = activeVehicle ? activeVehicle.mesh.rotation.y : controller.yaw;
    localAvatar.updateAnimation(dt, localVehicleId ? 'idle' : controller.anim);

    world.updateStreaming(controller.position.x, controller.position.z, currentQuality);
    env.update(dt, worldTime, weather, controller.position);
    world.update(dt, env.sunDir, env.skyColor);

    if (survival && wildlife && buildings) {
      buildings.update(now * 0.001);
      wildlife.update(dt, controller.position, worldTime, (dmg, kind) => {
        if (!survival.alive) return;
        survival.hp = Math.max(0, survival.hp - dmg);
        if (survival.hp <= 0) survival.alive = false;
        showToast(`${kind} attacked you! (-${dmg} HP)`);
      });

      const nearFire = buildings.isNearCampfire(controller.position);
      const isSprinting = controller.anim === 'sprint';
      survival.update(dt, {
        isSprinting,
        inWater: controller.inWater,
        worldTime,
        weather,
        nearCampfire: nearFire,
        playerPos: controller.position,
        onBoat: activeVehicle?.type === 'boat',
      });
      staminaRef.value = survival.stamina;

      barHp.style.width = `${survival.hp}%`;
      barHunger.style.width = `${survival.hunger}%`;
      barThirst.style.width = `${survival.thirst}%`;
      barStamina.style.width = `${survival.stamina}%`;
      hudTemp.textContent = `${survival.temperature.toFixed(1)}°C`;
      hudObjective.textContent = survival.getObjectiveText();

      if (!survival.alive && endOverlay.hidden) {
        document.exitPointerLock?.();
        document.getElementById('end-title').textContent = 'YOU PERISHED';
        document.getElementById('end-desc').textContent = survival.settings.permadeath
          ? 'Hardcore permadeath is enabled.'
          : 'You can respawn back at camp.';
        document.getElementById('btn-respawn').hidden = survival.settings.permadeath;
        endOverlay.hidden = false;
      } else if (survival.escaped && endOverlay.hidden) {
        document.exitPointerLock?.();
        document.getElementById('end-title').textContent = 'ISLAND ESCAPED!';
        document.getElementById('end-desc').textContent = 'You sailed past the reef and survived the Wild Forest!';
        document.getElementById('btn-respawn').hidden = true;
        endOverlay.hidden = false;
      }
    }

    drawMinimap();

    const hrs = Math.floor(worldTime);
    const mins = Math.floor((worldTime - hrs) * 60);
    hudClock.textContent = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    hudWeather.textContent = weather.toUpperCase();

    if (socket?.connected && now - lastNetSend >= 50) {
      lastNetSend = now;
      socket.emit(SOCKET_EVENTS.PLAYER_INPUT, {
        x: controller.position.x,
        y: controller.position.y,
        z: controller.position.z,
        rotY: activeVehicle ? activeVehicle.mesh.rotation.y : controller.yaw,
        anim: localVehicleId ? 'idle' : controller.anim,
        vehicleFuel: activeVehicle ? activeVehicle.fuel : undefined,
      });
    }

    for (const remote of remotePlayers.values()) {
      remote.currentPos.lerp(remote.targetPos, Math.min(1, dt * 12));
      remote.avatar.root.position.copy(remote.currentPos);
      remote.avatar.root.rotation.y = remote.targetRotY;
      remote.avatar.updateAnimation(dt, remote.anim);
    }
  } else {
    // Orbit preview on title screen
    const t = now * 0.0002;
    camera.position.set(Math.cos(t) * 55, 24, Math.sin(t) * 55);
    camera.lookAt(0, 2, 0);
    env.update(dt, 9.5, 'clear', new THREE.Vector3());
  }

  renderer.render(scene, camera);
});

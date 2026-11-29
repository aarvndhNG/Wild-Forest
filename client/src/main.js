import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { io } from 'socket.io-client';
import { ISLAND_RADIUS, SOCKET_EVENTS, VEHICLE_SPECS } from '../../shared/protocol.js';
import { getBiomeAt, getTerrainHeight, getWorldFeatures } from '../../shared/worldMath.js';
import { createPhysicsWorld } from '../../shared/physics.js';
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
import { HudFeedback } from './ui/HudFeedback.js';
import { LobbyModal } from './ui/LobbyModal.js';
import { InventoryModal } from './ui/InventoryModal.js';
import { initOnboarding } from './ui/Onboarding.js';
import { listSavedWorlds, saveWorldState, deleteSavedWorld, exportWorldJson } from './storage/WorldStorage.js';
import { GamepadAndTouch } from './input/GamepadAndTouch.js';
import { InputActions, triggerHaptic } from './input/InputActions.js';
import { NetPredictor, SnapshotBuffer } from './network/NetClient.js';

const canvas = document.getElementById('game-canvas');
const wakeupOverlay = document.getElementById('wakeup-overlay');
const titleOverlay = document.getElementById('title-overlay');
const titleError = document.getElementById('title-error');
const hud = document.getElementById('hud');
const hudRoom = document.getElementById('hud-room');
const hudFps = document.getElementById('hud-fps');
const hudPing = document.getElementById('hud-ping');
const hudVehicle = document.getElementById('hud-vehicle');
const hudVehName = document.getElementById('hud-veh-name');
const hudVehSpeed = document.getElementById('hud-veh-speed');
const hudVehFuel = document.getElementById('hud-veh-fuel');
const interactPrompt = document.getElementById('interact-prompt');
const btnCamToggle = document.getElementById('btn-cam-toggle');
const hudObjective = document.getElementById('hud-objective');
const hotbarEl = document.getElementById('hotbar');
const craftOverlay = document.getElementById('craft-overlay');
const craftListEl = document.getElementById('craft-list');
const craftBagSummary = document.getElementById('craft-bag-summary');
const reconnectBannerEl = document.getElementById('reconnect-banner');
const pauseOverlay = document.getElementById('pause-overlay');
const pauseSubtitle = document.getElementById('pause-subtitle');
const damageDirEl = document.getElementById('damage-dir-indicator');
const endOverlay = document.getElementById('end-overlay');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');
minimapCanvas.addEventListener('click', () => {
  minimapCanvas.classList.toggle('minimap-expanded');
});
const chatLog = document.getElementById('chat-log');
const chatInput = document.getElementById('chat-input');
const crosshairEl = document.getElementById('crosshair');
const debugOverlayEl = document.getElementById('debug-overlay');
const mobileControlsEl = document.getElementById('mobile-controls');
const savedWorldsListEl = document.getElementById('saved-worlds-list');

const userSettings = loadSettings();
const inputActions = new InputActions();
const inputHelper = new GamepadAndTouch(inputActions);
const netPredictor = new NetPredictor();
const snapshotBuffer = new SnapshotBuffer(100, 150);
let serverTimeOffsetMs = 0;
let snapshotCount = 0;
let snapshotRateHz = 0;
let lastPhysicsStepMs = 0;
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, s.graphics.preset === 'low' ? 1 : 1.5) * (s.graphics.renderScale || 1) * dynamicResScale);
  renderer.shadowMap.enabled = Boolean(s.graphics.shadows);
  if (world) {
    world.viewDistanceChunks = s.graphics.viewDistance || 3;
    world.setGrassDensity(s.graphics.grassDensity ?? 1.0);
  }
  sound.setVolumes({
    master: s.audio.master,
    sfx: s.audio.effects,
    music: s.audio.music,
    musicEnabled: s.audio.musicEnabled,
    chat: s.audio.chat,
  });
  minimapCanvas.hidden = !s.ui.minimap;
  crosshairEl.hidden = !s.ui.crosshair;
  hudFps.parentElement.hidden = !s.network.showPerf;
  netPredictor.setSimulator({
    latencyMs: s.network.simLatency,
    jitterMs: s.network.simJitter,
    lossPct: s.network.simLoss,
  });
  hud.classList.remove('hud-small', 'hud-large');
  if (s.ui.hudSize === 'small') hud.classList.add('hud-small');
  if (s.ui.hudSize === 'large') hud.classList.add('hud-large');
  mobileControlsEl.classList.remove('touch-compact', 'touch-lefty');
  if (s.controls.touchLayout === 'compact') mobileControlsEl.classList.add('touch-compact');
  if (s.controls.touchLayout === 'lefty') mobileControlsEl.classList.add('touch-lefty');
  mobileControlsEl.style.setProperty('--touch-scale', String(s.controls.touchSize || 1.0));
  mobileControlsEl.style.opacity = String(s.controls.touchOpacity ?? 0.85);
  inputHelper.applySettings({
    touchControls: s.controls.touchControls,
    floatingJoystick: s.controls.floatingJoystick,
    autoSprint: s.controls.autoSprint,
    sensitivity: s.controls.sensitivity,
    invertY: s.controls.invertY,
  });
  if (controller) {
    controller.applyControlSettings({
      sensitivity: s.controls.sensitivity,
      invertY: s.controls.invertY,
      bindings: s.controls.bindings,
      cameraMode: s.gameplay.cameraMode,
    });
  }
  document.documentElement.style.filter = s.ui.colorblind === 'none' ? '' : `url(#cb-${s.ui.colorblind})`;
  document.body.classList.toggle('cb-safe', s.ui.colorblind !== 'none');
  document.body.classList.toggle('high-contrast', Boolean(s.ui.highContrast));
}

function buildWorldSavePayload() {
  if (!survival || !buildings) return null;
  return {
    id: `world_${currentSeed}`,
    seed: currentSeed,
    mode: currentMode,
    worldTime,
    inventory: { ...survival.inventory },
    vitals: {
      hp: survival.hp,
      hunger: survival.hunger,
      thirst: survival.thirst,
      stamina: survival.stamina,
      temperature: survival.temperature,
    },
    structures: Array.from(buildings.structures.values()).map(({ id, type, x, y, z, rotY }) => ({ id, type, x, y, z, rotY })),
    vehicles: vehicles ? Array.from(vehicles.vehicles.values()).map(({ id, type, x, y, z, rotY, fuel, hp }) => ({ id, type, x, y, z, rotY, fuel, hp })) : [],
  };
}

const settingsModal = new SettingsModal(
  userSettings,
  applyAllSettings,
  async () => {
    const payload = buildWorldSavePayload();
    if (!payload) return;
    await saveWorldState(payload);
    exportWorldJson(payload);
    showToast('World saved & exported!');
  }
);

document.getElementById('btn-open-settings-title').addEventListener('click', () => settingsModal.open());
document.getElementById('btn-settings-toggle').addEventListener('click', () => settingsModal.open());

let pendingLoadedSave = null;

async function renderSavedWorlds() {
  const list = await listSavedWorlds();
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
      pendingLoadedSave = w;
      wakeServerAndConnect(() => {
        socket.emit(SOCKET_EVENTS.CREATE_ROOM, {
          name,
          options: {
            seed: w.seed,
            mode: w.mode,
            worldTime: w.worldTime,
            savedStructures: w.structures,
            savedVehicles: w.vehicles,
            depletedResources: w.depletedResources,
            ...userSettings.gameplay,
            pvp: document.getElementById('chk-pvp').checked || userSettings.gameplay.pvp,
            password: document.getElementById('input-room-pass').value,
          },
        });
      });
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-mini';
    delBtn.textContent = 'Del';
    delBtn.addEventListener('click', async () => {
      await deleteSavedWorld(w.id);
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
      await saveWorldState({ ...data, id: data.id || `world_${data.seed}` });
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

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.35, 0.4, 0.85);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
let dynamicResScale = 1.0;

let world = null;
let worldSim = null;
let controller = null;
let localAvatar = null;
let vehicles = null;
let survival = null;
let wildlife = null;
let buildings = null;
const sound = new SoundManager();
const staminaRef = { value: 100 };
let airborneTime = 0;
let lastAvatarAnim = 'idle';
let bodyYaw = Math.PI;
let isPaused = false;
let hitStopTimer = 0;
let damageDirTimer = null;
const stepParticles = [];
let localVehicleId = null;
let localSeat = null;
let socket = null;
let selfId = null;
let reconnectToken = null;
let lastMeasuredPing = 0;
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
  world?.setQualityProfile(effective);
  env?.setQualityProfile(effective);
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

const hudFeedback = new HudFeedback();
const showToast = (msg) => hudFeedback.showToast(msg);
const spawnPickupFly = (label) => hudFeedback.spawnPickupFly(label);
const startWakeupProgress = () => hudFeedback.startWakeupProgress();
const stopWakeupProgress = () => hudFeedback.stopWakeupProgress();

const lobbyModal = new LobbyModal({
  showToast,
  getRoomCode: () => currentRoomCode,
  getMode: () => currentMode,
  getSelfId: () => selfId,
  getSocket: () => socket,
  getSurvival: () => survival,
  getPing: () => lastMeasuredPing,
});

document.getElementById('btn-reconnect-now')?.addEventListener('click', () => {
  if (socket && !socket.connected) socket.connect();
  else if (socket?.connected && reconnectToken && currentRoomCode && currentRoomCode !== 'LOCAL') {
    socket.emit(SOCKET_EVENTS.RECONNECT_ROOM, { code: currentRoomCode, reconnectToken });
  }
});

const inventoryModal = new InventoryModal({
  getSurvival: () => survival,
  getSocket: () => socket,
  renderHotbar: () => renderHotbar(),
  showToast,
  playClick: () => sound.playUiClick(),
});

function setPaused(paused) {
  isPaused = Boolean(paused);
  if (pauseOverlay) pauseOverlay.hidden = !isPaused;
  if (pauseSubtitle) {
    pauseSubtitle.textContent = socket?.connected ? 'Multiplayer room active (simulation continues)' : 'Simulation paused';
  }
  if (isPaused) document.exitPointerLock?.();
}

document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
  sound.playUiClick();
  setPaused(false);
});
document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
  sound.playUiClick();
  setPaused(false);
  settingsModal.open('graphics');
});
document.getElementById('btn-pause-controls')?.addEventListener('click', () => {
  sound.playUiClick();
  setPaused(false);
  settingsModal.open('controls');
});
document.getElementById('btn-pause-save')?.addEventListener('click', () => {
  sound.playUiClick();
  const payload = buildWorldSavePayload();
  if (payload) {
    saveWorldState(payload);
    exportWorldJson(payload);
    showToast('World saved & exported!');
  }
});
document.getElementById('btn-pause-leave')?.addEventListener('click', () => {
  sound.playUiClick();
  setPaused(false);
  socket?.disconnect();
  socket = null;
  hud.hidden = true;
  titleOverlay.hidden = false;
  controller = null;
});

window.addEventListener('keydown', (e) => {
  if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (e.code === 'Tab' && hud && !hud.hidden) {
    e.preventDefault();
    lobbyModal.toggle();
    return;
  }
  if (e.code === 'KeyI' && hud && !hud.hidden && survival) {
    inventoryModal.toggle();
    return;
  }
  if (e.code === 'Escape') {
    if (craftOverlay && !craftOverlay.hidden) { craftOverlay.hidden = true; return; }
    if (inventoryModal.overlay && !inventoryModal.overlay.hidden) { inventoryModal.close(); return; }
    if (lobbyModal.overlay && !lobbyModal.overlay.hidden) { lobbyModal.toggle(false); return; }
    if (!document.getElementById('settings-overlay').hidden) { settingsModal.close(); return; }
    if (hud && !hud.hidden) setPaused(!isPaused);
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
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
      sound.playUiClick();
      survival.selectedSlot = idx;
      renderHotbar();
    });
    btn.addEventListener('dragover', (e) => e.preventDefault());
    btn.addEventListener('drop', (e) => {
      e.preventDefault();
      const droppedId = e.dataTransfer?.getData('text/plain');
      if (droppedId && SURVIVAL_ITEMS[droppedId]) {
        survival.hotbar[idx] = droppedId;
        survival.selectedSlot = idx;
        renderHotbar();
        showToast(`Assigned ${SURVIVAL_ITEMS[droppedId].name} to slot ${idx + 1}`);
      }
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
      if (res.ok) spawnPickupFly(`+1 ${res.name}`);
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
  stopWakeupProgress();
  endOverlay.hidden = true;
  hud.hidden = false;
  hudFeedback.resetHp();
  initOnboarding();
  hudRoom.textContent = roomLabel;

  const modeId = roomData?.mode || document.getElementById('select-mode').value || 'survival';
  const settings = roomData?.settings || userSettings.gameplay;
  currentSeed = seed;
  currentMode = modeId;
  currentRoomCode = roomLabel;

  world = new WorldGenerator(scene, seed);
  worldSim = createPhysicsWorld(seed);
  controller = new PlayerController(camera, canvas, seed, worldSim, inputActions);
  inputHelper.requestWakeLock();
  applyAllSettings(userSettings);
  localAvatar = new PlayerAvatar({ showNametag: false });
  scene.add(localAvatar.root);

  survival = new SurvivalSystem(modeId, settings);
  if (pendingLoadedSave) {
    if (pendingLoadedSave.inventory) survival.inventory = { ...pendingLoadedSave.inventory };
    if (pendingLoadedSave.vitals) {
      survival.hp = pendingLoadedSave.vitals.hp ?? 100;
      survival.hunger = pendingLoadedSave.vitals.hunger ?? 100;
      survival.thirst = pendingLoadedSave.vitals.thirst ?? 100;
      survival.stamina = pendingLoadedSave.vitals.stamina ?? 100;
      survival.temperature = pendingLoadedSave.vitals.temperature ?? 37.0;
    }
    pendingLoadedSave = null;
  }
  wildlife = new WildlifeSystem(scene, seed, worldSim, {
    enemiesEnabled: settings.enemiesEnabled ?? true,
    difficulty: settings.difficulty || 'normal',
    authoritative: Boolean(roomData),
  });
  if (roomData?.mobs) wildlife.syncFromServer(roomData.mobs);
  buildings = new BuildingSystem(scene, worldSim);
  if (roomData?.structures && roomData.structures.length > 0) {
    buildings.syncAll(roomData.structures);
  } else if (!roomData) {
    buildings.addStructure({ id: 'base_fire', type: 'campfire', x: 0, y: getTerrainHeight(seed, 0, -4), z: -4, rotY: 0 });
  }

  if (roomData?.depletedResources) {
    for (const resId of roomData.depletedResources) {
      world.depleteProp(resId);
      worldSim.spatial.remove(resId);
    }
  }

  vehicles = new VehicleSystem(scene, seed, worldSim);
  if (initialVehicles) {
    vehicles.syncFromRoom(initialVehicles, selfId);
  } else {
    const f = getWorldFeatures(seed);
    vehicles.syncFromRoom([
      { id: 'veh_motorbike_1', type: 'motorbike', x: f.bikeSpawn.x, y: getTerrainHeight(seed, f.bikeSpawn.x, f.bikeSpawn.z), z: f.bikeSpawn.z, rotY: 0, fuel: 100, hp: 100, driverId: null, passengerId: null },
      { id: 'veh_bicycle_1', type: 'bicycle', x: f.cycleSpawn.x, y: getTerrainHeight(seed, f.cycleSpawn.x, f.cycleSpawn.z), z: f.cycleSpawn.z, rotY: 0.4, fuel: 100, hp: 100, driverId: null, passengerId: null },
      { id: 'veh_boat_1', type: 'boat', x: f.boatSpawn.x, y: 0.1, z: f.boatSpawn.z, rotY: Math.PI, fuel: 100, hp: 100, driverId: null, passengerId: null },
    ], 'local');
  }
  renderHotbar();
}

async function wakeServerAndConnect(actionFn) {
  titleError.hidden = true;
  wakeupOverlay.hidden = false;
  startWakeupProgress();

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
      if (reconnectBannerEl) reconnectBannerEl.hidden = true;
      if (reconnectToken && currentRoomCode && currentRoomCode !== 'LOCAL') {
        socket.emit(SOCKET_EVENTS.RECONNECT_ROOM, { code: currentRoomCode, reconnectToken });
      } else {
        actionFn();
      }
    });
    socket.on('disconnect', () => {
      if (currentRoomCode && currentRoomCode !== 'LOCAL' && reconnectBannerEl) {
        reconnectBannerEl.hidden = false;
      }
    });
    socket.on(SOCKET_EVENTS.ROOM_JOINED, (data) => {
      selfId = data.selfId;
      reconnectToken = data.reconnectToken || reconnectToken;
      lobbyModal.setRoomState(data.room);
      if (reconnectBannerEl) reconnectBannerEl.hidden = true;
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
    socket.on(SOCKET_EVENTS.CHEST_INTERACT, ({ structureId, items }) => {
      const st = buildings?.structures.get(structureId);
      if (st) st.items = items || {};
      inventoryModal.syncChest(structureId, items);
    });
    socket.on(SOCKET_EVENTS.RESOURCE_HIT, ({ id, depleted }) => {
      if (depleted && world && worldSim) {
        world.depleteProp(id);
        worldSim.spatial.remove(id);
      }
    });
    socket.on(SOCKET_EVENTS.MOB_KILLED, ({ kind, killerId }) => {
      if (killerId === selfId && survival) {
        survival.hunts += 1;
        survival.addItem('raw_meat', 2);
        spawnPickupFly('+2 Raw Meat');
        showToast(`Hunted ${kind}! +2 Raw Meat`);
        renderHotbar();
      }
    });
    socket.on(SOCKET_EVENTS.SPEAR_THROW, (data) => {
      spawnSpearProjectile(data);
    });
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, (msg) => {
      appendChat(msg);
      sound.playChatChime();
    });
    socket.on(SOCKET_EVENTS.PING_MARKER, (marker) => {
      addPingBeacon(marker);
    });
    socket.on(SOCKET_EVENTS.PLAYER_CORRECTION, ({ x, y, z }) => {
      controller?.setPosition(x, y, z);
    });
    socket.on(SOCKET_EVENTS.ROOM_STATE, (room) => {
      lobbyModal.setRoomState(room);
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
      stopWakeupProgress();
      showToast(message);
      titleError.textContent = message;
      titleError.hidden = false;
    });
    socket.on(SOCKET_EVENTS.WORLD_TICK, (tick) => {
      snapshotCount += 1;
      if (tick.t) {
        serverTimeOffsetMs = tick.t - performance.now();
      }
      worldTime = tick.worldTime;
      weather = tick.weather;
      const snapT = tick.t || performance.now();
      if (vehicles && tick.vehicles) {
        for (const v of tick.vehicles) {
          if (v.driverId !== selfId) {
            snapshotBuffer.push(`veh_${v.id}`, snapT, v);
          }
        }
        vehicles.syncFromRoom(tick.vehicles, localSeat === 'driver' ? selfId : null);
      }
      if (wildlife && tick.mobs) {
        wildlife.syncFromServer(tick.mobs);
      }
      for (const p of tick.players) {
        if (p.id === selfId) {
          if (controller && worldSim && !localVehicleId) {
            netPredictor.reconcile(p, controller.state, worldSim);
          }
          continue;
        }
        snapshotBuffer.push(`plr_${p.id}`, snapT, p);
        let entry = remotePlayers.get(p.id);
        if (!entry) {
          const avatar = new PlayerAvatar({ name: p.name, color: p.color, showNametag: true });
          scene.add(avatar.root);
          entry = {
            avatar,
            currentPos: new THREE.Vector3(p.x, p.y, p.z),
            targetPos: new THREE.Vector3(p.x, p.y, p.z),
            targetRotY: p.rotY,
            vx: p.vx || 0,
            vz: p.vz || 0,
            vehicleId: p.vehicleId || null,
            anim: p.anim,
          };
          remotePlayers.set(p.id, entry);
        }
        entry.targetPos.set(p.x, p.y, p.z);
        entry.targetRotY = p.rotY;
        entry.vx = p.vx || 0;
        entry.vz = p.vz || 0;
        entry.vehicleId = p.vehicleId || null;
        entry.anim = p.anim;
      }
    });
    socket.on(SOCKET_EVENTS.NET_PONG, (ts) => {
      lastMeasuredPing = Math.max(0, Math.round(performance.now() - ts));
      hudPing.textContent = `${lastMeasuredPing} ms`;
    });
    setInterval(() => {
      if (socket?.connected) {
        socket.emit(SOCKET_EVENTS.NET_PING, { ts: performance.now(), lastPingMs: lastMeasuredPing });
      }
    }, 2000);
  } else if (socket.connected) {
    actionFn();
  }
}

document.getElementById('btn-create').addEventListener('click', () => {
  const name = document.getElementById('input-name').value.trim() || 'Survivor';
  const mode = document.getElementById('select-mode').value;
  const password = document.getElementById('input-room-pass').value;
  const pvp = document.getElementById('chk-pvp').checked || userSettings.gameplay.pvp;
  wakeServerAndConnect(() => {
    socket.emit(SOCKET_EVENTS.CREATE_ROOM, {
      name,
      options: {
        mode,
        password,
        pvp,
        difficulty: userSettings.gameplay.difficulty,
        dayLengthSeconds: userSettings.gameplay.dayLengthSeconds,
        hungerEnabled: userSettings.gameplay.hungerEnabled,
        thirstEnabled: userSettings.gameplay.thirstEnabled,
        temperatureEnabled: userSettings.gameplay.temperatureEnabled,
        staminaEnabled: userSettings.gameplay.staminaEnabled,
        enemiesEnabled: userSettings.gameplay.enemiesEnabled,
        loseItemsOnDeath: userSettings.gameplay.loseItemsOnDeath,
      },
    });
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
    controller.setPosition(0, getTerrainHeight(controller.seed, 0, 0), 0);
    if (socket?.connected) socket.emit(SOCKET_EVENTS.PLAYER_RESPAWN);
    endOverlay.hidden = true;
    renderHotbar();
  }
});

const resourceHpMap = new Map();
const activeSpears = [];

function spawnSpearProjectile({ ownerId, x, y, z, yaw, pitch }) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6),
    new THREE.MeshStandardMaterial({ color: 0xd97706 })
  );
  mesh.rotation.x = Math.PI / 2;
  const g = new THREE.Group();
  g.add(mesh);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  scene.add(g);

  const speed = 26;
  activeSpears.push({
    ownerId,
    mesh: g,
    x,
    y,
    z,
    vx: -Math.sin(yaw) * Math.cos(pitch) * speed,
    vy: Math.sin(pitch) * speed + 4.5,
    vz: -Math.cos(yaw) * Math.cos(pitch) * speed,
    life: 2.5,
  });
  sound.playThrow();
  localAvatar?.triggerAction('attack');
}

function performGatherOrAttack() {
  if (!survival || !controller || !wildlife) return;
  localAvatar?.triggerAction('gather');
  const equipped = survival.getEquippedItem();
  const dmg = equipped === 'spear' ? 28 : equipped === 'axe' ? 18 : 10;

  // 1. Check PvP melee hit on nearby remote players
  for (const [pid, remote] of remotePlayers.entries()) {
    if (Math.hypot(remote.currentPos.x - controller.position.x, remote.currentPos.z - controller.position.z) < 3.6) {
      if (socket?.connected) {
        socket.emit(SOCKET_EVENTS.PLAYER_MELEE, { targetId: pid, rewindMs: 120 });
      }
      sound.playHit('meat');
      return;
    }
  }

  // 2. Check wildlife hit
  if (wildlife.authoritative && socket?.connected) {
    const nearMob = wildlife.findNearestMob(controller.position, 4.2);
    if (nearMob) {
      sound.playHit('meat');
      socket.emit(SOCKET_EVENTS.MOB_HIT, { mobId: nearMob.id, damage: dmg });
      showToast(`Hit ${nearMob.kind}!`);
      return;
    }
  } else {
    const hitAnimal = wildlife.hitNearest(controller.position, dmg);
    if (hitAnimal) {
      sound.playHit('meat');
      if (hitAnimal.killed) {
        survival.hunts += 1;
        survival.addItem('raw_meat', 2);
        spawnPickupFly('+2 Raw Meat');
        showToast(`Hunted ${hitAnimal.kind}! +2 Raw Meat`);
        renderHotbar();
      } else {
        showToast(`Hit ${hitAnimal.kind} (${hitAnimal.hp} HP left)`);
      }
      return;
    }
  }

  if (buildings?.toggleNearestDoor(controller.position)) {
    showToast('Toggled Door');
    return;
  }

  const nearChest = buildings?.findNearestChest(controller.position);
  if (nearChest) {
    sound.playUiClick();
    inventoryModal.open(nearChest);
    return;
  }

  if (survival.drinkNearWater(controller.position, controller.seed)) {
    sound.playFootstep('water');
    showToast('Drank fresh water (+35 Thirst)');
    return;
  }

  // 3. Query real tree/rock resource nodes from SpatialHash
  if (worldSim && world) {
    const nearby = worldSim.spatial.query(controller.position.x, controller.position.z, 4.5);
    let target = null;
    let bestD = 4.5;
    for (const col of nearby) {
      if (col.kind === 'cylinder' || col.kind === 'ellipsoid') {
        const d = Math.hypot(col.x - controller.position.x, col.z - controller.position.z);
        if (d < bestD) {
          bestD = d;
          target = col;
        }
      }
    }

    if (target) {
      const isTree = target.kind === 'cylinder';
      const maxHp = isTree ? 3 : 4;
      const toolDmg = isTree ? (equipped === 'axe' ? 2 : 1) : (equipped === 'pick' ? 2 : 1);
      const curHp = resourceHpMap.get(target.id) ?? maxHp;
      const nextHp = Math.max(0, curHp - toolDmg);
      resourceHpMap.set(target.id, nextHp);

      sound.playHit(isTree ? 'wood' : 'rock');
      if (nextHp === 0) {
        world.depleteProp(target.id);
        worldSim.spatial.remove(target.id);
        if (isTree) {
          survival.addItem('wood', 3);
          survival.addItem('plant', 1);
          spawnPickupFly('+3 Wood, +1 Herbs');
          showToast('Tree felled! +3 Wood, +1 Herbs');
        } else {
          survival.addItem('stone', 3);
          spawnPickupFly('+3 Stone');
          showToast('Rock mined! +3 Stone');
        }
        if (socket?.connected) {
          socket.emit(SOCKET_EVENTS.RESOURCE_HIT, { id: target.id, depleted: true });
        }
        renderHotbar();
      } else {
        showToast(`${isTree ? 'Tree' : 'Rock'} HP: ${nextHp}/${maxHp}`);
      }
      return;
    }
  }

  showToast('Move closer to a tree, rock, animal, or water');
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

const bindTouchSimple = (id, fn) => {
  document.getElementById(id)?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
};

bindTouchSimple('m-btn-veh-exit', () => inputActions.trigger('vehicle'));
bindTouchSimple('m-q-craft', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  document.getElementById('btn-craft-toggle').click();
});
bindTouchSimple('m-q-ping', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  dropPingMarker();
});
bindTouchSimple('m-q-cam', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  btnCamToggle.click();
});
bindTouchSimple('m-q-chat', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  document.getElementById('chat-box').classList.toggle('chat-open');
  chatInput.focus();
});
bindTouchSimple('m-q-full', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
});
bindTouchSimple('m-q-set', () => {
  document.getElementById('touch-quick-drawer').hidden = true;
  settingsModal.open();
});

const bindVehicleHold = (id, prop) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); inputActions[prop] = true; });
  const off = () => { inputActions[prop] = false; };
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
};
bindVehicleHold('m-btn-brake', 'brake');
bindVehicleHold('m-btn-boost', 'boost');

window.addEventListener('keydown', (e) => {
  if (e.code === 'F3') {
    e.preventDefault();
    debugOverlayEl.hidden = !debugOverlayEl.hidden;
    return;
  }
  if (!controller || !vehicles || document.activeElement === chatInput) return;
  const b = userSettings.controls.bindings;
  if (e.code === b.ping) dropPingMarker();
  if (e.code >= 'Digit1' && e.code <= 'Digit6' && survival) {
    survival.selectedSlot = Number(e.code.slice(5)) - 1;
    renderHotbar();
  }
  if (e.code === b.craft && survival) {
    craftOverlay.hidden = !craftOverlay.hidden;
    if (!craftOverlay.hidden) {
      document.exitPointerLock?.();
      renderCraftingMenu();
    }
  }
  if (e.code === b.interact) {
    performGatherOrAttack();
  }
  if (e.code === 'KeyT' && survival && controller) {
    if ((survival.inventory.spear || 0) > 0) {
      const payload = {
        ownerId: selfId || 'local',
        x: controller.position.x,
        y: controller.position.y + 1.4,
        z: controller.position.z,
        yaw: controller.yaw,
        pitch: controller.pitch,
      };
      if (socket?.connected) socket.emit(SOCKET_EVENTS.SPEAR_THROW, payload);
      else spawnSpearProjectile(payload);
    }
  }
  if (e.code === b.use && survival && buildings) {
    const activeVeh = localVehicleId ? vehicles.vehicles.get(localVehicleId) : null;
    const nearFire = buildings.isNearCampfire(controller.position);
    const res = survival.useSelected(controller.position, controller.seed, nearFire, activeVeh, (placeType) => {
      const rawX = controller.position.x - Math.sin(controller.yaw) * 3.6;
      const rawZ = controller.position.z - Math.cos(controller.yaw) * 3.6;
      const px = Math.round(rawX / 3.6) * 3.6;
      const pz = Math.round(rawZ / 3.6) * 3.6;
      const normal = worldSim.heightfield.sampleNormal(px, pz);
      if (normal.y < 0.78) {
        survival.addItem(placeType, 1);
        showToast('Slope too steep to build here!');
        return;
      }
      const structure = {
        type: placeType,
        x: px,
        y: worldSim.heightfield.sampleHeight(px, pz),
        z: pz,
        rotY: Math.round(controller.yaw / (Math.PI / 2)) * (Math.PI / 2),
      };
      if (socket?.connected) {
        socket.emit(SOCKET_EVENTS.STRUCTURE_PLACE, structure);
      } else {
        buildings.addStructure({ ...structure, id: `local_${Date.now()}` });
      }
    });
    if (res.msg) showToast(res.msg);
    renderHotbar();
  }
  if (e.code === b.vehicle) {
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
  if (e.code === 'KeyR' && localVehicleId && vehicles) {
    vehicles.resetFlipped(localVehicleId);
    showToast('Vehicle uprighted!');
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

let lastAutosaveAt = 0;
let lastRenderAt = 0;
let stepSoundTimer = 0;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const cap = Number(userSettings.graphics.fpsCap) || 0;
  if (cap > 0 && now - lastRenderAt < 1000 / cap) return;
  lastRenderAt = now;

  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);

  fpsFrames += 1;
  fpsTime += dt;
  if (fpsTime >= 0.5) {
    const fps = Math.round(fpsFrames / fpsTime);
    hudFps.textContent = `${fps} FPS`;
    snapshotRateHz = Math.round(snapshotCount / fpsTime);
    snapshotCount = 0;
    fpsFrames = 0;
    fpsTime = 0;

    // Dynamic resolution scaling to keep target FPS smooth
    const targetFps = currentQuality === 'low' ? 28 : 45;
    if (fps < targetFps && dynamicResScale > 0.65) {
      dynamicResScale = Math.max(0.65, Number((dynamicResScale - 0.1).toFixed(2)));
      applyAllSettings(userSettings);
    }
  }

  const physStartMs = performance.now();

  if (controller && world && localAvatar && vehicles) {
    if (isPaused && !socket?.connected) {
      renderer.render(scene, camera);
      return;
    }
    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - dt);
      dt = 0.0001;
    }
    // Remove expired ping beacons
    for (let i = pingBeacons.length - 1; i >= 0; i--) {
      if (now >= pingBeacons[i].expiresAt) {
        scene.remove(pingBeacons[i].mesh);
        pingBeacons.splice(i, 1);
      }
    }

    // Virtual joystick & gamepad directional injection into unified InputActions
    const gp = inputHelper.pollGamepad(userSettings.controls.gamepadEnabled);
    if (inputHelper.joy.active) {
      inputActions.moveX = inputHelper.joy.x;
      inputActions.moveY = inputHelper.joy.y;
      const mag = Math.hypot(inputHelper.joy.x, inputHelper.joy.y);
      inputActions.sprint = inputActions.sprintToggled || (userSettings.controls.autoSprint && mag > 0.85) || mag > 0.88;
      inputActions.throttle = -inputHelper.joy.y;
      inputActions.steer = -inputHelper.joy.x;
    } else if (gp) {
      inputActions.moveX = gp.moveX;
      inputActions.moveY = gp.moveY;
      inputActions.sprint = Boolean(gp.sprint || inputActions.sprintToggled);
      inputActions.jumpHeld = Boolean(gp.jump);
      if (gp.lookX !== 0) controller.yaw -= gp.lookX * 2.2 * dt;
      if (gp.lookY !== 0) controller.pitch = THREE.MathUtils.clamp(controller.pitch - gp.lookY * 1.6 * dt, -1.25, 0.85);
      if (gp.interact) inputActions.trigger('interact');
      if (gp.use) inputActions.trigger('use');
    } else {
      inputActions.moveX = 0;
      inputActions.moveY = 0;
      inputActions.sprint = Boolean(inputActions.sprintToggled);
      inputActions.throttle = 0;
      inputActions.steer = 0;
    }

    // Consume action-layer presses (from touch, gamepad, or buttons)
    if (inputActions.consume('interact')) performGatherOrAttack();
    if (inputActions.consume('use')) {
      const activeVeh = localVehicleId ? vehicles.vehicles.get(localVehicleId) : null;
      const nearFire = buildings.isNearCampfire(controller.position);
      const res = survival.useSelected(controller.position, controller.seed, nearFire, activeVeh, (placeType) => {
        const rawX = controller.position.x - Math.sin(controller.yaw) * 3.6;
        const rawZ = controller.position.z - Math.cos(controller.yaw) * 3.6;
        const px = Math.round(rawX / 3.6) * 3.6;
        const pz = Math.round(rawZ / 3.6) * 3.6;
        const normal = worldSim.heightfield.sampleNormal(px, pz);
        if (normal.y < 0.78) {
          survival.addItem(placeType, 1);
          showToast('Slope too steep to build here!');
          return;
        }
        const structure = {
          type: placeType,
          x: px,
          y: worldSim.heightfield.sampleHeight(px, pz),
          z: pz,
          rotY: Math.round(controller.yaw / (Math.PI / 2)) * (Math.PI / 2),
        };
        if (socket?.connected) socket.emit(SOCKET_EVENTS.STRUCTURE_PLACE, structure);
        else buildings.addStructure({ ...structure, id: `local_${Date.now()}` });
      });
      if (res.msg) showToast(res.msg);
      renderHotbar();
    }
    if (inputActions.consume('vehicle')) {
      sound.init();
      if (socket?.connected) {
        const targetId = localVehicleId || vehicles.findNearestVehicle(controller.position)?.id;
        if (targetId) socket.emit(SOCKET_EVENTS.VEHICLE_INTERACT, { vehicleId: targetId });
      } else {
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
    if (inputActions.consume('horn') && localVehicleId) {
      const v = vehicles.vehicles.get(localVehicleId);
      if (v) sound.playHorn(v.type);
    }

    let activeVehicle = localVehicleId ? vehicles.vehicles.get(localVehicleId) : null;
    inputHelper.updateContext(Boolean(activeVehicle), activeVehicle?.type);

    if (activeVehicle && localSeat === 'driver') {
      const driveInfo = vehicles.stepLocalDriving(dt, localVehicleId, controller.keys, weather, staminaRef, (crashDmg) => {
        if (survival && survival.alive) {
          survival.hp = Math.max(0, survival.hp - crashDmg);
          if (survival.hp <= 0) survival.alive = false;
          triggerHaptic([40, 30, 40]);
          showToast(`Crash! (-${crashDmg} HP)`);
        }
      }, inputActions);
      const seatPos = vehicles.getSeatWorldPosition(localVehicleId, 'driver');
      if (seatPos) controller.setPosition(seatPos.x, seatPos.y, seatPos.z);
      controller.yaw = activeVehicle.mesh.rotation.y;
      controller.updateVehicleCamera(activeVehicle.mesh, activeVehicle.type, driveInfo.speed, driveInfo.boosting, dt);

      const spec = VEHICLE_SPECS[activeVehicle.type];
      sound.updateEngine(activeVehicle.type, driveInfo.rpm, true);
      hudVehicle.hidden = false;
      hudVehName.textContent = spec.label.toUpperCase();
      const speedVal = userSettings.gameplay.units === 'imperial'
        ? `${Math.round(Math.abs(driveInfo.speed) * 2.23694)} mph`
        : `${Math.round(Math.abs(driveInfo.speed) * 3.6)} km/h`;
      hudVehSpeed.textContent = speedVal;
      hudVehFuel.textContent = spec.usesFuel ? `Fuel ${Math.round(activeVehicle.fuel)}%` : `Stamina ${Math.round(staminaRef.value)}%`;
      interactPrompt.hidden = true;
    } else if (activeVehicle && localSeat === 'passenger') {
      const seatPos = vehicles.getSeatWorldPosition(localVehicleId, 'passenger');
      if (seatPos) controller.setPosition(seatPos.x, seatPos.y, seatPos.z);
      controller.updateVehicleCamera(activeVehicle.mesh, activeVehicle.type, 0, false, dt);
      sound.updateEngine(activeVehicle.type, 0, false);
      hudVehicle.hidden = false;
      hudVehName.textContent = 'PASSENGER';
      hudVehSpeed.textContent = 'Riding';
      hudVehFuel.textContent = '[F] Exit';
      interactPrompt.hidden = true;
    } else {
      // Check if standing on a boat deck
      let boatDeckY = null;
      for (const v of vehicles.vehicles.values()) {
        if (v.type === 'boat' && Math.hypot(v.mesh.position.x - controller.position.x, v.mesh.position.z - controller.position.z) < 2.1) {
          boatDeckY = v.mesh.position.y + 0.65;
          break;
        }
      }
      controller.update(dt, {
        canSprint: !survival || survival.stamina > 2,
        boatDeckY,
        onFallDamage: (dmg) => {
          if (survival && survival.alive) {
            survival.hp = Math.max(0, survival.hp - dmg);
            if (survival.hp <= 0) survival.alive = false;
            showToast(`Fall damage! (-${dmg} HP)`);
          }
        },
      });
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

    const horizSpeed = Math.hypot(controller.velocity.x, controller.velocity.z);
    if (activeVehicle) {
      bodyYaw = activeVehicle.mesh.rotation.y;
    } else if (controller.cameraMode === 'first' || localAvatar.actionTimer > 0) {
      bodyYaw = controller.yaw + Math.PI;
    } else if (horizSpeed > 0.3) {
      const targetYaw = Math.atan2(controller.velocity.x, controller.velocity.z);
      let diff = ((targetYaw - bodyYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      const maxStep = 3 * Math.PI * dt; // 540 deg/s max turn rate
      bodyYaw += Math.max(-maxStep, Math.min(maxStep, diff));
    }
    localAvatar.root.rotation.y = bodyYaw;

    if (controller.state.onGround || controller.inWater) {
      airborneTime = 0;
    } else {
      airborneTime += dt;
    }
    const avatarAnim = (survival && !survival.alive)
      ? 'death'
      : localVehicleId
        ? 'drive'
        : airborneTime > 0.14
          ? (controller.velocity.y > 0.5 ? 'jump' : 'fall')
          : controller.anim;
    lastAvatarAnim = avatarAnim;
    localAvatar.updateAnimation(dt, avatarAnim, {
      vx: controller.velocity.x,
      vz: controller.velocity.z,
      vy: controller.velocity.y,
      yaw: bodyYaw,
      cameraYaw: controller.yaw,
      cameraPitch: controller.pitch,
      vehicleType: activeVehicle?.type || null,
      groundSample: (wx, wz) => worldSim.heightfield.sampleHeight(wx, wz),
    });

    if (import.meta.env?.DEV || import.meta.env?.MODE === 'test' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      window.__wf_debug = {
        controllerState: controller.state,
        avatarAnim: lastAvatarAnim,
        localVehicleId,
        vehicles: Array.from(vehicles.vehicles.values()).map((v) => ({
          id: v.id,
          type: v.type,
          x: v.mesh.position.x,
          y: v.mesh.position.y,
          z: v.mesh.position.z,
        })),
        clockText: document.getElementById('hud-clock')?.textContent || '',
        moveTo(x, z) {
          const y = worldSim.heightfield.sampleHeight(x, z) + 0.1;
          controller.setPosition(x, y, z);
        },
      };
    }

    // Surface-based footsteps & dust/splash particles
    const curBiome = getBiomeAt(currentSeed, controller.position.x, controller.position.z);
    sound.updateAmbient(curBiome, weather);
    sound.updateMusic(dt, worldTime >= 19 || worldTime < 5.5);

    if (!localVehicleId && (controller.anim === 'walk' || controller.anim === 'sprint' || controller.anim === 'swim')) {
      stepSoundTimer -= dt;
      if (stepSoundTimer <= 0) {
        stepSoundTimer = controller.anim === 'sprint' ? 0.28 : 0.42;
        const surface = controller.inWater ? 'water' : curBiome;
        sound.playFootstep(surface);
        const pGeo = new THREE.SphereGeometry(0.06, 4, 4);
        const pMat = new THREE.MeshBasicMaterial({ color: controller.inWater ? 0xbae6fd : 0xd6d3d1, transparent: true, opacity: 0.7 });
        for (let k = 0; k < 3; k++) {
          const pm = new THREE.Mesh(pGeo, pMat);
          pm.position.set(controller.position.x + (Math.random() - 0.5) * 0.35, controller.position.y + 0.08, controller.position.z + (Math.random() - 0.5) * 0.35);
          scene.add(pm);
          stepParticles.push({ mesh: pm, vy: 1.2 + Math.random() * 0.8, life: 0.38 });
        }
      }
    }
    for (let i = stepParticles.length - 1; i >= 0; i--) {
      const pt = stepParticles[i];
      pt.life -= dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.vy -= 4.5 * dt;
      pt.mesh.scale.setScalar(Math.max(0.05, pt.life / 0.38));
      if (pt.life <= 0) {
        scene.remove(pt.mesh);
        stepParticles.splice(i, 1);
      }
    }

    // Update ballistic spears
    for (let i = activeSpears.length - 1; i >= 0; i--) {
      const sp = activeSpears[i];
      sp.life -= dt;
      sp.vy -= 18 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.mesh.position.set(sp.x, sp.y, sp.z);
      const ground = worldSim.heightfield.sampleHeight(sp.x, sp.z);
      let hit = sp.y <= ground || sp.life <= 0;
      if (!hit && wildlife && sp.ownerId === (selfId || 'local')) {
        if (wildlife.authoritative && socket?.connected) {
          const nearMob = wildlife.findNearestMob({ x: sp.x, z: sp.z }, 2.2);
          if (nearMob) {
            hit = true;
            sound.playHit('meat');
            socket.emit(SOCKET_EVENTS.MOB_HIT, { mobId: nearMob.id, damage: 32 });
          }
        } else {
          const res = wildlife.hitNearest({ x: sp.x, z: sp.z }, 32);
          if (res) {
            hit = true;
            sound.playHit('meat');
            if (res.killed) {
              survival.hunts += 1;
              survival.addItem('raw_meat', 2);
              spawnPickupFly('+2 Raw Meat');
              showToast(`Spear hunted ${res.kind}! +2 Raw Meat`);
              renderHotbar();
            }
          }
        }
      }
      if (hit) {
        scene.remove(sp.mesh);
        activeSpears.splice(i, 1);
      }
    }

    world.updateStreaming(controller.position.x, controller.position.z, currentQuality);
    env.update(dt, worldTime, weather, controller.position);
    world.update(dt, env.sunDir, env.skyColor, weather, controller.position);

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
        oxygen: controller.state.oxygen,
        worldTime,
        weather,
        nearCampfire: nearFire,
        playerPos: controller.position,
        onBoat: activeVehicle?.type === 'boat',
      });
      staminaRef.value = survival.stamina;
      hudFeedback.updateVitals(survival, userSettings.gameplay.units, () => {
        localAvatar?.triggerAction('hurt');
        hitStopTimer = 0.045;
        if (damageDirEl) {
          damageDirEl.hidden = false;
          clearTimeout(damageDirTimer);
          damageDirTimer = setTimeout(() => { damageDirEl.hidden = true; }, 280);
        }
      });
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
    hudFeedback.updateClockAndWeather(worldTime, weather);

    if (now - lastAutosaveAt >= 20000) {
      lastAutosaveAt = now;
      const savePayload = buildWorldSavePayload();
      if (savePayload) saveWorldState(savePayload);
    }

    if (socket?.connected && now - lastNetSend >= 50) {
      lastNetSend = now;
      const b = userSettings.controls.bindings;
      const forward = (controller.keys.has(b.forward) || controller.keys.has('ArrowUp') ? 1 : 0)
        - (controller.keys.has(b.backward) || controller.keys.has('ArrowDown') ? 1 : 0);
      const strafe = (controller.keys.has(b.right) || controller.keys.has('ArrowRight') ? 1 : 0)
        - (controller.keys.has(b.left) || controller.keys.has('ArrowLeft') ? 1 : 0);
      const cmd = netPredictor.recordInput({
        forward,
        strafe,
        sprint: controller.keys.has(b.sprint) || controller.keys.has('ShiftRight'),
        jumpPressed: controller.jumpQueued,
        jumpHeld: controller.keys.has(b.jump),
        yaw: activeVehicle ? activeVehicle.mesh.rotation.y : controller.yaw,
        bodyYaw,
        throttle: forward,
        steer: -strafe,
        boost: controller.keys.has('ShiftLeft') || controller.keys.has('ShiftRight'),
        brake: controller.keys.has('Space'),
      });
      netPredictor.sendWithSim(() => {
        socket.emit(SOCKET_EVENTS.PLAYER_INPUT, cmd);
      });
    }

    lastPhysicsStepMs = performance.now() - physStartMs;
    if (!debugOverlayEl.hidden && worldSim) {
      debugOverlayEl.textContent =
        `Ack Err: ${netPredictor.lastAckError.toFixed(2)} m\n` +
        `Snapshots: ${snapshotRateHz} Hz\n` +
        `Physics: ${lastPhysicsStepMs.toFixed(2)} ms\n` +
        `Pending Inputs: ${netPredictor.pendingInputs.length}\n` +
        `Colliders: ${worldSim.spatial.byId.size}\n` +
        `Draw Calls: ${renderer.info.render.calls} | Tris: ${renderer.info.render.triangles}\n` +
        `Textures: ${renderer.info.memory.textures}`;
    }

    const estServerNow = now + serverTimeOffsetMs;
    for (const [pid, remote] of remotePlayers.entries()) {
      const sampled = snapshotBuffer.sample(`plr_${pid}`, estServerNow);
      const rVeh = remote.vehicleId ? vehicles.vehicles.get(remote.vehicleId) : null;
      const dist = remote.currentPos.distanceTo(controller.position);
      if (sampled) {
        remote.currentPos.set(sampled.x, sampled.y, sampled.z);
        remote.avatar.root.position.copy(remote.currentPos);
        remote.avatar.root.rotation.y = sampled.rotY;
        remote.avatar.updateAnimation(dt, sampled.anim, {
          vx: sampled.vx || remote.vx || 0,
          vz: sampled.vz || remote.vz || 0,
          yaw: sampled.rotY,
          vehicleType: rVeh?.type || null,
          groundSample: dist < 28 ? (wx, wz) => worldSim.heightfield.sampleHeight(wx, wz) : null,
          lowLod: dist > 28,
        });
      } else {
        remote.currentPos.lerp(remote.targetPos, Math.min(1, dt * 12));
        remote.avatar.root.position.copy(remote.currentPos);
        remote.avatar.root.rotation.y = remote.targetRotY;
        remote.avatar.updateAnimation(dt, remote.anim, {
          vx: remote.vx || 0,
          vz: remote.vz || 0,
          yaw: remote.targetRotY,
          vehicleType: rVeh?.type || null,
          groundSample: dist < 28 ? (wx, wz) => worldSim.heightfield.sampleHeight(wx, wz) : null,
          lowLod: dist > 28,
        });
      }
    }
  } else {
    // Orbit preview on title screen
    const t = now * 0.0002;
    camera.position.set(Math.cos(t) * 55, 24, Math.sin(t) * 55);
    camera.lookAt(0, 2, 0);
    env.update(dt, 9.5, 'clear', new THREE.Vector3());
  }

  if (userSettings.graphics.postProcessing) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
});

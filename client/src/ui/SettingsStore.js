const SETTINGS_KEY = 'wild_forest_settings_v1';

export const DEFAULT_SETTINGS = {
  graphics: {
    preset: 'auto',
    renderScale: 1.0,
    shadows: true,
    viewDistance: 3,
    waterQuality: 'high',
    grassDensity: 1.0,
    postProcessing: false,
    antialiasing: true,
    fpsCap: 0,
    vsync: true,
  },
  audio: {
    master: 0.7,
    music: 0.5,
    effects: 0.8,
    chat: 0.8,
  },
  gameplay: {
    hungerEnabled: true,
    thirstEnabled: true,
    temperatureEnabled: true,
    staminaEnabled: true,
    enemiesEnabled: true,
    difficulty: 'normal',
    dayLengthSeconds: 300,
    pvp: false,
    friendlyFire: false,
    cameraMode: 'third',
    units: 'metric',
    language: 'en',
    loseItemsOnDeath: false,
  },
  controls: {
    sensitivity: 1.0,
    invertY: false,
    touchLayout: 'default',
    gamepadEnabled: true,
    bindings: {
      forward: 'KeyW',
      backward: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      sprint: 'ShiftLeft',
      jump: 'Space',
      interact: 'KeyE',
      use: 'KeyQ',
      vehicle: 'KeyF',
      craft: 'KeyC',
      ping: 'KeyG',
    },
  },
  network: {
    showPerf: true,
    serverUrl: '',
    lanMode: false,
  },
  ui: {
    hudSize: 'normal',
    minimap: true,
    crosshair: true,
    colorblind: 'none',
  },
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      graphics: { ...DEFAULT_SETTINGS.graphics, ...raw.graphics },
      audio: { ...DEFAULT_SETTINGS.audio, ...raw.audio },
      gameplay: { ...DEFAULT_SETTINGS.gameplay, ...raw.gameplay },
      controls: {
        ...DEFAULT_SETTINGS.controls,
        ...raw.controls,
        bindings: { ...DEFAULT_SETTINGS.controls.bindings, ...raw.controls?.bindings },
      },
      network: { ...DEFAULT_SETTINGS.network, ...raw.network },
      ui: { ...DEFAULT_SETTINGS.ui, ...raw.ui },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function resetSettings() {
  localStorage.removeItem(SETTINGS_KEY);
  return structuredClone(DEFAULT_SETTINGS);
}

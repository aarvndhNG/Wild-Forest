/**
 * Shared constants, game modes, vehicle definitions, and Socket.IO event names
 * used by both the Node.js server and the Three.js browser client.
 */

export const MAX_ROOM_PLAYERS = 5;
export const MAX_STRUCTURES_PER_ROOM = 120;
export const ISLAND_RADIUS = 180;
export const WATER_LEVEL = 0.0;

export const GAME_MODES = {
  survival: {
    id: 'survival',
    label: 'Survival (Endless)',
    dayLengthSeconds: 300,
    enemiesEnabled: true,
    hungerEnabled: true,
    thirstEnabled: true,
    temperatureEnabled: true,
    permadeath: false,
    description: 'Gather, build, craft, and survive endless days and nights.',
  },
  escape: {
    id: 'escape',
    label: 'Escape the Island',
    dayLengthSeconds: 270,
    enemiesEnabled: true,
    hungerEnabled: true,
    thirstEnabled: true,
    temperatureEnabled: true,
    permadeath: false,
    description: 'Find or craft 4 Rescue Boat Parts, assemble the Escape Boat, and sail past the reef.',
  },
  story: {
    id: 'story',
    label: 'Story / Missions',
    dayLengthSeconds: 300,
    enemiesEnabled: true,
    hungerEnabled: true,
    thirstEnabled: true,
    temperatureEnabled: true,
    permadeath: false,
    description: 'Complete guided island survival objectives to unlock the rescue beacon.',
  },
  peaceful: {
    id: 'peaceful',
    label: 'Peaceful / Explore',
    dayLengthSeconds: 360,
    enemiesEnabled: false,
    hungerEnabled: false,
    thirstEnabled: false,
    temperatureEnabled: false,
    permadeath: false,
    description: 'Relaxed exploration and base building with no enemies or hunger.',
  },
  hardcore: {
    id: 'hardcore',
    label: 'Hardcore',
    dayLengthSeconds: 210,
    enemiesEnabled: true,
    hungerEnabled: true,
    thirstEnabled: true,
    temperatureEnabled: true,
    permadeath: true,
    description: 'Faster nights, harsher weather, stronger enemies, and permanent death.',
  },
};

export const WAVE_PARAMS = {
  freqX: 0.14,
  speedX: 1.4,
  baseAmpX: 0.14,
  freqZ: 0.18,
  speedZ: 1.1,
  baseAmpZ: 0.11,
};

export function getWeatherWaveScale(weather) {
  if (weather === 'storm') return 2.6;
  if (weather === 'rain') return 1.5;
  return 1.0;
}

export const VEHICLE_SPECS = {
  motorbike: {
    id: 'motorbike',
    label: 'Trail Motorbike',
    mass: 185,
    power: 5200,
    boostMultiplier: 1.45,
    maxSpeed: 28,
    boostSpeed: 38,
    drag: 0.018,
    rollingFriction: 1.4,
    lateralGrip: 9.5,
    wheelBase: 1.52,
    suspensionRest: 0.42,
    usesFuel: true,
    usesStamina: false,
    seats: 1,
    amphibious: false,
  },
  bicycle: {
    id: 'bicycle',
    label: 'Mountain Bicycle',
    mass: 85,
    power: 1450,
    boostMultiplier: 1.35,
    maxSpeed: 15,
    boostSpeed: 20,
    drag: 0.022,
    rollingFriction: 0.85,
    lateralGrip: 11.0,
    wheelBase: 1.36,
    suspensionRest: 0.36,
    usesFuel: false,
    usesStamina: true,
    seats: 1,
    amphibious: false,
  },
  boat: {
    id: 'boat',
    label: 'Outboard Boat',
    mass: 420,
    power: 7400,
    boostMultiplier: 1.32,
    maxSpeed: 22,
    boostSpeed: 29,
    drag: 0.028,
    keelResistance: 6.5,
    halfWidth: 1.15,
    halfLength: 2.2,
    usesFuel: true,
    usesStamina: false,
    seats: 2,
    amphibious: true,
  },
};

export const WEATHER_TYPES = ['clear', 'rain', 'storm', 'fog', 'snow'];

export const SOCKET_EVENTS = {
  CREATE_ROOM: 'room:create',
  JOIN_ROOM: 'room:join',
  RECONNECT_ROOM: 'room:reconnect',
  ROOM_JOINED: 'room:joined',
  ROOM_ERROR: 'room:error',
  ROOM_STATE: 'room:state',
  KICK_PLAYER: 'room:kick',
  UPDATE_ROOM_SETTINGS: 'room:settings',
  PLAYER_INPUT: 'player:state',
  PLAYER_MELEE: 'player:melee',
  SPEAR_THROW: 'player:spear_throw',
  CHEST_INTERACT: 'structure:chest',
  PLAYER_RESPAWN: 'player:respawn',
  PLAYER_CORRECTION: 'player:correction',
  WORLD_TICK: 'world:tick',
  VEHICLE_INTERACT: 'vehicle:interact',
  STRUCTURE_PLACE: 'structure:place',
  STRUCTURE_REMOVE: 'structure:remove',
  RESOURCE_HIT: 'resource:hit',
  MOB_HIT: 'mob:hit',
  MOB_KILLED: 'mob:killed',
  PING_MARKER: 'world:ping_marker',
  CHAT_MESSAGE: 'chat:message',
  NET_PING: 'net:ping',
  NET_PONG: 'net:pong',
  WEBRTC_SIGNAL: 'webrtc:signal',
};

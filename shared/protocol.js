/**
 * Shared constants, game modes, vehicle definitions, and Socket.IO event names
 * used by both the Node.js server and the Three.js browser client.
 */

export const MAX_ROOM_PLAYERS = 5;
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

export const VEHICLE_SPECS = {
  motorbike: {
    id: 'motorbike',
    label: 'Trail Motorbike',
    maxSpeed: 28,
    boostSpeed: 38,
    usesFuel: true,
    usesStamina: false,
    seats: 1,
    amphibious: false,
  },
  bicycle: {
    id: 'bicycle',
    label: 'Mountain Bicycle',
    maxSpeed: 15,
    boostSpeed: 20,
    usesFuel: false,
    usesStamina: true,
    seats: 1,
    amphibious: false,
  },
  boat: {
    id: 'boat',
    label: 'Outboard Boat',
    maxSpeed: 22,
    boostSpeed: 29,
    usesFuel: true,
    usesStamina: false,
    seats: 2, // Driver + 1 passenger seat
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
  PLAYER_INPUT: 'player:state',
  WORLD_TICK: 'world:tick',
  VEHICLE_INTERACT: 'vehicle:interact',
  STRUCTURE_PLACE: 'structure:place',
  STRUCTURE_REMOVE: 'structure:remove',
  RESOURCE_HIT: 'resource:hit',
  PING_MARKER: 'world:ping_marker',
  CHAT_MESSAGE: 'chat:message',
  NET_PING: 'net:ping',
  NET_PONG: 'net:pong',
  WEBRTC_SIGNAL: 'webrtc:signal',
};

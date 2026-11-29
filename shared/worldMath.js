import { ISLAND_RADIUS, WATER_LEVEL, WAVE_PARAMS, getWeatherWaveScale } from './protocol.js';

/**
 * Shared wave elevation function used by both the Water Shader and Boat Buoyancy Physics.
 */
export function getWaveHeight(x, z, timeSec, weather = 'clear') {
  const scale = getWeatherWaveScale(weather);
  const w1 = Math.sin(x * WAVE_PARAMS.freqX + timeSec * WAVE_PARAMS.speedX) * WAVE_PARAMS.baseAmpX;
  const w2 = Math.cos(z * WAVE_PARAMS.freqZ + timeSec * WAVE_PARAMS.speedZ) * WAVE_PARAMS.baseAmpZ;
  return WATER_LEVEL + (w1 + w2) * scale;
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) so host and joiners generate
 * the exact same island from a single numeric seed.
 */
export function createSeededRng(seed) {
  let a = (Number(seed) || 1337) >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(seed, ix, iz) {
  let h = (seed ^ (ix * 374761393) ^ (iz * 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function valueNoise2D(seed, x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const n00 = hash2D(seed, ix, iz);
  const n10 = hash2D(seed, ix + 1, iz);
  const n01 = hash2D(seed, ix, iz + 1);
  const n11 = hash2D(seed, ix + 1, iz + 1);

  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fz) * 2 - 1;
}

export function fbm2D(seed, x, z, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(seed + i * 101, x * frequency, z * frequency);
    frequency *= 2.02;
    amplitude *= 0.5;
  }
  return value;
}

const featureCache = new Map();

/**
 * Computes deterministic, seed-driven island features (lake, river, cave, vehicle spawns).
 */
export function getWorldFeatures(seed) {
  const key = Number(seed) || 1337;
  if (featureCache.has(key)) return featureCache.get(key);

  const rng = createSeededRng(key + 313);
  const lakeAngle = rng() * Math.PI * 2;
  const lakeDist = 36 + rng() * 26;
  const lakeX = Math.cos(lakeAngle) * lakeDist;
  const lakeZ = Math.sin(lakeAngle) * lakeDist;

  const caveAngle = lakeAngle + Math.PI * (0.7 + rng() * 0.6);
  const caveDist = 58 + rng() * 24;
  const caveX = Math.cos(caveAngle) * caveDist;
  const caveZ = Math.sin(caveAngle) * caveDist;

  const features = {
    lakeX,
    lakeZ,
    riverDirX: Math.cos(lakeAngle),
    riverDirZ: Math.sin(lakeAngle),
    caveX,
    caveZ,
    boatSpawn: { x: lakeX, z: lakeZ },
    bikeSpawn: { x: 6, z: 6 },
    cycleSpawn: { x: -6, z: 5 },
  };
  featureCache.set(key, features);
  return features;
}

/**
 * Computes deterministic terrain elevation at (x, z) for a given world seed.
 * Includes island falloff, seed-driven lake, river channel, cave grotto, and mountain peaks.
 */
export function getTerrainHeight(seed, x, z) {
  const dist = Math.hypot(x, z);
  const normDist = dist / ISLAND_RADIUS;
  const f = getWorldFeatures(seed);

  const islandMask = Math.max(0, 1 - Math.pow(normDist, 2.2));
  const baseNoise = fbm2D(seed, x * 0.012, z * 0.012, 4);
  const detailNoise = fbm2D(seed + 991, x * 0.045, z * 0.045, 2) * 1.4;

  let height = (baseNoise * 14 + 6) * islandMask + detailNoise * islandMask - (1 - islandMask) * 6;

  // Seed-driven inland lake
  const lakeDist = Math.hypot(x - f.lakeX, z - f.lakeZ);
  if (lakeDist < 25) {
    const lakeFactor = Math.cos((lakeDist / 25) * (Math.PI / 2));
    height -= lakeFactor * 8.5;
  }

  // Seed-driven river flowing outward from the lake to the coast
  const relX = x - f.lakeX;
  const relZ = z - f.lakeZ;
  const along = relX * f.riverDirX + relZ * f.riverDirZ;
  if (along > 0 && along < ISLAND_RADIUS) {
    const perp = Math.abs(-relX * f.riverDirZ + relZ * f.riverDirX + Math.sin(along * 0.05) * 10);
    if (perp < 8.5) {
      const riverCut = Math.cos((perp / 8.5) * (Math.PI / 2));
      height -= riverCut * 5.2;
    }
  }

  // Seed-driven rocky cave depression/alcove
  const caveDist = Math.hypot(x - f.caveX, z - f.caveZ);
  if (caveDist < 12) {
    const caveCut = Math.cos((caveDist / 12) * (Math.PI / 2));
    height -= caveCut * 4.0;
  }

  // Flatten spawn clearing near (0, 0) so starter camp & bike spawn are always valid
  if (dist < 14) {
    const flatT = smoothstep(dist / 14);
    height = lerp(2.2, height, flatT);
  }

  return height;
}

/**
 * Returns the biome name at (x, z) based on elevation and latitude.
 */
export function getBiomeAt(seed, x, z) {
  const h = getTerrainHeight(seed, x, z);
  if (h < WATER_LEVEL) return 'water';
  if (h < 1.35) return 'beach';
  if (h > 11.5 || (z < -85 && h > 5.5)) return 'snow';
  if (h > 7.5) return 'hills';
  return 'forest';
}

/**
 * Deterministically generates all static tree and rock placements from the seed
 * so client instanced meshes and server/client physics colliders match 1:1.
 */
export function generateWorldProps(seed) {
  const rng = createSeededRng(seed + 77);
  const trees = [];
  for (let i = 0; i < 420; i++) {
    const a = rng() * Math.PI * 2;
    const r = 14 + rng() * (ISLAND_RADIUS - 24);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const biome = getBiomeAt(seed, x, z);
    const s = 0.8 + rng() * 0.65;
    const rotY = rng() * Math.PI;
    if (biome === 'forest' || biome === 'hills') {
      trees.push({ index: trees.length, x, y: getTerrainHeight(seed, x, z), z, s, rotY });
    }
  }

  const rocks = [];
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2;
    const r = 12 + rng() * (ISLAND_RADIUS - 20);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = getTerrainHeight(seed, x, z);
    const s = 0.6 + rng() * 1.1;
    const rx = rng();
    const ry = rng();
    const rz = rng();
    if (y > WATER_LEVEL + 0.4) {
      rocks.push({ index: rocks.length, x, y, z, s, rx, ry, rz });
    }
  }

  const grass = [];
  for (let i = 0; i < 1600; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4 + rng() * (ISLAND_RADIUS - 26);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const s = 0.8 + rng() * 0.6;
    const rotY = rng() * Math.PI;
    if (getBiomeAt(seed, x, z) === 'forest') {
      grass.push({ x, y: getTerrainHeight(seed, x, z), z, s, rotY });
    }
  }

  return { trees, rocks, grass };
}

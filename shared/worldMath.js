import { ISLAND_RADIUS, WATER_LEVEL } from './protocol.js';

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

/**
 * Computes deterministic terrain elevation at (x, z) for a given world seed.
 * Includes an island falloff, a winding river channel, an inland lake, and mountain peaks.
 */
export function getTerrainHeight(seed, x, z) {
  const dist = Math.hypot(x, z);
  const normDist = dist / ISLAND_RADIUS;

  // Smooth island falloff into ocean
  const islandMask = Math.max(0, 1 - Math.pow(normDist, 2.2));
  const baseNoise = fbm2D(seed, x * 0.012, z * 0.012, 4);
  const detailNoise = fbm2D(seed + 991, x * 0.045, z * 0.045, 2) * 1.4;

  let height = (baseNoise * 14 + 6) * islandMask + detailNoise * islandMask - (1 - islandMask) * 6;

  // Inland lake depression near (35, -28)
  const lakeDist = Math.hypot(x - 35, z + 28);
  if (lakeDist < 26) {
    const lakeFactor = Math.cos((lakeDist / 26) * (Math.PI / 2));
    height -= lakeFactor * 7.5;
  }

  // Winding river from inland lake toward south-east coast
  const riverCenterX = 35 + Math.sin((z + 28) * 0.045) * 14 + (z + 28) * 0.35;
  if (z > -30 && z < ISLAND_RADIUS * 0.95) {
    const riverDist = Math.abs(x - riverCenterX);
    if (riverDist < 9) {
      const riverCut = Math.cos((riverDist / 9) * (Math.PI / 2));
      height -= riverCut * 4.8;
    }
  }

  // Flatten small spawn clearing near (0, 0)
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

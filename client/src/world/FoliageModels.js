import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function pseudoHash(x, y, z) {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Displaces a geometry's vertices with deterministic noise and bakes
 * subtle ambient occlusion + top-surface moss into vertex colors.
 */
function styleOrganicRock(geo, seedOffset, mossAmount = 0.5) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n = pseudoHash(x + seedOffset, y, z) * 0.34 - 0.14;
    const scale = 1 + n;
    x *= scale;
    y *= y < 0 ? 0.65 : scale * 0.88;
    z *= scale;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const py = pos.getY(i);
    const ao = THREE.MathUtils.clamp(0.55 + py * 0.35, 0.4, 1.0);
    if (ny > 0.52 && mossAmount > 0.2) {
      col.setRGB(0.24 * ao, 0.42 * ao, 0.22 * ao); // mossy top
    } else {
      const shade = 0.44 * ao;
      col.setRGB(shade, shade * 1.03, shade * 1.08);
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function createRockVariants() {
  return [0, 1.7, 3.4, 5.1].map((seedOff, idx) =>
    styleOrganicRock(new THREE.IcosahedronGeometry(1.05, 1), seedOff, idx % 2 === 0 ? 0.6 : 0.2)
  );
}

function createBentTrunk(height, rBottom, rTop, bendX, branches = 0) {
  const parts = [];
  const segs = 3;
  const segH = height / segs;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const rb = THREE.MathUtils.lerp(rBottom, rTop, t0) * (i === 0 ? 1.28 : 1);
    const rt = THREE.MathUtils.lerp(rBottom, rTop, t1);
    const g = new THREE.CylinderGeometry(rt, rb, segH + 0.06, 8);
    g.translate(bendX * t0, segH * (i + 0.5), 0);
    g.rotateZ(-bendX * 0.08);
    parts.push(g);
  }
  for (let b = 0; b < branches; b++) {
    const br = new THREE.CylinderGeometry(rTop * 0.45, rTop * 0.8, height * 0.42, 6);
    br.rotateZ(b % 2 === 0 ? 0.68 : -0.68);
    br.rotateY(b * 1.9);
    br.translate(b % 2 === 0 ? 0.45 : -0.45, height * (0.62 + b * 0.14), 0);
    parts.push(br);
  }
  return mergeGeometries(parts);
}

function addVertexAO(geo, baseColorHex, minY, maxY) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(baseColorHex);
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / Math.max(0.1, maxY - minY), 0, 1);
    const ao = 0.58 + 0.48 * t;
    colors[i * 3] = base.r * ao;
    colors[i * 3 + 1] = base.g * ao;
    colors[i * 3 + 2] = base.b * ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function createTreeSpeciesGeometries() {
  // 1. Pine: bent trunk + 3 overlapping jittered foliage tiers
  const pineTrunk = createBentTrunk(3.6, 0.36, 0.16, 0.22, 0);
  const p1 = new THREE.ConeGeometry(2.15, 2.5, 9);
  p1.translate(0.1, 3.1, 0);
  const p2 = new THREE.ConeGeometry(1.7, 2.3, 9);
  p2.translate(-0.08, 4.35, 0.1);
  const p3 = new THREE.ConeGeometry(1.15, 2.0, 8);
  p3.translate(0.05, 5.55, -0.06);
  const pineCrown = addVertexAO(mergeGeometries([p1, p2, p3]), 0x1b4d2e, 2.0, 6.5);

  // 2. Oak / Broadleaf: curved forked trunk + 4 jittered puff clusters
  const oakTrunk = createBentTrunk(3.2, 0.42, 0.2, 0.3, 2);
  const c1 = new THREE.IcosahedronGeometry(1.75, 1);
  c1.scale(1.2, 0.85, 1.15);
  c1.translate(0, 4.1, 0);
  const c2 = new THREE.IcosahedronGeometry(1.35, 1);
  c2.translate(1.1, 3.7, 0.65);
  const c3 = new THREE.IcosahedronGeometry(1.3, 1);
  c3.translate(-1.05, 3.85, -0.5);
  const c4 = new THREE.IcosahedronGeometry(1.15, 1);
  c4.translate(0.15, 4.95, -0.35);
  const oakCrown = addVertexAO(mergeGeometries([c1, c2, c3, c4]), 0x2e6f36, 2.7, 5.9);

  // 3. Dead / Bare tree: twisted trunk + 3 bare branches
  const deadTrunk = createBentTrunk(3.8, 0.34, 0.12, 0.38, 3);

  return { pineTrunk, pineCrown, oakTrunk, oakCrown, deadTrunk };
}

export function createBushGeometry() {
  const b1 = new THREE.IcosahedronGeometry(0.72, 1);
  b1.translate(0, 0.48, 0);
  const b2 = new THREE.IcosahedronGeometry(0.54, 1);
  b2.translate(0.45, 0.38, 0.22);
  const b3 = new THREE.IcosahedronGeometry(0.5, 1);
  b3.translate(-0.42, 0.36, -0.2);
  return addVertexAO(mergeGeometries([b1, b2, b3]), 0x22663a, 0, 1.1);
}

export function createGrassClumpGeometry() {
  // Crossed curved blades (2 quads bent slightly)
  const b1 = new THREE.PlaneGeometry(0.42, 0.85, 1, 2);
  b1.translate(0, 0.42, 0);
  const b2 = new THREE.PlaneGeometry(0.42, 0.8, 1, 2);
  b2.rotateY(Math.PI / 2);
  b2.translate(0, 0.4, 0);
  const merged = mergeGeometries([b1, b2]);

  const pos = merged.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0.5) {
      pos.setX(i, pos.getX(i) + 0.08 * y);
    }
    const t = THREE.MathUtils.clamp(y / 0.85, 0, 1);
    colors[i * 3] = THREE.MathUtils.lerp(0.1, 0.32, t);
    colors[i * 3 + 1] = THREE.MathUtils.lerp(0.32, 0.78, t);
    colors[i * 3 + 2] = THREE.MathUtils.lerp(0.12, 0.28, t);
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

export function createFernTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(32, 62);
  ctx.lineTo(32, 6);
  ctx.stroke();

  ctx.fillStyle = '#22c55e';
  for (let y = 12; y <= 54; y += 7) {
    const w = (1 - Math.abs(y - 34) / 30) * 20 + 4;
    ctx.beginPath();
    ctx.ellipse(32 - w * 0.5, y, w * 0.5, 2.5, -0.35, 0, Math.PI * 2);
    ctx.ellipse(32 + w * 0.5, y, w * 0.5, 2.5, 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

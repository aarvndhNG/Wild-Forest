import * as THREE from 'three';
import { WildlifeSim } from '../../../shared/wildlifeSim.js';

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const SPECIES_CFG = {
  rabbit: { color: 0xd6d3d1, belly: 0xf5f5f4, bodyR: 0.16, bodyL: 0.28, legH: 0.18, earH: 0.24, hostile: false },
  deer: { color: 0xb45309, belly: 0xfde68a, bodyR: 0.28, bodyL: 0.78, legH: 0.62, earH: 0.2, antlers: true, hostile: false },
  wolf: { color: 0x64748b, belly: 0xcbd5e1, bodyR: 0.26, bodyL: 0.68, legH: 0.48, earH: 0.18, hostile: true },
  bear: { color: 0x451a03, belly: 0x78350f, bodyR: 0.48, bodyL: 0.96, legH: 0.54, earH: 0.14, hostile: true },
  night_stalker: { color: 0x1e1b4b, belly: 0x4c1d95, bodyR: 0.3, bodyL: 0.72, legH: 0.74, earH: 0.26, hostile: true },
};

const SHARED_GEO = {
  chest: new THREE.SphereGeometry(1, 10, 8),
  rump: new THREE.SphereGeometry(0.92, 10, 8),
  neck: new THREE.CylinderGeometry(0.35, 0.5, 1, 8),
  head: new THREE.SphereGeometry(0.62, 10, 8),
  snout: new THREE.ConeGeometry(0.3, 0.6, 8),
  ear: new THREE.ConeGeometry(0.15, 1, 6),
  thigh: new THREE.CapsuleGeometry(0.24, 0.55, 4, 6),
  shin: new THREE.CapsuleGeometry(0.16, 0.55, 4, 6),
  tail: new THREE.ConeGeometry(0.18, 0.65, 6),
  puffTail: new THREE.SphereGeometry(0.24, 8, 6),
  eye: new THREE.SphereGeometry(0.065, 6, 6),
  antler: new THREE.CylinderGeometry(0.025, 0.045, 0.52, 5),
};

const SHARED_MATS = {};
function getSpeciesMaterial(kind, belly = false) {
  const key = belly ? `${kind}_belly` : kind;
  if (!SHARED_MATS[key]) {
    const c = SPECIES_CFG[kind];
    SHARED_MATS[key] = new THREE.MeshStandardMaterial({
      color: belly ? c.belly : c.color,
      emissive: kind === 'night_stalker' ? 0x4c1d95 : 0x000000,
      emissiveIntensity: kind === 'night_stalker' ? 0.65 : 0,
      roughness: 0.85,
    });
  }
  return SHARED_MATS[key];
}

function makeHealthBarSprite(yOffset) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 12;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.05, 0.2, 1);
  sprite.position.set(0, yOffset, 0);
  sprite.visible = false;
  sprite.userData = { canvas, ctx, tex };
  return sprite;
}

function updateHealthBar(a) {
  const sp = a.mesh.userData.hpBar;
  if (!sp) return;
  if (a.hp <= 0 || a.hp >= a.maxHp) {
    sp.visible = false;
    return;
  }
  sp.visible = true;
  const { canvas, ctx, tex } = sp.userData;
  const pct = Math.max(0, a.hp / a.maxHp);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
  ctx.fillRect(0, 0, 64, 12);
  ctx.fillStyle = pct > 0.5 ? '#4ade80' : pct > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(2, 2, Math.round(60 * pct), 8);
  tex.needsUpdate = true;
}

function makeAnimalMesh(kind) {
  const c = SPECIES_CFG[kind];
  const mat = getSpeciesMaterial(kind, false);
  const bellyMat = getSpeciesMaterial(kind, true);
  const g = new THREE.Group();

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = c.legH + c.bodyR * 0.55;
  g.add(bodyGroup);

  // Sculpted chest + rump + underbelly
  const chest = new THREE.Mesh(SHARED_GEO.chest, mat);
  chest.scale.set(c.bodyR * 1.05, c.bodyR * 0.95, c.bodyL * 0.42);
  chest.position.set(0, 0, c.bodyL * 0.18);
  chest.castShadow = true;

  const rump = new THREE.Mesh(SHARED_GEO.rump, mat);
  rump.scale.set(c.bodyR * 0.96, c.bodyR * 0.92, c.bodyL * 0.42);
  rump.position.set(0, -0.02 * c.bodyR, -c.bodyL * 0.22);
  rump.castShadow = true;

  const belly = new THREE.Mesh(SHARED_GEO.rump, bellyMat);
  belly.scale.set(c.bodyR * 0.72, c.bodyR * 0.55, c.bodyL * 0.45);
  belly.position.set(0, -c.bodyR * 0.45, 0);
  bodyGroup.add(chest, rump, belly);

  // Neck + Head + Snout + Ears + Antlers/Eyes
  const headGroup = new THREE.Group();
  const neckHeight = kind === 'deer' ? c.bodyR * 1.35 : c.bodyR * 0.55;
  headGroup.position.set(0, neckHeight, c.bodyL * 0.46);

  if (kind === 'deer' || kind === 'wolf') {
    const neck = new THREE.Mesh(SHARED_GEO.neck, mat);
    neck.scale.set(c.bodyR * 0.7, neckHeight, c.bodyR * 0.7);
    neck.position.set(0, -neckHeight * 0.45, -c.bodyR * 0.25);
    neck.rotation.x = kind === 'deer' ? 0.32 : 0.65;
    headGroup.add(neck);
  }

  const head = new THREE.Mesh(SHARED_GEO.head, mat);
  head.scale.setScalar(c.bodyR * 1.02);
  headGroup.add(head);

  const snout = new THREE.Mesh(SHARED_GEO.snout, mat);
  snout.rotation.x = Math.PI / 2;
  snout.scale.set(c.bodyR * 0.85, c.bodyR * (kind === 'wolf' ? 1.15 : 0.85), c.bodyR * 0.85);
  snout.position.set(0, -c.bodyR * 0.12, c.bodyR * 0.64);
  headGroup.add(snout);

  const earL = new THREE.Mesh(SHARED_GEO.ear, mat);
  earL.scale.set(c.bodyR * 0.95, c.earH, c.bodyR * 0.95);
  earL.position.set(-c.bodyR * 0.36, c.bodyR * 0.58, -c.bodyR * 0.1);
  earL.rotation.z = kind === 'rabbit' ? 0.2 : 0.1;
  const earR = new THREE.Mesh(SHARED_GEO.ear, mat);
  earR.scale.set(c.bodyR * 0.95, c.earH, c.bodyR * 0.95);
  earR.position.set(c.bodyR * 0.36, c.bodyR * 0.58, -c.bodyR * 0.1);
  earR.rotation.z = kind === 'rabbit' ? -0.2 : -0.1;
  headGroup.add(earL, earR);

  if (c.antlers) {
    const antMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 });
    for (const side of [-1, 1]) {
      const main = new THREE.Mesh(SHARED_GEO.antler, antMat);
      main.position.set(side * 0.18, 0.36, -0.02);
      main.rotation.z = -side * 0.4;
      const tine = new THREE.Mesh(SHARED_GEO.antler, antMat);
      tine.scale.set(0.7, 0.55, 0.7);
      tine.position.set(side * 0.26, 0.44, 0.08);
      tine.rotation.set(0.4, 0, -side * 0.2);
      headGroup.add(main, tine);
    }
  }

  if (c.hostile) {
    const eyeMat = new THREE.MeshBasicMaterial({ color: kind === 'night_stalker' ? 0xf43f5e : 0xfbbf24 });
    const eyeL = new THREE.Mesh(SHARED_GEO.eye, eyeMat);
    eyeL.position.set(-c.bodyR * 0.28, c.bodyR * 0.14, c.bodyR * 0.52);
    const eyeR = new THREE.Mesh(SHARED_GEO.eye, eyeMat);
    eyeR.position.set(c.bodyR * 0.28, c.bodyR * 0.14, c.bodyR * 0.52);
    headGroup.add(eyeL, eyeR);
  }
  bodyGroup.add(headGroup);

  // Species-specific tail
  if (kind === 'rabbit' || kind === 'bear') {
    const tail = new THREE.Mesh(SHARED_GEO.puffTail, bellyMat);
    tail.scale.setScalar(c.bodyR * 0.9);
    tail.position.set(0, 0.05, -c.bodyL * 0.56);
    bodyGroup.add(tail);
  } else {
    const tail = new THREE.Mesh(SHARED_GEO.tail, mat);
    tail.rotation.x = kind === 'wolf' ? -Math.PI * 0.65 : -Math.PI * 0.35;
    tail.scale.setScalar(c.bodyR * 1.05);
    tail.position.set(0, 0.02, -c.bodyL * 0.58);
    bodyGroup.add(tail);
  }

  // 4 Two-segment Articulated Legs (thigh + shin)
  const legs = [];
  const legOffsets = [
    [-c.bodyR * 0.54, c.legH, c.bodyL * 0.32],
    [c.bodyR * 0.54, c.legH, c.bodyL * 0.32],
    [-c.bodyR * 0.54, c.legH, -c.bodyL * 0.32],
    [c.bodyR * 0.54, c.legH, -c.bodyL * 0.32],
  ];
  for (const [lx, ly, lz] of legOffsets) {
    const hip = new THREE.Group();
    hip.position.set(lx, ly, lz);
    const thigh = new THREE.Mesh(SHARED_GEO.thigh, mat);
    thigh.scale.set(c.bodyR * 0.65, c.legH * 0.52, c.bodyR * 0.65);
    thigh.position.y = -c.legH * 0.26;
    thigh.castShadow = true;

    const knee = new THREE.Group();
    knee.position.y = -c.legH * 0.5;
    const shin = new THREE.Mesh(SHARED_GEO.shin, mat);
    shin.scale.set(c.bodyR * 0.58, c.legH * 0.52, c.bodyR * 0.58);
    shin.position.y = -c.legH * 0.25;
    shin.castShadow = true;
    knee.add(shin);

    hip.add(thigh, knee);
    g.add(hip);
    legs.push({ hip, knee });
  }

  const hpBar = makeHealthBarSprite(c.legH + c.bodyR * 1.95 + 0.35);
  g.add(hpBar);

  g.userData.legs = legs;
  g.userData.bodyGroup = bodyGroup;
  g.userData.baseBodyY = c.legH + c.bodyR * 0.55;
  g.userData.headGroup = headGroup;
  g.userData.baseHeadY = neckHeight;
  g.userData.hpBar = hpBar;
  return g;
}

/**
 * Client wildlife renderer & animator.
 * Runs shared WildlifeSim locally in Offline Solo mode, or syncs from server snapshots in Multiplayer.
 */
export class WildlifeSystem {
  constructor(scene, seed, worldSim, { enemiesEnabled = true, difficulty = 'normal', authoritative = false } = {}) {
    this.scene = scene;
    this.seed = seed;
    this.authoritative = authoritative;
    this.sim = authoritative ? null : new WildlifeSim(seed, worldSim, { enemiesEnabled, difficulty });
    this.animals = new Map(); // id -> visual record

    if (this.sim) {
      this._syncRecords(this.sim.serializeMobs(), true);
    }
  }

  _syncRecords(mobsSnap, immediate = false) {
    for (const s of mobsSnap) {
      let a = this.animals.get(s.id);
      if (!a) {
        const mesh = makeAnimalMesh(s.kind);
        mesh.position.set(s.x, s.y, s.z);
        mesh.rotation.y = s.rotY;
        this.scene.add(mesh);
        a = {
          id: s.id,
          kind: s.kind,
          hp: s.hp,
          maxHp: s.maxHp,
          x: s.x,
          y: s.y,
          z: s.z,
          targetX: s.x,
          targetY: s.y,
          targetZ: s.z,
          targetRotY: s.rotY,
          state: s.state,
          active: s.active,
          hurtSeq: s.hurtSeq,
          attackSeq: s.attackSeq,
          phase: Math.random() * Math.PI * 2,
          hurtAnim: 0,
          attackAnim: 0,
          dyingTimer: 0,
          spawnFade: immediate ? 1 : 0.05,
          mesh,
        };
        this.animals.set(s.id, a);
      }

      if (s.hurtSeq > a.hurtSeq) {
        a.hurtAnim = 0.28;
        a.hurtSeq = s.hurtSeq;
      }
      if (s.attackSeq > a.attackSeq) {
        a.attackAnim = 0.35;
        a.attackSeq = s.attackSeq;
      }

      if (a.hp > 0 && s.hp === 0) {
        a.dyingTimer = 0.65;
      } else if (a.hp === 0 && s.hp > 0) {
        a.dyingTimer = 0;
        a.spawnFade = 0.05;
        a.mesh.rotation.z = 0;
        a.mesh.visible = true;
      }

      a.hp = s.hp;
      a.maxHp = s.maxHp;
      a.state = s.state;
      a.active = s.active;
      a.targetX = s.x;
      a.targetY = s.y;
      a.targetZ = s.z;
      a.targetRotY = s.rotY;
      if (immediate) {
        a.x = s.x;
        a.y = s.y;
        a.z = s.z;
      }
      updateHealthBar(a);
    }
  }

  syncFromServer(mobsSnap) {
    if (!Array.isArray(mobsSnap)) return;
    this._syncRecords(mobsSnap, false);
  }

  findNearestMob(pos, maxDist = 4.2) {
    let best = null;
    let bestDist = maxDist;
    for (const a of this.animals.values()) {
      if (a.hp <= 0 || !a.active || !a.mesh.visible) continue;
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    return best ? { id: best.id, kind: best.kind, hp: best.hp, maxHp: best.maxHp } : null;
  }

  hitNearest(pos, damage) {
    if (!this.sim) return null;
    const res = this.sim.hitNearest(pos, damage);
    if (res) this._syncRecords(this.sim.serializeMobs(), false);
    return res;
  }

  update(dt, playerPos, worldTime, onPlayerDamaged) {
    if (this.sim) {
      this.sim.step(dt, [{ x: playerPos.x, y: playerPos.y, z: playerPos.z, alive: true }], worldTime, (_p, dmg, kind) => {
        onPlayerDamaged?.(dmg, kind);
      });
      this._syncRecords(this.sim.serializeMobs(), false);
    }

    for (const a of this.animals.values()) {
      if (a.hp <= 0) {
        if (a.dyingTimer > 0) {
          a.dyingTimer = Math.max(0, a.dyingTimer - dt);
          const p = 1 - a.dyingTimer / 0.65;
          a.mesh.rotation.z = THREE.MathUtils.lerp(a.mesh.rotation.z, Math.PI * 0.48, Math.min(1, dt * 10));
          a.mesh.position.y = a.y - p * 0.15;
          const sc = Math.max(0.05, 1 - Math.max(0, p - 0.55) * 2.1);
          a.mesh.scale.setScalar(sc);
          if (a.dyingTimer === 0) a.mesh.visible = false;
        } else {
          a.mesh.visible = false;
        }
        continue;
      }

      if (!a.active) {
        a.mesh.visible = false;
        continue;
      }
      a.mesh.visible = true;
      if (a.spawnFade < 1) a.spawnFade = Math.min(1, a.spawnFade + dt * 2.5);
      if (a.hurtAnim > 0) a.hurtAnim = Math.max(0, a.hurtAnim - dt);
      if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt);

      // Smooth position & turning
      const prevX = a.x;
      const prevZ = a.z;
      const lerpF = Math.min(1, dt * (this.authoritative ? 14 : 24));
      a.x = THREE.MathUtils.lerp(a.x, a.targetX, lerpF);
      a.y = THREE.MathUtils.lerp(a.y, a.targetY, lerpF);
      a.z = THREE.MathUtils.lerp(a.z, a.targetZ, lerpF);
      a.mesh.rotation.y = lerpAngle(a.mesh.rotation.y, a.targetRotY, Math.min(1, dt * 9));

      const moveSpeed = Math.hypot(a.x - prevX, a.z - prevZ) / Math.max(0.001, dt);
      const { legs, bodyGroup, baseBodyY, headGroup, baseHeadY } = a.mesh.userData;

      let hopY = 0;
      if (moveSpeed > 0.15) {
        const rate = a.kind === 'rabbit' ? 3.4 : a.kind === 'bear' ? 1.6 : 2.3;
        a.phase += dt * Math.min(12, moveSpeed) * rate;
        const swingAmp = a.state === 'flee' || a.state === 'attack' ? 0.72 : 0.5;
        const swing = Math.sin(a.phase) * swingAmp;

        if (a.kind === 'rabbit') {
          hopY = Math.abs(Math.sin(a.phase)) * 0.22;
          legs[0].hip.rotation.x = swing * 0.9;
          legs[1].hip.rotation.x = swing * 0.9;
          legs[2].hip.rotation.x = -swing * 1.1;
          legs[3].hip.rotation.x = -swing * 1.1;
          bodyGroup.rotation.x = Math.cos(a.phase) * 0.16;
        } else if (a.kind === 'wolf' && (a.state === 'attack' || a.state === 'flee')) {
          legs[0].hip.rotation.x = swing;
          legs[1].hip.rotation.x = swing * 0.9;
          legs[2].hip.rotation.x = -swing;
          legs[3].hip.rotation.x = -swing * 0.9;
          bodyGroup.rotation.x = Math.cos(a.phase) * 0.1;
        } else {
          legs[0].hip.rotation.x = swing;
          legs[1].hip.rotation.x = -swing;
          legs[2].hip.rotation.x = -swing;
          legs[3].hip.rotation.x = swing;
          bodyGroup.rotation.z = a.kind === 'bear' ? Math.sin(a.phase) * 0.08 : 0;
        }
        for (const l of legs) {
          l.knee.rotation.x = Math.max(0, Math.sin(a.phase)) * 0.45;
        }
        bodyGroup.position.y = baseBodyY - (a.state === 'stalk' ? 0.08 : 0);
        headGroup.position.y = baseHeadY;
        headGroup.rotation.x = a.state === 'stalk' ? 0.2 : Math.sin(a.phase) * 0.06;
      } else {
        for (const l of legs) {
          l.hip.rotation.x *= 0.85;
          l.knee.rotation.x *= 0.85;
        }
        a.phase += dt * 2.2;
        bodyGroup.rotation.x = THREE.MathUtils.lerp(bodyGroup.rotation.x, 0, Math.min(1, dt * 8));
        bodyGroup.rotation.z = THREE.MathUtils.lerp(bodyGroup.rotation.z, 0, Math.min(1, dt * 8));
        bodyGroup.position.y = baseBodyY + Math.sin(a.phase) * 0.015;
        if (a.state === 'graze') {
          headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, 0.72 + Math.sin(a.phase * 2) * 0.1, Math.min(1, dt * 6));
        } else {
          headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, Math.sin(a.phase) * 0.06, Math.min(1, dt * 6));
        }
      }

      a.mesh.position.set(a.x, a.y + hopY, a.z);

      if (a.hurtAnim > 0) {
        const k = a.hurtAnim / 0.28;
        const sc = a.spawnFade;
        a.mesh.scale.set(sc * (1 + k * 0.14), sc * (1 - k * 0.14), sc * (1 + k * 0.14));
        headGroup.rotation.x = -k * 0.35;
      } else {
        a.mesh.scale.setScalar(a.spawnFade);
      }

      if (a.attackAnim > 0) {
        const lunge = Math.sin((1 - a.attackAnim / 0.35) * Math.PI);
        headGroup.rotation.x = lunge * 0.5;
        bodyGroup.position.z = lunge * 0.18;
      } else {
        bodyGroup.position.z = 0;
      }
    }
  }
}

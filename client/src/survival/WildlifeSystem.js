import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL } from '../../../shared/protocol.js';
import { createSeededRng, getTerrainHeight } from '../../../shared/worldMath.js';

const SPECIES_CFG = {
  rabbit: { color: 0xd6d3d1, belly: 0xf5f5f4, bodyR: 0.16, bodyL: 0.24, legH: 0.18, earH: 0.22, hostile: false },
  deer: { color: 0xb45309, belly: 0xfde68a, bodyR: 0.32, bodyL: 0.72, legH: 0.56, earH: 0.2, antlers: true, hostile: false },
  wolf: { color: 0x64748b, belly: 0xcbd5e1, bodyR: 0.28, bodyL: 0.62, legH: 0.45, earH: 0.18, hostile: true },
  bear: { color: 0x451a03, belly: 0x78350f, bodyR: 0.52, bodyL: 0.92, legH: 0.55, earH: 0.15, hostile: true },
  night_stalker: { color: 0x1e1b4b, belly: 0x4c1d95, bodyR: 0.34, bodyL: 0.68, legH: 0.75, earH: 0.26, hostile: true },
};

const SHARED_GEO = {
  body: new THREE.CapsuleGeometry(1, 1, 5, 10),
  head: new THREE.SphereGeometry(0.65, 10, 8),
  snout: new THREE.ConeGeometry(0.32, 0.55, 8),
  ear: new THREE.ConeGeometry(0.16, 1, 6),
  leg: new THREE.CapsuleGeometry(0.18, 1, 4, 6),
  tail: new THREE.ConeGeometry(0.16, 0.5, 6),
  eye: new THREE.SphereGeometry(0.065, 6, 6),
  antler: new THREE.CylinderGeometry(0.03, 0.05, 0.55, 5),
};

const SHARED_MATS = {};
function getSpeciesMaterial(kind) {
  if (!SHARED_MATS[kind]) {
    const c = SPECIES_CFG[kind];
    SHARED_MATS[kind] = new THREE.MeshStandardMaterial({
      color: c.color,
      emissive: kind === 'night_stalker' ? 0x4c1d95 : 0x000000,
      emissiveIntensity: kind === 'night_stalker' ? 0.65 : 0,
      roughness: 0.85,
    });
  }
  return SHARED_MATS[kind];
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function makeHealthBarSprite(yOffset) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 12;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.0, 0.19, 1);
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
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.fillRect(0, 0, 64, 12);
  ctx.fillStyle = pct > 0.5 ? '#4ade80' : pct > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(2, 2, Math.round(60 * pct), 8);
  tex.needsUpdate = true;
}

function makeAnimalMesh(kind) {
  const c = SPECIES_CFG[kind];
  const mat = getSpeciesMaterial(kind);
  const g = new THREE.Group();

  // Body
  const body = new THREE.Mesh(SHARED_GEO.body, mat);
  body.rotation.x = Math.PI / 2;
  body.scale.set(c.bodyR, c.bodyL * 0.5, c.bodyR);
  body.position.y = c.legH + c.bodyR * 0.65;
  body.castShadow = true;
  g.add(body);

  // Head + Snout + Ears + Eyes
  const headGroup = new THREE.Group();
  headGroup.position.set(0, c.legH + c.bodyR * 1.1, c.bodyL * 0.55);
  const head = new THREE.Mesh(SHARED_GEO.head, mat);
  head.scale.setScalar(c.bodyR * 1.05);
  headGroup.add(head);

  const snout = new THREE.Mesh(SHARED_GEO.snout, mat);
  snout.rotation.x = Math.PI / 2;
  snout.scale.setScalar(c.bodyR * 0.9);
  snout.position.set(0, -c.bodyR * 0.12, c.bodyR * 0.65);
  headGroup.add(snout);

  const earL = new THREE.Mesh(SHARED_GEO.ear, mat);
  earL.scale.set(c.bodyR * 1.1, c.earH, c.bodyR * 1.1);
  earL.position.set(-c.bodyR * 0.38, c.bodyR * 0.55, -c.bodyR * 0.1);
  const earR = new THREE.Mesh(SHARED_GEO.ear, mat);
  earR.scale.set(c.bodyR * 1.1, c.earH, c.bodyR * 1.1);
  earR.position.set(c.bodyR * 0.38, c.bodyR * 0.55, -c.bodyR * 0.1);
  headGroup.add(earL, earR);

  if (c.antlers) {
    const antMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 });
    const aL = new THREE.Mesh(SHARED_GEO.antler, antMat);
    aL.position.set(-0.18, 0.38, 0);
    aL.rotation.z = 0.38;
    const aR = new THREE.Mesh(SHARED_GEO.antler, antMat);
    aR.position.set(0.18, 0.38, 0);
    aR.rotation.z = -0.38;
    headGroup.add(aL, aR);
  }

  if (c.hostile) {
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const eyeL = new THREE.Mesh(SHARED_GEO.eye, eyeMat);
    eyeL.position.set(-c.bodyR * 0.28, c.bodyR * 0.14, c.bodyR * 0.52);
    const eyeR = new THREE.Mesh(SHARED_GEO.eye, eyeMat);
    eyeR.position.set(c.bodyR * 0.28, c.bodyR * 0.14, c.bodyR * 0.52);
    headGroup.add(eyeL, eyeR);
  }
  g.add(headGroup);

  // Tail
  const tail = new THREE.Mesh(SHARED_GEO.tail, mat);
  tail.rotation.x = -Math.PI * 0.35;
  tail.scale.setScalar(c.bodyR * 1.1);
  tail.position.set(0, c.legH + c.bodyR * 0.7, -c.bodyL * 0.62);
  g.add(tail);

  // 4 Articulated Legs
  const legs = [];
  const legOffsets = [
    [-c.bodyR * 0.55, c.legH * 0.55, c.bodyL * 0.38],
    [c.bodyR * 0.55, c.legH * 0.55, c.bodyL * 0.38],
    [-c.bodyR * 0.55, c.legH * 0.55, -c.bodyL * 0.38],
    [c.bodyR * 0.55, c.legH * 0.55, -c.bodyL * 0.38],
  ];
  for (const [lx, ly, lz] of legOffsets) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, c.legH, lz);
    const legMesh = new THREE.Mesh(SHARED_GEO.leg, mat);
    legMesh.scale.set(c.bodyR * 0.85, c.legH * 0.55, c.bodyR * 0.85);
    legMesh.position.y = -c.legH * 0.45;
    legMesh.castShadow = true;
    pivot.add(legMesh);
    g.add(pivot);
    legs.push(pivot);
  }

  const hpBar = makeHealthBarSprite(c.legH + c.bodyR * 1.9 + 0.35);
  g.add(hpBar);

  g.userData.legs = legs;
  g.userData.headGroup = headGroup;
  g.userData.hpBar = hpBar;
  return g;
}

/**
 * Simulates passive wildlife (deer, rabbits), predators (wolves, bears),
 * and nocturnal Shadow Stalkers with 4-legged walk cycles and idle breathing.
 */
export class WildlifeSystem {
  constructor(scene, seed, enemiesEnabled = true, difficulty = 'normal') {
    this.scene = scene;
    this.seed = seed;
    this.enemiesEnabled = enemiesEnabled;
    this.difficulty = difficulty;
    this.animals = [];

    const rng = createSeededRng(seed + 505);
    const spawn = (kind, count, hp, hostile, nightOnly = false) => {
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const r = 18 + rng() * (ISLAND_RADIUS - 35);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const y = getTerrainHeight(seed, x, z);
        if (y < WATER_LEVEL + 0.5) continue;

        const mesh = makeAnimalMesh(kind);
        mesh.position.set(x, y, z);
        scene.add(mesh);
        this.animals.push({
          id: `${kind}_${i}`,
          kind,
          hostile,
          nightOnly,
          hp,
          maxHp: hp,
          x,
          y,
          z,
          homeX: x,
          homeZ: z,
          phase: rng() * Math.PI * 2,
          attackCd: 0,
          attackAnim: 0,
          hurtAnim: 0,
          dyingTimer: 0,
          respawnAt: 0,
          mesh,
        });
      }
    };

    spawn('rabbit', 10, 15, false);
    spawn('deer', 8, 30, false);
    if (enemiesEnabled) {
      spawn('wolf', 7, 45, true);
      spawn('bear', 3, 85, true);
      spawn('night_stalker', 5, 65, true, true);
    }
  }

  hitNearest(pos, damage) {
    let best = null;
    let bestDist = 4.2;
    for (const a of this.animals) {
      if (a.hp <= 0 || !a.mesh.visible) continue;
      const d = Math.hypot(a.x - pos.x, a.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    if (!best) return null;
    best.hp = Math.max(0, best.hp - damage);
    best.hurtAnim = 0.28;
    updateHealthBar(best);
    if (best.hp === 0) {
      best.dyingTimer = 0.65;
      best.respawnAt = performance.now() + 35000;
      return { killed: true, kind: best.kind };
    }
    return { killed: false, kind: best.kind, hp: best.hp };
  }

  update(dt, playerPos, worldTime, onPlayerDamaged) {
    const now = performance.now();
    const isNight = worldTime >= 19 || worldTime < 5.5;
    const dmgScale = this.difficulty === 'hard' ? 1.5 : this.difficulty === 'easy' ? 0.6 : 1.0;

    for (const a of this.animals) {
      if (a.hp <= 0) {
        if (a.dyingTimer > 0) {
          a.dyingTimer = Math.max(0, a.dyingTimer - dt);
          const p = 1 - a.dyingTimer / 0.65;
          a.mesh.rotation.z = THREE.MathUtils.lerp(a.mesh.rotation.z, Math.PI * 0.48, Math.min(1, dt * 10));
          a.mesh.position.y = a.y - p * 0.15;
          const sc = Math.max(0.05, 1 - Math.max(0, p - 0.6) * 2.3);
          a.mesh.scale.setScalar(sc);
          if (a.dyingTimer === 0) a.mesh.visible = false;
        } else if (a.respawnAt > 0 && now >= a.respawnAt) {
          a.hp = a.maxHp;
          a.x = a.homeX;
          a.z = a.homeZ;
          a.y = getTerrainHeight(this.seed, a.x, a.z);
          a.mesh.position.set(a.x, a.y, a.z);
          a.mesh.rotation.z = 0;
          a.mesh.scale.setScalar(1);
          a.mesh.visible = true;
          a.respawnAt = 0;
          updateHealthBar(a);
        }
        continue;
      }

      if (a.nightOnly && !isNight) {
        a.mesh.visible = false;
        continue;
      }
      a.mesh.visible = true;
      if (a.attackCd > 0) a.attackCd -= dt;
      if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt);
      if (a.hurtAnim > 0) a.hurtAnim = Math.max(0, a.hurtAnim - dt);

      const dist = Math.hypot(playerPos.x - a.x, playerPos.z - a.z);
      let vx = 0;
      let vz = 0;
      let fleeing = false;

      if (!a.hostile && dist < 12) {
        fleeing = true;
        const fleeSpeed = a.kind === 'rabbit' ? 6.5 : 8.2;
        vx = ((a.x - playerPos.x) / Math.max(0.1, dist)) * fleeSpeed;
        vz = ((a.z - playerPos.z) / Math.max(0.1, dist)) * fleeSpeed;
      } else if (a.hostile && this.enemiesEnabled && dist < (isNight ? 24 : 13)) {
        const chaseSpeed = a.kind === 'night_stalker' ? 7.6 : a.kind === 'wolf' ? 6.8 : 5.4;
        if (dist > 1.7) {
          vx = ((playerPos.x - a.x) / dist) * chaseSpeed;
          vz = ((playerPos.z - a.z) / dist) * chaseSpeed;
        } else if (a.attackCd <= 0) {
          const baseDmg = a.kind === 'bear' ? 18 : a.kind === 'night_stalker' ? 16 : 11;
          onPlayerDamaged?.(Math.round(baseDmg * dmgScale), a.kind);
          a.attackCd = 1.4;
          a.attackAnim = 0.35;
        }
      } else {
        const t = now * 0.0004 + a.homeX;
        const tx = a.homeX + Math.sin(t) * 6;
        const tz = a.homeZ + Math.cos(t) * 6;
        const dHome = Math.hypot(tx - a.x, tz - a.z);
        if (dHome > 0.5) {
          vx = ((tx - a.x) / dHome) * 1.8;
          vz = ((tz - a.z) / dHome) * 1.8;
        }
      }

      const speed = Math.hypot(vx, vz);
      const legs = a.mesh.userData.legs;
      const head = a.mesh.userData.headGroup;
      if (speed > 0.1) {
        a.x += vx * dt;
        a.z += vz * dt;
        a.y = Math.max(WATER_LEVEL, getTerrainHeight(this.seed, a.x, a.z));
        a.phase += dt * speed * (fleeing ? 2.8 : 2.2);
        const hop = fleeing ? Math.abs(Math.sin(a.phase)) * 0.12 : 0;
        a.mesh.position.set(a.x, a.y + hop, a.z);
        a.mesh.rotation.y = lerpAngle(a.mesh.rotation.y, Math.atan2(vx, vz), Math.min(1, dt * 8));

        const swing = Math.sin(a.phase) * (fleeing ? 0.72 : 0.55);
        if (legs) {
          legs[0].rotation.x = swing;
          legs[1].rotation.x = -swing;
          legs[2].rotation.x = -swing;
          legs[3].rotation.x = swing;
        }
      } else if (legs) {
        for (const l of legs) l.rotation.x *= 0.85;
        a.phase += dt * 2.0;
        if (head) {
          head.rotation.x = Math.sin(a.phase) * 0.06;
        }
      }

      // Overlay attack lunge & hurt recoil
      if (a.hurtAnim > 0) {
        const k = a.hurtAnim / 0.28;
        a.mesh.scale.set(1 + k * 0.12, 1 - k * 0.12, 1 + k * 0.12);
        if (head) head.rotation.x = -k * 0.35;
      } else {
        a.mesh.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 14));
      }

      if (a.attackAnim > 0 && head) {
        const lunge = Math.sin((1 - a.attackAnim / 0.35) * Math.PI);
        head.rotation.x = lunge * 0.48;
      }
    }
  }
}

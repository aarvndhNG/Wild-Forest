import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL } from '../../../shared/protocol.js';
import { createSeededRng, getTerrainHeight } from '../../../shared/worldMath.js';

function makeAnimalMesh(kind) {
  const g = new THREE.Group();
  const cfg = {
    rabbit: { color: 0xd6d3d1, w: 0.35, h: 0.3, l: 0.5 },
    deer: { color: 0xb45309, w: 0.7, h: 0.9, l: 1.4 },
    wolf: { color: 0x64748b, w: 0.6, h: 0.65, l: 1.25 },
    bear: { color: 0x451a03, w: 1.15, h: 1.15, l: 1.85 },
    night_stalker: { color: 0x312e81, w: 0.75, h: 1.5, l: 0.75 },
  }[kind];

  const mat = new THREE.MeshStandardMaterial({
    color: cfg.color,
    emissive: kind === 'night_stalker' ? 0x4c1d95 : 0x000000,
    emissiveIntensity: kind === 'night_stalker' ? 0.8 : 0,
    roughness: 0.8,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, cfg.h, cfg.l), mat);
  body.position.y = cfg.h * 0.65;
  body.castShadow = true;
  g.add(body);

  if (kind === 'wolf' || kind === 'bear' || kind === 'night_stalker') {
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), eyeMat);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), eyeMat);
    eyeL.position.set(-cfg.w * 0.22, cfg.h * 0.85, cfg.l * 0.5);
    eyeR.position.set(cfg.w * 0.22, cfg.h * 0.85, cfg.l * 0.5);
    g.add(eyeL, eyeR);
  }
  return g;
}

/**
 * Simulates passive wildlife (deer, rabbits), dangerous predators (wolves, bears),
 * and nocturnal Shadow Stalkers.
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
          attackCd: 0,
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
    if (best.hp === 0) {
      best.mesh.visible = false;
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
        if (a.respawnAt > 0 && now >= a.respawnAt) {
          a.hp = a.maxHp;
          a.x = a.homeX;
          a.z = a.homeZ;
          a.y = getTerrainHeight(this.seed, a.x, a.z);
          a.mesh.position.set(a.x, a.y, a.z);
          a.mesh.visible = true;
          a.respawnAt = 0;
        }
        continue;
      }

      if (a.nightOnly && !isNight) {
        a.mesh.visible = false;
        continue;
      }
      a.mesh.visible = true;
      if (a.attackCd > 0) a.attackCd -= dt;

      const dist = Math.hypot(playerPos.x - a.x, playerPos.z - a.z);
      let vx = 0;
      let vz = 0;

      if (!a.hostile && dist < 12) {
        // Passive animals flee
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
        }
      } else {
        // Gentle idle patrol
        const t = now * 0.0004 + a.homeX;
        const tx = a.homeX + Math.sin(t) * 6;
        const tz = a.homeZ + Math.cos(t) * 6;
        const dHome = Math.hypot(tx - a.x, tz - a.z);
        if (dHome > 0.5) {
          vx = ((tx - a.x) / dHome) * 1.8;
          vz = ((tz - a.z) / dHome) * 1.8;
        }
      }

      if (vx !== 0 || vz !== 0) {
        a.x += vx * dt;
        a.z += vz * dt;
        a.y = Math.max(WATER_LEVEL, getTerrainHeight(this.seed, a.x, a.z));
        a.mesh.position.set(a.x, a.y, a.z);
        a.mesh.rotation.y = Math.atan2(vx, vz);
      }
    }
  }
}

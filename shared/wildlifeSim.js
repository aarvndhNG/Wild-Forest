import { ISLAND_RADIUS, WATER_LEVEL } from './protocol.js';
import { createSeededRng, getTerrainHeight } from './worldMath.js';

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const SPECIES_STATS = {
  rabbit: { hp: 15, hostile: false, nightOnly: false, fleeSpeed: 6.5, wanderSpeed: 1.6, dmg: 0 },
  deer: { hp: 30, hostile: false, nightOnly: false, fleeSpeed: 8.2, wanderSpeed: 2.0, dmg: 0 },
  wolf: { hp: 45, hostile: true, nightOnly: false, chaseSpeed: 6.8, wanderSpeed: 2.1, dmg: 11 },
  bear: { hp: 85, hostile: true, nightOnly: false, chaseSpeed: 5.4, wanderSpeed: 1.7, dmg: 18 },
  night_stalker: { hp: 65, hostile: true, nightOnly: true, chaseSpeed: 7.6, wanderSpeed: 2.4, dmg: 16 },
};

export class WildlifeSim {
  constructor(seed, worldSim, { enemiesEnabled = true, difficulty = 'normal' } = {}) {
    this.seed = seed;
    this.worldSim = worldSim;
    this.enemiesEnabled = enemiesEnabled;
    this.difficulty = difficulty;
    this.mobs = [];
    this.simTime = 0;

    const rng = createSeededRng(seed + 505);
    const spawn = (kind, count) => {
      const cfg = SPECIES_STATS[kind];
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const r = 18 + rng() * (ISLAND_RADIUS - 35);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const y = getTerrainHeight(seed, x, z);
        if (y < WATER_LEVEL + 0.5) continue;

        this.mobs.push({
          id: `${kind}_${i}`,
          kind,
          hostile: cfg.hostile,
          nightOnly: cfg.nightOnly,
          hp: cfg.hp,
          maxHp: cfg.hp,
          x,
          y,
          z,
          rotY: rng() * Math.PI * 2,
          homeX: x,
          homeZ: z,
          state: 'idle',
          stateTimer: 1 + rng() * 3,
          attackCd: 0,
          respawnTimer: 0,
          hurtSeq: 0,
          attackSeq: 0,
          active: !cfg.nightOnly,
        });
      }
    };

    spawn('rabbit', 10);
    spawn('deer', 8);
    if (enemiesEnabled) {
      spawn('wolf', 7);
      spawn('bear', 3);
      spawn('night_stalker', 5);
    }
  }

  _avoidObstacles(m, vx, vz) {
    const speed = Math.hypot(vx, vz);
    if (speed < 0.05) return { vx: 0, vz: 0 };
    const nx = vx / speed;
    const nz = vz / speed;
    const probeX = m.x + nx * 1.4;
    const probeZ = m.z + nz * 1.4;

    // Avoid deep water or steep cliffs
    const probeH = this.worldSim.heightfield.sampleHeight(probeX, probeZ);
    if (probeH < WATER_LEVEL + 0.15 || Math.abs(probeH - m.y) > 1.35) {
      // Turn 90 deg right
      return { vx: -nz * speed * 0.7, vz: nx * speed * 0.7 };
    }

    // Avoid trees, rocks, and structures
    const cols = this.worldSim.spatial.query(probeX, probeZ, 1.4);
    for (const c of cols) {
      const dx = probeX - c.x;
      const dz = probeZ - c.z;
      const r = (c.boundRadius || 0.8) + 0.45;
      if (dx * dx + dz * dz < r * r) {
        const len = Math.max(0.1, Math.hypot(dx, dz));
        return { vx: (dx / len) * speed, vz: (dz / len) * speed };
      }
    }
    return { vx, vz };
  }

  hitMob(mobId, damage) {
    const m = this.mobs.find((x) => x.id === mobId);
    if (!m || m.hp <= 0 || !m.active) return null;
    m.hp = Math.max(0, m.hp - damage);
    m.hurtSeq += 1;
    if (m.hp === 0) {
      m.state = 'dead';
      m.respawnTimer = 35;
      return { id: m.id, kind: m.kind, killed: true, hp: 0, maxHp: m.maxHp };
    }
    return { id: m.id, kind: m.kind, killed: false, hp: m.hp, maxHp: m.maxHp };
  }

  hitNearest(pos, damage, maxDist = 4.2) {
    let best = null;
    let bestDist = maxDist;
    for (const m of this.mobs) {
      if (m.hp <= 0 || !m.active) continue;
      const d = Math.hypot(m.x - pos.x, m.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if (!best) return null;
    return this.hitMob(best.id, damage);
  }

  step(dt, players, worldTime, onPlayerDamaged) {
    this.simTime += dt;
    const isNight = worldTime >= 19 || worldTime < 5.5;
    const dmgScale = this.difficulty === 'hard' ? 1.5 : this.difficulty === 'easy' ? 0.6 : 1.0;

    for (const m of this.mobs) {
      if (m.hp <= 0) {
        if (m.respawnTimer > 0) {
          m.respawnTimer -= dt;
          if (m.respawnTimer <= 0) {
            m.hp = m.maxHp;
            m.x = m.homeX;
            m.z = m.homeZ;
            m.y = getTerrainHeight(this.seed, m.x, m.z);
            m.state = 'idle';
            m.respawnTimer = 0;
          }
        }
        continue;
      }

      if (m.nightOnly && !isNight) {
        m.active = false;
        continue;
      }
      m.active = true;
      if (m.attackCd > 0) m.attackCd -= dt;

      // Nearest alive player
      let nearest = null;
      let dist = Infinity;
      for (const p of players) {
        if (!p.alive) continue;
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        if (d < dist) {
          dist = d;
          nearest = p;
        }
      }

      const cfg = SPECIES_STATS[m.kind];
      let rawVx = 0;
      let rawVz = 0;

      if (!m.hostile && nearest && dist < 12) {
        m.state = 'flee';
        const d = Math.max(0.1, dist);
        rawVx = ((m.x - nearest.x) / d) * cfg.fleeSpeed;
        rawVz = ((m.z - nearest.z) / d) * cfg.fleeSpeed;
      } else if (m.hostile && this.enemiesEnabled && nearest && dist < (isNight ? 24 : 14)) {
        if (m.hp < m.maxHp * 0.22) {
          m.state = 'retreat';
          const d = Math.max(0.1, dist);
          rawVx = ((m.x - nearest.x) / d) * cfg.chaseSpeed * 0.95;
          rawVz = ((m.z - nearest.z) / d) * cfg.chaseSpeed * 0.95;
        } else if (dist > 1.85) {
          m.state = dist > 8.5 && (m.kind === 'wolf' || m.kind === 'night_stalker') ? 'stalk' : 'attack';
          const spd = m.state === 'stalk' ? cfg.chaseSpeed * 0.6 : cfg.chaseSpeed;
          rawVx = ((nearest.x - m.x) / dist) * spd;
          rawVz = ((nearest.z - m.z) / dist) * spd;
        } else {
          m.state = 'attack';
          if (m.attackCd <= 0) {
            m.attackCd = 1.4;
            m.attackSeq += 1;
            onPlayerDamaged?.(nearest, Math.round(cfg.dmg * dmgScale), m.kind);
          }
        }
      } else {
        m.stateTimer -= dt;
        if (m.stateTimer <= 0) {
          m.state = m.state === 'graze' ? 'idle' : 'graze';
          m.stateTimer = 2.0 + ((this.simTime * 1.7 + m.homeX) % 3.5);
        }
        if (m.state === 'idle') {
          const t = this.simTime * 0.4 + m.homeX;
          const tx = m.homeX + Math.sin(t) * 6;
          const tz = m.homeZ + Math.cos(t) * 6;
          const dHome = Math.hypot(tx - m.x, tz - m.z);
          if (dHome > 0.6) {
            rawVx = ((tx - m.x) / dHome) * cfg.wanderSpeed;
            rawVz = ((tz - m.z) / dHome) * cfg.wanderSpeed;
          }
        }
      }

      const { vx, vz } = this._avoidObstacles(m, rawVx, rawVz);
      const speed = Math.hypot(vx, vz);
      if (speed > 0.08) {
        m.x += vx * dt;
        m.z += vz * dt;
        m.y = Math.max(WATER_LEVEL, getTerrainHeight(this.seed, m.x, m.z));
        m.rotY = lerpAngle(m.rotY, Math.atan2(vx, vz), Math.min(1, dt * 6.5));
      }
    }
  }

  serializeMobs() {
    return this.mobs.map((m) => ({
      id: m.id,
      kind: m.kind,
      x: Math.round(m.x * 100) / 100,
      y: Math.round(m.y * 100) / 100,
      z: Math.round(m.z * 100) / 100,
      rotY: Math.round(m.rotY * 1000) / 1000,
      state: m.state,
      hp: m.hp,
      maxHp: m.maxHp,
      active: m.active,
      hurtSeq: m.hurtSeq,
      attackSeq: m.attackSeq,
    }));
  }
}

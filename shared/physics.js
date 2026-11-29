import { ISLAND_RADIUS, VEHICLE_SPECS, WATER_LEVEL } from './protocol.js';
import { generateWorldProps, getTerrainHeight, getWaveHeight } from './worldMath.js';

export const FIXED_DT = 1 / 60;
export const PLAYER_RADIUS = 0.42;
export const PLAYER_HEIGHT = 1.8;
export const MAX_SLOPE_COS = Math.cos((45 * Math.PI) / 180); // ~0.7071 (45 deg)
export const STEP_UP_HEIGHT = 0.4;

/**
 * Precomputed heightfield grid with bilinear interpolation and surface normals.
 */
export class HeightfieldGrid {
  constructor(seed, halfExtent = ISLAND_RADIUS + 50, step = 2.0) {
    this.seed = seed;
    this.halfExtent = halfExtent;
    this.step = step;
    this.size = Math.floor((halfExtent * 2) / step) + 1;
    this.data = new Float32Array(this.size * this.size);

    for (let gz = 0; gz < this.size; gz++) {
      const z = -halfExtent + gz * step;
      for (let gx = 0; gx < this.size; gx++) {
        const x = -halfExtent + gx * step;
        this.data[gz * this.size + gx] = getTerrainHeight(seed, x, z);
      }
    }
  }

  sampleHeight(x, z) {
    const fx = Math.max(0, Math.min(this.size - 1.001, (x + this.halfExtent) / this.step));
    const fz = Math.max(0, Math.min(this.size - 1.001, (z + this.halfExtent) / this.step));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;

    const i00 = iz * this.size + ix;
    const h00 = this.data[i00];
    const h10 = this.data[i00 + 1];
    const h01 = this.data[i00 + this.size];
    const h11 = this.data[i00 + this.size + 1];

    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * tz;
  }

  sampleNormal(x, z) {
    const eps = 0.5;
    const hL = this.sampleHeight(x - eps, z);
    const hR = this.sampleHeight(x + eps, z);
    const hD = this.sampleHeight(x, z - eps);
    const hU = this.sampleHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }
}

/**
 * Spatial hash grid for fast static collider queries (trees, rocks, structures).
 */
export class SpatialHash {
  constructor(cellSize = 8) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.byId = new Map();
  }

  _key(cx, cz) {
    return `${cx},${cz}`;
  }

  insert(col) {
    if (col.id && this.byId.has(col.id)) {
      this.remove(col.id);
    }
    const r = col.boundRadius || 2.5;
    const minCx = Math.floor((col.x - r) / this.cellSize);
    const maxCx = Math.floor((col.x + r) / this.cellSize);
    const minCz = Math.floor((col.z - r) / this.cellSize);
    const maxCz = Math.floor((col.z + r) / this.cellSize);

    const keys = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = this._key(cx, cz);
        let bucket = this.cells.get(k);
        if (!bucket) {
          bucket = [];
          this.cells.set(k, bucket);
        }
        bucket.push(col);
        keys.push(k);
      }
    }
    if (col.id) {
      this.byId.set(col.id, { col, keys });
    }
  }

  remove(id) {
    const entry = this.byId.get(id);
    if (!entry) return;
    for (const k of entry.keys) {
      const bucket = this.cells.get(k);
      if (!bucket) continue;
      const idx = bucket.indexOf(entry.col);
      if (idx !== -1) bucket.splice(idx, 1);
      if (bucket.length === 0) this.cells.delete(k);
    }
    this.byId.delete(id);
  }

  query(x, z, radius) {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);

    const seen = new Set();
    const out = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(this._key(cx, cz));
        if (!bucket) continue;
        for (const col of bucket) {
          if (!seen.has(col)) {
            seen.add(col);
            out.push(col);
          }
        }
      }
    }
    return out;
  }
}

export function createPhysicsWorld(seed) {
  const heightfield = new HeightfieldGrid(seed);
  const spatial = new SpatialHash(8);
  const props = generateWorldProps(seed);

  for (const t of props.trees) {
    spatial.insert({
      id: `tree_${t.index}`,
      kind: 'cylinder',
      propIndex: t.index,
      x: t.x,
      z: t.z,
      radius: 0.42 * t.s,
      minY: t.y - 0.5,
      maxY: t.y + 5.5 * t.s,
      crownCenterY: t.y + 4.1 * t.s,
      crownRadius: 2.0 * t.s,
      boundRadius: 2.1 * t.s,
    });
  }

  for (const r of props.rocks) {
    spatial.insert({
      id: `rock_${r.index}`,
      kind: 'ellipsoid',
      propIndex: r.index,
      x: r.x,
      z: r.z,
      rx: 1.15 * r.s,
      rz: 0.95 * r.s,
      minY: r.y - 0.5,
      maxY: r.y + 1.4 * r.s,
      boundRadius: 1.3 * r.s,
    });
  }

  return {
    seed,
    heightfield,
    spatial,
    addStructureCollider(s) {
      if (!s || !s.id) return;
      if (s.type === 'campfire' || s.type === 'roof') return;
      if (s.type === 'door' && s.open) {
        spatial.remove(s.id);
        return;
      }
      const halfW = s.type === 'door' ? 0.9 : s.type === 'chest' ? 0.6 : 1.8;
      const halfD = s.type === 'wall' || s.type === 'door' ? 0.2 : s.type === 'chest' ? 0.45 : 1.8;
      const maxY = s.type === 'foundation' ? s.y + 0.36 : s.type === 'chest' ? s.y + 0.85 : s.y + 2.85;
      spatial.insert({
        id: s.id,
        kind: 'obb',
        x: s.x,
        z: s.z,
        halfW,
        halfD,
        rotY: s.rotY || 0,
        minY: s.y - 0.3,
        maxY,
        boundRadius: Math.hypot(halfW, halfD) + 0.2,
      });
    },
    removeStructureCollider(id) {
      spatial.remove(id);
    },
  };
}

function resolveHorizontalCollisions(state, worldSim) {
  const nearby = worldSim.spatial.query(state.x, state.z, PLAYER_RADIUS + 2.5);
  for (const col of nearby) {
    if (state.y + PLAYER_HEIGHT <= col.minY || state.y >= col.maxY) continue;

    // Step-up check for low obstacles like foundations (<= 0.4m)
    const stepDelta = col.maxY - state.y;
    if (stepDelta > 0 && stepDelta <= STEP_UP_HEIGHT && state.vy <= 0.1) {
      state.y = col.maxY;
      state.vy = 0;
      state.onGround = true;
      continue;
    }

    if (col.kind === 'cylinder') {
      const dx = state.x - col.x;
      const dz = state.z - col.z;
      const minD = PLAYER_RADIUS + col.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        const push = minD - d;
        state.x += (dx / d) * push;
        state.z += (dz / d) * push;
      }
    } else if (col.kind === 'ellipsoid') {
      const dx = state.x - col.x;
      const dz = state.z - col.z;
      const rx = col.rx + PLAYER_RADIUS;
      const rz = col.rz + PLAYER_RADIUS;
      const normD2 = (dx * dx) / (rx * rx) + (dz * dz) / (rz * rz);
      if (normD2 < 1 && normD2 > 1e-8) {
        const scale = 1 / Math.sqrt(normD2);
        state.x = col.x + dx * scale;
        state.z = col.z + dz * scale;
      }
    } else if (col.kind === 'obb') {
      const cosR = Math.cos(-col.rotY);
      const sinR = Math.sin(-col.rotY);
      const lx = (state.x - col.x) * cosR - (state.z - col.z) * sinR;
      const lz = (state.x - col.x) * sinR + (state.z - col.z) * cosR;

      const cx = Math.max(-col.halfW, Math.min(col.halfW, lx));
      const cz = Math.max(-col.halfD, Math.min(col.halfD, lz));
      const dx = lx - cx;
      const dz = lz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < PLAYER_RADIUS * PLAYER_RADIUS) {
        let pushLx = 0;
        let pushLz = 0;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const p = PLAYER_RADIUS - d;
          pushLx = (dx / d) * p;
          pushLz = (dz / d) * p;
        } else {
          // Inside box center fallback
          pushLz = col.halfD + PLAYER_RADIUS - Math.abs(lz);
        }
        const cosW = Math.cos(col.rotY);
        const sinW = Math.sin(col.rotY);
        state.x += pushLx * cosW - pushLz * sinW;
        state.z += pushLx * sinW + pushLz * cosW;
      }
    }
  }
}

export function createPlayerPhysicsState(seed, x = 0, z = 0) {
  const y = getTerrainHeight(seed, x, z);
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    onGround: true,
    inWater: false,
    submerged: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    oxygen: 100,
    anim: 'idle',
    fallDamage: 0,
  };
}

/**
 * Pure deterministic 60Hz character controller step.
 * Handles acceleration/deceleration, coyote time, jump buffer, 45-deg slope sliding,
 * static colliders, swimming/oxygen, fall damage, and standing on a moving boat.
 */
export function stepPlayerPhysics(state, input, worldSim, dt = FIXED_DT) {
  state.fallDamage = 0;

  // Carry player with a moving boat if standing on its deck
  if (input.boatCarry) {
    state.x += input.boatCarry.dx || 0;
    state.z += input.boatCarry.dz || 0;
  }

  const groundY = worldSim.heightfield.sampleHeight(state.x, state.z);
  const normal = worldSim.heightfield.sampleNormal(state.x, state.z);
  const waterDepth = WATER_LEVEL - state.y;
  state.inWater = groundY < WATER_LEVEL - 0.55 && state.y <= WATER_LEVEL + 0.15;
  state.submerged = state.y + 1.55 < WATER_LEVEL;

  if (state.onGround) state.coyoteTimer = 0.12;
  else state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);

  if (input.jumpPressed) state.jumpBufferTimer = 0.12;
  else state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);

  const forward = (input.forward || 0);
  const strafe = (input.strafe || 0);
  const sprinting = Boolean(input.sprint && input.canSprint && !state.inWater);

  const moveX = -Math.sin(input.yaw || 0) * forward + Math.cos(input.yaw || 0) * strafe;
  const moveZ = -Math.cos(input.yaw || 0) * forward - Math.sin(input.yaw || 0) * strafe;
  const moveLen = Math.hypot(moveX, moveZ);

  const maxSpeed = (state.inWater ? 4.8 : sprinting ? 10.5 : 6.2) * (input.weather === 'snow' && !state.inWater ? 0.82 : 1.0);
  const accel = state.inWater ? 14 : state.onGround ? 42 : 14;
  const friction = state.inWater ? 5 : state.onGround ? 12 : 2;

  if (moveLen > 0.01) {
    const dirX = moveX / moveLen;
    const dirZ = moveZ / moveLen;
    state.vx += dirX * accel * dt;
    state.vz += dirZ * accel * dt;
    const horizSpd = Math.hypot(state.vx, state.vz);
    if (horizSpd > maxSpeed) {
      state.vx = (state.vx / horizSpd) * maxSpeed;
      state.vz = (state.vz / horizSpd) * maxSpeed;
    }
    state.anim = state.inWater ? 'swim' : sprinting ? 'sprint' : 'walk';
  } else {
    const decay = Math.exp(-friction * dt);
    state.vx *= decay;
    state.vz *= decay;
    state.anim = state.inWater ? 'swim' : 'idle';
  }

  // Oxygen & buoyancy in water vs gravity/jump on land
  if (state.inWater) {
    const targetWaterY = WATER_LEVEL - 0.85;
    const buoyancy = (targetWaterY - state.y) * 14;
    state.vy += buoyancy * dt;
    state.vy *= Math.exp(-4.5 * dt);
    if (input.jumpHeld) state.vy += 12 * dt;

    if (state.submerged) state.oxygen = Math.max(0, state.oxygen - 12 * dt);
    else state.oxygen = Math.min(100, state.oxygen + 28 * dt);
  } else {
    state.oxygen = Math.min(100, state.oxygen + 35 * dt);
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      state.vy = 8.4;
      state.onGround = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
    }
    state.vy -= 22 * dt;
  }

  // Slope limit (~45 deg): slide down steep hills
  if (state.onGround && !state.inWater && normal.y < MAX_SLOPE_COS) {
    state.vx += normal.x * 18 * dt;
    state.vz += normal.z * 18 * dt;
  }

  state.x += state.vx * dt;
  state.y += state.vy * dt;
  state.z += state.vz * dt;

  const limit = ISLAND_RADIUS + 30;
  state.x = Math.max(-limit, Math.min(limit, state.x));
  state.z = Math.max(-limit, Math.min(limit, state.z));

  resolveHorizontalCollisions(state, worldSim);

  const newGroundY = worldSim.heightfield.sampleHeight(state.x, state.z);
  const deckY = input.boatDeckY !== undefined && input.boatDeckY !== null ? input.boatDeckY : -999;
  const floorY = Math.max(newGroundY, deckY);

  if (!state.inWater && state.y <= floorY) {
    if (!state.onGround && state.vy < -14) {
      state.fallDamage = Math.round((Math.abs(state.vy) - 14) * 3.5);
    }
    state.y = floorY;
    state.vy = 0;
    state.onGround = true;
  } else if (state.y > floorY + 0.08) {
    state.onGround = false;
  }

  return state;
}

/**
 * Spring-arm camera raycast against terrain and static colliders so camera never clips.
 */
export function raycastSpringArm(origin, desired, worldSim, steps = 14) {
  let outX = desired.x;
  let outY = desired.y;
  let outZ = desired.z;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = origin.x + (desired.x - origin.x) * t;
    const py = origin.y + (desired.y - origin.y) * t;
    const pz = origin.z + (desired.z - origin.z) * t;

    const minGround = worldSim.heightfield.sampleHeight(px, pz) + 0.45;
    if (py < minGround) {
      const prevT = Math.max(0.15, (i - 1) / steps);
      outX = origin.x + (desired.x - origin.x) * prevT;
      outY = Math.max(minGround, origin.y + (desired.y - origin.y) * prevT);
      outZ = origin.z + (desired.z - origin.z) * prevT;
      break;
    }

    const cols = worldSim.spatial.query(px, pz, 2.4);
    let hit = false;
    for (const c of cols) {
      if (c.kind === 'cylinder') {
        if (py >= c.minY && py <= c.maxY && Math.hypot(px - c.x, pz - c.z) < c.radius + 0.35) {
          hit = true;
        } else if (c.crownRadius) {
          const dy = py - c.crownCenterY;
          if (Math.hypot(px - c.x, dy, pz - c.z) < c.crownRadius) hit = true;
        }
      } else if (c.kind === 'ellipsoid' && py >= c.minY && py <= c.maxY + 0.35) {
        const nx = (px - c.x) / (c.rx + 0.35);
        const nz = (pz - c.z) / (c.rz + 0.35);
        if (nx * nx + nz * nz < 1.0) hit = true;
      } else if (c.kind === 'obb' && py >= c.minY && py <= c.maxY + 0.35) {
        const dx = px - c.x;
        const dz = pz - c.z;
        const cosR = Math.cos(-(c.rotY || 0));
        const sinR = Math.sin(-(c.rotY || 0));
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < c.halfW + 0.35 && Math.abs(lz) < c.halfD + 0.35) hit = true;
      }
      if (hit) break;
    }
    if (hit) {
      const prevT = Math.max(0.2, (i - 1) / steps);
      outX = origin.x + (desired.x - origin.x) * prevT;
      outY = origin.y + (desired.y - origin.y) * prevT;
      outZ = origin.z + (desired.z - origin.z) * prevT;
      break;
    }
  }

  return { x: outX, y: outY, z: outZ };
}

export function createVehiclePhysicsState(v) {
  return {
    id: v.id,
    type: v.type,
    x: v.x,
    y: v.y,
    z: v.z,
    vx: 0,
    vy: 0,
    vz: 0,
    rotY: v.rotY || 0,
    pitch: 0,
    roll: 0,
    lean: 0,
    steerAngle: 0,
    rpm: 0,
    fuel: v.fuel ?? 100,
    hp: v.hp ?? 100,
    grounded: true,
    crashed: false,
    crashDamage: 0,
  };
}

function resolveVehicleObstacleCollisions(v, radius, worldSim) {
  v.crashDamage = 0;
  const nearby = worldSim.spatial.query(v.x, v.z, radius + 2.0);
  for (const col of nearby) {
    if (v.y + 1.8 <= col.minY || v.y >= col.maxY) continue;
    let dx = 0;
    let dz = 0;
    let hit = false;

    if (col.kind === 'cylinder') {
      const rx = v.x - col.x;
      const rz = v.z - col.z;
      const minD = radius + col.radius;
      const d2 = rx * rx + rz * rz;
      if (d2 < minD * minD && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        dx = (rx / d) * (minD - d);
        dz = (rz / d) * (minD - d);
        hit = true;
      }
    } else if (col.kind === 'ellipsoid') {
      const rx = v.x - col.x;
      const rz = v.z - col.z;
      const ex = col.rx + radius;
      const ez = col.rz + radius;
      const nd2 = (rx * rx) / (ex * ex) + (rz * rz) / (ez * ez);
      if (nd2 < 1 && nd2 > 1e-8) {
        const sc = 1 / Math.sqrt(nd2) - 1;
        dx = rx * sc;
        dz = rz * sc;
        hit = true;
      }
    } else if (col.kind === 'obb') {
      const rx = v.x - col.x;
      const rz = v.z - col.z;
      const minD = radius + Math.max(col.halfW, col.halfD) * 0.7;
      const d2 = rx * rx + rz * rz;
      if (d2 < minD * minD && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        dx = (rx / d) * (minD - d);
        dz = (rz / d) * (minD - d);
        hit = true;
      }
    }

    if (hit) {
      v.x += dx;
      v.z += dz;
      const impactSpeed = Math.hypot(v.vx, v.vz);
      if (impactSpeed > 15) {
        v.crashDamage = Math.round((impactSpeed - 15) * 1.6);
        v.hp = Math.max(0, v.hp - v.crashDamage);
      }
      v.vx *= 0.35;
      v.vz *= 0.35;
    }
  }
}

/**
 * 2-wheel raycast suspension physics for Motorbike & Bicycle.
 */
export function stepLandVehiclePhysics(v, input, worldSim, weather = 'clear', dt = FIXED_DT) {
  const spec = VEHICLE_SPECS[v.type];
  const throttle = input.throttle || 0;
  const steer = input.steer || 0;
  const brake = Boolean(input.brake);
  const boosting = Boolean(input.boost) && (!spec.usesFuel || v.fuel > 0) && (!spec.usesStamina || input.stamina > 5);

  const sinY = Math.sin(v.rotY);
  const cosY = Math.cos(v.rotY);
  const rightX = cosY;
  const rightZ = -sinY;

  let forwardSpeed = v.vx * sinY + v.vz * cosY;
  let lateralSpeed = v.vx * rightX + v.vz * rightZ;

  // 2-wheel heightfield raycast (front & rear)
  const halfWB = spec.wheelBase * 0.5;
  const frontH = worldSim.heightfield.sampleHeight(v.x + sinY * halfWB, v.z + cosY * halfWB);
  const rearH = worldSim.heightfield.sampleHeight(v.x - sinY * halfWB, v.z - cosY * halfWB);
  const targetY = (frontH + rearH) * 0.5;
  const slopePitch = Math.atan2(frontH - rearH, spec.wheelBase);

  v.grounded = v.y <= targetY + 0.18;

  if (v.grounded) {
    v.y = targetY;
    if (v.vy < -12) {
      const hardLand = Math.round((Math.abs(v.vy) - 12) * 2);
      v.hp = Math.max(0, v.hp - hardLand);
    }
    v.vy = 0;
    v.pitch += (-slopePitch - v.pitch) * Math.min(1, dt * 12);

    const hasEnergy = (!spec.usesFuel || v.fuel > 0) && (v.hp > 0);
    const weatherGrip = weather === 'snow' ? 0.65 : weather === 'storm' || weather === 'rain' ? 0.78 : 1.0;

    // Torque curve + slope gravity + aerodynamic drag + rolling resistance
    const maxSpd = boosting ? spec.boostSpeed : spec.maxSpeed;
    const torqueRatio = Math.max(0.15, 1 - Math.abs(forwardSpeed) / (maxSpd * 1.1));
    const driveForce = hasEnergy && throttle !== 0
      ? throttle * (spec.power / spec.mass) * (boosting ? spec.boostMultiplier : 1) * torqueRatio
      : 0;
    const slopeGravity = -Math.sin(slopePitch) * 14.0;
    const drag = -spec.drag * forwardSpeed * Math.abs(forwardSpeed);
    const rolling = -spec.rollingFriction * Math.sign(forwardSpeed) * (Math.abs(forwardSpeed) > 0.2 ? 1 : 0);

    forwardSpeed += (driveForce + slopeGravity + drag + rolling) * dt;
    if (brake) {
      forwardSpeed *= Math.exp(-7.5 * dt);
    }
    forwardSpeed = Math.max(-maxSpd * 0.35, Math.min(maxSpd, forwardSpeed));

    // Lateral grip (reduced in rain/snow)
    lateralSpeed *= Math.exp(-spec.lateralGrip * weatherGrip * dt);

    // Steering & lean
    const turnFactor = Math.min(1, Math.abs(forwardSpeed) / 3.5);
    const revSign = forwardSpeed >= -0.2 ? 1 : -1;
    v.steerAngle = steer * 0.45;
    v.rotY += steer * 2.3 * turnFactor * revSign * weatherGrip * dt;
    v.lean += (steer * 0.32 * turnFactor - v.lean) * Math.min(1, dt * 9);
    v.roll = v.lean;

    if (spec.usesFuel && throttle !== 0 && hasEnergy) {
      const load = 0.6 + Math.abs(throttle) * 0.7 + (boosting ? 1.1 : 0);
      v.fuel = Math.max(0, v.fuel - load * dt);
    }
  } else {
    // Airborne
    v.vy -= 22 * dt;
    v.y += v.vy * dt;
    v.pitch += (throttle * 0.35 - v.pitch) * dt * 2;
  }

  const nSin = Math.sin(v.rotY);
  const nCos = Math.cos(v.rotY);
  const isBeached = targetY >= WATER_LEVEL - 0.15;
  const windPushX = weather === 'storm' ? 1.8 : weather === 'rain' ? 0.6 : 0;
  const windPushZ = weather === 'storm' ? 1.1 : 0;
  v.vx = nSin * forwardSpeed + nCos * lateralSpeed;
  v.vz = nCos * forwardSpeed - nSin * lateralSpeed;
  v.x += (v.vx + (isBeached ? 0 : windPushX)) * dt;
  v.z += (v.vz + (isBeached ? 0 : windPushZ)) * dt;

  // Deep water slowdown
  if (targetY < WATER_LEVEL - 0.6) {
    v.vx *= 0.88;
    v.vz *= 0.88;
  }

  const limit = ISLAND_RADIUS + 35;
  v.x = Math.max(-limit, Math.min(limit, v.x));
  v.z = Math.max(-limit, Math.min(limit, v.z));

  resolveVehicleObstacleCollisions(v, 0.85, worldSim);
  v.rpm = Math.min(1.4, Math.abs(forwardSpeed) / spec.maxSpeed + (Math.abs(throttle) * 0.2));
  return { forwardSpeed, boosting };
}

/**
 * 4-point buoyancy boat physics against shared getWaveHeight(x, z, t, weather).
 */
export function stepBoatPhysics(v, input, worldSim, timeSec, weather = 'clear', dt = FIXED_DT) {
  const spec = VEHICLE_SPECS.boat;
  const throttle = input.throttle || 0;
  const steer = input.steer || 0;
  const boosting = Boolean(input.boost) && v.fuel > 0;

  const sinY = Math.sin(v.rotY);
  const cosY = Math.cos(v.rotY);
  const rightX = cosY;
  const rightZ = -sinY;

  // 4 hull sample points for buoyancy pitch & roll
  const hw = spec.halfWidth;
  const hl = spec.halfLength;
  const wFL = getWaveHeight(v.x + sinY * hl - rightX * hw, v.z + cosY * hl - rightZ * hw, timeSec, weather);
  const wFR = getWaveHeight(v.x + sinY * hl + rightX * hw, v.z + cosY * hl + rightZ * hw, timeSec, weather);
  const wRL = getWaveHeight(v.x - sinY * hl - rightX * hw, v.z - cosY * hl - rightZ * hw, timeSec, weather);
  const wRR = getWaveHeight(v.x - sinY * hl + rightX * hw, v.z - cosY * hl + rightZ * hw, timeSec, weather);

  const avgWaveY = (wFL + wFR + wRL + wRR) * 0.25;
  const wavePitch = Math.atan2((wFL + wFR) * 0.5 - (wRL + wRR) * 0.5, spec.halfLength * 2);
  const waveRoll = Math.atan2((wFR + wRR) * 0.5 - (wFL + wRL) * 0.5, spec.halfWidth * 2);

  let forwardSpeed = v.vx * sinY + v.vz * cosY;
  let lateralSpeed = v.vx * rightX + v.vz * rightZ;

  const groundY = worldSim.heightfield.sampleHeight(v.x, v.z);
  const isBeached = groundY > avgWaveY - 0.35;

  if (isBeached) {
    // High ground friction when hull scrapes sand/shore, no teleporting
    forwardSpeed *= Math.exp(-8.5 * dt);
    lateralSpeed *= Math.exp(-12 * dt);
    v.y = Math.max(avgWaveY - 0.15, groundY - 0.05);
  } else {
    const planingLift = Math.min(0.28, Math.abs(forwardSpeed) * 0.012);
    const targetY = avgWaveY - 0.16 + planingLift;
    v.vy += (targetY - v.y) * 18 * dt;
    v.vy *= Math.exp(-6 * dt);
    v.y += v.vy * dt;

    const maxSpd = boosting ? spec.boostSpeed : spec.maxSpeed;
    const thrust = v.fuel > 0 && v.hp > 0 && throttle !== 0
      ? throttle * (spec.power / spec.mass) * (boosting ? spec.boostMultiplier : 1)
      : 0;
    const waterDrag = -spec.drag * forwardSpeed * Math.abs(forwardSpeed) - 0.45 * forwardSpeed;
    forwardSpeed += (thrust + waterDrag) * dt;
    forwardSpeed = Math.max(-maxSpd * 0.35, Math.min(maxSpd, forwardSpeed));

    lateralSpeed *= Math.exp(-spec.keelResistance * dt);

    const rudderAuthority = Math.min(1, Math.abs(forwardSpeed) / 2.5 + 0.15);
    v.rotY += steer * 1.65 * rudderAuthority * dt;
    v.pitch += (-wavePitch - forwardSpeed * 0.01 + -v.pitch) * Math.min(1, dt * 6);
    v.roll += (waveRoll + steer * 0.14 - v.roll) * Math.min(1, dt * 6);

    if (throttle !== 0 && v.fuel > 0) {
      v.fuel = Math.max(0, v.fuel - (0.7 + (boosting ? 1.1 : 0)) * dt);
    }
  }

  const nSin = Math.sin(v.rotY);
  const nCos = Math.cos(v.rotY);
  const windPushX = weather === 'storm' ? 1.8 : weather === 'rain' ? 0.6 : 0;
  const windPushZ = weather === 'storm' ? 1.1 : 0;
  v.vx = nSin * forwardSpeed + nCos * lateralSpeed;
  v.vz = nCos * forwardSpeed - nSin * lateralSpeed;
  v.x += (v.vx + (isBeached ? 0 : windPushX)) * dt;
  v.z += (v.vz + (isBeached ? 0 : windPushZ)) * dt;

  const limit = ISLAND_RADIUS + 55;
  v.x = Math.max(-limit, Math.min(limit, v.x));
  v.z = Math.max(-limit, Math.min(limit, v.z));

  resolveVehicleObstacleCollisions(v, 1.35, worldSim);
  v.rpm = Math.min(1.4, Math.abs(forwardSpeed) / spec.maxSpeed + (Math.abs(throttle) * 0.15));
  return { forwardSpeed, boosting, isBeached };
}


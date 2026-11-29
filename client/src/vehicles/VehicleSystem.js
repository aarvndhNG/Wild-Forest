import * as THREE from 'three';
import { VEHICLE_SPECS } from '../../../shared/protocol.js';
import {
  FIXED_DT,
  createVehiclePhysicsState,
  stepBoatPhysics,
  stepLandVehiclePhysics,
} from '../../../shared/physics.js';

function createSpokedWheel(radius = 0.36, tube = 0.085, spokesCount = 6) {
  const wg = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.75 });

  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 18), tireMat);
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  const spokeGeo = new THREE.CylinderGeometry(0.014, 0.014, radius * 1.9, 5);
  for (let i = 0; i < spokesCount; i++) {
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.rotation.x = (i / spokesCount) * Math.PI;
    wg.add(sp);
  }
  return wg;
}

function buildMotorbikeMesh() {
  const g = new THREE.Group();
  const paintMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.3, metalness: 0.45 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.85 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

  // Rounded tank & engine block
  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.45, 5, 10), paintMat);
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0, 0.86, 0.25);
  tank.castShadow = true;

  const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.42, 8), chromeMat);
  engine.position.set(0, 0.56, 0.05);

  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.48, 4, 8), darkMat);
  seat.rotation.x = Math.PI / 2;
  seat.scale.set(1, 1, 0.55);
  seat.position.set(0, 0.84, -0.32);

  // Twin exhaust pipes
  const exhaustGeo = new THREE.CylinderGeometry(0.045, 0.055, 0.95, 7);
  exhaustGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exhaustGeo, chromeMat);
  exL.position.set(-0.22, 0.42, -0.45);
  const exR = new THREE.Mesh(exhaustGeo, chromeMat);
  exR.position.set(0.22, 0.42, -0.45);

  // Steering fork + handlebars + mirrors + headlight
  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.82, 0.65);

  const forkGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.68, 6);
  const forkL = new THREE.Mesh(forkGeo, chromeMat);
  forkL.position.set(-0.14, -0.18, 0.06);
  forkL.rotation.x = -0.25;
  const forkR = new THREE.Mesh(forkGeo, chromeMat);
  forkR.position.set(0.14, -0.18, 0.06);
  forkR.rotation.x = -0.25;

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 6), chromeMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.22, -0.02);

  const mirrorGeo = new THREE.BoxGeometry(0.14, 0.08, 0.03);
  const mirL = new THREE.Mesh(mirrorGeo, chromeMat);
  mirL.position.set(-0.36, 0.34, 0.02);
  const mirR = new THREE.Mesh(mirrorGeo, chromeMat);
  mirR.position.set(0.36, 0.34, 0.02);

  const headlight = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  headlight.position.set(0, 0.12, 0.16);

  const spot = new THREE.SpotLight(0xfef9c3, 4.5, 28, Math.PI / 5, 0.5, 1.2);
  spot.position.set(0, 0.12, 0.2);
  spot.target.position.set(0, -0.4, 8);
  steerPivot.add(forkL, forkR, handlebar, mirL, mirR, headlight, spot, spot.target);

  const wheelF = createSpokedWheel(0.34, 0.09, 6);
  wheelF.position.set(0, -0.44, 0.16);
  steerPivot.add(wheelF);

  const wheelR = createSpokedWheel(0.36, 0.1, 6);
  wheelR.position.set(0, 0.38, -0.76);

  g.add(tank, engine, seat, exL, exR, steerPivot, wheelR);
  return { root: g, wheels: [wheelF, wheelR], steerPivot, crankPivot: null, propPivot: null };
}

function buildBicycleMesh() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });

  const makeTube = (len, r = 0.028) => new THREE.CylinderGeometry(r, r, len, 6);
  const topTube = new THREE.Mesh(makeTube(0.85), frameMat);
  topTube.rotation.x = Math.PI / 2;
  topTube.position.set(0, 0.88, 0.05);

  const downTube = new THREE.Mesh(makeTube(0.95), frameMat);
  downTube.rotation.x = 0.95;
  downTube.position.set(0, 0.62, 0.12);

  const seatTube = new THREE.Mesh(makeTube(0.65), frameMat);
  seatTube.position.set(0, 0.68, -0.25);

  const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.18, 4, 6), darkMat);
  saddle.rotation.x = Math.PI / 2;
  saddle.scale.set(1, 1, 0.45);
  saddle.position.set(0, 1.03, -0.28);

  const crankPivot = new THREE.Group();
  crankPivot.position.set(0, 0.38, -0.18);
  const chainRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.015, 6, 12), darkMat);
  chainRing.rotation.y = Math.PI / 2;
  const pedalBar = new THREE.Mesh(makeTube(0.32, 0.016), darkMat);
  crankPivot.add(chainRing, pedalBar);

  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.84, 0.48);
  const stem = new THREE.Mesh(makeTube(0.75, 0.026), frameMat);
  stem.position.set(0, -0.12, 0.05);
  stem.rotation.x = -0.22;
  const handle = new THREE.Mesh(makeTube(0.76, 0.022), darkMat);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0, 0.24, -0.02);

  const wheelF = createSpokedWheel(0.35, 0.055, 8);
  wheelF.position.set(0, -0.46, 0.14);
  steerPivot.add(stem, handle, wheelF);

  const wheelR = createSpokedWheel(0.35, 0.055, 8);
  wheelR.position.set(0, 0.38, -0.68);

  g.add(topTube, downTube, seatTube, saddle, crankPivot, steerPivot, wheelR);
  return { root: g, wheels: [wheelF, wheelR], steerPivot, crankPivot, propPivot: null };
}

function createLoftedBoatHullGeometry() {
  // Custom lofted V-hull with pointed flared bow and flat transom stern
  const stations = [
    { z: -2.2, w: 0.95, yBottom: -0.08, yTop: 0.62 },
    { z: -0.8, w: 1.18, yBottom: -0.14, yTop: 0.68 },
    { z: 0.8, w: 1.12, yBottom: -0.12, yTop: 0.72 },
    { z: 2.0, w: 0.65, yBottom: -0.02, yTop: 0.82 },
    { z: 2.9, w: 0.04, yBottom: 0.18, yTop: 0.92 },
  ];

  const positions = [];
  const indices = [];
  for (const s of stations) {
    // 5 cross-section verts: left-gunwale, left-chine, keel, right-chine, right-gunwale
    positions.push(
      -s.w, s.yTop, s.z,
      -s.w * 0.72, s.yBottom + 0.15, s.z,
      0, s.yBottom, s.z,
      s.w * 0.72, s.yBottom + 0.15, s.z,
      s.w, s.yTop, s.z
    );
  }
  for (let i = 0; i < stations.length - 1; i++) {
    const r0 = i * 5;
    const r1 = (i + 1) * 5;
    for (let j = 0; j < 4; j++) {
      indices.push(r0 + j, r1 + j, r0 + j + 1);
      indices.push(r0 + j + 1, r1 + j, r1 + j + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBoatMesh() {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.18, side: THREE.DoubleSide });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.5, roughness: 0.1 });
  const motorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.5 });

  const hull = new THREE.Mesh(createLoftedBoatHullGeometry(), hullMat);
  hull.castShadow = true;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 3.3), deckMat);
  deck.position.set(0, 0.25, -0.2);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.45, 0.08), glassMat);
  windshield.position.set(0, 0.82, 1.05);
  windshield.rotation.x = -0.45;

  const seatDriver = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.22, 0.55), deckMat);
  seatDriver.position.set(0, 0.48, -0.8);
  const seatPassenger = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.22, 0.55), deckMat);
  seatPassenger.position.set(0, 0.48, 0.65);

  const ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 12), new THREE.MeshStandardMaterial({ color: 0xd6d3d1 }));
  ropeCoil.rotation.x = Math.PI / 2;
  ropeCoil.position.set(0.45, 0.35, 1.65);

  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.45, -2.35);
  const outboard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.78, 0.44), motorMat);
  const propPivot = new THREE.Group();
  propPivot.position.set(0, -0.42, -0.26);
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.03), motorMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.03), motorMat);
  propPivot.add(blade1, blade2);
  steerPivot.add(outboard, propPivot);

  g.add(hull, deck, windshield, seatDriver, seatPassenger, ropeCoil, steerPivot);
  return { root: g, wheels: [], steerPivot, crankPivot: null, propPivot };
}

/**
 * Manages 3D vehicle meshes, fixed-step physics via shared/physics.js,
 * wake/spray particles, repair, and remote interpolation.
 */
export class VehicleSystem {
  constructor(scene, seed, worldSim) {
    this.scene = scene;
    this.seed = seed;
    this.worldSim = worldSim;
    this.vehicles = new Map();
    this.speed = 0;
    this.accumulator = 0;
    this.waveTime = 0;

    this.sprayCount = 150;
    this.sprayPos = new Float32Array(this.sprayCount * 3);
    this.sprayLife = new Float32Array(this.sprayCount);
    this.sprayCursor = 0;
    const geo = new THREE.BufferGeometry();
    this.sprayAttr = new THREE.BufferAttribute(this.sprayPos, 3);
    geo.setAttribute('position', this.sprayAttr);
    this.sprayPoints = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.45, transparent: true, opacity: 0.78 })
    );
    this.sprayPoints.frustumCulled = false;
    this.scene.add(this.sprayPoints);
  }

  emitSpray(x, y, z) {
    const i = this.sprayCursor;
    this.sprayCursor = (this.sprayCursor + 1) % this.sprayCount;
    this.sprayPos[i * 3] = x + (Math.random() - 0.5) * 1.1;
    this.sprayPos[i * 3 + 1] = y + Math.random() * 0.4;
    this.sprayPos[i * 3 + 2] = z + (Math.random() - 0.5) * 1.1;
    this.sprayLife[i] = 0.45;
  }

  syncFromRoom(serverVehicles = [], localPlayerId = null) {
    for (const sv of serverVehicles) {
      let entry = this.vehicles.get(sv.id);
      if (!entry) {
        const built =
          sv.type === 'motorbike'
            ? buildMotorbikeMesh()
            : sv.type === 'bicycle'
              ? buildBicycleMesh()
              : buildBoatMesh();
        built.root.position.set(sv.x, sv.y, sv.z);
        built.root.rotation.order = 'YXZ';
        built.root.rotation.y = sv.rotY;
        this.scene.add(built.root);
        entry = {
          ...sv,
          phys: createVehiclePhysicsState(sv),
          mesh: built.root,
          wheels: built.wheels,
          steerPivot: built.steerPivot,
          crankPivot: built.crankPivot,
          propPivot: built.propPivot,
          targetPos: new THREE.Vector3(sv.x, sv.y, sv.z),
          targetRotY: sv.rotY,
          targetPitch: sv.pitch || 0,
          targetRoll: sv.roll || 0,
        };
        this.vehicles.set(sv.id, entry);
      }

      entry.driverId = sv.driverId;
      entry.passengerId = sv.passengerId;
      if (sv.driverId !== localPlayerId) {
        entry.hp = sv.hp;
        entry.fuel = sv.fuel;
        entry.phys.x = sv.x;
        entry.phys.y = sv.y;
        entry.phys.z = sv.z;
        entry.phys.rotY = sv.rotY;
        entry.phys.fuel = sv.fuel;
        entry.phys.hp = sv.hp;
        entry.targetPos.set(sv.x, sv.y, sv.z);
        entry.targetRotY = sv.rotY;
        entry.targetPitch = sv.pitch || 0;
        entry.targetRoll = sv.roll || 0;
      }
    }
  }

  findNearestVehicle(pos, maxDist = 5.5) {
    let best = null;
    let bestDist = maxDist;
    for (const v of this.vehicles.values()) {
      const d = Math.hypot(v.mesh.position.x - pos.x, v.mesh.position.z - pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  getSeatWorldPosition(vehicleId, seat = 'driver') {
    const v = this.vehicles.get(vehicleId);
    if (!v) return null;
    const offsetZ = v.type === 'boat' ? (seat === 'passenger' ? 0.65 : -0.8) : -0.22;
    const offsetY = v.type === 'boat' ? 0.56 : 0.88;
    const sinR = Math.sin(v.mesh.rotation.y);
    const cosR = Math.cos(v.mesh.rotation.y);
    return new THREE.Vector3(
      v.mesh.position.x + sinR * offsetZ,
      v.mesh.position.y + offsetY,
      v.mesh.position.z + cosR * offsetZ
    );
  }

  resetFlipped(vehicleId) {
    const v = this.vehicles.get(vehicleId);
    if (!v) return;
    v.phys.pitch = 0;
    v.phys.roll = 0;
    v.phys.lean = 0;
    v.phys.vy = 2;
  }

  repairVehicle(vehicleId, amount = 45) {
    const v = this.vehicles.get(vehicleId);
    if (!v) return false;
    v.phys.hp = Math.min(100, v.phys.hp + amount);
    v.hp = v.phys.hp;
    return true;
  }

  stepLocalDriving(dt, vehicleId, keys, weather, staminaRef, onCrash, actions = null) {
    const v = this.vehicles.get(vehicleId);
    if (!v) return null;

    const kbThrottle =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const kbSteer =
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) -
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);

    const throttle = kbThrottle !== 0 ? kbThrottle : (actions?.throttle || 0);
    const steer = kbSteer !== 0 ? kbSteer : (actions?.steer || 0);
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || Boolean(actions?.boost);
    const brake = keys.has('Space') || Boolean(actions?.brake);

    let lastStep = { forwardSpeed: this.speed, boosting: false };
    this.accumulator = Math.min(0.25, this.accumulator + dt);

    while (this.accumulator >= FIXED_DT) {
      this.waveTime += FIXED_DT;
      const spec = VEHICLE_SPECS[v.type];
      if (v.type === 'boat') {
        lastStep = stepBoatPhysics(v.phys, { throttle, steer, boost }, this.worldSim, this.waveTime, weather, FIXED_DT);
      } else {
        lastStep = stepLandVehiclePhysics(
          v.phys,
          { throttle, steer, boost, brake, stamina: staminaRef.value },
          this.worldSim,
          weather,
          FIXED_DT
        );
        if (spec.usesStamina && throttle !== 0) {
          staminaRef.value = Math.max(0, staminaRef.value - (boost ? 14 : 4.5) * FIXED_DT);
        }
      }

      if (v.phys.crashDamage > 0) {
        onCrash?.(v.phys.crashDamage);
      }
      this.accumulator -= FIXED_DT;
    }

    this.speed = lastStep.forwardSpeed;
    v.x = v.phys.x;
    v.y = v.phys.y;
    v.z = v.phys.z;
    v.rotY = v.phys.rotY;
    v.fuel = v.phys.fuel;
    v.hp = v.phys.hp;

    v.mesh.position.set(v.phys.x, v.phys.y, v.phys.z);
    v.mesh.rotation.y = v.phys.rotY;
    v.mesh.rotation.x = v.phys.pitch;
    v.mesh.rotation.z = v.phys.roll;

    if (v.steerPivot) {
      v.steerPivot.rotation.y = v.type === 'boat' ? -steer * 0.45 : v.phys.steerAngle;
    }
    if (v.crankPivot) {
      v.crankPivot.rotation.x += this.speed * 0.8 * dt;
    }
    if (v.propPivot) {
      v.propPivot.rotation.z += (2 + Math.abs(this.speed) * 2.5) * dt;
    }
    for (const w of v.wheels) {
      w.rotation.x += (this.speed / 0.35) * dt;
    }

    if (v.type === 'boat' && Math.abs(this.speed) > 5) {
      const sinR = Math.sin(v.phys.rotY);
      const cosR = Math.cos(v.phys.rotY);
      this.emitSpray(v.phys.x - sinR * 2.3, v.phys.y + 0.15, v.phys.z - cosR * 2.3);
      // Bow wake spray
      this.emitSpray(v.phys.x + sinR * 2.4 + cosR * 0.7, v.phys.y + 0.12, v.phys.z + cosR * 2.4 - sinR * 0.7);
      this.emitSpray(v.phys.x + sinR * 2.4 - cosR * 0.7, v.phys.y + 0.12, v.phys.z + cosR * 2.4 + sinR * 0.7);
    }

    this.updateSpray(dt);

    return {
      vehicle: v,
      speed: this.speed,
      rpm: v.phys.rpm,
      boosting: lastStep.boosting,
    };
  }

  updateSpray(dt) {
    for (let i = 0; i < this.sprayCount; i++) {
      if (this.sprayLife[i] <= 0) continue;
      this.sprayLife[i] -= dt;
      if (this.sprayLife[i] <= 0) {
        this.sprayPos[i * 3 + 1] = -999;
      } else {
        this.sprayPos[i * 3 + 1] += 1.2 * dt;
      }
    }
    this.sprayAttr.needsUpdate = true;
  }

  interpolateRemote(dt, localDriverVehicleId) {
    this.updateSpray(dt);
    for (const v of this.vehicles.values()) {
      if (v.id === localDriverVehicleId) continue;
      v.mesh.position.lerp(v.targetPos, Math.min(1, dt * 12));
      let dRot = v.targetRotY - v.mesh.rotation.y;
      while (dRot > Math.PI) dRot -= Math.PI * 2;
      while (dRot < -Math.PI) dRot += Math.PI * 2;
      v.mesh.rotation.y += dRot * Math.min(1, dt * 12);
      v.mesh.rotation.x = THREE.MathUtils.lerp(v.mesh.rotation.x, v.targetPitch || 0, Math.min(1, dt * 10));
      v.mesh.rotation.z = THREE.MathUtils.lerp(v.mesh.rotation.z, v.targetRoll || 0, Math.min(1, dt * 10));
    }
  }
}

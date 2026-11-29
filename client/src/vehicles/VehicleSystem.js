import * as THREE from 'three';
import { ISLAND_RADIUS, VEHICLE_SPECS, WATER_LEVEL } from '../../../shared/protocol.js';
import { getTerrainHeight } from '../../../shared/worldMath.js';

function buildMotorbikeMesh() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35, metalness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 1.85), frameMat);
  body.position.y = 0.68;
  body.castShadow = true;

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.72), darkMat);
  seat.position.set(0, 0.98, -0.15);

  const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.1, 0.1), darkMat);
  handlebar.position.set(0, 1.18, 0.62);

  const headlight = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  headlight.position.set(0, 0.95, 0.92);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelF = new THREE.Mesh(wheelGeo, darkMat);
  wheelF.position.set(0, 0.36, 0.76);
  const wheelR = new THREE.Mesh(wheelGeo, darkMat);
  wheelR.position.set(0, 0.36, -0.76);

  g.add(body, seat, handlebar, headlight, wheelF, wheelR);
  return { root: g, wheels: [wheelF, wheelR] };
}

function buildBicycleMesh() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4, metalness: 0.5 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.45), frameMat);
  bar.position.y = 0.72;
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 0.1), frameMat);
  stem.position.set(0, 0.92, 0.52);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.08), tireMat);
  handle.position.set(0, 1.18, 0.52);

  const wheelGeo = new THREE.TorusGeometry(0.36, 0.07, 8, 16);
  wheelGeo.rotateY(Math.PI / 2);
  const wheelF = new THREE.Mesh(wheelGeo, tireMat);
  wheelF.position.set(0, 0.36, 0.68);
  const wheelR = new THREE.Mesh(wheelGeo, tireMat);
  wheelR.position.set(0, 0.36, -0.68);

  g.add(bar, stem, handle, wheelF, wheelR);
  return { root: g, wheels: [wheelF, wheelR] };
}

function buildBoatMesh() {
  const g = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.15 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });
  const motorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.72, 4.6), hullMat);
  hull.position.y = 0.28;
  hull.castShadow = true;

  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.18, 1.4, 4), hullMat);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1, 1, 0.55);
  bow.position.set(0, 0.34, 2.85);

  const seatDriver = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.6), deckMat);
  seatDriver.position.set(0, 0.65, -0.8);
  const seatPassenger = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.6), deckMat);
  seatPassenger.position.set(0, 0.65, 0.7);

  const outboard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.75, 0.48), motorMat);
  outboard.position.set(0, 0.58, -2.4);

  g.add(hull, bow, seatDriver, seatPassenger, outboard);
  return { root: g, wheels: [] };
}

/**
 * Manages all synced vehicles (Motorbike, Bicycle, 2-seat Outboard Boat),
 * local driving/buoyancy physics, and remote interpolation.
 */
export class VehicleSystem {
  constructor(scene, seed) {
    this.scene = scene;
    this.seed = seed;
    this.vehicles = new Map();
    this.speed = 0;
    this.leanAngle = 0;
    this.waveTime = 0;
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
        built.root.rotation.y = sv.rotY;
        this.scene.add(built.root);
        entry = {
          ...sv,
          mesh: built.root,
          wheels: built.wheels,
          targetPos: new THREE.Vector3(sv.x, sv.y, sv.z),
          targetRotY: sv.rotY,
        };
        this.vehicles.set(sv.id, entry);
      }

      entry.driverId = sv.driverId;
      entry.passengerId = sv.passengerId;
      entry.hp = sv.hp;
      if (sv.driverId !== localPlayerId) {
        entry.fuel = sv.fuel;
        entry.targetPos.set(sv.x, sv.y, sv.z);
        entry.targetRotY = sv.rotY;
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
    const offsetZ = v.type === 'boat' ? (seat === 'passenger' ? 0.7 : -0.8) : 0;
    const offsetY = v.type === 'boat' ? 0.72 : 0.92;
    const sinR = Math.sin(v.mesh.rotation.y);
    const cosR = Math.cos(v.mesh.rotation.y);
    return new THREE.Vector3(
      v.mesh.position.x + sinR * offsetZ,
      v.mesh.position.y + offsetY,
      v.mesh.position.z + cosR * offsetZ
    );
  }

  stepLocalDriving(dt, vehicleId, keys, weather, staminaRef, onOutOfFuel) {
    const v = this.vehicles.get(vehicleId);
    if (!v) return null;
    const spec = VEHICLE_SPECS[v.type];
    this.waveTime += dt;

    const throttle =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const steer =
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) -
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    const wantsBoost = keys.has('ShiftLeft') || keys.has('ShiftRight');

    let canMove = true;
    if (spec.usesFuel && v.fuel <= 0) {
      canMove = false;
      if (throttle !== 0) onOutOfFuel?.();
    }
    if (spec.usesStamina && wantsBoost && staminaRef.value <= 2) {
      canMove = true; // can still pedal at normal speed
    }

    const boosting = wantsBoost && canMove && (!spec.usesStamina || staminaRef.value > 5);
    const maxSpd = boosting ? spec.boostSpeed : spec.maxSpeed;
    const weatherGrip = weather === 'rain' || weather === 'storm' ? 0.85 : 1.0;

    if (canMove && throttle !== 0) {
      const accel = (boosting ? 28 : 18) * weatherGrip;
      this.speed += throttle * accel * dt;
      if (spec.usesFuel) {
        v.fuel = Math.max(0, v.fuel - (boosting ? 2.2 : 1.0) * dt);
      }
      if (spec.usesStamina) {
        staminaRef.value = Math.max(0, staminaRef.value - (boosting ? 14 : 5) * dt);
      }
    } else {
      this.speed *= Math.exp(-3.2 * dt);
    }

    this.speed = THREE.MathUtils.clamp(this.speed, -maxSpd * 0.4, maxSpd);

    const turnScale = Math.min(1, Math.abs(this.speed) / 4);
    const revSign = this.speed >= -0.2 ? 1 : -1;
    const turnSpeed = v.type === 'boat' ? 1.65 : 2.35;
    v.mesh.rotation.y += steer * turnSpeed * turnScale * revSign * weatherGrip * dt;

    const nextX = v.mesh.position.x + Math.sin(v.mesh.rotation.y) * this.speed * dt;
    const nextZ = v.mesh.position.z + Math.cos(v.mesh.rotation.y) * this.speed * dt;
    const limit = ISLAND_RADIUS + 45;
    const clampedX = THREE.MathUtils.clamp(nextX, -limit, limit);
    const clampedZ = THREE.MathUtils.clamp(nextZ, -limit, limit);

    const groundY = getTerrainHeight(this.seed, clampedX, clampedZ);

    if (v.type === 'boat') {
      // Boat floats on water and slows down if beached on shallow sand
      const waveY =
        Math.sin(clampedX * 0.14 + this.waveTime * 1.4) * 0.14 +
        Math.cos(clampedZ * 0.18 + this.waveTime * 1.1) * 0.11;
      const waterSurface = WATER_LEVEL + waveY;
      if (groundY > WATER_LEVEL + 0.35) {
        this.speed *= 0.6;
        v.mesh.position.y = groundY + 0.1;
      } else {
        v.mesh.position.x = clampedX;
        v.mesh.position.z = clampedZ;
        v.mesh.position.y = waterSurface - 0.15;
        v.mesh.rotation.x = THREE.MathUtils.lerp(v.mesh.rotation.x, -this.speed * 0.008, dt * 6);
        v.mesh.rotation.z = THREE.MathUtils.lerp(v.mesh.rotation.z, steer * 0.12, dt * 6);
      }
    } else {
      // Land vehicles slow down in deep water
      if (groundY < WATER_LEVEL - 0.8) {
        this.speed *= 0.82;
      }
      v.mesh.position.x = clampedX;
      v.mesh.position.z = clampedZ;
      v.mesh.position.y = Math.max(WATER_LEVEL - 0.5, groundY);
      this.leanAngle = THREE.MathUtils.lerp(this.leanAngle, steer * 0.24 * turnScale, dt * 8);
      v.mesh.rotation.z = this.leanAngle;
    }

    for (const w of v.wheels) {
      w.rotation.x += (this.speed / 0.36) * dt;
    }

    v.x = v.mesh.position.x;
    v.y = v.mesh.position.y;
    v.z = v.mesh.position.z;
    v.rotY = v.mesh.rotation.y;

    return {
      vehicle: v,
      speed: this.speed,
      boosting,
    };
  }

  interpolateRemote(dt, localDriverVehicleId) {
    for (const v of this.vehicles.values()) {
      if (v.id === localDriverVehicleId) continue;
      v.mesh.position.lerp(v.targetPos, Math.min(1, dt * 12));
      let dRot = v.targetRotY - v.mesh.rotation.y;
      while (dRot > Math.PI) dRot -= Math.PI * 2;
      while (dRot < -Math.PI) dRot += Math.PI * 2;
      v.mesh.rotation.y += dRot * Math.min(1, dt * 12);
    }
  }
}

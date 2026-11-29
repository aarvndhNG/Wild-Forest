import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL } from '../../../shared/protocol.js';
import { getTerrainHeight } from '../../../shared/worldMath.js';

/**
 * Handles local player movement (walk, sprint, jump, swim),
 * mouse look, and First-Person / Third-Person camera switching.
 */
export class PlayerController {
  constructor(camera, domElement, seed) {
    this.camera = camera;
    this.domElement = domElement;
    this.seed = seed;

    this.position = new THREE.Vector3(0, getTerrainHeight(seed, 0, 0), 0);
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.22;
    this.cameraMode = 'third'; // 'third' | 'first'
    this.onGround = false;
    this.inWater = false;
    this.anim = 'idle';

    this.keys = new Set();
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };

    this.bindInputs();
  }

  bindInputs() {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyV') {
        this.toggleCameraMode();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.domElement.addEventListener('click', () => {
      if (document.pointerLockElement !== this.domElement) {
        this.domElement.requestPointerLock?.();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === this.domElement) {
        this.yaw -= e.movementX * 0.0024;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.002, -1.25, 0.85);
      }
    });

    // Touch / drag camera fallback when pointer lock is unavailable
    this.domElement.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging || document.pointerLockElement === this.domElement) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.yaw -= dx * 0.004;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.003, -1.25, 0.85);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    return this.cameraMode;
  }

  updateVehicleCamera(vehicleMesh, vehicleType, speed, boosting, dt) {
    const targetFov = boosting ? 76 : 65 + Math.min(8, Math.abs(speed) * 0.2);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
    this.camera.updateProjectionMatrix();

    const dist = vehicleType === 'boat' ? 9.5 : 6.2;
    const height = vehicleType === 'boat' ? 4.2 : 2.9;
    const sinR = Math.sin(vehicleMesh.rotation.y);
    const cosR = Math.cos(vehicleMesh.rotation.y);

    const desiredX = vehicleMesh.position.x - sinR * dist;
    const desiredZ = vehicleMesh.position.z - cosR * dist;
    let desiredY = vehicleMesh.position.y + height;
    const ground = getTerrainHeight(this.seed, desiredX, desiredZ) + 0.8;
    if (desiredY < ground) desiredY = ground;

    this.camera.position.lerp(new THREE.Vector3(desiredX, desiredY, desiredZ), Math.min(1, dt * 8));
    this.camera.lookAt(
      vehicleMesh.position.x + sinR * 5,
      vehicleMesh.position.y + 1.1,
      vehicleMesh.position.z + cosR * 5
    );
  }

  update(dt) {
    const forward = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0)
      - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const moveX = -Math.sin(this.yaw) * forward + Math.cos(this.yaw) * strafe;
    const moveZ = -Math.cos(this.yaw) * forward - Math.sin(this.yaw) * strafe;
    const len = Math.hypot(moveX, moveZ);

    const groundY = getTerrainHeight(this.seed, this.position.x, this.position.z);
    this.inWater = groundY < WATER_LEVEL - 0.55 && this.position.y <= WATER_LEVEL + 0.1;

    const speed = this.inWater ? 4.8 : sprinting ? 10.5 : 6.2;
    if (len > 0.01) {
      this.velocity.x = (moveX / len) * speed;
      this.velocity.z = (moveZ / len) * speed;
      this.anim = this.inWater ? 'swim' : sprinting ? 'sprint' : 'walk';
    } else {
      this.velocity.x *= Math.exp(-12 * dt);
      this.velocity.z *= Math.exp(-12 * dt);
      this.anim = this.inWater ? 'swim' : 'idle';
    }

    if (this.inWater) {
      const targetWaterY = WATER_LEVEL - 0.85;
      this.velocity.y += (targetWaterY - this.position.y) * 8 * dt;
      this.velocity.y *= Math.exp(-4 * dt);
      if (this.keys.has('Space')) this.velocity.y = 3.2;
    } else {
      if (this.onGround && this.keys.has('Space')) {
        this.velocity.y = 8.4;
        this.onGround = false;
      }
      this.velocity.y -= 22 * dt;
    }

    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // Island outer ocean boundary
    const limit = ISLAND_RADIUS + 30;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -limit, limit);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -limit, limit);

    const newGroundY = getTerrainHeight(this.seed, this.position.x, this.position.z);
    if (!this.inWater && this.position.y <= newGroundY) {
      this.position.y = newGroundY;
      this.velocity.y = 0;
      this.onGround = true;
    } else if (this.position.y > newGroundY + 0.1) {
      this.onGround = false;
    }

    this.updateCamera();
  }

  updateCamera() {
    if (this.cameraMode === 'first') {
      this.camera.position.set(this.position.x, this.position.y + 1.68, this.position.z);
      const lookX = this.position.x - Math.sin(this.yaw) * Math.cos(this.pitch) * 10;
      const lookY = this.position.y + 1.68 + Math.sin(this.pitch) * 10;
      const lookZ = this.position.z - Math.cos(this.yaw) * Math.cos(this.pitch) * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    const dist = 6.5;
    const camX = this.position.x + Math.sin(this.yaw) * Math.cos(this.pitch) * dist;
    const camZ = this.position.z + Math.cos(this.yaw) * Math.cos(this.pitch) * dist;
    let camY = this.position.y + 2.0 - Math.sin(this.pitch) * dist;

    const terrainUnderCam = getTerrainHeight(this.seed, camX, camZ) + 0.65;
    if (camY < terrainUnderCam) camY = terrainUnderCam;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.position.x, this.position.y + 1.45, this.position.z);
  }
}

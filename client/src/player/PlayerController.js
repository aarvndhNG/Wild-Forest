import * as THREE from 'three';
import {
  FIXED_DT,
  createPlayerPhysicsState,
  raycastSpringArm,
  stepPlayerPhysics,
} from '../../../shared/physics.js';
import { getTerrainHeight } from '../../../shared/worldMath.js';

/**
 * Fixed-timestep (60 Hz) player controller driven by the unified InputActions layer.
 * Tracks mouse pointer lock cleanly without colliding with touch joystick pointers.
 */
export class PlayerController {
  constructor(camera, domElement, seed, worldSim, actions) {
    this.camera = camera;
    this.domElement = domElement;
    this.seed = seed;
    this.worldSim = worldSim;
    this.actions = actions;

    this.state = createPlayerPhysicsState(seed, 0, 0);
    this.prevPos = new THREE.Vector3(this.state.x, this.state.y, this.state.z);
    this.position = new THREE.Vector3(this.state.x, this.state.y, this.state.z);
    this.velocity = new THREE.Vector3();

    this.yaw = 0;
    this.pitch = -0.22;
    this.cameraMode = 'third';
    this.inWater = false;
    this.anim = 'idle';
    this.accumulator = 0;
    this.jumpQueued = false;

    this.keys = new Set();
    this.mouseDragId = null;
    this.lastMouse = { x: 0, y: 0 };
    this.sensitivity = 1.0;
    this.invertY = false;
    this.bindings = {
      forward: 'KeyW',
      backward: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      sprint: 'ShiftLeft',
      jump: 'Space',
    };

    this.bindInputs();
  }

  applyControlSettings({ sensitivity = 1.0, invertY = false, bindings = null, cameraMode = null } = {}) {
    this.sensitivity = sensitivity;
    this.invertY = Boolean(invertY);
    if (bindings) this.bindings = { ...this.bindings, ...bindings };
    if (cameraMode === 'first' || cameraMode === 'third') this.cameraMode = cameraMode;
  }

  bindInputs() {
    window.addEventListener('keydown', (e) => {
      if (!this.keys.has(e.code) && e.code === this.bindings.jump) {
        this.jumpQueued = true;
      }
      this.keys.add(e.code);
      if (e.code === 'KeyV') {
        this.toggleCameraMode();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.domElement.addEventListener('click', () => {
      if (window.matchMedia?.('(pointer: coarse)').matches) return;
      if (document.pointerLockElement !== this.domElement) {
        this.domElement.requestPointerLock?.();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === this.domElement) {
        const ySign = this.invertY ? -1 : 1;
        this.yaw -= e.movementX * 0.0024 * this.sensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.002 * this.sensitivity * ySign, -1.25, 0.85);
      }
    });

    // Mouse-only drag fallback (touch look is handled by GamepadAndTouch with pointerId)
    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouseDragId = e.pointerId;
      this.lastMouse = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.pointerId !== this.mouseDragId || document.pointerLockElement === this.domElement) return;
      const dx = e.clientX - this.lastMouse.x;
      const dy = e.clientY - this.lastMouse.y;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      const ySign = this.invertY ? -1 : 1;
      this.yaw -= dx * 0.004 * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.003 * this.sensitivity * ySign, -1.25, 0.85);
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.mouseDragId) this.mouseDragId = null;
    });
  }

  setPosition(x, y, z) {
    this.state.x = x;
    this.state.y = y;
    this.state.z = z;
    this.state.vx = 0;
    this.state.vy = 0;
    this.state.vz = 0;
    this.prevPos.set(x, y, z);
    this.position.set(x, y, z);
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

    const origin = { x: vehicleMesh.position.x, y: vehicleMesh.position.y + 1.2, z: vehicleMesh.position.z };
    const desired = {
      x: vehicleMesh.position.x - sinR * dist,
      y: vehicleMesh.position.y + height,
      z: vehicleMesh.position.z - cosR * dist,
    };
    const resolved = this.worldSim
      ? raycastSpringArm(origin, desired, this.worldSim)
      : { ...desired, y: Math.max(desired.y, getTerrainHeight(this.seed, desired.x, desired.z) + 0.8) };

    this.camera.position.lerp(new THREE.Vector3(resolved.x, resolved.y, resolved.z), Math.min(1, dt * 10));
    this.camera.lookAt(
      vehicleMesh.position.x + sinR * 5,
      vehicleMesh.position.y + 1.1,
      vehicleMesh.position.z + cosR * 5
    );
  }

  update(dt, { canSprint = true, boatCarry = null, boatDeckY = null, onFallDamage = null } = {}) {
    if (this.actions) {
      if (this.actions.lookDX !== 0 || this.actions.lookDY !== 0) {
        this.yaw -= this.actions.lookDX;
        this.pitch = THREE.MathUtils.clamp(this.pitch - this.actions.lookDY, -1.25, 0.85);
        this.actions.lookDX = 0;
        this.actions.lookDY = 0;
      }
      if (this.actions.consume('jump')) this.jumpQueued = true;
    }

    const b = this.bindings;
    const kbForward = (this.keys.has(b.forward) || this.keys.has('ArrowUp') ? 1 : 0)
      - (this.keys.has(b.backward) || this.keys.has('ArrowDown') ? 1 : 0);
    const kbStrafe = (this.keys.has(b.right) || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has(b.left) || this.keys.has('ArrowLeft') ? 1 : 0);

    const forward = kbForward !== 0 ? kbForward : -(this.actions?.moveY || 0);
    const strafe = kbStrafe !== 0 ? kbStrafe : (this.actions?.moveX || 0);
    const sprint = this.keys.has(b.sprint) || this.keys.has('ShiftRight') || Boolean(this.actions?.sprint);
    const jumpHeld = this.keys.has(b.jump) || Boolean(this.actions?.jumpHeld);

    this.accumulator = Math.min(0.25, this.accumulator + dt);
    while (this.accumulator >= FIXED_DT) {
      this.prevPos.set(this.state.x, this.state.y, this.state.z);
      stepPlayerPhysics(
        this.state,
        {
          forward,
          strafe,
          sprint,
          canSprint,
          jumpPressed: this.jumpQueued,
          jumpHeld,
          yaw: this.yaw,
          boatCarry,
          boatDeckY,
        },
        this.worldSim,
        FIXED_DT
      );
      this.jumpQueued = false;
      if (this.state.fallDamage > 0) {
        onFallDamage?.(this.state.fallDamage);
      }
      this.accumulator -= FIXED_DT;
    }

    const alpha = this.accumulator / FIXED_DT;
    this.position.lerpVectors(this.prevPos, new THREE.Vector3(this.state.x, this.state.y, this.state.z), alpha);
    this.velocity.set(this.state.vx, this.state.vy, this.state.vz);
    this.inWater = this.state.inWater;
    this.anim = this.state.anim;

    const horizSpeed = Math.hypot(this.state.vx, this.state.vz);
    if (this.state.onGround && horizSpeed > 0.3) {
      this.bobPhase = (this.bobPhase || 0) + dt * horizSpeed * 1.45;
    } else {
      this.bobPhase = (this.bobPhase || 0) * 0.9;
    }
    const isSprinting = this.anim === 'sprint';
    const targetFov = 64 + Math.min(8, horizSpeed * 0.65) + (isSprinting ? 5 : 0);
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
    this.camera.updateProjectionMatrix();

    this.updateCamera(horizSpeed);
  }

  updateCamera(horizSpeed = 0) {
    const bob = this.state.onGround && horizSpeed > 0.3 ? Math.sin(this.bobPhase || 0) * Math.min(0.045, horizSpeed * 0.0045) : 0;
    if (this.cameraMode === 'first') {
      this.camera.position.set(this.position.x, this.position.y + 1.68 + bob, this.position.z);
      const lookX = this.position.x - Math.sin(this.yaw) * Math.cos(this.pitch) * 10;
      const lookY = this.position.y + 1.68 + bob + Math.sin(this.pitch) * 10;
      const lookZ = this.position.z - Math.cos(this.yaw) * Math.cos(this.pitch) * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    const dist = 6.5;
    const origin = { x: this.position.x, y: this.position.y + 1.5, z: this.position.z };
    const desired = {
      x: this.position.x + Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      y: this.position.y + 2.0 + bob * 0.5 - Math.sin(this.pitch) * dist,
      z: this.position.z + Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    };

    const resolved = raycastSpringArm(origin, desired, this.worldSim);
    this.camera.position.set(resolved.x, resolved.y, resolved.z);
    this.camera.lookAt(this.position.x, this.position.y + 1.45, this.position.z);
  }
}

import * as THREE from 'three';

function normalizeAngle(a) {
  let d = (a + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

function createNametag(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(7, 17, 13, 0.78)';
  ctx.beginPath();
  ctx.roundRect(16, 12, 224, 40, 12);
  ctx.fill();
  ctx.strokeStyle = color || '#4ade80';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillStyle = '#f0fdf4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(name || 'Survivor').slice(0, 15), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
  );
  sprite.scale.set(2.4, 0.6, 1);
  sprite.position.set(0, 2.35, 0);
  return sprite;
}

// Grounded articulated humanoid geometries (~1,900 tris, feet touch y=0)
const SHARED = {
  pelvis: new THREE.CapsuleGeometry(0.18, 0.1, 4, 8),
  torso: new THREE.CapsuleGeometry(0.22, 0.36, 6, 10),
  pack: new THREE.CapsuleGeometry(0.13, 0.24, 4, 8),
  neck: new THREE.CylinderGeometry(0.075, 0.09, 0.12, 8),
  head: new THREE.SphereGeometry(0.195, 12, 10),
  hair: new THREE.SphereGeometry(0.21, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
  eye: new THREE.SphereGeometry(0.026, 6, 6),
  upperArm: new THREE.CapsuleGeometry(0.07, 0.16, 4, 8),
  forearm: new THREE.CapsuleGeometry(0.06, 0.16, 4, 8),
  hand: new THREE.SphereGeometry(0.065, 8, 6),
  thigh: new THREE.CapsuleGeometry(0.095, 0.24, 4, 8),
  shin: new THREE.CapsuleGeometry(0.078, 0.24, 4, 8),
  boot: new THREE.BoxGeometry(0.14, 0.1, 0.24),
};

/**
 * Grounded two-segment articulated humanoid with distance-tied gait,
 * strafe/backpedal blending, jump/fall/land squash, slope foot contact,
 * and optional CC0 /models/survivor.glb AnimationMixer support.
 */
export class PlayerAvatar {
  constructor({ name = 'Survivor', color = '#38bdf8', showNametag = false } = {}) {
    this.root = new THREE.Group();
    this.animTime = 0;
    this.gaitPhase = 0;
    this.speedBlend = 0;
    this.wasAirborne = false;
    this.landSquash = 0;
    this.actionType = null;
    this.actionTimer = 0;
    this.hurtTimer = 0;
    this.deathProgress = 0;

    this.mixer = null;
    this.glbClips = {};
    this.activeGlbAction = null;

    this.shirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });
    const shirtMat = this.shirtMat;
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

    this.proceduralGroup = new THREE.Group();
    this.root.add(this.proceduralGroup);

    // Pelvis at y=0.86 (hips sway + vertical bounce/IK)
    this.pelvisGroup = new THREE.Group();
    this.pelvisGroup.position.y = 0.86;
    this.proceduralGroup.add(this.pelvisGroup);

    const pelvisMesh = new THREE.Mesh(SHARED.pelvis, pantsMat);
    pelvisMesh.scale.set(1.15, 0.8, 0.85);
    pelvisMesh.castShadow = true;
    this.pelvisGroup.add(pelvisMesh);

    // Upper body / Torso (counter-rotates against hip twist)
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.position.y = 0.08;
    this.pelvisGroup.add(this.bodyGroup);

    const torso = new THREE.Mesh(SHARED.torso, shirtMat);
    torso.position.y = 0.28;
    torso.scale.set(1.1, 1, 0.76);
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const pack = new THREE.Mesh(SHARED.pack, bootMat);
    pack.position.set(0, 0.3, -0.22);
    pack.scale.set(1.1, 1, 0.72);
    pack.castShadow = true;
    this.bodyGroup.add(pack);

    // Neck + Head
    const neck = new THREE.Mesh(SHARED.neck, skinMat);
    neck.position.y = 0.62;
    this.bodyGroup.add(neck);

    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 0.79;
    const head = new THREE.Mesh(SHARED.head, skinMat);
    head.castShadow = true;
    const hair = new THREE.Mesh(SHARED.hair, hairMat);
    hair.position.y = 0.03;
    hair.rotation.x = -0.15;
    const eyeL = new THREE.Mesh(SHARED.eye, eyeMat);
    eyeL.position.set(-0.07, 0.02, 0.175);
    const eyeR = new THREE.Mesh(SHARED.eye, eyeMat);
    eyeR.position.set(0.07, 0.02, 0.175);
    this.headGroup.add(head, hair, eyeL, eyeR);
    this.bodyGroup.add(this.headGroup);

    // Two-segment Arms (Upper Arm + Elbow + Forearm + Hand)
    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.31, 0.5, 0);
      const upper = new THREE.Mesh(SHARED.upperArm, shirtMat);
      upper.position.y = -0.13;
      upper.castShadow = true;
      const elbow = new THREE.Group();
      elbow.position.y = -0.26;
      const fore = new THREE.Mesh(SHARED.forearm, skinMat);
      fore.position.y = -0.12;
      fore.castShadow = true;
      const hand = new THREE.Mesh(SHARED.hand, skinMat);
      hand.position.y = -0.25;
      elbow.add(fore, hand);
      shoulder.add(upper, elbow);
      return { shoulder, elbow };
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);
    this.armL = leftArm.shoulder;
    this.elbowL = leftArm.elbow;
    this.armR = rightArm.shoulder;
    this.elbowR = rightArm.elbow;
    this.bodyGroup.add(this.armL, this.armR);

    // Two-segment Legs (Thigh + Knee + Shin + Grounded Boot at y=0)
    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.13, -0.02, 0);
      const thigh = new THREE.Mesh(SHARED.thigh, pantsMat);
      thigh.position.y = -0.2;
      thigh.castShadow = true;
      const knee = new THREE.Group();
      knee.position.y = -0.4;
      const shin = new THREE.Mesh(SHARED.shin, pantsMat);
      shin.position.y = -0.19;
      shin.castShadow = true;
      const boot = new THREE.Mesh(SHARED.boot, bootMat);
      boot.position.set(0, -0.39, 0.045); // Bottom of boot sits at 0.86 - 0.02 - 0.40 - 0.39 - 0.05 = 0.00!
      boot.castShadow = true;
      knee.add(shin, boot);
      hip.add(thigh, knee);
      return { hip, knee, boot };
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);
    this.legL = leftLeg.hip;
    this.kneeL = leftLeg.knee;
    this.bootL = leftLeg.boot;
    this.legR = rightLeg.hip;
    this.kneeR = rightLeg.knee;
    this.bootR = rightLeg.boot;
    this.pelvisGroup.add(this.legL, this.legR);

    if (showNametag) {
      this.root.add(createNametag(name, color));
    }

    this._tryLoadOptionalGlb();
  }

  async _tryLoadOptionalGlb() {
    try {
      const head = await fetch('/models/survivor.glb', { method: 'HEAD' });
      if (!head.ok) return;
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      loader.load('/models/survivor.glb', (gltf) => {
        const model = gltf.scene;
        model.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        this.proceduralGroup.visible = false;
        this.root.add(model);
        if (gltf.animations?.length) {
          this.mixer = new THREE.AnimationMixer(model);
          for (const clip of gltf.animations) {
            this.glbClips[clip.name.toLowerCase()] = this.mixer.clipAction(clip);
          }
        }
      });
    } catch {
      // Optional CC0 glTF not present; procedural two-bone rig stays active.
    }
  }

  triggerAction(type) {
    if (type === 'hurt') {
      this.hurtTimer = 0.32;
    } else if (type === 'attack' || type === 'gather') {
      this.actionType = type;
      this.actionTimer = 0.36;
    }
  }

  updateAnimation(dt, animState, opts = {}) {
    const {
      vx = 0,
      vz = 0,
      vy = 0,
      yaw = this.root.rotation.y,
      cameraYaw = yaw + Math.PI,
      cameraPitch = 0,
      vehicleType = null,
      groundSample = null,
      lowLod = false,
    } = opts;

    if (this.mixer) {
      this.mixer.update(dt);
      const key = animState === 'sprint' ? 'run' : animState;
      const next = this.glbClips[key] || this.glbClips.idle;
      if (next && next !== this.activeGlbAction) {
        this.activeGlbAction?.fadeOut(0.15);
        next.reset().fadeIn(0.15).play();
        this.activeGlbAction = next;
      }
      return;
    }

    const blend = Math.min(1, dt * 12);
    const horizSpeed = Math.hypot(vx, vz);

    if (animState === 'death') {
      this.deathProgress = Math.min(1, this.deathProgress + dt * 2.5);
      const p = this.deathProgress;
      this.pelvisGroup.rotation.x = THREE.MathUtils.lerp(this.pelvisGroup.rotation.x, -Math.PI * 0.48, blend);
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, 0.22 * p, blend);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, -0.5, blend);
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, 0.5, blend);
      this.kneeL.rotation.x = THREE.MathUtils.lerp(this.kneeL.rotation.x, 0.2, blend);
      this.kneeR.rotation.x = THREE.MathUtils.lerp(this.kneeR.rotation.x, 0.2, blend);
      this.shirtMat.emissive.setHex(0x000000);
      return;
    }

    if (this.deathProgress > 0) {
      this.deathProgress = 0;
      this.pelvisGroup.rotation.x = 0;
      this.armL.rotation.z = 0;
      this.armR.rotation.z = 0;
    }

    if (this.hurtTimer > 0) {
      this.hurtTimer = Math.max(0, this.hurtTimer - dt);
      this.shirtMat.emissive.setHex(0x7f1d1d);
      this.shirtMat.emissiveIntensity = (this.hurtTimer / 0.32) * 0.85;
    } else if (this.shirtMat.emissiveIntensity > 0) {
      this.shirtMat.emissive.setHex(0x000000);
      this.shirtMat.emissiveIntensity = 0;
    }

    const isAir = animState === 'jump' || animState === 'fall';
    if (this.wasAirborne && !isAir && animState !== 'swim' && animState !== 'drive') {
      this.landSquash = 0.22;
    }
    this.wasAirborne = isAir;
    if (this.landSquash > 0) this.landSquash = Math.max(0, this.landSquash - dt);

    // Base pelvis height & slope foot contact
    let targetPelvisY = 0.86;
    let slopePitch = 0;
    if (groundSample && !lowLod && !isAir && animState !== 'swim' && animState !== 'drive') {
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rx = cosY * 0.14;
      const rz = -sinY * 0.14;
      const rootY = this.root.position.y;
      const hL = groundSample(this.root.position.x - rx, this.root.position.z - rz);
      const hR = groundSample(this.root.position.x + rx, this.root.position.z + rz);
      const minFoot = Math.min(hL, hR);
      targetPelvisY += THREE.MathUtils.clamp(minFoot - rootY, -0.18, 0.08);
      const hFwd = groundSample(this.root.position.x + sinY * 0.2, this.root.position.z + cosY * 0.2);
      slopePitch = THREE.MathUtils.clamp(Math.atan2(hFwd - rootY, 0.2) * 0.4, -0.35, 0.35);
    }

    const targetSpeedBlend = THREE.MathUtils.clamp(horizSpeed / 6.2, 0, 1);
    this.speedBlend = THREE.MathUtils.lerp(this.speedBlend, targetSpeedBlend, Math.min(1, dt * 10));

    if (animState === 'drive') {
      const isBoat = vehicleType === 'boat';
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, isBoat ? 0.62 : 0.72, blend);
      this.pelvisGroup.rotation.y = THREE.MathUtils.lerp(this.pelvisGroup.rotation.y, 0, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, isBoat ? 0.08 : 0.28, blend);
      this.bodyGroup.rotation.y = THREE.MathUtils.lerp(this.bodyGroup.rotation.y, 0, blend);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, isBoat ? -0.7 : -0.95, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, isBoat ? -0.7 : -0.95, blend);
      this.elbowL.rotation.x = THREE.MathUtils.lerp(this.elbowL.rotation.x, -0.45, blend);
      this.elbowR.rotation.x = THREE.MathUtils.lerp(this.elbowR.rotation.x, -0.45, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, isBoat ? -1.15 : -0.85, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, isBoat ? -1.15 : -0.85, blend);
      this.kneeL.rotation.x = THREE.MathUtils.lerp(this.kneeL.rotation.x, isBoat ? 1.25 : 1.05, blend);
      this.kneeR.rotation.x = THREE.MathUtils.lerp(this.kneeR.rotation.x, isBoat ? 1.25 : 1.05, blend);
    } else if (animState === 'swim') {
      this.animTime += dt * 6.5;
      const stroke = Math.sin(this.animTime) * 0.75;
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, 0.75, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 1.05, blend);
      this.armL.rotation.x = stroke;
      this.armR.rotation.x = -stroke;
      this.elbowL.rotation.x = -0.35;
      this.elbowR.rotation.x = -0.35;
      this.legL.rotation.x = -stroke * 0.45;
      this.legR.rotation.x = stroke * 0.45;
      this.kneeL.rotation.x = 0.35;
      this.kneeR.rotation.x = 0.35;
    } else if (isAir) {
      const rising = vy > 0.5;
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, 0.88, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, rising ? 0.1 : -0.06, blend);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, rising ? -0.95 : -0.45, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, rising ? -0.95 : -0.45, blend);
      this.elbowL.rotation.x = THREE.MathUtils.lerp(this.elbowL.rotation.x, -0.5, blend);
      this.elbowR.rotation.x = THREE.MathUtils.lerp(this.elbowR.rotation.x, -0.5, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, rising ? -0.65 : -0.2, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, rising ? 0.35 : 0.18, blend);
      this.kneeL.rotation.x = THREE.MathUtils.lerp(this.kneeL.rotation.x, rising ? 0.95 : 0.4, blend);
      this.kneeR.rotation.x = THREE.MathUtils.lerp(this.kneeR.rotation.x, rising ? 0.35 : 0.25, blend);
    } else if (horizSpeed > 0.25) {
      // Distance-tied gait + strafe/backpedal blending
      const strideLen = horizSpeed > 7.0 ? 2.15 : 1.55;
      this.gaitPhase += (horizSpeed * dt / strideLen) * Math.PI * 2;

      const moveAngle = Math.atan2(vx, vz);
      const rel = normalizeAngle(moveAngle - yaw);
      const fwdDot = Math.cos(rel);
      const rightDot = Math.sin(rel);
      const amp = (0.42 + 0.34 * this.speedBlend);
      const phase = this.gaitPhase;

      const swing = Math.sin(phase) * amp * fwdDot;
      const strafeSwing = Math.sin(phase) * 0.26 * rightDot;
      const liftL = Math.max(0, Math.sin(phase * (fwdDot >= 0 ? 1 : -1) + 0.6));
      const liftR = Math.max(0, Math.sin(phase * (fwdDot >= 0 ? 1 : -1) + Math.PI + 0.6));

      const hipTwist = Math.sin(phase) * 0.08 * this.speedBlend;
      const bounce = Math.abs(Math.sin(phase)) * 0.055 * this.speedBlend;
      const squash = Math.sin((this.landSquash / 0.22) * Math.PI) * 0.12;

      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, targetPelvisY + bounce - squash, blend);
      this.pelvisGroup.rotation.y = THREE.MathUtils.lerp(this.pelvisGroup.rotation.y, hipTwist, blend);
      this.bodyGroup.rotation.y = THREE.MathUtils.lerp(this.bodyGroup.rotation.y, -hipTwist * 0.65, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, (0.06 + 0.12 * this.speedBlend) * fwdDot, blend);

      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, -swing, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, swing, blend);
      this.legL.rotation.z = THREE.MathUtils.lerp(this.legL.rotation.z, strafeSwing, blend);
      this.legR.rotation.z = THREE.MathUtils.lerp(this.legR.rotation.z, -strafeSwing, blend);
      this.kneeL.rotation.x = THREE.MathUtils.lerp(this.kneeL.rotation.x, liftL * 0.68 + squash * 2.5, blend);
      this.kneeR.rotation.x = THREE.MathUtils.lerp(this.kneeR.rotation.x, liftR * 0.68 + squash * 2.5, blend);
      this.bootL.rotation.x = THREE.MathUtils.lerp(this.bootL.rotation.x, -slopePitch, blend);
      this.bootR.rotation.x = THREE.MathUtils.lerp(this.bootR.rotation.x, -slopePitch, blend);

      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, swing * 0.85, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -swing * 0.85, blend);
      this.elbowL.rotation.x = THREE.MathUtils.lerp(this.elbowL.rotation.x, -0.25 - 0.35 * this.speedBlend, blend);
      this.elbowR.rotation.x = THREE.MathUtils.lerp(this.elbowR.rotation.x, -0.25 - 0.35 * this.speedBlend, blend);
    } else {
      // Idle breathing + landing squash
      this.animTime += dt * 2.2;
      const breath = Math.sin(this.animTime) * 0.018;
      const squash = Math.sin((this.landSquash / 0.22) * Math.PI) * 0.14;
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(this.pelvisGroup.position.y, targetPelvisY + breath - squash, blend);
      this.pelvisGroup.rotation.y = THREE.MathUtils.lerp(this.pelvisGroup.rotation.y, 0, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 0, blend);
      this.bodyGroup.rotation.y = THREE.MathUtils.lerp(this.bodyGroup.rotation.y, 0, blend);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, breath, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -breath, blend);
      this.elbowL.rotation.x = THREE.MathUtils.lerp(this.elbowL.rotation.x, -0.18, blend);
      this.elbowR.rotation.x = THREE.MathUtils.lerp(this.elbowR.rotation.x, -0.18, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0, blend);
      this.legL.rotation.z = THREE.MathUtils.lerp(this.legL.rotation.z, 0, blend);
      this.legR.rotation.z = THREE.MathUtils.lerp(this.legR.rotation.z, 0, blend);
      this.kneeL.rotation.x = THREE.MathUtils.lerp(this.kneeL.rotation.x, squash * 3.0, blend);
      this.kneeR.rotation.x = THREE.MathUtils.lerp(this.kneeR.rotation.x, squash * 3.0, blend);
      this.bootL.rotation.x = THREE.MathUtils.lerp(this.bootL.rotation.x, -slopePitch, blend);
      this.bootR.rotation.x = THREE.MathUtils.lerp(this.bootR.rotation.x, -slopePitch, blend);
    }

    // Head look toward camera direction
    const headYaw = THREE.MathUtils.clamp(normalizeAngle((cameraYaw + Math.PI) - yaw), -0.85, 0.85);
    this.headGroup.rotation.y = THREE.MathUtils.lerp(this.headGroup.rotation.y, headYaw, blend);
    this.headGroup.rotation.x = THREE.MathUtils.lerp(this.headGroup.rotation.x, THREE.MathUtils.clamp(-cameraPitch * 0.65, -0.45, 0.45), blend);

    // Overlay gather/attack swing or hurt recoil
    if (this.actionTimer > 0) {
      this.actionTimer = Math.max(0, this.actionTimer - dt);
      const t = 1 - this.actionTimer / 0.36;
      this.armR.rotation.x = Math.sin(t * Math.PI) * -1.55;
      this.elbowR.rotation.x = -0.3;
      this.bodyGroup.rotation.y += Math.sin(t * Math.PI) * (this.actionType === 'attack' ? 0.28 : 0.16);
    }

    if (this.hurtTimer > 0) {
      const k = this.hurtTimer / 0.32;
      this.bodyGroup.rotation.x -= k * 0.22;
      this.headGroup.rotation.x -= k * 0.22;
    }
  }
}

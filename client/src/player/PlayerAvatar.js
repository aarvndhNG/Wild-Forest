import * as THREE from 'three';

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
  sprite.position.set(0, 2.45, 0);
  return sprite;
}

// Shared low-poly humanoid geometries (~1,650 tris total per character)
const SHARED = {
  torso: new THREE.CapsuleGeometry(0.24, 0.42, 6, 10),
  pack: new THREE.CapsuleGeometry(0.14, 0.28, 4, 8),
  neck: new THREE.CylinderGeometry(0.08, 0.1, 0.14, 8),
  head: new THREE.SphereGeometry(0.21, 12, 10),
  hair: new THREE.SphereGeometry(0.225, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
  eye: new THREE.SphereGeometry(0.028, 6, 6),
  limbUpper: new THREE.CapsuleGeometry(0.08, 0.26, 4, 8),
  hand: new THREE.SphereGeometry(0.075, 8, 6),
  legUpper: new THREE.CapsuleGeometry(0.095, 0.34, 4, 8),
  boot: new THREE.CapsuleGeometry(0.095, 0.14, 4, 8),
};

/**
 * Stylized-realistic low-poly humanoid survivor with articulated limbs,
 * backpack, face/hair, boots, and blended animation states.
 */
export class PlayerAvatar {
  constructor({ name = 'Survivor', color = '#38bdf8', showNametag = false } = {}) {
    this.root = new THREE.Group();
    this.animTime = 0;
    this.actionType = null;
    this.actionTimer = 0;
    this.hurtTimer = 0;
    this.deathProgress = 0;

    this.shirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });
    const shirtMat = this.shirtMat;
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    // Tapered rounded torso + backpack
    const torso = new THREE.Mesh(SHARED.torso, shirtMat);
    torso.position.y = 1.16;
    torso.scale.set(1.1, 1, 0.78);
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const pack = new THREE.Mesh(SHARED.pack, bootMat);
    pack.position.set(0, 1.18, -0.24);
    pack.scale.set(1.15, 1, 0.75);
    pack.castShadow = true;
    this.bodyGroup.add(pack);

    // Neck + Head + Hair + Eyes
    const neck = new THREE.Mesh(SHARED.neck, skinMat);
    neck.position.y = 1.56;
    this.bodyGroup.add(neck);

    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 1.76;
    const head = new THREE.Mesh(SHARED.head, skinMat);
    head.castShadow = true;
    const hair = new THREE.Mesh(SHARED.hair, hairMat);
    hair.position.y = 0.03;
    hair.rotation.x = -0.15;
    const eyeL = new THREE.Mesh(SHARED.eye, eyeMat);
    eyeL.position.set(-0.075, 0.02, 0.185);
    const eyeR = new THREE.Mesh(SHARED.eye, eyeMat);
    eyeR.position.set(0.075, 0.02, 0.185);
    this.headGroup.add(head, hair, eyeL, eyeR);
    this.bodyGroup.add(this.headGroup);

    // Articulated Arms + Hands
    this.armL = new THREE.Group();
    this.armL.position.set(-0.34, 1.42, 0);
    const armLMesh = new THREE.Mesh(SHARED.limbUpper, shirtMat);
    armLMesh.position.y = -0.22;
    armLMesh.castShadow = true;
    const handL = new THREE.Mesh(SHARED.hand, skinMat);
    handL.position.y = -0.46;
    this.armL.add(armLMesh, handL);

    this.armR = new THREE.Group();
    this.armR.position.set(0.34, 1.42, 0);
    const armRMesh = new THREE.Mesh(SHARED.limbUpper, shirtMat);
    armRMesh.position.y = -0.22;
    armRMesh.castShadow = true;
    const handR = new THREE.Mesh(SHARED.hand, skinMat);
    handR.position.y = -0.46;
    this.armR.add(armRMesh, handR);
    this.bodyGroup.add(this.armL, this.armR);

    // Articulated Legs + Boots
    this.legL = new THREE.Group();
    this.legL.position.set(-0.14, 0.82, 0);
    const legLMesh = new THREE.Mesh(SHARED.legUpper, pantsMat);
    legLMesh.position.y = -0.32;
    legLMesh.castShadow = true;
    const bootL = new THREE.Mesh(SHARED.boot, bootMat);
    bootL.rotation.x = Math.PI / 2;
    bootL.position.set(0, -0.7, 0.05);
    this.legL.add(legLMesh, bootL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.14, 0.82, 0);
    const legRMesh = new THREE.Mesh(SHARED.legUpper, pantsMat);
    legRMesh.position.y = -0.32;
    legRMesh.castShadow = true;
    const bootR = new THREE.Mesh(SHARED.boot, bootMat);
    bootR.rotation.x = Math.PI / 2;
    bootR.position.set(0, -0.7, 0.05);
    this.legR.add(legRMesh, bootR);
    this.bodyGroup.add(this.legL, this.legR);

    if (showNametag) {
      this.root.add(createNametag(name, color));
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

  updateAnimation(dt, animState) {
    const blend = Math.min(1, dt * 12);

    if (animState === 'death') {
      this.deathProgress = Math.min(1, this.deathProgress + dt * 2.5);
      const p = this.deathProgress;
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, -Math.PI * 0.48, blend);
      this.bodyGroup.position.y = THREE.MathUtils.lerp(this.bodyGroup.position.y, 0.22 * p, blend);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, -0.5, blend);
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, 0.5, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0.15, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, -0.1, blend);
      this.shirtMat.emissive.setHex(0x000000);
      return;
    }

    // Recover from death if respawned
    if (this.deathProgress > 0) {
      this.deathProgress = 0;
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

    if (animState === 'walk' || animState === 'sprint') {
      const rate = animState === 'sprint' ? 13 : 8;
      this.animTime += dt * rate;
      const amp = animState === 'sprint' ? 0.78 : 0.48;
      const swing = Math.sin(this.animTime) * amp;
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, swing, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -swing, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, -swing, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, swing, blend);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, animState === 'sprint' ? 0.16 : 0.04, blend);
      this.bodyGroup.position.y = Math.abs(Math.sin(this.animTime)) * 0.05;
    } else if (animState === 'jump') {
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 0.08, blend);
      this.bodyGroup.position.y = THREE.MathUtils.lerp(this.bodyGroup.position.y, 0.06, blend);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, -0.85, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -0.85, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, -0.45, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0.35, blend);
    } else if (animState === 'swim') {
      this.animTime += dt * 7;
      const stroke = Math.sin(this.animTime) * 0.7;
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 0.95, blend);
      this.armL.rotation.x = stroke;
      this.armR.rotation.x = -stroke;
      this.legL.rotation.x = -stroke * 0.5;
      this.legR.rotation.x = stroke * 0.5;
    } else if (animState === 'drive') {
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 0.18, blend);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, -0.75, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -0.75, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, -0.65, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, -0.65, blend);
    } else {
      // Idle breathing
      this.animTime += dt * 2.2;
      const breath = Math.sin(this.animTime) * 0.03;
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(this.bodyGroup.rotation.x, 0, blend);
      this.bodyGroup.position.y = breath;
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, breath, blend);
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -breath, blend);
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0, blend);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0, blend);
    }

    // Overlay one-shot gather/attack swing or hurt recoil
    if (this.actionTimer > 0) {
      this.actionTimer = Math.max(0, this.actionTimer - dt);
      const t = 1 - this.actionTimer / 0.36;
      const swingArc = Math.sin(t * Math.PI) * -1.55;
      this.armR.rotation.x = swingArc;
      this.bodyGroup.rotation.y = Math.sin(t * Math.PI) * (this.actionType === 'attack' ? 0.28 : 0.16);
    } else {
      this.bodyGroup.rotation.y = THREE.MathUtils.lerp(this.bodyGroup.rotation.y, 0, blend);
    }

    if (this.hurtTimer > 0) {
      const k = this.hurtTimer / 0.32;
      this.bodyGroup.rotation.x -= k * 0.22;
      this.headGroup.rotation.x = -k * 0.25;
    } else {
      this.headGroup.rotation.x = THREE.MathUtils.lerp(this.headGroup.rotation.x, 0, blend);
    }
  }
}

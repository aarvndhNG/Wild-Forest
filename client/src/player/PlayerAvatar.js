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
  sprite.position.set(0, 2.35, 0);
  return sprite;
}

/**
 * Procedural 3D survivor character with articulated limbs for walk, sprint, and swim animations.
 */
export class PlayerAvatar {
  constructor({ name = 'Survivor', color = '#38bdf8', showNametag = false } = {}) {
    this.root = new THREE.Group();
    this.animTime = 0;

    const shirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.6 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.78, 0.36), shirtMat);
    torso.position.y = 1.15;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
    head.position.y = 1.78;
    head.castShadow = true;
    this.bodyGroup.add(head);

    this.armL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.68, 0.22), shirtMat);
    this.armL.position.set(-0.46, 1.18, 0);
    this.armR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.68, 0.22), shirtMat);
    this.armR.position.set(0.46, 1.18, 0);
    this.bodyGroup.add(this.armL, this.armR);

    this.legL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.26), pantsMat);
    this.legL.position.set(-0.18, 0.4, 0);
    this.legR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.72, 0.26), pantsMat);
    this.legR.position.set(0.18, 0.4, 0);
    this.bodyGroup.add(this.legL, this.legR);

    if (showNametag) {
      this.root.add(createNametag(name, color));
    }
  }

  updateAnimation(dt, animState) {
    if (animState === 'walk' || animState === 'sprint') {
      const rate = animState === 'sprint' ? 13 : 8;
      this.animTime += dt * rate;
      const swing = Math.sin(this.animTime) * (animState === 'sprint' ? 0.75 : 0.48);
      this.armL.rotation.x = swing;
      this.armR.rotation.x = -swing;
      this.legL.rotation.x = -swing;
      this.legR.rotation.x = swing;
      this.bodyGroup.rotation.x = animState === 'sprint' ? 0.14 : 0;
    } else if (animState === 'swim') {
      this.animTime += dt * 7;
      const stroke = Math.sin(this.animTime) * 0.65;
      this.bodyGroup.rotation.x = 0.85;
      this.armL.rotation.x = stroke;
      this.armR.rotation.x = -stroke;
      this.legL.rotation.x = -stroke * 0.5;
      this.legR.rotation.x = stroke * 0.5;
    } else {
      this.bodyGroup.rotation.x = 0;
      this.armL.rotation.x *= 0.8;
      this.armR.rotation.x *= 0.8;
      this.legL.rotation.x *= 0.8;
      this.legR.rotation.x *= 0.8;
    }
  }
}

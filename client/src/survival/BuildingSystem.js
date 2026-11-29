import * as THREE from 'three';

function makeStructureMesh(type) {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });

  if (type === 'campfire') {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
      rock.position.set(Math.cos(a) * 0.65, 0.14, Math.sin(a) * 0.65);
      g.add(rock);
    }
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.85, 6),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    flame.position.y = 0.5;
    const light = new THREE.PointLight(0xfb923c, 4.5, 16, 1.5);
    light.position.y = 1.1;
    g.add(flame, light);
    g.userData.flame = flame;
    g.userData.light = light;
  } else if (type === 'foundation') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.35, 3.6), woodMat);
    mesh.position.y = 0.17;
    mesh.receiveShadow = true;
    g.add(mesh);
  } else if (type === 'wall') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 0.32), woodMat);
    mesh.position.y = 1.4;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  } else if (type === 'roof') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.28, 3.8), woodMat);
    mesh.position.y = 2.95;
    mesh.castShadow = true;
    g.add(mesh);
  } else if (type === 'door') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.26), new THREE.MeshStandardMaterial({ color: 0x92400e }));
    mesh.position.y = 1.3;
    mesh.castShadow = true;
    g.add(mesh);
    g.userData.isDoor = true;
    g.userData.open = false;
  } else if (type === 'chest') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.85), new THREE.MeshStandardMaterial({ color: 0xb45309 }));
    mesh.position.y = 0.4;
    mesh.castShadow = true;
    g.add(mesh);
  }
  return g;
}

/**
 * Manages player-built campfires, walls, foundations, roofs, doors, and chests.
 */
export class BuildingSystem {
  constructor(scene) {
    this.scene = scene;
    this.structures = new Map();
  }

  addStructure(data) {
    if (!data || this.structures.has(data.id)) return;
    const mesh = makeStructureMesh(data.type);
    mesh.position.set(data.x, data.y, data.z);
    mesh.rotation.y = data.rotY || 0;
    this.scene.add(mesh);
    this.structures.set(data.id, { ...data, mesh });
  }

  syncAll(list = []) {
    for (const s of list) this.addStructure(s);
  }

  removeStructure(id) {
    const entry = this.structures.get(id);
    if (!entry) return;
    this.scene.remove(entry.mesh);
    this.structures.delete(id);
  }

  isNearCampfire(pos) {
    for (const s of this.structures.values()) {
      if (s.type === 'campfire' && Math.hypot(s.x - pos.x, s.z - pos.z) <= 9.5) {
        return true;
      }
    }
    return false;
  }

  toggleNearestDoor(pos) {
    for (const s of this.structures.values()) {
      if (s.type === 'door' && Math.hypot(s.x - pos.x, s.z - pos.z) <= 4.5) {
        s.mesh.userData.open = !s.mesh.userData.open;
        s.mesh.rotation.y = (s.rotY || 0) + (s.mesh.userData.open ? Math.PI / 2 : 0);
        return true;
      }
    }
    return false;
  }

  update(timeSec) {
    for (const s of this.structures.values()) {
      if (s.type === 'campfire' && s.mesh.userData.flame) {
        const flicker = 0.85 + Math.sin(timeSec * 14 + s.x) * 0.18;
        s.mesh.userData.flame.scale.set(1, flicker, 1);
        s.mesh.userData.light.intensity = 4.0 + flicker * 1.4;
      }
    }
  }
}

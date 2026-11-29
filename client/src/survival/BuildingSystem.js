import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function createWoodPlankTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#7c4a24';
  ctx.fillRect(0, 0, 128, 128);

  // Horizontal plank seams & wood grain
  for (let y = 0; y < 128; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, 128, 2);
  }
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,180,0.06)' : 'rgba(30,15,5,0.12)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 18 + Math.random() * 24, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let SHARED_WOOD_MAT = null;
let SHARED_LOG_MAT = null;
let SHARED_IRON_MAT = null;
let SHARED_GEO = null;

function initSharedBuildingAssets() {
  if (SHARED_GEO) return;
  const woodTex = createWoodPlankTexture();
  SHARED_WOOD_MAT = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85, metalness: 0.04 });
  SHARED_LOG_MAT = new THREE.MeshStandardMaterial({ color: 0x5c3416, roughness: 0.92 });
  SHARED_IRON_MAT = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.75 });

  // Foundation: 4 corner posts + 6 planks merged
  const fParts = [];
  for (const [px, pz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
    const post = new THREE.CylinderGeometry(0.14, 0.16, 0.55, 7);
    post.translate(px, 0.22, pz);
    fParts.push(post);
  }
  for (let i = 0; i < 6; i++) {
    const plank = new THREE.BoxGeometry(3.6, 0.14, 0.56);
    plank.translate(0, 0.36, -1.45 + i * 0.58);
    fParts.push(plank);
  }

  // Wall: 2 end logs + 5 stacked horizontal beams merged
  const wParts = [];
  for (const px of [-1.68, 1.68]) {
    const post = new THREE.CylinderGeometry(0.14, 0.15, 2.85, 7);
    post.translate(px, 1.42, 0);
    wParts.push(post);
  }
  for (let i = 0; i < 5; i++) {
    const beam = new THREE.BoxGeometry(3.45, 0.52, 0.26);
    beam.translate((i % 2 === 0 ? 0.02 : -0.02), 0.28 + i * 0.54, 0);
    wParts.push(beam);
  }

  // Pitched Gabled Roof with overhang eaves
  const rParts = [];
  const slopeL = new THREE.BoxGeometry(2.35, 0.18, 4.1);
  slopeL.rotateZ(0.42);
  slopeL.translate(-1.02, 3.35, 0);
  const slopeR = new THREE.BoxGeometry(2.35, 0.18, 4.1);
  slopeR.rotateZ(-0.42);
  slopeR.translate(1.02, 3.35, 0);
  const ridge = new THREE.CylinderGeometry(0.1, 0.1, 4.15, 6);
  ridge.rotateX(Math.PI / 2);
  ridge.translate(0, 3.82, 0);
  rParts.push(slopeL, slopeR, ridge);

  // Door Frame
  const dfParts = [];
  const pL = new THREE.CylinderGeometry(0.11, 0.12, 2.75, 7);
  pL.translate(-0.92, 1.37, 0);
  const pR = new THREE.CylinderGeometry(0.11, 0.12, 2.75, 7);
  pR.translate(0.92, 1.37, 0);
  const lintel = new THREE.BoxGeometry(2.05, 0.22, 0.26);
  lintel.translate(0, 2.7, 0);
  dfParts.push(pL, pR, lintel);

  SHARED_GEO = {
    foundation: mergeGeometries(fParts),
    wall: mergeGeometries(wParts),
    roof: mergeGeometries(rParts),
    doorFrame: mergeGeometries(dfParts),
    doorLeaf: new THREE.BoxGeometry(1.68, 2.5, 0.14),
    stone: new THREE.DodecahedronGeometry(0.22, 0),
    log: new THREE.CylinderGeometry(0.09, 0.11, 1.25, 7),
  };
}

function makeStructureMesh(type) {
  initSharedBuildingAssets();
  const g = new THREE.Group();

  if (type === 'campfire') {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const rock = new THREE.Mesh(SHARED_GEO.stone, stoneMat);
      rock.position.set(Math.cos(a) * 0.68, 0.12, Math.sin(a) * 0.68);
      rock.rotation.set(a, a * 0.5, 0);
      g.add(rock);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(SHARED_GEO.log, SHARED_LOG_MAT);
      log.rotation.z = Math.PI / 2 - 0.22;
      log.rotation.y = (i / 3) * Math.PI;
      log.position.y = 0.2;
      g.add(log);
    }
    const embers = new THREE.Mesh(
      new THREE.CircleGeometry(0.45, 10),
      new THREE.MeshBasicMaterial({ color: 0xea580c })
    );
    embers.rotation.x = -Math.PI / 2;
    embers.position.y = 0.05;

    const flameOuter = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 0.95, 7),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.88 })
    );
    flameOuter.position.y = 0.55;
    const flameInner = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.65, 6),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    flameInner.position.y = 0.42;

    const light = new THREE.PointLight(0xfb923c, 5.0, 18, 1.5);
    light.position.y = 1.15;

    // Pooled smoke/spark particles above fire
    const pCount = 18;
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 0.4;
      pPos[i * 3 + 1] = 0.5 + Math.random() * 2.2;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
    }
    const pGeo = new THREE.BufferGeometry();
    const pAttr = new THREE.BufferAttribute(pPos, 3);
    pGeo.setAttribute('position', pAttr);
    const smoke = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0xfdba74, size: 0.18, transparent: true, opacity: 0.65 })
    );

    g.add(embers, flameOuter, flameInner, light, smoke);
    g.userData.flame = flameOuter;
    g.userData.flameInner = flameInner;
    g.userData.light = light;
    g.userData.smokeAttr = pAttr;
    g.userData.smokePos = pPos;
  } else if (type === 'foundation') {
    const mesh = new THREE.Mesh(SHARED_GEO.foundation, SHARED_WOOD_MAT);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    g.add(mesh);
  } else if (type === 'wall') {
    const mesh = new THREE.Mesh(SHARED_GEO.wall, SHARED_WOOD_MAT);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  } else if (type === 'roof') {
    const mesh = new THREE.Mesh(SHARED_GEO.roof, SHARED_WOOD_MAT);
    mesh.castShadow = true;
    g.add(mesh);
  } else if (type === 'door') {
    const frame = new THREE.Mesh(SHARED_GEO.doorFrame, SHARED_LOG_MAT);
    frame.castShadow = true;
    const leafPivot = new THREE.Group();
    leafPivot.position.set(-0.84, 1.32, 0);
    const leaf = new THREE.Mesh(SHARED_GEO.doorLeaf, SHARED_WOOD_MAT);
    leaf.position.x = 0.84;
    leaf.castShadow = true;
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), SHARED_IRON_MAT);
    handle.position.set(1.48, 0, 0.1);
    leafPivot.add(leaf, handle);
    g.add(frame, leafPivot);
    g.userData.isDoor = true;
    g.userData.leafPivot = leafPivot;
    g.userData.open = false;
  } else if (type === 'chest') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.52, 0.8), SHARED_WOOD_MAT);
    base.position.y = 0.26;
    base.castShadow = true;
    const band1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.54, 0.84), SHARED_IRON_MAT);
    band1.position.set(-0.38, 0.26, 0);
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.54, 0.84), SHARED_IRON_MAT);
    band2.position.set(0.38, 0.26, 0);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.52, -0.4);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.2, 8, 1, false, 0, Math.PI), SHARED_WOOD_MAT);
    lid.rotation.z = Math.PI / 2;
    lid.position.set(0, 0, 0.4);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.06), SHARED_IRON_MAT);
    lock.position.set(0, 0, 0.82);
    lidPivot.add(lid, lock);

    g.add(base, band1, band2, lidPivot);
    g.userData.lidPivot = lidPivot;
  }
  return g;
}

/**
 * Manages player-built plank/log structures and animated campfires.
 */
export class BuildingSystem {
  constructor(scene, worldSim = null) {
    this.scene = scene;
    this.worldSim = worldSim;
    this.structures = new Map();
  }

  addStructure(data) {
    if (!data || this.structures.has(data.id)) return;
    const mesh = makeStructureMesh(data.type);
    mesh.position.set(data.x, data.y, data.z);
    mesh.rotation.y = data.rotY || 0;
    this.scene.add(mesh);
    this.structures.set(data.id, { ...data, mesh });
    this.worldSim?.addStructureCollider(data);
  }

  syncAll(list = []) {
    for (const s of list) this.addStructure(s);
  }

  removeStructure(id) {
    const entry = this.structures.get(id);
    if (!entry) return;
    this.scene.remove(entry.mesh);
    this.structures.delete(id);
    this.worldSim?.removeStructureCollider(id);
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
        s.open = s.mesh.userData.open;
        if (s.mesh.userData.leafPivot) {
          s.mesh.userData.leafPivot.rotation.y = s.mesh.userData.open ? Math.PI / 2 : 0;
        }
        this.worldSim?.addStructureCollider(s);
        return true;
      }
    }
    return false;
  }

  findNearestChest(pos, maxDist = 4.2) {
    for (const s of this.structures.values()) {
      if (s.type === 'chest' && Math.hypot(s.x - pos.x, s.z - pos.z) <= maxDist) {
        if (!s.items) s.items = { wood: 0, stone: 0 };
        return s;
      }
    }
    return null;
  }

  update(timeSec) {
    for (const s of this.structures.values()) {
      if (s.type === 'campfire' && s.mesh.userData.flame) {
        const flicker = 0.85 + Math.sin(timeSec * 14 + s.x) * 0.2;
        s.mesh.userData.flame.scale.set(1, flicker, 1);
        s.mesh.userData.flameInner.scale.set(1, 0.9 + Math.cos(timeSec * 18) * 0.2, 1);
        s.mesh.userData.light.intensity = 4.2 + flicker * 1.5;

        const pPos = s.mesh.userData.smokePos;
        if (pPos) {
          for (let i = 0; i < pPos.length; i += 3) {
            pPos[i + 1] += 0.025;
            if (pPos[i + 1] > 2.8) pPos[i + 1] = 0.5;
          }
          s.mesh.userData.smokeAttr.needsUpdate = true;
        }
      }
    }
  }
}

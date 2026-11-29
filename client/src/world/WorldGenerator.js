import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL } from '../../../shared/protocol.js';
import { createSeededRng, getBiomeAt, getTerrainHeight } from '../../../shared/worldMath.js';

const CHUNK_SIZE = 64;

/**
 * Generates deterministic chunked terrain, animated water shader,
 * instanced trees/rocks/bushes, and wind-animated grass.
 */
export class WorldGenerator {
  constructor(scene, seed = 123456) {
    this.scene = scene;
    this.seed = seed;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.chunks = new Map();
    this.viewDistanceChunks = 3;
    this.grassDensityScale = 1.0;

    this.waterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      uSkyColor: { value: new THREE.Color(0x60a5fa) },
    };

    this.grassUniforms = {
      uTime: { value: 0 },
    };

    this.buildWaterPlane();
    this.buildInstancedProps();
  }

  buildWaterPlane() {
    const waterGeo = new THREE.PlaneGeometry(ISLAND_RADIUS * 4, ISLAND_RADIUS * 4, 96, 96);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 pos = position;
          float w1 = sin(pos.x * 0.14 + uTime * 1.4) * 0.14;
          float w2 = cos(pos.z * 0.18 + uTime * 1.1) * 0.11;
          pos.y += w1 + w2;
          vWave = w1 + w2;
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uSkyColor;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 normal = normalize(vec3(-vWave * 0.45, 1.0, vWave * 0.35));
          float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
          vec3 deepColor = vec3(0.03, 0.19, 0.32);
          vec3 shallowColor = vec3(0.08, 0.46, 0.56);
          vec3 base = mix(deepColor, shallowColor, clamp(vWave * 2.5 + 0.5, 0.0, 1.0));
          vec3 refl = mix(base, uSkyColor, fresnel * 0.65);

          vec3 halfVec = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 48.0);
          vec3 color = refl + vec3(1.0, 0.96, 0.85) * spec * 0.65;
          gl_FragColor = vec4(color, 0.84);
        }
      `,
    });

    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.root.add(this.waterMesh);
  }

  createChunk(cx, cz, segments = 24) {
    const key = `${cx},${cz}`;
    if (this.chunks.has(key)) return;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = originX + pos.getX(i);
      const wz = originZ + pos.getZ(i);
      const wy = getTerrainHeight(this.seed, wx, wz);
      pos.setY(i, wy);

      const biome = getBiomeAt(this.seed, wx, wz);
      if (biome === 'water') col.setHex(0xc2b280);
      else if (biome === 'beach') col.setHex(0xe7d39f);
      else if (biome === 'snow') col.setHex(0xe2e8f0);
      else if (biome === 'hills') col.setHex(0x4d7c0f);
      else col.setHex(0x2f6b3b);

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(originX, 0, originZ);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.chunks.set(key, mesh);
  }

  updateStreaming(playerX, playerZ, qualityPreset = 'high') {
    const segs = qualityPreset === 'low' ? 14 : qualityPreset === 'medium' ? 20 : 28;
    const pcx = Math.round(playerX / CHUNK_SIZE);
    const pcz = Math.round(playerZ / CHUNK_SIZE);
    const radius = this.viewDistanceChunks;

    const needed = new Set();
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = `${cx},${cz}`;
        needed.add(key);
        if (!this.chunks.has(key)) {
          this.createChunk(cx, cz, segs);
        }
      }
    }

    // Unload far chunks to keep memory bounded
    for (const [key, mesh] of this.chunks.entries()) {
      if (!needed.has(key)) {
        this.root.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.chunks.delete(key);
      }
    }
  }

  buildInstancedProps() {
    const rng = createSeededRng(this.seed + 77);
    const dummy = new THREE.Object3D();

    // 1. Pine Trees (Trunk + Foliage InstancedMesh)
    const treePositions = [];
    for (let i = 0; i < 420; i++) {
      const a = rng() * Math.PI * 2;
      const r = 14 + rng() * (ISLAND_RADIUS - 24);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const biome = getBiomeAt(this.seed, x, z);
      if (biome === 'forest' || biome === 'hills') {
        treePositions.push({ x, y: getTerrainHeight(this.seed, x, z), z, s: 0.8 + rng() * 0.65 });
      }
    }

    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
    const crownGeo = new THREE.ConeGeometry(2.1, 5.2, 7);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.8 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
    trunks.castShadow = true;
    crowns.castShadow = true;

    treePositions.forEach((t, idx) => {
      dummy.position.set(t.x, t.y + 1.6 * t.s, t.z);
      dummy.scale.setScalar(t.s);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x, t.y + 4.4 * t.s, t.z);
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);
    });
    this.root.add(trunks, crowns);

    // 2. Rocks
    const rockPositions = [];
    for (let i = 0; i < 130; i++) {
      const a = rng() * Math.PI * 2;
      const r = 12 + rng() * (ISLAND_RADIUS - 20);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = getTerrainHeight(this.seed, x, z);
      if (y > WATER_LEVEL + 0.4) {
        rockPositions.push({ x, y, z, s: 0.6 + rng() * 1.1 });
      }
    }
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
    rocks.castShadow = true;
    rockPositions.forEach((rk, idx) => {
      dummy.position.set(rk.x, rk.y + 0.4 * rk.s, rk.z);
      dummy.scale.set(rk.s * 1.2, rk.s * 0.8, rk.s);
      dummy.rotation.set(rng(), rng(), rng());
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);
    });
    this.root.add(rocks);

    // 3. Wind-animated Grass Blades (InstancedMesh)
    const grassPositions = [];
    for (let i = 0; i < 1600; i++) {
      const a = rng() * Math.PI * 2;
      const r = 4 + rng() * (ISLAND_RADIUS - 26);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (getBiomeAt(this.seed, x, z) === 'forest') {
        grassPositions.push({ x, y: getTerrainHeight(this.seed, x, z), z });
      }
    }
    const grassGeo = new THREE.ConeGeometry(0.14, 0.85, 3);
    grassGeo.translate(0, 0.42, 0);
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.85 });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassUniforms.uTime;
      shader.vertexShader = `uniform float uTime;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.x += sin(uTime * 2.2 + position.y * 2.0) * 0.14 * position.y;`
      );
    };
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassPositions.length);
    grassPositions.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.scale.setScalar(0.8 + rng() * 0.6);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.updateMatrix();
      this.grassMesh.setMatrixAt(idx, dummy.matrix);
    });
    this.root.add(this.grassMesh);
  }

  update(dt, sunDir, skyColor) {
    this.waterUniforms.uTime.value += dt;
    this.grassUniforms.uTime.value += dt;
    this.waterUniforms.uSunDir.value.copy(sunDir);
    this.waterUniforms.uSkyColor.value.copy(skyColor);
  }
}

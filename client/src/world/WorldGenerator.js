import * as THREE from 'three';
import { ISLAND_RADIUS, WATER_LEVEL, WAVE_PARAMS, getWeatherWaveScale } from '../../../shared/protocol.js';
import { createSeededRng, generateWorldProps, getBiomeAt, getTerrainHeight, getWorldFeatures } from '../../../shared/worldMath.js';
import {
  createBushGeometry,
  createFernTexture,
  createGrassClumpGeometry,
  createRockVariants,
  createTreeSpeciesGeometries,
} from './FoliageModels.js';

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
    this.pendingChunks = new Set();
    this.viewDistanceChunks = 3;
    this.grassDensityScale = 1.0;
    this.maxGrassCount = 0;

    this.terrainWorker = typeof Worker !== 'undefined'
      ? new Worker(new URL('./terrainWorker.js', import.meta.url), { type: 'module' })
      : null;

    this.terrainDetailTex = this.createTerrainDetailTexture();
    this.terrainMaterial = this.createTerrainSplatMaterial();

    if (this.terrainWorker) {
      this.terrainWorker.onmessage = (e) => {
        const { key, cx, cz, positions, normals, uvs, indices } = e.data;
        this.pendingChunks.delete(key);
        if (this.chunks.has(key)) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setIndex(new THREE.BufferAttribute(indices, 1));
        const mesh = new THREE.Mesh(geo, this.terrainMaterial);
        mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
        mesh.receiveShadow = true;
        this.root.add(mesh);
        this.chunks.set(key, mesh);
      };
    }

    this.waterUniforms = {
      uTime: { value: 0 },
      uWaveScale: { value: 1.0 },
      uFreqX: { value: WAVE_PARAMS.freqX },
      uSpeedX: { value: WAVE_PARAMS.speedX },
      uAmpX: { value: WAVE_PARAMS.baseAmpX },
      uFreqZ: { value: WAVE_PARAMS.freqZ },
      uSpeedZ: { value: WAVE_PARAMS.speedZ },
      uAmpZ: { value: WAVE_PARAMS.baseAmpZ },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      uSkyColor: { value: new THREE.Color(0x60a5fa) },
      uRipplePos: { value: new THREE.Vector2(0, 0) },
    };

    this.grassUniforms = {
      uTime: { value: 0 },
    };

    this.treeInstanceMap = new Map(); // propId -> { trunkMesh, crownMesh, idx }
    this.rockInstanceMap = new Map(); // propId -> { mesh, idx }
    this.leafCount = 140;
    this.leafPositions = new Float32Array(this.leafCount * 3);
    for (let i = 0; i < this.leafCount; i++) {
      this.leafPositions[i * 3] = (Math.random() - 0.5) * 50;
      this.leafPositions[i * 3 + 1] = 1 + Math.random() * 14;
      this.leafPositions[i * 3 + 2] = (Math.random() - 0.5) * 50;
    }
    const leafGeo = new THREE.BufferGeometry();
    this.leafAttr = new THREE.BufferAttribute(this.leafPositions, 3);
    leafGeo.setAttribute('position', this.leafAttr);
    this.leafPoints = new THREE.Points(
      leafGeo,
      new THREE.PointsMaterial({ color: 0xa3e635, size: 0.22, transparent: true, opacity: 0.75 })
    );
    this.root.add(this.leafPoints);

    this.buildWaterPlane();
    this.buildInstancedProps();
  }

  createTerrainDetailTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1200; i++) {
      const v = 100 + Math.floor(Math.random() * 55);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  createTerrainSplatMaterial() {
    const mat = new THREE.MeshStandardMaterial({
      map: this.terrainDetailTex,
      roughness: 0.9,
      metalness: 0.03,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = `
        varying vec3 vWorldPosSplat;
        varying vec3 vWorldNormSplat;
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWorldPosSplat = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vWorldNormSplat = normalize(mat3(modelMatrix) * objectNormal);`
      );
      shader.fragmentShader = `
        varying vec3 vWorldPosSplat;
        varying vec3 vWorldNormSplat;
      ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float h = vWorldPosSplat.y;
         float slope = 1.0 - clamp(vWorldNormSplat.y, 0.0, 1.0);
         vec3 sandCol = vec3(0.86, 0.78, 0.56);
         vec3 wetSandCol = vec3(0.55, 0.47, 0.32);
         vec3 grassCol = vec3(0.20, 0.48, 0.22);
         vec3 dirtCol = vec3(0.36, 0.28, 0.18);
         vec3 cliffCol = vec3(0.36, 0.39, 0.43);
         vec3 snowCol = vec3(0.90, 0.93, 0.96);

         // Wet-sand shoreline blend
         float wetMix = smoothstep(0.55, -0.25, h);
         vec3 beach = mix(sandCol, wetSandCol, wetMix);

         // Grass vs beach
         float grassMix = smoothstep(0.9, 2.0, h);
         vec3 col = mix(beach, grassCol, grassMix);

         // Snow on high peaks or north
         float snowMix = smoothstep(10.5, 13.0, h);
         col = mix(col, snowCol, snowMix);

         // Cliff rock on steep slopes with triplanar striations
         float cliffMix = smoothstep(0.22, 0.42, slope);
         float strata = 0.88 + 0.12 * sin(vWorldPosSplat.y * 3.5 + vWorldPosSplat.x * 0.4);
         col = mix(col, cliffCol * strata, cliffMix);

         // Subtle dirt patches
         float dirtPatch = smoothstep(0.4, 0.8, sin(vWorldPosSplat.x * 0.08) * cos(vWorldPosSplat.z * 0.08));
         col = mix(col, dirtCol, dirtPatch * 0.22 * grassMix * (1.0 - cliffMix));

         diffuseColor.rgb *= col * 1.45;`
      );
    };
    return mat;
  }

  buildWaterPlane() {
    const waterGeo = new THREE.PlaneGeometry(ISLAND_RADIUS * 4, ISLAND_RADIUS * 4, 96, 96);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      transparent: true,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWaveScale;
        uniform float uFreqX;
        uniform float uSpeedX;
        uniform float uAmpX;
        uniform float uFreqZ;
        uniform float uSpeedZ;
        uniform float uAmpZ;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 pos = position;
          float w1 = sin(pos.x * uFreqX + uTime * uSpeedX) * uAmpX;
          float w2 = cos(pos.z * uFreqZ + uTime * uSpeedZ) * uAmpZ;
          float wave = (w1 + w2) * uWaveScale;
          pos.y += wave;
          vWave = wave;
          vec4 worldPos = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uSkyColor;
        uniform float uTime;
        uniform vec2 uRipplePos;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 normal = normalize(vec3(-vWave * 0.45, 1.0, vWave * 0.35));
          float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
          vec3 deepColor = vec3(0.02, 0.16, 0.29);
          vec3 shallowColor = vec3(0.08, 0.48, 0.56);
          vec3 base = mix(deepColor, shallowColor, clamp(vWave * 2.5 + 0.5, 0.0, 1.0));
          vec3 refl = mix(base, uSkyColor, fresnel * 0.68);

          // Interactive player/boat ripple rings
          float rDist = length(vWorldPos.xz - uRipplePos);
          float ripple = sin(rDist * 2.4 - uTime * 5.0) * exp(-rDist * 0.18) * 0.18;

          // Shore/crest foam + sun sparkles
          float foam = smoothstep(0.14, 0.26, abs(vWave) + max(0.0, ripple));
          vec3 halfVec = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 56.0);
          vec3 color = refl + vec3(1.0, 0.96, 0.85) * spec * 0.72 + vec3(0.88, 0.96, 1.0) * foam * 0.28;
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
    const baseSegs = qualityPreset === 'low' ? 18 : qualityPreset === 'medium' ? 28 : 44;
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
        if (!this.chunks.has(key) && !this.pendingChunks.has(key)) {
          // LOD rings: inner ring uses full segments, outer ring uses half segments
          const ringDist = Math.max(Math.abs(dx), Math.abs(dz));
          const segs = ringDist <= 1 ? baseSegs : Math.max(8, Math.floor(baseSegs * 0.5));
          if (this.terrainWorker) {
            this.pendingChunks.add(key);
            this.terrainWorker.postMessage({ key, seed: this.seed, cx, cz, chunkSize: CHUNK_SIZE, segments: segs });
          } else {
            this.createChunk(cx, cz, segs);
          }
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
    const { trees: treePositions, rocks: rockPositions, grass: grassPositions } = generateWorldProps(this.seed);
    const rng = createSeededRng(this.seed + 909);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    // 1. 3 Tree Species (Pine, Oak, Dead) with per-instance lean & tint
    const { pineTrunk, pineCrown, oakTrunk, oakCrown, deadTrunk } = createTreeSpeciesGeometries();
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.92 });
    const deadBarkMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.95 });
    const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });

    const pines = treePositions.filter((_, i) => i % 10 < 5);
    const oaks = treePositions.filter((_, i) => i % 10 >= 5 && i % 10 < 8);
    const deads = treePositions.filter((_, i) => i % 10 >= 8);

    const populateTrees = (list, trunkGeo, crownGeo, tMat) => {
      if (list.length === 0) return { trunkMesh: null, crownMesh: null };
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, tMat, list.length);
      trunkMesh.castShadow = true;
      const crownMesh = crownGeo ? new THREE.InstancedMesh(crownGeo, foliageMat, list.length) : null;
      if (crownMesh) crownMesh.castShadow = true;

      list.forEach((t, idx) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.scale.setScalar(t.s);
        dummy.rotation.set((rng() - 0.5) * 0.08, t.rotY, (rng() - 0.5) * 0.08);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(idx, dummy.matrix);
        if (crownMesh) {
          crownMesh.setMatrixAt(idx, dummy.matrix);
          tint.setHSL(0.28 + (rng() - 0.5) * 0.07, 0.45, 0.85 + rng() * 0.25);
          crownMesh.setColorAt(idx, tint);
        }
        this.treeInstanceMap.set(`tree_${t.index}`, { trunkMesh, crownMesh, idx });
      });
      this.root.add(trunkMesh);
      if (crownMesh) {
        crownMesh.instanceColor.needsUpdate = true;
        this.root.add(crownMesh);
      }
      return { trunkMesh, crownMesh };
    };

    const pineMeshes = populateTrees(pines, pineTrunk, pineCrown, barkMat);
    const oakMeshes = populateTrees(oaks, oakTrunk, oakCrown, barkMat);
    const deadMeshes = populateTrees(deads, deadTrunk, null, deadBarkMat);
    this.trunks = pineMeshes.trunkMesh;
    this.crowns = pineMeshes.crownMesh;
    this.oakMeshes = oakMeshes;
    this.deadMeshes = deadMeshes;

    // 2. 4 Noise-displaced Rock Variants with moss & vertex AO
    const rockGeos = createRockVariants();
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    const rockBuckets = [[], [], [], []];
    rockPositions.forEach((rk, i) => rockBuckets[i % 4].push(rk));
    this.rockMeshes = rockBuckets.map((bucket, vIdx) => {
      if (bucket.length === 0) return null;
      const mesh = new THREE.InstancedMesh(rockGeos[vIdx], rockMat, bucket.length);
      mesh.castShadow = true;
      bucket.forEach((rk, idx) => {
        dummy.position.set(rk.x, rk.y + 0.35 * rk.s, rk.z);
        dummy.scale.set(rk.s * 1.15, rk.s * 0.85, rk.s);
        dummy.rotation.set(rk.rx * 0.4, rk.ry * Math.PI, rk.rz * 0.4);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        this.rockInstanceMap.set(`rock_${rk.index}`, { mesh, idx });
      });
      this.root.add(mesh);
      return mesh;
    });

    // 3. Bushes, Ferns, Reeds near water, Mushrooms
    const bushGeo = createBushGeometry();
    const bushMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, 90);
    for (let i = 0; i < 90; i++) {
      const a = rng() * Math.PI * 2;
      const r = 10 + rng() * (ISLAND_RADIUS - 25);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = getTerrainHeight(this.seed, x, z);
      dummy.position.set(x, y > WATER_LEVEL ? y : -99, z);
      dummy.scale.setScalar(0.75 + rng() * 0.55);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.updateMatrix();
      bushMesh.setMatrixAt(i, dummy.matrix);
    }
    this.root.add(bushMesh);

    const fernTex = createFernTexture();
    const fernGeo = new THREE.PlaneGeometry(1.1, 0.9);
    fernGeo.translate(0, 0.45, 0);
    const fernMat = new THREE.MeshStandardMaterial({
      map: fernTex,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    this.fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, 260);
    for (let i = 0; i < 260; i++) {
      const a = rng() * Math.PI * 2;
      const r = 8 + rng() * (ISLAND_RADIUS - 26);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const b = getBiomeAt(this.seed, x, z);
      const y = getTerrainHeight(this.seed, x, z);
      dummy.position.set(x, b === 'forest' ? y : -99, z);
      dummy.scale.setScalar(0.8 + rng() * 0.7);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.updateMatrix();
      this.fernMesh.setMatrixAt(i, dummy.matrix);
    }
    this.root.add(this.fernMesh);

    // Cave Grotto Arch at seed-driven caveX, caveZ
    const f = getWorldFeatures(this.seed);
    const cy = getTerrainHeight(this.seed, f.caveX, f.caveZ);
    const caveGroup = new THREE.Group();
    caveGroup.position.set(f.caveX, cy, f.caveZ);
    const caveArch = new THREE.Mesh(
      new THREE.TorusGeometry(4.5, 1.4, 8, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.95 })
    );
    caveGroup.add(caveArch);
    this.root.add(caveGroup);

    // 4. Crossed curved Grass Clumps with wind sway & distance fade
    const grassGeo = createGrassClumpGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.85,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassUniforms.uTime;
      shader.vertexShader = `uniform float uTime;\nvarying float vCamDist;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.x += sin(uTime * 2.2 + position.y * 2.0) * 0.14 * position.y;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vCamDist = -mvPosition.z;`
      );
      shader.fragmentShader = `varying float vCamDist;\n` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
         if (vCamDist < 1.15 || vCamDist > 62.0) discard;
         if (vCamDist < 2.4) { float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); if (n > smoothstep(1.15, 2.4, vCamDist)) discard; }`
      );
    };
    this.maxGrassCount = grassPositions.length;
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassPositions.length);
    grassPositions.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.scale.setScalar(g.s);
      dummy.rotation.set(0, g.rotY, 0);
      dummy.updateMatrix();
      this.grassMesh.setMatrixAt(idx, dummy.matrix);
    });
    this.root.add(this.grassMesh);
  }

  setGrassDensity(density = 1.0) {
    this.grassDensityScale = Math.max(0, Math.min(1, Number(density) ?? 1));
    if (this.grassMesh) {
      this.grassMesh.count = Math.floor(this.maxGrassCount * this.grassDensityScale);
    }
  }

  setQualityProfile(preset) {
    if (preset === 'low') {
      this.leafPoints.visible = false;
      if (this.fernMesh) this.fernMesh.count = 80;
      this.setGrassDensity(Math.min(this.grassDensityScale, 0.3));
    } else if (preset === 'medium') {
      this.leafPoints.visible = true;
      if (this.fernMesh) this.fernMesh.count = 160;
      this.setGrassDensity(Math.min(this.grassDensityScale, 0.65));
    } else {
      this.leafPoints.visible = true;
      if (this.fernMesh) this.fernMesh.count = 260;
    }
  }

  dispose() {
    this.terrainWorker?.terminate();
    for (const mesh of this.chunks.values()) {
      mesh.geometry.dispose();
    }
    this.chunks.clear();
    this.terrainDetailTex?.dispose();
    this.terrainMaterial?.dispose();
    this.scene.remove(this.root);
  }

  depleteProp(propId) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const treeEntry = this.treeInstanceMap.get(propId);
    if (treeEntry) {
      if (treeEntry.crownMesh) {
        treeEntry.crownMesh.setMatrixAt(treeEntry.idx, zero);
        treeEntry.crownMesh.instanceMatrix.needsUpdate = true;
      }
      if (treeEntry.trunkMesh) {
        const mat = new THREE.Matrix4();
        treeEntry.trunkMesh.getMatrixAt(treeEntry.idx, mat);
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        mat.decompose(pos, quat, scl);
        scl.y *= 0.22;
        mat.compose(pos, quat, scl);
        treeEntry.trunkMesh.setMatrixAt(treeEntry.idx, mat);
        treeEntry.trunkMesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    const rockEntry = this.rockInstanceMap.get(propId);
    if (rockEntry) {
      rockEntry.mesh.setMatrixAt(rockEntry.idx, zero);
      rockEntry.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  update(dt, sunDir, skyColor, weather = 'clear', playerPos = null) {
    this.waterUniforms.uTime.value += dt;
    this.waterUniforms.uWaveScale.value = getWeatherWaveScale(weather);
    this.grassUniforms.uTime.value += dt;
    this.waterUniforms.uSunDir.value.copy(sunDir);
    this.waterUniforms.uSkyColor.value.copy(skyColor);

    if (this.leafPoints && playerPos) {
      this.waterUniforms.uRipplePos.value.set(playerPos.x, playerPos.z);
      this.leafPoints.position.set(playerPos.x, playerPos.y, playerPos.z);
      for (let i = 0; i < this.leafCount; i++) {
        let x = this.leafPositions[i * 3] + Math.sin(this.grassUniforms.uTime.value + i) * 0.8 * dt;
        let y = this.leafPositions[i * 3 + 1] - 1.1 * dt;
        if (y < 0.2) y = 12 + Math.random() * 4;
        this.leafPositions[i * 3] = x;
        this.leafPositions[i * 3 + 1] = y;
      }
      this.leafAttr.needsUpdate = true;
    }
  }
}

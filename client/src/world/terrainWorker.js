import { getTerrainHeight } from '../../../shared/worldMath.js';

/**
 * Web Worker that builds terrain chunk geometry with smooth heightfield normals,
 * edge skirts (to hide LOD cracks), and single-pass vertex elevation.
 */
self.onmessage = (e) => {
  const { key, seed, cx, cz, chunkSize, segments } = e.data;
  const cols = segments + 1;
  const vertexCount = cols * cols;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint16Array(segments * segments * 6);

  const originX = cx * chunkSize;
  const originZ = cz * chunkSize;
  const half = chunkSize * 0.5;
  const step = chunkSize / segments;
  const eps = 0.6;

  let pIdx = 0;
  let uvIdx = 0;
  for (let iz = 0; iz < cols; iz++) {
    const lz = -half + iz * step;
    const wz = originZ + lz;
    const isEdgeZ = iz === 0 || iz === segments;
    for (let ix = 0; ix < cols; ix++) {
      const lx = -half + ix * step;
      const wx = originX + lx;
      const isEdgeX = ix === 0 || ix === segments;

      const h = getTerrainHeight(seed, wx, wz);
      const hL = getTerrainHeight(seed, wx - eps, wz);
      const hR = getTerrainHeight(seed, wx + eps, wz);
      const hD = getTerrainHeight(seed, wx, wz - eps);
      const hU = getTerrainHeight(seed, wx, wz + eps);

      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const nLen = Math.hypot(nx, ny, nz) || 1;

      // Drop perimeter skirt by 0.65m on coarse chunks to seal LOD seams
      const skirtDrop = (isEdgeX || isEdgeZ) && segments <= 24 ? 0.45 : 0;

      positions[pIdx] = lx;
      positions[pIdx + 1] = h - skirtDrop;
      positions[pIdx + 2] = lz;

      normals[pIdx] = nx / nLen;
      normals[pIdx + 1] = ny / nLen;
      normals[pIdx + 2] = nz / nLen;

      uvs[uvIdx] = wx * 0.12;
      uvs[uvIdx + 1] = wz * 0.12;

      pIdx += 3;
      uvIdx += 2;
    }
  }

  let idx = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[idx++] = a; indices[idx++] = c; indices[idx++] = b;
      indices[idx++] = b; indices[idx++] = c; indices[idx++] = d;
    }
  }

  self.postMessage(
    { key, cx, cz, positions, normals, uvs, indices },
    [positions.buffer, normals.buffer, uvs.buffer, indices.buffer]
  );
};

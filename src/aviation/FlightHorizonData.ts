import { BiomeSystem, createBiomeSample } from '../biome/BiomeSystem';
import type { HeightFunction } from '../terrain/HeightFunction';
import type { TerrainKind } from '../world/WorldOptions';

export interface FlightHorizonData { positions: Float32Array; colors: Float32Array; normals: Float32Array; indices: Uint16Array | Uint32Array }

export function buildFlightHorizon(height: HeightFunction, terrain: TerrainKind, x: number, z: number, inner: number, far: number): FlightHorizonData {
  const biomes = new BiomeSystem(height.seed, terrain, height.regionSize), biome = createBiomeSample();
  const radii = [inner], sides = 32, perimeter = sides * 4;
  for (let radius = inner; radius < far;) { radius = Math.min(far, radius * 1.2); radii.push(radius); }
  const vertexCount = radii.length * perimeter, indexCount = (radii.length - 1) * perimeter * 6;
  const water = height.water, sea = water && new Uint8Array(vertexCount);
  const positions = new Float32Array(vertexCount * 3), colors = new Float32Array(positions.length), normals = new Float32Array(positions.length);
  const indices = vertexCount <= 65536 ? new Uint16Array(indexCount) : new Uint32Array(indexCount);
  let positionOffset = 0, indexOffset = 0;
  for (const [ring, radius] of radii.entries()) {
    for (let side = 0; side < 4; side++) for (let step = 0; step < sides; step++) {
      const along = radius * (step * 2 / sides - 1);
      const dx = Math.fround(side === 0 ? along : side === 1 ? radius : side === 2 ? -along : -radius);
      const dz = Math.fround(side === 0 ? -radius : side === 1 ? along : side === 2 ? radius : -along);
      const ground = water?.kind === 'ocean' ? undefined : height.sample(x + dx, z + dz);
      const shore = water?.distance(x + dx, z + dz, undefined, ground) ?? Infinity;
      if (sea && shore < 0) sea[positionOffset / 3] = 1;
      positions[positionOffset++] = dx;
      positions[positionOffset++] = height.surface(x + dx, z + dz, undefined, Math.max(0, shore), Infinity, ground) - 3;
      positions[positionOffset++] = dz;
    }
    if (ring === 0) continue;
    for (let i = 0; i < perimeter; i++) {
      const a = (ring - 1) * perimeter + i, b = (ring - 1) * perimeter + (i + 1) % perimeter;
      const c = ring * perimeter + i, d = ring * perimeter + (i + 1) % perimeter;
      indices[indexOffset++] = a; indices[indexOffset++] = b; indices[indexOffset++] = c;
      indices[indexOffset++] = b; indices[indexOffset++] = d; indices[indexOffset++] = c;
    }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    normals[a] += nx; normals[a + 1] += ny; normals[a + 2] += nz;
    normals[b] += nx; normals[b + 1] += ny; normals[b + 2] += nz;
    normals[c] += nx; normals[c + 1] += ny; normals[c + 2] += nz;
  }
  for (let i = 0; i < positions.length; i += 3) {
    const magnitude = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (magnitude) { normals[i] /= magnitude; normals[i + 1] /= magnitude; normals[i + 2] /= magnitude; }
    else normals[i + 1] = 1;
    if (sea?.[i / 3]) colors.set([.018, .115, .17], i);
    else colors.set(biomes.sample(x + positions[i], z + positions[i + 2], positions[i + 1] + 3, normals[i + 1], biome).color, i);
  }
  return { positions, colors, normals, indices };
}

import { railLocal } from '../metro/RailFrame';
import { airportClearance } from '../aviation/AirportPlacement';
import type { RoadCorridor } from '../road/RoadCorridor';
import { CHUNK_SIZE } from '../world/ChunkPlanner';
import { createRng, hashSeed } from '../world/WorldSeed';
import type { HeightFunction } from './HeightFunction';
import { createTerrainLayout } from './TerrainTopology';

export interface WaterfrontPlot {
  x: number; z: number; base: number; grade: number; width: number; length: number; height: number;
  color: number; style: 'tower' | 'hotel' | 'villa';
}

const grid = CHUNK_SIZE / 64;
const { coordinates, indices } = createTerrainLayout(16);
const fineIndices = indices.map(i => coordinates[i * 2 + 1] / grid * 65 + coordinates[i * 2] / grid);

function clip(points: number[][], axis: number, bound: number, sign: number) {
  const result: number[][] = [];
  let a = points[points.length - 1];
  for (const b of points) {
    const da = (a[axis] - bound) * sign, db = (b[axis] - bound) * sign;
    if (da * db < 0) {
      const t = da / (da - db);
      result.push(a.map((value, i) => value + t * (b[i] - value)));
    }
    if (db >= 0) result.push(b);
    a = b;
  }
  return result;
}

export function waterfrontPlots(land: HeightFunction, corridor: RoadCorridor, cx: number, cz: number, density: number, positions: Float32Array): WaterfrontPlot[] {
  const water = land.water, plots: WaterfrontPlot[] = [];
  if (!water || !density) return plots;
  const fine = positions.length === 65 * 65 * 3, triangles = fine ? fineIndices : indices;
  const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;
  const rng = createRng(hashSeed(`${land.seed}:harbor:${cx}:${cz}`));
  const blocks = 5, step = CHUNK_SIZE / blocks;
  const centerX = rng() * (blocks - 1), centerZ = rng() * (blocks - 1);
  const palette = [0xb1d3da, 0xe2ceac, 0xa0bcc6, 0xd3e3de, 0xe7dfc9];
  for (let row = 0; row < blocks; row++) for (let col = 0; col < blocks; col++) {
    const x = cx * CHUNK_SIZE + (col + .5) * step + (rng() - .5) * 3;
    const z = cz * CHUNK_SIZE + (row + .5) * step + (rng() - .5) * 3;
    const width = 17 + rng() * 11, length = 16 + rng() * 12;
    const score = rng() - .115 * Math.hypot(col - centerX, row - centerZ);
    const style = score > .46 ? 'tower' : score > .13 ? 'hotel' : 'villa';
    const height = (style === 'tower' ? 14 + Math.floor(rng() * 16) : style === 'hotel' ? 5 + Math.floor(rng() * 6) : 2 + Math.floor(rng() * 2)) * 3.4;
    const color = palette[Math.floor(rng() * palette.length)];
    const rail = railLocal(x, z), line = land.metroLine;
    if (rng() * 100 >= density || line.link.nearby(rail.x, rail.z, 32) || line.inDistrict(rail.x, rail.z, 18) || rail.x >= line.openStart - 100 && (Math.abs(rail.z - line.centerZ(rail.x)) < 200
      || rail.x >= line.airport.start - 100 && rail.x <= line.airport.join + 100 && Math.abs(rail.z - line.centerZ(rail.x, 'airport')) < 180)) continue;
    const dx = width / 2 + 4, dz = length / 2 + 4;
    if (airportClearance(land.airports, x, z, dx + 20, dz + 20)
      || corridor.overlapsFootprint({ minX: x - dx, maxX: x + dx, minZ: z - dz, maxZ: z + dz }, 10)) continue;
    if (water.distance(x, z, corridor) < 23) continue;
    if (![[-150, 0], [150, 0], [0, -150], [0, 150]].some(([a, b]) => water.distance(x + a, z + b) < 0)) continue;
    let low = Infinity, high = -Infinity;
    for (const px of [x - dx, x, x + dx]) for (const pz of [z - dz, z, z + dz]) {
      const shore = water.distance(px, pz, corridor);
      const y = shore < 15 ? NaN : land.surface(px, pz, corridor, shore);
      low = Math.min(low, y); high = Math.max(high, y);
    }
    if (!Number.isFinite(high) || high - low > 5.5 || low < water.level + .5) continue;
    // Include the terrain vertices around the entire foundation, independent of the tile's LOD.
    const halfX = width / 2 + 2.5, halfZ = length / 2 + 2.5;
    const minX = x - ox - halfX, maxX = x - ox + halfX, minZ = z - oz - halfZ, maxZ = z - oz + halfZ;
    for (let px = Math.floor(minX / grid); px <= Math.ceil(maxX / grid); px++) {
      for (let pz = Math.floor(minZ / grid); pz <= Math.ceil(maxZ / grid); pz++) {
        const y = fine ? positions[(pz * 65 + px) * 3 + 1] : Math.fround(land.surface(ox + px * grid, oz + pz * grid, corridor));
        low = Math.min(low, y); high = Math.max(high, y);
      }
    }
    // Stitched coarse triangles may reach beyond the fine grid around the plinth.
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 3, b = triangles[i + 1] * 3, c = triangles[i + 2] * 3;
      if (Math.max(positions[a], positions[b], positions[c]) < minX || Math.min(positions[a], positions[b], positions[c]) > maxX
        || Math.max(positions[a + 2], positions[b + 2], positions[c + 2]) < minZ || Math.min(positions[a + 2], positions[b + 2], positions[c + 2]) > maxZ) continue;
      if (Math.min(positions[a + 1], positions[b + 1], positions[c + 1]) >= low && Math.max(positions[a + 1], positions[b + 1], positions[c + 1]) <= high) continue;
      let face = [a, b, c].map(j => [positions[j], positions[j + 1], positions[j + 2]]);
      face = clip(clip(face, 0, minX, 1), 0, maxX, -1);
      for (const [, y] of clip(clip(face, 2, minZ, 1), 2, maxZ, -1)) {
        low = Math.min(low, y); high = Math.max(high, y);
      }
    }
    if (high - low > 5.5 || low < water.level + .5) continue;
    plots.push({ x, z, width, length, base: low - .9, grade: high + .12, style, height, color });
  }
  return plots;
}

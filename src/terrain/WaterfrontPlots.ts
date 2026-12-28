import { railLocal } from '../metro/RailFrame';
import { airportClearance } from '../aviation/AirportPlacement';
import type { RoadCorridor } from '../road/RoadCorridor';
import { CHUNK_SIZE } from '../world/ChunkPlanner';
import { createRng, hashSeed } from '../world/WorldSeed';
import type { HeightFunction } from './HeightFunction';

export interface WaterfrontPlot {
  x: number; z: number; base: number; grade: number; width: number; length: number; height: number;
  color: number; style: 'tower' | 'hotel' | 'villa';
}

export function waterfrontPlots(land: HeightFunction, corridor: RoadCorridor, cx: number, cz: number, density: number): WaterfrontPlot[] {
  const water = land.water, plots: WaterfrontPlot[] = [];
  if (!water || !density) return plots;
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
    const grid = CHUNK_SIZE / 64, halfX = width / 2 + 2.5, halfZ = length / 2 + 2.5;
    const maxX = Math.ceil((x + halfX) / grid) * grid, maxZ = Math.ceil((z + halfZ) / grid) * grid;
    for (let px = Math.floor((x - halfX) / grid) * grid; px <= maxX; px += grid) {
      for (let pz = Math.floor((z - halfZ) / grid) * grid; pz <= maxZ; pz += grid) {
        const y = land.surface(px, pz, corridor);
        low = Math.min(low, y); high = Math.max(high, y);
      }
    }
    if (high - low > 5.5 || low < water.level + .5) continue;
    plots.push({ x, z, width, length, base: low - .9, grade: high + .12, style, height, color });
  }
  return plots;
}

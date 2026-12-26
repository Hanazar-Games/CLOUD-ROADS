import { createRng, hashSeed } from '../world/WorldSeed';
import { CHUNK_SIZE, type TerrainCells } from '../world/ChunkPlanner';
import { createBiomeSample, type BiomeSystem } from '../biome/BiomeSystem';
import type { RoadCorridor } from '../road/RoadCorridor';
import { railLocal } from '../metro/RailFrame';
import type { MetroLine } from '../metro/MetroLine';
import { Noise } from '../terrain/Noise';
import type { WaterField } from '../terrain/WaterField';
import { TerrainSurface } from '../terrain/TerrainSurface';
import { distantPlant, MEADOW_GRID, PLANT_GRID, PLANT_SPACING } from './VegetationConfig';

// Local x/y/z, scale, rotation, species, tint; randomness precedes LOD filtering.
export function generateVegetation(seed: string, cx: number, cz: number, cells: TerrainCells,
  positions: Float32Array, corridor: RoadCorridor, biomes: BiomeSystem, densityScale = 1, railway?: MetroLine, water?: WaterField): Float32Array<ArrayBuffer> {
  if (densityScale <= 0) return new Float32Array();
  const rng = createRng(hashSeed(`${seed}:plants:${cx}:${cz}`)), groves = new Noise(hashSeed(`${seed}:groves`));
  const plants: number[] = [], biome = createBiomeSample(), surface = new TerrainSurface(cells, positions);
  const clear = (x: number, z: number, radius: number) => corridor.distance(x, z, corridor.roadHalfWidth + radius + 2, true) >= corridor.roadHalfWidth + radius + 2
    && !corridor.serviceCover(x, z);
  for (let layer = 0; layer < (cells === 8 || biomes.barren ? 1 : 2); layer++) {
    for (let row = 0; row < PLANT_GRID; row++) for (let col = 0; col < PLANT_GRID; col++) {
      const x = (col + 0.12 + rng() * 0.76) * PLANT_SPACING, z = (row + 0.12 + rng() * 0.76) * PLANT_SPACING;
      const chance = rng(), size = rng(), rotation = rng() * Math.PI * 2, tint = 0.83 + rng() * 0.3, species = rng();
      const wx = cx * CHUNK_SIZE + x, wz = cz * CHUNK_SIZE + z;
      if (cells === 8 && !distantPlant(wx, wz)) continue;
      const { height, normalY } = surface.sample(x, z);
      if (normalY < 0.48) continue;
      biomes.sample(wx, wz, height, normalY, biome);
      const w = biome.weights, desert = w.desert > 0.45;
      const grove = Math.max(0.18, Math.min(1.3, 0.72 + groves.sample(wx / 210, wz / 210) * 0.65 + groves.sample(wx / 65, wz / 65) * 0.22));
      const habitat = w.forest + w.valley;
      let kind: number, scale: number, radius: number;
      if (layer === 0) {
        const density = (desert ? 0.11 * grove : (w.forest * 0.95 + w.valley * 0.65) * grove * biome.treeDensity) * densityScale;
        const shore = water && (water.kind === 'ocean' || water.kind === 'coast') ? water.distance(wx, wz, corridor) : Infinity;
        if (shore >= 6 && shore < 54 && normalY > .8 && w.snow < .2 && chance < .48 * densityScale) {
          kind = 11; scale = .78 + size * .44; radius = 6.3 * scale;
        } else if (chance < density && normalY > 0.76 && w.snow < 0.2) {
          kind = desert ? 1 : height < 1700 && species > 0.5 ? 2 : 0;
          if (species > 1 - .88 * biome.autumn) kind = 10;
          scale = desert ? 0.65 + size * 0.8 : 0.55 + size ** 0.7 * 0.95;
          radius = (kind === 1 ? 2 : 4.7) * scale;
        } else if (cells !== 8 && chance < (0.06 + w.rock * 0.4 + w.alpine * 0.18) * densityScale && w.snow < 0.6) {
          kind = 5; scale = 0.5 + size * 1.1; radius = 2.1 * scale;
        } else continue;
      } else {
        const cover = (desert ? 0.24 * grove : (habitat * 0.85 + w.alpine * 0.28 + w.rock * 0.12) * grove) * densityScale;
        if (chance > cover || w.snow > 0.3 || normalY < 0.64) continue;
        kind = desert ? 4 : species < 0.3 ? 3 : 6;
        scale = kind === 6 ? 0.65 + size * 0.85 : 0.45 + size * 0.8;
        radius = (kind === 6 ? 0.9 : 1.7) * scale;
      }
      if (!clear(wx, wz, radius)) continue;
      plants.push(x, height - 0.15, z, scale, rotation, kind, tint);
    }
  }
  const corner = railLocal(cx * CHUNK_SIZE, cz * CHUNK_SIZE);
  const railNearby = railway && corner.x >= railway.railStart && Math.abs(corner.z + CHUNK_SIZE / 2 - railway.centerZ(corner.x - CHUNK_SIZE / 2)) < CHUNK_SIZE + 220;
  if (!biomes.barren && cells === 64 && (corridor.edges.length || railNearby || water)) {
    const meadow = createRng(hashSeed(`${seed}:meadow:${cx}:${cz}`)), spacing = CHUNK_SIZE / MEADOW_GRID;
    for (let row = 0; row < MEADOW_GRID; row++) for (let col = 0; col < MEADOW_GRID; col++) {
      const x = (col + 0.15 + meadow() * 0.7) * spacing, z = (row + 0.15 + meadow() * 0.7) * spacing;
      const chance = meadow(), species = meadow(), size = meadow(), rotation = meadow() * Math.PI * 2;
      const wx = cx * CHUNK_SIZE + x, wz = cz * CHUNK_SIZE + z, distance = corridor.distance(wx, wz, 42, true);
      const shore = water?.distance(wx, wz, corridor) ?? Infinity;
      if (water?.inland && shore > 6.5 && shore < 17 && chance < .28 * densityScale && clear(wx, wz, 1.2)) {
        const { height, normalY } = surface.sample(x, z);
        if (normalY > .83 && height > water.level + .25) {
          plants.push(x, height - .045, z, .13 + size * .32, rotation, 5, .66 + species * .32);
          continue;
        }
      }
      const bank = shore > 9 && shore < 38;
      const rail = railLocal(wx, wz);
      if (shore <= 9 || distance < corridor.roadHalfWidth + 3.2 || !bank && distance > 42 && (!railNearby || !railway.hasMeadowVerge(rail.x, rail.z))) continue;
      const { height, normalY } = surface.sample(x, z);
      if (normalY < 0.75) continue;
      biomes.sample(wx, wz, height, normalY, biome);
      const w = biome.weights, patch = 0.65 + groves.sample(wx / 38, wz / 38) * 0.35;
      const cover = bank ? .5 + patch * .55 : (w.valley + w.forest + w.alpine * .25) * patch;
      if (w.desert > .2 || w.snow > .15 || chance > cover * densityScale) continue;
      if (!clear(wx, wz, 1.1)) continue;
      const flowers = (bank ? .65 : .19) + Math.max(0, groves.sample(wx / 24 + 71, wz / 24)) * .4;
      plants.push(x, height - 0.04, z, (bank ? 1 : .7) + size * .65, rotation, species < flowers / 2 ? 8 : species < flowers ? 9 : 7, 0.85 + size * 0.25);
    }
  }
  return new Float32Array(plants);
}

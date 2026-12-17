import { CHUNK_SIZE, type TerrainCells } from '../world/ChunkPlanner';
import { HeightFunction } from './HeightFunction';
import { createTerrainLayout } from './TerrainTopology';
import { RoadCorridor, type CorridorEdge } from '../road/RoadCorridor';
import { BiomeSystem, createBiomeSample } from '../biome/BiomeSystem';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { generateVegetation } from '../vegetation/VegetationGenerator';
import type { ServiceGround } from '../service/ServiceTerrain';
import { excavateTunnelMouths } from './TunnelExcavation';
import type { MetroLayout } from '../metro/MetroConfig';
import { airportClearance } from '../aviation/AirportPlacement';

export interface TerrainData {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  colors: Float32Array<ArrayBuffer>;
  vegetation: Float32Array<ArrayBuffer>;
  indices?: Uint32Array<ArrayBuffer>;
}

const layouts = { 8: createTerrainLayout(8), 16: createTerrainLayout(16), 64: createTerrainLayout(64) };

export class TerrainGenerator {
  readonly height: HeightFunction;
  private readonly biomes: BiomeSystem;

  constructor(private readonly seed: string, private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS, metroLayout?: MetroLayout) {
    this.height = new HeightFunction(seed, options.terrain, options.roadType, options, metroLayout);
    this.biomes = new BiomeSystem(seed, options.terrain, options.regionSize);
  }

  generate(cx: number, cz: number, cells: TerrainCells, road: readonly CorridorEdge[] = [], services: readonly ServiceGround[] = [], plantsEnabled = true): TerrainData {
    const coordinates = layouts[cells].coordinates;
    const length = coordinates.length / 2 * 3;
    const positions = new Float32Array(length);
    const normals = new Float32Array(length);
    const colors = new Float32Array(length);
    const corridor = new RoadCorridor(road, this.options, services);
    const biome = createBiomeSample();
    const height = (x: number, z: number) => corridor.height(x, z, this.height.sample(x, z), true);
    // On the 4 m grid, adjacent normals share their 2 m midpoint samples.
    const stride = cells + 1, south = cells === 64 ? new Float64Array(stride) : undefined;
    let east = 0;
    for (let i = 0; i < coordinates.length / 2; i++) {
      const x = cx * CHUNK_SIZE + coordinates[i * 2];
      const z = cz * CHUNK_SIZE + coordinates[i * 2 + 1];
      const y = height(x, z);
      const col = i % stride;
      const west = south && col ? east : height(x - 2, z);
      const north = south && i >= stride ? south[col] : height(x, z - 2);
      east = height(x + 2, z);
      const bottom = height(x, z + 2);
      if (south) south[col] = bottom;
      const nx = west - east, nz = north - bottom;
      const magnitude = Math.hypot(nx, 4, nz);
      const offset = i * 3;
      positions[offset] = coordinates[i * 2];
      positions[offset + 1] = y;
      positions[offset + 2] = coordinates[i * 2 + 1];
      normals[offset] = nx / magnitude;
      normals[offset + 1] = 4 / magnitude;
      normals[offset + 2] = nz / magnitude;
      this.biomes.sample(x, z, y, 4 / magnitude, biome);
      colors.set(biome.color, offset);
    }
    const railway = this.height.metroLine;
    const plants = plantsEnabled ? generateVegetation(this.seed, cx, cz, cells, positions, corridor, this.biomes, this.options.vegetationDensity, railway) : new Float32Array(0);
    let count = 0;
    for (let i = 0; i < plants.length; i += 7) {
      const x = cx * CHUNK_SIZE + plants[i], z = cz * CHUNK_SIZE + plants[i + 2];
      if (airportClearance(this.height.airports, x, z) || railway.clearsVegetation(x, z)) continue;
      plants.copyWithin(count, i, i + 7); count += 7;
    }
    const vegetation = count === plants.length ? plants : plants.slice(0, count);
    return excavateTunnelMouths({ positions, normals, colors, vegetation }, layouts[cells].indices, road, this.options, cx * CHUNK_SIZE, cz * CHUNK_SIZE);
  }
}

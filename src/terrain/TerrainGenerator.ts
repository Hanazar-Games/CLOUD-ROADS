import { CHUNK_SIZE, type TerrainCells } from '../world/ChunkPlanner';
import { waterfrontPlots, type WaterfrontPlot } from './WaterfrontPlots';
import { railLocal } from '../metro/RailFrame';
import { HeightFunction } from './HeightFunction';
import { createTerrainLayout } from './TerrainTopology';
import { TerrainSurface } from './TerrainSurface';
import { volcanicRelief } from './Volcanoes';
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
  buildings?: WaterfrontPlot[];
  water?: { level: number; positions: Float32Array<ArrayBuffer> };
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
    const minX = cx * CHUNK_SIZE;
    const field = this.height.water?.reaches(minX - 150, minX + CHUNK_SIZE + 150) ? this.height.water : undefined;
    const water = field ? new Float32Array(length) : undefined;
    let wet = false, land = !field, bank = false;
    const height = (x: number, z: number) => this.height.surface(x, z, corridor, field ? undefined : Infinity);
    const stride = cells + 1, gridCount = stride * stride, step = CHUNK_SIZE / cells;
    const south = cells === 64 ? new Float64Array(stride) : undefined;
    let midpoint = 0;
    for (let i = 0; i < coordinates.length / 2; i++) {
      const localX = coordinates[i * 2], localZ = coordinates[i * 2 + 1];
      const ring = i - gridCount;
      // The clockwise 4 m ring also supplies the coarse grid's perimeter.
      if (!south && ring < 0 && (!localX || !localZ || localX === CHUNK_SIZE || localZ === CHUNK_SIZE)) continue;
      const x = cx * CHUNK_SIZE + localX, z = cz * CHUNK_SIZE + localZ;
      const natural = field && field.kind !== 'ocean' ? this.height.sample(x, z) : undefined;
      const shore = field?.distance(x, z, corridor, natural) ?? Infinity;
      const y = this.height.surface(x, z, corridor, shore, Infinity, natural);
      const col = i % stride, side = ring < 0 ? -1 : Math.floor(ring / 64);
      // Adjacent normals on a 4 m row or ring side share a midpoint.
      const shared = ring >= 0 && ring % 64 !== 0;
      const west = south && col || shared && side === 0 ? midpoint : height(x - 2, z);
      const north = south && i >= stride ? south[col] : shared && side === 1 ? midpoint : height(x, z - 2);
      const east = shared && side === 2 ? midpoint : height(x + 2, z);
      const bottom = shared && side === 3 ? midpoint : height(x, z + 2);
      midpoint = side === 1 ? bottom : side === 2 ? west : side === 3 ? north : east;
      if (south) south[col] = bottom;
      const nx = west - east, nz = north - bottom;
      const magnitude = Math.hypot(nx, 4, nz);
      const offset = i * 3;
      positions[offset] = localX;
      positions[offset + 1] = y;
      positions[offset + 2] = localZ;
      normals[offset] = nx / magnitude;
      normals[offset + 1] = 4 / magnitude;
      normals[offset + 2] = nz / magnitude;
      this.biomes.sample(x, z, y, 4 / magnitude, biome);
      colors.set(biome.color, offset);
      if (field && water) {
        // Interpolated water depth cannot exceed the depth of the matching terrain triangle.
        const depth = shore <= 16 ? field.level - y : Math.min(field.level - y, Math.max(-18, -shore * .105));
        wet ||= depth > -.25;
        land ||= shore > 0;
        bank ||= shore > -8 && shore < 54;
        water[offset] = localX; water[offset + 1] = depth; water[offset + 2] = localZ;
        if (Math.abs(shore) < 25) {
          const drift = this.height.noise.sample(x / 28, z / 28);
          const river = field.kind === 'river';
          const sand = Math.min(1, Math.max(0, (20 + drift * 4 - Math.abs(shore) * (river ? 1.6 : 1)) / 11));
          const light = .48 + .52 * Math.min(1, Math.max(0, shore / 5)) + drift * .04;
          colors[offset] += ((river ? .34 : .58) * light - colors[offset]) * sand;
          colors[offset + 1] += ((river ? .31 : .465) * light - colors[offset + 1]) * sand;
          colors[offset + 2] += ((river ? .21 : .287) * light - colors[offset + 2]) * sand;
        }
      }
      if (ring >= 0 && ring % (64 / cells) === 0) {
        const gridOffset = (localZ / step * stride + localX / step) * 3;
        positions.copyWithin(gridOffset, offset, offset + 3);
        normals.copyWithin(gridOffset, offset, offset + 3);
        colors.copyWithin(gridOffset, offset, offset + 3);
        water?.copyWithin(gridOffset, offset, offset + 3);
      }
    }
    const buildings = field && land && cells !== 8 ? waterfrontPlots(this.height, corridor, cx, cz, this.options.shoreCityDensity, positions) : undefined;
    const railway = this.height.metroLine;
    const waterMesh = wet && land && water && plantsEnabled ? new TerrainSurface(cells, water) : undefined;
    const plants = plantsEnabled && land ? generateVegetation(this.seed, cx, cz, cells, positions, corridor, this.biomes, this.options.vegetationDensity, railway, bank ? field : undefined) : new Float32Array(0);
    let count = 0;
    for (let i = 0; i < plants.length; i += 7) {
      const x = cx * CHUNK_SIZE + plants[i], z = cz * CHUNK_SIZE + plants[i + 2];
      const volcanic = this.height.volcanicWeight(x, z);
      if (volcanic) {
        if (plants[i + 5] !== 5) {
          if (volcanic * volcanicRelief(this.height.noise, x, z, this.options.mountainDensity) > 200) continue;
        } else if (this.options.terrain === 'mixed') plants[i + 6] *= 1 - volcanic * .92;
      }
      if (field && field.distance(x, z, corridor) < 6) continue;
      if (field && waterMesh && plants[i + 1] < field.level + .25 && waterMesh.sample(plants[i], plants[i + 2]).height > -.2) continue;
      if (buildings?.length) {
        const margin = plants[i + 5] <= 2 || plants[i + 5] >= 10 ? 10 : 5;
        if (buildings.some(b => Math.abs(x - b.x) < b.width / 2 + margin && Math.abs(z - b.z) < b.length / 2 + margin)) continue;
      }
      const rail = railLocal(x, z);
      if (airportClearance(this.height.airports, x, z) || railway.clearsVegetation(rail.x, rail.z)) continue;
      if (railway.inDistrict(rail.x, rail.z)) {
        const vertex = Math.round(plants[i + 2] / step) * stride + Math.round(plants[i] / step);
        if (normals[vertex * 3 + 1] > .9) continue;
      }
      plants.copyWithin(count, i, i + 7); count += 7;
    }
    const vegetation = count === plants.length ? plants : plants.slice(0, count);
    const data = excavateTunnelMouths({ positions, normals, colors, vegetation }, layouts[cells].indices, road, this.options,
      cx * CHUNK_SIZE, cz * CHUNK_SIZE, railway.link, this.height.airports[0].elevation);
    if (buildings?.length) data.buildings = buildings;
    if (wet && field && water) data.water = { level: field.level, positions: water };
    return data;
  }
}

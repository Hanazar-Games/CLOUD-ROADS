import { Noise } from '../terrain/Noise';
import { hashSeed } from '../world/WorldSeed';
import { baseTemperature, DEFAULT_OPTIONS, isAridTerrain, isExtraterrestrial, type TerrainKind } from '../world/WorldOptions';
import { TerrainRegions } from '../terrain/TerrainRegions';

export type Biome = 'valley' | 'forest' | 'rock' | 'alpine' | 'snow' | 'desert';

export interface BiomeSample {
  kind: Biome;
  weights: Record<Biome, number>;
  color: [number, number, number];
  temperature: number;
  humidity: number;
  snowLine: number;
  treeDensity: number;
  autumn: number;
}

export const createBiomeSample = (): BiomeSample => ({
  kind: 'valley', weights: { valley: 1, forest: 0, rock: 0, alpine: 0, snow: 0, desert: 0 },
  color: [0, 0, 0], temperature: 0, humidity: 0, snowLine: 3000, treeDensity: 1, autumn: 0,
});

const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const smooth = (min: number, max: number, value: number): number => {
  const t = clamp((value - min) / (max - min));
  return t * t * (3 - 2 * t);
};

// Linear RGB for the shared terrain material.
const palette: Record<Biome, readonly [number, number, number]> = {
  valley: [0.09, 0.16, 0.049], forest: [0.042, 0.087, 0.039],
  rock: [0.23, 0.21, 0.185], alpine: [0.24, 0.28, 0.22], snow: [0.76, 0.84, 0.88],
  desert: [0.58, 0.32, 0.13],
};
const kinds: readonly Biome[] = ['valley', 'forest', 'rock', 'alpine', 'snow', 'desert'];

export class BiomeSystem {
  private readonly regions?: TerrainRegions;
  private readonly samples = new Map<TerrainKind, BiomeSystem>();
  private readonly scratch = createBiomeSample();
  private readonly noise: Noise;
  readonly treeDensity: number;
  readonly autumn: boolean;
  readonly barren: boolean;

  constructor(private readonly seed: string, private readonly terrain: TerrainKind = 'alpine', regionSize = DEFAULT_OPTIONS.regionSize) {
    if (terrain === 'mixed') this.regions = new TerrainRegions(seed, regionSize);
    this.noise = new Noise(hashSeed(`${seed}:biomes`));
    this.barren = isExtraterrestrial(terrain);
    this.treeDensity = this.barren ? 0 : terrain === 'ocean' ? .15 : terrain === 'meadow' ? 0.18 : terrain === 'volcanic' ? 0.08
      : terrain === 'tundra' ? 0.04 : terrain === 'glacial' ? .42 : terrain === 'terraces' ? .52 : 1;
    this.autumn = terrain === 'autumn';
  }

  sample(x: number, z: number, height: number, normalY: number, target = createBiomeSample()): BiomeSample {
    if (this.regions) {
      target.color.fill(0);
      target.temperature = target.humidity = target.snowLine = target.treeDensity = target.autumn = 0;
      for (const kind of kinds) target.weights[kind] = 0;
      for (const [terrain, weight] of this.regions.at(x, z)) {
        let system = this.samples.get(terrain);
        if (!system) { system = new BiomeSystem(this.seed, terrain); this.samples.set(terrain, system); }
        const part = system.sample(x, z, height, normalY, this.scratch);
        for (const kind of kinds) target.weights[kind] += weight * part.weights[kind];
        for (let i = 0; i < 3; i++) target.color[i] += weight * part.color[i];
        target.temperature += weight * part.temperature;
        target.humidity += weight * part.humidity;
        target.snowLine += weight * part.snowLine;
        target.treeDensity += weight * part.treeDensity;
        target.autumn += weight * part.autumn;
      }
      target.kind = kinds.reduce((a, b) => target.weights[b] > target.weights[a] ? b : a);
      return target;
    }
    target.treeDensity = this.treeDensity;
    target.autumn = Number(this.autumn);
    if (this.barren) {
      const shade = 0.88 + this.noise.fractal(x / 420, z / 420, 2) * 0.15 + Math.sin(height / 24) * 0.035;
      for (const kind of kinds) target.weights[kind] = kind === 'rock' ? 1 : 0;
      const palette = this.terrain === 'moon' ? [0.34, 0.35, 0.36] : [0.42, 0.16, 0.075];
      for (let i = 0; i < 3; i++) target.color[i] = palette[i] * shade;
      target.kind = 'rock'; target.humidity = 0; target.snowLine = Infinity;
      target.temperature = this.terrain === 'moon' ? -20 : -55;
      return target;
    }
    const arid = isAridTerrain(this.terrain);
    const climate = this.noise.fractal(x / 5000, z / 5000, 2);
    const humidity = clamp((arid ? 0.12 : this.terrain === 'karst' ? 0.84 : this.terrain === 'forest' || this.autumn ? 0.72 : 0.5)
      + this.noise.fractal(x / 2100 + 31, z / 2100 - 47, 2) * (arid ? 0.12 : 0.45));
    const variation = this.noise.sample(x / 310 - 19, z / 310 + 53);
    const warmth = baseTemperature(this.terrain);
    target.temperature = warmth + climate * 1.6 - height * 0.006;
    target.humidity = humidity;
    target.snowLine = warmth / 0.006 + climate * (1.6 / 0.006) + variation * 100 - (humidity - 0.5) * 120;
    if (this.terrain === 'glacial') target.snowLine = 500 + climate * 95 + variation * 120;
    const altitude = (18 - target.temperature) / 0.006 - (humidity - 0.5) * 220;
    const forest = smooth(450, 950, altitude);
    const treeline = smooth(1450, 2250, altitude);
    const alpine = smooth(2150, 2700, altitude);
    const cliff = smooth(0.12, 0.5, 1 - normalY);
    const snow = smooth(target.snowLine - 180, target.snowLine + 180, height) * smooth(0.48, 0.87, normalY);
    const soil = (1 - cliff) * (1 - snow);
    const weights = target.weights;
    weights.valley = (1 - forest) * (1 - treeline) * soil;
    weights.forest = forest * (1 - treeline) * soil;
    weights.rock = treeline * (1 - alpine) * soil + cliff * (1 - snow);
    weights.alpine = treeline * alpine * soil;
    weights.snow = snow;
    weights.desert = arid ? (1 - snow) * (1 - cliff * 0.35) : 0;
    if (this.terrain === 'meadow') { weights.valley += weights.forest * 0.85; weights.forest *= 0.15; }
    if (this.terrain === 'volcanic') {
      const cover = weights.valley + weights.forest + weights.alpine;
      weights.rock += cover * 0.82;
      weights.valley *= 0.18; weights.forest *= 0.18; weights.alpine *= 0.18;
    }
    if (this.terrain === 'tundra') { weights.alpine += weights.valley + weights.forest; weights.valley = weights.forest = 0; }
    if (arid) {
      weights.valley = weights.forest = weights.alpine = 0;
      weights.rock = (1 - snow) * cliff * 0.35;
    }
    const shade = 0.94 + variation * 0.06;
    const meadow = this.noise.sample(x / 85 + 11, z / 85 - 9);
    target.color.fill(0);
    target.kind = 'valley';
    for (const kind of kinds) {
      if (weights[kind] > weights[target.kind]) target.kind = kind;
      for (let channel = 0; channel < 3; channel++) target.color[channel] += palette[kind][channel] * weights[kind] * shade;
    }
    const strata = 1 + Math.sin(height / 18 + this.noise.sample(x / 800, z / 800) * 2) * (this.terrain === 'desert' ? 0.08 : 0.035) * (weights.rock + weights.desert);
    for (let channel = 0; channel < 3; channel++) target.color[channel] *= strata;
    const soilCover = weights.valley + weights.forest + weights.alpine;
    target.color[0] += meadow * 0.017 * soilCover;
    target.color[1] += meadow * 0.018 * soilCover;
    target.color[2] += meadow * 0.009 * soilCover;
    if (this.terrain === 'dunes') {
      target.color[1] += palette.desert[1] * weights.desert * shade * strata * 0.18;
      target.color[2] += palette.desert[2] * weights.desert * shade * strata * 0.35;
    }
    if (this.terrain === 'badlands') { target.color[0] *= 1.13; target.color[1] *= 0.78; target.color[2] *= 0.75; }
    if (this.terrain === 'karst') for (let channel = 0; channel < 3; channel++) target.color[channel] += weights.rock * [0.055, 0.065, 0.07][channel];
    if (this.terrain === 'volcanic') {
      const scoria = smooth(-.25, .6, meadow + variation * .7 + .25 * Math.sin(height / 13));
      target.color[0] *= 1 - weights.rock * (.74 - .49 * scoria);
      target.color[1] *= 1 - weights.rock * (.7 + .07 * scoria);
      target.color[2] *= 1 - weights.rock * (.61 + .22 * scoria);
    }
    if (this.terrain === 'tundra') {
      const moss = smooth(-.45, .32, variation + meadow * .4) * smooth(.65, 1, normalY) * (1 - snow);
      target.color[0] += moss * .085;
      target.color[1] += moss * .035;
      target.color[2] *= 1 - moss * .58;
    }
    if (this.terrain === 'glacial') {
      const ice = smooth(.22, .82, normalY) * (1 - snow) * smooth(290, 475, height + variation * 110);
      target.color[0] *= .82;
      target.color[1] += .19 * ice;
      target.color[2] += .32 * ice + .08 * weights.rock;
    }
    if (this.autumn) {
      const litter = soilCover * (.75 + variation * .25);
      target.color[0] += .14 * litter;
      target.color[1] += .025 * litter;
      target.color[2] *= 1 - .38 * litter;
    }
    if (this.terrain === 'terraces') {
      const grass = soilCover * (.55 + .45 * Math.sin(height * .35 + variation)) * smooth(.91, 1, normalY);
      target.color[0] += .15 * grass;
      target.color[1] += .13 * grass;
    }
    return target;
  }
}

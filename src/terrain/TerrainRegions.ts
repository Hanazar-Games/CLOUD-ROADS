import { createRng, hashSeed } from '../world/WorldSeed';
import { Noise } from './Noise';

const landscapes = ['alpine', 'forest', 'meadow', 'autumn', 'badlands', 'dunes', 'desert', 'karst', 'volcanic', 'tundra', 'terraces', 'glacial'] as const;
type Landscape = typeof landscapes[number];
const count = landscapes.length;
const wrap = (n: number) => (n % count + count) % count;

function shuffle<T>(values: T[], random: () => number) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

const blend = (value: number) => {
  const t = Math.max(0, Math.min(1, (value - .24) / .52));
  return t * t * t * (10 + t * (6 * t - 15));
};

export class TerrainRegions {
  private readonly noise: Noise;
  private readonly salt: number;
  private readonly order: Landscape[];
  private readonly columns: number[];
  private readonly rows: number[];
  private readonly weights = new Map<Landscape, number>();

  constructor(seed: string, private readonly size: number) {
    this.salt = hashSeed(seed + ':regions');
    this.noise = new Noise(this.salt);
    const random = createRng(this.salt);
    this.order = shuffle([...landscapes], random);
    this.columns = shuffle([...landscapes.keys()], random);
    this.rows = shuffle([...landscapes.keys()], random);
  }

  private add(x: number, z: number, weight: number) {
    if (!weight) return;
    // Each 12-by-12 block visits every landscape once per row and column.
    let h = this.salt ^ Math.imul(Math.floor(x / count), 374761393) ^ Math.imul(Math.floor(z / count), 668265263);
    h = Math.imul(h ^ h >>> 13, 1274126177);
    const type = this.order[wrap(this.columns[wrap(x)] + this.rows[wrap(z)] + (h ^ h >>> 16))];
    this.weights.set(type, (this.weights.get(type) ?? 0) + weight);
  }

  // Reuse the same small set of weights for each terrain or biome sample.
  at(x: number, z: number): ReadonlyMap<Landscape, number> {
    const u = (x - 128) / this.size, v = (128 - z) / this.size;
    // Let the neighbouring region reach the west side of the starting valley.
    const foothills = u < 0 && u > -1 && Math.abs(v) < 1
      ? .68 * blend((128 - x) / 1100) * (1 + u) * blend(1 - Math.abs(v)) : 0;
    const a = u - foothills + this.noise.fractal(u * .82, v * .82, 2) * .18;
    const b = v + this.noise.fractal(u * .82 + 31, v * .82 + 17, 2) * .23;
    const i = Math.floor(a), j = Math.floor(b), tx = blend(a - i), tz = blend(b - j);
    this.weights.clear();
    this.add(i, j, (1 - tx) * (1 - tz));
    this.add(i + 1, j, tx * (1 - tz));
    this.add(i, j + 1, (1 - tx) * tz);
    this.add(i + 1, j + 1, tx * tz);
    return this.weights;
  }
}

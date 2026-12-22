import { hashSeed } from '../world/WorldSeed';
import { Noise } from './Noise';

const landscapes = ['alpine', 'forest', 'meadow', 'autumn', 'badlands', 'dunes', 'desert', 'karst', 'volcanic', 'tundra', 'terraces', 'glacial'] as const;
type Landscape = typeof landscapes[number];
const blend = (value: number) => {
  const t = Math.max(0, Math.min(1, (value - .24) / .52));
  return t * t * t * (10 + t * (6 * t - 15));
};

export class TerrainRegions {
  private readonly noise: Noise;
  private readonly salt: number;
  private readonly weights = new Map<Landscape, number>();

  constructor(seed: string, private readonly size: number) {
    this.salt = hashSeed(seed + ':regions');
    this.noise = new Noise(this.salt);
  }

  private add(x: number, z: number, weight: number) {
    if (!weight) return;
    let h = this.salt ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
    h = Math.imul(h ^ h >>> 13, 1274126177);
    const type = landscapes[((h ^ h >>> 16) >>> 0) % landscapes.length];
    this.weights.set(type, (this.weights.get(type) ?? 0) + weight);
  }

  // Reuse the same small set of weights for each terrain or biome sample.
  at(x: number, z: number): ReadonlyMap<Landscape, number> {
    const u = x / this.size, v = z / this.size;
    const a = u + this.noise.fractal(u * .82, v * .82, 2) * .31;
    const b = v + this.noise.fractal(u * .82 + 31, v * .82 + 17, 2) * .31;
    const i = Math.floor(a), j = Math.floor(b), tx = blend(a - i), tz = blend(b - j);
    this.weights.clear();
    this.add(i, j, (1 - tx) * (1 - tz));
    this.add(i + 1, j, tx * (1 - tz));
    this.add(i, j + 1, (1 - tx) * tz);
    this.add(i + 1, j + 1, tx * tz);
    return this.weights;
  }
}

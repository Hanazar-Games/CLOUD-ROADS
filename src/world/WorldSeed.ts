import { DEFAULT_OPTIONS, isAridTerrain, isExtraterrestrial, terrainNames, WORLD_TRIPS, type TerrainKind, type WorldOptions } from './WorldOptions';

export const DEFAULT_SEED = 'CLOUD-ROAD-001';
export const randomSeed = (): string => `ROAD-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').toUpperCase()}`;
export const startingSeed = (search: string): string => new URLSearchParams(search).get('seed')?.trim().slice(0, 80) || randomSeed();

const landscapes = (Object.keys(terrainNames) as TerrainKind[]).filter(kind => !isExtraterrestrial(kind));

export function journeyOptions(seed: string, controls: Readonly<WorldOptions> = DEFAULT_OPTIONS): WorldOptions {
  const rng = createRng(hashSeed(seed + ':landscape'));
  const terrain = landscapes[Math.floor(rng() * landscapes.length)];
  const waters = isAridTerrain(terrain) ? ['off', 'off', 'lakes', 'river'] as const : ['coast', 'lakes', 'river', 'off'] as const;
  const water = terrain === 'ocean' ? 'coast' : waters[Math.floor(rng() * waters.length)];
  return { ...controls, terrain, water };
}

export function seedOptions(seed: string, controls: Readonly<WorldOptions> = DEFAULT_OPTIONS) {
  const trip = WORLD_TRIPS.get(seed);
  if (trip) return { ...DEFAULT_OPTIONS, ...trip };
  return /^ROAD-[0-9A-F]{8}$/.test(seed) ? journeyOptions(seed, controls) : controls;
}

export function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

import type { Noise } from './Noise';
import { stratifiedHeight } from './RockStrata';

// Keep one wandering main channel per reach. Fine noise only shapes the banks.
export function alpineGorge(noise: Noise, x: number, z: number, level: number): number {
  const reach = Math.floor(z / 3584);
  const delta = z - (reach + .5) * 3584;
  if (Math.abs(delta) > 1200) return 0;
  const center = noise.sample(31, reach + 91) * 465 + noise.sample(x / 1280, reach + 18) * 224;
  const width = 318 + noise.sample(x / 710, reach + 131) * 78;
  const side = Math.abs(delta - center);
  if (side > width + 35) return 0;
  const ledge = noise.sample(x / 122, z / 83) * 17 + noise.sample(x / 37, z / 44) * 4;
  const t = Math.min(1, Math.max(0, (width - side + ledge) / (width * .84)));
  const depth = t * t * (3 - 2 * t) * (94 + level * 128);
  return stratifiedHeight(depth, 18 + level * 7, .62);
}

export function mountainShoulder(relief: number, level: number, ribs: number, crests: number, saddle: number): number {
  if (relief <= .25 || relief >= 1 || !saddle) return 0;
  const t = Math.min(1, (relief - .25) * 4);
  const flank = 4 * relief * (1 - relief) * t * t * (3 - 2 * t);
  const spur = Math.max(0, ribs * .8 + crests * .6 - .42);
  const apron = (1 - relief) ** 2 * (1 - ribs);
  return flank * saddle * (spur ** 2 * (18 + 34 * level) + apron * 13);
}

export function mountainIncision(noise: Noise, x: number, z: number, flank: number, level: number): number {
  const channel = Math.abs(noise.sample(x / 720 + z / 3100, z / 1850 + 211));
  const cut = Math.max(0, 1 - channel / 0.22);
  return cut * cut * (3 - 2 * cut) * flank * (36 + level * 78);
}

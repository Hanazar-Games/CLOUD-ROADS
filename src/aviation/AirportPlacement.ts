import { createRng, hashSeed } from '../world/WorldSeed';
import { HUB_LAYOUT } from './airport-layout.js';

export interface AirportPlacement {
  id: string;
  x: number;
  z: number;
  elevation: number;
  length: number;
  width: number;
  halfWidth: number;
  halfLength: number;
  terrainOffsetX: number;
}

export function createAirportPlacements(seed: string, height: (x: number, z: number) => number,
  center: (z: number) => number, startingElevation = height(128, 128)): readonly AirportPlacement[] {
  const rng = createRng(hashSeed(`${seed}:airports`));
  return ['coast', 'alpine', 'desert'].map((id, i) => {
    const remoteZ = -4200 - i * 19000 + Math.round(rng() * 512), remoteX = center(remoteZ) + (i === 2 ? -1 : 1) * (5800 + Math.round(rng() * 512));
    const z = i === 0 ? 228 : remoteZ, x = i === 0 ? HUB_LAYOUT.worldX : remoteX;
    const length = [HUB_LAYOUT.length, 3600, 4600][i], width = [60, 45, 60][i];
    let total = 0;
    for (const dx of [-1800, 0, 1800]) for (const dz of [-length / 2, 0, length / 2]) total += height(x + dx, z - 400 + dz);
    return { id, x, z, elevation: i === 0 ? startingElevation : Math.round(total / 9), length, width,
      halfWidth: i === 0 ? HUB_LAYOUT.halfWidth : 2700, halfLength: i === 0 ? HUB_LAYOUT.halfLength : length / 2 + 1600,
      terrainOffsetX: i === 0 ? HUB_LAYOUT.terrainOffsetX : 0 };
  });
}

export function airportTerrainHeight(airports: readonly AirportPlacement[], x: number, z: number, natural: number): number {
  for (const site of airports) {
    if (site.id === 'coast') {
      const distance = Math.max(128 - x, x - (site.x - 610), Math.abs(z - 128) - 16);
      if (distance < 100) {
        const t = Math.max(0, distance / 100), blend = t * t * (3 - 2 * t);
        natural = site.elevation + (natural - site.elevation) * blend;
      }
    }
    const distance = Math.max(Math.abs(x - site.x - site.terrainOffsetX) - site.halfWidth, Math.abs(z - site.z + 400) - site.halfLength);
    if (distance >= 1200) continue;
    const t = Math.max(0, distance / 1200), blend = t * t * (3 - 2 * t);
    return site.elevation + (natural - site.elevation) * blend;
  }
  return natural;
}

export function airportClearance(airports: readonly AirportPlacement[], x: number, z: number, halfX = 0, halfZ = 0): boolean {
  return airports.some(site => Math.abs(x - site.x - site.terrainOffsetX) < site.halfWidth + halfX && Math.abs(z - site.z + 400) < site.halfLength + halfZ
    || site.id === 'coast' && x + halfX >= 118 && x - halfX <= site.x - 600 && Math.abs(z - 128) < 22 + halfZ);
}

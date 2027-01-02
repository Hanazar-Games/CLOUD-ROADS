import { expect, it } from 'vitest';
import { readWorldLink, worldLink } from '../src/world/WorldLink';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { sameRoomWorld } from '../src/multiplayer/protocol';

it('shares a diagnostic viewpoint separately from the map, and discards invalid viewpoints', () => {
  const world = { seed: '溪谷 &view=8', options: DEFAULT_OPTIONS };
  const view = { x: 45.25, y: 617.125, z: -12523, heading: -1.225, pitch: -.2, fov: 78 };
  const map = worldLink('https://example.org/', world);
  const link = worldLink(map, world, view);
  expect(link).toContain(map + '&view=');
  expect(readWorldLink(new URL(link))?.view).toEqual(view);
  expect(worldLink(link, world)).toBe(map);
  for (const value of ['1,2', '1,,2,0,0,65', '1,2,3,0,0,NaN', '1,2,3,0,2,70', '1e100,2,3,0,0,65', '1,2,3,0,0,180']) {
    const parsed = readWorldLink(new URL(map + '&view=' + value));
    expect(parsed?.seed).toBe(world.seed);
    expect(parsed?.view).toBeUndefined();
  }
});

it('recreates a custom seed, terrain, road and railway without including unrelated URL data', () => {
  const world = { seed: '山谷 + / # -00023', options: { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-PINES'), maxGrade: .13 },
    metroLayout: { firstGap: 760, secondGap: 1650, spacing: 'random' as const, spacingSeed: 12345,
      track: readRailGeometry({ grade: 17, downhillGrade: 4, roadOffset: 145, tracks: 6 }), platformReserve: 180, bayLength: 56.8 } };
  const url = new URL(worldLink('https://example.org/game/?room=ABC&seed=old#private', world));
  expect(url.searchParams.get('seed')).toBe(world.seed);
  expect(url.href).not.toMatch(/ABC|private/);
  expect(sameRoomWorld(readWorldLink(url)!, world)).toBe(true);
  const restored = readWorldLink(url)!;
  expect(restored.options.terrain).toBe('forest');
  expect(worldLink(url.href, restored)).toBe(url.href);
});

it('leaves plain seeds alone and rejects corrupted or invalid map parameters', () => {
  for (const hash of ['', '#map=%ZZ', '#map=null', '#map=[]', '#map={"options":{"waterCoverage":999}}',
    '#map={"options":{},"metroLayout":{"firstGap":5,"secondGap":800}}']) {
    expect(readWorldLink(new URL('https://example.org/?seed=42' + hash))).toBeUndefined();
  }
});

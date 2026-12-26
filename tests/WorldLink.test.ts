import { expect, it } from 'vitest';
import { readWorldLink, worldLink } from '../src/world/WorldLink';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { sameRoomWorld } from '../src/multiplayer/protocol';

it('recreates a custom seed, terrain, road and railway without including unrelated URL data', () => {
  const world = { seed: '山谷 + / # -00023', options: { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-PINES'), maxGrade: .13 },
    metroLayout: { firstGap: 760, secondGap: 1650, spacing: 'random' as const, spacingSeed: 12345,
      track: readRailGeometry({ grade: 17, downhillGrade: 4, roadOffset: 145, tracks: 4 }) } };
  const url = new URL(worldLink('https://example.org/game/?room=ABC&seed=old#private', world));
  expect(url.searchParams.get('seed')).toBe(world.seed);
  expect(url.href).not.toMatch(/ABC|private/);
  expect(sameRoomWorld(readWorldLink(url)!, world)).toBe(true);
  expect(readWorldLink(url)!.options.terrain).toBe('forest');
});

it('leaves plain seeds alone and rejects corrupted or invalid map parameters', () => {
  for (const hash of ['', '#map=%ZZ', '#map=null', '#map=[]', '#map={"options":{"waterCoverage":999}}',
    '#map={"options":{},"metroLayout":{"firstGap":5,"secondGap":800}}']) {
    expect(readWorldLink(new URL('https://example.org/?seed=42' + hash))).toBeUndefined();
  }
});

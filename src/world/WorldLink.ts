import { DEFAULT_METRO_LAYOUT } from '../metro/MetroConfig';
import { readRoomWorld, type RoomWorld } from '../multiplayer/protocol';
import { DEFAULT_OPTIONS, type WorldOptions } from './WorldOptions';

export function worldLink(base: string, world: RoomWorld): string {
  const url = new URL(base);
  url.search = '';
  url.searchParams.set('seed', world.seed);
  const options = Object.fromEntries(Object.entries(world.options).filter(([k, value]) => value !== DEFAULT_OPTIONS[k as keyof WorldOptions]));
  url.hash = 'map=' + encodeURIComponent(JSON.stringify({ options, metroLayout: world.metroLayout ?? DEFAULT_METRO_LAYOUT }));
  return url.href;
}

export function readWorldLink(url: URL): RoomWorld | undefined {
  if (!url.hash.startsWith('#map=') || url.hash.length > 12000) return;
  try {
    const { options, metroLayout } = JSON.parse(decodeURIComponent(url.hash.slice(5)));
    if (!options || typeof options !== 'object' || Array.isArray(options) || !metroLayout) return;
    return readRoomWorld({ seed: url.searchParams.get('seed'), options: { ...DEFAULT_OPTIONS, ...options }, metroLayout });
  } catch { return; }
}

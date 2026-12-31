import { DEFAULT_METRO_LAYOUT, readMetroLayout } from '../metro/MetroConfig';
import { readRoomWorld, type RoomWorld } from '../multiplayer/protocol';
import { DEFAULT_OPTIONS, type WorldOptions } from './WorldOptions';

export interface WorldView { x: number; y: number; z: number; heading: number; pitch: number; fov: number }

export function worldLink(base: string, world: RoomWorld, view?: WorldView): string {
  const url = new URL(base);
  url.search = '';
  url.searchParams.set('seed', world.seed);
  const keys = Object.keys(DEFAULT_OPTIONS) as (keyof WorldOptions)[];
  const options = Object.fromEntries(keys.filter(k => world.options[k] !== DEFAULT_OPTIONS[k]).map(k => [k, world.options[k]]));
  const metroLayout = readMetroLayout(world.metroLayout ?? DEFAULT_METRO_LAYOUT);
  url.hash = 'map=' + encodeURIComponent(JSON.stringify({ options, metroLayout }));
  if (view) {
    const { x, y, z, heading, pitch, fov } = view;
    url.hash += '&view=' + [x, y, z, heading, pitch, fov].map((n, i) => Number(n.toFixed(i < 3 ? 3 : 7))).join(',');
  }
  return url.href;
}

function readView(value: string | null): WorldView | undefined {
  const parts = value?.split(',');
  if (parts?.length !== 6 || parts.some(part => !part.trim())) return;
  const [x, y, z, heading, pitch, fov] = parts.map(Number);
  // Bound the route generation work requested by an external link.
  if (Math.abs(x) <= 500000 && Math.abs(z) <= 500000 && Math.abs(y) <= 100000
    && Math.abs(heading) <= 2 * Math.PI && Math.abs(pitch) <= Math.PI / 2 && fov >= 10 && fov <= 140)
    return { x, y, z, heading, pitch, fov };
}

export function readWorldLink(url: URL): (RoomWorld & { view?: WorldView }) | undefined {
  if (!url.hash.startsWith('#map=') || url.hash.length > 12000) return;
  try {
    const params = new URLSearchParams(url.hash.slice(1));
    const { options, metroLayout } = JSON.parse(params.get('map')!);
    if (!options || typeof options !== 'object' || Array.isArray(options) || !metroLayout) return;
    const world = readRoomWorld({ seed: url.searchParams.get('seed'), options: { ...DEFAULT_OPTIONS, ...options }, metroLayout });
    return world && { ...world, view: readView(params.get('view')) };
  } catch { return; }
}

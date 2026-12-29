import { DEFAULT_OPTIONS, validWorldOptions, type WorldOptions } from '../world/WorldOptions.ts';
import { DEFAULT_METRO_LAYOUT, readMetroLayout, sameMetroLayout, type MetroLayout } from '../metro/MetroConfig.ts';
import { vehicleProfiles, type VehicleKind, type VehicleProfile } from '../vehicle/VehicleConfig.ts';

export const ROOM_LIMIT = 8;
export const ROOM_PATH = 'multiplayer';
export const SNAPSHOT_MS = 100;
export const ROOM_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

export interface RoomWorld { seed: string; options: Readonly<WorldOptions>; metroLayout?: MetroLayout }

interface Orientation { heading: number; pitch: number; roll: number }

export interface PlayerPose extends Orientation {
  kind: 'foot' | 'car' | 'plane';
  model: string;
  x: number;
  y: number;
  z: number;
  trailers?: Orientation[];
  gear?: number;
}

export interface RoomPlayer { id: string; number: number; pose: PlayerPose | null }

export type RoomRequest = { type: 'create'; world: RoomWorld } | { type: 'join'; code: string };
export type RoomError = 'invalid' | 'missing' | 'full' | 'busy';
export type RoomMessage =
  | { type: 'welcome'; id: string; code: string; world: RoomWorld }
  | { type: 'players'; players: RoomPlayer[] }
  | { type: 'error'; reason: RoomError };

export function sameRoomWorld(a: RoomWorld, b: RoomWorld): boolean {
  return a.seed === b.seed && sameMetroLayout(a.metroLayout ?? DEFAULT_METRO_LAYOUT, b.metroLayout ?? DEFAULT_METRO_LAYOUT)
    && (Object.keys(DEFAULT_OPTIONS) as (keyof WorldOptions)[]).every(key => a.options[key] === b.options[key]);
}

export function readRoomWorld(value: unknown): RoomWorld | undefined {
  if (!value || typeof value !== 'object') return;
  const { seed, options, metroLayout } = value as Partial<RoomWorld>;
  if (typeof seed !== 'string' || !seed.trim() || seed.length > 80 || !validWorldOptions(options)) return;
  if (metroLayout === undefined) return { seed: seed.trim(), options };
  const layout = readMetroLayout(metroLayout);
  if (layout) return { seed: seed.trim(), options, metroLayout: layout };
}

const bounded = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max;
export const wrapAngle = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

export function readPlayerPose(value: unknown): PlayerPose | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, model, x, y, z, heading, pitch, roll, gear, trailers } = value as Partial<PlayerPose>;
  if (kind !== 'foot' && kind !== 'car' && kind !== 'plane') return;
  if (typeof model !== 'string' || (kind === 'foot' && model !== '') || (kind === 'plane' && !/^[a-z0-9-]{1,32}$/.test(model))) return;
  if (kind === 'car' && !Object.hasOwn(vehicleProfiles, model)) return;
  const profile: VehicleProfile | undefined = kind === 'car' ? vehicleProfiles[model as VehicleKind] : undefined;
  const count = profile?.trailers?.length ?? 0;
  if (count ? !Array.isArray(trailers) || trailers.length !== count : trailers !== undefined) return;
  const angles: Orientation[] = [];
  for (const t of trailers ?? []) {
    if (!t || !bounded(t.heading, Math.PI) || !bounded(t.pitch, Math.PI) || !bounded(t.roll, Math.PI)) return;
    angles.push({ heading: t.heading, pitch: t.pitch, roll: t.roll });
  }
  if (!bounded(x, 1e8) || !bounded(z, 1e8) || !bounded(y, 1e6)
    || !bounded(heading, Math.PI) || !bounded(pitch, Math.PI) || !bounded(roll, Math.PI)) return;
  if (gear !== undefined && (kind !== 'plane' || !bounded(gear, 1) || gear < 0)) return;
  return { kind, model, x, y, z, heading, pitch, roll, gear, trailers: count ? angles : undefined };
}

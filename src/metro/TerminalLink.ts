import { HUB_LAYOUT } from '../aviation/airport-layout.js';
import { railLocal } from './RailFrame';

export const LINK_SPRING = 3.5, LINK_RISE = 2.2, LINK_PLATFORM_WALL = 8.17;

const station = railLocal(HUB_LAYOUT.worldX + HUB_LAYOUT.stationX, HUB_LAYOUT.worldZ + HUB_LAYOUT.stationZ);

// Mileage follows the centreline through the return bend, unlike the northbound main line.
export class TerminalLink {
  readonly x = station.x;
  readonly z = station.z;
  readonly coveredEnd: number;
  readonly y = -14;
  readonly stop: number;
  readonly end: number;
  private readonly run: number;
  private readonly radius: number;
  private readonly turn: number;
  private readonly exit: number;

  constructor(readonly start: number, private readonly fromZ: number, private readonly fromY: number, grade: number) {
    this.radius = (this.z - fromZ) / 2;
    this.run = Math.max(620, 1.5 * Math.abs(fromY - this.y) / grade);
    let below = start - this.run, above = start;
    for (let i = 0; i < 18; i++) {
      const mid = (below + above) / 2;
      if (this.height(mid) < -7) below = mid;
      else above = mid;
    }
    this.coveredEnd = below;
    const arc = Math.PI * this.radius;
    this.turn = start - Math.max(0, (this.run + 420 - arc - this.x + start) / 2);
    this.exit = this.turn - arc;
    this.stop = this.exit - (this.x - this.turn);
    this.end = this.stop - 1100;
  }

  height(s: number): number {
    const t = Math.min(1, Math.max(0, (this.start - s) / this.run));
    return this.fromY + (this.y - this.fromY) * t * t * (3 - 2 * t);
  }

  atPlatform(s: number): boolean { return Math.abs(s - this.stop) < 340; }

  headroom(s: number, across: number, radius: number) {
    if (this.atPlatform(s)) return across >= -LINK_PLATFORM_WALL && across <= radius ? 6.1 : undefined;
    if (Math.abs(across) <= radius) return LINK_SPRING + LINK_RISE * Math.sqrt(1 - (across / radius) ** 2);
  }

  interior(x: number, z: number, radius: number) {
    if (x >= this.start && z < this.z - radius) return;
    const p = this.nearby(x, z, LINK_PLATFORM_WALL);
    if (!p || p.s >= this.start || p.s < this.end) return;
    const across = (x - p.x) * Math.cos(p.heading) + (z - p.z) * Math.sin(p.heading);
    const height = this.headroom(p.s, across, radius);
    if (height !== undefined) return { floor: p.y - .55, ceiling: p.y + height };
  }

  curvature(s: number): number { return s <= this.turn && s >= this.exit ? 1 / this.radius : 0; }

  track(s: number) {
    const angle = Math.max(0, Math.min(Math.PI, (this.turn - s) / this.radius));
    const x = s <= this.exit ? this.x + (this.stop - s) : s >= this.turn ? s : this.turn - this.radius * Math.sin(angle);
    const z = this.fromZ + this.radius * (1 - Math.cos(angle));
    const pitch = Math.atan(this.height(s + .5) - this.height(s - .5));
    return { s, x, z, y: this.height(s), heading: Math.PI / 2 - angle, pitch };
  }

  nearby(x: number, z: number, margin: number) {
    if (z < this.fromZ - margin || z > this.z + margin || x > this.x + 1100 + margin || x < this.turn - this.radius - margin) return;
    const s = this.mileage(x, z);
    if (s < this.end - margin || s > this.start + margin) return;
    const p = this.track(Math.max(this.end, Math.min(this.start, s)));
    if ((p.x - x) ** 2 + (p.z - z) ** 2 <= margin ** 2) return p;
  }

  mileage(x: number, z: number): number {
    const dz = this.fromZ + this.radius - z;
    return x >= this.turn ? dz >= 0 ? x : this.stop + this.x - x
      : this.turn - Math.atan2(this.turn - x, dz) * this.radius;
  }
}

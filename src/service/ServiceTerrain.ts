import { RoadIndex, segmentOverlapsFootprint, type Footprint, type RoadEdge } from '../road/RoadIndex';
import { CHUNK_SIZE } from '../world/ChunkPlanner';
import { accessQuads, ribbonHeight, type SurfaceQuad } from '../road/SurfaceRibbon';

export interface ServicePoint { x: number; y: number; z: number }
export interface ServiceAccessPoint extends ServicePoint { slopeX: number; slopeZ: number; halfWidth?: number; cutRadius?: number; junction?: boolean; taxi?: number; merge?: boolean; side?: number; direction?: number; opening?: number; widening?: number; destination?: string; forkDistance?: number }
export interface ServicePad extends ServicePoint { heading: number; grade: number; side: number; halfWidth: number; halfLength: number }
export interface ServiceBarrier extends RoadEdge<ServicePoint> { height?: number }
export interface ServiceCrossover { kind: 'over' | 'under'; access: RoadEdge<ServiceAccessPoint>[]; barriers: ServiceBarrier[]; supports: ServicePoint[]; deck: number; roof?: number }
export interface ServiceGround { pads: ServicePad[]; access: RoadEdge<ServiceAccessPoint>[]; elevated: boolean; barriers: ServiceBarrier[]; crossover?: ServiceCrossover; excavation?: ServicePoint & { halfWidth: number; halfLength: number; heading: number; bottom: number } }
const smooth = (value: number) => { const t = Math.max(0, Math.min(1, value)); return t * t * (3 - 2 * t); };

export function padPoint(pad: ServicePad, x: number, along: number, height = 0): ServicePoint {
  return { x: pad.x + Math.cos(pad.heading) * x + Math.sin(pad.heading) * along,
    y: pad.y + pad.grade * along + height, z: pad.z + Math.sin(pad.heading) * x - Math.cos(pad.heading) * along };
}

export function padQuad(pad: ServicePad): SurfaceQuad {
  return { leftA: padPoint(pad, -pad.halfWidth, -pad.halfLength), rightA: padPoint(pad, pad.halfWidth, -pad.halfLength),
    leftB: padPoint(pad, -pad.halfWidth, pad.halfLength), rightB: padPoint(pad, pad.halfWidth, pad.halfLength) };
}

export function crossoverShelter(cross: ServiceCrossover | undefined, x: number, y: number, z: number): number {
  if (!cross || cross.roof === undefined || y < cross.deck - 0.5 || y > cross.roof) return 0;
  const covered = cross.access.filter(({ a, b }) => Math.abs(a.y - cross.deck) < 0.01 && Math.abs(b.y - cross.deck) < 0.01);
  for (const { a, b } of covered) {
    const dx = b.x - a.x, dz = b.z - a.z, t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
    const joint = 0.4 / Math.hypot(dx, dz);
    if (t < -joint || t > 1 + joint || Math.hypot(x - a.x - dx * t, z - a.z - dz * t) > 3.8) continue;
    const first = covered[0].a, last = covered.at(-1)!.b;
    return Math.min(1, Math.hypot(x - first.x, z - first.z) / 12, Math.hypot(x - last.x, z - last.z) / 12);
  }
  return 0;
}

function footprintDistance(hole: Pick<ServicePad, 'x' | 'z' | 'heading' | 'halfWidth' | 'halfLength'>, x: number, z: number): number {
  const dx = x - hole.x, dz = z - hole.z, c = Math.cos(hole.heading), s = Math.sin(hole.heading);
  return Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - hole.halfWidth), Math.max(0, Math.abs(-dx * s + dz * c) - hole.halfLength));
}

export class ServiceTerrain {
  private readonly access;
  private readonly index;
  private readonly pads;
  private readonly elevatedPads = new Set<ServicePad>();
  private readonly elevatedAccess = new Set<RoadEdge<ServiceAccessPoint>>();
  private readonly crossAccess;
  private readonly crossIndex;
  private readonly ribbons;
  private readonly accessReach;
  private readonly cutRadius;
  private readonly tileMargin;

  constructor(readonly sites: readonly ServiceGround[]) {
    this.access = sites.flatMap(site => site.access);
    this.index = new RoadIndex(this.access);
    this.cutRadius = this.access.reduce((radius, { a, b }) => Math.max(radius, a.cutRadius ?? 0, b.cutRadius ?? 0), 22);
    // A ribbon reaching this tile needs all edges incident at its far endpoint.
    this.tileMargin = this.access.reduce((reach, { a, b }) => Math.max(reach,
      Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) + 2 * Math.max(a.halfWidth ?? 3.5, b.halfWidth ?? 3.5)),
    Math.max(40, this.cutRadius)) + 2;
    this.ribbons = accessQuads(this.access);
    this.pads = sites.flatMap(site => site.pads);
    this.crossAccess = sites.flatMap(site => site.crossover?.access ?? []);
    this.accessReach = Math.max(10, ...[...this.access, ...this.crossAccess].map(e => Math.max(e.a.halfWidth ?? 3.5, e.b.halfWidth ?? 3.5) * 2));
    this.crossIndex = new RoadIndex(this.crossAccess);
    for (const site of sites) if (site.elevated) {
      for (const pad of site.pads) this.elevatedPads.add(pad);
      for (const edge of site.access) this.elevatedAccess.add(edge);
    }
  }

  private local(pad: Pick<ServicePad, 'x' | 'z' | 'heading'>, x: number, z: number) {
    const dx = x - pad.x, dz = z - pad.z, cos = Math.cos(pad.heading), sin = Math.sin(pad.heading);
    return { x: dx * cos + dz * sin, along: dx * sin - dz * cos };
  }

  height(x: number, z: number, ground: number, roadDistance: number, roadHalfWidth: number): number {
    const foundation = ground;
    let excavationLimit = Infinity;
    for (const site of this.sites) if (site.excavation) {
      const hole = site.excavation, distance = footprintDistance(hole, x, z);
      const rim = hole.y - 0.3;
      if (distance < 28) {
        const target = distance <= 0 ? hole.bottom : hole.bottom + (rim - hole.bottom) * smooth(distance / 8);
        excavationLimit = Math.min(excavationLimit, ground + (Math.min(ground, target) - ground) * (1 - smooth((distance - 12) / 16)));
      }
    }
    let crossingFloor = Infinity;
    const crossing = this.crossIndex.nearest(x, z, 22);
    if (crossing) {
      const { a, b } = this.crossAccess[crossing.index], target = a.y + (b.y - a.y) * crossing.t - 0.7;
      if (crossing.distanceSquared <= 64) crossingFloor = target;
      ground += Math.min(0, target - ground) * (1 - smooth((Math.sqrt(crossing.distanceSquared) - 8) / 14));
    }
    if (!this.sites.length || roadDistance <= roadHalfWidth + 0.1) return Math.min(ground, excavationLimit);
    const roadBlend = smooth((roadDistance - roadHalfWidth - 0.1) / 2);
    for (const pad of this.pads) {
      const local = this.local(pad, x, z);
      const distance = Math.hypot(Math.max(0, Math.abs(local.x) - pad.halfWidth - 3), Math.max(0, Math.abs(local.along) - pad.halfLength - 3));
      if (distance >= 24) continue;
      const elevated = this.elevatedPads.has(pad), target = pad.y + pad.grade * local.along - (elevated ? 1.7 : 0.14);
      ground += (Math.min(elevated ? ground : foundation + 5, target) - ground) * (1 - smooth(distance / 24)) * roadBlend;
    }
    const nearest = this.index.nearest(x, z, this.cutRadius);
    if (nearest) {
      const { a, b } = this.access[nearest.index], t = nearest.t;
      const elevated = this.elevatedAccess.has(this.access[nearest.index]);
      const target = a.y + (b.y - a.y) * t - (elevated ? 2 : 0.38)
        + (a.slopeX + (b.slopeX - a.slopeX) * t) * (x - a.x - (b.x - a.x) * t)
        + (a.slopeZ + (b.slopeZ - a.slopeZ) * t) * (z - a.z - (b.z - a.z) * t);
      // Clear a whole terrain cell beyond both shoulders of widened station links.
      const shoulder = 6 + (a.widening ? a.halfWidth! * (1 - t) : 0) + (b.widening ? b.halfWidth! * t : 0);
      const radius = (a.cutRadius ?? 22) * (1 - t) + (b.cutRadius ?? 22) * t;
      // Keep station fill under the shoulder so it cannot rise into a buried concourse.
      const blend = a.cutRadius !== undefined && ground < target ? 1.5
        : Math.min(radius - shoulder, 16 + Math.max(0, ground - target) * .8);
      ground += (Math.min(elevated || a.junction ? ground : foundation + 5, target) - ground) * (1 - smooth((Math.sqrt(nearest.distanceSquared) - shoulder) / blend)) * roadBlend;
    }
    for (const i of this.index.within(x - this.accessReach, z - this.accessReach, x + this.accessReach, z + this.accessReach)) {
      const height = ribbonHeight(this.ribbons[i], x, z);
      if (height !== undefined) ground = Math.min(ground, height - (this.elevatedAccess.has(this.access[i]) ? 2 : 0.38));
    }
    for (const i of this.index.within(x - 10, z - 10, x + 10, z + 10)) {
      const { a, b } = this.access[i];
      if (!a.merge) continue;
      const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      const px = a.x + dx * t, pz = a.z + dz * t, width = (a.halfWidth ?? 3.5) + ((b.halfWidth ?? 3.5) - (a.halfWidth ?? 3.5)) * t;
      if (Math.hypot(x - px, z - pz) > width + 3) continue;
      const floor = a.y + (b.y - a.y) * t - 0.42 + (a.slopeX + (b.slopeX - a.slopeX) * t) * (x - px)
        + (a.slopeZ + (b.slopeZ - a.slopeZ) * t) * (z - pz);
      ground = Math.min(ground, floor);
    }
    return Math.min(ground, crossingFloor, excavationLimit);
  }

  shoreClearance(x: number, z: number): number {
    let clearance = Infinity;
    for (const pad of this.pads) clearance = Math.min(clearance, footprintDistance(pad, x, z));
    for (const site of this.sites) if (site.excavation) clearance = Math.min(clearance, footprintDistance(site.excavation, x, z) - 12);
    const road = this.index.nearest(x, z, 40), crossing = this.crossIndex.nearest(x, z, 40);
    if (road) {
      const { a, b } = this.access[road.index];
      clearance = Math.min(clearance, Math.sqrt(road.distanceSquared) - Math.max(a.halfWidth ?? 3.5, b.halfWidth ?? 3.5));
    }
    if (crossing) clearance = Math.min(clearance, Math.sqrt(crossing.distanceSquared) - 4);
    return clearance;
  }

  contains(x: number, z: number): boolean {
    return this.sites.some(site => site.excavation && footprintDistance(site.excavation, x, z) < 20)
      || this.pads.some(pad => { const p = this.local(pad, x, z); return Math.abs(p.x) < pad.halfWidth + 8 && Math.abs(p.along) < pad.halfLength + 8; })
      || this.index.within(x - this.accessReach, z - this.accessReach, x + this.accessReach, z + this.accessReach).some(i => ribbonHeight(this.ribbons[i], x, z) !== undefined)
      || !!this.index.nearest(x, z, 10) || !!this.crossIndex.nearest(x, z, 12);
  }

  overlapsFootprint(area: Footprint, margin: number, minY: number, maxY: number): boolean {
    const halfX = (area.maxX - area.minX) / 2, halfZ = (area.maxZ - area.minZ) / 2;
    const x = (area.minX + area.maxX) / 2, z = (area.minZ + area.maxZ) / 2;
    const overlapsPad = (pad: { x: number; y: number; z: number; halfWidth: number; halfLength: number; heading: number }, bottom: number, top: number) => {
      if (top < minY || bottom > maxY) return false;
      const c = Math.abs(Math.cos(pad.heading)), s = Math.abs(Math.sin(pad.heading));
      const dx = Math.abs(x - pad.x), dz = Math.abs(z - pad.z);
      const p = this.local(pad, x, z);
      return dx <= halfX + pad.halfWidth * c + pad.halfLength * s + margin
        && dz <= halfZ + pad.halfWidth * s + pad.halfLength * c + margin
        && Math.abs(p.x) <= pad.halfWidth + halfX * c + halfZ * s + margin
        && Math.abs(p.along) <= pad.halfLength + halfX * s + halfZ * c + margin;
    };
    if (this.pads.some(pad => overlapsPad(pad, pad.y - Math.abs(pad.grade) * pad.halfLength, pad.y + Math.abs(pad.grade) * pad.halfLength))) return true;
    if (this.sites.some(({ excavation }) => excavation && overlapsPad(excavation, excavation.bottom, excavation.y))) return true;
    const overlapsAccess = (edges: typeof this.access, index: RoadIndex) => {
      const reach = this.accessReach + margin;
      return index.within(area.minX - reach, area.minZ - reach, area.maxX + reach, area.maxZ + reach).some(i => {
        const edge = edges[i], { a, b } = edge;
        return Math.max(a.y, b.y) >= minY && Math.min(a.y, b.y) <= maxY
          && segmentOverlapsFootprint(edge, area, margin + Math.max(a.halfWidth ?? 3.5, b.halfWidth ?? 3.5));
      });
    };
    return overlapsAccess(this.access, this.index) || overlapsAccess(this.crossAccess, this.crossIndex);
  }

  crossesBelow(point: ServicePoint, radius: number): boolean {
    for (const i of this.index.within(point.x - radius - this.accessReach, point.z - radius - this.accessReach, point.x + radius + this.accessReach, point.z + radius + this.accessReach)) {
      const { a, b } = this.access[i], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      if (point.y - a.y - (b.y - a.y) * t > 6 && Math.hypot(point.x - a.x - dx * t, point.z - a.z - dz * t) < radius + Math.max(a.halfWidth ?? 3.5, b.halfWidth ?? 3.5)) return true;
    }
    for (const i of this.crossIndex.within(point.x - radius, point.z - radius, point.x + radius, point.z + radius)) {
      const { a, b } = this.crossAccess[i], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz)));
      if (point.y - a.y - (b.y - a.y) * t > 6 && Math.hypot(point.x - a.x - dx * t, point.z - a.z - dz * t) < radius) return true;
    }
    return false;
  }

  forChunk(cx: number, cz: number): ServiceGround[] {
    if (!this.sites.length) return [];
    const x = (cx + .5) * CHUNK_SIZE, z = (cz + .5) * CHUNK_SIZE;
    // Include shore clearance, cut slopes and the 2 m normal samples outside the tile.
    const reach = CHUNK_SIZE / 2 + this.tileMargin;
    const indices = this.index.within(x - reach, z - reach, x + reach, z + reach);
    const half = CHUNK_SIZE / 2, area = { minX: x - half, minZ: z - half, maxX: x + half, maxZ: z + half };
    const near = (p: Pick<ServicePad, 'x' | 'z' | 'halfWidth' | 'halfLength'>, inset = 0) =>
      Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) <= half + Math.hypot(p.halfWidth, p.halfLength) + 42 + inset;
    let end = 0, cursor = 0;
    return this.sites.flatMap(site => {
      // The road index returns edges in source order. Keep shared endpoints for ribbon normals.
      end += site.access.length;
      const access: ServiceGround['access'] = [];
      while (cursor < indices.length && indices[cursor] < end) access.push(this.access[indices[cursor++]]);
      const cross = site.crossover?.access.filter(edge => segmentOverlapsFootprint(edge, area, 42));
      if (!access.length && !cross?.length && !(site.excavation && near(site.excavation, 12)) && !site.pads.some(pad => near(pad))) return [];
      if (access.length === site.access.length && !site.barriers.length && !site.crossover) return [site];
      const crossover = site.crossover && cross?.length ? { ...site.crossover, access: cross, barriers: [], supports: [] } : undefined;
      return [{ ...site, access, barriers: [], crossover }];
    });
  }
}

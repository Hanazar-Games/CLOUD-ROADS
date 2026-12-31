import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, MeshStandardMaterial, Object3D } from 'three';
import type { AirportPlacement } from '../aviation/AirportPlacement';
import { airportClearance } from '../aviation/AirportPlacement';
import { railLocal, railWorld } from '../metro/RailFrame';
import type { MetroLine } from '../metro/MetroLine';
import type { RoadCorridor } from '../road/RoadCorridor';
import { createRng, hashSeed } from './WorldSeed';

const RADIUS = 1400;
const MAX_BUILDINGS = 120;
const blockKey = (x: number, z: number) => Math.round(x * 10) + ',' + Math.round(z * 10);
const districts = {
  residential: { width: 17, length: 16, height: 8, variation: 14, colors: [0xd0b9a4, 0xbca294, 0xc5c7b3] },
  commercial: { width: 20, length: 18, height: 20, variation: 40, colors: [0x8b9ea6, 0xa2b5b8, 0x798f9f] },
  industrial: { width: 28, length: 26, height: 7, variation: 9, colors: [0x889c97, 0xaab1ae, 0x9d8e79] },
} as const;
type DistrictStyle = keyof typeof districts;

interface DistrictBuilding {
  blockX: number; blockZ: number; x: number; z: number; base: number; ground: number; width: number; length: number; height: number; color: number; style: DistrictStyle;
}

function gableRoof(): BufferGeometry {
  const vertices = [[-.5, 0, -.5], [.5, 0, -.5], [0, 1, -.5], [-.5, 0, .5], [.5, 0, .5], [0, 1, .5]];
  const faces = [0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4];
  const roof = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(faces.flatMap(index => vertices[index]), 3));
  roof.computeVertexNormals();
  return roof;
}

export function railDistrictBuildings(seed: string, line: MetroLine, airports: readonly AirportPlacement[], corridor: RoadCorridor,
  ground: (x: number, z: number) => number, center: number) {
  const buildings: DistrictBuilding[] = [];
  const density = line.geometry.cityDensity / 100;
  if (!density) return buildings;
  for (const station of line.stationsIn(center - RADIUS, center + RADIUS)) {
    const rng = createRng(hashSeed(`${seed}:rail-district:${station.id}`));
    if (rng() >= density) continue;
    const requested = line.geometry.cityStyle;
    const styles = Object.keys(districts) as DistrictStyle[];
    const style = requested === 'mixed' ? styles[hashSeed(`${seed}:district-style:${station.id}`) % styles.length] : requested;
    const district = districts[style];
    const railEdge = line.centerZ(station.x) + line.extraWidth;
    for (let row = 0; row < 4; row++) for (let column = -3; column <= 3; column++) {
      const block = railWorld(station.x + column * 49, railEdge + 92 + row * 53);
      const along = station.x + column * 49 + (rng() - .5) * 4;
      const across = railEdge + 92 + row * 53 + (rng() - .5) * 4;
      const { x, z } = railWorld(along, across);
      const length = district.width + rng() * (32 - district.width);
      const width = district.length + rng() * (36 - district.length);
      const height = district.height + rng() * district.variation * (style === 'commercial' && Math.abs(column) < 2 ? 1.15 : 1);
      const color = district.colors[Math.floor(rng() * district.colors.length)];
      if (rng() > .78 || buildings.length === MAX_BUILDINGS) continue;
      const west = x - width / 2, east = x + width / 2, north = z - length / 2, south = z + length / 2;
      if (corridor.overlapsFootprint({ minX: west, maxX: east, minZ: north, maxZ: south }, 12)
        || airportClearance(airports, x, z, width / 2 + 14, length / 2 + 14)) continue;
      if (line.overlapsTracks(along, across, length / 2, width / 2, 46)) continue;
      for (const scale of [1, .72]) {
        const w = width * scale, l = length * scale;
        const left = x - w / 2, right = x + w / 2, top = z - l / 2, bottom = z + l / 2;
        const nw = ground(left, top), sw = ground(left, bottom), ne = ground(right, top), se = ground(right, bottom);
        const levels = [nw, sw, ne, se, ground(x, z), ground(left, z), ground(right, z), ground(x, top), ground(x, bottom)];
        let low = Math.min(...levels), high = Math.max(...levels);
        const slope = Math.max(Math.abs(ne - nw) / w, Math.abs(se - sw) / w, Math.abs(sw - nw) / l, Math.abs(se - ne) / l);
        if (!Number.isFinite(high) || slope > .29 || high - low > Math.min(7, height * .52)) continue;
        for (let px = Math.ceil(left / 4) * 4; px < right; px += 4) for (let pz = Math.ceil(top / 4) * 4; pz < bottom; pz += 4) {
          const y = ground(px, pz);
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
        if (!Number.isFinite(high) || high - low > Math.min(7, height * .52)) continue;
        buildings.push({ blockX: block.x, blockZ: block.z, x, z, base: low - .75, ground: high + .08, width: w, length: l, height, color, style });
        break;
      }
    }
  }
  return buildings;
}

interface Street {
  x: number; z: number; y: number; east: boolean; run: number; slope: number; width?: number;
}

function districtStreets(buildings: DistrictBuilding[], line: MetroLine, airports: readonly AirportPlacement[],
  corridor: RoadCorridor, ground: (x: number, z: number) => number) {
  const streets: Street[] = [], visited = new Set<string>(), levels = new Map<string, number>();
  const joint = (x: number, z: number) => {
    const key = blockKey(x, z);
    if (!levels.has(key)) {
      let low = Infinity, high = -Infinity;
      for (const [dx, dz] of [[0, 0], [-4, -4], [-4, 4], [4, -4], [4, 4]]) {
        const y = ground(x + dx, z + dz);
        low = Math.min(low, y); high = Math.max(high, y);
      }
      levels.set(key, high - low < 1.65 ? high + .16 : NaN);
    }
    return levels.get(key)!;
  };
  for (const { blockX, blockZ } of buildings) for (const east of [false, true]) for (const side of [-1, 1]) {
    const x = blockX + (east ? 0 : side * 26.5), z = blockZ + (east ? side * 24.5 : 0);
    const key = blockKey(x, z);
    if (visited.has(key)) continue;
    visited.add(key);
    const w = east ? 26.5 : 0, l = east ? 0 : 24.5;
    if (corridor.overlapsFootprint({ minX: x - w - 5, maxX: x + w + 5, minZ: z - l - 5, maxZ: z + l + 5 }, 6)
      || airportClearance(airports, x, z, w + 10, l + 10)) continue;
    const rail = railLocal(x, z);
    if ([-l, 0, l].some(d => rail.z - w < line.outerTrackZ(rail.x + d) + 50 ||
      !line.geometry.mainOnly && rail.x + d < line.turnout + 20 && rail.z - w < line.centerZ(rail.x + d, 'yard') + 16 ||
      rail.x + d >= line.airport.start && rail.x + d <= line.airport.join && Math.abs(rail.z - line.centerZ(rail.x + d, 'airport')) < 160 + w)) continue;
    const a = joint(x - w, z - l), b = joint(x + w, z + l), run = 2 * (w + l);
    if (!Number.isFinite(a + b) || Math.abs(a - b) > run * .14) continue;
    let valid = true;
    for (let i = 1; i < 6 && valid; i++) {
      const t = i / 3 - 1, y = (a + b) / 2 + t * run / 2 * (b - a) / (run - 7.4);
      for (const cross of [-4, 0, 4]) {
        const delta = y - ground(x + t * w + (east ? 0 : cross), z + t * l + (east ? cross : 0));
        if (!(delta >= .015 && delta <= 1.85)) { valid = false; break; }
      }
    }
    if (valid) streets.push({ x, z, y: (a + b) / 2, east, run, slope: (b - a) / (run - 7.4) });
  }
  // Complete the street only when a taxi lane and a real city intersection meet above a covered track.
  for (const site of corridor.services.sites) {
    if (!site.access.at(-1)?.a.junction) continue;
    for (const { a, b } of site.access) {
      const end = a.taxi === 0 && b.taxi ? a : b.taxi === 0 && a.taxi ? b : undefined;
      if (!end) continue;
      const local = railLocal(end.x, end.z), station = line.nearestStation(local.x);
      if (station.x <= line.underpass.end || !line.isCoveredStation(station.id)) continue;
      const side = Math.sign(local.x - station.x);
      if (Math.abs(local.x - station.x) < 69) continue;
      const joint = railWorld(station.x + side * 73.5, line.centerZ(station.x) + line.extraWidth + 65.5);
      const street = streets.find(r => !r.east && Math.abs(r.x - joint.x) < .01 && Math.abs(Math.abs(r.z - joint.z) - 24.5) < .01);
      if (!street) continue;
      const run = joint.x - end.x, finish = street.y + Math.sign(joint.z - street.z) * (street.run / 2 - 3.7) * street.slope;
      const start = end.y + .015, slope = (finish - start) / (run - 7.4);
      if (run < 20 || Math.abs(slope) > .1 ||
        corridor.overlapsFootprint({ minX: end.x + 10, maxX: joint.x, minZ: joint.z - 4.85, maxZ: joint.z + 4.85 }, 1)) continue;
      let clear = true;
      for (let d = 4; d < run && clear; d += 3) for (const offset of [-4, 0, 4]) {
        const surface = ground(end.x + d, joint.z + offset);
        if (!(surface <= start + (d - 3.7) * slope + .05)) { clear = false; break; }
      }
      if (clear) streets.push({ x: (joint.x + end.x) / 2, z: joint.z, y: (start + finish) / 2, east: true, run, slope });
    }
  }
  return streets;
}

export class RailDistricts {
  private readonly root = new Group();
  private readonly geometry = new BoxGeometry();
  private readonly gable = gableRoof();
  private readonly walls = new InstancedMesh(this.geometry, new MeshStandardMaterial({ roughness: .86 }), MAX_BUILDINGS * 14);
  private readonly roofs = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x525f64, roughness: .8 }), MAX_BUILDINGS * 7);
  private readonly pitched = new InstancedMesh(this.gable, new MeshStandardMaterial({ color: 0x816454, roughness: .92 }), MAX_BUILDINGS);
  private readonly base = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x757e7d, roughness: .92 }), MAX_BUILDINGS);
  private readonly windows = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x456470, roughness: .48, emissive: 0x263a43, emissiveIntensity: .36 }), MAX_BUILDINGS * 80);
  private readonly streets = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x424950, roughness: .91 }), MAX_BUILDINGS * 12 + 30);
  private readonly markings = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0xe7e0c4 }), MAX_BUILDINGS * 28 + 96);
  private readonly curbs = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x999e9a }), MAX_BUILDINGS * 8 + 24);
  private readonly paths = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0xb5b7ab, roughness: .9 }), MAX_BUILDINGS + 12);
  private readonly meshes = [this.walls, this.roofs, this.pitched, this.base, this.windows, this.streets, this.markings, this.curbs, this.paths];
  private readonly walks: Street[] = [];
  private roads: Street[] = [];
  private corridor?: RoadCorridor;
  private center = NaN;

  constructor(parent: Group, private readonly seed: string, private readonly line: MetroLine, private readonly airports: readonly AirportPlacement[]) {
    this.root.name = 'rail-station-districts';
    this.streets.name = 'rail-district-streets';
    this.paths.name = 'rail-district-paths';
    for (const mesh of this.meshes) { mesh.count = 0; this.root.add(mesh); }
    parent.add(this.root);
  }

  update(x: number, z: number, origin: { x: number; z: number }, corridor: RoadCorridor, ground: (x: number, z: number) => number, enabled: boolean): void {
    const rail = railLocal(x, z);
    this.root.visible = enabled && this.line.geometry.cityDensity > 0 && rail.x >= this.line.openStart && Math.abs(rail.z - this.line.centerZ(rail.x)) < 1800;
    if (!this.root.visible) return;
    const center = Math.round(rail.x / 350) * 350, anchor = railWorld(center, 0);
    this.root.position.set(anchor.x - origin.x, 0, anchor.z - origin.z);
    if (center === this.center && corridor === this.corridor) return;
    this.center = center;
    this.corridor = corridor;
    const meshes = this.meshes;
    for (const mesh of meshes) mesh.count = 0;
    const matrix = new Object3D(), tint = new Color();
    const put = (mesh: InstancedMesh, x: number, y: number, z: number, width: number, height: number, length: number, slopeX = 0, slopeZ = 0) => {
      matrix.position.set(x - anchor.x, y, z - anchor.z); matrix.scale.set(width, height, length); matrix.updateMatrix();
      matrix.matrix.elements[1] = width * slopeX;
      matrix.matrix.elements[9] = length * slopeZ;
      mesh.setMatrixAt(mesh.count++, matrix.matrix);
    };
    const buildings = railDistrictBuildings(this.seed, this.line, this.airports, corridor, ground, center);
    this.roads = districtStreets(buildings, this.line, this.airports, corridor, ground);
    const intersections = new Set<string>(), frontage = new Map<string, Street[]>();
    this.walks.length = 0;
    for (const road of this.roads) {
      const { x, z, y, run, east, slope } = road;
      for (const side of [-1, 1]) {
        const key = blockKey(x + (east ? 0 : side * 26.5), z + (east ? side * 24.5 : 0));
        const block = frontage.get(key);
        if (block) block.push(road);
        else frontage.set(key, [road]);
      }
      const strip = (mesh: InstancedMesh, along: number, across: number, lift: number, width: number, depth: number, length: number) =>
        put(mesh, x + (east ? along : across), y + lift + along * slope, z + (east ? across : along),
          east ? length : width, depth, east ? width : length, east ? slope : 0, east ? 0 : slope);
      strip(this.streets, 0, 0, -.96, 7.4, 1.92, run - 7.4);
      for (const side of [-1, 1]) {
        strip(this.curbs, 0, side * 4.26, -.87, 1.12, 2, run - 9.65);
        const dx = side * run / 2, jx = x + (east ? dx : 0), jz = z + (east ? 0 : dx);
        const key = blockKey(jx, jz);
        if (intersections.has(key)) continue;
        intersections.add(key);
        put(this.streets, jx, y + slope * (dx - side * 3.7) - .96, jz, 7.4, 1.92, 7.4);
      }
      for (let i = -3; i <= 3; i++) strip(this.markings, i * 5.2, 0, .016, .13, .018, 2.5);
    }
    for (const station of this.line.stationsIn(center - RADIUS, center + RADIUS)) {
      const plan = this.line.hallPlan(station), base = this.line.centerZ(station.x);
      const curbX = railWorld(station.x, base + this.line.extraWidth + 65.5).x;
      for (const exit of plan.exits.slice(2)) {
        const at = station.x + exit.side * 66;
        const { x, z } = railWorld(at, exit.z + this.line.centerZ(at) - base + 2.4);
        const road = this.roads.find(r => !r.east && Math.abs(r.x - curbX) < .01 && Math.abs(r.z - z) < r.run / 2 - 5);
        if (!road) continue;
        const run = road.x - 4.82 - x, start = (this.airports[0]?.elevation ?? 0) + plan.street + .04;
        const finish = road.y + road.slope * (z - road.z) + .13, slope = (finish - start) / run;
        if (run < 2 || Math.abs(slope) > .12 || corridor.overlapsFootprint({ minX: x, maxX: x + run, minZ: z - 2, maxZ: z + 2 }, 1)
          || airportClearance(this.airports, x + run / 2, z, run / 2, 2)) continue;
        let clear = true;
        for (let d = 0; d < run && clear; d += 2) for (const offset of [-1.4, 1.4]) {
          const depth = start + d * slope - ground(x + d, z + offset);
          if (!(depth >= -.03 && depth <= 3.8)) { clear = false; break; }
        }
        if (!clear) continue;
        const mid = x + run / 2, y = (start + finish) / 2;
        this.walks.push({ x: mid, z, y, east: true, run, slope, width: 3 });
        put(this.paths, mid, y - 1.92, z, run, 3.84, 3, slope);
        put(this.markings, mid, y + .012, z, run, .018, .21, slope);
      }
    }
    for (const { blockX, blockZ, x, z, base, ground: grade, width, length, height, color, style } of buildings) {
      let entry: Street | undefined;
      for (const road of frontage.get(blockKey(blockX, blockZ)) ?? []) {
        const east = !road.east, delta = east ? road.x - x : road.z - z, side = Math.sign(delta);
        const half = (east ? width : length) / 2, run = Math.abs(delta) - half - 4.82;
        const curb = road.y + road.slope * (east ? z - road.z : x - road.x) + .13;
        const slope = (curb - grade) / (side * run), offset = side * (half + run / 2);
        if (Math.abs(slope) > .3 || entry && Math.abs(entry.slope) <= Math.abs(slope)) continue;
        const cx = x + (east ? offset : 0), cz = z + (east ? 0 : offset), y = (curb + grade) / 2;
        const depth = y - ground(cx, cz);
        if (depth >= 0 && depth < 1.8) entry = { x: cx, z: cz, east, run, slope, y };
      }
      if (!entry) continue;
      this.walks.push(entry);
      const { east, slope, run } = entry, side = Math.sign(east ? entry.x - x : entry.z - z);
      put(this.paths, entry.x, entry.y - .92, entry.z, east ? run : 1.6, 1.84, east ? 1.6 : run, east ? slope : 0, east ? 0 : slope);
      put(this.base, x, (base + grade) / 2, z, width + .35, grade - base, length + .35);
      const bodyHeight = style === 'commercial' ? height * .77 : height;
      this.walls.setColorAt(this.walls.count, tint.setHex(color));
      put(this.walls, x, grade + bodyHeight / 2, z, width, bodyHeight, length);
      if (style === 'residential') {
        put(this.pitched, x, grade + height, z, width + 1.1, Math.min(4.5, width * .24), length + .85);
        put(this.roofs, x - width * .21, grade + height + 3.1, z, 1.2, 3.5, 1.4);
      } else if (style === 'commercial') {
        this.walls.setColorAt(this.walls.count, tint.multiplyScalar(.87));
        put(this.walls, x, grade + (height + bodyHeight) / 2, z, width * .75, height - bodyHeight, length * .78);
        put(this.roofs, x, grade + bodyHeight + .14, z, width + .4, .28, length + .38);
        put(this.roofs, x, grade + height + .5, z, width * .76, 1, length * .80);
        put(this.roofs, x + width * .13, grade + height + 1.95, z, width * .25, 1.9, length * .33);
        const bays = width > 26 ? 3 : 2, h = grade + bodyHeight / 2;
        tint.setHex(color).multiplyScalar(1.18);
        for (let i = 1; i <= bays; i++) for (const side of [-1, 1]) {
          const t = i / (bays + 1) - .5;
          this.walls.setColorAt(this.walls.count, tint);
          put(this.walls, x + width * t, h, z + side * length / 2, .48, bodyHeight, .32);
          this.walls.setColorAt(this.walls.count, tint);
          put(this.walls, x + side * width / 2, h, z + length * t, .32, bodyHeight, .48);
        }
      } else {
        put(this.roofs, x, grade + height + .23, z, width + .5, .46, length + .5);
        for (const side of [-1, 1]) put(this.roofs, x + side * width * .22, grade + height + .65, z, width * .18, .7, length * .56);
      }
      const entrance = (at: number, h: number, w: number, d: number, inset: number) =>
        put(this.roofs, x + (east ? side * (width / 2 + inset) : 0), grade + at, z + (east ? 0 : side * (length / 2 + inset)),
          east ? d : w, h, east ? w : d);
      entrance(1.37, 2.74, 2.7, .22, .09);
      entrance(2.89, .21, 4.2, 1.6, .64);
      if (style === 'commercial') {
        for (let i = 1; i <= Math.floor((height - bodyHeight) / 3.8); i++) for (const side of [-1, 1]) {
          const y = grade + bodyHeight + i * 3.8 - 1.48;
          put(this.windows, x, y, z + side * length * .39, width * .64, 1.33, .08);
          put(this.windows, x + side * width * .375, y, z, .08, 1.33, length * .65);
        }
      }
      const floors = style === 'industrial' ? 1 : Math.min(16, Math.max(2, Math.floor(bodyHeight / 3.6)));
      for (let level = 0; level < floors; level++) for (const side of [-1, 1]) {
        const y = grade + (level + .65) / floors * bodyHeight;
        put(this.windows, x, y, z + side * length / 2, width * .77, 1.17, .08);
        put(this.windows, x + side * width / 2, y, z, .08, 1.17, length * .77);
      }
    }
    for (const mesh of meshes) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
    if (this.walls.instanceColor) this.walls.instanceColor.needsUpdate = true;
  }

  surface(x: number, z: number): number | undefined {
    if (!this.root.visible) return;
    for (const walk of this.walks) {
      const along = walk.east ? x - walk.x : z - walk.z, across = walk.east ? z - walk.z : x - walk.x;
      if (Math.abs(across) <= (walk.width ?? 1.6) / 2 && Math.abs(along) <= walk.run / 2) return walk.y + along * walk.slope;
    }
    for (const road of this.roads) {
      const along = road.east ? x - road.x : z - road.z, across = road.east ? z - road.z : x - road.x;
      const sidewalk = Math.abs(across) > 3.7, end = road.run / 2 - 3.7;
      if (Math.abs(across) <= 4.82 && Math.abs(along) <= (sidewalk ? end - 1.125 : end + 7.4))
        return road.y + Math.max(-end, Math.min(end, along)) * road.slope + (sidewalk ? .13 : 0);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of this.meshes) { mesh.dispose(); mesh.material.dispose(); }
    this.geometry.dispose();
    this.gable.dispose();
  }
}

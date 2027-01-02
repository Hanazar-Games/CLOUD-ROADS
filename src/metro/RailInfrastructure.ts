import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material, type Matrix4, type Object3D } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { Footprint } from '../road/RoadIndex';
import { railFootprint, railWorld } from './RailFrame';
import type { RailRoute } from './MetroConfig';
import { BRIDGE_DECK_Y, BRIDGE_MIN_LIFT, BRIDGE_SPAN, type MetroLine } from './MetroLine';

type GroundHeight = (x: number, z: number) => number | undefined;
type Footing = { base: Matrix4; plinth: Matrix4; shaft: Matrix4 };
const refreshSupports = new WeakMap<Object3D, (corridor?: RoadCorridor, elevation?: number, terrain?: GroundHeight) => void>();

export function updateRailBridgeClearance(bridge: Object3D, corridor: RoadCorridor | undefined, elevation: number, terrain?: GroundHeight): void {
  refreshSupports.get(bridge)?.(corridor, elevation, terrain);
}

export function createRailBridge(line: MetroLine, route: RailRoute, lane: number, start: number, end: number): Group | undefined {
  if (route === 'siding' || route === 'main' && lane > 0) return;
  const shared = line.sharedBridge;
  const automatic = route === 'main' && (line.spansValleys && end > line.underpass.end
    || shared && start < shared.end + 650 && end > shared.start - 650);
  const crossings = [...line.flyoversIn(start - 2500, end + 2500)];
  if (!automatic && !crossings.length && line.geometry.structure !== 'viaduct') return;
  const clearance = (x: number) => line.bridgeClearance(x, route, lane);
  const root = new Group(), deck = new Group(), piers = new Group(), bearings = new Group();
  const supports: { area: Footprint; low: number; high: number; feet: Footing[]; extension: number; parts: Map<Material, Matrix4[]> }[] = [];
  root.name = 'rail-bridge';
  const concrete = new MeshStandardMaterial({ color: 0x818b8c, roughness: .86 });
  const steel = new MeshStandardMaterial({ color: 0x3c525c, metalness: .48, roughness: .48 });
  const rubber = new MeshStandardMaterial({ color: 0x26373c, roughness: .8 });
  const box = new BoxGeometry();
  box.deleteAttribute('uv');
  const sections = new Map<Material, { points: number[]; indices: number[] }>();
  const section = (x: number) => line.bridgeSection(x, route, lane);
  type Section = ReturnType<typeof section>;
  const put = (group: Group, material: Material, { point, center }: Section, across: number, y: number, w: number, h: number, length: number) => {
    const mesh = new Mesh(box, material);
    mesh.position.set(point.x - start, point.y + y, point.z + center + across);
    const pitch = group === deck ? Math.atan(Math.tan(point.pitch) / Math.sin(point.heading)) : 0;
    mesh.rotation.set(pitch, -Math.PI / 2, 0, 'YXZ'); mesh.scale.set(w, h, length); group.add(mesh);
    return mesh.matrix;
  };
  // Shared end sections close the outside of curves and taper the deck through turnouts.
  const span = (a: Section, b: Section, material: Material, side: number, inset: number, y: number, h: number, w = 0, bevel = 0) => {
    let batch = sections.get(material);
    if (!batch) sections.set(material, batch = { points: [], indices: [] });
    const pos = box.attributes.position, first = batch.points.length / 3;
    for (let i = 0; i < pos.count; i++) {
      const { point, center, width } = pos.getZ(i) > 0 ? a : b;
      const half = width / 2 - inset - (pos.getY(i) < 0 ? bevel : 0);
      const offset = center + (side ? side * half + w * pos.getX(i) : 2 * half * pos.getX(i));
      batch.points.push(point.x - start, point.y + y + h * pos.getY(i), point.z + offset);
    }
    for (const index of box.index!.array) batch.indices.push(first + index);
  };
  const count = Math.ceil((end - start) / 6), step = (end - start) / count;
  const drop = route === 'depot' ? .035 + lane * .018 : 0;
  let previous: Section | undefined;
  for (let i = 0; i < count; i++) {
    const x = start + i * step;
    if (Math.max(clearance(x), clearance(x + step)) < BRIDGE_MIN_LIFT) { previous = undefined; continue; }
    const a = previous ?? section(x), b = section(x + step);
    previous = b;
    span(a, b, concrete, 0, 0, BRIDGE_DECK_Y - .39 - drop, .78);
    span(a, b, concrete, 0, .45, -1.66 - drop, .74, 0, .62);
    for (const side of [-1, 1]) {
      span(a, b, steel, side, .27, -1.28 - drop, .21, .19);
      if (route === 'depot' || route === 'main' && side > 0 && line.depotAt(x)) {
        const clear = [a, b].every(({ point, center, width }) => {
          const across = center + side * (width / 2 - .19);
          return line.mastClearsTracks(point.x, point.z + across);
        });
        if (!clear) continue;
      }
      span(a, b, concrete, side, .19, -.25, .65, .25);
      for (const height of [.41, .81]) span(a, b, steel, side, .16, height, .075, .07);
      put(deck, steel, a, side * (a.width / 2 - .16), .44, .09, .82, .09);
    }
  }
  for (let x = Math.ceil(start / BRIDGE_SPAN) * BRIDGE_SPAN; x < end; x += BRIDGE_SPAN) {
    const lift = clearance(x);
    if (lift < 4.2 || shared && x > shared.start && x < shared.end) continue;
    if (crossings.some(crossing => Math.abs(crossing.x - x) < 16)) continue;
    const at = section(x), { width } = at;
    const paired = width >= 13 || lift > 48 && width >= 9;
    const shaftWidth = paired ? Math.min(width * .32, 1.9 + lift * .035) : Math.min(6.2, 2.65 + lift * .06);
    const shaftDepth = Math.min(7.5, 2.45 + Math.max(0, lift - 20) * .05);
    if (route === 'main' && line.crossesStationPassage(x, shaftDepth / 2 + 1.1)) continue;
    const support = new Group();
    const reach = shaftDepth / 2 + 1.1;
    const ground = (s: number) => line.railY(s, route, lane) - clearance(s);
    const depth = at.point.y - Math.min(at.point.y - lift, ground(x - reach), ground(x + reach)) + .65;
    const feet: Footing[] = [];
    for (const offset of paired ? [-width * .24, width * .24] : [0]) {
      const base = put(support, concrete, at, offset, -depth - .48, shaftWidth + 2.5, 1.6, shaftDepth + 2.2);
      const plinth = put(support, concrete, at, offset, -depth + .29, shaftWidth + .95, .8, shaftDepth + 1);
      const shaft = put(support, concrete, at, offset, -(depth + 2.45) / 2, shaftWidth, depth - 2.45, shaftDepth);
      feet.push({ base, plinth, shaft });
      put(support, concrete, at, offset, -3.02, shaftWidth + 1.25, .65, shaftDepth + .35);
    }
    if (paired && lift >= 28) {
      for (let drop = 14; drop < lift - 8; drop += 18) {
        put(support, concrete, at, 0, -drop, width * .48, 1.3, shaftDepth * .76);
      }
    }
    put(deck, rubber, at, 0, BRIDGE_DECK_Y - drop - .032, width - .42, .07, .19);
    put(support, concrete, at, 0, -2.57, width - .72, .62, 2.55);
    put(support, steel, at, 0, -2.10, width - 1.15, .23, .92);
    for (const side of [-1, 1]) put(support, rubber, at, side * (width / 2 - .55), -2.35, .65, .2, .86);
    const bounds = new Box3().setFromObject(support), parts = new Map<Material, Matrix4[]>();
    for (const node of support.children as Mesh<BoxGeometry, Material>[]) {
      if (!parts.has(node.material)) parts.set(node.material, []);
      parts.get(node.material)!.push(node.matrix);
    }
    supports.push({ area: railFootprint(bounds.min.x + start, bounds.max.x + start, bounds.min.z, bounds.max.z),
      low: bounds.min.y, high: bounds.max.y, feet, extension: 0, parts });
  }
  for (const [material, { points, indices }] of sections) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    deck.add(new Mesh(geometry, material));
  }
  if (!deck.children.length) {
    for (const material of [concrete, steel, rubber]) material.dispose();
    box.dispose(); return;
  }
  deck.name = 'rail-bridge-deck';
  root.add(batchMeshes(deck));
  if (supports.length) {
    piers.name = 'rail-bridge-piers'; bearings.name = 'rail-bridge-bearings';
    const supportBox = new BoxGeometry();
    const meshes = [concrete, steel, rubber].map(material => {
      const mesh = new InstancedMesh(supportBox, material, supports.reduce((count, support) => count + (support.parts.get(material)?.length ?? 0), 0));
      mesh.castShadow = mesh.receiveShadow = true;
      (material === concrete ? piers : bearings).add(mesh);
      return mesh;
    });
    root.add(piers, bearings);
    let last = '';
    const refresh = (corridor?: RoadCorridor, elevation = 0, terrain?: GroundHeight) => {
      let moved = false;
      const visible = supports.map(support => {
        const { area, low, high, feet } = support;
        let floor = Infinity;
        // The distant mesh can cut below the analytic slope. Only extend the buried end of each shaft.
        if (terrain) for (const { base } of feet) {
          const m = base.elements, { x, z } = railWorld(start + m[12], m[14]);
          floor = Math.min(floor, terrain(x, z) ?? Infinity);
          for (const dx of [-.5, .5]) for (const dz of [-.5, .5])
            floor = Math.min(floor, terrain(x + dx * m[2], z + dz * m[8]) ?? Infinity);
        }
        const extension = Math.max(0, elevation + low + .5 - floor);
        if (extension !== support.extension) {
          const delta = extension - support.extension;
          for (const { base, plinth, shaft } of feet) {
            base.elements[13] -= delta;
            plinth.elements[13] -= delta;
            shaft.elements[13] -= delta / 2;
            shaft.elements[5] += delta;
          }
          support.extension = extension;
          moved = true;
        }
        return !corridor?.overlapsFootprint(area, 1.5, elevation + low - extension - 1, elevation + high + 3.5);
      });
      const signature = visible.map(Number).join('');
      if (!moved && signature === last) return;
      last = signature;
      for (const mesh of meshes) {
        mesh.count = 0;
        for (const [i, support] of supports.entries()) {
          if (!visible[i]) continue;
          for (const matrix of support.parts.get(mesh.material) ?? []) mesh.setMatrixAt(mesh.count++, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    };
    refreshSupports.set(root, refresh);
    refresh();
  } else {
    rubber.dispose();
  }
  return root;
}

export function createFlyoverTracks(line: MetroLine, x: number, y: number): Group {
  const root = new Group();
  root.name = 'rail-flyover-crossing';
  root.position.set(x, y, line.centerZ(x) + line.trackSpan(x) / 2);
  const steel = new MeshStandardMaterial({ color: 0x7c8e97, roughness: .37, metalness: .45 });
  const concrete = new MeshStandardMaterial({ color: 0x636e6e, roughness: .86 });
  const ballast = new MeshStandardMaterial({ color: 0x555c58, roughness: 1 });
  const length = line.trackSpan(x) + 62;
  const box = (material: Material, across: number, height: number, z: number, width: number, thickness: number, run: number) => {
    const mesh = new Mesh(new BoxGeometry(width, thickness, run), material);
    mesh.position.set(across, height, z); root.add(mesh);
  };
  for (const lane of [-2.7, 2.7]) {
    box(ballast, lane, -.39, 0, 4, .4, length);
    for (const side of [-1, 1]) box(steel, lane + side * .7175, -.08, 0, .08, .16, length);
    for (let z = -length / 2 + 1; z < length / 2; z += 1) box(concrete, lane, -.22, z, 2.6, .12, .24);
    for (const z of [-length / 2 + .4, length / 2 - .4]) box(concrete, lane, .3, z, 2.7, .55, .45);
  }
  return batchMeshes(root);
}

export function createRailTurnout(line: MetroLine, x: number, lane: number, branch: { id: number; start: number; end: number },
  route: 'siding' | 'depot' | 'airport' | 'station' = 'siding'): Group {
  const lead = route === 'airport' ? line.airportLead(branch.id) : undefined;
  const point = lead !== undefined && lead !== branch.id ? line.track(x, 'airport', lead) : line.track(x, 'main', lane);
  const root = new Group(), body = new Group(), blades = new Group();
  root.name = route === 'siding' ? 'rail-turnout' : `rail-${route}-turnout`;
  root.userData.railPoints = { ...branch, lane, route };
  root.position.set(point.x, point.y, point.z); root.rotation.set(point.pitch, -point.heading, point.bank, 'YXZ');
  const steel = new MeshStandardMaterial({ color: 0x394d54, metalness: .5, roughness: .52 });
  const rail = new MeshStandardMaterial({ color: 0x77848a, metalness: .58, roughness: .42 });
  const direction = x < (branch.start + branch.end) / 2 ? -1 : 1;
  const detail = (target: Group, material: Material, across: number, y: number, along: number, width: number, height: number, length: number) => {
    const part = new Mesh(new BoxGeometry(width, height, length), material);
    part.position.set(across, y, along); target.add(part);
  };
  for (const side of [-1, 1]) {
    detail(body, steel, side * .518, -.102, direction * 3.65, .071, .128, 3.72);
    detail(blades, rail, side * .63, -.097, direction * 1.85, .056, .134, 3.48);
    for (const along of [1.15, 2.48, 3.81]) detail(body, steel, side * .60, -.171, direction * along, .32, .038, .29);
  }
  detail(blades, steel, 0, -.17, direction * 1.72, 1.58, .061, .094);
  blades.name = 'rail-points-blades';
  const inStation = route === 'airport' && Math.abs(x - line.nearestStation(x).x) <= 330;
  const side = [lane === 0 ? -1 : 1, lane === 0 ? 1 : -1].find(sign =>
    !inStation && [2.4, 3.1].every(across => line.mastClearsTracks(x + sign * across * Math.cos(point.heading),
      point.z + sign * across * Math.sin(point.heading))));
  if (side !== undefined) {
    const concrete = new MeshStandardMaterial({ color: 0x9a9f98, roughness: .9 });
    detail(body, concrete, side * 2.4, -.25, 0, 1.05, .24, 1.6);
    detail(body, steel, side * 2.4, .04, 0, .65, .34, .95);
    detail(body, steel, side * 1.2, -.08, 0, 1.8, .08, .1);
    detail(body, steel, side * 3.1, .55, -direction * 1.4, .08, 1.3, .08);
    const lever = new Mesh(new BoxGeometry(.10, .75, .10), steel);
    lever.name = 'rail-points-lever'; lever.position.set(side * 2.4, .53, 0);
    const indicator = new Mesh(new BoxGeometry(.46, .30, .18), new MeshBasicMaterial({ color: 0x81ddc0 }));
    indicator.name = 'rail-points-indicator'; indicator.position.set(side * 3.1, 1.24, -direction * 1.4);
    root.add(lever, indicator);
  }
  root.add(batchMeshes(body), batchMeshes(blades));
  return root;
}

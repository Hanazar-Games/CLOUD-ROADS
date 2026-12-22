import { Box3, BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material, type Matrix4, type Object3D } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { Footprint } from '../road/RoadIndex';
import { railFootprint } from './RailFrame';
import type { RailRoute } from './MetroConfig';
import type { MetroLine } from './MetroLine';

const refreshSupports = new WeakMap<Object3D, (corridor?: RoadCorridor, elevation?: number) => void>();

export function updateRailBridgeClearance(bridge: Object3D, corridor: RoadCorridor, elevation: number): void {
  refreshSupports.get(bridge)?.(corridor, elevation);
}

export function createRailBridge(line: MetroLine, route: RailRoute, lane: number, start: number, end: number): Group | undefined {
  if (line.geometry.structure !== 'viaduct' && !line.geometry.flyovers) return;
  if (route === 'siding' || route === 'main' && lane > 0) return;
  const crossings = [...line.flyoversIn(start - 2500, end + 2500)];
  if (!crossings.length && line.geometry.structure !== 'viaduct') return;
  const root = new Group(), deck = new Group(), piers = new Group(), bearings = new Group();
  const supports: { area: Footprint; low: number; high: number; parts: Map<Material, Matrix4[]> }[] = [];
  root.name = 'rail-bridge';
  const concrete = new MeshStandardMaterial({ color: 0x818b8c, roughness: .86 });
  const steel = new MeshStandardMaterial({ color: 0x3c525c, metalness: .48, roughness: .48 });
  const rubber = new MeshStandardMaterial({ color: 0x26373c, roughness: .8 });
  const box = new BoxGeometry();
  let centerOffset = 0;
  const sectionWidth = (x: number) => {
    if (route !== 'main') { centerOffset = 0; return line.geometry.bedWidth + 2.4; }
    const loop = line.branchOffset(x);
    const left = -loop, right = line.extraWidth + (line.trackCount > 1 ? loop : 0);
    centerOffset = (left + right) / 2;
    return right - left + line.geometry.bedWidth + 2.4;
  };
  const put = (group: Group, material: Material, x: number, across: number, y: number, w: number, h: number, length: number) => {
    across += centerOffset;
    const point = line.track(x, route, lane), mesh = new Mesh(box, material);
    mesh.position.set(x - start + across * Math.cos(point.heading), point.y + y, point.z + across * Math.sin(point.heading));
    mesh.rotation.set(group === deck ? point.pitch : 0, -point.heading, 0, 'YXZ'); mesh.scale.set(w, h, length); group.add(mesh);
  };
  const count = Math.ceil((end - start) / 12), step = (end - start) / count;
  for (let i = 0; i < count; i++) {
    const x = start + (i + .5) * step;
    if (line.bridgeLift(x, route, lane) < 3) continue;
    const width = sectionWidth(x);
    const point = line.track(x, route, lane), length = step / Math.sin(point.heading) / Math.cos(point.pitch) + .1;
    const deckDrop = route === 'depot' ? .035 + lane * .018 : 0;
    put(deck, concrete, x, 0, -.97 - deckDrop, width, .82, length);
    for (const side of [-1, 1]) {
      put(deck, steel, x, side * (width / 2 - .28), -1.85 - deckDrop, .24, .9, length);
      if (route === 'depot' || route === 'main' && side > 0 && line.depotAt(x)) {
        const across = centerOffset + side * (width / 2 - .19);
        const clear = [x - step / 2, x, x + step / 2].every(px => {
          const sample = line.track(px, route, lane);
          return line.mastClearsTracks(px + across * Math.cos(sample.heading), sample.z + across * Math.sin(sample.heading));
        });
        if (!clear) continue;
      }
      put(deck, steel, x, side * (width / 2 - .13), .72, .07, .09, length);
      put(deck, concrete, x, side * (width / 2 - .19), -.25, .25, .65, length);
      put(deck, steel, x, side * (width / 2 - .13), .31, .07, .84, .08);
    }
  }
  for (let x = Math.ceil(start / 48) * 48; x < end; x += 48) {
    const lift = line.bridgeLift(x, route, lane);
    if (lift < 4.2) continue;
    if (crossings.some(crossing => Math.abs(crossing.x - x) < 16)) continue;
    const width = sectionWidth(x), paired = width >= 13;
    const shaftWidth = paired ? Math.min(4.6, 1.9 + lift * .035) : Math.min(6.2, 2.65 + lift * .06);
    const shaftDepth = Math.min(5.4, 2.45 + Math.max(0, lift - 20) * .05);
    const support = new Group();
    for (const offset of paired ? [-width * .24, width * .24] : [0]) {
      put(support, concrete, x, offset, -lift - .48, shaftWidth + 2.5, 1.3, shaftDepth + 2.2);
      put(support, concrete, x, offset, -lift + .29, shaftWidth + .95, .8, shaftDepth + 1);
      put(support, concrete, x, offset, -(lift + 2.45) / 2, shaftWidth, lift - 2.45, shaftDepth);
      put(support, concrete, x, offset, -3.02, shaftWidth + 1.25, .65, shaftDepth + .35);
    }
    if (paired && lift >= 28) {
      for (let drop = 14; drop < lift - 8; drop += 18) {
        put(support, concrete, x, 0, -drop, width * .48, 1.3, shaftDepth * .76);
      }
    }
    put(support, concrete, x, 0, -2.57, width - .72, .62, 2.55);
    put(support, steel, x, 0, -2.10, width - 1.15, .23, .92);
    for (const side of [-1, 1]) put(support, rubber, x, side * (width / 2 - .55), -2.35, .65, .2, .86);
    const bounds = new Box3().setFromObject(support), parts = new Map<Material, Matrix4[]>();
    for (const node of support.children as Mesh<BoxGeometry, Material>[]) {
      if (!parts.has(node.material)) parts.set(node.material, []);
      parts.get(node.material)!.push(node.matrix);
    }
    supports.push({ area: railFootprint(bounds.min.x + start, bounds.max.x + start, bounds.min.z, bounds.max.z),
      low: bounds.min.y, high: bounds.max.y, parts });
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
    const refresh = (corridor?: RoadCorridor, elevation = 0) => {
      const visible = supports.map(({ area, low, high }) => !corridor?.overlapsFootprint(area, 1.5, elevation + low - 1, elevation + high + 3.5));
      const signature = visible.map(Number).join('');
      if (signature === last) return;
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
  root.position.set(x, y, line.centerZ(x) + line.extraWidth / 2);
  const steel = new MeshStandardMaterial({ color: 0x7c8e97, roughness: .37, metalness: .45 });
  const concrete = new MeshStandardMaterial({ color: 0x636e6e, roughness: .86 });
  const ballast = new MeshStandardMaterial({ color: 0x555c58, roughness: 1 });
  const length = line.extraWidth + 62;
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
  route: 'siding' | 'depot' | 'airport' = 'siding'): Group {
  const root = new Group(), body = new Group(), blades = new Group(), point = line.track(x, 'main', lane);
  root.name = route === 'siding' ? 'rail-turnout' : `rail-${route}-turnout`;
  root.userData.railPoints = { ...branch, lane, route };
  root.position.set(point.x, point.y, point.z); root.rotation.set(point.pitch, -point.heading, 0, 'YXZ');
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

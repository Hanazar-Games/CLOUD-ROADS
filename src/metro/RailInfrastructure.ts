import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import type { RailRoute } from './MetroConfig';
import type { MetroLine } from './MetroLine';

export function createRailBridge(line: MetroLine, route: RailRoute, lane: number, start: number, end: number): Group | undefined {
  if (line.geometry.structure !== 'viaduct' && !line.geometry.flyovers) return;
  if (route === 'siding' || route === 'main' && lane > 0) return;
  const crossings = [...line.flyoversIn(start - 2500, end + 2500)];
  if (!crossings.length && line.geometry.structure !== 'viaduct') return;
  const root = new Group(), deck = new Group(), piers = new Group(), bearings = new Group();
  root.name = 'rail-bridge';
  const concrete = new MeshStandardMaterial({ color: 0x818b8c, roughness: .86 });
  const steel = new MeshStandardMaterial({ color: 0x3c525c, metalness: .48, roughness: .48 });
  const rubber = new MeshStandardMaterial({ color: 0x26373c, roughness: .8 });
  const box = new BoxGeometry();
  let centerOffset = 0;
  const sectionWidth = (x: number) => {
    if (route !== 'main') { centerOffset = 0; return line.geometry.bedWidth + 2.4; }
    const loop = Math.abs(line.centerZ(x, 'siding') - line.centerZ(x));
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
    put(deck, concrete, x, 0, -.97, width, .82, length);
    for (const side of [-1, 1]) {
      put(deck, steel, x, side * (width / 2 - .28), -1.85, .24, .9, length);
      put(deck, steel, x, side * (width / 2 - .13), .72, .07, .09, length);
      put(deck, concrete, x, side * (width / 2 - .19), -.25, .25, .65, length);
      put(deck, steel, x, side * (width / 2 - .13), .31, .07, .84, .08);
    }
  }
  for (let x = Math.ceil(start / 48) * 48; x < end; x += 48) {
    const lift = line.bridgeLift(x, route, lane);
    if (lift < 4.2) continue;
    if (crossings.some(crossing => Math.abs(crossing.x - x) < 16)) continue;
    const width = sectionWidth(x);
    put(piers, concrete, x, 0, -lift - .4, 4.1, 1, 3.4);
    put(piers, concrete, x, 0, -(lift + 2.8) / 2, 1.55, lift - 3, 1.8);
    put(piers, concrete, x, 0, -2.65, width - .65, .5, 1.8);
    for (const side of [-1, 1]) put(bearings, rubber, x, side * (width / 2 - .55), -2.35, .65, .2, .86);
  }
  if (!deck.children.length) {
    for (const material of [concrete, steel, rubber]) material.dispose();
    box.dispose(); return;
  }
  for (const [group, name] of [[deck, 'rail-bridge-deck'], [piers, 'rail-bridge-piers'], [bearings, 'rail-bridge-bearings']] as const) {
    group.name = name;
    if (group.children.length) root.add(batchMeshes(group));
  }
  if (!piers.children.length) rubber.dispose();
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

export function createRailTurnout(line: MetroLine, x: number, lane: number, branch: { start: number; end: number }): Group {
  const root = new Group(), body = new Group(), point = line.track(x, 'main', lane);
  root.name = 'rail-turnout'; root.userData.railPoints = { ...branch, lane };
  root.position.set(point.x, point.y, point.z); root.rotation.y = -point.heading;
  const steel = new MeshStandardMaterial({ color: 0x394d54, metalness: .5, roughness: .52 });
  const concrete = new MeshStandardMaterial({ color: 0x9a9f98, roughness: .9 });
  for (const [material, across, y, z, w, h, length] of [
    [concrete, 2.4, -.25, 0, 1.05, .24, 1.6], [steel, 2.4, .04, 0, .65, .34, .95],
    [steel, 1.2, -.08, 0, 1.8, .08, .1], [steel, 3.1, .55, 1.4, .08, 1.3, .08],
  ] as const) {
    const mesh = new Mesh(new BoxGeometry(w, h, length), material); mesh.position.set(across, y, z); body.add(mesh);
  }
  const lever = new Mesh(new BoxGeometry(.10, .75, .10), steel);
  lever.name = 'rail-points-lever'; lever.position.set(2.4, .53, 0);
  const indicator = new Mesh(new BoxGeometry(.46, .30, .18), new MeshBasicMaterial({ color: 0x81ddc0 }));
  indicator.name = 'rail-points-indicator'; indicator.position.set(3.1, 1.24, 1.4);
  root.add(batchMeshes(body), lever, indicator);
  return root;
}

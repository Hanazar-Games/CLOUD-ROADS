import { BoxGeometry, Color, Euler, InstancedMesh, Object3D, Vector3, type Group, type MeshStandardMaterial } from 'three';
import type { RailRoute } from './MetroConfig';
import { CATENARY_MAST_OFFSET, type MetroLine } from './MetroLine';
import { HALL_HALF } from './RailBore';

type Point = ReturnType<MetroLine['track']>;
const BAY = 48, DROP = 8, RISE = .94;
const heightAboveTrack = 4.32, wireThickness = .052;
export const CONTACT_SHOE_Y = heightAboveTrack - wireThickness / 2;
const rotation = new Euler(0, 0, 0, 'YXZ');

export function railContactPoint(p: Point, out: Vector3, height = heightAboveTrack) {
  return out.set(0, height, 0).applyEuler(rotation.set(p.pitch, -p.heading, p.bank)).add(p);
}

export function addRailCatenary(root: Group, line: MetroLine, route: RailRoute, lane: number, start: number, end: number,
  path: readonly Point[], trainLength: number, steel: MeshStandardMaterial): void {
  if (line.geometry.supply !== 'overhead' || path.length < 2) return;
  const geometry = new BoxGeometry(), transform = new Object3D(), tint = new Color();
  const batch = (name: string, count: number) => {
    const mesh = new InstancedMesh(geometry, steel, count);
    mesh.name = name;
    mesh.count = 0;
    mesh.receiveShadow = true;
    return mesh;
  };
  const bays = Math.ceil((end - start) / BAY), drops = Math.ceil((end - start) / DROP);
  const wire = batch('rail-overhead-wire', path.length + drops);
  const messenger = batch('rail-catenary-messenger', path.length + drops);
  const poles = batch('rail-catenary-poles', bays * 4);
  const fittings = batch('rail-catenary-hangers', bays * 10 + drops);
  const put = (mesh: InstancedMesh, w: number, h: number, length: number, color: number) => {
    transform.scale.set(w, h, length);
    transform.updateMatrix();
    mesh.setColorAt(mesh.count, tint.setHex(color));
    mesh.setMatrixAt(mesh.count++, transform.matrix);
  };
  const beam = (mesh: InstancedMesh, a: Vector3, b: Vector3, w: number, h: number, color: number) => {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    transform.position.addVectors(a, b).multiplyScalar(.5);
    transform.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), -Math.atan2(dx, -dz), 0, 'YXZ');
    put(mesh, w, h, Math.hypot(dx, dy, dz) + .008, color);
  };
  const support = (s: number, contact: Vector3) => {
    const p = line.track(s, route, lane);
    const box = (mesh: InstancedMesh, at: Vector3, y: number, w: number, h: number, d: number, color = 0xffffff) => {
      transform.position.set(at.x, y, at.z);
      transform.rotation.set(0, -p.heading, 0);
      put(mesh, w, h, d, color);
    };
    const station = route === 'main' && s >= line.openStart ? line.platformStationAt(s, trainLength, 1) : undefined;
    const depot = route === 'depot' ? line.depotAt(s) : undefined;
    let ceiling = line.boreCeiling(p.x, p.z, trainLength);
    if (route === 'main' && s < line.openStart) ceiling = p.y + line.link.headroom(s, 0, line.linkRadius)!;
    else if (station && Math.abs(station.x - s) < HALL_HALF && ceiling === undefined) ceiling = line.hallY(station.x) - .4;
    else if (depot && Math.abs(s - depot.center) < line.bayLength / 2) ceiling = p.y + 7.08;
    else if (route === 'yard' && Math.abs(s - line.yardSpawn) < line.bayLength / 2) ceiling = p.y + 5.66;
    if (ceiling !== undefined) {
      const gap = ceiling - contact.y;
      if (gap > .06) {
        box(fittings, contact, contact.y + gap / 2, .064, gap, .064);
        box(fittings, contact, ceiling - .04, .42, .08, .27, 0xa2adb5);
        box(fittings, contact, contact.y + gap * .67, .14, Math.min(.24, gap / 2), .14, 0x7d9392);
      }
      return;
    }
    const offset = (side: number) => new Vector3(p.x - start + side * Math.cos(p.heading), p.y, p.z + side * Math.sin(p.heading));
    const crown = contact.y + RISE;
    if (route === 'airport' && s > line.airport.platformStart && s < line.airport.stop) {
      const edge = offset(-2.2);
      box(fittings, edge, (5.7 + crown) / 2, .14, 5.7 - crown, .14);
      beam(fittings, edge.setY(crown), contact.clone().setY(crown), .12, .09, 0xe7eff4);
    } else {
      const primary = route === 'main' ? line.platformSide(lane, station?.id) : 1;
      const mast = (station ? [primary] : [primary, -primary]).map(side => offset(side * CATENARY_MAST_OFFSET))
        .find(at => line.mastClearsTracks(at.x + start, at.z));
      if (!mast) return;
      const base = p.y - .4, top = crown + .22;
      box(poles, mast, (base + top) / 2, .18, top - base, .2);
      beam(poles, mast.setY(crown), contact.clone().setY(crown), .13, .11, 0xffffff);
      box(poles, mast, base - .1, .57, .61, .62, 0xf3ece0);
      box(poles, mast, base + .44, .29, .57, .31, 0xa2adb5);
      const tip = contact.clone().setY(contact.y + .12);
      beam(fittings, mast.setY(tip.y), tip, .065, .065, 0xc3ced4);
      beam(fittings, mast.setY(crown), tip.clone().lerp(mast, .23).setY(tip.y), .064, .074, 0xe3e9ee);
      for (let i = 0; i < 4; i++) box(fittings, tip.clone().lerp(mast, .69 + i * .034), tip.y, .047, .17, .17, 0x6faba3);
    }
    box(fittings, contact, contact.y + RISE / 2, .046, RISE, .046);
    box(fittings, contact, contact.y + .06, .16, .08, .085, 0xb9a080);
  };

  // Anchor bays to mileage, even when the streamer clips a span across two chunks.
  const phase = 3 + lane % 2 * BAY / 2 + (route === 'siding' || route === 'depot' ? 12 : 0);
  const collector = (p: Point, out: Vector3) => {
    railContactPoint(p, out).x -= start;
  };
  const a = new Vector3(), b = new Vector3(), current = new Vector3(), next = new Vector3();
  const high = new Vector3(), low = new Vector3();
  collector(path[0], a);
  current.copy(a);
  let bay = -Infinity, open = false;
  const height = (x: number) => RISE - 1.8 * (x - bay) * (bay + BAY - x) / (BAY * BAY);
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1].s, to = path[i].s;
    collector(path[i], b);
    for (let s = from; s < to;) {
      if (s >= bay + BAY) {
        bay = Math.floor((s - phase) / BAY) * BAY + phase;
        open = route === 'airport' ? bay + BAY < line.airport.tunnelStart
          : bay >= line.openStart && !line.tunnelOverlaps(bay, bay + BAY);
        const depot = route === 'depot' ? line.depotAt(s) : undefined;
        if (depot && Math.abs(bay + BAY / 2 - depot.center) < (line.bayLength + BAY) / 2) open = false;
      }
      const at = Math.min(to, bay + (Math.floor((s - bay) / DROP) + 1) * DROP);
      next.lerpVectors(a, b, (at - from) / (to - from));
      beam(wire, current, next, .036, wireThickness, 0xb8a084);
      if (s === bay) support(s, current);
      if (open) {
        high.copy(current).y += height(s);
        low.copy(next).y += height(at);
        beam(messenger, high, low, .03, .03, 0x87989e);
        if (s !== bay && (s - bay) % DROP === 0) beam(fittings, current, high, .021, .021, 0xa3b6b9);
      }
      current.copy(next);
      s = at;
    }
    a.copy(b);
  }
  for (const mesh of [wire, messenger, poles, fittings]) if (mesh.count) {
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
}

import { BoxGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import type { MetroLine } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

// Keep block boundaries stable across streamed sections, between 42 m lamps and 48 m masts.
const block = 336, origin = 204;
const colors = [new Color(0x33ff9d), new Color(0xffbf22), new Color(0xff3727)];
const dark = new Color(0x162530);
type Sign = (text: string, width: number, height: number, background?: string, color?: string) => Mesh | undefined;
type Face = { x: number; lane: number; direction: 1 | -1; aspect: number };

export function stationDistance(line: MetroLine, from: number, to: number, lane: number) {
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 32)), step = (to - from) / steps;
  let distance = 0, y = line.railY(from, 'main', lane), z = line.centerZ(from, 'main', lane);
  for (let i = 1; i <= steps; i++) {
    const x = from + step * i, nextY = line.railY(x, 'main', lane);
    // The terminal link already measures distance along its return bend.
    const nextZ = line.centerZ(Math.max(x, line.openStart), 'main', lane);
    distance += Math.hypot(step, nextY - y, nextZ - z);
    y = nextY; z = nextZ;
  }
  return distance;
}

function occupancy({ x, lane, direction }: Face, train: MetroPhysics) {
  const half = train.length / 2;
  const { line } = train;
  if (line.throughLane(train.mainLane) !== line.throughLane(lane) || Math.abs(train.x - x) > half + 2 * block) return 0;
  const rear = Math.max(train.trackAtOffset(-half).s, train.mainEntryX - half);
  const front = train.trackAtOffset(half).s;
  if (rear > front) return 0;
  const first = direction > 0 ? rear - x : x - front, last = direction > 0 ? front - x : x - rear;
  if (last < 0 || first >= 2 * block) return 0;
  if (train.route === 'siding' || train.route === 'depot') {
    const shared = (distance: number) => {
      const s = x + distance * direction;
      return Math.abs(line.centerZ(s, train.route, lane) - line.centerZ(s, 'main', lane)) <= 2.22;
    };
    if (first < block && (shared(Math.max(0, first)) || shared(Math.min(block, last)))) return 2;
    return last >= block && (shared(Math.max(block, first)) || shared(Math.min(2 * block, last))) ? 1 : 0;
  }
  return first < block ? 2 : 1;
}

function signalMast() {
  const frame = new Group();
  const steel = new MeshStandardMaterial({ color: 0x83969e, metalness: .48, roughness: .54 });
  const black = new MeshStandardMaterial({ color: 0x18232a, side: DoubleSide, roughness: .72 });
  const amber = new MeshStandardMaterial({ color: 0xf3b732, emissive: 0x563511 });
  const cube = new BoxGeometry();
  const box = (material: MeshStandardMaterial, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new Mesh(cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    frame.add(mesh);
  };
  box(steel, 0, -.3, 0, .51, .87, .61);
  box(black, 0, .17, 0, .39, .095, .39);
  box(steel, 0, 1.27, 0, .14, 2.2, .14);
  for (let i = 0; i < 4; i++) box(i % 2 ? black : amber, 0, .31 + .16 * i, 0, .16, .16, .16);
  box(steel, 0, 1.23, 0, .18, .4, .19);
  box(black, 0, 1.84, 0, .54, .55, .19);
  box(steel, 0, 2.86, 0, .54, 1.27, .16);
  box(black, 0, 2.86, 0, .5, 1.23, .21);
  const rim = new CylinderGeometry(.154, .154, .065, 16);
  const hood = new CylinderGeometry(.166, .179, .26, 12, 1, true, Math.PI / 2, Math.PI);
  for (const direction of [1, -1]) for (let i = 0; i < 3; i++) {
    const bezel = new Mesh(rim, steel), visor = new Mesh(hood, black);
    bezel.rotation.x = Math.PI / 2;
    visor.rotation.set(Math.PI / 2, direction < 0 ? Math.PI : 0, 0, 'YXZ');
    bezel.position.set(0, 2.46 + .4 * i, direction * .135);
    visor.position.set(0, bezel.position.y, direction * .245);
    frame.add(bezel, visor);
  }
  batchMeshes(frame);
  return (frame.children as Mesh[]).map(part => {
    part.name = part.material === black ? 'rail-signal-hoods' : part.material === steel ? 'rail-signal-masts' : 'rail-signal-stripes';
    return part;
  });
}

export function createRailSignals(line: MetroLine, start: number, end: number, trainLength: number, sign: Sign) {
  const posts: Matrix4[] = [], brackets: Matrix4[] = [], faces: Face[] = [], plates = new Map<string, Matrix4[]>();
  const first = origin + Math.ceil((Math.max(start, line.openStart) - origin) / block) * block;
  const speed = String(line.geometry.speed || '∞');
  for (let x = first; x < end; x += block) {
    const id = line.nearestStationId(x), passing = line.passingSidingAt(id);
    if (Math.abs(x - line.stationX(id)) < 100 || line.platformStationAt(x, trainLength, 20)
      || line.tunnelOverlaps(x - 16, x + 16)
      || line.branchesIn(x - 12, x + 12).next().value || line.depotAt(x - 12) || line.depotAt(x + 12)
      || !line.geometry.mainOnly && x >= line.yardStart - 12 && x <= line.turnout + 12
      || passing && x >= passing.start - 12 && x <= passing.end + 12) continue;
    const outside = line.onMainTrack(x, 0) ? 0 : line.throughLane(0);
    for (let lane = 0; lane < line.trackCount; lane++) {
      if (!line.onMainTrack(x, lane)) continue;
      const point = line.track(x, 'main', lane);
      const first = lane === outside, last = lane === line.trackCount - 1 - outside;
      const offset = first ? -2.48 : last ? 2.48 : line.geometry.separation / 2;
      const sx = x + offset * Math.cos(point.heading), sz = point.z + offset * Math.sin(point.heading);
      if (!line.mastClearsTracks(sx, sz)) continue;
      const base = new Matrix4().makeRotationY(-point.heading).setPosition(sx - start, point.y, sz);
      posts.push(base);
      let mounted = false;
      for (const direction of [1, -1] as const) {
        faces.push({ x, lane, direction, aspect: -1 });
        const plate = (label: string, y: number, lateral = 0) => {
          if (!plates.has(label)) plates.set(label, []);
          const matrix = base.clone().multiply(new Matrix4().makeTranslation(lateral, y, direction * .1));
          if (direction < 0) matrix.multiply(new Matrix4().makeRotationY(Math.PI));
          plates.get(label)!.push(matrix);
        };
        plate(speed, 1.84);
        const ahead = x + block * direction, from = Math.min(x, ahead), to = Math.max(x, ahead);
        const station = line.nextStation(x, direction, lane), depot = line.nextDepot(x, direction);
        if (station && (first || last)) {
          const km = (stationDistance(line, x, station.x, lane) / 1000).toFixed(1);
          const lateral = Math.sign(offset) * 1.65;
          if (!mounted) {
            brackets.push(new Matrix4().makeScale(.16, .48, .14).setPosition(0, 3.64, 0).premultiply(base),
              new Matrix4().makeScale(3.76, .8, .18).setPosition(lateral, 4.13, 0).premultiply(base));
            mounted = true;
          }
          plate(`${station.name}站  ${km} km`, 4.13, lateral);
        }
        if (line.tunnelApproach(x, direction) <= block) plate('隧', 1.23);
        else if (line.branchesIn(from, to).next().value || depot && depot.start <= to && depot.end >= from) plate('岔', 1.23);
        else if (station && Math.abs(x - station.x) <= block) plate('站', 1.23);
        else if (Math.abs(line.curvature(x + direction * 80, 'main', lane)) > .0008) plate('弯', 1.23);
      }
    }
  }
  if (!posts.length) return;
  const root = new Group();
  root.name = 'rail-signals';
  root.position.x = start;
  const instances = (mesh: Mesh, transforms: Matrix4[]) => {
    const batch = new InstancedMesh(mesh.geometry, mesh.material, transforms.length);
    batch.name = mesh.name;
    transforms.forEach((m, i) => batch.setMatrixAt(i, m));
    root.add(batch);
  };
  for (const part of signalMast()) instances(part, posts);
  if (brackets.length) {
    const bracket = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x637681, metalness: .48, roughness: .54 }));
    bracket.name = 'rail-station-brackets';
    instances(bracket, brackets);
  }
  for (const [label, positions] of plates) {
    const limit = label === speed, distance = label.endsWith(' km');
    const board = distance ? sign(label, 3.7, .74, '#11465b', '#f1fffa')
      : sign(label, .49, .49, limit ? '#e5f2ee' : '#ffc43b', '#0d2530');
    if (!board) continue;
    board.name = distance ? 'rail-station-distance' : limit ? 'rail-line-speed' : 'rail-line-warning';
    instances(board, positions);
  }
  const lenses = new InstancedMesh(new CircleGeometry(.132, 16),
    new MeshBasicMaterial({ toneMapped: false }), faces.length * 3);
  lenses.name = 'rail-signal-lenses';
  faces.forEach(({ direction }, index) => {
    const base = posts[Math.floor(index / 2)];
    for (let i = 0; i < 3; i++) {
      const matrix = new Matrix4().makeRotationY(direction < 0 ? Math.PI : 0).setPosition(0, 2.46 + .4 * i, direction * .17);
      lenses.setMatrixAt(index * 3 + i, matrix.premultiply(base));
      lenses.setColorAt(index * 3 + i, dark);
    }
  });
  root.add(lenses);
  return { root, update(player: MetroPhysics, npcs: readonly MetroPhysics[]) {
    let dirty = false;
    for (const [index, face] of faces.entries()) {
      let aspect = occupancy(face, player);
      for (const train of npcs) {
        if (aspect === 2) break;
        aspect = Math.max(aspect, occupancy(face, train));
      }
      if (aspect === face.aspect) continue;
      if (face.aspect >= 0) lenses.setColorAt(index * 3 + face.aspect, dark);
      lenses.setColorAt(index * 3 + aspect, colors[aspect]);
      face.aspect = aspect;
      dirty = true;
    }
    if (dirty) lenses.instanceColor!.needsUpdate = true;
  } };
}

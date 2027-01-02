import { BoxGeometry, CircleGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';
import { translate, type Language } from '../i18n/Localization';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import { batchMeshes } from '../aviation/model-utils.js';
import { stationPlazaModel } from './StationPlazaModel';
import type { PlatformGuide } from './StationSigns';
import { bendPlatformMeshes } from './MetroStationKit';
import { GATE_LANES, GATE_OPEN, liftDestination, liftDirections, liftDoorSide, liftLevels, type StationTransit } from './StationTransit';
import { PLATFORM_HEADROOM, type MetroLine, type MetroStation } from './MetroLine';

type Departures = { departure: string; standing: string; next: string };
type Sign = (label: string, width: number, height: number, background?: string, guide?: PlatformGuide) => Mesh | undefined;

export function stationHall(parent: Group, line: MetroLine, station: MetroStation, sign: Sign, trainLength: number) {
  const animate: ((state?: StationTransit) => void)[] = [];
  const hall = new Group(), structure = new Group(), plan = line.hallPlan(station);
  const terminal = line.geometry.stationStyle === 'terminal', { left, right, openings, securityZ, gateZ } = plan;
  const span = right - left, center = (left + right) / 2;
  const { lobby, level, floor, street, eaves, roofBase, design } = plan;
  const { waiting, platform, lobby: lobbyFloor } = plan.floors;
  const bend = line.platformBend(station);
  const lanes = plan.platforms.map(p => line.platformNumber(p.lane)).join(' / ');
  hall.name = 'rail-hall-' + line.geometry.stationStyle;
  const details = new Group();
  details.name = 'rail-hall-details';
  hall.add(details);
  const metal = (color: number, roughness = .55) => new MeshStandardMaterial({ color, roughness, metalness: .25,
    emissive: color, emissiveIntensity: .12 });
  const frame = metal(0x263b49), silver = metal(0x9daeb5), stone = metal(0xc5cbd0, .85);
  const trim = metal(terminal ? 0xb37939 : design.color), dark = metal(0x283237), wood = metal(0xa56940);
  const foliage = metal(0x497c54, .96);
  wood.emissiveIntensity = .32;
  const glass = new MeshStandardMaterial({ color: 0x90c1ce, transparent: true, opacity: .32, depthWrite: false, roughness: .2 });
  const light = new MeshBasicMaterial({ color: terminal ? 0xffeccb : 0xddfaff });
  const mint = new MeshBasicMaterial({ color: 0x36efbe }), yellow = new MeshBasicMaterial({ color: 0xf5bc41 });
  let shapes: Map<string, BoxGeometry> | undefined = new Map();
  const box = (material: Material, x: number, y: number, z: number, w: number, h: number, d: number, name?: string) => {
    const key = name ? undefined : `${w}/${h}/${d}`;
    let geometry = key && shapes?.get(key);
    if (!geometry) {
      geometry = new BoxGeometry(w, h, d, bend ? Math.ceil(w / 4) : 1);
      if (key) shapes?.set(key, geometry);
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (name) {
      mesh.name = name;
      if (bend) {
        mesh.position.set(x, y, z + bend(x));
        mesh.rotation.y = -Math.atan(bend(x + .5) - bend(x - .5));
      }
      hall.add(mesh);
    } else structure.add(mesh);
    return mesh;
  };
  const signAngle = (x: number, angle: number) => !bend || Math.abs(angle) === Math.PI / 2
    ? angle : angle - Math.atan(bend(x + .5) - bend(x - .5));
  const label = (text: string, x: number, y: number, z: number, width: number, angle = 0, bg = '#173947', height = width / 5,
    guide?: PlatformGuide) => {
    const board = sign(text, width, height, bg, guide);
    if (!board) return;
    board.name = 'rail-wayfinding';
    board.position.set(x, y, z + (bend?.(x) ?? 0));
    board.rotation.y = signAngle(x, angle);
    details.add(board);
  };
  const clock = sign('', 4.9, .92), timetable = sign('', 4.6, 1.56);
  const texture = (clock?.material as MeshBasicMaterial | undefined)?.map;
  const context = (texture?.image as HTMLCanvasElement | undefined)?.getContext('2d');
  const panel = (timetable?.material as MeshBasicMaterial | undefined)?.map;
  const canvas = panel?.image as HTMLCanvasElement | undefined;
  if (canvas) { canvas.width = 768; canvas.height = 260; }
  const screen = canvas?.getContext('2d');
  let previous = '', lastRows = '', timetableInfo: Departures | undefined;
  const display = (time: string, seconds: number, info = timetableInfo) => {
    if (!texture || !context) return;
    const language = typeof document === 'undefined' ? 'zh-CN' : document.documentElement.lang as Language;
    const stamp = time + '/' + seconds + language;
    if (stamp === previous && info === timetableInfo) return;
    timetableInfo = info;
    const digits = (n: number) => String(n).padStart(2, '0');
    const waiting = translate('候车', language) + ' ' + digits(Math.floor(seconds / 60)) + ':' + digits(seconds % 60);
    if (previous !== stamp) {
      previous = stamp;
      context.fillStyle = '#091d28';
      context.fillRect(0, 0, 384, 72);
      context.font = 'bold 47px monospace';
      context.fillStyle = '#faffff';
      context.fillText(time, 81, 37, 143);
      context.fillStyle = '#ffc768';
      context.font = 'bold 30px sans-serif';
      context.fillText(waiting, 271, 37, 200);
      texture.needsUpdate = true;
    }
    if (!panel || !screen || !info) return;
    const rows = stamp + '/' + info.departure + '/' + info.standing + '/' + info.next;
    if (rows === lastRows) return;
    lastRows = rows;
    screen.textBaseline = 'middle';
    const line = (y: number, left: string, right: string, ink: string, fill: string) => {
      screen.fillStyle = fill;
      screen.fillRect(0, y, 768, 65);
      screen.font = '600 39px sans-serif';
      screen.textAlign = 'left';
      screen.fillStyle = '#e5f3f5';
      screen.fillText(translate(left, language), 23, y + 34, 336);
      screen.textAlign = 'right';
      screen.fillStyle = ink;
      screen.fillText(right, 745, y + 34, 370);
    };
    line(0, time, waiting, '#d7fffa', '#096663');
    line(65, '本次发车', info.departure || '—', '#69f9cd', '#0b1d27');
    line(130, '对向发车', info.standing || '—', '#69f9cd', '#142c37');
    line(195, '下一班到站', info.next || translate('暂无班次', language), '#ffcd70', '#0b1d27');
    panel.needsUpdate = true;
  };
  const compact = line.platformLength(station, trainLength) < 76;
  const mount = (source: Mesh, x: number, y: number, z: number, width: number, angle: number) => {
    const face = source.clone();
    face.name = source === clock ? 'station-clock' : 'station-departures';
    face.scale.setScalar(width / (source === clock ? 4.9 : 4.6));
    face.position.set(x, y, z + (bend?.(x) ?? 0));
    face.rotation.y = signAngle(x, angle);
    details.add(face);
  };
  if (clock && timetable) {
    mount(clock, 0, lobby + 3.18, gateZ - .115, 4.98, Math.PI);
    for (const side of [-1, 1]) {
      box(frame, side * 6, level + 3.25, left + 9.8, 4.8, 1.72, .15);
      mount(timetable, side * 6, level + 3.25, left + 9.89, 4.6, 0);
      const x = side * 12;
      box(frame, x, street + 2.8, left - 1.14, 3.5, 1.24, .18);
      for (const dx of [-1.22, 1.22]) box(silver, x + dx, street + 3.5, left - 1.14, .07, .24, .07);
      mount(timetable, x, street + 2.8, left - 1.25, 3.32, Math.PI);
    }
    if (!compact) for (const gap of openings) {
      const side = Math.sign(gap.start);
      box(frame, side * 35, floor + 3.1, gap.z, .16, 1.21, 3.34);
      for (const facing of [-1, 1]) mount(timetable, side * 35 + facing * .1, floor + 3.1, gap.z, 3.22, facing * Math.PI / 2);
      const top = plan.tunnel ? floor + PLATFORM_HEADROOM : level - .4, bottom = floor + 3.7;
      for (const dz of [-1.26, 1.26]) box(silver, side * 35, (top + bottom) / 2, gap.z + dz, .055, top - bottom, .055);
    }
  }
  const slope = (material: Material, x1: number, x2: number, y1: number, y2: number, z: number, h: number, d: number) => {
    box(material, (x1 + x2) / 2, (y1 + y2) / 2, z, Math.hypot(x2 - x1, y2 - y1), h, d)
      .rotation.z = Math.atan((y2 - y1) / (x2 - x1));
  };
  const treadCount = (a: number, b: number) => Math.ceil(Math.abs(a - b) / .16);
  let exitSteps = 0;
  for (const exit of plan.exits) for (const f of exit.flights) exitSteps += treadCount(f.top, f.bottom);
  const stairBatch = (name: string, material: Material) => {
    if (!exitSteps) return;
    const mesh = new InstancedMesh(new BoxGeometry(), material, exitSteps);
    mesh.name = name;
    mesh.count = 0;
    mesh.receiveShadow = true;
    details.add(mesh);
    return mesh;
  };
  const steps = stairBatch('rail-exit-steps', stone), escalators = stairBatch('rail-exit-escalators', frame);
  const nosings = new InstancedMesh(new BoxGeometry(), yellow, openings.length * 2 * treadCount(floor, level));
  nosings.name = 'rail-escalator-edges';
  nosings.count = 0;
  details.add(nosings);
  const flight = (x1: number, x2: number, y1: number, y2: number, z: number, width: number, powered: boolean, kind = 'platform') => {
    const count = treadCount(y1, y2), step = (x2 - x1) / count, height = (y2 - y1) / count;
    const treads = kind === 'exit' ? powered ? escalators! : steps!
      : new InstancedMesh(new BoxGeometry(), powered ? frame : stone, count);
    if (kind !== 'exit') {
      treads.name = kind === 'bridge' ? 'rail-footbridge-steps' : kind === 'transfer' ? powered ? 'rail-lobby-escalator' : 'rail-lobby-stairs' : powered ? 'rail-escalator' : 'rail-stairs';
      treads.count = 0;
      treads.receiveShadow = true;
      details.add(treads);
    }
    const depth = Math.abs(step) + .015, rise = Math.abs(height) + .025;
    const transform = new Matrix4(), scale = new Matrix4().makeScale(depth, rise, width - .16);
    const edgeStrip = powered && kind === 'platform' ? new Matrix4()
      .makeScale(.033 / depth, .018 / rise, (width - .19) / (width - .16))
      .setPosition(Math.sign(step) * (.02 / depth - .5), .51, 0) : undefined;
    const dir = Math.sign(step);
    const apron = x1 < 0 ? Math.min(.62, plan.shafts[0].start - x1 - .05) : .62;
    const nose = x1 - dir * (apron - .16);
    for (let i = 0; i < count; i++) {
      const x = x1 + (i + .5) * step;
      transform.copy(scale);
      // The stair stringers follow z(x). Rotating each tread would stagger its two ends.
      if (bend) transform.elements[2] = bend(x + depth / 2) - bend(x - depth / 2);
      transform.setPosition(x, y1 + (i + .5) * height - Math.abs(height) / 2, z + (bend?.(x) ?? 0));
      treads.setMatrixAt(treads.count++, transform);
      if (edgeStrip) nosings.setMatrixAt(nosings.count++, transform.multiply(edgeStrip));
    }
    slope(silver, x1, x2, y1 - .23, y2 - .23, z, .32, width);
    for (const edge of [z - width / 2 + .055, z + width / 2 - .055]) {
      slope(powered ? glass : silver, x1, x2, y1 + .48, y2 + .48, edge, .98, .075);
      slope(dark, x1, x2, y1 + 1, y2 + 1, edge, .095, .12);
      if (powered) slope(light, x1, x2, y1 + .15, y2 + .15, edge, .042, .092);
      if (edgeStrip) {
        slope(silver, x1, x2, y1 + .08, y2 + .08, edge, .16, .12);
        box(glass, (x1 + nose) / 2, y1 + .52, edge, apron - .16, .95, .075);
        box(dark, (x1 + nose) / 2, y1 + 1, edge, apron - .16, .095, .12);
        box(frame, nose, y1 + .59, edge, .15, .8, .14);
        box(mint, nose - dir * .08, y1 + .84, edge, .02, .112, .095);
        box(silver, x1 - dir * apron / 2, y1 + .105, edge, apron, .21, .15);
      }
    }
    if (edgeStrip) {
      box(silver, x1 - dir * apron / 2, y1 + .016, z, apron, .025, width - .16);
      box(yellow, x1 - dir * .052, y1 + .031, z, .098, .01, width - .17);
      if (apron > .45) for (const edge of [-1, 1])
        box(mint, x1 - dir * .34, y1 + .034, z + edge * .083, .23, .008, .041).rotation.y = dir * edge * .7;
    }
    box(yellow, x2 + Math.sign(x2 - x1) * .21, y2 + .039, z, .3, .017, width);
  };

  const joint = metal(0x899399, .88);
  for (const { x, z } of plan.columns) {
    const base = floor - 1.69;
    box(stone, x, (base + eaves) / 2, z, .76, eaves - base, .76);
    for (const [bottom, top] of [[base, plan.tunnel ? line.stationBore(station, station.x, trainLength).crown : level - .4],
      [level, lobby - .4], [lobby, eaves]]) {
      box(frame, x, bottom + .23, z, .94, .46, .94);
      box(trim, x, bottom + 1.34, z, .79, .19, .79);
      box(silver, x, top - .38, z, 1.06, .25, 1.06);
      box(stone, x, top - .13, z, 1.72, .26, 1.72);
      box(light, x, top - .52, z, 1.04, .035, 1.04);
    }
  }
  line.hallSlabs(station, 39, left, right, (a, b, l, r) => {
    box(stone, (a + b) / 2, level - .19, (l + r) / 2, b - a, .43, r - l);
    for (let x = Math.ceil(a / 2) * 2; x < b; x += 2)
      box(joint, x, level + .024, (l + r) / 2, .022, .009, r - l);
    for (let z = Math.ceil((l - left) / 2) * 2 + left; z < r; z += 2)
      box(joint, (a + b) / 2, level + .024, z, b - a, .008, .022);
  });
  const hasEscalator = (end: number) => line.trackCount >= 6 || trainLength > 200 || end < 0;
  const wayOut = '↑  ' + waiting + '  候车厅 · ' + lobbyFloor + '  出口';
  for (const [index, gap] of openings.entries()) {
    const number = Math.floor(index / 2) + 1;
    const powered = hasEscalator(gap.start);
    const signX = Math.sign(gap.end), x1 = signX > 0 ? gap.start : gap.end, x2 = signX > 0 ? gap.end : gap.start;
    const mid = (x1 + x2) / 2, run = gap.end - gap.start;
    const split = powered && signX > 0;
    if (!powered || split) flight(x1, x2, floor, level, gap.z + (split ? .98 : 0), split ? 1.18 : 3.1, false);
    if (powered) for (const side of [-1, 1]) {
      const dz = split ? -.58 + side * .49 : side * .78;
      flight(x1, x2, floor, level, gap.z + dz, split ? .96 : 1.54, true);
    }
    for (const side of [-1, 1]) {
      const z = gap.z + side * gap.halfWidth;
      box(glass, mid, level + .54, z, run, 1.01, .059);
      box(frame, mid, level + 1.08, z, run, .085, .095);
      for (let i = Math.abs(x1); i <= Math.abs(x2); i += 3) box(silver, i * signX, level + .56, z, .07, 1.06, .08);
    }
    box(glass, x1, level + .54, gap.z, .075, 1.03, 3.2);
    box(frame, x1, level + 1.08, gap.z, .09, .085, 3.24);
    const marker = x1 + signX * 1.65;
    box(frame, marker, floor + 3.32, gap.z, .13, .72, 3.14);
    box(light, marker, floor + 2.94, gap.z, .14, .032, 2.78);
    for (const edge of [-1.46, 1.46])
      box(silver, marker, (floor + 3.65 + level) / 2, gap.z + edge, .052, level - floor - 3.65, .052);
    label(wayOut, marker - signX * .08, floor + 3.32, gap.z, 3.04, -signX * Math.PI / 2, '#10644e', .61, powered ? '扶梯' : '楼梯');
    box(trim, x2, level + 2.9, gap.z, .1, .78, 3.67);
    const post = lobby - level - 3.26;
    for (const side of [-1, 1]) box(silver, x2, lobby - post / 2, gap.z + side * 1.42, .045, post, .045);
    label('↓  ' + platform + '  ' + number + ' 号站台入口', x2 + signX * .06, level + 2.9, gap.z, 3.6, signX * Math.PI / 2);
  }

  const tile = metal(0x9ca9ad, .46);
  const ceilingLights = new TunnelLightStrip(-39, 39);
  for (let x = -35; x <= 35; x += 7) ceilingLights.lamp(x);
  ceilingLights.bind([tile], 0, terminal);
  line.hallSlabs(station, 39, left, right, (a, b, l, r) => {
    box(tile, (a + b) / 2, lobby - .19, (l + r) / 2, b - a, .4, r - l);
    for (let x = Math.ceil(a / 2) * 2; x < b; x += 2)
      box(joint, x, lobby + .012, (l + r) / 2, .019, .008, r - l);
    for (let z = Math.ceil((l - left) / 2) * 2 + left; z < r; z += 2)
      box(joint, (a + b) / 2, lobby + .012, z, b - a, .008, .019);
  }, true);
  for (const { from, to, z, halfWidth } of plan.transfers) {
    const side = Math.sign(to);
    flight(from, to, level, lobby, z - .84, 1.94, false, 'transfer');
    flight(from, to, level, lobby, z + .97, 1.64, true, 'transfer');
    for (const edge of [-halfWidth, halfWidth]) {
      box(glass, side * 17, lobby + .55, z + edge, 14, 1.08, .08);
      box(frame, side * 17, lobby + 1.09, z + edge, 14, .085, .12);
      box(light, side * 17, lobby - .49, z + edge, 14, .06, .13);
    }
    box(glass, from, lobby + .55, z, .1, 1.08, 3.7);
    box(frame, from, lobby + 1.09, z, .12, .09, 3.7);
    for (const [x, y] of [[from, level], [to, lobby]]) {
      box(frame, x + Math.sign(x === from ? side : -side) * .1, y + 3.04, z, .16, .86, 3.91);
      const top = x === from ? lobby - .38 : eaves;
      for (const dz of [-1.52, 1.52]) box(frame, x, (top + y + 3.45) / 2, z + dz, .055, top - y - 3.4, .055);
    }
    label(`↑  ${lobbyFloor}  进出站大厅`, from, level + 3.04, z, 3.7, -side * Math.PI / 2, '#10644e');
    label('↓  ' + waiting + '  候车厅', to, lobby + 3.04, z, 3.7, side * Math.PI / 2);
    for (const across of [left + 6, right - 4.5]) {
      box(frame, side * 19, lobby - .5, across, 36, .18, .46);
      box(light, side * 19, lobby - .61, across, 35, .065, .32);
    }
  }

  const brushed = metal(0xb7c9d2, .34), mirror = metal(0x356173, .23);
  brushed.emissiveIntensity = .3;
  mirror.emissiveIntensity = .45;
  const moving = (x: number, y: number, z: number) => {
    const group = new Group();
    group.position.set(x, y, z + (bend?.(x) ?? 0));
    group.rotation.y = -Math.atan((bend?.(x + .5) ?? 0) - (bend?.(x - .5) ?? 0));
    details.add(group);
    return group;
  };
  for (const [index, lift] of plan.lifts.entries()) {
    const { x, z, top, bottom } = lift;
    const low = Math.min(top, bottom), high = Math.max(top, bottom), side = liftDoorSide(lift, low);
    const height = high - low + 3.08, mid = low + height / 2;
    const levels = liftLevels(lift);
    const through = levels.some(y => liftDoorSide(lift, y) !== side);
    for (const edge of [-1, 1]) {
      box(glass, x + edge * 1.02, mid, z, .055, height, 2.02, 'rail-lift');
      for (const dz of [-.97, .97]) box(frame, x + edge, mid, z + dz, .1, height, .1);
      box(silver, x + edge * .95, mid, z, .06, height, .08);
      let ceiling = high + 3.08;
      for (const y of levels) {
        if (liftDoorSide(lift, y) !== edge) continue;
        const h = ceiling - y - 2.78;
        box(glass, x, ceiling - h / 2, z + edge, 1.96, h, .055);
        ceiling = y;
      }
      if (ceiling > low) box(glass, x, (low + ceiling) / 2, z + edge, 1.96, ceiling - low, .055);
    }
    box(trim, x, high + 3, z, 2.16, .19, 2.14);
    const cab = moving(x, top, z);
    cab.name = 'station-cab-' + index;
    const part = (material: Material, dx: number, y: number, dz: number, w: number, h: number, d: number) => {
      const mesh = new Mesh(new BoxGeometry(w, h, d), material);
      mesh.position.set(dx, y, side * dz);
      cab.add(mesh);
    };
    part(frame, 0, -.065, 0, 1.92, .15, 1.86);
    part(stone, 0, .018, 0, 1.85, .022, 1.8);
    part(silver, 0, 2.36, 0, 1.92, .13, 1.88);
    part(frame, 0, 2.28, 0, 1.62, .04, 1.42);
    for (const edge of [-1, 1]) {
      part(light, edge * .62, 2.25, 0, .13, .036, 1.28);
      part(frame, 0, .031, edge * .74, 1.58, .008, .035);
    }
    if (!through) {
      part(lift.kind === 'parking' ? brushed : glass, 0, 1.17, -.84, 1.82, 2.29, .05);
      part(silver, 0, .95, -.76, 1.75, .052, .07);
    }
    for (const edge of [-1, 1]) {
      part(silver, edge * .86, 1.15, 0, .07, 2.28, 1.76);
      part(frame, edge * .819, .14, 0, .022, .2, 1.73);
      for (const d of [-1, 1]) {
        part(brushed, edge * .816, 1.15, d * .72, .024, 2.2, .055);
        part(frame, edge * .78, .96, d * .65, .09, .09, .08);
      }
      part(wood, edge * .8, .96, 0, .07, .065, 1.68);
    }
    const panelHeight = .134 * levels.length + .17;
    part(brushed, .812, 1.71, 0, .055, panelHeight + .05, .64);
    part(frame, .78, 1.71, 0, .032, panelHeight, .59);
    part(light, .759, 1.71 + panelHeight / 2 - .043, 0, .013, .013, .48);
    for (let i = -4; i <= 4; i++) part(dark, .759, 1.76 - panelHeight / 2, i * .041, .014, .038, .012);
    batchMeshes(cab);
    for (const face of through ? [-1, 1] : [side]) for (const edge of [-1, 1]) {
      const leaf = new Mesh(new BoxGeometry(.41, 2.25, .035), brushed);
      const outer = new Mesh(leaf.geometry, brushed);
      leaf.position.set(edge * .21, 1.15, face * .84);
      outer.position.set(edge * .62, 1.15, face * .89);
      cab.add(leaf, outer);
      animate.push(state => {
        const car = state?.cars[index];
        const open = car && liftDoorSide(lift, car.y) === face ? car.open : 0;
        leaf.position.x = edge * (.21 + .6 * open);
        outer.position.x = edge * (.62 + .19 * open);
      });
    }
    const lens = new CircleGeometry(.023, 12).rotateY(-Math.PI / 2);
    for (const [i, to] of levels.entries()) {
      const key = new Mesh(new BoxGeometry(.034, .116, .49), brushed);
      key.name = 'station-lift-button';
      key.userData = { index, to };
      key.position.set(.751, 1.71 + ((levels.length - 1) / 2 - i) * .134, 0);
      cab.add(key);
      const lamp: Mesh = new Mesh(lens, dark);
      lamp.name = 'station-lift-key-light';
      lamp.position.set(-.019, 0, .193);
      key.add(lamp);
      const caption = sign(liftDestination(lift, to), .385, .098, '#123444');
      if (caption) {
        caption.position.set(-.019, 0, -.042);
        caption.rotation.y = -Math.PI / 2;
        key.add(caption);
      }
      animate.push(state => {
        const status = state?.liftLight(index, to) ?? (to === top ? 'here' : 'off');
        lamp.material = status === 'here' ? mint : status === 'requested' ? yellow : dark;
        key.position.x = status === 'requested' ? .76 : .751;
      });
    }
    animate.push(state => { cab.position.y = (state?.cars[index].y ?? top); });
    for (const y of levels) {
      const side = liftDoorSide(lift, y);
      const door = moving(x, y, z + side);
      door.name = 'station-lift-doors';
      const directions = liftDirections(levels, y);
      const target = liftDestination(lift, y) + '  ·  ' + directions.map(d => d > 0 ? '↑' : '↓').join(' ');
      for (const d of [-1, 1]) {
        box(silver, x + d * .88, y + 1.15, z + side, .27, 2.32, .15);
        box(frame, x + d * .739, y + 1.14, z + side * 1.066, .025, 2.29, .046);
        box(frame, x + d * .89, y + .14, z + side * 1.08, .256, .25, .038);
        box(light, x + d * .982, y + 1.96, z + side * 1.082, .022, .49, .027);
        const leaf = new Mesh(new BoxGeometry(.36, 2.24, .046), brushed);
        const outer = new Mesh(leaf.geometry, brushed);
        leaf.position.set(d * .18, 1.14, 0);
        outer.position.set(d * .54, 1.14, -side * .055);
        const panel = new Mesh(new BoxGeometry(.275, .85, .052), frame);
        panel.position.y = .34;
        const window = new Mesh(new BoxGeometry(.235, .8, .056), mirror);
        const band = new Mesh(new BoxGeometry(.36, .058, .05), trim);
        band.position.y = -.24;
        panel.add(window);
        leaf.add(panel, band);
        outer.add(band.clone());
        door.add(leaf, outer);
        animate.push(state => {
          const car = state?.cars[index];
          const open = car && Math.abs(car.y - y) < .01 ? car.open : 0;
          leaf.position.x = d * (.18 + .63 * open);
          outer.position.x = d * (.54 + .27 * open);
        });
      }
      box(frame, x, y + 2.54, z + side, 2.08, .51, .2);
      label(target, x, y + 2.54, z + side * 1.11, 2, side > 0 ? 0 : Math.PI);
      if (lift.kind === 'platform' && y === bottom) {
        box(frame, x, y + 3.02, z + side, 2.08, .45, .2);
        label('↑  ' + lobbyFloor + '  ·  出口', x, y + 3.02, z + side * 1.11, 2, side > 0 ? 0 : Math.PI, '#10644e');
      }
      box(light, x, y + 2.26, z + side * 1.08, 1.46, .035, .06);
      box(dark, x + .87, y + 1.22, z + side * 1.09, .285, .75, .065);
      for (const [i, direction] of directions.entries()) {
        const h = directions.length === 1 ? 1.22 : 1.39 - i * .34;
        const key = new Mesh(new BoxGeometry(.22, .23, .052), mint);
        key.name = 'station-lift-button';
        key.userData = { index, from: y, direction };
        key.position.set(.87, h, side * .15);
        door.add(key);
        label(direction > 0 ? '↑' : '↓', x + .87, y + h, z + side * 1.182, .19, side > 0 ? 0 : Math.PI, '#173947', .19);
        animate.push(state => {
          const down = state?.buttonPressed(index, y, direction);
          key.material = down ? yellow : mint;
          key.position.z = side * (down ? .13 : .15);
        });
      }
      const indicator = new Mesh(new BoxGeometry(.18, .056, .04), mint);
      indicator.position.set(.87, 1.68, side * .11);
      door.add(indicator);
      animate.push(state => {
        const status = state?.liftLight(index, y) ?? (y === top ? 'here' : 'off');
        indicator.visible = status !== 'off';
        indicator.material = status === 'here' ? mint : yellow;
      });
      box(silver, x, y + .028, z + side * 1.08, 1.61, .043, .18);
      for (const dz of [1.035, 1.105]) box(frame, x, y + .051, z + side * dz, 1.56, .006, .016);
      for (let j = -3; j <= 3; j++) box(yellow, x + j * .18, y + .048, z + side * 1.52, .083, .024, .32);
    }
  }
  for (const lift of plan.platformLifts) {
    const approach = lift.z + lift.side * 1.83;
    for (const end of [-1, 1]) {
      const along = end * Math.min(6.1, openings[1].start - .22);
      const upper = plan.tunnel ? floor + PLATFORM_HEADROOM : level - .38;
      for (const dz of [-.85, .85])
        box(silver, along, (upper + floor + 3.48) / 2, approach + dz, .045, upper - floor - 3.48, .045);
      box(frame, along, floor + 3.02, approach, .13, .96, 2.62);
      box(mint, along, floor + 2.55, approach, .14, .032, 2.54);
      label('↑  电梯  ·  ' + lobbyFloor + '  出口', along + end * .078, floor + 3.02, approach, 2.48,
        end * Math.PI / 2, '#0f624d', .81, '电梯');
      if (compact && timetable) mount(timetable, along - end * .078, floor + 3.02, approach, 2.48, -end * Math.PI / 2);
      else label(wayOut, along - end * .078, floor + 3.02, approach, 2.48,
        -end * Math.PI / 2, '#10644e', .81, hasEscalator(end) ? '扶梯' : '楼梯');
      const a = lift.x + end * .59, landing = end * (openings[1].start - .97);
      if (end * (landing - a) < .15) continue;
      for (const dz of [-.078, 0, .078])
        box(yellow, (a + landing) / 2, floor + .018, approach + dz, Math.abs(a - landing), .014, .038);
      for (let i = -4; i <= 4; i++)
        box(yellow, landing, floor + .023, approach + i * .12, .29, .017, .057);
    }
    const at = lift.z + lift.side * 2.65;
    for (const y of [level, lobby]) {
      box(frame, lift.x, y + 3.24, at, 3.22, .72, .12);
      for (const end of [-1, 1]) {
        const top = (y === lobby ? eaves : lobby) - .38;
        box(silver, lift.x + end * 1.25, (y + 3.24 + top) / 2, at, .04, top - y - 3.24, .04);
        label(`电梯  ${platform} · ${waiting} · ${lobbyFloor}`, lift.x, y + 3.24, at + end * .071, 3.1, end === 1 ? 0 : Math.PI);
      }
    }
    const target = lift.z + lift.side * 2.3;
    box(yellow, 0, lobby + .045, (gateZ + target) / 2, .14, .02, target - gateZ);
    for (const y of [level, lobby]) box(yellow, lift.x / 2, y + .045, target, -lift.x, .02, .14);
  }
  for (let i = 0; i < 4; i++) {
    const x = 16.2 + i * 1.2, z = left + 1.15;
    box(trim, x, lobby + 1.04, z, 1.12, 2.02, .87);
    box(frame, x, lobby + 1.41, z + .45, .92, .66, .075);
    box(light, x, lobby + 1.49, z + .49, .72, .35, .02);
    box(dark, x, lobby + .84, z + .52, .68, .084, .26);
  }
  label('自助售票', 18, lobby + 2.68, left + 1.63, 3.2);
  box(frame, -18, lobby + 1.65, left + 1.15, 9.4, 3.24, 2, 'rail-ticket-office');
  label('售票处  Tickets', -18, lobby + 2.72, left + 2.19, 4.4);
  for (const side of [-1, 1]) {
    const x = -18 + side * 2;
    box(glass, x, lobby + 1.61, left + 2.18, 3.75, 1.12, .06);
    box(wood, x, lobby + 1.01, left + 2.4, 3.92, .12, .57);
    box(light, x, lobby + 2.15, left + 2.22, 3.69, .048, .03);
  }
  const wc = plan.restroom;
  box(trim, wc.x, level + 3.5, wc.z, wc.w, .2, wc.d, 'rail-restroom');
  for (const wall of plan.partitions) {
    box(stone, wall.x, level + 1.7, wall.z, wall.w, 3.4, wall.d);
  }
  label('卫生间  WC', wc.x, level + 2.8, left + 6.4, 4);
  for (let i = -4; i <= 4; i++) {
    const x = wc.x + i * 1.95;
    box(trim, x, level + 1.2, left + 3.72, 1.8, 2.3, .06);
    box(silver, x + .7, level + 1.08, left + 3.78, .08, .35, .08);
    box(mint, x + .7, level + 1.38, left + 3.78, .08, .1, .08);
    box(light, x, level + 3.39, left + 5.2, 1.65, .025, .09);
  }
  for (const side of [-1, 1]) label(side < 0 ? '女  Women' : '男  Men', wc.x + side * 5, level + 2.86, left + 6.43, 2.32);
  label('旅客服务 · 休息厅', -33.9, level + 2.72, left + 4.98, 4.4);
  for (const x of [-36, -31.8]) {
    box(glass, x, level + 1.6, left + 4.99, 3.75, 1.05, .06);
    box(wood, x, level + 1.05, left + 5.11, 3.8, .12, .42);
    box(light, x, level + 2.18, left + 5, 3.7, .05, .06);
  }
  for (const seat of plan.benches) {
    const { x, z, w } = seat;
    box(wood, x, level + .46, z, w, .12, .64, 'rail-lounge-seat');
    box(wood, x, level + .84, z - .32, w, .66, .08);
    for (let i = -3; i <= 3; i++) {
      box(frame, x + i * .8, level + .31, z, .065, .54, .58);
      box(silver, x + i * .8, level + .7, z, .06, .08, .6);
    }
  }
  const shop = plan.kiosk, counter = shop.z - shop.d / 2;
  box(wood, shop.x, level + .51, shop.z, shop.w, 1, shop.d, 'rail-kiosk');
  box(dark, shop.x, level + 1.04, shop.z, shop.w + .12, .09, shop.d + .14);
  box(frame, shop.x, level + .105, counter - .022, shop.w, .18, .07);
  for (let i = -14; i <= 14; i++) box(dark, shop.x + i * .215, level + .58, counter - .009, .021, .77, .026);
  box(mint, shop.x, level + .952, counter - .046, shop.w - .14, .035, .045);
  box(frame, shop.x, level + 1.88, shop.z + 1.29, shop.w, 1.64, .18);
  box(trim, shop.x, level + 2.96, shop.z, shop.w + .18, .64, shop.d + .15);
  label('便利店  ·  MARKET', shop.x, level + 2.96, counter - .09, 2.86, Math.PI);
  box(light, shop.x, level + 2.6, counter + .26, shop.w, .045, .12);
  for (const dx of [-3.1, 3.1]) box(silver, shop.x + dx, level + 1.83, shop.z, .16, 1.62, shop.d);
  for (let row = 0; row < 3; row++) {
    const y = level + 1.23 + row * .45;
    box(silver, shop.x, y, shop.z + .86, 5.98, .05, .6);
    box(light, shop.x, y - .021, shop.z + .55, 5.91, .017, .024);
    for (let i = 0; i < 16; i++) {
      const h = .2 + (row + i) % 3 * .053;
      const x = shop.x - 2.72 + i * .36;
      box([trim, yellow, stone, wood][(row * 3 + i) % 4], x, y + h / 2 + .03, shop.z + .72, .24, h, .23);
      box(i % 3 ? stone : trim, x, y + .11, shop.z + .6, .183, .058, .017);
    }
  }
  for (const x of [shop.x - 1.9, shop.x + 1.9]) {
    box(frame, x, level + 1.29, counter + .37, .52, .4, .14);
    box(mint, x, level + 1.33, counter + .29, .41, .18, .03);
  }
  for (const side of [-1, 1]) {
    const x = side * 5.29;
    box(glass, side * 30, (lobby + eaves) / 2, (right + securityZ) / 2, .12, eaves - lobby, right - securityZ);
    box(trim, side * 30, lobby + 1.3, (right + securityZ) / 2, .16, .15, right - securityZ);
    label(side > 0 ? '安检  →  进站' : '进站  ←  安检', side * 30.1, lobby + 2.48, (right + securityZ) / 2, 3.4, side * Math.PI / 2);
    box(silver, x, lobby + .48, securityZ, 1.38, .92, 4.1, 'rail-security');
    box(frame, x, lobby + 1.53, securityZ, 1.83, 1.15, 1.95);
    box(dark, x, lobby + 1.41, securityZ, 1.23, .86, 2.02);
    for (const end of [-1, 1]) {
      box(dark, x, lobby + .96, securityZ + end * 1.52, 1.16, .08, 1.08);
      for (let i = 0; i < 6; i++) box(frame, x + i * .19 - .48, lobby + 1.41, securityZ + end * 1.02, .024, .81, .023);
    }
    box(mint, x, lobby + 1.94, securityZ - 1, 1.43, .045, .025);
    for (const row of [securityZ, gateZ]) {
      const from = row === gateZ ? 4.41 : 6.18;
      const run = 30 - from;
      box(glass, side * (30 - run / 2), (lobby + eaves - .38) / 2, row, run, eaves - lobby - .38, .09);
      box(trim, side * (30 - run / 2), lobby + 1.5, row, run, .074, .1);
      box(frame, side * (30 - run / 2), lobby + 1.26, row, run, .074, .1);
      for (let d = from; d < 30; d += 3) box(silver, side * d, lobby + .64, row, .08, 1.27, .11);
    }
  }
  for (const [i, x] of GATE_LANES.entries()) {
    box(silver, x, lobby + 2.42, securityZ, 1.68, .18, .51);
    box(mint, x, lobby + 2.43, securityZ - .265, .72, .052, .026);
    box(yellow, x, lobby + .046, (securityZ + gateZ) / 2, .14, .02, gateZ - securityZ + 3.1);
    const leaves = moving(x, lobby + .72, gateZ);
    leaves.name = 'station-gate-' + i;
    for (const d of [-1, 1]) {
      const leaf = new Mesh(new BoxGeometry(.61, .71, .052), glass);
      leaf.position.x = d * .31;
      leaves.add(leaf);
      const strip = new Mesh(new BoxGeometry(.61, .075, .065), yellow);
      strip.position.y = .33;
      leaf.add(strip);
      animate.push(state => {
        const open = state?.gates[i] ?? 0;
        strip.material = open >= GATE_OPEN ? mint : yellow;
        leaf.scale.x = 1 - open * .96;
        leaf.position.x = d * (.31 + .3 * open);
      });
    }
  }
  for (let i = 0; i <= GATE_LANES.length; i++) {
    const x = GATE_LANES[0] - .84 + i * 1.68;
    box(trim, x, lobby + 1.22, securityZ, .14, 2.4, .51);
    box(silver, x, lobby + .56, gateZ, .42, 1.07, 1.95, i === 0 ? 'rail-gates' : undefined);
    box(frame, x, lobby + 1.14, gateZ, .46, .095, 1.99);
    for (const end of [-1, 1]) {
      box(mint, x, lobby + 1.196, gateZ + end * .68, .21, .025, .32);
      box(dark, x, lobby + .75, gateZ + end, .33, .4, .06);
      box(mint, x, lobby + .76, gateZ + end * 1.04, .19, .09, .025);
    }
  }
  for (const row of [securityZ, gateZ]) {
    box(frame, 0, lobby + 3.17, row, 5.3, 1.14, .2);
    for (const x of [-2, 2]) box(frame, x, (lobby + 3.74 + eaves - .38) / 2, row, .075, eaves - lobby - 4.12, .075);
    if (row === securityZ) label('安检  ·  检票口  ↑', 0, lobby + 3.17, row - .11, 4.96, Math.PI);
    else for (const side of [-1, 1]) {
      box(frame, side * 4.45, lobby + 3.17, row, 3.6, 1.14, .2);
      label('检票口  Gates', side * 4.45, lobby + 3.17, row - .11, 3.32, Math.PI);
    }
    label(`出站  ↑  ${lobbyFloor} 大厅`, 0, lobby + 3.17, row + .11, 4.96, 0, '#10644e');
  }
  stationPlazaModel(plan, structure, box, label, { stone, silver, frame, light, trim, yellow, dark, wood, foliage });
  for (const side of [-1, 1]) {
    const front = plan.exits[side < 0 ? 0 : 1], far = plan.exits[side < 0 ? 2 : 3];
    const run = front.z + 2.7 - plan.path;
    box(stone, side * 66, street - .32, plan.path + (run + 1.65) / 2, 4, .72, run - 1.65);
    const edge = front.z - (front.flights.length ? 1.35 : 0);
    box(yellow, side * 66, street + .049, (plan.path + edge) / 2, .21, .018, edge - plan.path);
    box(yellow, side * 65, street + .049, edge, 2.2, .018, .21);
    box(frame, side * 67.25, street + 1.36, front.z + 1.5, .13, 2.72, .13);
    box(trim, side * 67.25, street + 2.45, front.z, .14, .68, 3.26);
    label((side < 0 ? '→' : '←') + '  站前路  Road', side * 67.15, street + 2.45, front.z, 3.1, -side * Math.PI / 2, '#10644e');
    if (far) {
      const { crossing, bridge } = far, mid = (front.z + far.z) / 2, width = far.z - front.z;
      const y = street + .04 + bridge, dx = crossing * side;
      if (crossing > 70) {
        const run = crossing - 70, center = side * (68 + run / 2);
        for (const z of [front.z, far.z]) {
          if (bridge) {
            flight(side * 68, dx - side * 2, street + .04, y, z, 3.6, false, 'bridge');
            box(stone, dx, street + bridge / 2, z, 1.6, bridge, 1.8);
            box(trim, dx, y - .57, z, 3.78, .45, 2.8);
          } else {
            box(stone, center, y - .36, z, run, .72, 3.6);
            for (const edge of [-1.77, 1.77]) {
              box(glass, center, y + .6, z + edge, run, 1.2, .072);
              box(frame, center, y + 1.21, z + edge, run, .09, .11);
            }
            const start = z === front.z ? 66.1 : 67.6;
            box(yellow, side * (crossing + start) / 2, y + .009, z, crossing - start, .018, .21);
          }
        }
        if (!bridge && edge < front.z) box(yellow, side * 66, y + .009, (edge + front.z) / 2, .21, .018, front.z - edge);
        const depth = bridge ? .32 : .72;
        box(stone, dx, y - depth / 2, mid, 4, depth, width + 3.6);
        for (const edge of [-1, 1]) {
          const span = edge === side ? width + 3.6 : width - 3.6;
          box(glass, dx + edge * 1.95, y + .6, mid, .072, 1.2, span);
          box(frame, dx + edge * 1.95, y + 1.21, mid, .11, .09, span);
          box(light, dx + edge * 1.96, y + .16, mid, .08, .045, span);
          box(frame, dx, y + .59, mid + edge * (width / 2 + 1.78), 4, 1.18, .08);
        }
      } else {
        const start = front.z + 2.7, end = far.z - 2.7;
        box(stone, dx, y - .36, mid, 4, .72, end - start);
      }
      box(yellow, dx, y + (bridge ? .034 : .009), mid, .21, .018, width);
    }
    for (let dx = 10; dx < 68; dx += 13) {
      box(frame, dx * side, street + .53, plan.path - 1.45, .2, 1, .2);
      box(light, dx * side, street + .91, plan.path - 1.45, .22, .16, .22);
    }
  }
  const footing = plan.tunnel ? line.tunnelDepth * .14 : 0;
  for (const { side, z, code, flights } of plan.exits) {
    if (z > center) {
      box(stone, side * 66, street - .32 - footing / 2, z, 4, .72 + footing, 5.4);
      if (flights.length) {
        box(yellow, side * 65, street + .049, z - 1.35, 2, .018, .22);
        box(yellow, side * 66, street + .049, z - .675, .21, .018, 1.57);
      }
      const start = flights.length ? 66.105 : 64;
      box(yellow, side * (start + 67.6) / 2, street + .049, z, 67.6 - start, .018, .22);
      for (const edge of [-2.46, 2.46]) {
        box(frame, side * 67.5, street + .53, z + edge, .2, 1, .2);
        box(light, side * 67.5, street + .91, z + edge, .22, .16, .22);
      }
    }
    for (const [i, f] of flights.entries()) {
      const x = i % 2 ? 57.5 : 40.5;
      box(stone, side * x, f.top - .17, z, 3.02, .34, 5.52);
      box(yellow, side * x, f.top + .022, z, .18, .024, 4.98);
      for (const edge of [-2.7, 2.7]) {
        box(glass, side * x, f.top + .54, z + edge, 3, 1.06, .07);
        box(frame, side * x, f.top + 1.08, z + edge, 3, .09, .11);
      }
      if (!i) {
        for (const [end, y] of [[42, f.top], [56, street]]) {
          box(glass, side * end, y + .54, z + 1.36, .08, 1.06, 2.66);
          box(frame, side * end, y + 1.08, z + 1.36, .1, .09, 2.72);
        }
      } else {
        const edge = side * (i % 2 ? 59 : 39);
        box(glass, edge, f.top + .54, z, .08, 1.06, 5.4);
        box(frame, edge, f.top + 1.08, z, .12, .09, 5.43);
        box(light, side * x, f.top - .38, z, .23, .065, 4.78);
      }
      flight(f.from, f.to, f.top, f.bottom, f.z - .58, 1.51, false, 'exit');
      flight(f.from, f.to, f.top, f.bottom, f.z + .75, 1.15, true, 'exit');
    }
    if (!flights.length) {
      box(stone, side * 47.5, street - .17, z, 17.02, .36, 5.65);
      box(yellow, side * 47.5, street + .026, z, 17.02, .018, .22);
      for (const dz of [-2.76, 2.76]) {
        box(glass, side * 49, street + 1.57, z + dz, 20, 3.14, .08);
        box(trim, side * 49, street + 1.12, z + dz, 20, .09, .12);
      }
    }
    const height = plan.exitHigh - plan.exitLow;
    for (const dz of [-2.76, 2.76]) {
      box(frame, side * 49, plan.exitHigh + 3.32, z + dz, 20, .34, .34);
      if (flights.length) {
        box(glass, side * 49, plan.exitLow + 1.55, z + dz, 19.7, 3.1, .06);
        box(frame, side * 49, plan.exitLow + .31, z + dz, 20, .62, .18);
        box(silver, side * 49, plan.exitLow + 1.16, z + dz, 20, .08, .11);
      }
      if (plan.tunnel) box(stone, side * 47.5, street - footing / 2, z + dz, 17, footing + .12, .42);
      for (const f of flights) {
        const y = (f.top + f.bottom) / 2;
        box(glass, side * 49, y + 3.1, z + dz, 19.7, Math.abs(f.top - f.bottom), .06);
        box(trim, side * 49, y + 3.1, z + dz, 19.9, .18, .22);
      }
    }
    const roof = plan.exitHigh + 3.45;
    box(glass, side * 49, roof + .07, z, 20.25, .14, 1.94);
    for (const edge of [-1, 1]) {
      box(silver, side * 49, roof + .13, z + edge * 1.96, 20.25, .26, 2.02);
      box(trim, side * 49, roof + .09, z + edge * 2.95, 20.28, .36, .12);
      box(frame, side * 49, roof + .08, z + edge * .96, 20.25, .42, .16);
      box(light, side * 49, roof - .16, z + edge * .96, 19.8, .065, .13);
    }
    for (let dx = 39; dx <= 59; dx += 2.5) {
      box(frame, side * dx, roof + .11, z, .13, .29, 1.94);
      box(frame, side * dx, roof + .28, z, .08, .08, 5.88);
    }
    for (const dx of [39.2, 42, 49, 56, 58.8]) for (const dz of [-2.76, 2.76]) {
      box(frame, side * dx, plan.exitLow + (height + 3.1) / 2, z + dz, .29, height + 3.9, .29);
      box(stone, side * dx, plan.exitLow - .35, z + dz, .72, .94, .72);
    }
    box(stone, side * 60, street - .17 - footing / 2, z, 8.04, .36 + footing, 5.65);
    box(yellow, side * 60.2, street + .025, z - (flights.length ? 1.35 : 0), 7.99, .018, .22);
    box(trim, side * 61.5, street + 3.69, z, 4.8, .26, 5.98, 'rail-exit');
    for (const dx of [59.24, 61.45, 63.65]) box(frame, side * dx, street + 3.85, z, .12, .09, 5.98);
    box(silver, side * 63.88, street + 3.77, z, .15, .16, 6);
    for (const dz of [-2.72, 2.72]) {
      box(glass, side * 61.45, street + 1.78, z + dz, 4.4, 3.5, .08);
      for (const dx of [59.24, 61.45, 63.65]) box(frame, side * dx, street + 1.78, z + dz, .16, 3.6, .16);
      box(silver, side * 61.5, street + .24, z + dz, 4.7, .48, .18);
      box(trim, side * 61.5, street + 1.15, z + dz, 4.7, .09, .12);
      box(frame, side * 61.5, street + 3.25, z + dz, 4.78, .68, .18);
      box(light, side * 61.5, street + 2.9, z + dz, 4.75, .045, .18);
    }
    const facing = z < center ? -1 : 1;
    label(code + '  ' + station.name + `站 · ${lobbyFloor} 大厅`, side * 61.5, street + 3.25, z + facing * 2.83, 4.42, facing < 0 ? Math.PI : 0, '#173947', .62);
    box(light, side * 61.5, street + 3.49, z, 4.46, .09, .32);
    box(frame, side * 63.84, street + 3.22, z, .13, 1, 5.65);
    label(code + '  ' + station.name + `站 · ${lobbyFloor} 大厅`, side * 63.92, street + 3.22, z, 4.72, side * Math.PI / 2);
    label('出口  ' + code + '  Exit', side * 38.75, lobby + 3.16, z, 4.4, -side * Math.PI / 2, '#10644e');
    box(trim, side * 39, lobby + 3.16, z, .23, 1.05, 5.86);
    for (const dz of [-2.78, 2.78]) box(frame, side * 39, lobby + 1.86, z + dz, .22, 3.8, .22);
  }
  for (const z of [left, right]) {
    for (let x = -39; x <= 39; x += 6) {
      box(frame, x, (eaves + level) / 2, z, .25, eaves - level, .28);
      if (x === 39) continue;
      if (z === left && plan.parkingLifts.some(lift => lift.x === x + 3 && liftDoorSide(lift, lobby) === 1)) {
        for (const side of [-1, 1]) box(glass, x + 3 + side * 2, (lobby + eaves) / 2, z, 1.86, eaves - lobby, .08);
        box(glass, x + 3, (lobby + 3.08 + eaves) / 2, z, 2.14, eaves - lobby - 3.08, .08);
        box(stone, x + 3, (lobby + level) / 2, z, 5.85, lobby - level, .08);
        continue;
      }
      const top = z === left && (x === -3 || plan.plaza.elevated && Math.abs(x + 3) === plan.plaza.door) ? lobby : eaves;
      box(line.hallDepth ? stone : glass, x + 3, (top + level) / 2, z, 5.85, top - level, .08);
    }
    if (!plan.tunnel) {
      box(frame, 0, level - .22, z, 78.4, .45, .28);
      box(trim, 0, level - .12, z, 78.5, .19, .32);
      for (let x = -32; x <= 32; x += 8) {
        box(frame, x, level - .49, z + Math.sign(center - z) * 2.32, 4.26, .15, .41);
        box(light, x, level - .58, z + Math.sign(center - z) * 2.32, 4.1, .045, .29);
      }
    }
    box(trim, 0, eaves - .23, z, 78.5, .48, .45);
    box(light, 0, eaves - .55, z, 78.4, .09, .3);
    const name = station.name + (terminal ? '站  RAIL' : '  地铁站');
    if (z === left) {
      for (const side of [-1, 1]) {
        for (const [a, b] of [[1.5, 4.86], [7.14, 39]]) {
          box(frame, side * (a + b) / 2, lobby - .16, left - .15, b - a, .52, .32);
          box(trim, side * (a + b) / 2, lobby - .32, left - .33, b - a, .12, .09);
        }
        for (const bay of [18, 30, 36]) {
          const height = eaves - lobby - .68;
          for (let i = -3; i <= 3; i++) {
            const x = side * (bay + i * .76);
            box(i % 2 ? silver : wood, x, lobby + height / 2, left - .4, .19, height, .68).rotation.y = side * .42;
          }
        }
        box(frame, side * 11, lobby + 3.2, left - .25, 7.3, 1.9, .28);
        box(trim, side * 11, lobby + 2.31, left - .41, 7.32, .13, .08);
        label(side < 0 ? name + ` · ${lobbyFloor} 大厅` : '站台  ' + lanes + '  Platforms', side * 11, lobby + 3.25, left - .42, 7, Math.PI, '#142d3e', 1.58);
      }
    } else label(name, 0, eaves - .75, z + .28, 7.4);
  }
  for (const side of [-1, 1]) box(glass, side * 2, (lobby + eaves) / 2, left, 1.89, eaves - lobby, .08);
  box(glass, 0, (lobby + 3.08 + eaves) / 2, left, 2.14, eaves - lobby - 3.08, .08);
  box(frame, 0, lobby + 3.43, left, 5.9, 1.05, .2);
  label('出口  ↑  直梯', -.96, lobby + 3.43, left + .11, 3.72, 0, '#10644e');
  // Split the street canopy around the full travel of the lift.
  const fascia = left - 3.43;
  box(frame, 0, street + 3.74, left - 2.95, 9.6, .2, 1.42);
  box(silver, 0, street + 3.85, left - 3.6, 9.68, .08, .2);
  box(light, 0, street + 3.62, left - 3.57, 9.48, .052, .08);
  box(frame, 0, street + 3.07, fascia + .13, 9.36, 1.14, .24);
  box(trim, 0, street + 2.52, fascia, 9.4, .11, .26);
  label(station.name + `站  ${lobby > street ? '↑' : '↓'} ${lobbyFloor} 大厅`, 0, street + 3.12, fascia, 5.05, Math.PI);
  for (const side of [-1, 1]) {
    const x = side * 3;
    box(frame, x, street + 3.74, left - 1.2, 3.6, .2, 2.08);
    for (const p of plan.canopyPosts) {
      box(frame, side * p.x, street + 1.86, p.z, .24, 3.72, .24);
      box(silver, side * p.x, street + .38, p.z, p.width, .72, p.width);
      box(silver, side * p.x, street + 3.24, left - 1.28, .14, .14, 2.03).rotation.x = .38;
      box(frame, side * p.x, street + 3.62, left - 1.77, .14, .14, 3.16);
    }
    const width = plan.plaza.elevated ? 28.8 : 31.2;
    const wing = side * (36 - width / 2);
    const taxi = plan.plaza.taxis[side < 0 ? 0 : 1].x;
    box(frame, taxi, plan.plaza.y + 2.98, left - 3.32, 5.84, .82, .15);
    box(yellow, taxi, plan.plaza.y + 2.54, left - 3.32, 5.84, .07, .16);
    label(side < 0 ? 'TAXI  ·  上客区' : 'TAXI  ·  下客区', taxi, plan.plaza.y + 2.98, left - 3.41, 5.6, Math.PI, '#24323a', .76);
    label('站台  ' + lanes + (side < 0 ? '  →' : '  ←'), taxi, plan.plaza.y + 2.98, left - 3.23, 5.6, 0, '#10644e', .76);
    box(silver, wing, street + 3.74, left - 1.75, width, .2, 3.2);
    box(frame, wing, street + 3.62, left - 3.31, width, .39, .21);
    box(trim, wing, street + 3.69, left - 3.43, width, .2, .08);
    box(light, wing, street + 3.41, left - 3.31, width - .1, .045, .12);
    for (let i = 0; i < 4; i++) box(wood, wing, street + 3.59, left - 1.6 - i * .4, width, .1, .27);
    for (const d of [-1, 1]) box(light, x + d * .98, street + 3.62, left - 1.86, .115, .052, 2.75);
    box(trim, side * 2.76, street + 3.06, fascia, .07, .78, .08);
    label(side > 0 ? 'B' : 'A', side * 3.22, street + 3.09, fascia, .84, Math.PI, '#10644e', .84);
    label(side > 0 ? '←' : '→', side * 4.06, street + 3.09, fascia, .84, Math.PI, '#10644e', .84);
  }
  const guideZ = left + 13.2;
  const overhead = plan.transfers[0].z - 1.4;
  box(frame, 0, lobby + 3.24, overhead, 5.4, 1.86, .22);
  for (const x of [-2.2, 2.2]) box(silver, x, (lobby + 4.1 + eaves) / 2, overhead, .08, eaves - lobby - 4.1, .08);
  label('←  扶梯  →', 0, lobby + 3.6, overhead - .12, 5, Math.PI);
  label(`↓  ${waiting} 候车 · ${platform} 站台`, 0, lobby + 2.74, overhead - .12, 3.5, Math.PI, '#13565a');
  label('出口  ↑  街面  ·  TAXI', 0, lobby + 3.24, overhead + .12, 5, 0, '#10644e');
  box(yellow, 0, lobby + .035, left + 3.3, .17, .024, 6.6);
  box(yellow, 0, lobby + .035, left + 3.2, 65, .024, .17);
  box(yellow, 0, lobby + .035, gateZ + 2.3, 54, .024, .17);
  for (const x of [-36, -12, 12, 36]) for (const z of [left + 1, right - 1]) {
    const base = Math.min(floor, street);
    box(frame, x, (eaves + base) / 2, z, .61, eaves - base, .64);
    box(silver, x, base - .38, z, 1.13, 1.76, 1.14);
    if (level > street + 3) box(silver, x, level - .83, z, 2.9, .88, 1.33);
  }
  for (const side of [-1, 1]) {
    const x = side * 39;
    const doors = plan.exits.filter(exit => exit.side === side);
    const start = doors[0].z + 2.7, end = doors[1] ? doors[1].z - 2.7 : right;
    const length = end - start, pitch = length / 7;
    for (const exit of doors) {
      const wall = exit.z < center ? left : right, edge = exit.z + Math.sign(wall - exit.z) * 2.7;
      box(glass, x, (level + lobby) / 2, exit.z, .08, lobby - level, 5.4);
      box(glass, x, (level + eaves) / 2, (wall + edge) / 2, .08, eaves - level, Math.abs(wall - edge));
      box(glass, x, (lobby + 3.65 + eaves) / 2, exit.z, .08, eaves - lobby - 3.65, 5.4);
    }
    box(trim, x, lobby - .19, center, .13, .39, span);
    for (let i = 0; i < 7; i++) {
      const z = start + pitch * (i + .5);
      box(glass, x, (level + eaves) / 2, z, .08, eaves - level, pitch);
      box(frame, x, (level + eaves) / 2, z - pitch / 2, .21, eaves - level, .17);
    }
    box(trim, x, lobby + 1.37, end - length / 2, .13, .17, length);
    box(frame, x, lobby + .27, end - length / 2, .25, .53, length);
    const codes = doors.map(exit => exit.code);
    const arrow = side > 0 ? '←' : '→';
    label(arrow + '  ' + codes[0] + '  出口  Exit' + (codes[1] ? '  ' + codes[1] + '  ' + (side > 0 ? '→' : '←') : ''),
      x - side * .2, lobby + 2.93, center, 6.2, -side * Math.PI / 2, '#16654c');
    box(frame, side * 7.1, lobby + 1.55, guideZ, 4.42, 3.06, .23);
    box(trim, side * 7.1, lobby + .19, guideZ, 4.64, .38, .56);
    label('出口导览  Exit ' + codes.join(' · '), side * 7.1, lobby + 2.51, guideZ + .13, 4.1, 0, '#10644e');
    label((side > 0 ? '→  ' : '←  ') + '大厅 · 街道', side * 7.1, lobby + 1.61, guideZ + .13, 4.1);
    label(waiting + ' 候车  |  ' + platform + ' 站台', side * 7.1, lobby + .73, guideZ + .13, 4.1);
    label(waiting + '  候车 · 休息', side * 7.1, lobby + 2.51, guideZ - .13, 4.1, Math.PI);
    label(platform + '  站台  Platform', side * 7.1, lobby + 1.61, guideZ - .13, 4.1, Math.PI);
    label(side > 0 ? '←  楼梯 · 扶梯' : '楼梯 · 扶梯  →', side * 7.1, lobby + .73, guideZ - .13, 4.1, Math.PI);
    box(yellow, side * 27, lobby + .035, (gateZ + 2.3 + plan.transfers[0].z) / 2, .17, .024, plan.transfers[0].z - gateZ - 2.3);
    for (const { z } of plan.exits.filter(exit => exit.side === side)) {
      box(yellow, side * 32.5, lobby + .031, (z + left + 3.2) / 2, .17, .018, Math.abs(z - left - 3.2));
      box(yellow, side * 35.75, lobby + .033, z, 6.5, .016, .17);
      for (let i = 0; i < 4; i++) box(yellow, side * (34.4 + i * .24), lobby + .047, z, .084, .018, .53);
    }
  }
  if (plan.reception) {
    box(stone, 0, (street + .04 + eaves) / 2, center, 78, street + .04 - eaves, span);
    const desk = plan.reception;
    const fasciaY = street + 4.56;
    box(frame, 0, fasciaY, left - .36, 78.4, 1.33, .75);
    box(trim, 0, roofBase, left - .77, 78.7, .23, .12);
    box(light, 0, street + 3.94, left - .77, 78.2, .055, .1);
    const nameplate = box(frame, 0, roofBase + .54, left - .84, 16, 2.86, .32, 'rail-reception');
    const title = sign(station.name + '站', 14.8, 2.5, '#133444');
    if (title) {
      title.name = 'rail-wayfinding';
      title.position.set(0, .04, -.18);
      title.rotation.y = Math.PI;
      nameplate.add(title);
    }
    details.add(nameplate);
    for (const side of [-1, 1]) {
      nameplate.add(box(trim, side * 7.84, 0, -.2, .26, 2.88, .1),
        box(light, side * 7.57, 0, -.19, .065, 2.42, .08));
      for (let i = 0; i < 10; i++) {
        const x = side * (9 + i * 3);
        box(wood, x, fasciaY, left - .78, .18, 1.08, .28).rotation.y = side * .48;
        box(silver, x + side * .5, fasciaY, left - .78, .09, 1.08, .22).rotation.y = side * .48;
      }
    }
    box(glass, 0, street + 2.62, right, 78, 5.16, .16);
    for (const side of [-1, 1]) for (const post of plan.canopyPosts) {
      const x = side * post.x;
      box(frame, x, street + 4.43, post.z, .24, 1.54, .24);
      slope(silver, x, x + side * 1.6, street + 3.82, roofBase - .14, left + .06, .17, .18);
    }
    for (let x = -36; x <= 36; x += 6) {
      box(silver, x, street + 2.62, right, .16, 5.16, .21);
      for (const side of [-1, 1]) {
        const depth = span / 2 - (terminal ? span / 8 : design.roof.half);
        const z = center + side * (span - depth) / 2;
        box(wood, x, street + 5.06, z, .3, .27, depth);
        box(light, x, street + 4.91, z, .14, .04, depth - 1.2);
      }
    }
    box(wood, desk.x, street + .57, desk.z, desk.w, 1.06, desk.d);
    box(stone, desk.x, street + 1.14, desk.z, desk.w + .12, .09, desk.d + .12);
    box(trim, 0, street + .59, desk.z - .86, 7.6, .48, .055);
    box(light, 0, street + .88, desk.z - .86, 7.6, .046, .055);
    for (const x of [-2.4, 0, 2.4]) {
      box(frame, x, street + 1.36, desk.z, .09, .35, .1);
      box(dark, x, street + 1.58, desk.z, .81, .49, .08);
    }
    box(frame, 0, street + 3.32, desk.z, 9.5, 1.92, .16);
    box(frame, 0, roofBase - .29, desk.z, 12.26, .18, .24);
    for (const side of [-1, 1]) {
      const z = desk.z + side * .09, angle = side < 0 ? Math.PI : 0;
      label(station.name + '站  ·  1F  旅客服务', 0, street + 3.77, z, 8.9, angle, '#14344b', .83);
      label('B1  安检  ·  检票口', -side * 2.25, street + 2.91, z, 4.4, angle, '#10644e', .72);
      label(waiting + '  候车厅  ·  ' + platform + '  站台', side * 2.25, street + 2.91, z, 4.4, angle, '#163b57', .72);
      box(silver, side * 3.75, street + 4.57, desk.z, .08, .62, .08);
      box(yellow, side * 21, street + .064, left + 6.4, 36, .014, .19);
      box(frame, side * 22, street + 3.43, left + 6.4, .14, .92, 5.8);
      for (const dz of [4.1, 8.7]) {
        box(frame, side * 21, roofBase - .29, left + dz, 6.24, .18, .19);
        box(silver, side * 22, street + 4.37, left + dz, .08, 1.02, .08);
      }
      label('↓  B1  安检  ·  检票口', side * 21.92, street + 3.43, left + 6.4, 5.5, -side * Math.PI / 2, '#163b57', .8);
    }
    for (const side of [-1, 1]) {
      const z = center + side * span / 4;
      box(frame, 0, roofBase - .21, z, 78.4, .44, .54);
      box(light, 0, roofBase - .44, z, 78.1, .035, .12);
      if (terminal) {
        const rise = 5.5 * Math.SQRT1_2;
        for (let x = -39; x <= 39; x += 13) {
          box(silver, x, roofBase + rise / 2, z, .24, rise, .24);
          if (x < 39) slope(silver, x, x + 13, roofBase, roofBase + rise, z, .16, .15);
        }
      }
    }
    for (const { x, z, w, d } of plan.planters) {
      box(frame, x, street + .23, z, w - .32, .38, d - .32);
      box(stone, x, street + .42, z, w, .22, d);
      box(frame, x, street + 2.65, z, .54, 4.3, .54);
      box(silver, x, street + 1.15, z, .69, 1.28, .69);
      box(trim, x, street + 1.84, z, .61, .13, .61);
      for (const side of [-1, 1]) {
        slope(wood, x, x + side * 3.1, street + 2.84, roofBase - .36, z, .38, .45);
        for (const strip of [-1, 0, 1]) box(wood, x, street + .56, z + side * (1.24 + strip * .22), w - .36, .12, .19);
        for (const dx of [-3.6, -1.2, 1.2, 3.6]) {
          box(frame, x + dx, street + .69, z + side * 1.24, .085, .28, .08);
          box(silver, x + dx, street + .84, z + side * 1.24, .095, .06, .52);
        }
        box(light, x, street + .29, z + side * 1.46, w - .6, .055, .05);
        box(frame, x + side * 4.65, street + .85, z, .2, .75, .2);
        box(light, x + side * 4.65, street + 1.22, z, .21, .22, .21);
      }
      for (let i = -3; i <= 3; i++) {
        if (!i) continue;
        const h = .46 + .15 * Math.cos(i * 2 + x);
        box(foliage, x + i * 1.23, street + .53 + h / 2, z, 1.23, h, 1.5);
        box(foliage, x + i * 1.23, street + .59 + h, z, .96, .14, .92).rotation.y = .3 * i;
      }
    }
    for (let x = -36; x <= 36; x += 6) box(silver, x, street + .045, center, .045, .012, span);
    for (let z = left + 6; z < right; z += 6) box(silver, 0, street + .045, z, 78, .012, .045);
    for (const side of [-1, 1]) {
      const exits = plan.exits.filter(e => e.side === side);
      let edge = left;
      for (const stop of [...exits.map(e => e.z - 2.8), right]) {
        if (stop > edge) box(stone, side * 53.5, street - .28, (stop + edge) / 2, 29, .652, stop - edge);
        edge = stop + 5.6;
      }
      box(yellow, side * 29, street + .059, center, 58, .02, .18);
      for (let i = 0; i < 5; i++) box(silver, side * (26 + i * 1.6), street + .054, center, 1.1, .016, span - 6);
      const start = exits[0].z + 2.8, end = exits[1] ? exits[1].z - 2.8 : right;
      for (let x = 42; x < 68; x += 6)
        box(silver, side * x, street + .05, (start + end) / 2, .055, .012, end - start);
      for (let z = start + 6; z < end; z += 6) box(silver, side * 53.5, street + .05, z, 29, .012, .055);
      for (const x of [40, 63]) box(frame, side * x, street + .05, (start + end) / 2, .22, .015, end - start);
    }
    for (const side of [-1, 1]) {
      box(trim, 0, street + .05, center + side * (span / 2 - 1.4), 78, .016, .12);
      for (let x = -32; x <= 32; x += 8) box(light, x, eaves - .045, center + side * span * .26, 5.6, .08, .35);
    }
  }
  const vault = terminal && metal(0xa7b6bc, .44);
  const skylight = new MeshStandardMaterial({ color: 0x649bae, metalness: .22, roughness: .18,
    transparent: true, opacity: .55, depthWrite: false });
  const gable = (z: number, width: number, base: number, a: number, b: number) => {
    const offset = center - z;
    if (offset < -1e-6) return;
    const pane = new BoxGeometry(.09, (a + b) / 2, width);
    const points = pane.attributes.position;
    for (let j = 0; j < points.count; j++)
      points.setY(j, points.getY(j) < 0 ? 0 : points.getZ(j) < 0 ? a : b);
    pane.computeVertexNormals();
    for (const x of [-39, 39]) for (const side of offset < 1e-6 ? [-1] : [-1, 1]) {
      const end = new Mesh(pane, glass);
      end.position.set(x, base, center + side * offset);
      if (side > 0) end.rotation.y = Math.PI;
      structure.add(end);
    }
  };
  if (vault) {
    const arch = (t: number) => roofBase + 5.5 * Math.sin(Math.PI * t);
    for (let i = 0; i < 16; i++) {
      const a = arch(i / 16), b = arch((i + 1) / 16), z = left + span * (i + .5) / 16;
      const length = Math.hypot(span / 16, b - a), angle = -Math.atan2(b - a, span / 16);
      box(i >= 6 && i < 10 ? skylight : vault, 0, (a + b) / 2, z, 82, .2, length + .03).rotation.x = angle;
      gable(z, span / 16, roofBase, a - roofBase, b - roofBase);
      for (const side of [-1, 1]) {
        const height = b - roofBase;
        if (i < 15) box(frame, side * 39, roofBase + height / 2, z + span / 32, .17, height, .11);
        box(trim, side * 41, (a + b) / 2, z, .2, .44, length + .11).rotation.x = angle;
        box(light, side * 41, (a + b) / 2 - .24, z, .14, .048, length + .04).rotation.x = angle;
      }
      if (i < 15) box(frame, 0, b + .09, z + span / 32, 82, .11, .13);
      for (let x = -39; x <= 39; x += 13)
        box(frame, x, (a + b) / 2 - .32, z, .36, .52, length + .1).rotation.x = angle;
    }
    for (const x of [-39, -26, -13, 0, 13, 26, 39]) {
      box(frame, x, roofBase + .12, center, .25, .33, span);
      for (const d of [-1, 1]) box(trim, x, roofBase + 2.36, center + d * span / 6, .19, .22, Math.hypot(span / 3, 4.5))
        .rotation.x = d * Math.atan(13.5 / span);
    }
    if (plan.reception) for (const side of [-1, 1]) {
      const z = center + side * span / 8;
      box(frame, 0, roofBase - .12, z, 78.4, .36, .34);
      const rise = arch(3 / 8) - roofBase;
      for (let x = -39; x <= 39; x += 13) box(silver, x, roofBase + rise / 2, z, .13, rise, .13);
    }
    const signY = roofBase - (plan.reception ? 1.46 : 2.15);
    box(frame, 0, roofBase + .1, center, 26.3, .24, .24);
    box(frame, 0, signY, center, 15, 2.24, .38);
    box(trim, 0, signY + 1.04, center, 15.1, .16, .43);
    box(light, 0, signY - 1.03, center, 14.82, .047, .42);
    for (const side of [-1, 1]) {
      const top = signY + 1.1, hanger = roofBase + .1 - top;
      box(silver, side * 6, top + hanger / 2, center, .12, hanger, .14);
      const z = center + side * .27, angle = side < 0 ? Math.PI : 0;
      box(trim, 0, signY, z - side * .07, .08, 1.77, .05);
      label('站台  ' + lanes + '  Platforms', -side * 3.67, signY, z, 6.94, angle, '#162638', 1.66);
      const info = side > 0 ? '↑  出口  ·  TAXI' : plan.reception ? '↓  B1  安检  ·  检票口' : '↓  乘车  Boarding';
      label(info, side * 3.67, signY, z, 6.94, angle, '#10644e', 1.66);
    }
  } else {
    const { half, profile } = design.roof, panel = 2 * half / (profile.length - 1);
    for (const side of [-1, 1]) {
      const z = center + side * (span / 4 + half / 2), depth = span / 2 - half;
      box(silver, 0, roofBase + .08, z, 79, .29, depth + .2);
      box(frame, 0, roofBase + .2, center + side * (span / 2 + .1), 79.1, .38, .23);
      for (let x = -39; x <= 39; x += 3.25)
        box(frame, x, roofBase + .26, z, .085, .1, depth);
      box(trim, 0, roofBase + .34, center + side * half, 79, .32, .17);
      box(light, 0, roofBase + .19, center + side * (half - .09), 78, .05, .06);
    }
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1], b = profile[i], z = center - half + (i - .5) * panel;
      const rise = (a + b) / 2, y = roofBase + .38 + rise, width = Math.hypot(panel, b - a);
      const angle = -Math.atan2(b - a, panel);
      box(skylight, 0, y, z, 79, .12, width + .03).rotation.x = angle;
      for (let x = -39; x <= 39; x += 6.5)
        box(frame, x, y - .06, z, .13, .22, width + .08).rotation.x = angle;
      gable(z, panel, roofBase + .2, .18 + a, .18 + b);
    }
  }
  for (let x = -35; x <= 35; x += 7) {
    box(frame, x, eaves - .31, center, .21, .32, span);
    box(light, x, eaves - .49, center, .13, .05, span - 1);
  }
  shapes = undefined;
  batchMeshes(structure);
  for (const part of structure.children) if (part instanceof Mesh) {
    if (part.material === vault) part.name = 'rail-vault';
    if (part.material === skylight) part.name = 'rail-skylight';
  }
  if (bend) bendPlatformMeshes(structure, bend);
  for (const mesh of structure.children) if (mesh instanceof Mesh && mesh.material === tile) mesh.name = 'rail-lobby';
  hall.add(structure);
  parent.add(hall);
  return (state: StationTransit | undefined, time: string, info?: Departures) => {
    display(time, Math.floor(state?.waiting ?? 0), info);
    for (const update of animate) update(state);
  };
}

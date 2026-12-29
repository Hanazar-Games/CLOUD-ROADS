import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import { batchMeshes } from '../aviation/model-utils.js';
import { bendPlatformMeshes } from './MetroStationKit';
import { GATE_LANES, liftDestination, liftDoorSide, type StationTransit } from './StationTransit';
import type { MetroLine, MetroStation } from './MetroLine';

type Sign = (label: string, width: number, height: number, background?: string) => Mesh | undefined;

export function stationHall(parent: Group, line: MetroLine, station: MetroStation, sign: Sign) {
  const animate: ((state?: StationTransit) => void)[] = [];
  const hall = new Group(), structure = new Group(), plan = line.hallPlan(station);
  const terminal = line.geometry.stationStyle === 'terminal', { left, right, openings, securityZ, gateZ } = plan;
  const span = right - left, center = (left + right) / 2;
  const { lobby, level, floor, street, rise } = plan, eaves = lobby + (terminal ? 7.8 : 4.85);
  const [third, second, first] = plan.tunnel ? ['3F/G', '2F/B1', '1F/B2'] : ['3F', '2F', '1F'];
  const bend = line.platformBend(station) ?? (Math.abs(rise(39) - rise(-39)) > .001 ? () => 0 : undefined);
  hall.name = 'rail-hall-' + line.geometry.stationStyle;
  const details = new Group();
  details.name = 'rail-hall-details';
  hall.add(details);
  const metal = (color: number, roughness = .55) => new MeshStandardMaterial({ color, roughness, metalness: .25,
    emissive: color, emissiveIntensity: .12 });
  const frame = metal(0x263b49), silver = metal(0x9daeb5), stone = metal(0xc5cbd0, .85);
  const trim = metal(terminal ? 0xb37939 : 0x157f83), dark = metal(0x283237), wood = metal(0xa56940);
  const glass = new MeshStandardMaterial({ color: 0x90c1ce, transparent: true, opacity: .32, depthWrite: false, roughness: .2 });
  const light = new MeshBasicMaterial({ color: terminal ? 0xffeccb : 0xddfaff });
  const mint = new MeshBasicMaterial({ color: 0x36efbe }), yellow = new MeshBasicMaterial({ color: 0xf5bc41 });
  const box = (material: Material, x: number, y: number, z: number, w: number, h: number, d: number, name?: string) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d, bend ? Math.ceil(w / 4) : 1), material);
    mesh.position.set(x, y, z);
    if (name) {
      mesh.name = name;
      if (bend) {
        mesh.position.set(x, y + rise(x), z + bend(x));
        mesh.rotation.y = -Math.atan(bend(x + .5) - bend(x - .5));
      }
      hall.add(mesh);
    } else structure.add(mesh);
    return mesh;
  };
  const label = (text: string, x: number, y: number, z: number, width: number, angle = 0, bg = '#173947') => {
    const board = sign(text, width, width / 5, bg);
    if (!board) return;
    board.name = 'rail-wayfinding';
    board.position.set(x, y + rise(x), z + (bend?.(x) ?? 0));
    board.rotation.y = angle - Math.atan((bend?.(x + .5) ?? 0) - (bend?.(x - .5) ?? 0));
    details.add(board);
  };
  const slope = (material: Material, x1: number, x2: number, y1: number, y2: number, z: number, h: number, d: number) => {
    box(material, (x1 + x2) / 2, (y1 + y2) / 2, z, Math.hypot(x2 - x1, y2 - y1), h, d)
      .rotation.z = Math.atan((y2 - y1) / (x2 - x1));
  };
  const exitSteps = plan.exits[0].flights.reduce((n, f) => n + Math.ceil((f.top - f.bottom) / .16), 0) * plan.exits.length;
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
  const flight = (x1: number, x2: number, y1: number, y2: number, z: number, width: number, powered: boolean, kind = 'platform') => {
    const count = Math.ceil(Math.abs(y2 - y1) / .16), step = (x2 - x1) / count, height = (y2 - y1) / count;
    const treads = kind === 'exit' ? powered ? escalators! : steps!
      : new InstancedMesh(new BoxGeometry(), powered ? frame : stone, count);
    if (kind !== 'exit') {
      treads.name = kind === 'transfer' ? powered ? 'rail-lobby-escalator' : 'rail-lobby-stairs' : powered ? 'rail-escalator' : 'rail-stairs';
      treads.count = 0;
      treads.receiveShadow = true;
      details.add(treads);
    }
    const transform = new Matrix4(), scale = new Matrix4().makeScale(Math.abs(step) + .015, Math.abs(height) + .025, width - .16);
    for (let i = 0; i < count; i++) {
      const x = x1 + (i + .5) * step;
      transform.makeRotationY(-Math.atan((bend?.(x + .5) ?? 0) - (bend?.(x - .5) ?? 0))).multiply(scale);
      transform.setPosition(x, y1 + (i + .5) * height - Math.abs(height) / 2 + rise(x), z + (bend?.(x) ?? 0));
      treads.setMatrixAt(treads.count++, transform);
    }
    slope(silver, x1, x2, y1 - .23, y2 - .23, z, .32, width);
    for (const edge of [z - width / 2 + .055, z + width / 2 - .055]) {
      slope(powered ? glass : silver, x1, x2, y1 + .48, y2 + .48, edge, .98, .075);
      slope(dark, x1, x2, y1 + 1, y2 + 1, edge, .095, .12);
      if (powered) slope(light, x1, x2, y1 + .15, y2 + .15, edge, .042, .092);
    }
    box(yellow, x2 + Math.sign(x2 - x1) * .21, y2 + .039, z, .3, .017, width);
  };

  const joint = metal(0x899399, .88);
  line.hallSlabs(station, 39, left, right, (a, b, l, r) => {
    box(stone, (a + b) / 2, level - .19, (l + r) / 2, b - a, .43, r - l);
    for (let x = Math.ceil(a / 2) * 2; x < b; x += 2)
      box(joint, x, level + .024, (l + r) / 2, .022, .009, r - l);
    for (let z = Math.ceil((l - left) / 2) * 2 + left; z < r; z += 2)
      box(joint, (a + b) / 2, level + .024, z, b - a, .008, .022);
  });
  for (const gap of openings) {
    const signX = Math.sign(gap.end), x1 = 3 * signX, x2 = 33 * signX;
    const split = gap.escalators && signX > 0;
    if (!gap.escalators || split) flight(x1, x2, floor, level, gap.z + (split ? .98 : 0), split ? 1.18 : 3.1, false);
    if (gap.escalators) for (const side of [-1, 1]) {
      const dz = split ? -.58 + side * .49 : side * .78;
      flight(x1, x2, floor, level, gap.z + dz, split ? .96 : 1.54, true);
    }
    for (const side of [-1, 1]) {
      const z = gap.z + side * gap.halfWidth;
      box(glass, signX * 18, level + .54, z, 30, 1.01, .059);
      box(frame, signX * 18, level + 1.08, z, 30, .085, .095);
      for (let i = 3; i <= 33; i += 3) box(silver, i * signX, level + .56, z, .07, 1.06, .08);
    }
    box(glass, x1, level + .54, gap.z, .075, 1.03, 3.2);
    box(frame, x1, level + 1.08, gap.z, .09, .085, 3.24);
    const marker = signX * 4.65;
    box(frame, marker, floor + 3.32, gap.z, .13, .72, 3.14);
    box(light, marker, floor + 2.94, gap.z, .14, .032, 2.78);
    for (const edge of [-1.46, 1.46])
      box(silver, marker, (floor + 3.65 + level) / 2, gap.z + edge, .052, level - floor - 3.65, .052);
    label('↑  ' + second + '  检票 · 出站', marker - signX * .08, floor + 3.32, gap.z, 3.04, -signX * Math.PI / 2, '#10644e');
    box(trim, x2, level + 2.9, gap.z, .1, .78, 3.67);
    const post = lobby - level - 3.26;
    for (const side of [-1, 1]) box(silver, x2, lobby - post / 2, gap.z + side * 1.42, .045, post, .045);
    label('↓  ' + first + '  站台  Platform', x2 + signX * .06, level + 2.9, gap.z, 3.6, signX * Math.PI / 2);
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
    label('↑  ' + third + '  进出站大厅', from, level + 3.04, z, 3.7, -side * Math.PI / 2, '#10644e');
    label('↓  ' + second + '  安检 · 检票', to, lobby + 3.04, z, 3.7, side * Math.PI / 2);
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
    group.position.set(x, y + rise(x), z + (bend?.(x) ?? 0));
    group.rotation.y = -Math.atan((bend?.(x + .5) ?? 0) - (bend?.(x - .5) ?? 0));
    details.add(group);
    return group;
  };
  for (const [index, lift] of plan.lifts.entries()) {
    const { x, z, top, bottom, side } = lift;
    const height = top - bottom + 3.08, mid = bottom + height / 2;
    const through = lift.kind === 'street';
    const backHeight = through ? top - bottom : height;
    box(glass, x, bottom + backHeight / 2, z - side * .99, 2.08, backHeight, .06, 'rail-lift');
    for (const edge of [-1, 1]) {
      box(glass, x + edge * 1.02, mid, z, .055, height, 2.02);
      for (const dz of [-.97, .97]) box(frame, x + edge, mid, z + dz, .1, height, .1);
      box(silver, x + edge * .66, mid, z - side * .92, .06, height, .08);
    }
    const frontHeight = (through ? height : top - bottom) - 2.78;
    box(glass, x, bottom + 2.78 + frontHeight / 2, z + side, 1.96, frontHeight, .055);
    box(trim, x, top + 3, z, 2.16, .19, 2.14);
    const cab = moving(x, top, z);
    cab.name = 'station-cab-' + index;
    const part = (material: Material, dx: number, y: number, dz: number, w: number, h: number, d: number) =>
      cab.add(box(material, dx, y, side * dz, w, h, d));
    part(frame, 0, -.065, 0, 1.92, .15, 1.86);
    part(stone, 0, .018, 0, 1.85, .022, 1.8);
    part(silver, 0, 2.36, 0, 1.92, .13, 1.88);
    part(light, 0, 2.28, 0, 1.58, .055, 1.36);
    if (!through) {
      part(glass, 0, 1.17, -.84, 1.82, 2.29, .05);
      part(silver, 0, .95, -.76, 1.75, .052, .07);
    }
    for (const edge of [-1, 1]) {
      part(silver, edge * .86, 1.15, 0, .07, 2.28, 1.76);
      part(wood, edge * .8, .96, 0, .07, .065, 1.68);
    }
    part(dark, .81, 1.34, .48, .06, .55, .28);
    for (const y of [1.24, 1.44]) part(mint, .775, y, .48, .022, .084, .084);
    batchMeshes(cab);
    animate.push(state => { cab.position.y = (state?.cars[index].y ?? top) + rise(x); });
    for (const y of [top, bottom]) {
      const side = liftDoorSide(lift, y);
      const door = moving(x, y, z + side);
      door.name = 'station-lift-doors';
      const target = liftDestination(lift, y === bottom);
      for (const d of [-1, 1]) {
        box(silver, x + d * .88, y + 1.15, z + side, .27, 2.32, .15);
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
      label((y === top ? '↓  ' : '↑  ') + target, x, y + 2.54, z + side * 1.11, 2, side > 0 ? 0 : Math.PI);
      box(light, x, y + 2.26, z + side * 1.08, 1.46, .035, .06);
      box(dark, x + .87, y + 1.1, z + side * 1.09, .18, .38, .065);
      box(mint, x + .87, y + 1.1, z + side * 1.13, .11, .11, .025);
      const indicator = new Mesh(new BoxGeometry(.12, .09, .04), mint);
      indicator.position.set(.875, 1.68, side * .11);
      door.add(indicator);
      animate.push(state => { indicator.visible = Math.abs((state?.cars[index].y ?? top) - y) < .02; });
      box(silver, x, y + .028, z + side * 1.08, 1.61, .043, .18);
      for (let j = -3; j <= 3; j++) box(yellow, x + j * .18, y + .048, z + side * 1.52, .083, .024, .32);
    }
  }
  for (const lift of plan.lifts) {
    if (lift.kind === 'street') continue;
    const at = lift.z + lift.side * 2.65;
    const text = lift.kind === 'public' ? '↓  电梯 · 2F 安检' : '↓  1F · ' + (lift.lane + 1) + ' 站台';
    const y = lift.top + 3.24;
    box(frame, lift.x, y, at, 3.22, .72, .12);
    for (const end of [-1, 1]) {
      const top = (lift.kind === 'public' ? eaves : lobby) - .38;
      box(silver, lift.x + end * 1.25, (y + top) / 2, at, .04, top - y, .04);
      label(text, lift.x, y, at + end * .071, 3.1, end === 1 ? 0 : Math.PI);
    }
  }
  const guideX = plan.publicLift.x;
  let previous = gateZ + 1.52;
  for (const lift of plan.platformLifts) {
    const target = lift.z + lift.side * 2.48;
    box(yellow, guideX, level + .045, (previous + target) / 2, .14, .02, target - previous);
    box(yellow, (guideX + lift.x) / 2, level + .045, target, guideX - lift.x, .02, .14);
    for (let n = -1; n <= 1; n++) box(yellow, lift.x + n * .15, level + .045, (target + lift.z + lift.side * 1.75) / 2, .064, .02, .73);
    previous = target;
  }
  const service = left + 2.6;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (25.1 + i * 1.2);
      box(trim, x, level + 1.04, service, 1.12, 2.02, .87);
      box(frame, x, level + 1.41, service + .45, .92, .66, .075);
      box(light, x, level + 1.49, service + .49, .72, .35, .02);
      box(dark, x, level + .84, service + .52, .68, .084, .26);
    }
    label('自助售票', side * 26.9, level + 2.68, service + .48, 3.2);
  }
  for (const [x, name, text] of [[-33.9, 'rail-ticket-office', '售票处  Tickets'], [33.9, 'rail-restroom', '卫生间  WC']] as const) {
    box(frame, x, level + 1.65, service, 9.4, 3.24, 4.7, name);
    box(trim, x, level + 3.32, service, 9.8, .16, 5);
    label(text, x, level + 2.72, service + 2.38, 4.4);
    for (const side of [-1, 1]) {
      if (x < 0) {
        box(glass, x + side * 2, level + 1.61, service + 2.39, 3.75, 1.12, .06);
        box(wood, x + side * 2, level + 1.01, service + 2.67, 3.92, .12, .67);
        box(light, x + side * 2, level + 2.15, service + 2.43, 3.69, .048, .03);
      } else {
        box(silver, x + side * 2.25, level + 1.15, service + 2.38, 1.55, 2.3, .08);
        box(trim, x + side * 2.25, level + 1.54, service + 2.43, .27, .27, .025);
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = side * 5.29;
    box(silver, x, level + .48, securityZ, 1.38, .92, 4.1, 'rail-security');
    box(frame, x, level + 1.53, securityZ, 1.83, 1.15, 1.95);
    box(dark, x, level + 1.41, securityZ, 1.23, .86, 2.02);
    for (const end of [-1, 1]) {
      box(dark, x, level + .96, securityZ + end * 1.52, 1.16, .08, 1.08);
      for (let i = 0; i < 6; i++) box(frame, x + i * .19 - .48, level + 1.41, securityZ + end * 1.02, .024, .81, .023);
    }
    box(mint, x, level + 1.94, securityZ - 1, 1.43, .045, .025);
    for (const row of [securityZ, gateZ]) {
      const from = row === gateZ ? 4.41 : 6.18;
      const run = 39 - from;
      box(glass, side * (39 - run / 2), level + .64, row, run, 1.23, .09);
      box(frame, side * (39 - run / 2), level + 1.26, row, run, .074, .1);
      for (let d = from; d < 39; d += 3) box(silver, side * d, level + .64, row, .08, 1.27, .11);
    }
  }
  for (const [i, x] of GATE_LANES.entries()) {
    box(silver, x, level + 2.42, securityZ, 1.68, .18, .51);
    box(mint, x, level + 2.43, securityZ - .265, .72, .052, .026);
    box(yellow, x, level + .046, (securityZ + gateZ) / 2, .14, .02, gateZ - securityZ + 3.1);
    const leaves = moving(x, level + .72, gateZ);
    leaves.name = 'station-gate-' + i;
    for (const d of [-1, 1]) {
      const leaf = new Mesh(new BoxGeometry(.61, .71, .052), glass);
      leaf.position.x = d * .31;
      leaves.add(leaf);
      const strip = new Mesh(new BoxGeometry(.61, .054, .061), trim);
      strip.position.y = .33;
      leaf.add(strip);
      animate.push(state => {
        const open = state?.gates[i] ?? 0;
        leaf.scale.x = 1 - open * .96;
        leaf.position.x = d * (.31 + .3 * open);
      });
    }
  }
  for (let i = 0; i <= GATE_LANES.length; i++) {
    const x = GATE_LANES[0] - .84 + i * 1.68;
    box(trim, x, level + 1.22, securityZ, .14, 2.4, .51);
    box(silver, x, level + .56, gateZ, .42, 1.07, 1.95, i === 0 ? 'rail-gates' : undefined);
    box(frame, x, level + 1.14, gateZ, .46, .095, 1.99);
    for (const end of [-1, 1]) {
      box(mint, x, level + 1.196, gateZ + end * .68, .21, .025, .32);
      box(dark, x, level + .75, gateZ + end, .33, .4, .06);
      box(mint, x, level + .76, gateZ + end * 1.04, .19, .09, .025);
    }
  }
  for (const row of [securityZ, gateZ]) {
    box(frame, 0, level + 3.17, row, 5.3, 1.14, .2);
    for (const x of [-2, 2]) box(frame, x, level + 4.35, row, .075, 1.3, .075);
    label(row === gateZ ? '检票口  Gates' : '安检  Security', 0, level + 3.17, row - .11, 4.96, Math.PI);
    label('出站  ↑  3F 大厅', 0, level + 3.17, row + .11, 4.96, 0, '#10644e');
  }
  box(stone, 0, street - .105, plan.path, 136, .29, 3.3);
  box(yellow, 0, street + .049, plan.path, 132, .018, .21);
  for (const side of [-1, 1]) {
    const run = left + 5.9 - plan.path;
    box(stone, side * 66, street - .105, plan.path + (run + 1.65) / 2, 4, .29, run - 1.65);
    box(yellow, side * 66, street + .049, plan.path + 1.93, .21, .018, 3.86);
    box(yellow, side * 65, street + .049, plan.path + 3.86, 2.2, .018, .21);
    for (let dx = 10; dx < 68; dx += 13) {
      box(frame, dx * side, street + .53, plan.path - 1.45, .2, 1, .2);
      box(light, dx * side, street + .91, plan.path - 1.45, .22, .16, .22);
    }
  }
  for (const { side, z, code, flights } of plan.exits) {
    if (z > center) {
      box(stone, side * 66, street - .105, z, 4, .29, 5.4);
      box(yellow, side * 65.8, street + .049, z, 3.6, .018, .22);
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
    const height = flights.length ? lobby - street : 0;
    for (const dz of [-2.76, 2.76]) {
      box(frame, side * 49, lobby + 3.32, z + dz, 20, .34, .34);
      for (const f of flights) {
        const y = (f.top + f.bottom) / 2;
        box(glass, side * 49, y + 3.1, z + dz, 19.7, f.top - f.bottom, .06);
        box(trim, side * 49, y + 3.1, z + dz, 19.9, .18, .22);
      }
    }
    box(trim, side * 49, lobby + 3.58, z, 20.25, .26, 5.94);
    box(light, side * 49, lobby + 3.38, z, 18.5, .1, .22);
    for (const dx of [39.2, 42, 49, 56, 58.8]) for (const dz of [-2.76, 2.76]) {
      box(frame, side * dx, street + (height + 3.1) / 2, z + dz, .29, height + 3.9, .29);
      box(stone, side * dx, street - .35, z + dz, .72, .94, .72);
    }
    box(stone, side * 60, street - .17, z, 8.04, .36, 5.65);
    box(yellow, side * 60.2, street + .025, z - (flights.length ? 1.35 : 0), 7.99, .018, .22);
    box(trim, side * 61.5, street + 3.69, z, 4.8, .26, 5.98, 'rail-exit');
    for (const dz of [-2.72, 2.72]) {
      box(glass, side * 61.45, street + 1.78, z + dz, 4.4, 3.5, .08);
      for (const dx of [59.24, 61.45, 63.65]) box(frame, side * dx, street + 1.78, z + dz, .16, 3.6, .16);
    }
    box(light, side * 61.5, street + 3.49, z, 4.46, .09, .32);
    box(frame, side * 63.84, street + 3.22, z, .13, 1, 5.65);
    label(code + '  ' + station.name + '站 · 3F 大厅', side * 63.92, street + 3.22, z, 4.72, side * Math.PI / 2);
    label('出口  ' + code + '  Exit', side * 38.75, lobby + 3.16, z, 4.4, -side * Math.PI / 2, '#10644e');
    box(trim, side * 39, lobby + 3.16, z, .23, 1.05, 5.86);
    for (const dz of [-2.78, 2.78]) box(frame, side * 39, lobby + 1.86, z + dz, .22, 3.8, .22);
  }
  for (const z of [left, right]) {
    for (let x = -39; x <= 39; x += 6) {
      box(frame, x, (eaves + level) / 2, z, .25, eaves - level, .28);
      if (x === 39) continue;
      const top = z === left && x === -3 ? lobby : eaves;
      box(glass, x + 3, (top + level) / 2, z, 5.85, top - level, .08);
    }
    box(trim, 0, eaves - .23, z, 78.5, .48, .45);
    box(light, 0, eaves - .55, z, 78.4, .09, .3);
    const name = station.name + (terminal ? '站  RAIL' : '  地铁站');
    if (z === left) label(name + ' · ' + third + ' 大厅', 0, lobby + 3.43, z - .28, 5.7, Math.PI);
    else label(name, 0, eaves - .75, z + .28, 7.4);
  }
  if (plan.streetLift) {
    for (const side of [-1, 1]) box(glass, side * 2, (lobby + eaves) / 2, left, 1.89, eaves - lobby, .08);
    box(glass, 0, (lobby + 3.08 + eaves) / 2, left, 2.14, eaves - lobby - 3.08, .08);
  }
  box(frame, 0, lobby + 3.43, left, 5.9, 1.05, .2);
  label(plan.tunnel ? '出口  ↑  街面' : '出口  ↑  直梯', -.96, lobby + 3.43, left + .11, 3.72, 0, '#10644e');
  const guideZ = left + 13.2;
  box(frame, 0, lobby + 3.24, guideZ, 5.4, 1.86, .22);
  for (const x of [-2.2, 2.2]) box(silver, x, (lobby + 4.1 + eaves) / 2, guideZ, .08, eaves - lobby - 4.1, .08);
  label(third + '  进出站大厅', 0, lobby + 3.6, guideZ - .12, 5, Math.PI);
  label('←  2F 安检 · 电梯', 0, lobby + 2.74, guideZ - .12, 3.5, Math.PI, '#13565a');
  label('出口  ↑  街面  Exit', 0, lobby + 3.24, guideZ + .12, 5, 0, '#10644e');
  box(yellow, 0, lobby + .035, left + 3.3, .17, .024, 6.6);
  box(yellow, 0, lobby + .035, left + 6.6, 52, .024, .17);
  box(yellow, guideX / 2, lobby + .035, left + 4.2, guideX, .024, .17);
  for (const x of [-36, -12, 12, 36]) for (const z of [left + 1, right - 1]) {
    const base = Math.min(floor, street);
    box(frame, x, (eaves + base) / 2, z, .61, eaves - base, .64);
    box(silver, x, base - .38, z, 1.13, 1.76, 1.14);
    if (level > street + 3) box(silver, x, level - .83, z, 2.9, .88, 1.33);
  }
  for (const side of [-1, 1]) {
    const x = side * 39;
    const end = plan.exits.some(exit => exit.side === side && exit.z > center) ? right - 6 : right;
    const length = end - left - 6, pitch = length / 7;
    for (const z of [left + 3, right - 3]) box(glass, x, (level + lobby) / 2, z, .08, lobby - level, 6);
    box(trim, x, lobby - .19, center, .13, .39, span);
    for (let i = 0; i < 7; i++) {
      const z = left + 6 + pitch * (i + .5);
      box(glass, x, (level + eaves) / 2, z, .08, eaves - level, pitch);
      box(frame, x, (level + eaves) / 2, z - pitch / 2, .21, eaves - level, .17);
    }
    box(trim, x, lobby + 1.37, end - length / 2, .13, .17, length);
    box(frame, x, lobby + .27, end - length / 2, .25, .53, length);
    const codes = plan.exits.filter(exit => exit.side === side).map(exit => exit.code);
    const arrow = side > 0 ? '←' : '→';
    label(arrow + '  ' + codes[0] + '  出口  Exit' + (codes[1] ? '  ' + codes[1] + '  ' + (side > 0 ? '→' : '←') : ''),
      x - side * .2, lobby + 2.93, center, 6.2, -side * Math.PI / 2, '#16654c');
    box(frame, side * 7.1, lobby + 1.55, guideZ, 4.42, 3.06, .23);
    box(trim, side * 7.1, lobby + .19, guideZ, 4.64, .38, .56);
    label('出口导览  Exit ' + codes.join(' · '), side * 7.1, lobby + 2.51, guideZ + .13, 4.1, 0, '#10644e');
    label((side > 0 ? '→  ' : '←  ') + '大厅 · 街道', side * 7.1, lobby + 1.61, guideZ + .13, 4.1);
    label(second + ' 安检  |  ' + first + ' 站台', side * 7.1, lobby + .73, guideZ + .13, 4.1);
    label(second + '  安检 · 检票', side * 7.1, lobby + 2.51, guideZ - .13, 4.1, Math.PI);
    label(first + '  站台  Platform', side * 7.1, lobby + 1.61, guideZ - .13, 4.1, Math.PI);
    label(side > 0 ? '←  楼梯 · 扶梯' : '楼梯 · 扶梯  →', side * 7.1, lobby + .73, guideZ - .13, 4.1, Math.PI);
    box(yellow, side * 26, lobby + .035, left + 4.9, .17, .024, 3.4);
    box(yellow, side * 26.5, lobby + .035, left + 3.2, 5, .024, .17);
    for (const z of [left + 3.2, right - 3.2]) {
      if (z > center && codes.length < 2) continue;
      box(yellow, side * 29, lobby + .031, (z + plan.transfers[0].z) / 2, .17, .018, Math.abs(z - plan.transfers[0].z));
      box(yellow, side * 34, lobby + .033, z, 10, .016, .17);
      for (let i = 0; i < 4; i++) box(yellow, side * (34.4 + i * .24), lobby + .047, z, .084, .018, .53);
    }
  }
  const vault = terminal && metal(0xa7b6bc, .44);
  if (vault) {
    const arch = (t: number) => eaves + 5.5 * Math.sin(Math.PI * t);
    for (let i = 0; i < 16; i++) {
      const a = arch(i / 16), b = arch((i + 1) / 16), z = left + span * (i + .5) / 16;
      const length = Math.hypot(span / 16, b - a), angle = -Math.atan2(b - a, span / 16);
      box(i >= 6 && i < 10 ? glass : vault, 0, (a + b) / 2, z, 82, .2, length + .03).rotation.x = angle;
      for (const x of [-39, 39]) {
        const height = (a + b) / 2 - eaves;
        box(glass, x, eaves + height / 2, z, .085, height, span / 16);
        box(frame, x, eaves + height / 2, z, .17, height, .11);
      }
      for (let x = -39; x <= 39; x += 13)
        box(frame, x, (a + b) / 2 - .32, z, .36, .52, length + .1).rotation.x = angle;
    }
    for (const x of [-39, -26, -13, 0, 13, 26, 39]) {
      box(frame, x, eaves + .12, center, .25, .33, span);
      for (const d of [-1, 1]) box(trim, x, eaves + 2.36, center + d * span / 6, .19, .22, Math.hypot(span / 3, 4.5))
        .rotation.x = d * Math.atan(13.5 / span);
    }
    for (const x of [-24, 24]) for (const side of [-1, 1]) {
      const z = center + side * 6.3;
      box(wood, x, lobby + .48, z, 8.2, .14, .65);
      box(frame, x, lobby + .82, z + side * .31, 8.2, .79, .08);
      for (const leg of [-3.6, 0, 3.6]) box(frame, x + leg, lobby + .24, z, .16, .47, .56);
    }
    box(frame, 0, lobby + 5.65, center, 15, 3.9, .38);
    const lanes = line.platformLanesAt(station.id).map(lane => lane + 1).join(' / ');
    for (const [i, text] of [station.name + '站', '站台  ' + lanes + '  Platforms', '↓  乘车  Boarding'].entries())
      label(text, 0, lobby + 6.86 - i * 1.22, center - .21, 6.1, Math.PI, '#162638');
    for (const x of [-6, 6]) box(frame, x, lobby + 10.2, center, .12, 5.6, .14);
  } else {
    for (const side of [-1, 1]) {
      for (const z of [left + 10.45, right - 5.5]) {
        const x = side * 19;
        box(wood, x, lobby + .49, z, 6.7, .14, .72);
        for (const offset of [-2.8, 0, 2.8]) box(frame, x + offset, lobby + .22, z, .21, .44, .56);
      }
      box(silver, 0, eaves + .08, center + side * (span / 4 + .86), 79, .29, span / 2 - 1.54);
      box(trim, 0, eaves + .34, center + side * 1.63, 79, .32, .17);
    }
    box(glass, 0, eaves + .38, center, 79, .12, 3.19);
  }
  for (let x = -35; x <= 35; x += 7) {
    box(frame, x, eaves - .31, center, .21, .32, span);
    box(light, x, eaves - .49, center, .13, .05, span - 1);
  }
  batchMeshes(structure);
  if (vault) for (const part of structure.children) if (part instanceof Mesh && part.material === vault) part.name = 'rail-vault';
  if (bend) bendPlatformMeshes(structure, bend, rise);
  for (const mesh of structure.children) if (mesh instanceof Mesh && mesh.material === tile) mesh.name = 'rail-lobby';
  hall.add(structure);
  parent.add(hall);
  return (state?: StationTransit) => { for (const update of animate) update(state); };
}

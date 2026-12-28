import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import { batchMeshes } from '../aviation/model-utils.js';
import { bendPlatformMeshes } from './MetroStationKit';
import type { MetroLine, MetroStation } from './MetroLine';

type Sign = (label: string, width: number, height: number, background?: string) => Mesh | undefined;

export function stationHall(line: MetroLine, station: MetroStation, sign: Sign): Group {
  const hall = new Group(), structure = new Group(), plan = line.hallPlan(station);
  const terminal = line.geometry.stationStyle === 'terminal', { left, right, openings, liftZ } = plan;
  const at = station.x, level = line.hallY(at), floor = line.platform(station).y, span = right - left, center = (left + right) / 2;
  const { lobby, street } = plan, eaves = lobby + (terminal ? 7.8 : 4.85);
  const { rise } = plan;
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
    const treads = kind === 'exit' ? powered ? escalators : steps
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
    box(trim, x2, level + 2.9, gap.z, .1, .78, 3.67);
    const post = lobby - level - 3.26;
    for (const side of [-1, 1]) box(silver, x2, lobby - post / 2, gap.z + side * 1.42, .045, post, .045);
    label('↓  站台  Platform', x2 + signX * .06, level + 2.9, gap.z, 3.6, signX * Math.PI / 2);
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
    label('↑  大厅 · 出口  Exit', from, level + 3.04, z, 3.7, -side * Math.PI / 2, '#10644e');
    label('↓  检票 · 站台', to, lobby + 3.04, z, 3.7, side * Math.PI / 2);
    for (const across of [left + 6, right - 4.5]) {
      box(frame, side * 19, lobby - .5, across, 36, .18, .46);
      box(light, side * 19, lobby - .61, across, 35, .065, .32);
    }
  }

  const shaft = lobby - floor + 3.1;
  box(glass, -1.55, floor + shaft / 2, liftZ, 2.12, shaft, 2.02, 'rail-lift');
  for (const dx of [-1, 1]) for (const dz of [-.95, .95])
    box(frame, -1.55 + dx, floor + shaft / 2, liftZ + dz, .1, shaft, .1);
  for (const y of [floor, level, lobby]) {
    for (const dx of [-.43, .43]) box(silver, -1.55 + dx, y + 1.12, liftZ + 1.02, .84, 2.19, .04);
    label('无障碍电梯', -1.55, y + 2.5, liftZ + 1.05, 1.98);
  }
  const service = left + 2.6;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (26.5 + i * 1.25);
      box(trim, x, level + 1.04, service, 1.12, 2.02, .87);
      box(frame, x, level + 1.41, service + .45, .92, .66, .075);
      box(light, x, level + 1.49, service + .49, .72, .35, .02);
      box(dark, x, level + .84, service + .52, .68, .084, .26);
    }
    label('自助售票', side * 28.4, level + 2.68, service + .48, 3.2);
  }
  for (const [x, name, text] of [[-19, 'rail-ticket-office', '售票处  Tickets'], [19, 'rail-restroom', '卫生间  WC']] as const) {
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
    const x = side * 5.8;
    box(silver, x, level + .48, left + 4, 1.38, .92, 4.1, 'rail-security');
    box(frame, x, level + 1.53, left + 4, 1.83, 1.15, 1.95);
    box(dark, x, level + 1.41, left + 4, 1.23, .86, 2.02);
    for (const side of [-1, 1]) {
      box(dark, x, level + .96, left + 4 + side * 1.52, 1.16, .08, 1.08);
      for (let i = 0; i < 6; i++) box(frame, x + i * .19 - .48, level + 1.41, left + 4 + side * 1.02, .024, .81, .023);
    }
    box(mint, x, level + 1.94, left + 5, 1.43, .045, .025);
    for (const edge of [.92, 2.46]) box(trim, x + side * edge, level + 1.22, left + 4, .12, 2.4, .51);
    box(silver, x + side * 1.69, level + 2.46, left + 4, 1.69, .18, .51);
  }
  label('安检  Security', 0, level + 3.36, left + 4.3, 4.6, Math.PI);
  for (let i = -4; i <= 4; i++) {
    const x = i * 1.68;
    box(silver, x, level + .56, left + 8, .42, 1.07, 1.95, i === 0 ? 'rail-gates' : undefined);
    box(frame, x, level + 1.14, left + 8, .46, .095, 1.99);
    box(mint, x, level + 1.196, left + 7.32, .21, .025, .32);
    box(dark, x, level + .75, left + 7, .33, .4, .06);
    box(mint, x, level + .76, left + 6.96, .19, .09, .025);
    if (i < 4) box(glass, x + .49, level + .69, left + 8.24, .56, .73, .045);
  }
  box(frame, 0, level + 3.05, left + 8, 5.3, 1.18, .2);
  for (const x of [-2, 2]) box(frame, x, level + 4.27, left + 8, .075, 1.5, .075);
  label('检票口  Gates', 0, level + 3.05, left + 7.89, 4.96, Math.PI);
  label('出站  ↑  大厅', 0, level + 3.05, left + 8.11, 4.96, 0, '#10644e');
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
    for (const [i, f] of flights.entries()) {
      const x = i % 2 ? 57.5 : 40.5;
      box(stone, side * x, f.top - .17, z, 3.02, .34, 5.52);
      box(yellow, side * x, f.top + .022, z, .18, .024, 4.98);
      for (const edge of [-2.7, 2.7]) {
        box(glass, side * x, f.top + .54, z + edge, 3, 1.06, .07);
        box(frame, side * x, f.top + 1.08, z + edge, 3, .09, .11);
      }
      if (!i) {
        box(glass, side * 42, f.top + .54, z + 1.36, .08, 1.06, 2.66);
        box(frame, side * 42, f.top + 1.08, z + 1.36, .1, .09, 2.72);
      } else {
        const edge = side * (i % 2 ? 59 : 39);
        box(glass, edge, f.top + .54, z, .08, 1.06, 5.4);
        box(frame, edge, f.top + 1.08, z, .12, .09, 5.43);
        box(light, side * x, f.top - .38, z, .23, .065, 4.78);
      }
      flight(f.from, f.to, f.top, f.bottom, f.z - .58, 1.51, false, 'exit');
      flight(f.from, f.to, f.top, f.bottom, f.z + .75, 1.15, true, 'exit');
    }
    const height = lobby - street;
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
    box(yellow, side * 60.2, street + .025, z - 1.35, 7.6, .018, .22);
    box(trim, side * 61.5, street + 3.69, z, 4.8, .26, 5.98, 'rail-exit');
    for (const dz of [-2.72, 2.72]) {
      box(glass, side * 61.45, street + 1.78, z + dz, 4.4, 3.5, .08);
      for (const dx of [59.24, 61.45, 63.65]) box(frame, side * dx, street + 1.78, z + dz, .16, 3.6, .16);
    }
    box(light, side * 61.5, street + 3.49, z, 4.46, .09, .32);
    box(frame, side * 63.84, street + 3.22, z, .13, 1, 5.65);
    label(code + '  ' + station.name + '站', side * 63.92, street + 3.22, z, 4.72, side * Math.PI / 2);
    label('出口  ' + code + '  Exit', side * 38.75, lobby + 3.16, z, 4.4, -side * Math.PI / 2, '#10644e');
    box(trim, side * 39, lobby + 3.16, z, .23, 1.05, 5.86);
    for (const dz of [-2.78, 2.78]) box(frame, side * 39, lobby + 1.86, z + dz, .22, 3.8, .22);
  }
  for (const z of [left, right]) {
    for (let x = -39; x <= 39; x += 6) {
      box(frame, x, (eaves + level) / 2, z, .25, eaves - level, .28);
      if (x < 39 && (z === right || Math.abs(x + 3) > 5))
        box(glass, x + 3, (eaves + level) / 2, z, 5.85, eaves - level, .08);
    }
    box(trim, 0, eaves - .23, z, 78.5, .48, .45);
    box(light, 0, eaves - .55, z, 78.4, .09, .3);
    label(station.name + (terminal ? '站  RAIL' : '  地铁站'), 0, eaves - .75, z + (z === left ? -.28 : .28), 7.4, z === left ? Math.PI : 0);
  }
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
    const guideZ = left + 9.6;
    box(frame, side * 7.1, lobby + 1.55, guideZ, 4.42, 3.06, .23);
    box(trim, side * 7.1, lobby + .19, guideZ, 4.64, .38, .56);
    label('出口导览  Exit ' + codes.join(' · '), side * 7.1, lobby + 2.51, guideZ + .13, 4.1, 0, '#10644e');
    label((side > 0 ? '→  ' : '←  ') + '大厅 · 街道', side * 7.1, lobby + 1.61, guideZ + .13, 4.1);
    label('↓ 检票  |  ↓↓ 站台', side * 7.1, lobby + .73, guideZ + .13, 4.1);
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
  return hall;
}

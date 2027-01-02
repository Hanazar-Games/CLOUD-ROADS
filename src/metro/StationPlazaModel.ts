import { BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, SRGBColorSpace, type Group, type Material } from 'three';
import { roadsterShellGeometry } from '../vehicle/VehicleGeometry';
import { stationRampModel } from './StationRampModel';
import { GARAGE_HEIGHT_LIMIT } from './StationRamp';
import type { MetroLine } from './MetroLine';

type Box = (material: Material, x: number, y: number, z: number, w: number, h: number, d: number) => Mesh;
type Label = (text: string, x: number, y: number, z: number, width: number, angle?: number, bg?: string, height?: number) => void;

// Both decks share one atlas and a single batch of pavement decals.
function bayNumbers({ parking }: ReturnType<MetroLine['hallPlan']>, structure: Group) {
  if (typeof document === 'undefined') return;
  const atlas = document.createElement('canvas');
  atlas.width = 1024;
  atlas.height = 512;
  const ctx = atlas.getContext('2d');
  if (!ctx) return;
  ctx.font = 'bold 43px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const points: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const { y, slots } of parking) for (const [j, s] of slots.entries()) {
    const column = j % 4, row = Math.floor(j / 4);
    if (y === parking[0].y) {
      ctx.fillStyle = j < 20 ? '#166476' : '#3a5094';
      ctx.fillRect(column * 256, row * 51, 256, 51);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(s.code, column * 256 + 128, row * 51 + 26);
    }
    const n = points.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      points.push(s.x + (.5 - u) * 2, y + .021, s.z - 3.2 + (.5 - v) * .63);
      uv.push((column + .01 + .98 * u) / 4, 1 - (row * 51 + 1 + v * 49) / 512);
    }
    indices.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const map = new CanvasTexture(atlas);
  map.colorSpace = SRGBColorSpace;
  structure.add(new Mesh(geometry, new MeshBasicMaterial({ map })));
}

export function stationPlazaModel(plan: ReturnType<MetroLine['hallPlan']>, structure: Group, box: Box, label: Label,
  materials: Record<'stone' | 'silver' | 'frame' | 'light' | 'trim' | 'yellow' | 'dark' | 'wood' | 'foliage', Material>) {
  const { stone, silver, frame, light, trim, yellow, dark, wood, foliage } = materials;
  const { plaza, garage, street, left, parkingLifts, carLift, path, ramp } = plan;
  const { half, front, back, clearance, deep } = garage;
  const [upper, lower] = plan.parking;
  const decks = upper.name + ' / ' + lower.code;
  const { y, curb, elevated } = plaza;
  const shell = roadsterShellGeometry().scale(.94, 1.24, 1.095);
  const windows = new BoxGeometry(1.74, .53, 3.22);
  const points = windows.attributes.position;
  for (let i = 0; i < points.count; i++) if (points.getY(i) > 0) {
    points.setX(i, points.getX(i) * .86);
    points.setZ(i, points.getZ(i) * .7);
  }
  windows.computeVertexNormals();
  const wheel = new CylinderGeometry(.32, .32, .24, 14).rotateZ(Math.PI / 2);
  const rim = new CylinderGeometry(.19, .19, .025, 12).rotateZ(Math.PI / 2);
  const reflector = new MeshBasicMaterial({ color: 0xbb3731 });
  const vehicle = (x: number, y: number, z: number, body: Material, taxi = false) => {
    const shape = (geometry: BufferGeometry, material: Material, a: number, h: number, b: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x + (taxi ? a : b), y + h, z + (taxi ? b : a));
      mesh.rotation.y = taxi ? -Math.PI / 2 : Math.PI;
      structure.add(mesh);
    };
    const part = (material: Material, a: number, h: number, b: number, length: number, height: number, width: number) =>
      box(material, x + (taxi ? a : b), y + h, z + (taxi ? b : a), taxi ? length : width, height, taxi ? width : length);
    part(dark, 0, .28, 0, 4.36, .19, 1.74);
    if (taxi) shape(shell, body, 0, .815, 0);
    else part(body, 0, .62, 0, 4.65, .56, 1.86);
    shape(windows, frame, -.12, 1.145, 0);
    part(body, -.12, 1.42, 0, 2.3, .075, 1.51);
    for (const side of [-1, 1]) {
      for (const axle of [-1.44, 1.44]) {
        shape(wheel, dark, axle, .32, side * .858);
        shape(rim, silver, axle, .32, side * .98);
      }
      part(light, 2.3, .69, side * .59, .08, .125, .45);
      part(reflector, -2.31, .75, side * .62, .076, .105, .46);
      const pillar = part(body, -.2, 1.145, side * .816, .09, .54, .04);
      if (taxi) {
        pillar.rotation.x = -side * .22;
        part(frame, 0, .71, side * .931, 3.67, .1, .028);
        part(silver, -.6, .82, side * .92, .16, .04, .035);
        part(silver, .6, .82, side * .92, .16, .04, .035);
        part(frame, 1.02, .99, side * .97, .21, .14, .21);
        label('TAXI', x, y + 1.58, z + side * .136, .67, side < 0 ? Math.PI : 0, '#996117', .22);
      } else pillar.rotation.z = side * .22;
    }
    part(frame, -2.324, .53, 0, .04, .095, 1.63);
    part(silver, -2.334, .685, 0, .026, .135, .45);
    if (taxi) {
      part(light, 0, 1.58, 0, .72, .24, .26);
      part(dark, 2.326, .66, 0, .04, .2, .67);
      part(silver, 2.33, .456, 0, .05, .06, 1.38);
      part(frame, 2.356, .5, 0, .02, .134, .44);
    }
  };

  const [west, east] = parkingLifts;
  const openings = (w: number) => [[-w, west.x - 1.12], [west.x + 1.12, -1.12], [1.12, east.x - 1.12], [east.x + 1.12, w]];
  const sidewalk = (h: number, width: number) => {
    for (const [a, b] of openings(width))
      box(stone, (a + b) / 2, h - .19, left - 1.08, b - a, .46, 2.16);
    box(stone, 0, h - .19, left - 2.83, width * 2, .46, 1.34);
    box(yellow, 0, h + .049, left - 2.54, width * 2 - 2, .018, .17);
  };
  sidewalk(street, 68);
  if (elevated) {
    sidewalk(y, half);
    for (const { x, z, w, d } of plaza.barriers) {
      box(frame, x, y + .48, z, w, .96, d);
      box(light, x, y + 1, z, w, .08, d);
    }
    for (const side of [-1, 1]) {
      box(silver, side * 21, y + 3.74, left - 1.75, 30, .2, 3.2);
      box(light, side * 21, y + 3.61, left - 3.3, 30, .06, .12);
      for (const x of [9, 15, 21, 27, 33]) box(frame, side * x, y + 1.82, left - .34, .24, 3.64, .24);
      for (const x of [9, 27]) box(stone, side * x, (street + y) / 2, left - .75, .85, y - street, .95);
    }
  }
  box(dark, 0, y - .21, (front + curb) / 2, 2 * plaza.half, .42, curb - front);
  for (const { x, z, d } of plaza.seats) {
    box(frame, x, y + .25, z, 3.06, .38, .52);
    box(wood, x, y + .8, z + .3, 3.06, .55, .1);
    for (let i = -1; i <= 1; i++) box(wood, x, y + .48, z + .21 * i, 3.06, .09, .18);
    for (const side of [-1, 1]) {
      box(stone, x + side * 1.82, y + .34, z, .66, .64, d);
      box(foliage, x + side * 1.82, y + .92, z, .62, .55, .68);
      box(light, x + side * 1.82, y + .21, z - .38, .46, .06, .03);
    }
  }
  for (let x = -34; x <= 34; x += 2) box(x % 4 ? yellow : frame, x, y + .05, curb, 2, .1, .14);
  for (let i = -4; i <= 4; i++) box(stone, i * .72, y + .043, (front + curb) / 2, .38, .018, curb - front - .4);
  for (const taxi of plaza.taxis) {
    vehicle(taxi.x, y, taxi.z, yellow, true);
    if (deep) {
      const side = Math.sign(taxi.x);
      box(frame, taxi.x, y + 3.86, left - 5.08, 12.5, .2, 3.68);
      box(yellow, taxi.x, y + 3.85, left - 6.95, 12.55, .23, .12);
      for (let j = -9; j <= 9; j++) {
        box(wood, taxi.x + j * .63, y + 3.72, left - 5.09, .12, .12, 3.45);
        box(j % 2 ? yellow : frame, taxi.x + j * .63, y + 2.57, left - 6.86, .63, .13, .14);
      }
      for (const dx of [-5.4, 5.4]) {
        box(light, taxi.x + dx, y + 3.64, left - 5.12, .14, .06, 3.36);
        box(frame, taxi.x + dx, y + 3.56, left - 6.86, .06, .48, .06);
      }
      box(frame, taxi.x, y + 3.1, left - 6.86, 12.4, .94, .16);
      label('1F   TAXI STAND', taxi.x + side * 2.95, y + 3.1, left - 6.96, 5.8, Math.PI, '#8a5018', .82);
      label(side < 0 ? '上客区  ·  01' : '下客区  ·  02', taxi.x - side * 2.95, y + 3.1, left - 6.96, 5.8, Math.PI, '#123547', .82);
      label('进站  ·  B1  安检', taxi.x, y + 3.1, left - 6.76, 5.7, 0, '#10644e', .82);
      for (let i = 0; i < 5; i++)
        box(yellow, side * (6 + i * 4.7), y + .02, left - 8.6, 2.35, .02, .13);
    }
    const door = Math.sign(taxi.x) * plaza.door;
    box(frame, door, y + 3.03, left - .18, 5.86, .84, .32);
    label('站前广场  ·  TAXI', door, y + 3.03, left + .01, 5.5, 0, '#10644e', .76);
    label('进站  ↑', door, y + 3.03, left - .36, 5.5, Math.PI, '#16405a', .76);
    box(yellow, door, y + .053, path, .16, .014, 4);
    for (const end of [7.2, 14.4, 21.6]) box(yellow, Math.sign(taxi.x) * end, y + .046, taxi.z, .12, .012, 2.96);
    box(yellow, Math.sign(taxi.x) * 14.4, y + .046, taxi.z - 1.48, 14.5, .012, .12);
    for (const dx of [-1, 1]) box(silver, taxi.x + dx * 2.7, y + 3.49, left - 3.31, .06, .28, .06);
  }
  box(frame, -8.7, y + 2.91, left - 3.32, 3.6, .76, .15);
  label('车库 ' + upper.code + ' / ' + lower.code + '  →', -8.7, y + 2.91, left - 3.41, 3.38, Math.PI, '#184d86', .62);
  for (const h of plan.carStops) {
    if (h === undefined) continue;
    const { x, z, w, d } = carLift;
    box(silver, x, h + .017, z, w, .03, d);
    box(frame, x, h + 2.7, path - .48, .12, .6, 2.42);
    label('P  ·  汽车升降台', x - .07, h + 2.7, path - .48, 2.32, -Math.PI / 2, '#174378', .54);
    for (const sign of [-1, 1]) {
      box(yellow, x, h + .04, z + sign * (d / 2 - .09), w, .015, .18);
      for (let i = -3; i <= 3; i++) box(frame, x + i, h + .043, z + sign * 2.16, .44, .015, .18);
      box(silver, x, h + 3.32, path - .48 + sign * .66, .055, .66, .055);
    }
  }

  structure.add(stationRampModel(ramp, clearance));
  const noEntry = new CylinderGeometry(.3, .3, .026, 20).rotateX(Math.PI / 2);
  for (const [i, stop] of ramp.stops.entries()) {
    const h = stop.y, { gate } = ramp;
    const bg = i === 2 ? '#8a4929' : '#164976';
    const title = i ? plan.parking[i - 1].name : '限高 ' + GARAGE_HEIGHT_LIMIT + ' m';
    const turn = i === 2 ? '←  出口  ·  ' + upper.name : i ? '←  出口    ' + lower.name + '  →' : decks + '  →';
    for (const side of [-1, 1]) {
      const x = ramp.x + side * ramp.half;
      box(frame, x, h + 1.59, gate, .28, 3.18, .28);
      for (let j = 0; j < 3; j++) box(yellow, x, h + .35 + j * .36, gate, .32, .16, .32);
      box(light, x - side * .25, h + 1.78, gate, .045, 1.45, .11);
      const lane = ramp.x + side * 3.35;
      box(light, lane, h + .02, gate, .19, .023, 2.8);
      for (const s of [-1, 1])
        box(light, lane + .32 * s, h + .02, gate - side, .17, .023, 1.13).rotation.y = s * side * .67;
      const disk = new Mesh(noEntry, reflector);
      disk.position.set(lane, h + 3, gate - side * .12);
      structure.add(disk);
      box(light, lane, h + 3, gate - side * .14, .44, .1, .014);
    }
    box(yellow, ramp.x, h + .02, gate, .15, .02, 5.4);
    box(frame, ramp.x, h + 3, gate, ramp.half * 2, .75, .2);
    box(light, ramp.x, h + 2.6, gate, ramp.half * 2, .06, .2);
    label(title, ramp.x, h + 3, gate + .11, 3.28, 0, bg, .67);
    label(i ? turn : 'P  ·  ' + decks + '  ↓', ramp.x + 4.5, h + 3, gate + .11, 5.38, 0, i ? '#10644e' : bg, .67);
    label(i ? '↑  ' + title + '  ·  A / B' : '↑  出口  ·  站前路', ramp.x - 4.5, h + 3, gate - .11, 5.38, Math.PI, i ? bg : '#10644e', .67);
    label(i ? '←  公共电梯' : elevated ? '←  汽车升降台' : '←  站前广场', ramp.x, h + 3, gate - .11, 3.28, Math.PI, '#10644e', .67);
    const inner = ramp.z + ramp.inner + .09;
    for (const s of [-1, 1]) box(frame, ramp.x + s * 1.55, h + .61, inner, .12, 1.22, .13);
    box(frame, ramp.x, h + 1.8, inner, 4.68, 1.14, .14);
    label(turn, ramp.x, h + 1.8, inner + .08, 4.5, 0, bg, .86);
    if (i) for (const side of [-1, 1]) {
      const x = ramp.x + side * (ramp.half - .03);
      label(plan.parking[i - 1].name, x, h + 1.68, gate - 1.5, 2.3, -side * Math.PI / 2, bg, .62);
    }
  }
  bayNumbers(plan, structure);
  for (const [i, floor] of plan.parking.entries()) {
    const { y, name, columns, slots } = floor, stripe = i ? wood : trim;
    const slab = (h: number, material: Material) => {
      for (const [a, b] of [[-half, west.x - 1.12], [west.x + 1.12, east.x - 1.12], [east.x + 1.12, half]])
        box(material, (a + b) / 2, h, (front + back) / 2, b - a, .32, back - front);
      for (const lift of parkingLifts) for (const [a, b] of [[front, left - 2.16], [left, back]])
        box(material, lift.x, h, (a + b) / 2, 2.24, .32, b - a);
    };
    slab(y - .16, silver);
    slab(y + clearance + .16, stone);
    for (const { x, z, w, d } of [...plan.walls, ...columns]) {
      box(stone, x, y + clearance / 2, z, w, clearance, d);
      box(stripe, x, y + 1.63, z, w + .03, .76, d + .03);
      box(frame, x, y + .27, z, w + .036, .54, d + .036);
    }
    for (const [j, s] of slots.entries()) {
      if (s.occupied) vehicle(s.x, y, s.z, [silver, wood, trim, stone, dark][j % 5]);
      box(light, s.x - 1.5, y + .01, s.z, .075, .016, 5.4);
      if (j % 20 === 19) box(light, s.x + 1.5, y + .01, s.z, .075, .016, 5.4);
      box(light, s.x, y + .01, s.z + 2.7, 3, .016, .075);
      for (const side of [-1, 1]) {
        box(light, s.x + side * 1.22, y + .01, s.z - 2.7, .56, .016, .11);
        box(frame, s.x + side * .76, y + .048, s.z + 1.98, .62, .096, .18);
        box(yellow, s.x + side * .76, y + .101, s.z + 1.98, .29, .012, .18);
      }
    }
    for (let x = deep ? -60 : -30; x <= half; x += 15) {
      box(frame, x, y + 3.32, (front + back) / 2, .38, .32, back - front);
      for (const z of deep ? [front + 6, left + 3, back - 3] : [front + 7, left + 6, (left + back) / 2, back - 6])
        box(light, x, y + 3.13, z, .24, .06, 3.8);
    }
    for (const dz of [2.4, 3]) box(stripe, 0, y + 3.07, front + dz, 2 * half, .16, .16);
    for (let x = deep ? -60 : -30; x <= half - 2; x += 6) {
      box(light, x, y + 3.07, front + 1.2, 4.6, .08, .2);
      box(frame, x, y + 3.21, front + 2.7, .14, .54, .96);
      box(stone, x, y + .01, front + 4.5, 2.7, .016, .13);
    }
    const aisle = deep ? left + 3.72 : (left + back) / 2;
    for (const side of [-1, 1]) {
      const x = side * (deep ? 27 : 33.4);
      box(yellow, x, y + .012, (left + aisle) / 2, .13, .02, aisle - left);
      for (let j = 0; j < 9; j++) box(light, x + (j - 4) * .68, y + .012, aisle - 4.6, .34, .02, 2.2);
      for (const dx of deep ? [-51, -24, 0, 24, 51] : [-16, 0, 16]) {
        const z = aisle + side * 2.25;
        box(light, dx, y + .016, z, 2.7, .019, .19);
        for (const d of [-1, 1])
          box(light, dx + side * .92, y + .016, z + d * .32, 1.12, .019, .19).rotation.y = side * d * .65;
      }
      for (let j = 0; j < (deep ? 15 : 7); j++) box(light, side * (2 + 4 * j), y + .011, aisle, 2.3, .016, .11);
      for (const [j, bay] of [slots[0], slots[20]].entries()) {
        const boardX = side * 11 + (deep ? (j ? 31 : -31) : 0);
        const before = bay.z - 5.7;
        for (const d of [-1, 1]) box(silver, boardX + d * 1.8, y + 3.27, before, .045, .48, .045);
        box(frame, boardX, y + 2.82, before, 5.4, .67, .11);
        box(light, boardX, y + 2.47, before, 4.9, .034, .13);
        label(j ? 'B01–B20' : 'A01–A20', boardX, y + 2.82, before - .063, 5.25, Math.PI, j ? '#3a5094' : '#166476', .58);
        label(side < 0 ? '←  出口  ·  盘旋车道' : '汽车升降台  →', boardX, y + 2.82, before + .063, 5.25, 0, '#10644e', .58);
      }
    }
    for (const { x, z } of columns) {
      for (const h of [.26, .56, .86]) box(yellow, x, y + h, z, .71, .12, .71);
    }
    if (deep) for (const lift of parkingLifts) {
      box(frame, lift.x, y + 1.65, front + .16, 8.5, 1.82, .09);
      label(name + '  ·  车位指引', lift.x, y + 2.02, front + .22, 8.28, 0, i ? '#8a4929' : '#164976', .96);
      label('←  A01–A20      B01–B20  →', lift.x, y + 1.18, front + .22, 8.28, 0, '#123547', .7);
    }
    for (const x of deep ? [-48, -15, 15, 48] : [-12, 0, 20]) {
      label(name, x, y + 1.63, front + .15, 5.6, 0, i ? '#8a4929' : '#164976', .92);
      label(name + (deep && x < 0 ? '  ·  A01–A20' : '  ·  B01–B20'), x, y + 1.63, back - .15, 6, Math.PI, i ? '#8a4929' : '#164976', .92);
    }
    for (const side of [-1, 1]) {
      box(yellow, side * 17.5, y + .012, left - 3.08, 26, .02, .14);
      for (let j = 0; j < 6; j++) box(light, side * 6, y + .017, left - 3.85 - j * .69, 2.4, .02, .34);
    }
    for (const lift of parkingLifts) {
      box(frame, lift.x, y + 2.96, left - 2.11, 3.2, .52, .1);
      label('公共电梯  ·  ' + (lift.ticket !== lift.top ? '站前广场 / 售票口' : lift.x < 0 ? '站前广场' : '售票口'), lift.x, y + 2.96, left - 2.18, 3, Math.PI, '#10644e', .46);
    }
    const guide = ['公共电梯', '站前广场  ·  TAXI', plan.floors.lobby + '  售票口  ·  安检',
      '检票后换乘  ·  候车厅 / 站台', ...plan.parking.map(p => p === floor ? p.name + '  ·  当前层' : p.name)];
    box(frame, 0, y + 1.6, plan.guide.z, plan.guide.w, 3.2, plan.guide.d);
    for (const [j, text] of guide.entries())
      label(text, 0, y + 2.83 - j * .49, left - 1.14, 4.18, Math.PI, j === i + 4 ? (i ? '#8a4929' : '#136e70') : j === 3 ? '#624526' : '#164155', .45);
  }
}

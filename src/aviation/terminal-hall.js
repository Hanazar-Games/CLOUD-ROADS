import * as THREE from 'three';
import { HUB_LAYOUT } from './airport-layout.js';
import { batchMeshes } from './model-utils.js';

export const lift = { x: HUB_LAYOUT.stationX + 7.03, z: HUB_LAYOUT.stationZ, floor: .4 };
export const inHall = (x, z) => x >= 798 && x < 926 && Math.abs(z + 500) <= 76;
export const isMainTerminal = building => building.x === 930 && building.z === -500;
const fixture = (kind, x, z, width, depth) => ({ kind, x, z, width, depth });
export const terminalFixtures = [
  fixture('wall', 1003, -500, 154, 152),
  fixture('lift', lift.x, lift.z, 2.2, 4.4),
  ...[-1, 1].flatMap(side => [
    fixture('wall', 939, -500 + side * 463, 282, 774),
    fixture('window', 798, -500 + side * 41, .22, 70),
    fixture('belt', 895, -500 + side * 39, 9, 31),
    ...[810, 842, 874, 906].flatMap(x => [11, 61].map(offset => fixture('column', x, -500 + side * offset, 1.1, 1.1))),
    ...[821, 835, 880, 909].flatMap(x => [20, 32, 44, 56].map(offset => fixture('seats', x, -500 + side * offset, 1.65, 6.2))),
    ...Array.from({ length: 8 }, (_, i) => fixture('desk', 854, -500 + side * (14 + i * 6), 2.4, 4.6)),
    ...[0, 4, 8, 12].map(offset => fixture('scanner', 869, -500 + side * (2 + offset), 4.6, 1.55)),
  ]),
];

export function buildTerminalHall(root, box, height) {
  const hall = new THREE.Group(), belts = new THREE.Group();
  hall.name = 'airport-check-in-hall'; belts.name = 'airport-baggage-claim';
  const boards = new THREE.Group();
  const canvas = typeof document !== 'undefined' && document.createElement('canvas');
  if (canvas) { canvas.width = 768; canvas.height = 112 * 12; }
  const ctx = canvas && canvas.getContext('2d');
  const signs = ctx && new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) });
  if (signs) signs.map.colorSpace = THREE.SRGBColorSpace;
  const label = (x, y, z, width, text, facing = -1) => {
    if (!ctx) return;
    const row = boards.children.length;
    if (y > 4.3 && x < 925) {
      const h = 15.6 - y - width / 12;
      for (const side of [-1, 1]) box(hall, 'metal', x, 15.6 - h / 2, z + side * width * .32, .075, h, .075);
    }
    ctx.fillStyle = '#0a283b'; ctx.fillRect(0, 0, 768, 112);
    ctx.fillStyle = '#ffca56'; ctx.fillRect(0, 0, 14, 112);
    ctx.fillStyle = '#f4faff'; ctx.font = 'bold 54px sans-serif';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(text, 385, 56, 725);
    ctx.translate(0, 112);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 6), signs);
    const uv = board.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / 12);
    board.position.set(x, y, z); board.rotation.y = facing * Math.PI / 2;
    boards.add(board);
  };
  box(hall, 'concrete', 862, (height + 13) / 2, -500, 128, height - 19, 152);
  box(hall, 'stone', 862, lift.floor - .09, -500, 128, .18, 152);
  for (let x = 802; x < 926; x += 8) {
    box(hall, 'metal', x, 15.51, -500, .48, .92, 152);
    for (let z = -572; z < -425; z += 8) {
      box(hall, 'light', x, 15, z, .34, .12, 6.5);
      box(hall, 'metal', x, lift.floor + .005, z, .025, .01, 8);
    }
  }
  for (let z = -576; z <= -424; z += 8) box(hall, 'metal', 862, lift.floor + .005, z, 128, .01, .026);
  for (const side of [-1, 1]) {
    box(hall, 'yellow', 862, lift.floor + .016, -500 + side * 1.2, 128, .016, .12);
    for (const end of [-1, 1]) {
      const z = -500 + side * 75.8;
      box(hall, 'metal', 862 + end * 30, 4.5, z, 59.8, 8.2, .2);
      box(hall, 'glass', 862 + end * 30, 4.7, z - side * .15, 59.7, 6.7, .14);
      for (let i = 0; i <= 10; i++) box(hall, 'white', 862 + end * (i * 6), 4.7, z - side * .24, .11, 6.7, .13);
    }
    label(850, 4.8, -500 + side * 18, 10, '值机柜台   Check-in');
    label(887, 5.2, -500 + side * 39, 10, '行李提取   Baggage');
    label(925.8, 6, -500 + side * 20, 14, side > 0 ? 'B 01–12   登机口' : 'A 01–12   登机口');
  }
  label(811, 5.1, -500, 12, '↑ 出发   Departures');
  label(845.74, 3.74, -500, 4.2, '↓ 地铁   Metro');
  label(848.06, 3.74, -500, 4.2, '↓ 地铁   Metro', 1);
  label(867, 4.6, -500, 9, '安检   Security');
  label(801, 4.5, -500, 9, '出口   Exit', 1);
  label(842, 5.6, -500, 9, 'T1   云海国际机场', 1);
  if (signs) root.add(batchMeshes(boards));
  for (const { kind, x, z, width, depth } of terminalFixtures) {
    if (kind === 'wall') box(hall, 'concrete', x, (height - 3) / 2, z, width, height - 3, depth);
    if (kind === 'window') {
      box(hall, 'pane', x, 2.75, z, width, 5, depth);
      for (let i = -35; i <= 35; i += 5) box(hall, 'metal', x, 2.75, z + i, .34, 5.2, .14);
    }
    if (kind === 'column') {
      box(hall, 'white', x, 8, z, width, 16, depth);
      box(hall, 'metal', x, .9, z, 1.2, 1.2, 1.2);
      for (const side of [-1, 1]) box(hall, 'white', x, 13, z + side * 1.9, .66, 6, .56).rotation.x = side * .78;
    }
    if (kind === 'lift') {
      box(hall, 'dark', x, 2.58, z, width, 4.5, depth);
      for (const side of [-1, 1]) {
        for (const dz of [-.62, .62]) box(hall, 'metal', x + side * 1.11, 1.7, z + dz, .045, 2.72, 1.2);
        box(hall, 'yellow', x + side * 1.12, 1.56, z + 1.6, .05, .47, .19);
      }
    }
    if (kind === 'seats') {
      box(hall, 'shadow', x, lift.floor + .012, z, 1.86, .015, 6.31);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 8; i++) {
          const seat = z + (i - 3.5) * .77;
          box(hall, 'glass', x + side * .42, .8, seat, .68, .12, .7);
          box(hall, 'glass', x + side * .1, 1.14, seat, .11, .68, .7).rotation.z = side * .12;
          box(hall, 'metal', x + side * .34, 1, seat + .36, .52, .08, .055);
        }
        box(hall, 'dark', x, .56, z + side * 2.25, 1.3, .45, .12);
      }
    }
    if (kind === 'desk') {
      box(hall, 'shadow', x, lift.floor + .012, z, width + .46, .015, depth + .36);
      box(hall, 'white', x, .9, z, width, 1.12, depth);
      box(hall, 'glass', x - 1.21, 1.1, z, .04, .35, depth);
      box(hall, 'dark', x, 1.51, z, 2.55, .12, depth);
      box(hall, 'metal', x, 3.2, z, .17, 2.75, .17);
      box(hall, 'metal', x, 10, z, .084, 10.2, .084);
      box(hall, 'screen', x, 2.1, z, .12, .68, 1.2);
      box(hall, 'dark', x, 4.3, z, .32, 1.4, 4.4);
      box(hall, 'screen', x - .18, 4.3, z, .05, 1.18, 4.1);
      for (let i = 0; i < 3; i++) box(hall, 'light', x - .22, 4.6 - i * .28, z, .03, .06, 3.4 - i * .45);
    }
    if (kind === 'scanner') {
      box(hall, 'metal', x, .85, z, width, 1, depth);
      box(hall, 'dark', x, 1.46, z, width, .25, depth);
      box(hall, 'white', x, 2, z, 2.15, 1.5, depth);
      box(hall, 'dark', x - 1.09, 1.98, z, .05, .79, 1.14);
      box(hall, 'light', x, 2.82, z, .18, .14, .18);
    }
    if (kind === 'belt') {
      box(belts, 'metal', x, .65, z, width, .62, depth);
      box(belts, 'dark', x, .98, z, width - .32, .14, depth - .32);
      box(belts, 'stone', x, 1.14, z, 5.5, .4, 27.5);
      for (let i = -14; i <= 14; i++) {
        for (const side of [-1, 1]) box(belts, 'metal', x + side * 3.56, 1.06, z + i, 1.44, .035, .045);
        if (i % 3 === 0) {
          const angle = i * .05;
          box(belts, i % 2 ? 'orange' : 'glass', x - 3.5, 1.32, z + i, .8, .48, 1.18).rotation.y = angle;
          box(belts, 'dark', x - 3.5, 1.33, z + i, .815, .5, .1).rotation.y = angle;
          box(belts, 'metal', x - 3.5, 1.61, z + i, .24, .08, .09).rotation.y = angle;
        }
      }
    }
  }
  // Bake the fixed ceiling lighting into vertex colours so all opaque fittings share one draw per room.
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const group of [hall, belts]) {
    for (const part of group.children) {
      if (part.material.transparent) continue;
      const { normal } = part.geometry.attributes, { color, isMeshBasicMaterial } = part.material;
      const colours = new THREE.BufferAttribute(new Float32Array(normal.count * 3), 3);
      for (let i = 0; i < normal.count; i++) {
        const gain = isMeshBasicMaterial ? 1 : .68 + normal.getY(i) * .24 - normal.getX(i) * .1 + normal.getZ(i) * .06;
        colours.setXYZ(i, color.r * gain, color.g * gain, color.b * gain);
      }
      part.geometry.setAttribute('color', colours);
      part.material = lit;
    }
    root.add(batchMeshes(group));
  }
}

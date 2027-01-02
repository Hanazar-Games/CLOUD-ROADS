import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { rampHeight, type StationRamp } from './StationRamp';

type Point = [number, number, number];

export function stationRampModel(r: StationRamp, clearance: number) {
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const color = new Color();
  const quad = (ink: number, a: Point, b: Point, c: Point, d: Point) => {
    const i = vertices.length / 3;
    vertices.push(...a, ...b, ...c, ...d);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    color.setHex(ink);
    for (let j = 0; j < 4; j++) colors.push(color.r, color.g, color.b);
  };
  const [street, first, last] = r.stops;
  const { outer, inner, arc } = r;
  const road = 0x45535e, concrete = 0x96a6ab, yellow = 0xffc442, light = 0xdbf8ff, black = 0x1e313a;
  const point = (angle: number, radius: number, y: number): Point =>
    [r.x + Math.sin(angle) * radius, y, r.z + Math.cos(angle) * radius];
  const turn = 2 * Math.PI;
  const angles = [-arc, ...Array.from({ length: 64 }, (_, i) => (i - 4) * turn / 64), arc, turn - arc].sort((a, b) => a - b);
  for (let i = 1; i < angles.length; i++) {
    const a = angles[i - 1], b = angles[i], entry = a >= -arc && b <= arc;
    const band = (ink: number, from: number, to: number, h: number, k: number, rise = 0) =>
      quad(ink, point(a, from, h), point(b, from, h + rise), point(b, to, k + rise), point(a, to, k));
    band(concrete, inner, inner, last.y - .4, street.y + 1);
    band(0x567b50, inner, 0, street.y + 1, street.y + 1);
    band(black, outer, inner, last.y - .38, last.y - .38);
    if (!entry) {
      band(black, outer, outer + .55, street.y + 1, street.y + 1);
      band(concrete, outer + .55, outer + .55, last.y - .4, street.y + 1);
      band(concrete, outer, outer, last.y - .4, street.y + 1);
      band(i % 2 ? yellow : black, outer - .02, outer - .02, street.y + .46, street.y + .74);
    } else {
      for (const [low, high] of [[last.y + clearance, first.y], [first.y + clearance, street.y]])
        band(concrete, outer, outer, low, high);
      for (const { y } of r.stops) {
        const end = (t: number, h: number): Point => [point(t, outer, h)[0], h, r.front];
        for (const h of y === street.y ? [y] : [y, y + clearance])
          quad(h === y ? road : concrete, point(a, outer, h), point(b, outer, h), end(b, h), end(a, h));
      }
    }
    for (let j = 0; j <= r.turns + (entry ? 1 : 0); j++) {
      const t = a + j * turn, u = b + j * turn;
      const y = rampHeight(r, t), rise = rampHeight(r, u) - y;
      band(road, outer, inner, y, y, rise);
      band(concrete, inner, outer, y - .27, y - .27, rise);
      band(yellow, 11.08, 10.92, y + .018, y + .018, rise);
      for (const side of [-1, 1]) {
        const radius = side < 0 ? inner : outer;
        if (side > 0 && entry && (j === 0 || j >= r.turns)) continue;
        const curb = radius - side * .24;
        band(black, curb, curb, y, y + .32, rise);
        band(i % 2 ? yellow : black, radius, curb, y + .32, y + .32, rise);
        band(light, curb - side * .24, curb - side * .35, y + .018, y + .018, rise);
        const wall = radius - side * .04;
        if (y + 1.64 < street.y + 1) band(side < 0 ? 0x227e8c : 0x255785, wall, wall, y + 1.1, y + 1.64, rise);
        if (i % 4 === 1 && y + 2.62 < street.y + 1) band(0xf6ffff, wall, wall, y + 2.45, y + 2.62, rise);
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = r.x + side * r.half, start = r.z + r.mouth;
    const edge = (z: number, y: number): Point => [x, y, z];
    quad(concrete, edge(start, last.y), edge(r.front, last.y), edge(r.front, street.y), edge(start, street.y));
    quad(concrete, edge(start, street.y), edge(r.gate, street.y), edge(r.gate, street.y + .94), edge(start, street.y + .94));
    const h = side < 0 ? street.y : last.y, t = side * arc;
    const end = side < 0 ? h + 1 : h + clearance;
    quad(black, point(t, inner, h), point(t, outer, h), point(t, outer, end), point(t, inner, end));
    for (let j = 0; j < 10; j += 2) {
      const angle = t - side * .002;
      quad(yellow, point(angle, inner + j, h + .32), point(angle, inner + j + 1, h + .32),
        point(angle, inner + j + 1.4, h + .87), point(angle, inner + j + .4, h + .87));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .86 }));
}

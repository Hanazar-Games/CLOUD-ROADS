import type { ServicePoint } from '../service/ServiceTerrain';
import type { SurfaceQuad } from './SurfaceRibbon';

const quad = (data: number[], a: number[], b: number[], c: number[], d: number[]) =>
  data.push(...a, ...b, ...c, ...b, ...d, ...c);

export function appendPierHaunch(data: number[], origin: { x: number; z: number }, at: ServicePoint,
  nx: number, nz: number, bank: number, columnHalf: number, capHalf: number): void {
  if (capHalf <= columnHalf + .12) return;
  const face = (along: number) => {
    const point = (offset: number, drop: number) => [
      at.x - origin.x + offset * nx + along * nz, at.y + bank * offset - drop,
      at.z - origin.z + offset * nz - along * nx,
    ];
    const depth = 2.3 + Math.min(1.6, (capHalf - columnHalf) * .8);
    return [point(-columnHalf, depth), point(columnHalf, depth), point(-capHalf, 2.26), point(capHalf, 2.26)];
  };
  const [a, b, c, d] = face(-.84), [e, f, g, h] = face(.84);
  quad(data, a, b, c, d);
  quad(data, f, e, h, g);
  quad(data, a, c, e, g);
  quad(data, b, f, d, h);
}

export function appendRibbonSlab(data: number[], surface: SurfaceQuad, rim: SurfaceQuad,
  origin: { x: number; z: number }, thickness: number, capStart = true, capEnd = true): void {
  const vertex = (p: ServicePoint, drop = 0.05) => [p.x - origin.x, p.y - drop, p.z - origin.z];
  const { leftA: a, rightA: b, leftB: c, rightB: d } = surface;
  const { leftA: l, rightA: r, leftB: ll, rightB: rr } = rim;
  // Preserve the pavement's diagonal even where bank changes twist the quad.
  quad(data, vertex(a), vertex(b), vertex(c), vertex(d));
  quad(data, vertex(l), vertex(a), vertex(ll), vertex(c));
  quad(data, vertex(b), vertex(r), vertex(d), vertex(rr));
  // Both spans derive the girder from the same banked rim at their joint.
  const section = (left: ServicePoint, right: ServicePoint) => {
    const inset = (t: number, drop: number) => [left.x - origin.x + (right.x - left.x) * t,
      left.y - drop + (right.y - left.y) * t, left.z - origin.z + (right.z - left.z) * t];
    return [[vertex(left), vertex(right)], [vertex(left, .32), vertex(right, .32)],
      [inset(.08, .46), inset(.92, .46)], [inset(.12, thickness + .05), inset(.88, thickness + .05)]];
  };
  const start = section(l, r), end = section(ll, rr);
  for (let i = 1; i < start.length; i++) {
    const [a, b] = start[i - 1], [c, d] = end[i - 1];
    const [e, f] = start[i], [g, h] = end[i];
    quad(data, a, c, e, g);
    quad(data, b, f, d, h);
    if (capStart) quad(data, a, e, b, f);
    if (capEnd) quad(data, c, d, g, h);
  }
  const [ul, ur] = start.at(-1)!, [vl, vr] = end.at(-1)!;
  quad(data, vl, vr, ul, ur);
}

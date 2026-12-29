import { expect, it } from 'vitest';
import { plantGeometry } from '../src/vegetation/PlantGeometry';

it('varies lower pine boughs in height and reach without adding triangles', () => {
  const tree = plantGeometry('pine'), p = tree.getAttribute('position'), c = tree.getAttribute('color');
  const heights = new Set<number>(), reach = new Set<number>(), shades = new Set<number>();
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i) - .25);
    if (r < 2.85 || p.getY(i) > 3.1) continue;
    heights.add(Math.round(p.getY(i) * 100));
    reach.add(Math.round(r * 100));
    shades.add(Math.round(c.getY(i) * 1000));
  }
  for (const values of [heights, reach, shades]) expect(values.size).toBeGreaterThanOrEqual(5);
  expect(tree.index!.count / 3).toBeLessThanOrEqual(408);
  tree.dispose();
});

it('shades the lower broadleaf canopy while retaining the seasonal footprint and draw budget', () => {
  const tree = plantGeometry('broadleaf'), p = tree.getAttribute('position'), c = tree.getAttribute('color');
  const top: number[] = [], under: number[] = [];
  let radius = 0;
  for (let i = 0; i < p.count; i++) {
    radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
    if (c.getY(i) <= c.getX(i)) continue;
    if (p.getY(i) > 9) top.push(c.getY(i));
    if (p.getY(i) < 7) under.push(c.getY(i));
  }
  const mean = (a: number[]) => a.reduce((sum, n) => sum + n, 0) / a.length;
  expect(mean(top)).toBeGreaterThan(mean(under) * 1.25);
  expect(radius).toBeLessThan(4.7);
  expect(tree.index!.count / 3).toBeLessThanOrEqual(704);
  expect(tree.groups).toHaveLength(0);
  const autumn = plantGeometry('autumn');
  expect(autumn.getAttribute('position').array).toEqual(p.array);
  autumn.dispose(); tree.dispose();
});

import { Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';

it.each(['viaduct', 'ground', 'flat'] as const)('seats the %s maintenance yard on the track and walkable apron', structure => {
  const line = structure === 'flat' ? new MetroLine() : new MetroLine({
    firstGap: 780, secondGap: 780, spacing: 'fixed', track: readRailGeometry({
      structure, tracks: 4, separation: 10, yardOffset: 85, radius: 100.1, depth: 10, grade: 1, downhillGrade: 1,
      syncRoadGrade: false, altitudeMode: 'fixed', platformLength: 480, mainOnly: false, stationExits: 4,
    }),
  });
  const world = new MetroWorld(new Scene(), 0, line);
  if (structure === 'ground') vi.spyOn(line, 'centerZ').mockImplementation(x => 258 + (x - 625) ** 2 * .0003);
  const board = new Mesh(new PlaneGeometry(5.8, .92), new MeshBasicMaterial());
  world['sign'] = () => board;
  const survey = vi.spyOn(line, 'yardSurface');
  const yard = world['createYard']();
  yard.updateMatrixWorld(true);
  const ray = new Raycaster();
  const hit = (x: number, offset: number, from: number, direction = -1) => {
    const rail = line.railY(x, 'yard');
    ray.set(new Vector3(x, rail + from, line.centerZ(x, 'yard') + offset), new Vector3(0, direction, 0));
    const y = ray.intersectObject(yard)[0]?.point.y;
    return y === undefined ? Infinity : y - rail;
  };
  try {
    expect(survey.mock.calls.length).toBe(new Set(survey.mock.calls.map(([x]) => x)).size);
    let error = 0;
    for (let x = Math.ceil(line.yardStart + 10); x <= line.yardEnd + 24; x++) {
      for (const offset of [-17.95, -11.5, -5.05]) error = Math.max(error, Math.abs(hit(x, offset, .5) + .16));
    }
    expect.soft(error).toBeLessThan(.01);
    for (const fraction of [-.3, 0, .3]) {
      const x = line.yardSpawn + line.bayLength * fraction;
      expect.soft(hit(x, -11.5, -1, 1)).toBeLessThanOrEqual(-.65);
      expect.soft(hit(x, 9.2, -1, 1)).toBeLessThanOrEqual(-.65);
      expect.soft(hit(x, 3.6, -1, 1)).toBeLessThanOrEqual(-.65);
      expect.soft(hit(x, 0, 7)).toBeCloseTo(5.985, 2);
      expect.soft(hit(x, 3.6, .5)).toBeCloseTo(.06, 2);
    }
    const baySpan = line.bayLength / Math.ceil(line.bayLength / 12);
    expect.soft(hit(line.yardEnd - baySpan / 2, 3.1, 4, 1)).toBeCloseTo(5.11, 2);
    expect.soft(hit(655, -14.6, 6)).toBeCloseTo(4.675, 2);
    expect.soft(hit(line.yardStart + 1.3, 0, 2)).toBeCloseTo(.92, 2);
    expect.soft(board.position.y).toBeCloseTo(line.railY(673, 'yard') + 2.38, 4);
    expect.soft(board.position.z).toBeCloseTo(line.centerZ(673, 'yard') - 11, 4);
  } finally {
    survey.mockRestore();
    disposeAircraftObject(yard);
    world.dispose();
  }
});

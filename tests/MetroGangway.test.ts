import { expect, test } from 'vitest';
import { type Mesh, Raycaster, Scene, Vector3 } from 'three';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { railPose } from '../src/metro/RailFrame';

test('gangway follows both jambs on banked curves and seals all four sides without blocking the passage', () => {
  const scene = new Scene();
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800,
    track: readRailGeometry({ radius: 130, curve: 95, curveBends: 2, sidingInterval: 0, structure: 'surface' }) });
  const world = new MetroWorld(scene, 0, line, { cars: 2, carLength: 25, doors: 4 });
  world.setTrainDetail(false);
  const x = line.stationX(8);
  const samples = Array.from({ length: 95 }, (_, i) => line.track(x + 380 + i * 10)).sort((a, b) => a.bank - b.bank);
  for (const point of [samples[0], samples.at(-1)!, line.track(x)]) {
    world.train.resetAt(point.s);
    world.update({ x: 0, z: 0 }, railPose(point));
    scene.updateMatrixWorld(true);
    const seal = scene.getObjectByName('metro-gangway') as Mesh;
    expect(seal).toBeDefined();
    const position = seal.geometry.getAttribute('position');
    const ends = [1, 2].map(n => scene.getObjectByName('metro-car-' + n)!);
    for (const [i, car] of ends.entries()) {
      const corners = new Set<string>();
      for (let k = 0; k < position.count; k++) {
        const p = car.worldToLocal(seal.localToWorld(new Vector3().fromBufferAttribute(position, k)));
        if (Math.abs(Math.abs(p.x) - .685) > .001 || Math.abs(p.z * (i ? 1 : -1) - 12.43) > .001) continue;
        if (Math.abs(p.y - 1.15) < .001 || Math.abs(p.y - 3.09) < .001)
          corners.add(Math.sign(p.x) + '/' + p.y.toFixed(2));
      }
      expect(corners.size).toBe(4);
    }
    const [a, b] = ends.map((car, i) => car.localToWorld(new Vector3(0, 2, i ? 12.5 : -12.5)));
    const along = b.clone().sub(a).normalize();
    expect(new Raycaster(a, along, 0, a.distanceTo(b)).intersectObject(seal)).toHaveLength(0);
    const up = new Vector3(0, 1, 0), right = along.clone().cross(up).normalize();
    for (const t of [.05, .5, .95]) for (const dir of [up, right, up.clone().negate(), right.clone().negate()]) {
      const ray = new Raycaster(a.clone().lerp(b, t), dir, 0, 1.5);
      expect(ray.intersectObject(seal).length).toBeGreaterThan(0);
    }
  }
  world.dispose();
});

import { Box3, Matrix4, Raycaster, Scene, Vector3, type InstancedMesh } from 'three';
import { expect, test } from 'vitest';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose } from '../src/metro/RailFrame';

function instance(mesh: InstancedMesh, index: number) {
  const matrix = new Matrix4();
  mesh.getMatrixAt(index, matrix);
  return matrix;
}

function frame(matrix: Matrix4) {
  return new Matrix4().extractRotation(matrix).copyPosition(matrix).invert();
}

function bounds(mesh: InstancedMesh, index: number, local: Matrix4) {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.clone().applyMatrix4(instance(mesh, index).premultiply(local));
}

test.each([[3.8, 'third', 0], [6.8, 'third', 1], [4, 'overhead', 0], [6.8, 'none', 0]] as const)(
  'keeps hardware seated on a banked %s m bed with %s power on lane %i', (bedWidth, supply, lane) => {
    const line = new MetroLine({ firstGap: 1800, secondGap: 1800, track: readRailGeometry({
      radius: 130, curve: 95, curveBends: 2, sidingInterval: 0, structure: 'surface', stationCurve: 80,
      bedWidth, supply, separation: 8,
    }) });
    const scene = new Scene(), world = new MetroWorld(scene, 0, line);
    try {
      const x = line.stationX(8) + 456;
      expect(Math.abs(line.track(x).bank)).toBeGreaterThan(.04);
      world.update({ x: 0, z: 0 }, railPose(line.track(x)));
      const tracks = scene.getObjectsByProperty('name', lane ? 'metro-parallel-2' : 'metro-tracks');
      const group = tracks.find(t => x >= t.position.x && x < t.userData.railEnd)!;
      const mesh = (name: string) => group.getObjectByName(name) as InstancedMesh;
      const ties = mesh('rail-track-sleepers'), clips = mesh('rail-track-fasteners');
      const fraction = (x - group.position.x) / (group.userData.railEnd - group.position.x);
      const tie = 2 * Math.floor(fraction * ties.count / 2);
      const local = frame(instance(ties, tie));
      for (let i = 0; i < 4; i++) {
        const clamp = bounds(clips, tie * 2 + i, local);
        const rail = i < 2 ? -.7175 : .7175;
        const foot = new Box3(new Vector3(rail - .07, .06, -.05), new Vector3(rail + .07, .08, .05));
        expect(clamp.min.y).toBeCloseTo(.06, 3);
        expect(clamp.intersectsBox(foot)).toBe(true);
      }
      const bed = group.getObjectByName('rail-ballast-formation')!, drains = mesh('rail-drainage-channels');
      const ray = new Raycaster();
      ray.ray.direction.set(0, 1, 0);
      let span = 0, nearestX = Infinity;
      for (let i = 0; i < drains.count; i += 2) {
        const mid = (instance(drains, i).elements[12] + instance(drains, i + 1).elements[12]) / 2;
        const distance = Math.abs(group.position.x + mid - x);
        if (distance < nearestX) { nearestX = distance; span = i; }
      }
      for (const side of [-1, 1]) {
        const drain = instance(drains, span + Number(side > 0));
        const foot = new Vector3().setFromMatrixPosition(drain);
        expect(foot.y - line.railY(group.position.x + foot.x)).toBeCloseTo(-.65, 2);
        ray.ray.origin.set(-side * .2, -1, 0).applyMatrix4(drain);
        expect(ray.intersectObject(bed)).toHaveLength(1);
        ray.ray.origin.set(side * .24, -1, 0).applyMatrix4(drain);
        expect(ray.intersectObject(bed)).toHaveLength(0);
      }
      const { position } = drains.geometry.attributes;
      expect(new Set(Array.from({ length: position.count }, (_, i) => position.getY(i))).size).toBeGreaterThan(2);
      const insulators = mesh('rail-third-rail-insulators');
      expect(!!insulators).toBe(supply === 'third');
      if (!insulators) return;
      const post = Math.floor(insulators.count * fraction), matrix = instance(insulators, post);
      const center = new Vector3().setFromMatrixPosition(matrix);
      const distance = (i: number) => Math.abs(center.clone().applyMatrix4(frame(instance(ties, i))).z);
      let nearest = 0;
      for (let i = 1; i < ties.count; i++) if (distance(i) < distance(nearest)) nearest = i;
      const support = bounds(insulators, post, frame(instance(ties, nearest)));
      expect(distance(nearest)).toBeLessThan(.001);
      expect(lane ? -support.max.x : support.min.x).toBeLessThan(1.17);
      expect(support.min.y).toBeLessThan(0);
      const conductor = mesh('rail-third-rail');
      const spans = Array.from({ length: conductor.count }, (_, i) => instance(conductor, i).invert());
      const unit = new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5));
      for (let i = 0; i < insulators.count; i++) {
        const crown = new Vector3(0, insulators.geometry.boundingBox!.max.y, 0).applyMatrix4(instance(insulators, i));
        expect(spans.some(span => unit.containsPoint(crown.clone().applyMatrix4(span))), `insulator ${i}`).toBe(true);
      }
    } finally { world.dispose(); }
  },
);

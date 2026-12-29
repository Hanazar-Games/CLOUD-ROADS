import { expect, it } from 'vitest';
import { Matrix4, Raycaster, Scene, Vector3, type InstancedMesh } from 'three';
import { BridgeMesh } from '../src/bridge/BridgeMesh';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { roadFrame } from '../src/road/RoadFrame';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadsideScenery } from '../src/road/RoadsideScenery';
import { RoadSpine } from '../src/road/RoadSpine';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { RoadFurniture } from '../src/road/RoadFurniture';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

const seed = 'CLOUD-ROAD-001';
const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, roadWidth: 12, maxGrade: .24,
  highwayRadius: 50, routeStyle: 5 as const, landmarkBridges: false };

it.each([20, 120])('seats both noise screens on the railings of a banked %i m bridge', depth => {
  const terrain = new TerrainGenerator(seed, options), spine = new RoadSpine(seed, terrain.height, options);
  while (!spine.update(-6000, 32)) { /* load the bend */ }
  const samples = spine.samples.filter(s => s.distance > 6145 && s.distance < 6180);
  expect(samples.length).toBeGreaterThan(10);
  expect(Math.max(...samples.map(s => Math.abs(s.bank)))).toBeGreaterThan(.09);
  expect(Math.max(...samples.map(s => Math.abs(s.grade)))).toBeGreaterThan(.01);
  const start = samples[0], end = samples.at(-1)!;
  const spans = [{ start, end, samples, depth, openStart: true, openEnd: true }];
  const sample = () => start.position.y - depth, ground = { sample, surface: sample };
  const corridor = RoadCorridor.fromSamples(samples, spans, options);
  const scene = new Scene(), bridge = new BridgeMesh(scene, options), scenery = new RoadsideScenery(scene, seed, options);
  const ox = 5120, oz = -5120;
  bridge.update(spans, corridor, ground, 1, ox, oz, true);
  scenery.update(samples, spans, [], [], corridor, ground, 1, ox, oz, true);
  scene.updateMatrixWorld(true);
  expect(scenery.screens.count).toBe(2 * (samples.length - 1));
  const pane = scenery.screenGlass;
  expect(pane?.count).toBe(scenery.screens.count);
  expect(pane.material.transparent).toBe(true);
  expect(pane.material.opacity).toBeLessThan(.45);
  expect(pane.material.opacity).toBeGreaterThan(.1);
  expect(pane.material.depthWrite).toBe(false);
  expect(pane.castShadow).toBe(false);
  expect(pane.instanceMatrix).toBe(scenery.screens.instanceMatrix);
  const matrix = new Matrix4(), ray = new Raycaster();
  const checkBase = (mesh: InstancedMesh, index: number, along = 0) => {
    mesh.getMatrixAt(index, matrix);
    const foot = new Vector3(0, -.5, along).applyMatrix4(matrix).add(mesh.position);
    const up = new Vector3().setFromMatrixColumn(matrix, 1).normalize();
    ray.set(foot.clone().addScaledVector(up, .4), up.negate());
    const supported = ray.intersectObject(bridge.railings).some(hit => {
      const rail = new Matrix4();
      bridge.railings.getMatrixAt(hit.instanceId!, rail);
      return hit.distance >= .1 && hit.distance <= .401 && Math.abs(new Vector3().setFromMatrixColumn(rail, 1).length() - .16) < .001;
    });
    expect(supported).toBe(true);
    return foot;
  };
  const width = roadProfile(options).outerHalfWidth + .25;
  let post = 0, panel = 0;
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i], frame = roadFrame(s);
    const up = new Vector3().copy(frame.normal), right = new Vector3().copy(frame.right);
    for (const sign of [-1, 1]) {
      const base = new Vector3(s.position.x - ox, s.position.y, s.position.z - oz).addScaledVector(right, sign * width);
      for (const along of [-.4, 0, .4]) checkBase(scenery.screens, panel, along);
      panel++;
      if (Math.floor(s.distance / 6) !== Math.floor(samples[i - 1].distance / 6)) {
        const foot = checkBase(scenery.hardware, post++);
        expect(foot.clone().sub(base).dot(right)).toBeCloseTo(0, 3);
        expect(new Vector3().setFromMatrixColumn(matrix, 1).normalize().dot(up)).toBeCloseTo(1, 5);
      }
      if (i === samples.length - 1) continue;
      for (const h of [1.6, 2.7, 3.8, 3.91]) {
        ray.set(base.clone().addScaledVector(up, h).addScaledVector(right, -.3), right);
        const frame = ray.intersectObject(scenery.screens);
        if (h < 1.8 || h > 3.85) expect(frame[0]?.distance).toBeCloseTo(.22, 1);
        else {
          expect(frame).toHaveLength(0);
          expect(ray.intersectObject(pane)[0]?.distance).toBeCloseTo(.29, 1);
        }
      }
    }
  }
  expect(post).toBeGreaterThan(0);
  expect(scenery.hardware.count).toBe(post);
  const outgoing = [{ ...start, opening: 1 }, ...samples.slice(1)];
  scenery.update(outgoing, spans, [], [], corridor, ground, 2, ox, oz, true);
  expect(scenery.screens.count).toBe(panel - 1);
  outgoing[0].opening = 0;
  scenery.update(outgoing, spans, [], [], corridor, ground, 3, ox, oz, true);
  expect(scenery.screens.count).toBe(panel - 2);
  expect(pane.count).toBe(panel - 2);
  scenery.update([], [], [], [], corridor, ground, 4, 0, 0, false);
  expect(pane.count).toBe(0);
  expect(pane.visible).toBe(false);
  scenery.dispose();
  expect(pane.parent).toBeNull();
  bridge.dispose();
});

it('overlaps adjacent panes at an unbraced joint on a steep highway bend', () => {
  const steep = { ...options, maxGrade: .4, mountainDensity: 2 };
  const terrain = new TerrainGenerator(seed, steep), spine = new RoadSpine(seed, terrain.height, steep);
  while (!spine.advanceToDistance(44420)) { /* load the bend */ }
  const i = spine.samples.findIndex(sample => sample.distance > 44411);
  const samples = spine.samples.slice(i - 1, i + 2), [start, joint, end] = samples;
  const spans = [{ start, end, samples, depth: 60, openStart: true, openEnd: true }];
  const scene = new Scene(), scenery = new RoadsideScenery(scene, seed, steep);
  const corridor = RoadCorridor.fromSamples(samples, spans, steep);
  scenery.update(samples, spans, [], [], corridor, terrain.height, 1, 0, 0, true);
  scene.updateMatrixWorld(true);
  expect(scenery.screenGlass.count).toBe(4);
  const frame = roadFrame(joint), right = new Vector3().copy(frame.right);
  const at = new Vector3().copy(joint.position).addScaledVector(right, -roadProfile(steep).outerHalfWidth - .25)
    .addScaledVector(frame.normal, 3.8);
  const limits = (sign: number) => {
    const ray = new Raycaster(at.clone().addScaledVector(right, sign * .3), right.clone().multiplyScalar(-sign));
    const hits = ray.intersectObject(scenery.screenGlass).filter(hit => hit.distance < .6);
    expect(new Set(hits.map(hit => hit.instanceId))).toEqual(new Set([0, 2]));
    return sign * (.3 - hits.at(-1)!.distance);
  };
  expect(limits(1) - limits(-1)).toBeGreaterThan(0);
  scenery.dispose();
});

it('keeps the light mast and the noise screen post separate at the 3840 m bridge joint', () => {
  const seed = 'CLOUD-OCEAN';
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const terrain = new TerrainGenerator(seed, options), spine = new RoadSpine(terrain.height.mainRoad);
  while (!spine.advanceToDistance(3900)) { /* load the crossing */ }
  const i = spine.samples.findIndex(sample => sample.distance >= 3840);
  const samples = spine.samples.slice(i - 1, i + 1);
  const [start, end] = samples;
  const spans = [{ start, end, samples, depth: 60, openStart: true, openEnd: true }];
  const scene = new Scene(), scenery = new RoadsideScenery(scene, seed, options), lamps = new RoadFurniture(scene, seed, options);
  const corridor = RoadCorridor.fromSamples(samples, spans, options);
  scenery.update(samples, spans, [], [], corridor, terrain.height, 1, 0, 0, true);
  lamps.update(samples, [], spans, 1, 0, 0, true);
  expect(scenery.hardware.count).toBe(2);
  expect(lamps.lampPositions).toHaveLength(2);
  for (const index of [0, 1]) {
    const post = new Matrix4(), lamp = new Matrix4();
    scenery.hardware.getMatrixAt(index, post);
    lamps.poles.getMatrixAt(index * lamps.poles.count / 2, lamp);
    const delta = new Vector3().setFromMatrixPosition(post).sub(new Vector3().setFromMatrixPosition(lamp));
    const { right } = roadFrame(end);
    expect(Math.abs(delta.dot(end.tangent))).toBeGreaterThan(.22);
    expect(Math.abs(delta.dot(right))).toBeLessThan(.18);
  }
  lamps.dispose();
  scenery.dispose();
});

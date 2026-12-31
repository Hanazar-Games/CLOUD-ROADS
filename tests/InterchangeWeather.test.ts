import { expect, it, vi } from 'vitest';
import { InstancedBufferAttribute, Matrix4, type Mesh, Scene, ShaderLib, Uint8BufferAttribute, Vector3 } from 'three';
import { highwayInterchange, underInterchange, type HighwayInterchange } from '../src/road/HighwayInterchange';
import { InterchangeMesh } from '../src/road/InterchangeMesh';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadMesh } from '../src/road/RoadMesh';
import { ROAD_SAMPLES, RoadSegment } from '../src/road/RoadSegment';
import { triangleHeight } from '../src/road/SurfaceRibbon';
import { SeasonState } from '../src/season/SeasonState';
import { seasonMaterial } from '../src/season/SeasonMaterial';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const };
const terrain = { sample: () => 100 }, origin = { x: 172000, z: -165000 };
const corridor = new RoadCorridor([], options);

function interchange(interchangeLayout: 'three' | 'four', rampRadius = 260, heading = interchangeLayout === 'three' ? -.4 : .7) {
  const start = new RoadGenerator('rain', terrain, options).start;
  start.heading = heading;
  start.position = { x: origin.x + (interchangeLayout === 'three' ? 10000 : 400), y: interchangeLayout === 'three' ? 210 : 120, z: origin.z - 200 };
  const center = new RoadSegment(start, start.heading, 0).sample(0);
  return highwayInterchange(interchangeLayout, center, { ...options, interchangeLayout, rampRadius });
}

// Place a level entry below the upper highway to exercise partial shelter even on
// layouts where the new directional ramps all clear the upper deck.
function coveredEntry(plan: HighwayInterchange) {
  const { center } = plan, lane = plan.ramps[0].points[14];
  const d = (lane.x - center.position.x) * Math.sin(center.heading) - (lane.z - center.position.z) * Math.cos(center.heading);
  plan.center = { ...center, position: { ...center.position, x: center.position.x + d * Math.sin(center.heading),
    z: center.position.z - d * Math.cos(center.heading) } };
  return plan;
}

function checkExposure(mesh: InterchangeMesh, plans: HighwayInterchange[]) {
  const position = mesh.pavement.geometry.getAttribute('position');
  const pavement = mesh.pavement.geometry.getAttribute('seasonExposure');
  const mask = mesh.markings.geometry.getAttribute('markingExposure') as InstancedBufferAttribute;
  expect(pavement).toBeInstanceOf(Uint8BufferAttribute);
  expect(pavement).toMatchObject({ normalized: true, itemSize: 1, count: position.count });
  expect(mask).toBeInstanceOf(InstancedBufferAttribute);
  expect(mask).toMatchObject({ normalized: true, itemSize: 2, count: mesh.markings.instanceMatrix.count });
  expect(mask.array).toBeInstanceOf(Uint8Array);
  const point = new Vector3(), matrix = new Matrix4();
  const transitions: number[] = [];
  const expected = () => plans.reduce((exposure, { center, upperHeight, upperHalfWidth }) => {
    const dx = point.x + origin.x - center.position.x, dz = point.z + origin.z - center.position.z;
    if (Math.hypot(dx, dz) >= 3000 || point.y >= upperHeight - 2) return exposure;
    const across = Math.abs(dx * Math.sin(center.heading) - dz * Math.cos(center.heading));
    return Math.min(exposure, Math.max(0, .5 + (across - upperHalfWidth) / 8));
  }, 1);
  let dry = 0, faded = 0;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).add(mesh.pavement.position);
    if (Math.abs(pavement.getX(i) - expected()) > .0021) throw new Error(`Wrong ramp exposure at vertex ${i}`);
    if (i % 3 === 0 && (pavement.getX(i) !== pavement.getX(i + 1) || pavement.getX(i) !== pavement.getX(i + 2))) transitions.push(i);
    if (pavement.getX(i) < .5) dry++;
  }
  for (let i = 0; i < mesh.markings.count; i++) {
    mesh.markings.getMatrixAt(i, matrix);
    for (const end of [0, 1]) {
      point.set(0, 0, .5 - end).applyMatrix4(matrix);
      let projected: number | undefined;
      for (const t of transitions) {
        if (Math.abs(position.getY(t) - point.y) > .1) continue;
        const vertex = (j: number) => ({ x: position.getX(j), y: pavement.getX(j), z: position.getZ(j) });
        projected = triangleHeight(vertex(t), vertex(t + 1), vertex(t + 2), point.x, point.z);
        if (projected !== undefined) break;
      }
      point.add(mesh.markings.position);
      if (Math.abs(mask.getComponent(i, end) - (projected ?? expected())) > .003) throw new Error(`Wrong exposure at marking ${i}, end ${end}`);
    }
    if (mask.getX(i) !== mask.getY(i)) faded++;
  }
  expect(dry).toBeGreaterThan(0);
  expect(faded).toBeGreaterThan(0);
  return mask;
}

it('shelters only the ramp vertices and marking endpoints below each rotated upper deck', () => {
  const mesh = new InterchangeMesh(new Scene()), four = coveredEntry(interchange('four')), three = interchange('three');
  mesh.update([four], origin, corridor, terrain);
  const first = checkExposure(mesh, [four]), version = first.version;
  mesh.update([four], { x: 0, z: 0 }, corridor, terrain);
  expect(first.version).toBe(version);
  const disposed = vi.fn();
  mesh.markings.geometry.addEventListener('dispose', disposed);
  mesh.update([four, three], origin, corridor, terrain);
  expect(disposed).toHaveBeenCalledOnce();
  const mask = checkExposure(mesh, [four, three]);
  expect(mask).not.toBe(first);
  mesh.update([interchange('four', DEFAULT_OPTIONS.rampRadius)], origin, corridor, terrain, 0);
  expect(mesh.pavement.geometry.getAttribute('seasonExposure').array.every(n => n === 255)).toBe(true);
  expect(mask.array.slice(0, mesh.markings.count * 2).every(n => n === 255)).toBe(true);
  expect(mask.updateRanges).toEqual([{ start: 0, count: mesh.markings.count * 2 }]);
  mesh.dispose();
});

function sampleExposure(mesh: Mesh, x: number, y: number, z: number) {
  const { position, seasonExposure } = mesh.geometry.attributes, index = mesh.geometry.index;
  const vertex = (i: number) => {
    const j = index?.getX(i) ?? i;
    return { x: position.getX(j) + mesh.position.x, y: seasonExposure.getX(j), z: position.getZ(j) + mesh.position.z };
  };
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    if (Math.abs(position.getY(index?.getX(i) ?? i) - y) > .1) continue;
    const result = triangleHeight(vertex(i), vertex(i + 1), vertex(i + 2), x, z);
    if (result !== undefined) return result;
  }
  throw new Error('No pavement at sample point');
}

it.each([[260, -14], [280, 12]])('blends rain and snow across the main road and the radius %i ramp', (radius, z) => {
  const scene = new Scene(), mesh = new InterchangeMesh(scene), road = new RoadMesh(scene, options, 1);
  const plan = coveredEntry(interchange('four', radius, 0)), { position } = plan.center;
  const segment = new RoadSegment({ ...plan.center, position: { ...position, z: position.z + 48 } }, 0, 0);
  const samples = Array.from({ length: ROAD_SAMPLES + 1 }, (_, i) => segment.sample(i / ROAD_SAMPLES));
  road.update({ version: 1, segments: [segment], samples }, position.x, position.z, true, [], [], undefined, [plan]);
  mesh.update([plan], position, corridor, terrain);
  const main = sampleExposure(road.mesh, 7.77, position.y, z), ramp = sampleExposure(mesh.pavement, plan.ramps[0].points[14].x - position.x, position.y, z);
  expect(Math.abs(main - ramp)).toBeLessThan(.2);
  expect(main).toBeCloseTo(.5 + (Math.abs(z) - plan.upperHalfWidth) / 8);
  expect(underInterchange([plan], position.x, position.y, position.z + z)).toBe(Math.abs(z) <= plan.upperHalfWidth);
  expect(underInterchange([plan], position.x, plan.upperHeight - 2, position.z)).toBe(false);
  road.dispose(); mesh.dispose();
});

it('preserves constant partial exposure on a short strip at the deck edge', () => {
  const mesh = new InterchangeMesh(new Scene()), plan = interchange('four', 260, 0), { position } = plan.center;
  const a = { ...plan.ramps[0].points[0], ...position, z: position.z + plan.upperHalfWidth + 2 }, b = { ...a, z: a.z + .002 };
  plan.ramps = [{ ...plan.ramps[0], points: [a, b] }];
  plan.ground = { ...plan.ground, access: [{ a, b }], barriers: [] };
  mesh.update([plan], position, corridor, terrain);
  const mask = mesh.markings.geometry.getAttribute('markingExposure');
  expect(mesh.markings.count).toBe(1);
  expect(mask.getX(0)).toBeCloseTo(.75);
  expect(mask.getY(0)).toBeCloseTo(.75);
  mesh.dispose();
});

it.each([260, 290])('matches arrow tips to the actual pavement triangles at radius %i', radius => {
  const mesh = new InterchangeMesh(new Scene()), plan = coveredEntry(interchange('four', radius, 0));
  mesh.update([plan], origin, corridor, terrain);
  const mask = checkExposure(mesh, [plan]), matrix = new Matrix4(), point = new Vector3();
  let matches = 0;
  for (let i = 0; i < mesh.markings.count; i++) {
    mesh.markings.getMatrixAt(i, matrix);
    for (const end of [0, 1]) {
      point.set(0, 0, .5 - end).applyMatrix4(matrix);
      if (point.y > plan.center.position.y + .09 || Math.abs(Math.abs(point.z) - plan.upperHalfWidth) > 4
        || point.x < 10 || point.x > 16) continue;
      point.add(mesh.markings.position);
      expect(mask.getComponent(i, end)).toBeCloseTo(sampleExposure(mesh.pavement, point.x, point.y, point.z), 2);
      matches++;
    }
  }
  expect(matches).toBeGreaterThan(0);
  mesh.dispose();
});

it('feeds the ramp masks into wetness and snow without losing retroreflection', () => {
  const mesh = new InterchangeMesh(new Scene());
  for (const { material } of [mesh.pavement, mesh.markings]) {
    seasonMaterial(material, new SeasonState('alpine'), 'pavement');
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, null!);
    expect(shader.fragmentShader).toContain('seasonalSnow *= vSeasonExposure');
    if (material === mesh.pavement.material) {
      expect(shader.vertexShader).toContain('vSeasonExposure = seasonExposure');
      expect(shader.fragmentShader).toContain('surfaceWet *= vSeasonExposure');
    } else {
      expect(shader.vertexShader).toContain('mix(markingExposure.x, markingExposure.y, 0.5 - position.z)');
      expect(shader.fragmentShader).toContain('retroFacing');
    }
  }
  mesh.dispose();
});

import { Box3, Matrix4, Raycaster, Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { BridgeMesh } from '../src/bridge/BridgeMesh';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { roadProfile } from '../src/road/RoadProfile';
import { hasBridgeScreen } from '../src/road/RoadProtection';
import { RoadSpine } from '../src/road/RoadSpine';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { cableSpans } from '../src/bridge/CableBridgeMesh';
import { DEFAULT_METRO_LAYOUT, readRailGeometry } from '../src/metro/MetroConfig';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { BRIDGE_DECK_Y } from '../src/metro/MetroLine';
import { createRailBridge } from '../src/metro/RailInfrastructure';
import { bridgeDeckDepth } from '../src/bridge/BridgeProfile';

function fixture(height = 350, grade = 0, turn = 0, options = DEFAULT_OPTIONS, heading = 0) {
  const terrain = { sample: () => 500 - height }, start = new RoadGenerator('cable', { sample: () => 499 }).start;
  start.position = { x: 0, y: 500, z: 0 }; start.grade = grade; start.heading = heading;
  start.structure = { kind: 'bridge', start: 96, end: 1824, finish: 1920, grade, heading };
  const road = new RoadSegment(start, heading + turn, grade, 1920);
  const samples = Array.from({ length: 961 }, (_, i) => road.sample(i / 960));
  const scene = new Scene(), mesh = new BridgeMesh(scene, options), detector = new BridgeDetector(terrain, options);
  const update = (window = samples, version = 1, originX = 0) => {
    const spans = detector.detect(window), corridor = RoadCorridor.fromSamples(window, spans, options);
    mesh.update(spans, corridor, terrain, version, originX, 0, true); scene.updateMatrixWorld(true);
  };
  return { mesh, scene, samples, update };
}

it.each([[350, 0, 0, true], [350, 0.01, 0, true], [200, 0, 0, false], [350, 0.011, 0, false], [350, 0, 0.2, false]] as const)(
  'reserves cable spans only for deep, planned straight bridges (%s, %s, %s)', (height, grade, turn, eligible) => {
  const { mesh, scene, update } = fixture(height, grade, turn); update();
  expect(mesh.cableBridges.spanCount > 0).toBe(eligible);
  if (eligible) {
    expect(mesh.cableBridges.stays.count).toBeGreaterThan(20);
    expect(mesh.pierCount).toBeLessThan(40);
    for (const x of [-3, 0, 3]) {
      const ray = new Raycaster(new Vector3(x, 503, 0), new Vector3(0, 0, -1), 0, 1900);
      expect(ray.intersectObjects([mesh.cableBridges.towers, mesh.cableBridges.stays])).toHaveLength(0);
    }
    const matrix = new Matrix4(), widths: number[] = [];
    for (let i = 0; i < mesh.columns.count; i++) { mesh.columns.getMatrixAt(i, matrix); widths.push(new Vector3().setFromMatrixColumn(matrix, 0).length()); }
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths) * 1.25);
  }
  mesh.dispose(); expect(scene.children).toHaveLength(0);
});

it.each([6, 10] as const)('keeps the full %i m highway envelope clear beneath shared cable pylons', roadWidth => {
  const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, roadWidth }, heading = 0.7;
  const { mesh, update } = fixture(350, 0, 0, options, heading); update();
  expect(mesh.cableBridges.spanCount).toBe(1);
  const extent = roadProfile(options).outerHalfWidth, direction = new Vector3(Math.sin(heading), 0, -Math.cos(heading));
  for (let offset = -extent; offset <= extent; offset += 0.25) {
    const ray = new Raycaster(new Vector3(Math.cos(heading) * offset, 506, Math.sin(heading) * offset), direction, 0, 1900);
    expect(ray.intersectObjects([mesh.cableBridges.towers, mesh.cableBridges.stays])).toHaveLength(0);
  }
  mesh.dispose();
});

it.each([1, 2, 4])('keeps the ocean bridge towers and trusses clear of the entire %i-track walkway', tracks => {
  const seed = 'CLOUD-OCEAN', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), roadType: 'avenue' as const };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options,
    { ...DEFAULT_METRO_LAYOUT, track: readRailGeometry({ tracks }) });
  const line = terrain.metroLine, bridge = line.sharedBridge!, road = new RoadSpine(terrain.mainRoad);
  while (!road.advanceToDistance(6800)) { /* load both towers */ }
  const samples = road.samples.filter(s => s.distance > 4800 && s.distance < 6400);
  const spans = new BridgeDetector(terrain, options).detect(samples);
  const corridor = new RoadCorridor(RoadCorridor.fromSamples(samples, spans, options).edges, options, [],
    (p, radius) => line.crossesBelow({ ...railLocal(p.x, p.z), y: p.y }, radius));
  const scene = new Scene(), mesh = new BridgeMesh(scene, options);
  mesh.update(spans, corridor, terrain, 1, 0, 0, true);
  scene.updateMatrixWorld(true);
  expect(mesh.cableBridges.spanCount).toBe(1);
  const { towers, stays } = mesh.cableBridges, matrix = new Matrix4();
  const { point, center, width } = line.bridgeSection((bridge.start + bridge.end) / 2);
  const deck = railWorld(point.x, point.z + center), floor = terrain.airports[0].elevation + point.y + BRIDGE_DECK_Y;
  if (tracks === 1) {
    const at = railLocal(135.5, -5164);
    expect(line.pedestrianSurface(at.x, at.z, 120, Infinity)).toBeCloseTo(point.y + BRIDGE_DECK_Y);
    towers.getMatrixAt(2, matrix); matrix.premultiply(towers.matrixWorld).invert();
    const walker = new Vector3(135.5, floor + 1, -5164).applyMatrix4(matrix);
    expect(Math.max(Math.abs(walker.x), Math.abs(walker.y), Math.abs(walker.z))).toBeGreaterThan(.5);
  }
  const roadCenter = railWorld(point.x, bridge.z), roadY = terrain.mainRoad.firstBridge!.position.y;
  const lower = new Box3().setFromCenterAndSize(new Vector3(deck.x, floor + 3.5, deck.z),
    new Vector3(width, 7, bridge.end - bridge.start));
  const upper = new Box3().setFromCenterAndSize(new Vector3(roadCenter.x, roadY + 3, roadCenter.z),
    new Vector3(roadProfile(options).outerHalfWidth * 2, 6, bridge.end - bridge.start));
  const blocked: number[] = [];
  for (const batch of [towers, stays, mesh.columns, mesh.roundPiers]) {
    batch.geometry.computeBoundingBox();
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix); matrix.premultiply(batch.matrixWorld);
      const bounds = batch.geometry.boundingBox!.clone().applyMatrix4(matrix);
      if (bounds.intersectsBox(lower) || bounds.intersectsBox(upper)) blocked.push(i);
    }
  }
  expect(blocked).toEqual([]);
  const rail = createRailBridge(line, 'main', 0, point.x - 6, point.x + 6)!;
  const railBase = new Box3().setFromObject(rail).min.y + terrain.airports[0].elevation;
  for (const [index, base] of [[4, railBase], [5, roadY - bridgeDeckDepth(options)]]) {
    towers.getMatrixAt(index, matrix); matrix.premultiply(towers.matrixWorld);
    const bounds = towers.geometry.boundingBox!.clone().applyMatrix4(matrix);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(1.8, 3);
    expect(bounds.max.y - base).toBeGreaterThan(0);
    expect(bounds.max.y - base).toBeLessThan(.3);
  }
  expect(terrain.railDeckWidth(roadCenter.x, roadCenter.z)).toBeCloseTo(width + (tracks === 1 ? line.geometry.separation : 0));
  mesh.dispose();
});

it('anchors island stays outside the screens and lamp bases on separate brackets seated in the deck', () => {
  const seed = 'CLOUD-ISLES', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const terrain = new HeightFunction(seed, options.terrain, options.roadType, options);
  const road = new RoadSpine(terrain.mainRoad);
  while (!road.advanceToDistance(6800)) { /* load the crossing */ }
  const samples = road.samples.filter(s => s.distance > 4800 && s.distance < 6400);
  const bridges = new BridgeDetector(terrain, options).detect(samples);
  const corridor = RoadCorridor.fromSamples(samples, bridges, options);
  const [span] = cableSpans(bridges, terrain, corridor, options);
  expect(samples.some(s => s.distance > span.start && s.distance < span.end && hasBridgeScreen(seed, s, options))).toBe(true);
  const scene = new Scene(), mesh = new BridgeMesh(scene, options);
  mesh.update(bridges, corridor, terrain, 1, 0, 0, true);
  scene.updateMatrixWorld(true);
  const { towers, stays } = mesh.cableBridges, tower = span.towers[0];
  const right = new Vector3(Math.cos(tower.heading), 0, Math.sin(tower.heading));
  const edge = roadProfile(options).outerHalfWidth;
  const offset = (p: Vector3) => Math.abs(p.clone().sub(tower.position).dot(right)) - edge;
  const matrix = new Matrix4(), feet: Vector3[] = [], clearance: number[] = [];
  for (let i = 0; i < stays.count; i++) {
    stays.getMatrixAt(i, matrix); matrix.premultiply(stays.matrixWorld);
    const foot = new Vector3(0, .5, 0).applyMatrix4(matrix), top = new Vector3(0, -.5, 0).applyMatrix4(matrix);
    feet.push(foot);
    clearance.push(Math.min(offset(foot), offset(top)) - new Vector3().setFromMatrixColumn(matrix, 0).length() / 2);
  }
  expect(feet).toHaveLength(96);
  expect(clearance.filter(gap => gap < .425)).toHaveLength(0);
  // The widest roadside board is 5 m across, centered .25 m outside the road.
  expect(Math.min(...clearance)).toBeGreaterThan(.25 + 2.5);
  const seated = new Set<number>();
  for (let i = 0; i < towers.count; i++) {
    towers.getMatrixAt(i, matrix); matrix.premultiply(towers.matrixWorld);
    const root = new Vector3(0, -.5, 0).applyMatrix4(matrix);
    if (offset(root) > .4 || !new Raycaster(root.clone().add(new Vector3(0, .5, 0)), new Vector3(0, -1, 0), 0, .5).intersectObject(mesh.deck).length) continue;
    matrix.invert();
    const side = Math.sign(root.clone().sub(tower.position).dot(right));
    const at = (out: number, y: number) => root.clone().addScaledVector(right, side * (out - offset(root)))
      .setY(tower.position.y + y).applyMatrix4(matrix);
    // At the parapet's outer bottom and drain bracket's inner top, check the sloping seat leaves a gap.
    expect(Math.abs(at(.425, 0).x)).toBeGreaterThan(.5);
    expect(Math.abs(at(.125, -.39).x)).toBeGreaterThan(.5);
    feet.forEach((foot, index) => {
      const { x, y, z } = foot.clone().applyMatrix4(matrix);
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= .5) seated.add(index);
    });
  }
  expect(seated.size).toBe(feet.length);
  for (let i = 0; i < feet.length; i++) expect(feet.slice(i + 1).every(p => p.distanceTo(feet[i]) > 1)).toBe(true);
  mesh.dispose();
});

it.each([[4500, 0, 576], [1600, 0, 384], [4500, .01, 384], [350, -.01, 576]])(
  'keeps the first anchor clear of the pylon and the fans evenly spaced at depth %i, grade %s, span %i', (depth, grade, length) => {
  const heading = .7, { mesh, samples, update } = fixture(depth, grade, 0, DEFAULT_OPTIONS, heading);
  if (length === 384) for (const sample of samples) sample.structure = { ...sample.structure!, start: 576, end: 1344 };
  update();
  const { towers, stays } = mesh.cableBridges, matrix = new Matrix4();
  expect(stays.count).toBe(96);
  const forward = new Vector3(Math.sin(heading), 0, -Math.cos(heading));
  const right = new Vector3(Math.cos(heading), 0, Math.sin(heading)), edge = roadProfile().outerHalfWidth;
  for (const side of [-1, 1]) {
    const pylons: { at: number; half: number }[] = [], shoes: { at: number; half: number }[] = [];
    for (let i = 0; i < towers.count; i++) {
      towers.getMatrixAt(i, matrix); matrix.premultiply(towers.matrixWorld);
      const center = new Vector3().setFromMatrixPosition(matrix);
      if (center.dot(right) * side < edge) continue;
      const group = Math.abs(matrix.elements[5]) > 10 ? pylons : shoes;
      group.push({ at: center.dot(forward), half: new Vector3().setFromMatrixColumn(matrix, 2).length() / 2 });
    }
    expect(pylons).toHaveLength(2);
    expect(shoes).toHaveLength(48);
    shoes.sort((a, b) => a.at - b.at);
    const gaps = shoes.slice(1).flatMap((shoe, i) =>
      pylons.some(p => p.at > shoes[i].at && p.at < shoe.at) ? [] : [shoe.at - shoes[i].at]);
    const pitch = Math.min(...gaps);
    expect(pitch).toBeGreaterThan(1);
    expect(Math.max(...gaps)).toBeLessThan(pitch * 1.01);
    for (const pylon of pylons) {
      const clearance = Math.min(...shoes.map(shoe => Math.abs(shoe.at - pylon.at) - shoe.half - pylon.half));
      expect(clearance).toBeGreaterThan(pitch * .49);
    }
    for (let i = 0; i < stays.count; i++) {
      stays.getMatrixAt(i, matrix); matrix.premultiply(stays.matrixWorld);
      const foot = new Vector3(0, .5, 0).applyMatrix4(matrix);
      if (foot.dot(right) * side > 0) expect(shoes.some(shoe => Math.abs(shoe.at - foot.dot(forward)) < .02)).toBe(true);
    }
    if (depth === 350) expect(pitch).toBeCloseTo(length / 50 / Math.hypot(1, grade), 3);
  }
  mesh.dispose();
});

it('grows and reuses the existing tower batch for long stretches of cable bridges', () => {
  const { mesh, samples, scene } = fixture(350, .01, 0, DEFAULT_OPTIONS, .7);
  const terrain = { sample: () => 150 }, bridges = new BridgeDetector(terrain).detect(samples);
  const [span] = cableSpans(bridges, terrain, RoadCorridor.fromSamples(samples, bridges), DEFAULT_OPTIONS);
  const { cableBridges } = mesh, batches = scene.children.length;
  const spans = Array.from({ length: 12 }, () => span);
  cableBridges.rebuild(spans, 0, 0);
  const buffer = cableBridges.towers.instanceMatrix;
  expect(cableBridges.towers.count).toBeGreaterThan(1024);
  expect(cableBridges.stays.count).toBe(96 * spans.length);
  const first = new Matrix4();
  cableBridges.towers.getMatrixAt(0, first);
  expect(first.determinant()).toBeGreaterThan(0);
  cableBridges.rebuild(spans, 0, 0);
  expect(cableBridges.towers.instanceMatrix === buffer).toBe(true);
  expect(scene.children.length).toBe(batches);
  mesh.dispose();
});

it('reconstructs the same complete cable structure from a clipped planned span and rebases its buffers', () => {
  const { mesh, samples, update } = fixture(); update();
  const positions = () => {
    const matrix = new Matrix4(), result: number[][] = [];
    for (let i = 0; i < mesh.cableBridges.stays.count; i++) {
      mesh.cableBridges.stays.getMatrixAt(i, matrix); matrix.premultiply(mesh.cableBridges.stays.matrixWorld);
      result.push(matrix.elements.map(v => Math.round(v * 1000) / 1000));
    }
    return result;
  };
  const before = positions(); expect(before.length).toBeGreaterThan(20);
  update(samples.slice(340, 610), 2); expect(positions()).toEqual(before);
  const data = mesh.cableBridges.stays.instanceMatrix.array.slice(); update(samples.slice(340, 610), 2, 5120);
  expect(mesh.cableBridges.stays.instanceMatrix.array).toEqual(data);
  mesh.dispose();
});

it('finds the central crossing when an earlier loaded fragment belongs to the same plan', () => {
  const { mesh, samples } = fixture(), terrain = { sample: () => 150 }, detector = new BridgeDetector(terrain);
  const spans = [...detector.detect(samples.slice(50, 150)), ...detector.detect(samples.slice(340, 610))];
  expect(cableSpans(spans, terrain, RoadCorridor.fromSamples(samples, spans), DEFAULT_OPTIONS)).toHaveLength(1);
  mesh.dispose();
});

it('recognizes qualifying straight bridges without a structure plan and scales pylons with valley depth', () => {
  const widths: number[] = [];
  for (const height of [220, 600]) {
    const { mesh, samples, update } = fixture(height);
    for (const sample of samples) sample.structure = undefined;
    update();
    expect(mesh.cableBridges.spanCount).toBeGreaterThan(0);
    const matrix = new Matrix4(); mesh.cableBridges.towers.getMatrixAt(0, matrix);
    widths.push(new Vector3().setFromMatrixColumn(matrix, 0).length());
    matrix.premultiply(mesh.cableBridges.towers.matrixWorld);
    for (const x of [-0.49, 0.49]) for (const z of [-0.49, 0.49]) {
      const p = new Vector3(x, -0.5, z).applyMatrix4(matrix); p.y += 0.04;
      const ray = new Raycaster(p, new Vector3(0, -1, 0), 0, 0.1);
      expect(ray.intersectObjects([mesh.piers, mesh.parapets]).length).toBeGreaterThan(0);
    }
    mesh.dispose();
  }
  expect(widths[1]).toBeGreaterThan(widths[0] * 1.2);
});

it('builds land-facing bridgehead wing walls only at physical bridge ends', () => {
  const terrain = { sample: (_x: number, z: number) => 200 - 120 * Math.sin(Math.PI * Math.max(0, Math.min(1, (-z - 100) / 600))) ** 2 };
  const start = new RoadGenerator('head', { sample: () => 200 }).start; start.position = { x: 0, y: 200, z: 0 };
  const road = new RoadSegment(start, 0, 0, 1000), samples = Array.from({ length: 501 }, (_, i) => road.sample(i / 500));
  const detector = new BridgeDetector(terrain), spans = detector.detect(samples), scene = new Scene(), mesh = new BridgeMesh(scene);
  mesh.update(spans, RoadCorridor.fromSamples(samples, spans, DEFAULT_OPTIONS), terrain, 1, 0, 0, true);
  expect(mesh.abutments.endCount).toBe(2);
  expect(mesh.abutments.mesh.geometry.drawRange.count).toBeGreaterThan(0);
  const points = mesh.abutments.mesh.geometry.getAttribute('position');
  const corridor = RoadCorridor.fromSamples(samples, spans, DEFAULT_OPTIONS);
  let exposed = 0;
  for (let i = 0; i < points.count; i++) {
    expect(points.getY(i)).toBeLessThan(200.31);
    const x = points.getX(i) + mesh.abutments.mesh.position.x, z = points.getZ(i) + mesh.abutments.mesh.position.z;
    expect(corridor.distance(x, z, 30)).toBeGreaterThan(roadProfile().outerHalfWidth);
    exposed = Math.max(exposed, points.getY(i) - corridor.height(x, z, terrain.sample(x, z)));
  }
  expect(exposed).toBeGreaterThan(0.1);
  let volume = 0;
  for (let i = 0; i < points.count; i += 3) volume += new Vector3().fromBufferAttribute(points, i).dot(
    new Vector3().fromBufferAttribute(points, i + 1).cross(new Vector3().fromBufferAttribute(points, i + 2))) / 6;
  expect(volume).toBeGreaterThan(1);
  const clipped = detector.detect(samples.slice(150, 250));
  mesh.update(clipped, RoadCorridor.fromSamples(samples, clipped), terrain, 2, 0, 0, true);
  expect(mesh.abutments.endCount).toBe(0); mesh.dispose();
});

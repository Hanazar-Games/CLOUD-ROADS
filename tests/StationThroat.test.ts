import { Raycaster, Scene, Vector3, type Object3D } from 'three';
import { expect, test } from 'vitest';
import { DEFAULT_METRO_SETTINGS, readRailGeometry, serviceLayout } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose, railWorld } from '../src/metro/RailFrame';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { WalkingPhysics } from '../src/walking/WalkingPhysics';

const layout = serviceLayout(DEFAULT_METRO_SETTINGS);
const centers = (line: MetroLine, x: number) =>
  Array.from({ length: line.trackCount }, (_, lane) => line.centerZ(x, 'main', lane));

test('direct main-line entry is on the double track, clear of both station fans', () => {
  const line = new MetroLine(layout);
  for (const id of [0, 4, 8, 15, 1234]) {
    const station = line.stationAt(id);
    const { x } = line.departure('mainline', station, 1, 0, layout.bayLength);
    expect(x - station.x).toBeGreaterThan(line.stationLead);
    expect(line.stationX(id + 1) - x).toBeGreaterThan(line.stationLead);
    for (const sign of [-1, 1]) {
      expect(new Set(centers(line, station.x + sign * 440)).size).toBe(2);
      expect(new Set(centers(line, x + sign * 24)).size).toBe(2);
    }
  }
});

test('the ten airport platforms merge into two rendered leads before the airport tunnel', () => {
  const line = new MetroLine(layout), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const { platformEnd, tunnelStart } = line.airport;
  const lanes = Array.from({ length: 10 }, (_, i) => i);
  try {
    for (const x of [platformEnd, platformEnd + 450, tunnelStart, line.airport.firstJoin - 100]) {
      const expected = x === platformEnd ? 10 : 2;
      const pose = line.track(x, 'airport', 0);
      world.train.resetAt(x, 'airport');
      world.update({ x: 0, z: 0 }, railPose(pose));
      const rails: Object3D[] = [];
      scene.traverse(node => {
        if (node.userData.railRoute === 'airport' && node.position.x <= x && x < node.userData.railEnd) rails.push(node);
      });
      expect(rails).toHaveLength(expected);
      const paths = lanes.map(lane => line.track(x, 'airport', lane));
      expect(new Set(paths.map(p => p.z)).size).toBe(expected);
      for (const [lane, path] of paths.entries()) {
        const lead = rails.find(rail => line.centerZ(x, 'airport', rail.userData.railLane) === path.z);
        expect(lead, String(lane)).toBeDefined();
        expect(path.bank).toBeCloseTo(line.track(x, 'airport', lead!.userData.railLane).bank, 5);
      }
    }
  } finally { world.dispose(); }
});

test.each([100.1, 320, 1600])('airport throat stays ordered and smooth with radius %f m', radius => {
  const line = new MetroLine({ ...layout, track: { ...layout.track!, radius } });
  let worst = 0, gap = Infinity;
  for (let x = line.airport.platformEnd; x < line.airport.join; x += 2) {
    for (let lane = 0; lane < 10; lane++) {
      worst = Math.max(worst, Math.abs(line.curvature(x, 'airport', lane)));
      if (lane) gap = Math.min(gap, line.centerZ(x, 'airport', lane) - line.centerZ(x, 'airport', lane - 1));
    }
  }
  expect(worst).toBeLessThan(1 / radius);
  expect(gap).toBeGreaterThanOrEqual(-1e-6);
});

test.each([6, 8, 10])('fans two through tracks into %i station tracks and back on smooth opposing leads', tracks => {
  const track = readRailGeometry({ tracks, structure: 'buried', mainOnly: true, curve: 0 })!;
  const line = new MetroLine({ ...layout, track });
  const stop = line.stationX(12), half = tracks / 2;
  for (const sign of [-1, 1]) {
    const mid = (stop + line.stationX(12 + sign)) / 2;
    expect(new Set(centers(line, mid)).size).toBe(2);
    expect(new Set(centers(line, stop + sign * 55)).size).toBe(tracks);
    const reached = new Set<number>();
    let maxCurvature = 0, last = line.extraWidth;
    for (let d = 0; d < Math.abs(mid - stop); d += 2) {
      const x = stop + sign * d, z = centers(line, x);
      const width = z.at(-1)! - z[0];
      expect(width).toBeLessThanOrEqual(last + 1e-6);
      expect(z).toEqual([...z].sort((a, b) => a - b));
      expect(z[half] - z[half - 1]).toBeCloseTo(track.separation);
      reached.add(new Set(z).size);
      last = width;
      for (let lane = 0; lane < tracks; lane++)
        maxCurvature = Math.max(maxCurvature, Math.abs(line.curvature(x, 'main', lane)));
    }
    expect(reached.size).toBe(half);
    expect(maxCurvature).toBeLessThan(1 / track.radius);
  }
  expect(line.bridgeSection((stop + line.stationX(13)) / 2).width).toBeLessThan(20);
});

test('allocates room for station switches when a long platform nearly fills a short gap', () => {
  const short = new MetroLine({ ...layout, firstGap: 700, spacing: 'fixed' });
  expect(short.stationX(2) - short.stationX(1)).toBe(700);
  const line = new MetroLine({ ...layout, firstGap: 700, secondGap: 700, spacing: 'fixed', platformReserve: 650 });
  const a = line.stationX(12), b = line.stationX(13);
  expect(new Set(centers(line, (a + b) / 2)).size).toBe(2);
  for (const dx of [-325, 325]) {
    expect(new Set(centers(line, a + dx)).size).toBe(6);
    expect(line.railY(a + dx)).toBeCloseTo(line.railY(a), 6);
  }
  expect(line.nearestStationId(line.stationX(100000))).toBe(100000);
});

test('limits terrain cuts and bridge clearance to the physical double track even after terrain sampling', () => {
  const line = new MetroLine({ ...layout, track: { ...layout.track!, mainOnly: true } });
  const x = (line.stationX(8) + line.stationX(9)) / 2;
  const edge = line.centerZ(x, 'main', 5), y = line.railY(x) + 35;
  expect(line.limitFill(x, edge + 18, y)).toBe(y);
  line.terrainHeight(x, edge, 0, y);
  expect(line.limitFill(x, edge + 18, y)).toBe(y);
  expect(line.limitFill(x, edge + 3, y)).toBeLessThan(y);
  expect(line.crossesBelow({ x, z: edge + 18, y }, 3)).toBe(false);
  expect(line.crossesBelow({ x, z: edge, y }, 3)).toBe(true);
});

test('only builds two sets of rails between stations and keeps oncoming traffic on the other line', () => {
  const line = new MetroLine(layout), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const station = line.stationAt(9), mid = (station.x + line.stationX(10)) / 2;
  try {
    world.train.lane = 1;
    world.train.resetAt(mid);
    world.update({ x: 0, z: 0 }, world.platform(station));
    const tracks: Object3D[] = [];
    scene.traverse(node => { if (node.userData.railRoute === 'main') tracks.push(node); });
    const count = (x: number) => tracks.filter(node => node.position.x <= x && node.userData.railEnd > x).length;
    expect(count(station.x)).toBe(6);
    expect(count(mid)).toBe(2);
    expect(scene.getObjectByName('rail-station-turnout')).toBeDefined();
    for (const lane of [1, 2, 4, 5]) {
      world.train.lane = lane;
      world.stepTraffic(.05);
      expect(world.opposingTrains.length).toBeGreaterThan(0);
      for (const other of world.opposingTrains)
        expect(Math.abs(line.centerZ(mid, 'main', lane) - line.centerZ(mid, 'main', other.lane))).toBeGreaterThan(5);
    }
  } finally { world.dispose(); }
});

test('reserves curvature for the station fan on road crossings', () => {
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined, layout).metroLine;
  let tightest = 0;
  for (let x = line.stationX(8); x < line.stationX(13); x += 3)
    for (const lane of line.platformLanes) tightest = Math.max(tightest, Math.abs(line.curvature(x, 'main', lane)));
  expect(tightest).toBeLessThan(1 / line.geometry.radius);
});

test.each([[6, 320, 110], [6, 320, 650], [10, 320, 110], [10, 1600, 110]])(
  'keeps %i tracks within a %i m curve radius around %i m platforms at minimum spacing',
  (tracks, radius, platformReserve) => {
    const track = readRailGeometry({ tracks, radius, structure: 'surface', mainOnly: true })!;
    const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
      { ...layout, firstGap: 700, spacing: 'fixed', platformReserve, track }).metroLine;
    let tightest = 0;
    for (let x = line.stationX(12); x < line.stationX(22); x += 3)
      for (const lane of line.platformLanes) tightest = Math.max(tightest, Math.abs(line.curvature(x, 'main', lane)));
    expect(tightest).toBeLessThan(1 / radius);
  });

test('keeps the normal underground service level at stops and eases the grade between them', () => {
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined, layout).metroLine;
  let steepest = 0, change = 0, hump = 0;
  for (let id = 6; id < 14; id++) {
    const start = line.stationX(id), end = line.stationX(id + 1);
    for (const dx of [-51, 51]) expect(line.railY(start + dx)).toBeCloseTo(line.railY(start), 6);
    for (let x = start; x < end; x += 2) {
      steepest = Math.max(steepest, Math.abs(line.grade(x)));
      change = Math.max(change, Math.abs(line.grade(x) - line.grade(x + 1)));
      hump = Math.max(hump, line.railY(x) - line.datum(x) + line.tunnelDepth - .38);
    }
  }
  expect(steepest).toBeLessThan(.036);
  expect(change).toBeLessThan(.00065);
  expect(hump).toBeLessThan(5);
});

test('provides solid pillars by the platforms and in the waiting hall clear of lift and stair openings', () => {
  const line = new MetroLine(layout), station = line.stationAt(8), plan = line.hallPlan(station);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  try {
    world.train.resetAt(line.stationX(10));
    world.update({ x: 0, z: 0 }, world.platform(station));
    const root = scene.getObjectByName('metro-station-8')!;
    scene.updateMatrixWorld();
    for (const { lane, halfWidth } of plan.platforms) {
      const side = line.platformSide(lane, station.id);
      for (const along of [-7, 7]) {
        const platform = line.platform(station, lane, station.x + along);
        const at = railWorld(station.x + along, platform.z - side * (halfWidth - 1.58));
        const ray = new Raycaster(new Vector3(at.x, platform.y + 2, at.z), new Vector3(-side, 0, 0), 0, 1);
        expect(ray.intersectObject(root)[0]?.distance).toBeCloseTo(.73, 2);
      }
    }
    expect(plan.columns.length).toBeGreaterThan(6);
    for (const p of plan.columns) {
      expect(plan.holes.some(h => p.x > h.start - 1 && p.x < h.end + 1 && Math.abs(h.z - p.z) < h.halfWidth + 1)).toBe(false);
      const body = new WalkingPhysics(), at = railWorld(station.x + p.x, p.z);
      body.reset(at.x, plan.level, at.z, 0);
      world.transit.update(body, .05, () => {});
      expect(world.constrainWalker(body, body.x - 1, body.z)).toBe(true);
    }
  } finally { world.dispose(); }
});

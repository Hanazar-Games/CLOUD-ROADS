import { expect, it } from 'vitest';
import { Matrix4, Mesh, Raycaster, Scene, Vector3, type InstancedMesh, type Material } from 'three';
import { BiomeSystem } from '../src/biome/BiomeSystem';
import { SeasonState } from '../src/season/SeasonState';
import { MetroWorld } from '../src/metro/MetroWorld';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainSurface } from '../src/terrain/TerrainSurface';
import { RoadSpine } from '../src/road/RoadSpine';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { CHUNK_SIZE } from '../src/world/ChunkPlanner';
import { carDoors, DEFAULT_METRO_SETTINGS, readRailGeometry, serviceLayout } from '../src/metro/MetroConfig';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { placeRailVehicle } from '../src/metro/TrainPose';
import { railLocal, railWorld } from '../src/metro/RailFrame';
import { createRailBridge, updateRailBridgeClearance } from '../src/metro/RailInfrastructure';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';
import { BRIDGE_DECK_Y, MetroLine, TUNNEL_ROOF } from '../src/metro/MetroLine';

const terrain = (settings?: Record<string, unknown>) => new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
  settings ? { firstGap: 1359, secondGap: 1425, track: readRailGeometry(settings) } : undefined);

it.each([[0, 32], [4, 120]] as const)('anticipates the road on long climbs and descents with grade %s (0 uses defaults)', (grade, limit) => {
  const height = terrain(grade ? { grade } : undefined), line = height.metroLine, road = height.mainRoad;
  const gaps: number[] = [];
  let point = road.start;
  while (point.position.z > -42000) {
    point = road.next(point).end;
    const { x, y, z } = point.position;
    if (z < -7000) gaps.push(Math.abs(height.airports[0].elevation + line.railY(railLocal(x, z).x) - y));
  }
  expect(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length).toBeLessThan(limit);
  for (let x = 8000; x < 46000; x += 13) expect(Math.abs(line.grade(x))).toBeLessThan((grade || 6) / 100 + .0001);
});

it.each(['ground', 'underground'])('reserves grade for short rises between %s tunnel approaches', structure => {
  const track = readRailGeometry({ structure, grade: 4, downhillGrade: 5, rise: 34, fall: 25, curve: 65 });
  const line = new HeightFunction('RAIL-ELEVATION', 'alpine', 'mountain', undefined,
    { firstGap: 1359, secondGap: 1425, track }).metroLine;
  const slopes = [];
  for (let x = line.stationX(9); x < line.stationX(13); x++) slopes.push(line.grade(x));
  expect(Math.max(...slopes)).toBeLessThanOrEqual(.0401);
  expect(Math.min(...slopes)).toBeGreaterThanOrEqual(-.0501);
  expect(Math.abs(line.datum(line.stationX(13)) - line.datum(line.stationX(9)))).toBeGreaterThan(1);
});

it.each([
  { seed: 'CLOUD-GLACIER', firstGap: 1222, secondGap: 1554, spacingSeed: 115, id: 61, grade: 6, downhillGrade: 40,
    radius: 100.1, tracks: 1, bridgeHeight: 80, cars: 25, model: 'rapid' as const },
  { seed: 'CLOUD-ISLES', firstGap: 802, secondGap: 1780, spacingSeed: 437, id: 8, grade: 12, downhillGrade: 12,
    radius: 140, tracks: 2, bridgeHeight: 6, cars: 15, model: 'mountain' as const },
])('keeps the steps of all $cars cars above the platform on a steep approach at $seed', fixture => {
  const { seed, firstGap, secondGap, spacingSeed, id, grade, downhillGrade, radius, tracks, bridgeHeight, cars, model } = fixture;
  const track = readRailGeometry({ radius, tracks, grade, downhillGrade, bridgeHeight, curve: 120, curveBends: 4,
    structure: 'viaduct', mainOnly: tracks === 1, syncRoadGrade: false, flyovers: true, separation: tracks === 1 ? 5.4 : 7,
    rise: tracks === 1 ? 35 : 4, fall: tracks === 1 ? 4 : 25, yardOffset: tracks === 1 ? 85 : 55, airportMergeSpacing: tracks === 1 ? 80 : 110 });
  expect(track).toBeDefined();
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const consist = { carLength: 22, cars, doors: 5 };
  const layout = serviceLayout({ ...DEFAULT_METRO_SETTINGS, layout: { firstGap, secondGap, spacingSeed, track }, consist });
  const line = new TerrainGenerator(seed, options, layout).height.metroLine;
  const train = new MetroPhysics(line, consist, undefined, undefined, model);
  const station = line.stationAt(id), body = new Mesh();
  train.resetAt(station.x);
  const steps: number[] = [];
  for (let i = 0; i < cars; i++) {
    placeRailVehicle(body, train, train.carFrame(i).body);
    body.updateMatrix();
    const { centers, width } = carDoors(train.consist, model, i === 0 ? [1] : i === cars - 1 ? [-1] : []);
    for (const z of centers) for (const end of [-.44, .44]) {
      const point = new Vector3(-1.555, 1.1395, z + width * end).applyMatrix4(body.matrix);
      expect(line.railY(point.x)).toBeCloseTo(line.railY(station.x), 6);
      steps.push(point.y - line.platform(station, 0, point.x).y);
    }
  }
  expect.soft(Math.min(...steps)).toBeGreaterThan(0);
  expect(Math.max(...steps)).toBeLessThan(.2);
});

it.each(['relative', 'fixed'])('reserves the requested platform length in the %s grade plan', altitudeMode => {
  const line = terrain({ structure: 'surface', platformLength: 480, altitudeMode, grade: 9, downhillGrade: 9 }).metroLine;
  let climb = 0;
  for (let id = 12; id <= 18; id++) {
    const x = line.stationX(id);
    for (let dx = -240; dx <= 240; dx += 8) expect(line.datum(x + dx)).toBeCloseTo(line.datum(x), 5);
    climb += Math.abs(line.datum(x) - line.datum(line.stationX(id + 1)));
  }
  expect(climb).toBeGreaterThan(5);
});

it.each(['fixed', 'cycles', 'relative'])('uses even a short open stretch between long platforms in %s mode', altitudeMode => {
  const track = readRailGeometry({ structure: 'surface', mainOnly: true, altitudeMode, platformLength: 650, grade: 9, downhillGrade: 9 });
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 700, secondGap: 700, spacing: 'fixed', track }).metroLine;
  let climb = 0;
  for (let id = 14; id < 36; id++) {
    const x = line.stationX(id);
    for (const dx of [-325, -260, 260, 325]) expect(line.railY(x + dx)).toBeCloseTo(line.railY(x), 6);
    for (let dx = 325; dx <= 375; dx++) expect(Math.abs(line.grade(x + dx))).toBeLessThan(.0901);
    climb += Math.abs(line.railY(x) - line.railY(line.stationX(id + 1)));
  }
  expect(climb).toBeGreaterThan(1);
});

it.each(['relative', 'fixed'])('budgets both tunnel and guide grades at close stops in %s mode', altitudeMode => {
  const make = (platformLength: number) => new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 700, secondGap: 700, spacing: 'fixed', track: readRailGeometry({ structure: 'ground',
      mainOnly: true, syncRoadGrade: false, altitudeMode, platformLength, grade: 12, downhillGrade: 12 }) }).metroLine;
  const auto = make(0), long = make(480);
  let steepest = 0, uneven = 0;
  for (let id = 14; id < 22; id++) {
    const x = auto.stationX(id);
    for (let dx = -325; dx <= 325; dx += 2) {
      steepest = Math.max(steepest, Math.abs(auto.grade(x + dx)));
      if (Math.abs(dx) <= 240) uneven = Math.max(uneven, Math.abs(long.railY(x + dx) - long.railY(x)));
    }
  }
  expect.soft(steepest).toBeLessThan(.0501);
  expect(uneven).toBeLessThan(.001);
});

it('eases the crest where the first mixed station ramp crosses the airport descent', () => {
  const track = readRailGeometry({ radius: 600, grade: 40, downhillGrade: 40, curve: 60, tracks: 1, structure: 'ground',
    bedWidth: 6.8, syncRoadGrade: false, yardOffset: 85, curveBends: 1, rise: 4, fall: 25, airportMergeSpacing: 200 });
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-COAST') };
  const line = new TerrainGenerator('CLOUD-COAST', options,
    { firstGap: 731, secondGap: 1271, spacing: 'fixed', spacingSeed: 570, track }).height.metroLine;
  let change = 0;
  for (let x = 3080; x < 3200; x++) change = Math.max(change, Math.abs(line.grade(x + 1) - line.grade(x)));
  expect(change).toBeLessThan(.002);
});

it.each([
  { firstGap: 2200, secondGap: 1440, depth: 6, grade: 1, airportMergeSpacing: 200, spacingSeed: 148, spacing: 'fixed' as const },
  { firstGap: 3200, secondGap: 956, depth: 10, grade: 4, airportMergeSpacing: 110, spacingSeed: 2028, spacing: 'random' as const },
])('keeps overlapping ramps within the $grade% grade control at both airport portals', fixture => {
  const { firstGap, secondGap, depth, grade, airportMergeSpacing, spacingSeed, spacing } = fixture;
  const track = readRailGeometry({ structure: 'ground', depth, grade, downhillGrade: grade, mainOnly: true, tunnelLength: 620, airportMergeSpacing });
  const line = new MetroLine({ firstGap, secondGap, spacing, spacingSeed, track });
  let steepest = 0;
  for (const portal of [line.airport.tunnelStart, line.airport.tunnelEnd]) {
    expect(line.railY(portal)).toBeCloseTo(.38 - line.airportDepth, 6);
    for (let x = portal - 1800; x <= portal + 1800; x++) steepest = Math.max(steepest, Math.abs(line.grade(x)));
  }
  expect(steepest).toBeLessThan(grade / 100 + .00001);
});

it('eases the short climb between two 650 m underground platforms 700 m apart', () => {
  const track = readRailGeometry({ structure: 'underground', platformLength: 650, grade: 6, downhillGrade: 6 });
  const line = new MetroLine({ firstGap: 700, secondGap: 700, spacing: 'fixed', track });
  const x = line.stationX(20) + 350;
  expect(line.railY(x)).toBeGreaterThan(line.railY(x - 25));
  expect(line.grade(x - 1) - line.grade(x + 1)).toBeLessThan(.005);
});

it.each([480, 650])('holds the first %i m platform level and recovers the shared bridge deck after a short gap', platformLength => {
  const track = readRailGeometry({ structure: 'ground', platformLength, mainOnly: true, syncRoadGrade: false, grade: 12, downhillGrade: 12 });
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 700, secondGap: 700, spacing: 'fixed', track }).metroLine;
  const start = line.stationX(0), bridge = line.sharedBridge!;
  for (const dx of [-platformLength / 2, -60, 60, platformLength / 2])
    expect.soft(line.railY(start + dx)).toBeCloseTo(line.railY(start), 5);
  for (const x of [bridge.start, (bridge.start + bridge.end) / 2, bridge.end])
    expect(line.railY(x)).toBeCloseTo(.38, 5);
});

it.each([1, 3, 6])('does not compound the yard and underground approaches at %i percent', grade => {
  const track = readRailGeometry({ structure: 'underground', syncRoadGrade: false, grade, downhillGrade: grade });
  const line = new MetroLine({ firstGap: 1359, secondGap: 1359, spacing: 'fixed', track });
  let steepest = 0;
  for (let x = line.yardSpawn; x < line.turnout; x++) steepest = Math.max(steepest, Math.abs(line.grade(x, 'yard')));
  expect(line.railY(line.yardSpawn, 'yard')).toBeCloseTo(.38, 6);
  expect(line.railY(line.turnout, 'yard')).toBeCloseTo(line.railY(line.turnout), 6);
  expect(steepest).toBeLessThan(grade / 100 + .00001);
});

it.each([
  { firstGap: 700, secondGap: 2180, id: 16, platformLength: 0, grade: 1, downhillGrade: 3, depth: 6 },
  { firstGap: 1410, secondGap: 1100, id: 13, platformLength: 620, grade: 6, downhillGrade: 40, depth: 10 },
  { firstGap: 3200, secondGap: 1100, id: 19, platformLength: 650, grade: 1, downhillGrade: 6, depth: 6 },
])('fits rolling relief between unequal $firstGap/$secondGap m station intervals', fixture => {
  const { firstGap, secondGap, id, platformLength, grade, downhillGrade, depth } = fixture;
  const track = readRailGeometry({ structure: 'ground', platformLength, grade, downhillGrade, depth,
    mainOnly: true, syncRoadGrade: false, rise: 10, fall: 12, tunnelLength: 360 });
  const line = new MetroLine({ firstGap, secondGap, track });
  let max = 0, min = 0;
  for (let x = line.stationX(id); x < line.stationX(id + 2); x++) {
    max = Math.max(max, line.grade(x));
    min = Math.min(min, line.grade(x));
  }
  expect(max).toBeLessThan(grade / 100 + .0001);
  expect(min).toBeGreaterThan(-downhillGrade / 100 - .0001);
});

it.each([3, 12])('reserves the slope at the join of consecutive short tunnel ramps with %i percent grades', grade => {
  const track = readRailGeometry({ structure: 'ground', platformLength: 650, mainOnly: true, syncRoadGrade: false, grade, downhillGrade: grade });
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 759, secondGap: 759, spacing: 'fixed', track }).metroLine;
  expect(Math.abs(line.grade(10936.625))).toBeLessThan(grade / 100 + .00001);
});

it.each([
  { structure: 'ground', firstGap: 970, depth: 10 },
  { structure: 'underground', firstGap: 930, depth: 10 },
  { structure: 'surface', firstGap: 700, depth: 8.4 },
  { structure: 'viaduct', firstGap: 700, depth: 8.4 },
])('reserves the entire platform at both airport approaches on $structure tracks', ({ structure, firstGap, depth }) => {
  const track = readRailGeometry({ structure, depth, grade: 12, downhillGrade: 12, syncRoadGrade: false, mainOnly: true, platformLength: 650 });
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap, secondGap: firstGap, spacing: 'fixed', track }).metroLine;
  let deviation = 0, steepest = 0;
  for (let id = 0; id < 24; id++) {
    const stop = line.stationX(id);
    for (let dx = -325; dx <= 325; dx += 5)
      deviation = Math.max(deviation, Math.abs(line.railY(stop + dx) - line.railY(stop)));
    for (let x = stop + 325; x < line.stationX(id + 1) - 325; x += 2)
      steepest = Math.max(steepest, Math.abs(line.grade(x)));
  }
  expect.soft(deviation).toBeLessThan(.001);
  expect(steepest).toBeLessThan(.1201);
  for (const lane of [0, 4, 9]) {
    const x = line.airportJoin(lane);
    expect(line.railY(x - .01, 'airport', lane)).toBeCloseTo(line.railY(x), 5);
  }
  if (line.sharedBridge) expect(line.railY(line.sharedBridge.start)).toBeCloseTo(.38, 5);
});

it('returns from a short station ramp before the first tower of a nearby shared span', () => {
  const options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get('CLOUD-CALDERA') };
  const track = readRailGeometry({ structure: 'ground', platformLength: 480, grade: 12, downhillGrade: 40, depth: 10,
    syncRoadGrade: false, rise: 35, flyovers: true, tunnelLength: 520, bridgeHeight: 32 });
  const line = new TerrainGenerator('CLOUD-CALDERA', options, { firstGap: 731, secondGap: 1100, spacingSeed: 3446, track }).height.metroLine;
  expect(line.railY(line.sharedBridge!.start)).toBeCloseTo(.38, 6);
});

it('holds the selected grade through the narrow crest outside the underground airport throat', () => {
  const track = readRailGeometry({ structure: 'underground', platformLength: 650, mainOnly: true, syncRoadGrade: false, grade: 3, downhillGrade: 3 });
  const line = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 805, secondGap: 805, spacing: 'fixed', track }).metroLine;
  let steepest = 0;
  for (let x = line.airport.tunnelEnd; x < line.airport.tunnelEnd + 1200; x += .25)
    steepest = Math.max(steepest, Math.abs(line.grade(x)));
  expect(steepest).toBeLessThan(.03001);
});

it('captures the short incline between the airport and the next long platform', () => {
  const track = readRailGeometry({ structure: 'underground', platformLength: 650, grade: 6, downhillGrade: 40, depth: 10,
    syncRoadGrade: false, rise: 35, tunnelLength: 360, bridgeHeight: 32 });
  const seed = 'CLOUD-RIDGE', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed) };
  const line = new TerrainGenerator(seed, options, { firstGap: 1410, secondGap: 1100, spacingSeed: 1643, track }).height.metroLine;
  expect(line.grade(7390)).toBeLessThan(.06001);
});

it('softens steep road grades in synced mode and respects independent train limits', () => {
  const options = { ...DEFAULT_OPTIONS, maxGrade: .12 };
  const make = (track?: Record<string, unknown>) => new HeightFunction('RAIL-GRADES', 'alpine', 'mountain', options,
    { firstGap: 1359, secondGap: 1425, track: readRailGeometry(track) }).metroLine;
  expect(make().geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ grade: 12, downhillGrade: 9 }).geometry).toMatchObject({ grade: 12, downhillGrade: 9 });
  expect(make({ curve: 12 }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ grade: 3, downhillGrade: 5 }).geometry).toMatchObject({ grade: 3, downhillGrade: 5 });
  expect(make({ grade: 4, syncRoadGrade: true }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(make({ altitudeMode: 'fixed' }).geometry).toMatchObject({ grade: 6, downhillGrade: 6 });
  expect(readRailGeometry({ syncRoadGrade: 'yes' })).toBeUndefined();
});

it('follows road relief after clearing the airport access and keeps manual elevations independent', () => {
  const full = terrain(), half = terrain({ roadRelief: 50 }), flat = terrain({ roadRelief: 0 });
  const x = full.metroLine.stationX(6);
  expect(full.metroLine.datum(full.metroLine.underpass.end)).toBe(0);
  expect(full.metroLine.datum(x)).toBeGreaterThan(80);
  expect(flat.metroLine.datum(x)).toBe(0);
  expect(half.metroLine.datum(x)).toBeGreaterThan(20);
  expect(half.metroLine.datum(x)).toBeLessThan(full.metroLine.datum(x));
  for (const { metroLine: line } of [full, half, flat]) {
    expect(line.datum(line.airport.tunnelStart + 120)).toBe(0);
    for (let at = line.airport.tunnelStart; at < x + 1200; at += 9) expect(Math.abs(line.grade(at))).toBeLessThan(.0601);
  }
  const manual = (roadRelief: number) => terrain({ altitudeMode: 'fixed', roadRelief }).metroLine.datum(20000);
  expect(manual(0)).toEqual(manual(150));
});

it('tunes automatic viaducts without changing rail heights or filling the valley floor', () => {
  const low = terrain({ bridgeThreshold: 3, bridgeTransition: 40 }).metroLine;
  const high = terrain({ bridgeThreshold: 40, bridgeTransition: 40 }).metroLine;
  const gradual = terrain({ bridgeThreshold: 3, bridgeTransition: 240 }).metroLine;
  let threshold = false, transition = false;
  for (let x = 8500; x < 34000 && !(threshold && transition); x += 16) {
    const lift = low.bridgeClearance(x);
    threshold ||= lift > high.bridgeClearance(x) + 2;
    transition ||= lift > gradual.bridgeClearance(x) + 2;
    expect(low.railY(x)).toBeCloseTo(high.railY(x));
  }
  expect(threshold && transition).toBe(true);
  for (const invalid of [{ roadRelief: 151 }, { bridgeThreshold: 0 }, { bridgeTransition: 10 }])
    expect(readRailGeometry(invalid)).toBeUndefined();
});

it('plans the same heights when visiting distant stations first or cancelling a jump', () => {
  const a = terrain().metroLine, b = terrain().metroLine;
  const stops = [9250, 12300, 25650, 36530, 43120];
  const expected = stops.map(x => a.railY(x));
  const jump = b.guide!.jump(180000);
  expect(jump(0)).toBe(false);
  expect([...stops].reverse().map(x => b.railY(x)).reverse()).toEqual(expected);
  expect(jump(Infinity)).toBe(true);
  expect(stops.map(x => b.railY(x))).toEqual(expected);
});

it('spans a natural valley with a supported deck while retaining the floor, stations and depot entrances', () => {
  const height = terrain(), line = height.metroLine, x = line.stationX(18) + 700;
  const p = railWorld(x, line.centerZ(x)), ground = height.sample(p.x, p.z);
  expect(height.airports[0].elevation + line.railY(x) - ground).toBeGreaterThan(30);
  expect(Math.abs(ground - height.roadTerrain.sample(p.x, p.z))).toBeLessThan(12);
  const bridge = createRailBridge(line, 'main', 0, x - 120, x + 120);
  const deck = bridge!.getObjectByName('rail-bridge-deck')!;
  expect(deck.children.length).toBeLessThanOrEqual(3);
  for (const mesh of deck.children) {
    expect(mesh).toBeInstanceOf(Mesh);
    const geometry = (mesh as Mesh).geometry;
    expect(geometry.index!.count).toBeGreaterThan(0);
    expect(geometry.attributes.normal.count).toBe(geometry.attributes.position.count);
    geometry.computeBoundingSphere();
    expect(Number.isFinite(geometry.boundingSphere!.radius)).toBe(true);
  }
  expect(bridge?.getObjectByName('rail-bridge-piers')).toBeDefined();
  expect(bridge?.getObjectByName('rail-bridge-bearings')).toBeDefined();
  expect(createRailBridge(line, 'main', 1, x - 120, x + 120)).toBeUndefined();
  for (const at of [line.stationX(18) + 170, line.stationX(19), line.nextDepot(x, 1)!.start, line.airport.join]) {
    const point = railWorld(at, line.centerZ(at));
    expect(height.sample(point.x, point.z)).toBeCloseTo(height.airports[0].elevation + line.railY(at) - .65);
  }
  for (const structure of ['surface', 'underground']) {
    const manual = terrain({ structure }).metroLine;
    expect(createRailBridge(manual, 'main', 0, x - 120, x + 120)).toBeUndefined();
  }
});

it.each([[1800, 6], [1100, 12]])('preserves the valley and seats both ends of each footing at %i m station spacing', (spacing, station) => {
  const options = { ...DEFAULT_OPTIONS, terrain: 'badlands' as const, elevationMode: 'fixed' as const, altitudeMin: 4000, altitudeMax: 4000,
    mountainHeight: 'range' as const, mountainMin: 200, mountainMax: 200, landmarkBridges: false };
  const track = readRailGeometry({ tracks: 2, separation: 10, curve: 0, structure: 'ground', sidingInterval: 0, flyovers: false });
  const generator = new TerrainGenerator('ALIGN-6', options, { firstGap: spacing, secondGap: spacing, track });
  const h = generator.height, line = h.metroLine, start = line.stationX(station) + 350;
  const middle = (line.stationX(station) + line.stationX(station + 1)) / 2, end = middle + 16;
  const spine = new RoadSpine(h.mainRoad);
  while (!spine.update(railWorld(middle, 0).z, 8)) { /* stream to the crossing */ }
  const bridges = new BridgeDetector(h, options).detect(spine.samples);
  const tunnels = new TunnelDetector(h, options).detect(spine.samples, bridges);
  const corridor = RoadCorridor.fromSamples(spine.samples, bridges, options, tunnels);
  const tiles = new Map<string, TerrainSurface>();
  let cells: 64 | 16 | 8 = 64;
  function ground(s: number, across: number) {
    const { x, z } = railWorld(s, across);
    return renderedHeight(x, z);
  }
  function renderedHeight(x: number, z: number) {
    const i = Math.floor(x / CHUNK_SIZE), j = Math.floor(z / CHUNK_SIZE);
    const key = [i, j, cells].join();
    if (!tiles.has(key)) tiles.set(key, new TerrainSurface(cells, generator.generate(i, j, cells, corridor.forChunk(i, j), [], false).positions));
    return tiles.get(key)!.sample(x - i * CHUNK_SIZE, z - j * CHUNK_SIZE).height;
  }
  let steepest = 0;
  let previous = ground(start, line.centerZ(start));
  for (let x = start + 4; x <= end; x += 4) {
    const y = ground(x, line.centerZ(x));
    steepest = Math.max(steepest, Math.abs(y - previous));
    previous = y;
  }
  const bridge = createRailBridge(line, 'main', 0, start, end)!;
  const piers = bridge.getObjectByName('rail-bridge-piers')!.children[0] as InstancedMesh;
  const matrix = new Matrix4(), point = new Vector3();
  const initial = piers.instanceMatrix.array.slice();
  for (cells of [64, 8, 16, 64] as const) {
    updateRailBridgeClearance(bridge, corridor, h.airports[0].elevation, renderedHeight);
    let gap = -Infinity, footings = 0;
    for (let i = 0; i < piers.count; i++) {
      piers.getMatrixAt(i, matrix);
      if (Math.abs(matrix.elements[5] - 1.6) > .001) continue;
      footings++;
      for (const x of [-.5, .5]) for (const z of [-.5, .5]) {
        point.set(x, -.5, z).applyMatrix4(matrix);
        gap = Math.max(gap, point.y + h.airports[0].elevation - ground(start + point.x, point.z));
      }
    }
    expect(footings).toBeGreaterThan(2);
    expect.soft(gap, cells + ' cells').toBeLessThan(0);
  }
  expect(piers.instanceMatrix.array).toEqual(initial);
  const average = (options.altitudeMin - options.mountainMin) * 4 / (middle - start);
  expect.soft(steepest).toBeLessThan(average * 1.65);
  let largestFill = 0;
  for (let side = -280; side <= 280; side += 4) {
    const across = line.centerZ(middle) + side;
    const { x, z } = railWorld(middle, across);
    largestFill = Math.max(largestFill, ground(middle, across) - h.roadTerrain.sample(x, z));
  }
  expect(largestFill).toBeLessThan(8);
});

it.each([2, 4])('keeps the deck under all %i tracks through steep viaduct curves', tracks => {
  const track = readRailGeometry({ tracks, separation: 10, radius: 100.1, curve: 120, curveBends: 2,
    sidingInterval: 0, structure: 'viaduct', rise: 35, grade: 12, downhillGrade: 12 });
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800, track });
  const start = line.stationX(8) + 360, end = line.stationX(9) - 360;
  const deck = createRailBridge(line, 'main', 0, start, end)!.getObjectByName('rail-bridge-deck')!;
  const ray = new Raycaster();
  ray.ray.direction.set(0, -1, 0);
  let deckError = 0, walkingError = 0;
  for (let x = start + 40; x < end - 40; x += 11) {
    const y = line.railY(x) + BRIDGE_DECK_Y;
    const lanes = Array.from({ length: tracks }, (_, i) => line.centerZ(x, 'main', i));
    const margin = (line.geometry.bedWidth / 2 + .55) / Math.sin(line.track(x).heading);
    for (const z of [lanes[0] - margin, ...lanes, lanes[tracks - 1] + margin]) {
      ray.ray.origin.set(x - start, y + 3, z);
      const top = ray.intersectObject(deck)[0].point.y;
      deckError = Math.max(deckError, Math.abs(top - y));
      walkingError = Math.max(walkingError, Math.abs(line.pedestrianSurface(x, z, 98, Infinity)! - top));
    }
  }
  expect(deckError).toBeLessThan(.05);
  expect(walkingError).toBeLessThan(.05);
});

it.each([0, 3])('seats both drains and the canted ballast on a climbing deck in lane %i', lane => {
  const track = readRailGeometry({ tracks: 4, separation: 10, bedWidth: 6.8, radius: 100.1, curve: 120, curveBends: 2,
    sidingInterval: 0, structure: 'viaduct', rise: 45, grade: 12, downhillGrade: 12 });
  const line = new MetroLine({ firstGap: 1800, secondGap: 1800, track });
  const world = new MetroWorld(new Scene(), 0, line), start = line.stationX(8) + 360;
  const root = world['createTrack']('main', lane, start, start + 290);
  const bridge = lane ? createRailBridge(line, 'main', 0, start, start + 290)! : root;
  const deck = bridge.getObjectByName('rail-bridge-deck')!, bed = root.getObjectByName('rail-ballast-formation')!;
  const drains = root.getObjectByName('rail-drainage-channels') as InstancedMesh;
  const ties = root.getObjectByName('rail-track-sleepers') as InstancedMesh;
  const ray = new Raycaster(), matrix = new Matrix4(), point = new Vector3();
  let drainError = 0, bedError = 0, tieError = 0;
  for (let i = 4; i < drains.count - 4; i++) {
    drains.getMatrixAt(i, matrix);
    for (const side of [-.15, .15]) for (const end of [-.5, .5]) {
      point.set(side, 0, end).applyMatrix4(matrix);
      ray.ray.direction.set(0, -1, 0);
      ray.ray.origin.copy(point).y += 2;
      const top = ray.intersectObject(deck)[0].point.y;
      drainError = Math.max(drainError, Math.abs(point.y - top));
    }
  }
  for (let i = 8; i < ties.count - 8; i += 9) {
    ties.getMatrixAt(i, matrix);
    for (const side of [-.44, .44]) {
      point.set(side, .25, 0).applyMatrix4(matrix);
      ray.ray.direction.set(0, -1, 0);
      ray.ray.origin.copy(point).y += 2;
      const top = ray.intersectObject(deck)[0].point.y;
      tieError = Math.max(tieError, Math.abs(point.y - ray.intersectObject(bed)[0].point.y));
      ray.ray.direction.set(0, 1, 0);
      ray.ray.origin.y = top - 1;
      bedError = Math.max(bedError, Math.abs(top - ray.intersectObject(bed)[0].point.y));
    }
  }
  expect(drainError).toBeLessThan(.01);
  expect(bedError).toBeLessThan(.01);
  expect(tieError).toBeLessThan(.015);
  world.dispose();
});

it('keeps ground-level drains and the banked formation seated on rendered terrain through tight bends', () => {
  const track = readRailGeometry({ tracks: 4, separation: 10, bedWidth: 6.8, radius: 100.1, curve: 120, curveBends: 2,
    sidingInterval: 0, structure: 'surface', rise: 45, grade: 40, downhillGrade: 40, syncRoadGrade: false });
  const terrain = new TerrainGenerator('CLOUD-METRO-CUSTOM', undefined, { firstGap: 1800, secondGap: 1800, track });
  const line = terrain.height.metroLine, elevation = terrain.height.airports[0].elevation;
  const world = new MetroWorld(new Scene(), elevation, line), start = 15596;
  const root = world['createTrack']('main', 0, start, start + 768);
  const drains = root.getObjectByName('rail-drainage-channels') as InstancedMesh;
  const bed = root.getObjectByName('rail-ballast-formation') as Mesh;
  const tiles = new Map<string, TerrainSurface>();
  const ground = (p: Vector3) => {
    const { x, z } = railWorld(start + p.x, p.z);
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE), key = `${cx},${cz}`;
    if (!tiles.has(key)) tiles.set(key, new TerrainSurface(64, terrain.generate(cx, cz, 64, [], [], false).positions));
    return tiles.get(key)!.sample(x - cx * CHUNK_SIZE, z - cz * CHUNK_SIZE).height - elevation;
  };
  const matrix = new Matrix4(), point = new Vector3(), ray = new Raycaster();
  ray.ray.direction.set(0, 1, 0);
  let drainError = 0, baseError = 0, buried = 0;
  for (let i = 0; i < drains.count; i++) {
    drains.getMatrixAt(i, matrix);
    let highest = -Infinity;
    for (const side of [-.15, .15]) for (const end of [-.5, .5]) {
      point.set(side, 0, end).applyMatrix4(matrix);
      drainError = Math.max(drainError, Math.abs(point.y - ground(point)));
      point.set(side, .34, end).applyMatrix4(matrix);
      highest = Math.max(highest, point.y - ground(point));
    }
    if (highest < 0) buried++;
    if (i % 5 || i < 2 || i >= drains.count - 2) continue;
    point.set(i % 2 ? -.65 : .65, 0, 0).applyMatrix4(matrix);
    const floor = ground(point);
    ray.ray.origin.copy(point).y = floor - 1;
    baseError = Math.max(baseError, Math.abs(ray.intersectObject(bed)[0].point.y - floor));
  }
  expect(buried).toBe(0);
  expect(drainError).toBeLessThan(.01);
  expect(baseError).toBeLessThan(.01);
  const next = world['createTrack']('main', 0, start + 768, start + 1536);
  const nextBed = next.getObjectByName('rail-ballast-formation') as Mesh;
  const nextDrains = next.getObjectByName('rail-drainage-channels') as InstancedMesh;
  const vertices = bed.geometry.attributes.position, joint = new Vector3();
  for (let i = 0; i < 4; i++) {
    point.fromBufferAttribute(vertices, vertices.count - 4 + i).add(root.position);
    joint.fromBufferAttribute(nextBed.geometry.attributes.position, i).add(next.position);
    expect(point.distanceTo(joint)).toBeLessThan(.001);
  }
  for (let i = 0; i < 2; i++) {
    drains.getMatrixAt(drains.count - 2 + i, matrix);
    point.set(0, 0, -.5).applyMatrix4(matrix).add(root.position);
    nextDrains.getMatrixAt(i, matrix);
    joint.set(0, 0, .5).applyMatrix4(matrix).add(next.position);
    expect(point.x).toBeGreaterThan(joint.x);
    expect(point.distanceTo(joint)).toBeLessThan(.03);
  }
  world.dispose();
});

it('boards from the bridge walkway and lets lower probes pass under the deck', () => {
  for (const settings of [undefined, { structure: 'viaduct' }]) {
    const line = terrain(settings).metroLine;
    const departure = line.departure('mainline', line.stationAt(19));
    expect(line.bridgeClearance(departure.x)).toBeGreaterThan(6);
    expect(line.pedestrianSurface(departure.x, departure.z, 98, Infinity)).toBeCloseTo(departure.y);
    expect(line.pedestrianSurface(departure.x, departure.z, 98, departure.y - 2)).toBeUndefined();
    expect(line.pedestrianSurface(departure.x, line.centerZ(departure.x) - 25, 98, Infinity)).toBeUndefined();
  }
});

it('matches ground material, keeps foliage switches live and streams reinforced portals', () => {
  const height = terrain(), line = height.metroLine, scene = new Scene(), at = line.stationX(27);
  const position = { ...railWorld(at, line.centerZ(at)), y: height.airports[0].elevation + line.railY(at) };
  const environment = { biomes: new BiomeSystem(height.seed), season: new SeasonState('alpine'), density: 1 };
  const world = new MetroWorld(scene, height.airports[0].elevation, line, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, environment);
  world.update({ x: 0, z: 0 }, position);
  const hill = scene.getObjectByName('rail-tunnel-land') as Mesh;
  expect(hill.material).toMatchObject({ vertexColors: true });
  expect((hill.material as Material).customProgramCacheKey()).toContain('season:terrain');
  const forest = scene.getObjectsByProperty('name', 'rail-ridge-pine');
  expect(forest.length).toBeGreaterThan(0);
  expect(scene.getObjectByName('rail-portal-markers')).toBeDefined();
  world.update({ x: 0, z: 0 }, position, false);
  expect(forest.every(tree => !tree.visible)).toBe(true);
  world.dispose();
});

it('buries the two outer edges of the airport tunnel cover in the actual hillside', () => {
  const height = terrain(), line = height.metroLine, land = new RailTunnelLand(line);
  for (const branch of [false, true]) {
    const start = 5350;
    const mesh = land.mesh(start, start + 4, branch)!;
    const positions = mesh.geometry.attributes.position, i = branch ? positions.count / 2 - 1 : 0;
    const point = railWorld(start, positions.getZ(i));
    expect(positions.getY(i) + height.airports[0].elevation).toBeLessThan(height.sample(point.x, point.z));
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it('builds a wide ridge over a mountain bore while leaving the portals and the underground track clear', () => {
  const height = terrain(), line = height.metroLine, land = new RailTunnelLand(line);
  const station = line.stationX(27), x = station + 155, z = line.centerZ(x);
  const roof = line.datum(x) + TUNNEL_ROOF;
  expect(land.surface(x, z)).toBeGreaterThan(roof + 32);
  expect(land.surface(x, z + 64)).toBeGreaterThan(roof + 5);
  const point = railWorld(x, z);
  expect(height.sample(point.x, point.z)).toBeCloseTo(height.airports[0].elevation + line.railY(x) - .65);
  for (const at of [station, station - 60, station + line.geometry.tunnelLength / 2])
    expect(land.surface(at, line.centerZ(at))).toBeUndefined();
  const mesh = land.mesh(station - 265, station + 265)!;
  mesh.geometry.computeBoundingBox();
  expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(roof + 32);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

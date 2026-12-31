import { expect, it } from 'vitest';
import { Group, Matrix4, Scene, ShaderLib, type InstancedMesh, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from 'three';
import { stationHall } from '../src/metro/StationHall';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, TUNNEL_ROOF } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose, railWorld } from '../src/metro/RailFrame';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RailDistricts, railDistrictBuildings } from '../src/world/RailDistricts';
import { HeightFunction } from '../src/terrain/HeightFunction';

it('leaves wide intact reaches between deep gorges in the central alpine valley', () => {
  for (const seed of ['CLOUD-ROAD-001', 'CLOUD-RIDGE', 'CLOUD-PINES']) {
    const height = new HeightFunction(seed);
    let last = -Infinity, cuts = 0;
    for (let z = -24000; z < 24000; z += 10) {
      const range = height.ranges.sample(z);
      if (range.height - height.naturalSample(range.x, z) < 70) continue;
      if (z - last > 480) {
        expect(z - last).toBeGreaterThan(1150);
        cuts++;
      }
      last = z;
    }
    expect(cuts).toBeGreaterThan(2);
    expect(cuts).toBeLessThan(18);
  }
});

const lineFor = (stationStyle = 'metro', stationExits = 4, structure = 'ground', tracks = 2) =>
  new MetroLine({ firstGap: 1359, secondGap: 1425, track: readRailGeometry({ stationStyle, stationExits, structure, tracks, cityDensity: 100 }) });

it('keeps wayside lights inside a narrow bridge parapet and dims them in daylight', () => {
  const height = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined, {
    firstGap: 1359, secondGap: 1425, track: readRailGeometry({ bedWidth: 3.8 }),
  });
  const line = height.metroLine, bridge = line.sharedBridge!;
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const mid = (bridge.start + bridge.end) / 2;
  world.update({ x: 0, z: 0 }, railPose(line.track(mid)));
  const lamps = scene.getObjectsByProperty('name', 'rail-line-lights') as InstancedMesh[];
  const bases = scene.getObjectsByProperty('name', 'rail-light-poles') as InstancedMesh[];
  const matrix = new Matrix4();
  let onDeck = 0;
  for (const mesh of bases) for (let i = 0; i < mesh.count; i += 4) {
    mesh.getMatrixAt(i, matrix);
    const x = mesh.parent!.position.x + matrix.elements[12];
    if (x < bridge.start || x > bridge.end) continue;
    const edge = bridge.z - line.bridgeSection(x).width / 2;
    expect(matrix.elements[14] - .27).toBeGreaterThan(edge + .32);
    expect(line.centerZ(x) - matrix.elements[14]).toBeGreaterThan(2.22);
    onDeck++;
  }
  expect(onDeck).toBeGreaterThan(20);
  const mesh = lamps.find(m => Math.abs(m.parent!.position.x - mid) < 768)!;
  const lamp = mesh.material as MeshBasicMaterial;
  const sleepers = mesh.parent!.getObjectByName('rail-track-sleepers') as InstancedMesh;
  const material = sleepers.material as MeshStandardMaterial;
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, null!);
  expect(shader.uniforms.waysideTint).toBeDefined();
  const data = shader.uniforms.tunnelStrip.value.image.data;
  mesh.getMatrixAt(0, matrix);
  const x = Math.round(matrix.elements[12] + shader.uniforms.stripGrid.value.x - .5);
  expect(data[x * 4 + 2]).toBeGreaterThan(220);
  expect(data[(x + 19) * 4 + 2]).toBe(0);
  world.updateWeather(.1, 0, 0, 1800, false);
  const day = lamp.color.r;
  expect(shader.uniforms.waysideTint.value.r).toBe(0);
  world.updateWeather(.1, 0, 1, 1800, false);
  expect(lamp.color.r).toBeGreaterThan(day);
  expect(shader.uniforms.waysideTint.value.r).toBeGreaterThan(0);
  world.dispose();
});

it('restores soil on covered railway segments without filling the bore, entrances or portals', () => {
  const line = lineFor(), scene = new Scene(), world = new MetroWorld(scene, 200, line);
  const station = line.stationAt(1), x = station.x + 151, z = line.centerZ(x);
  const p = railWorld(x, z);
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  expect(world.surface(p.x, p.z)).toBeGreaterThan(200 + TUNNEL_ROOF + 3);
  expect(world.surface(p.x, p.z, 200 + line.railY(x) + 2)).toBeUndefined();
  for (const at of [station.x, line.tunnelStart - 1, line.tunnelEnd + 1]) {
    const point = railWorld(at, line.centerZ(at));
    if (at === station.x) expect(world.surface(point.x, point.z)).toBeCloseTo(200 + line.lobbyY(at));
    else expect(world.surface(point.x, point.z) ?? 0).toBeLessThanOrEqual(200 + TUNNEL_ROOF + .01);
  }
  const cover = scene.getObjectByName('rail-tunnel-land') as Mesh;
  expect(cover.geometry.attributes.position.count).toBeGreaterThan(90);
  world.dispose();
});

it('reserves active street blocks for buildings and keeps outlying slopes wooded', () => {
  const height = new HeightFunction('city-a', 'alpine', 'mountain', undefined, lineFor().layout);
  const line = height.metroLine, x = line.stationX(0), edge = line.centerZ(x) + line.extraWidth;
  expect(line.inDistrict(x, edge + 100)).toBe(true);
  expect(line.inDistrict(x, edge + 350)).toBe(false);
  expect(line.inDistrict(x + 225, edge + 100)).toBe(false);
});

it('keeps tree crowns away from station signs and the entrance plaza', () => {
  const line = lineFor();
  for (const id of [0, 1, 2]) {
    const station = line.stationAt(id), { startZ } = line.stationForecourt(station);
    for (const side of [-1, 1]) {
      expect(line.clearsVegetation(station.x + side * 9, startZ)).toBe(true);
      expect(line.clearsVegetation(station.x + side * 35, line.centerZ(station.x) - 25)).toBe(true);
    }
  }
});

it('varies metro skylights across stations and keeps the shape stable after a reload', () => {
  const shapes = (seed: string) => {
    const line = new HeightFunction(seed).metroLine;
    return Array.from({ length: 10 }, (_, id) => {
      const station = line.stationAt(id);
      const group = new Group();
      stationHall(group, line, station, () => undefined, 120);
      const roof = group.getObjectByName('rail-skylight') as Mesh;
      roof.geometry.computeBoundingBox();
      const bounds = roof.geometry.boundingBox!;
      expect(bounds.min.y - line.lobbyY(station.x)).toBeGreaterThan(4);
      const shape = [bounds.max.y - bounds.min.y, roof.geometry.attributes.position.count];
      disposeAircraftObject(group);
      return shape;
    });
  };
  const first = shapes('CLOUD-LAKE');
  expect(new Set(first.map(String)).size).toBeGreaterThanOrEqual(3);
  expect(first).toEqual(shapes('CLOUD-LAKE'));
  expect(first).not.toEqual(shapes('CLOUD-PINES'));
});

it('validates the two station styles and two to four exits', () => {
  expect(readRailGeometry({ stationStyle: 'terminal', stationExits: 3 })).toMatchObject({ stationStyle: 'terminal', stationExits: 3 });
  for (const input of [{ stationStyle: 'invalid' }, { stationExits: 1 }, { stationExits: 5 }, { stationExits: 2.5 }])
    expect(readRailGeometry(input)).toBeUndefined();
});

it.each([['metro', 'underground', 4, 2], ['metro', 'surface', 2, 1], ['terminal', 'viaduct', 3, 4]] as const)(
  'builds a clear %s hall with pedestrian links above %s tracks', (style, structure, exits, tracks) => {
    const line = lineFor(style, exits, structure, tracks);
    const scene = new Scene(), world = new MetroWorld(scene, 0, line), station = line.stationAt(1);
    world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
    const building = scene.getObjectByName('metro-station-' + station.id)!;
    const hall = building.getObjectByName('rail-hall-' + style)!;
    expect(hall).toBeDefined();
    const roofs = hall.getObjectsByProperty('name', 'rail-exit') as Mesh[];
    expect(roofs).toHaveLength(exits);
    for (const roof of roofs) {
      roof.geometry.computeBoundingBox();
      const box = roof.geometry.boundingBox!, { x, y, z } = roof.position;
      const inner = x + Math.sign(x) * box.min.x, at = station.x + inner;
      const across = z + line.centerZ(at) - line.centerZ(station.x + x);
      expect(y + box.min.y - line.concourseSurface(at, across)!).toBeGreaterThan(2.2);
    }
    expect(hall.getObjectsByProperty('name', 'rail-escalator')).toHaveLength(2 * line.platformLanesAt(station.id).length);
    for (const name of ['rail-ticket-office', 'rail-security', 'rail-gates', 'rail-lift', 'rail-restroom', 'rail-stairs'])
      expect(hall.getObjectByName(name)).toBeDefined();
    expect(!!hall.getObjectByName('rail-vault')).toBe(style === 'terminal');
    for (const gap of line.hallPlan(station).openings) {
      const x = station.x + (gap.start + gap.end) / 2;
      if (structure === 'underground') expect(line.roofSurface(x, gap.z)).toBeUndefined();
      const z = gap.z + line.centerZ(x) - line.centerZ(station.x), s = railWorld(x, z);
      const height = (line.platform(station).y + line.hallY(x)) / 2;
      expect(world.surface(s.x, s.z, height + .4)).toBeCloseTo(height);
      const body = { ...railWorld(x, z + gap.halfWidth), y: height };
      expect(world.constrainWalker(body, s.x + gap.halfWidth - .36)).toBe(true);
      expect(body.x).toBeLessThan(s.x + gap.halfWidth - .3);
    }
    const at = station.x - 16, platform = line.platform(station, 0, at);
    const point = railWorld(at, platform.z);
    const mid = world.surface(point.x, point.z, line.hallY(at) + .4)!;
    expect(mid).toBeGreaterThan(platform.y + 1);
    expect(mid).toBeLessThan(line.hallY(at) - 1);
    expect(line.pedestrianSurface(at, platform.z, 98, platform.y + .1)).toBeCloseTo(platform.y);
    if (structure === 'underground') expect(line.roofSurface(at, platform.z)).toBeUndefined();
    world.dispose();
  });

it.each([0, 1])('keeps exit stairs outside the platform and its canopy with hub interval %i', hubInterval => {
  const line = new MetroLine({ firstGap: 1320, secondGap: 1400, track: readRailGeometry({ hubInterval, structure: 'surface', tracks: 4 }) });
  const station = line.stationAt(1), edge = line.platform(station, 3).z + line.platformWidth(station) / 2;
  for (const exit of line.hallPlan(station).exits.slice(2)) expect(exit.z - 2.3).toBeGreaterThan(edge + .5);
});

it('connects rear station landings to actual district sidewalks across the setback', () => {
  const line = lineFor('metro', 4, 'buried', 4), station = line.stationAt(11), plan = line.hallPlan(station);
  const viewer = railWorld(station.x, line.centerZ(station.x)), district = new RailDistricts(new Group(), 'city-a', line, []);
  district.update(viewer.x, viewer.z, { x: 0, z: 0 }, new RoadCorridor([]), () => 0, true);
  const exits = plan.exits.slice(2).map(exit => {
    const x = station.x + 66 * exit.side;
    for (const gap of [34, 48, 62])
      expect(line.clearsVegetation(x, line.centerZ(station.x) + line.extraWidth + gap)).toBe(true);
    const start = railWorld(x, exit.z + line.centerZ(x) - line.centerZ(station.x));
    const end = viewer.x + line.extraWidth + 61.5;
    for (let at = start.x + 2.5; at < end; at += .25)
      if (district.surface(at, start.z) === undefined) return false;
    return district.surface(end, start.z) !== undefined;
  });
  expect(exits).toContain(true);
  district.dispose();
});

it('serves the same stable lots with local streets, keeps streets out of plots and respects zero density', () => {
  const line = lineFor(), center = line.stationX(0), root = new Group(), terrain = () => 200, corridor = new RoadCorridor([]);
  const district = new RailDistricts(root, 'city-a', line, []), viewer = railWorld(center, line.centerZ(center));
  district.update(viewer.x, viewer.z, { x: 0, z: 0 }, corridor, terrain, true);
  const streets = root.getObjectByName('rail-district-streets') as InstancedMesh;
  expect(streets.count).toBeGreaterThan(5);
  const plots = railDistrictBuildings('city-a', line, [], corridor, terrain, center);
  root.updateMatrixWorld();
  for (let i = 0; i < streets.count; i++) {
    const matrix = streets.matrix.clone();
    streets.getMatrixAt(i, matrix);
    const m = matrix.premultiply(streets.matrixWorld).elements;
    for (const plot of plots)
      expect(Math.abs(m[12] - plot.x) >= (Math.abs(m[0]) + plot.width) / 2
        || Math.abs(m[14] - plot.z) >= (Math.abs(m[10]) + plot.length) / 2).toBe(true);
  }
  const paths = root.getObjectByName('rail-district-paths') as InstancedMesh;
  expect(paths.count).toBeGreaterThan(0);
  for (let i = 0; i < paths.count; i++) {
    const matrix = paths.matrix.clone();
    paths.getMatrixAt(i, matrix);
    const m = matrix.premultiply(paths.matrixWorld).elements;
    const dx = m[0] > m[10] ? m[0] / 2 + .1 : 0, dz = dx ? 0 : m[10] / 2 + .1;
    expect([-1, 1].filter(side => district.surface(m[12] + side * dx, m[14] + side * dz) !== undefined)).toHaveLength(1);
  }
  const first = streets.matrix.clone();
  streets.getMatrixAt(0, first);
  const m = first.premultiply(streets.matrixWorld).elements;
  expect(district.surface(m[12], m[14])).toBeCloseTo(200.16);
  expect(district.surface(m[12] + 3000, viewer.z)).toBeUndefined();
  district.dispose();
  expect(root.children).toHaveLength(0);
  const empty = new MetroLine({ ...line.layout, track: { ...line.geometry, cityDensity: 0 } });
  expect(railDistrictBuildings('city-a', empty, [], corridor, terrain, center)).toHaveLength(0);
});

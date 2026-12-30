import { Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine, TUNNEL_CEILING } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose } from '../src/metro/RailFrame';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { RailTunnelLand } from '../src/metro/RailTunnelLand';

const route = (tracks: number, depth = 8.4) => new MetroLine({ firstGap: 1400, secondGap: 1400,
  track: readRailGeometry({ structure: 'underground', tracks, depth, tunnelMargin: 3.6, mainOnly: true }) });

it.each(['ground', 'underground'])('keeps both ends of a long %s platform inside the level station bore', structure => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, platformReserve: 650,
    track: readRailGeometry({ structure, tunnelLength: 360 }) });
  const station = line.stationAt(21);
  for (const end of [-325, 325]) {
    const x = station.x + end;
    expect(line.inTunnel(x)).toBe(true);
    expect(line.boreCeiling(x, line.platform(station, 0, x).z, 644.2)).toBeCloseTo(line.datum(station.x) + TUNNEL_CEILING);
  }
});

it.each([1, 2, 4])('tapers the %i-track bore only beyond the platform and clears the outermost running gear', tracks => {
  const line = route(tracks), station = line.stationAt(8), x = station.x + 185;
  const bore = line.railBore(x, 90)!;
  const main = line.centerZ(x), last = line.centerZ(x, 'main', tracks - 1);
  expect(main - bore.north).toBeLessThan(5);
  expect(bore.south - last).toBeLessThan(5);
  expect(line.roofSurface(x, bore.north - 1, 90)).toBeUndefined();
  expect(line.roofSurface(x, main, 90)).toBeDefined();
  expect(line.boreCeiling(x, main, 90)!).toBeGreaterThan(line.boreCeiling(x, bore.north + .1, 90)! + 1);
  const longer = line.railBore(x, 600)!;
  expect(main - longer.north).toBeGreaterThan(6.6);
  expect(line.boreCeiling(x, main, 600)).toBeCloseTo(TUNNEL_CEILING);
  expect(line.railBore(station.x + line.geometry.tunnelLength / 2 + 1)).toBeUndefined();
  expect(line.railBore(line.underpass.start + 17)).toBeUndefined();
  const shallow = route(tracks, 6);
  for (const r of [line, shallow]) for (let d = -264; d <= 264; d += 8) {
    const at = r.stationX(8) + d;
    for (let lane = 0; lane < tracks; lane++) {
      const rail = r.track(at, 'main', lane);
      for (const dz of [-2, 0, 2]) expect(r.boreCeiling(at, rail.z + dz, 90)! - rail.y).toBeGreaterThan(4.4);
    }
  }
});

it.each([1, 2, 4])('mounts both speed boards away from all %i tracks even at distant portals', tracks => {
  const line = route(tracks), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const station = line.stationAt(21);
  Object.assign(world, { sign(text: string, width: number, height: number) {
    return new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ name: text }));
  } });
  world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  const tube = scene.getObjectsByProperty('name', 'metro-tunnel').find(g => g.position.x === station.x)!;
  const boards = tube.children.filter((node): node is Mesh<PlaneGeometry, MeshBasicMaterial> =>
    node instanceof Mesh && node.material.name !== '');
  expect(boards.map(b => b.material.name).sort()).toEqual(['130', '60']);
  for (const board of boards) {
    const { position, normal } = board.geometry.attributes;
    expect(position.count).toBe(8);
    for (let i = 0; i < position.count; i++) {
      const x = station.x + position.getX(i), z = position.getZ(i);
      expect(Math.sign(normal.getX(i) * (x - station.x))).toBe(board.material.name === '60' ? 1 : -1);
      for (let lane = 0; lane < tracks; lane++)
        expect(Math.abs(z - line.centerZ(x, 'main', lane))).toBeGreaterThan(2.4);
    }
  }
  world.dispose();
});

it('matches the arch mesh to the clearance model and leaves the hall access open', () => {
  const scene = new Scene(), line = route(2), world = new MetroWorld(scene, 0, line);
  const station = line.stationAt(1), x = station.x + 175;
  world.update({ x: 0, z: 0 }, railPose(line.track(x)));
  const tube = scene.getObjectsByProperty('name', 'metro-tunnel').find(g => g.position.x === station.x)!;
  const lining = tube.getObjectByName('rail-bore-lining') as Mesh;
  expect(lining.geometry.index).toBeTruthy();
  scene.updateMatrixWorld(true);
  const up = (at: number, z: number) => {
    const origin = new Vector3(at - station.x, line.railY(at) + 1.5, z);
    return new Raycaster(tube.localToWorld(origin), new Vector3(0, 1, 0)).intersectObject(lining)[0]?.point.y;
  };
  const b = line.railBore(x, world.train.length)!;
  for (const z of [b.north + .6, line.centerZ(x), b.south - .6])
    expect(up(x, z)).toBeCloseTo(line.boreCeiling(x, z, world.train.length)!, 1);
  expect(up(station.x + 15, line.platform(station).z)).toBeUndefined();
  for (const dx of [-38, -7, 7, 38]) {
    const at = station.x + dx, z = line.centerZ(at);
    const origin = tube.localToWorld(new Vector3(dx, line.railY(at) + 1.5, z));
    const hit = new Raycaster(origin, new Vector3(0, 1, 0)).intersectObject(tube)[0];
    expect(hit?.point.y).toBeCloseTo(line.boreCeiling(at, z, world.train.length)!, 2);
  }
  world.dispose();
});

it('rebuilds the lining and terrain when a longer consist extends a streamed platform', () => {
  const scene = new Scene(), line = route(2), world = new MetroWorld(scene, 0, line);
  const x = line.stationX(8) + 175, view = railPose(line.track(x)), origin = { x: 0, z: 0 };
  const tunnel = () => scene.getObjectsByProperty('name', 'metro-tunnel').find(g => g.position.x === line.stationX(8))!;
  world.update(origin, view);
  const short = tunnel(), land = short.getObjectByName('rail-tunnel-land');
  expect(land).toBeDefined();
  const edge = line.centerZ(x) - 6;
  expect(line.boreCeiling(x, edge, world.train.length)).toBeUndefined();
  world.setConsist({ cars: 25, carLength: 20, doors: 4 });
  world.update(origin, view);
  expect(line.boreCeiling(x, edge, world.train.length)).toBeDefined();
  expect(tunnel()).not.toBe(short);
  expect(tunnel().getObjectByName('rail-tunnel-land')).not.toBe(land);
  world.dispose();
});

it('keeps the mountain above a four-track station off the open airport approach', () => {
  const track = readRailGeometry({ structure: 'ground', tracks: 4, separation: 10, depth: 10, radius: 100.1,
    altitudeMode: 'fixed', grade: 1, downhillGrade: 1, syncRoadGrade: false, platformLength: 480, mainOnly: false });
  const height = new HeightFunction('CLOUD-ROAD-001', 'alpine', 'mountain', undefined,
    { firstGap: 700, secondGap: 700, spacing: 'fixed', track });
  const line = height.metroLine, land = new RailTunnelLand(line), center = line.stationX(3), half = line.geometry.tunnelLength / 2;
  const mesh = land.mesh(center - half, center + half)!;
  mesh.updateMatrixWorld();
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (let x = center + 100; x < center + half; x += 2) {
    const rail = line.track(x, 'airport');
    expect(line.boreCeiling(x, rail.z)).toBeUndefined();
    for (const offset of [-3, 0, 3]) {
      ray.ray.origin.set(x, 180, rail.z + offset);
      expect(ray.intersectObject(mesh, false)).toHaveLength(0);
      expect(land.surface(x, rail.z + offset)).toBeUndefined();
    }
  }
  expect(land.surface(center + 156, line.centerZ(center + 156))).toBeGreaterThan(1);
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('ends the soil against the portal walls instead of leaving a floating ledge above the cut', () => {
  const height = new HeightFunction('CLOUD-ROAD-001'), line = height.metroLine;
  const land = new RailTunnelLand(line), half = line.geometry.tunnelLength / 2;
  for (const id of [1, 27]) for (const side of [-1, 1]) {
    const x = line.stationX(id) + side * half;
    const bore = line.railBore(x)!;
    const mesh = land.mesh(Math.min(x, x - side * 4), Math.max(x, x - side * 4))!;
    const p = mesh.geometry.attributes.position;
    let buried = 0;
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) + mesh.position.x !== x) continue;
      const z = p.getZ(i);
      if (z > bore.north - 1.16 && z < bore.south + 1.16) continue;
      const ground = line.terrainHeight(x, z, 0, line.naturalY(x, z)!);
      expect(p.getY(i)).toBeLessThan(ground);
      buried++;
    }
    expect(buried).toBeGreaterThan(8);
    mesh.geometry.dispose(); mesh.material.dispose();
  }
});

it('keeps the mountain cap above the barrel in low relief and blends it into natural slopes', () => {
  const layout = { firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure: 'underground' }) };
  const low = new MetroLine(layout, 0, undefined, 73, undefined, 'land', () => 0);
  const high = new MetroLine(layout, 0, undefined, 73, undefined, 'land', () => 220);
  const plain = new RailTunnelLand(low), mountain = new RailTunnelLand(high);
  for (let d = 140; d < 202; d += 7) {
    const x = low.stationX(7) + d, z = low.centerZ(x);
    const cover = plain.surface(x, z)!;
    expect(cover).toBeLessThan(6);
    expect(cover).toBeGreaterThan(1);
    expect(mountain.surface(x, z)!).toBeGreaterThan(cover + 25);
  }
});

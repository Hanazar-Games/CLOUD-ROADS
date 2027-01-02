import { TerrainChunk } from '../src/terrain/TerrainChunk';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { excavateTunnelMouths } from '../src/terrain/TunnelExcavation';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { CHUNK_SIZE } from '../src/world/ChunkPlanner';
import { railWorld } from '../src/metro/RailFrame';
import { DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { stationHall } from '../src/metro/StationHall';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';

it('clears hillside triangles inside both garage wings without removing the street above', () => {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure: 'buried' }) });
  const station = line.stationAt(2), plan = line.hallPlan(station);
  for (const dx of [-51, 51]) {
    const along = station.x + dx;
    const point = railWorld(along, plan.left + 5 + line.centerZ(along) - line.centerZ(station.x));
    const ox = Math.floor(point.x / CHUNK_SIZE) * CHUNK_SIZE, oz = Math.floor(point.z / CHUNK_SIZE) * CHUNK_SIZE;
    const at = (y: number) => {
      const positions = new Float32Array([[0, 0], [1, 0], [0, 1]].flatMap(([x, z]) => [point.x - ox + x, y + 200, point.z - oz + z]));
      return excavateTunnelMouths({ positions, normals: new Float32Array(9).fill(1), colors: new Float32Array(9),
        vegetation: new Float32Array() }, new Uint16Array([0, 1, 2]), [], DEFAULT_OPTIONS, ox, oz, line, 200);
    };
    for (const deck of plan.parking) expect(at(deck.y + 1).indices).toHaveLength(0);
    expect(at(plan.street).indices).toBeUndefined();
    expect(at(plan.floor).indices).toBeUndefined();
  }
});

it('keeps the hillside below the top of the parking ramp retaining wall', () => {
  const { height } = new TerrainGenerator('CLOUD-ROAD-001');
  const line = height.metroLine, station = line.stationAt(0), { ramp, street } = line.hallPlan(station);
  for (let i = 0; i < 32; i++) {
    const t = i * Math.PI / 16;
    const x = station.x + ramp.x + Math.sin(t) * (ramp.outer + 1);
    const p = railWorld(x, ramp.z + Math.cos(t) * (ramp.outer + 1) + line.centerZ(x) - line.centerZ(station.x));
    expect(height.sample(p.x, p.z)).toBeLessThan(height.airports[0].elevation + street + 1);
  }
});

it.each([8, 16, 64] as const)('cuts only the shaft and access throat out of LOD %i terrain', cells => {
  const generator = new TerrainGenerator('CLOUD-ROAD-001');
  const line = generator.height.metroLine, station = line.stationAt(0), { ramp } = line.hallPlan(station);
  const material = new MeshStandardMaterial({ side: DoubleSide });
  const chunks = new Map<string, TerrainChunk>();
  const terrainAt = (dx: number, dz: number) => {
    const along = station.x + ramp.x + dx;
    const point = railWorld(along, ramp.z + dz + line.centerZ(along) - line.centerZ(station.x));
    const x = Math.floor(point.x / CHUNK_SIZE), z = Math.floor(point.z / CHUNK_SIZE), key = x + ',' + z;
    let chunk = chunks.get(key);
    if (!chunk) {
      chunk = new TerrainChunk(cells, material);
      chunk.apply({ x, z, key, cells }, generator.generate(x, z, cells), 0, 0);
      chunk.mesh.updateMatrixWorld(true);
      chunks.set(key, chunk);
    }
    const ray = new Raycaster(new Vector3(point.x, 10000, point.z), new Vector3(0, -1, 0));
    return ray.intersectObject(chunk.mesh).length > 0;
  };
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    expect(terrainAt(15.7 * Math.sin(a), 15.7 * Math.cos(a))).toBe(false);
  }
  expect(terrainAt(5, 18)).toBe(false);
  expect(terrainAt(0, -18)).toBe(true);
  for (const chunk of chunks.values()) chunk.mesh.geometry.dispose();
  material.dispose();
});

it('hangs each row sign just before its own numbered spaces on both decks', () => {
  const line = new MetroLine(), station = line.stationAt(0), plan = line.hallPlan(station), root = new Group();
  const markers: Mesh[] = [];
  stationHall(root, line, station, (text, w, h) => {
    if (!/^[AB]01–/.test(text)) return;
    const sign = new Mesh(new PlaneGeometry(w, h));
    sign.userData.row = text[0];
    markers.push(sign);
    return sign;
  }, 56.8);
  for (const { y, slots } of plan.parking) for (const row of ['A', 'B']) {
    const z = slots.find(s => s.code.startsWith(row))!.z;
    const signs = markers.filter(s => s.userData.row === row && Math.abs(s.position.y - y - 2.8) < .3);
    expect(signs.length).toBeGreaterThan(0);
    for (const s of signs) {
      expect(s.position.z).toBeGreaterThan(z - 8);
      expect(s.position.z).toBeLessThan(z - 2.7);
      expect(Math.cos(s.rotation.y)).toBeLessThan(-.9);
    }
  }
  disposeAircraftObject(root);
});

it('keeps ramp traffic on the right and shows destinations to drivers leaving each turn', () => {
  const line = new MetroLine(), station = line.stationAt(0), { ramp, parking } = line.hallPlan(station);
  const root = new Group(), signs: Mesh[] = [];
  stationHall(root, line, station, (text, w, h) => {
    if (!text.startsWith('↑  车库 B') && !text.startsWith('↑  出口')) return;
    const board = new Mesh(new PlaneGeometry(w, h));
    board.userData.text = text;
    signs.push(board);
    return board;
  }, 56.8);
  root.updateMatrixWorld(true);
  for (const [i, { y }] of ramp.stops.entries()) {
    for (const side of [-1, 1]) {
      const x = ramp.x + side * 3.35 + .32;
      const z = ramp.gate - side + (line.platformBend(station)?.(x) ?? 0);
      const ray = new Raycaster(new Vector3(x, y + 1, z), new Vector3(0, -1, 0), 0, 1.1);
      expect(ray.intersectObject(root)[0].point.y - y).toBeGreaterThan(.02);
    }
    const sign = signs.find(s => s.position.x < ramp.x && Math.abs(s.position.y - y - 3) < .1 && Math.cos(s.rotation.y) < -.9);
    expect(sign?.userData.text).toContain(i ? parking[i - 1].name : '站前路');
  }
  disposeAircraftObject(root);
});

it.each(['buried', 'viaduct', 'surface', 'underground'])('builds accessible taxi bays and two enclosed decks at a %s station', structure => {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: readRailGeometry({ structure, tracks: 6 }) });
  const station = line.stationAt(1), plan = line.hallPlan(station), root = new Group();
  const labels: string[] = [];
  stationHall(root, line, station, text => { labels.push(text); return undefined; }, 56.8);
  root.updateMatrixWorld(true);
  const hits = (x: number, y: number, z: number, direction: Vector3, far: number) =>
    new Raycaster(new Vector3(x, y, z + (line.platformBend(station)?.(x) ?? 0)), direction, 0, far).intersectObject(root);
  const down = new Vector3(0, -1, 0);
  expect(labels).toContain('站前广场  ·  TAXI');
  expect(labels).toContain('检票后换乘  ·  候车厅 / 站台');
  expect(labels).toContain('←  出口  ·  盘旋车道');
  expect(labels).toContain('A01–A20');
  expect(labels).toContain('B01–B20');
  expect(labels.filter(l => l === '↑  电梯  ·  ' + plan.floors.lobby + '  出口')).toHaveLength(plan.platformLifts.length * 2);
  const deep = structure === 'buried';
  expect(plan.parking.map(p => p.name)).toEqual(deep ? ['车库 B3', '车库 B4'] : ['车库 B1', '车库 B2']);
  if (deep) {
    expect(labels.join(' ')).not.toMatch(/车库 B[12]|B3 {2}站台/);
    expect(labels.join(' ')).toContain('B5  站台');
    expect(labels.filter(l => l === '1F   TAXI STAND')).toHaveLength(2);
    expect(labels.filter(l => l.includes('A01–A20') && l.includes('B01–B20'))).toHaveLength(4);
    expect(plan.parking[0].y + plan.garage.clearance).toBeLessThan(plan.level - .4);
    expect(plan.parking[1].y).toBeGreaterThan(plan.floor + 3);
    expect(plan.garage.back).toBeLessThan(Math.min(...plan.holes.map(h => h.z - h.halfWidth)) - 1);
    for (const floor of plan.parking) for (const x of [-55, 55]) {
      expect(line.concourseSurface(station.x + x, plan.left + 4 + (line.platformBend(station)?.(x) ?? 0), floor.y + .4)).toBe(floor.y);
    }
  }
  const { ramp } = plan;
  expect(ramp.x).toBeLessThan(0);
  expect(hits(ramp.x, plan.street + .6, ramp.front - 1, new Vector3(1, 0, 0), ramp.half + .5)).toHaveLength(0);
  for (const h of [plan.street, ...plan.parking.map(p => p.y)]) {
    expect(hits(ramp.x, h + 1.2, ramp.z + 11, down, 1.3)[0].point.y).toBeCloseTo(h, 1);
    expect(hits(ramp.x, h + 1.5, plan.garage.front + 1, new Vector3(0, 0, -1), 10)).toHaveLength(0);
  }
  for (const taxi of plan.plaza.taxis) {
    expect(hits(taxi.x, plan.plaza.y + 2, taxi.z, down, 1)).not.toHaveLength(0);
    const tire = hits(taxi.x + 1.44, plan.plaza.y + 1, taxi.z + .965, down, .95);
    expect(tire[0].point.y - plan.plaza.y).toBeCloseTo(.64, 1);
    const bay = hits(Math.sign(taxi.x) * 10.8, plan.plaza.y + 2, taxi.z, down, 2.1);
    expect(bay[0].point.y).toBeCloseTo(plan.plaza.y, 1);
    expect(hits(Math.sign(taxi.x) * plan.plaza.door, plan.plaza.y + 1.65, plan.left - 2,
      new Vector3(0, 0, 1), 2.8)).toHaveLength(0);
  }
  for (const floor of plan.parking) {
    expect(new Set(floor.slots.map(slot => slot.code)).size).toBe(40);
    expect(labels).toContain(floor.name);
    const { x, z } = plan.carLift;
    for (const side of [-1, 1])
      expect(hits(x, floor.y + 2.72, z, new Vector3(side, 0, 0), 5)).toHaveLength(0);
    expect(hits(x, floor.y + 2, z, down, 2.1)[0].point.y).toBeCloseTo(floor.y, 1);
    expect(hits(4, floor.y + 2, plan.left + 12, down, 2.1)[0].point.y).toBeCloseTo(floor.y, 1);
    const car = floor.slots.find(s => s.occupied)!;
    expect(hits(car.x, floor.y + 2, car.z, down, 1)).not.toHaveLength(0);
    for (const shaft of plan.parkingLifts)
      expect(hits(shaft.x, floor.y + 1, shaft.z, new Vector3(0, 1, 0), 3.45)).toHaveLength(0);
  }
  disposeAircraftObject(root);
});

import { Color, Matrix4, Mesh, PlaneGeometry, Raycaster, Vector3, type InstancedMesh } from 'three';
import { expect, it } from 'vitest';
import { RAIL_CARGO_TYPES, readRailFreight, readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { createRailSignals } from '../src/metro/RailSignals';

const lineFor = (tracks = 2) => new MetroLine({ firstGap: 1420, secondGap: 1500,
  track: readRailGeometry({ tracks, speed: 0, mainOnly: true, structure: 'surface', bedWidth: 3.8 }) });

it('lights both faces from occupied blocks, accounting for train length and the actual running line', () => {
  const line = lineFor(), x = 1212;
  const data = createRailSignals(line, x, x + 1, 100, () => undefined)!;
  const lamps = data.root.getObjectByName('rail-signal-lenses') as InstancedMesh;
  expect(lamps.count).toBe(12);
  const player = new MetroPhysics(line), npc = new MetroPhysics(line);
  player.resetAt(x - 180);
  npc.resetAt(x + 170);
  npc.lane = 1;
  npc.direction = -1;
  const lit = (face: number) => {
    const color = new Color(), aspects = [];
    for (let i = 0; i < 3; i++) {
      lamps.getColorAt(face * 3 + i, color);
      if (Math.max(color.r, color.g, color.b) > .5) aspects.push(i);
    }
    return aspects;
  };
  data.update(player, [npc]);
  expect(lit(0)).toEqual([0]);
  expect(lit(1)).toEqual([2]);
  expect(lit(2)).toEqual([2]);
  expect(lit(3)).toEqual([0]);
  const version = lamps.instanceColor!.version;
  data.update(player, [npc]);
  expect(lamps.instanceColor!.version).toBe(version);
  npc.lane = 0;
  npc.x = x + 336 + npc.length / 2 + 1;
  data.update(player, [npc]);
  expect(lit(0)).toEqual([1]);
  npc.x -= 2;
  data.update(player, [npc]);
  expect(lit(0)).toEqual([2]);
  npc.resetAt(x + 30, 'airport');
  data.update(player, [npc]);
  expect(lit(0)).toEqual([0]);
  player.resetAt(x + 900);
  npc.resetAt(line.turnout - npc.length / 2 - 5, 'yard');
  data.update(player, [npc]);
  expect(lit(1)).toEqual([0]);
  npc.x += 10;
  data.update(player, [npc]);
  expect(lit(1)).toEqual([2]);
});

it('keeps signs clear of running tracks, lamp poles, turnouts, tunnels and long platforms across streamed sections', () => {
  const line = new MetroLine({ firstGap: 1600, secondGap: 1490, track: readRailGeometry({ tracks: 4, platformLength: 650 }) });
  const starts = new Set<number>(), matrix = new Matrix4();
  for (let start = line.openStart; start < 15000; start += 768) {
    const data = createRailSignals(line, start, start + 768, 644, () => undefined);
    if (!data) continue;
    const frames = data.root.getObjectByName('rail-signal-masts') as InstancedMesh;
    for (let i = 0; i < frames.count; i++) {
      frames.getMatrixAt(i, matrix);
      const x = data.root.position.x + matrix.elements[12], z = matrix.elements[14];
      const s = 204 + 336 * Math.round((x - 204) / 336);
      expect(s).toBeGreaterThanOrEqual(start);
      expect(s).toBeLessThan(start + 768);
      expect(line.mastClearsTracks(x, z)).toBe(true);
      expect(line.platformStationAt(s, 644, 12)).toBeUndefined();
      expect(line.tunnelOverlaps(s - 10, s + 10)).toBe(false);
      expect(line.branchAt(s)).toBeUndefined();
      expect(line.depotAt(s)).toBeUndefined();
      for (const [step, offset] of [[42, 0], [24, 3]])
        expect(Math.abs(s - offset - step * Math.round((s - offset) / step))).toBeGreaterThan(1.5);
      starts.add(s);
    }
  }
  expect(starts.size).toBeGreaterThan(10);
});

it('shows the next served station and remaining kilometres on both approaches', () => {
  const line = lineFor(), labels: string[] = [];
  const data = createRailSignals(line, 1212, 1213, 100, (label, w, h) => {
    labels.push(label);
    return new Mesh(new PlaneGeometry(w, h));
  })!;
  for (const direction of [1, -1] as const) {
    const station = line.nextStation(1212, direction)!;
    expect(labels).toContain(station.name + '站  ' + (Math.abs(station.x - 1212) / 1000).toFixed(1) + ' km');
  }
  expect(data.root.getObjectByName('rail-station-distance')).toBeDefined();
  const mast = data.root.getObjectByName('rail-signal-masts') as InstancedMesh;
  const pose = new Matrix4();
  mast.getMatrixAt(0, pose);
  data.root.updateMatrixWorld();
  pose.premultiply(mast.matrixWorld);
  const ray = new Raycaster(new Vector3(0, 3.63, 1).applyMatrix4(pose), new Vector3(0, 0, -1).transformDirection(pose), 0, 1.2);
  expect(ray.intersectObject(data.root)[0]?.object.name).toBe('rail-station-brackets');
});

it('counts the extra running distance around bends before rounding to tenths of a kilometre', () => {
  const line = new MetroLine({ firstGap: 2400, secondGap: 2400, track: readRailGeometry({
    tracks: 1, mainOnly: true, radius: 130, curve: 95, curveBends: 2, sidingInterval: 0, structure: 'surface',
  }) });
  const x = 9612, station = line.nextStation(x, 1)!, labels: string[] = [];
  expect(station.x - x).toBeLessThan(950);
  expect(line.advance(x, 950, 'main', 0)).toBeLessThan(station.x);
  expect(line.advance(x, 1050, 'main', 0)).toBeGreaterThan(station.x);
  createRailSignals(line, x, x + 1, 100, text => { labels.push(text); return undefined; });
  expect(labels).toContain(station.name + '站  1.0 km');
});

it('posts actual speed and advance warning signs without duplicates at a stream boundary', () => {
  const line = lineFor(1), labels: string[] = [];
  const sign = (label: string, w: number, h: number) => {
    labels.push(label);
    return new Mesh(new PlaneGeometry(w, h));
  };
  expect(createRailSignals(line, 1211, 1212, 100, sign)).toBeUndefined();
  const data = createRailSignals(line, 1212, 1213, 100, sign)!;
  expect(labels).toContain('∞');
  expect(labels).toContain('站');
  const plates = data.root.getObjectByName('rail-line-speed') as InstancedMesh;
  expect(plates.count).toBe(2);
  const matrix = new Matrix4();
  plates.getMatrixAt(0, matrix);
  expect(matrix.elements[8]).toBeCloseTo(-1);
  plates.getMatrixAt(1, matrix);
  expect(matrix.elements[8]).toBeCloseTo(1);
  expect(data.root.getObjectByName('rail-line-warning')).toBeDefined();
  expect(data.root.getObjectByName('rail-signal-hoods')).toBeDefined();
  expect(createRailSignals(line, line.airport.tunnelStart, line.airport.tunnelEnd, 100, sign)).toBeUndefined();
});

it('does not place heads beneath cross-platform footbridges for short trains', () => {
  const line = lineFor(2);
  const x = 876;
  expect(Math.abs(x - line.stationX(0))).toBeLessThan(100);
  expect(createRailSignals(line, x, x + 1, 18, () => undefined)).toBeUndefined();
});

it('occupies a curved block only when the leading end of a long freight train arrives', () => {
  const line = new MetroLine({ firstGap: 2400, secondGap: 2400, track: readRailGeometry({
    mainOnly: true, radius: 130, curve: 95, curveBends: 2, sidingInterval: 0, structure: 'surface',
  }) });
  const mix = Object.fromEntries(RAIL_CARGO_TYPES.map(type => [type, 10]));
  const freight = readRailFreight({ mix, wagons: 10, wagonLength: 18, cargo: 'containers', load: 35 });
  const train = new MetroPhysics(line, undefined, freight);
  const x = 19692, color = new Color();
  const data = createRailSignals(line, x, x + 1, train.length, () => undefined)!;
  const lamps = data.root.getObjectByName('rail-signal-lenses') as InstancedMesh;
  train.resetAt(18744);
  expect(train.x + train.length / 2).toBeGreaterThan(x);
  expect(train.trackAtOffset(train.length / 2).s).toBeLessThan(x);
  data.update(train, []);
  lamps.getColorAt(0, color);
  expect(color.g).toBeGreaterThan(.5);
  train.x += 50;
  expect(train.trackAtOffset(train.length / 2).s).toBeGreaterThan(x);
  data.update(train, []);
  lamps.getColorAt(2, color);
  expect(color.r).toBeGreaterThan(.5);
});

it('keeps distant signal lenses and limit signs in front of their backing plates', () => {
  const x = 262956;
  const line = new MetroLine({ firstGap: 2400, secondGap: 2400,
    track: readRailGeometry({ mainOnly: true, curve: 0, structure: 'surface' }) });
  const { root } = createRailSignals(line, x - 200, x + 1, 100, (_, w, h) => new Mesh(new PlaneGeometry(w, h)))!;
  root.updateMatrixWorld();
  const p = line.track(x);
  for (const [height, name] of [[2.46, 'rail-signal-lenses'], [1.84, 'rail-line-speed']] as const) {
    const ray = new Raycaster(new Vector3(x - 1, p.y + height, p.z - 2.48), new Vector3(1, 0, 0));
    expect(ray.intersectObject(root)[0].object.name).toBe(name);
  }
});

import { readFile } from 'node:fs/promises';
import { CanvasTexture, Mesh, Scene } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { DEFAULT_RAIL_GEOMETRY } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroWorld } from '../src/metro/MetroWorld';
import { RouteDisplay } from '../src/metro/RouteDisplay';
import { disposeSurfaceDetail } from '../src/render/SurfaceDetail';

afterEach(() => {
  vi.unstubAllGlobals();
  disposeSurfaceDetail();
});

function canvas() {
  const labels: { name: string; color: string; x: number; width: number }[] = [];
  const context = {
    fillStyle: '', fillRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), get canvas() { return element; },
    fillText(name: string, x: number, _y: number, width: number) { labels.push({ name, x, width, color: this.fillStyle }); },
  };
  const element = { labels, getContext: () => context };
  return element;
}

async function setup(line = new MetroLine()) {
  const file = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(file).buffer);
  const world = new MetroWorld(new Scene(), 0, line, { cars: 2, carLength: 20, doors: 3 });
  const driver = world.driver = new MetroAutopilot(world.train);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  function display(train: MetroPhysics) {
    const formation = world['createFormation'](train, kit);
    const update = () => world['updateFormation'](train.trackAtOffset(0), train, formation);
    update();
    const maps: CanvasTexture[] = [];
    formation.root.traverse(object => {
      if (object instanceof Mesh && object.material.map?.image?.height === 108) maps.push(object.material.map);
    });
    expect(maps).toHaveLength(train.consist.cars);
    expect(new Set(maps).size).toBe(1);
    const texture = maps[0];
    const { labels } = texture.image as unknown as ReturnType<typeof canvas>;
    const names = () => labels.slice(-3).map(label => label.name);
    return { texture, update, labels, names, dispose: () => disposeAircraftObject(formation.root) };
  }
  return { line, driver, train: world.train, display };
}

test('outer lane maps omit unserved platforms and show the actual stop in both directions', async () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 2 } });
  const { train, driver, display } = await setup(line);
  train.lane = 1;
  train.resetAt(line.stationX(6) + 50);
  expect(driver.nextStop?.name).toBe('云海010');
  const sign = display(train);
  function expectNext() {
    const names = sign.names(), next = driver.nextStop!;
    expect(names).toContain(next.name);
    for (const id of [6, 7, 8]) expect(names).not.toContain(line.stationAt(id).name);
    expect(sign.labels.slice(-3)[names.indexOf(next.name)].color).toBe('#ffce74');
  }
  expectNext();
  driver.toggleSkip();
  sign.update();
  expectNext();
  expect(sign.names()).toContain('云海010');
  train.reverse();
  sign.update();
  expectNext();
  driver.toggleSkip();
  sign.update();
  expectNext();
  expect(sign.names()).toContain('云海006');
  sign.dispose();
});

test('HUD stop positions remain ordered and addressable across the airport junction and lane changes', () => {
  const line = new MetroLine({ firstGap: 700, secondGap: 700, track: { ...DEFAULT_RAIL_GEOMETRY, tracks: 4 } });
  const train = new MetroPhysics(line), route = new RouteDisplay();
  for (const direction of [1, -1] as const) for (let id = 0; id <= 13; id++) {
    train.direction = direction;
    for (const lane of [0, 3]) for (const offset of [0, direction * 50]) {
      train.lane = lane;
      train.resetAt(line.stationX(id) + offset);
      const driver = new MetroAutopilot(train);
      for (const skip of [false, true]) {
        if (skip) driver.toggleSkip();
        const { stops, active, bypass } = route.update(train, driver);
        expect(stops[0].x).toBeLessThan(stops[1].x);
        expect(stops[1].x).toBeLessThan(stops[2].x);
        for (const stop of stops) if (stop.id >= 0) expect(line.platformLanesAt(stop.id)).toContain(lane);
        if (driver.nextStop) expect(stops.map(stop => stop.id)).toContain(driver.nextStop.id);
        if (driver.skippedStation) expect(stops[bypass.indexOf(true)]?.id).toBe(driver.skippedStation.id);
        if (active !== undefined) expect(stops.map(stop => stop.id)).toContain(active);
      }
    }
  }
});

test('airport directs keep the active station and train position visible up to the actual junction', () => {
  const line = new MetroLine(), train = new MetroPhysics(line);
  const driver = new MetroAutopilot(train), route = new RouteDisplay();
  train.resetAt(line.stationX(20));
  expect(driver.directToAirport()).toBeUndefined();
  expect(train.route).toBe('airport');
  const onward = line.nextStation(train.mainEntryX, 1, train.mainLane)!;
  for (const x of [train.x, train.x - 350, line.stationX(14) + 350, onward.x, train.mainEntryX + 10, train.mainEntryX - 10]) {
    train.x = x;
    const { stops, active } = route.update(train, driver);
    expect(stops[0].id).toBe(-1);
    expect(stops.map(stop => stop.id)).toContain(active);
    expect(x).toBeGreaterThanOrEqual(stops[0].x);
    expect(x).toBeLessThanOrEqual(stops[2].x);
    if (x <= onward.x) expect(stops[1].id).toBe(onward.id);
  }
});

test('outbound direct service retains its starting platform and destination when stopped', () => {
  const line = new MetroLine(), train = new MetroPhysics(line);
  for (const origin of [train.airportStop, line.stationAt(0), line.stationAt(20)]) {
    train.resetAt(origin.x, origin.id === -1 ? 'airport' : 'main');
    const driver = new MetroAutopilot(train);
    expect(driver.directTo(41)).toBeUndefined();
    const { stops, active } = new RouteDisplay().update(train, driver);
    expect(active).toBe(origin.id);
    expect(stops[0].id).toBe(active);
    expect(stops[2].id).toBe(40);
    expect(train.x).toBeGreaterThanOrEqual(stops[0].x);
    expect(train.x).toBeLessThan(stops[2].x);
  }
});

test('door maps follow the terminal and airport connections in both travel directions', async () => {
  const { line, train, display } = await setup();
  train.resetAt(line.terminal.x);
  const sign = display(train);
  const link = [line.terminal.name, line.stationAt(0).name, line.stationAt(1).name];
  expect(sign.names()).toEqual(link);
  train.resetAt(line.stationX(0));
  train.reverse();
  sign.update();
  expect(sign.names()).toEqual(link.reverse());
  train.resetAt(train.airportStop.x, 'airport');
  sign.update();
  const onward = line.nextStation(train.mainEntryX, 1, train.mainLane)!;
  const airport = [train.airportStop.name, onward.name, line.stationAt(onward.id + 1).name];
  expect(sign.names()).toEqual([...airport].reverse());
  train.reverse();
  sign.update();
  expect(sign.names()).toEqual(airport);
  sign.dispose();
});

test('a language change refreshes a stationary route sign once with compact terminal names and complete numbers', async () => {
  const { line, train, display } = await setup();
  train.resetAt(line.terminal.x);
  const sign = display(train), version = sign.texture.version;
  document.documentElement.lang = 'en';
  sign.update();
  expect(sign.names()).toEqual(['Central terminal', 'Yunhai 001', 'Yunhai 002']);
  expect(sign.texture.version).toBe(version + 1);
  sign.update();
  expect(sign.texture.version).toBe(version + 1);
  train.resetAt(train.airportStop.x, 'airport');
  sign.update();
  expect(sign.names()[0]).toBe('Airport');
  document.documentElement.lang = 'es';
  sign.update();
  expect(sign.names()[0]).toBe('Aeropuerto');
  train.resetAt(line.terminal.x, 'main');
  sign.update();
  expect(sign.names()[0]).toBe('Terminal central');
  train.resetAt(line.stationX(1234), 'main');
  for (const [language, name] of [['es', 'Yunhai 1235'], ['ja', '雲海1235'], ['ko', '윈하이 1235'], ['zh-CN', '云海1235']]) {
    document.documentElement.lang = language;
    sign.update();
    expect(sign.names()[1]).toBe(name);
    expect(sign.labels.at(-2)!.width).toBeLessThan(172);
  }
  sign.dispose();
});

test('each formation owns one map, refreshes only changed stops and bounds long labels', async () => {
  const { line, train, driver, display } = await setup();
  const player = display(train), npc = new MetroPhysics(line, train.consist);
  npc.resetAt(line.stationX(1234));
  npc.reverse();
  const other = display(npc);
  expect(other.texture).not.toBe(player.texture);
  expect(other.names()).toEqual([1235, 1234, 1233].map(id => line.stationAt(id).name));
  for (const { x, width } of other.labels) {
    expect(width).toBeGreaterThan(0);
    expect(x - width / 2).toBeGreaterThanOrEqual(0);
    expect(x + width / 2).toBeLessThanOrEqual(512);
  }
  const version = other.texture.version;
  train.x += 50;
  player.update();
  const nextColor = player.labels.at(-2)!.color;
  const stable = player.texture.version;
  train.x += 1;
  player.update();
  expect(player.texture.version).toBe(stable);
  driver.toggleSkip();
  player.update();
  expect(player.labels.at(-2)!.color).not.toBe(nextColor);
  expect(player.labels.at(-1)!.color).toBe(nextColor);
  const skippedColor = player.labels.at(-2)!.color;
  expect(driver.directTo(4)).toBeUndefined();
  player.update();
  expect(player.names().at(-1)).toBe(driver.nextStop!.name);
  expect(player.labels.at(-1)!.color).toBe(nextColor);
  expect(player.labels.at(-2)!.color).toBe(skippedColor);
  train.x = line.stationX(2) - 30;
  player.update();
  expect(player.names()).toEqual([1, 2, 3].map(id => line.stationAt(id).name));
  expect(player.labels.at(-2)!.color).toBe(skippedColor);
  expect(player.labels.at(-1)!.color).toBe(nextColor);
  expect(other.texture.version).toBe(version);
  const release = vi.spyOn(other.texture, 'dispose'), keep = vi.spyOn(player.texture, 'dispose');
  other.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(keep).not.toHaveBeenCalled();
  player.dispose();
  expect(keep).toHaveBeenCalledOnce();
});

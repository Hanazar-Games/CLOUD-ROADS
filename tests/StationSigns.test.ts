import { Group, InstancedMesh, Matrix4, Mesh, Raycaster, Scene, Vector3 } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { translate } from '../src/i18n/Localization';
import { AIRPORT_FREIGHT_MODELS, AIRPORT_METRO_MODELS, FREIGHT_MODELS, METRO_MODELS, DEFAULT_RAIL_GEOMETRY, DEFAULT_METRO_SETTINGS, serviceLayout } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose } from '../src/metro/RailFrame';
import { stationHall } from '../src/metro/StationHall';

afterEach(() => vi.unstubAllGlobals());

function canvas() {
  const labels: string[] = [], rows: { text: string; y: number; font: string }[] = [];
  const noop = () => {};
  const context = {
    fillRect: noop, save: vi.fn(), restore: noop, translate: noop, beginPath: noop, roundRect: noop, arc: noop, fill: noop,
    moveTo: noop, lineTo: noop, font: '', measureText: (text: string) => ({ width: text.length * 12 }),
    fillText(text: string, _x: number, y: number) { labels.push(text); rows.push({ text, y, font: this.font }); },
  };
  return { labels, rows, getContext: () => context };
}

test('language changes refresh loaded boards once without repainting icons, clocks or detached signs', () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const update = () => world.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
  update();
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = scene.getObjectByName('cloud-metro-line')!;
  const board = world['sign']('出口  A  Exit')!, clock = world['sign']('')!, limit = world['sign']('120', .8, .76)!;
  root.add(board, board.clone(), clock, limit);
  const map = board.material.map!, { labels } = map.image as unknown as ReturnType<typeof canvas>;
  const initial = map.version, time = clock.material.map!.version, speed = limit.material.map!.version;
  const icon = (map.image as unknown as ReturnType<typeof canvas>).getContext().save;
  expect(labels).toEqual(['出口  A  Exit']);
  const traverse = vi.spyOn(root, 'traverse');
  document.documentElement.lang = 'en';
  update();
  expect(labels.at(-1)).toBe('Exit A');
  expect(map.version).toBe(initial + 1);
  expect(board.material.map).toBe(map);
  traverse.mockClear();
  update();
  expect(traverse).not.toHaveBeenCalled();
  expect(map.version).toBe(initial + 1);
  for (const [language, name] of [['es', 'Salida A'], ['ja', '出口 A'], ['ko', '출구 A'], ['zh-CN', '出口  A  Exit']]) {
    document.documentElement.lang = language;
    update();
    expect(labels.at(-1)).toBe(name);
  }
  expect(icon).toHaveBeenCalledOnce();
  expect(clock.material.map!.version).toBe(time);
  expect(limit.material.map!.version).toBe(speed);
  const detached = world['sign']('安检  →  进站')!;
  root.add(detached);
  disposeAircraftObject(detached);
  const version = detached.material.map!.version;
  document.documentElement.lang = 'en';
  update();
  expect(detached.material.map!.version).toBe(version);
  world.dispose();
});

test('long directional signs split at the two destinations and restore full text size on translation', () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const update = () => world.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
  update();
  const makeCanvas = () => {
    const element = canvas();
    element.getContext().measureText = text => ({ width: text.length * 23 });
    return element;
  };
  vi.stubGlobal('document', { createElement: makeCanvas, documentElement: { lang: 'es' } });
  document.documentElement.lang = 'en';
  const platform = world['sign']('↓  1F/B2  4 号站台入口')!;
  expect((platform.material.map!.image as unknown as ReturnType<typeof canvas>).labels)
    .toEqual(['↓ 1F/B2', 'Platform 4 entrance']);
  disposeAircraftObject(platform);
  document.documentElement.lang = 'es';
  const sign = world['sign']('安检  ·  检票口  ↑')!;
  scene.getObjectByName('cloud-metro-line')!.add(sign);
  const { rows } = sign.material.map!.image as unknown as ReturnType<typeof canvas>;
  expect(rows.map(r => r.text)).toEqual(['Control de seguridad', 'Tornos ↑']);
  expect(rows[1].y - rows[0].y).toBeGreaterThanOrEqual(30);
  document.documentElement.lang = 'zh-CN';
  update();
  expect(rows.at(-1)).toMatchObject({ text: '安检  ·  检票口  ↑', y: 38, font: 'bold 42px sans-serif' });
  world.dispose();
});

test('airport and station wayfinding retain route codes, destinations, floor numbers and arrows', () => {
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'en' } });
  const world = new MetroWorld(new Scene(), 0, new MetroLine());
  const names = [...AIRPORT_METRO_MODELS.map(model => METRO_MODELS[model].name), ...AIRPORT_FREIGHT_MODELS.map(model => FREIGHT_MODELS[model].name)];
  function read(text: string) {
    const sign = world['sign'](text)!;
    const { labels } = sign.material.map!.image as unknown as ReturnType<typeof canvas>;
    disposeAircraftObject(sign);
    return labels.filter(label => label !== '↑↓').join(' ');
  }
  expect(read('中央航站楼   T1')).toBe('Central terminal T1');
  expect(read('↑ 航站楼 · 值机大厅')).toBe('↑ Terminal · Check-in hall');
  expect(read('↓  1F/B2  4 号站台入口')).toBe('↓ 1F/B2 Platform 4 entrance');
  expect(read('←  A  出口  Exit  C  →')).toBe('← A Exit C →');
  expect(read('售票处  Tickets')).toBe('Tickets');
  expect(read('车站 B1 售票口')).toBe('Station B1 Tickets');
  expect(read('←  出口  ·  盘旋车道')).toBe('← Exit · Spiral ramp');
  expect(read('站台  1 / 4  Platforms')).toBe('Platforms 1 / 4');
  expect(read('A  云海1234站 · 2F 大厅')).toBe('A Yunhai 1234 Station · 2F Lobby');
  for (const language of ['en', 'ja', 'ko', 'es'] as const) {
    document.documentElement.lang = language;
    expect(read('云海国际机场铁路总站')).toBe(translate('云海国际机场铁路总站', language));
    expect(read('云海1234 · 4')).toBe(translate('云海1234', language) + ' · 4');
    expect(read('01  ' + names[0])).toBe('01 ' + translate(names[0], language));
    if (language === 'ja') continue;
    for (const [i, name] of names.entries()) {
      const code = String(i + 1).padStart(2, '0');
      const board = read(code + '  ' + name);
      expect(board.startsWith(code + ' ')).toBe(true);
      expect(board).not.toMatch(/[\u3400-\u9fff]/);
    }
  }
  world.dispose();
});

test('shares identical signs within a station and repaints each shared texture once per language', () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const update = () => world.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
  update();
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  world['invalidateStations']();
  const boards = scene.getObjectByName('metro-station-0')!.getObjectsByProperty('name', 'rail-wayfinding') as Mesh[];
  const mapOf = (board: Mesh) => (board as NonNullable<ReturnType<MetroWorld['sign']>>).material.map!;
  const repeated = boards.filter(board => (mapOf(board).image as unknown as ReturnType<typeof canvas>).labels.includes('←  公共电梯'));
  expect(repeated).toHaveLength(2);
  expect(repeated[0].position.y).not.toBe(repeated[1].position.y);
  expect(repeated[0].geometry).toBe(repeated[1].geometry);
  const map = mapOf(repeated[0]), initial = map.version;
  expect(map === mapOf(repeated[1])).toBe(true);
  document.documentElement.lang = 'en';
  update();
  expect(map.version).toBe(initial + 1);
  expect((map.image as unknown as ReturnType<typeof canvas>).labels.at(-1)).toBe('← Public lift');
  world.dispose();
});

test('all ten airport arrivals face their numbered overhead sign and share it with the waiting bay', () => {
  const line = new MetroLine(serviceLayout(DEFAULT_METRO_SETTINGS));
  const world = new MetroWorld(new Scene(), 0, line);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = world['createAirportPlatforms']();
  try {
    root.updateMatrixWorld(true);
    const bays = root.getObjectsByProperty('name', 'airport-waiting-bay');
    expect(bays).toHaveLength(AIRPORT_METRO_MODELS.length + AIRPORT_FREIGHT_MODELS.length);
    for (const [lane, bay] of bays.entries()) {
      const { accessX, y, z, heading } = line.departure('airport', undefined, 1, lane, world.train.length);
      const signs = bay.getObjectsByProperty('name', 'airport-platform-title') as NonNullable<ReturnType<MetroWorld['sign']>>[];
      expect(signs).toHaveLength(2);
      expect(signs[0].material).toBe(signs[1].material);
      const { labels } = signs[0].material.map!.image as ReturnType<typeof canvas>;
      expect(labels).toEqual(expect.arrayContaining(['机场总站', 'Airport terminal', String(lane + 1), '站台']));
      const eye = new Vector3(accessX, y + 1.65, z);
      const target = signs[0].getWorldPosition(new Vector3()).sub(eye);
      const forward = new Vector3(Math.sin(heading), 0, -Math.cos(heading));
      expect(forward.dot(target.clone().normalize())).toBeGreaterThan(.94);
      expect(new Raycaster(eye, target.normalize(), 0, 9).intersectObject(root)[0].object).toBe(signs[0]);
    }
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('platform maps show the two adjoining stops in viewing order and update with the language', () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const station = line.stationAt(8), update = () => world.update({ x: 0, z: 0 }, railPose(line.track(station.x)));
  update();
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  world['invalidateStations']();
  const maps = scene.getObjectByName('metro-station-8')!.getObjectsByProperty('name', 'metro-platform-map') as Mesh[];
  expect(maps).toHaveLength(2);
  const signs = scene.getObjectByName('metro-station-8')!.getObjectsByProperty('name', 'metro-platform-sign') as Mesh[];
  expect(signs).toHaveLength(2);
  for (const sign of signs) expect(Math.abs(sign.position.x - line.hallPlan(station).platformLifts[0].x)).toBeGreaterThan(3.5);
  const labels = maps.map(mesh => {
    const board = mesh as NonNullable<ReturnType<MetroWorld['sign']>>;
    return (board.material.map!.image as unknown as ReturnType<typeof canvas>).labels;
  });
  expect(labels[0].slice(-3)).toEqual(['云海008', '云海009', '云海010']);
  expect(labels[1].slice(-3)).toEqual(['云海010', '云海009', '云海008']);
  document.documentElement.lang = 'en';
  update();
  expect(labels[1].slice(-3)).toEqual(['Yunhai 010', 'Yunhai 009', 'Yunhai 008']);
  world.dispose();
});

test('each boarding platform identifies its own number and level above the second seat bank', () => {
  const line = new MetroLine(serviceLayout(DEFAULT_METRO_SETTINGS)), station = line.stationAt(0);
  const world = new MetroWorld(new Scene(), 0, line), plan = line.hallPlan(station);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = world['createStation'](station);
  try {
    const badges = root.getObjectsByProperty('name', 'metro-platform-number') as Mesh[];
    expect(badges).toHaveLength(plan.platforms.length);
    for (const [i, badge] of badges.entries()) {
      const { lane } = plan.platforms[i];
      const { labels } = (badge as NonNullable<ReturnType<MetroWorld['sign']>>).material.map!.image as ReturnType<typeof canvas>;
      expect(labels).toContain(String(line.platformNumber(lane)));
      expect(labels).toContain(plan.floors.platform);
      expect(Math.cos(badge.rotation.y) * line.platformSide(lane, station.id)).toBeGreaterThan(.95);
      expect(badge.position.y - plan.floor).toBeGreaterThan(1.9);
    }
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('boarding signs separate the station name, level and platform number and repeat them on the pillars', () => {
  const line = new MetroLine(serviceLayout(DEFAULT_METRO_SETTINGS)), station = line.stationAt(0);
  const world = new MetroWorld(new Scene(), 0, line), plan = line.hallPlan(station);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = world['createStation'](station);
  try {
    const titles = root.getObjectsByProperty('name', 'metro-platform-sign') as Mesh[];
    const pillars = root.getObjectsByProperty('name', 'metro-platform-pillar-signs') as InstancedMesh[];
    const image = (m: Mesh) => (m as NonNullable<ReturnType<MetroWorld['sign']>>).material.map!.image as ReturnType<typeof canvas>;
    expect(titles).toHaveLength(plan.platforms.length);
    for (const [i, { lane }] of plan.platforms.entries()) {
      const number = String(line.platformNumber(lane));
      expect(image(titles[i]).labels).toEqual(expect.arrayContaining([station.name, 'Yunhai 001', number, '站台', plan.floors.platform]));
      expect(pillars[i].count).toBe(6);
      expect(image(pillars[i]).labels).toEqual(expect.arrayContaining([number, plan.floors.platform]));
      const transform = new Matrix4();
      for (let j = 0; j < pillars[i].count; j++) {
        pillars[i].getMatrixAt(j, transform);
        const facing = new Vector3(0, 0, 1).transformDirection(transform);
        if (j % 3 === 0) expect(facing.z * line.platformSide(lane, station.id)).toBeGreaterThan(.9);
        else expect(facing.x * (j % 3 === 1 ? -1 : 1)).toBeGreaterThan(.9);
      }
    }
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('route arrows and distances reverse with the platform and omit unreachable neighbours', () => {
  const line = new MetroLine(serviceLayout(DEFAULT_METRO_SETTINGS));
  const world = new MetroWorld(new Scene(), 0, line);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  for (const id of [0, 1]) {
    const root = world['createStation'](line.stationAt(id));
    try {
      const maps = root.getObjectsByProperty('name', 'metro-platform-map') as Mesh[];
      const distances = maps.map(m => {
        const { labels } = (m as NonNullable<ReturnType<MetroWorld['sign']>>).material.map!.image as ReturnType<typeof canvas>;
        return labels.filter(label => label.includes(' km'));
      });
      if (!id) {
        expect(distances[0]).toHaveLength(2);
        expect(distances[1]).toHaveLength(1);
        expect(distances[1][0]).toMatch(/ km →$/);
        expect(distances[3][0]).toMatch(/^← /);
      } else {
        expect(distances[1]).toHaveLength(2);
        expect(distances[1][0].slice(2)).toBe(distances[2][1].slice(0, -2));
        expect(distances[1][1].slice(0, -2)).toBe(distances[2][0].slice(2));
      }
    } finally { disposeAircraftObject(root); }
  }
  world.dispose();
});

test.each(['buried', 'viaduct'] as const)('platform guides distinguish the waiting and exit floors in a %s station', structure => {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: { ...DEFAULT_RAIL_GEOMETRY, structure } });
  const station = line.stationAt(8), plan = line.hallPlan(station);
  const world = new MetroWorld(new Scene(), 0, line);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = world['createStation'](station);
  try {
    const boards = root.getObjectsByProperty('name', 'rail-wayfinding') as NonNullable<ReturnType<MetroWorld['sign']>>[];
    const labels = (b: typeof boards[number]) => (b.material.map!.image as ReturnType<typeof canvas>).labels;
    const guides = boards.filter(board => labels(board).includes('候车厅') && labels(board).includes('出口'));
    expect(guides.length).toBeGreaterThanOrEqual(plan.openings.length + 2 * plan.platformLifts.length);
    for (const board of guides)
      expect(labels(board)).toEqual(expect.arrayContaining([plan.floors.waiting, plan.floors.lobby]));
    const lifts = guides.filter(board => labels(board).includes('电梯'));
    expect(lifts).toHaveLength(plan.platformLifts.length * 2);
    expect(lifts[0].material).toBe(lifts[1].material);
    expect(guides.some(board => labels(board).includes('扶梯'))).toBe(true);
    const material = lifts[0].material, version = material.map!.version;
    for (const board of lifts) world['signUpdates'].get(board.material)!('en');
    expect(material.map!.version).toBe(version + 1);
    expect(labels(lifts[0])).toEqual(expect.arrayContaining(['Lift', 'Waiting hall', 'Exit']));
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test('a station rebuilt while out of range uses the current language on return', () => {
  const line = new MetroLine(), scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const near = railPose(line.track(line.stationX(0))), origin = { x: 0, z: 0 };
  world.update(origin, near);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'en' } });
  world.update(origin, { ...near, y: near.y + 4000 });
  world['invalidateStations']();
  const sign = scene.getObjectByName('metro-platform-sign') as NonNullable<ReturnType<MetroWorld['sign']>>;
  const { labels } = sign.material.map!.image as unknown as ReturnType<typeof canvas>;
  expect(labels.at(-1)).toMatch(/^Yunhai /);
  document.documentElement.lang = 'zh-CN';
  world.update(origin, near);
  expect(labels.at(-1)).toMatch(/^云海/);
  world.dispose();
});

test.each(['underground', 'viaduct'] as const)('keeps the %s street lift shaft and lobby signage clear of each other', structure => {
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track: { ...DEFAULT_RAIL_GEOMETRY, structure } });
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const station = line.stationAt(8), plan = line.hallPlan(station);
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'zh-CN' } });
  const root = world['createStation'](station);
  try {
    root.updateMatrixWorld();
    const origin = new Vector3(station.x, plan.street + 1, plan.streetLift.z);
    const ray = new Raycaster(origin, new Vector3(0, 1, 0), 0, plan.lobby - origin.y - .2);
    expect(ray.intersectObject(root).map(hit => hit.point.y)).toEqual([]);
    const names: number[] = [], exits: string[] = [];
    root.traverse(node => {
      const sign = node as NonNullable<ReturnType<MetroWorld['sign']>>;
      const image = sign.material?.map?.image as ReturnType<typeof canvas> | undefined;
      const text = image?.labels?.at(-1);
      if (text === 'A' || text === 'B') {
        expect(node.position.x * (text === 'A' ? -1 : 1)).toBeGreaterThan(2);
        exits.push(text);
      }
      if (text?.startsWith(station.name + '  地铁站') && text.includes('2F')) names.push(node.position.x);
    });
    expect(names.some(x => Math.abs(x) > 4)).toBe(true);
    expect(exits.sort()).toEqual(['A', 'B']);
  } finally { disposeAircraftObject(root); world.dispose(); }
});

test.each([2, 4])('road and security arrows point to the passages on both sides of a %i-exit hall', stationExits => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, stationExits } });
  const station = line.stationAt(0), plan = line.hallPlan(station), bend = line.platformBend(station);
  const root = new Group(), boards = new Map<Mesh, string>();
  stationHall(root, line, station, text => {
    if (!/站前路|安检.*进站|进站.*安检/.test(text)) return;
    const board = new Mesh();
    boards.set(board, text);
    return board;
  }, 250);
  expect(boards.size).toBe(5);
  for (const [board, text] of boards) {
    const { x, z } = board.position;
    const target = text.includes('站前路') ? plan.path : plan.securityZ - 1;
    const arrow = text.startsWith('↑') ? new Vector3(0, 0, -1) : new Vector3(text.includes('→') ? 1 : -1, 0, 0);
    arrow.applyQuaternion(board.quaternion);
    expect.soft(arrow.z * (target + (bend?.(x) ?? 0) - z), text).toBeGreaterThan(0);
  }
  disposeAircraftObject(root);
});

test('keeps directions visible on both sides of the terminal sign below the roof truss', () => {
  const track = { ...DEFAULT_RAIL_GEOMETRY, structure: 'buried', stationStyle: 'terminal' } as const;
  const line = new MetroLine({ firstGap: 1400, secondGap: 1400, track }), station = line.stationAt(3);
  const { left, right, street, roofBase } = line.hallPlan(station), center = (left + right) / 2;
  const root = new Group(), boards = new Map<Mesh, string>();
  stationHall(root, line, station, text => {
    if (!text) return;
    const board = new Mesh();
    boards.set(board, text);
    return board;
  }, 120);
  root.updateMatrixWorld(true);
  for (const side of [-1, 1]) {
    const desk = [...boards].filter(([board]) => Math.abs(board.position.z - left - 11) < .2
      && board.position.y > street + 2.3 && Math.cos(board.rotation.y) * side > .95);
    expect(desk.map(([, text]) => text).join(' ')).toMatch(/1F.*B1.*B2.*B3/);
    const sign = [...boards].find(([board, label]) => Math.abs(board.position.z - center) < 1
      && Math.cos(board.rotation.y) * side > .95 && label.includes(side < 0 ? 'B1' : '出口'));
    expect(sign).toBeDefined();
    const { position } = sign![0];
    expect(position.y).toBeGreaterThan(street + 2.6);
    expect(position.y).toBeLessThan(roofBase - .5);
    const eye = new Vector3(position.x, street + 1.65, position.z + side * 6);
    const ray = new Raycaster(eye, position.clone().sub(eye).normalize(), 0, eye.distanceTo(position));
    expect(ray.intersectObject(root).filter(hit => hit.object.name !== 'rail-wayfinding')).toHaveLength(0);
  }
  disposeAircraftObject(root);
});

test.each(['terminal', 'metro'] as const)('all generated %s hall labels translate without Chinese fragments or repeated English', style => {
  vi.stubGlobal('document', { createElement: canvas, documentElement: { lang: 'en' } });
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, stationStyle: style } });
  const world = new MetroWorld(new Scene(), 0, line), root = new Group();
  const boards: string[] = [];
  stationHall(root, line, line.stationAt(1), (text, width, height, background) => {
    const board = world['sign'](text, width, height, background)!;
    if (text) boards.push((board.material.map!.image as unknown as ReturnType<typeof canvas>).labels.at(-1)!);
    return board;
  }, 250);
  expect(boards.length).toBeGreaterThan(30);
  expect(boards.filter(name => /[\u3400-\u9fff]|\b(Exit|Tickets|Gates|Platform|Women|Men)\s+\1\b/.test(name))).toEqual([]);
  disposeAircraftObject(root);
  world.dispose();
});

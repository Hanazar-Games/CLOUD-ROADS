import { expect, it } from 'vitest';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { parsePreset, parsePresetFile, presetFilename, validatePreset, PresetStore, PRESET_STORAGE_KEY, STARTUP_STORAGE_KEY, type SettingRules } from '../src/settings/SettingsPreset';

const rules: SettingRules = { 'vehicle-kind': { choices: ['roadster', 'crane'] }, 'hud-style': { choices: ['digital', 'dial', 'minimal'] },
  'steering-assist': { boolean: true }, 'vehicle-max-speed': { min: 20, max: 400 } };
const preset = () => ({ format: 'cloud-roads-preset', version: 20, name: '雨中山路', seed: 'preset-seed', world: { ...DEFAULT_OPTIONS },
  factorySpeed: true, settings: { 'vehicle-kind': 'crane', 'hud-style': 'dial', 'steering-assist': false, 'vehicle-max-speed': 79 } });

it('round-trips settings without runtime position, speed, mileage or device consumption', () => {
  const data = preset(); expect(parsePreset(JSON.stringify(data), rules)).toEqual(data);
  expect(validatePreset({ ...data, position: { x: 1, z: 2 } }, rules)).toBe(false);
  expect(validatePreset({ ...data, settings: { ...data.settings, 'vehicle-trip': 250 } }, rules)).toBe(false);
});

it('exports portable filenames with terrain and render scale, keeping the seed out of the filename', () => {
  const data = parsePreset(JSON.stringify(preset()), rules);
  data.settings['render-scale'] = 85;
  expect(presetFilename({ ...data, name: '../雨中 / 山路?' })).toBe('cloud-roads-雨中_山路-alpine-85pct.json');
  expect(presetFilename({ ...data, name: '...?' })).toBe('cloud-roads-preset-alpine-85pct.json');
  expect(presetFilename(data)).not.toContain(data.seed);
});

it('checks the JSON size in UTF-8 bytes before parsing, including multibyte imports', () => {
  expect(() => parsePreset(JSON.stringify({ ...preset(), name: '雨'.repeat(22000) }), rules)).toThrow('64 KB');
});

it('keeps graphics-only files separate from world presets and requires exact graphics keys and ranges', () => {
  const graphics: SettingRules = {
    'render-scale': { min: 25, max: 200, step: 5 }, 'cloud-toggle': { boolean: true },
    'frame-limit': { min: 0, max: 7, step: 1 }, bloom: { min: 0, max: 100, step: 5, defaultIfMissing: 20 },
  };
  const settings = { 'render-scale': 85, 'cloud-toggle': false, 'frame-limit': 0, bloom: 40 };
  const file = { format: 'cloud-roads-graphics', version: 1, name: '夜景', settings };
  const read = (input: unknown) => parsePresetFile(JSON.stringify(input), rules, graphics);
  const result = read(file);
  expect(result).toEqual(file);
  expect(presetFilename(result)).toBe('cloud-roads-夜景-graphics-85pct.json');
  expect(read(preset())).toEqual(preset());
  expect(() => parsePreset(JSON.stringify(file), rules)).toThrow();
  for (const invalid of [
    { version: 20 }, { seed: 'extra' }, { world: DEFAULT_OPTIONS }, { name: '   ' },
    { settings: { ...settings, 'vehicle-kind': 'crane' } }, { settings: { ...settings, 'cloud-toggle': 1 } },
    { settings: { ...settings, 'render-scale': 205 } }, { settings: { ...settings, 'frame-limit': 1.5 } },
    { settings: { ...settings, 'frame-limit': 1.00000001 } },
    { settings: { ...settings, bloom: undefined } }, { settings: { ...settings, bloom: 3 } },
  ]) expect(() => read({ ...file, ...invalid })).toThrow('画质预设');
});

it('loads dry format 20 worlds and round-trips a coastal preset', () => {
  const data = preset();
  const old = { ...data.world, water: undefined, waterLevel: undefined, waterCoverage: undefined, shoreCityDensity: undefined };
  expect(parsePreset(JSON.stringify({ ...data, world: old }), rules).world).toEqual({ ...DEFAULT_OPTIONS, water: 'off' });
  expect(parsePreset(JSON.stringify(data), rules).world.water).toBe('river');
  const ocean = { ...data.world, terrain: 'ocean', waterLevel: -9, waterCoverage: 75, shoreCityDensity: 65 };
  expect(parsePreset(JSON.stringify({ ...data, world: ocean }), rules).world).toEqual(ocean);
  expect(parsePreset(JSON.stringify({ ...data, world: { ...data.world, water: 'coast' } }), rules).world.water).toBe('coast');
});

it('loads published format 20 roads with the original interchange defaults and round-trips custom ramps', () => {
  const data = preset();
  const world = Object.fromEntries(Object.entries(data.world).filter(([key]) =>
    !['interchangeLayout', 'interchangeInterval', 'rampCount', 'rampRadius'].includes(key)));
  expect(parsePreset(JSON.stringify({ ...data, world }), rules).world).toEqual(DEFAULT_OPTIONS);
  const custom = { ...data, world: { ...data.world, interchangeLayout: 'mixed', interchangeInterval: 16000, rampCount: 6, rampRadius: 300 } };
  expect(parsePreset(JSON.stringify(custom), rules)).toEqual(custom);
});

it('keeps the original northbound route for published format 20 world presets', () => {
  const old = preset();
  const world = Object.fromEntries(Object.entries(old.world).filter(([key]) =>
    !['eastbound', 'roadSwing', 'roadPeriod', 'regionSize', 'terrainRelief', 'roadNorth', 'valleyWidth'].includes(key)));
  const raw = JSON.stringify({ ...old, world });
  const store = new PresetStore({ getItem: key => key === STARTUP_STORAGE_KEY ? raw : `[${raw}]`, setItem: () => {} }, rules);
  const expected = { ...DEFAULT_OPTIONS, eastbound: false };
  expect(parsePreset(raw, rules).world).toEqual(expected);
  expect(store.startup()?.world).toEqual(expected);
  expect(store.list()[0].world).toEqual(expected);
  expect(() => parsePreset(JSON.stringify({ ...old, world: { ...world, roadSwing: 3000 } }), rules)).toThrow();
  expect(() => parsePreset(JSON.stringify({ ...old, world: { ...world, roadWidth: undefined } }), rules)).toThrow();
});

it('restores an explicit startup snapshot independently of named presets and safely cancels it', () => {
  const data = new Map<string, string>();
  const store = new PresetStore({ getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } }, rules);
  const saved = parsePreset(JSON.stringify(preset()), rules);
  expect(store.startup()).toBeUndefined(); store.save(saved); store.setStartup(saved);
  expect(store.startup()).toEqual(saved);
  store.save({ ...saved, seed: 'changed' }); expect(store.startup()!.seed).toBe(saved.seed);
  store.setStartup(null); expect(store.startup()).toBeUndefined(); expect(store.list()).toHaveLength(1);
});

it('rejects malformed, oversized, out-of-range and incomplete imports before they can apply', () => {
  for (const text of ['{bad', 'null', '[]', ' '.repeat(70000)]) expect(() => parsePreset(text, rules)).toThrow();
  for (const data of [
    { ...preset(), version: 99 }, { ...preset(), name: '' }, { ...preset(), seed: 'x'.repeat(129) },
    { ...preset(), world: { ...DEFAULT_OPTIONS, mountainMin: 2000, mountainMax: 500 } },
    { ...preset(), world: { ...DEFAULT_OPTIONS, altitudeMin: 700, altitudeMax: 100 } },
    { ...preset(), world: { ...DEFAULT_OPTIONS, vegetationDensity: 300 } },
    { ...preset(), world: { ...DEFAULT_OPTIONS, mountainDensity: 0 } },
    { ...preset(), settings: {} }, { ...preset(), settings: { ...preset().settings, 'hud-style': 'script' } },
    { ...preset(), settings: { ...preset().settings, 'vehicle-max-speed': Infinity } },
  ]) expect(validatePreset(data, rules)).toBe(false);
});

it('saves, reloads, replaces and deletes named browser presets without changing them on failed writes', () => {
  const data = new Map<string, string>(); let fail = false;
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => {
    if (fail) throw new Error('Quota exceeded'); data.set(key, value);
  } };
  const store = new PresetStore(storage, rules), a = parsePreset(JSON.stringify(preset()), rules);
  store.save(a); expect(new PresetStore(storage, rules).list()).toEqual([a]);
  store.save({ ...a, seed: 'changed' }); expect(store.list()).toHaveLength(1);
  fail = true; expect(() => store.save({ ...a, name: 'another' })).toThrow(); expect(store.list()).toHaveLength(1);
  fail = false; store.remove(a.name); expect(new PresetStore(storage, rules).list()).toEqual([]);
});

it('reports corrupt storage without overwriting it or making the game depend on storage availability', () => {
  let raw = '{broken';
  const store = new PresetStore({ getItem: () => raw, setItem: (_key, value) => { raw = value; } }, rules);
  expect(() => store.list()).toThrow(); expect(raw).toBe('{broken');
  const blocked = new PresetStore({ getItem: () => { throw new Error('Blocked'); }, setItem: () => { throw new Error('Blocked'); } }, rules);
  expect(() => blocked.list()).toThrow();
});

it('keeps earlier preset storage untouched without blocking saves of the current settings', () => {
  const legacy = JSON.stringify([{ ...preset(), version: 2 }]);
  const data = new Map([['cloud-roads.presets.v2', legacy]]);
  const store = new PresetStore({ getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } }, rules);
  expect(store.list()).toEqual([]);
  const value = parsePreset(JSON.stringify(preset()), rules); store.save(value);
  expect(store.list()).toEqual([value]);
  expect(data.get('cloud-roads.presets.v2')).toBe(legacy);
  expect(() => parsePreset(JSON.stringify({ ...preset(), version: 2 }), rules)).toThrow();
});

it('fills newly introduced steering values in existing format 20 presets and startup settings', () => {
  const legacy = preset(), newRules = { ...rules, 'steering-highSpeedRadius': { min: 50, max: 400, step: 5, defaultIfMissing: 70 } };
  const raw = JSON.stringify(legacy), named = JSON.stringify([legacy]);
  const storage = new Map([[PRESET_STORAGE_KEY, named], [STARTUP_STORAGE_KEY, raw]]);
  const store = new PresetStore({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); } }, newRules);
  const expected = { ...legacy, settings: { ...legacy.settings, 'steering-highSpeedRadius': 70 } };
  expect(parsePreset(raw, newRules)).toEqual(expected);
  expect(store.list()).toEqual([expected]);
  expect(store.startup()).toEqual(expected);
  expect(storage.get(PRESET_STORAGE_KEY)).toEqual(named);
  expect(() => parsePreset(JSON.stringify({ ...expected, settings: { ...expected.settings, 'steering-highSpeedRadius': 10 } }), newRules)).toThrow();
});

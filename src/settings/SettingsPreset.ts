import { DEFAULT_OPTIONS, validWorldOptions, type WorldOptions } from '../world/WorldOptions';

export type SettingRule = { boolean: true } | { choices: readonly string[] } | { min: number; max: number; step?: number; defaultIfMissing?: number };
export type SettingRules = Record<string, SettingRule>;
export interface SettingsPreset {
  format: 'cloud-roads-preset'; version: 20; name: string; seed: string; world: WorldOptions;
  factorySpeed: boolean; settings: Record<string, string | number | boolean>;
}
export type PresetFile = SettingsPreset | {
  format: 'cloud-roads-graphics'; version: 1; name: string; settings: SettingsPreset['settings'];
};
export const PRESET_STORAGE_KEY = 'cloud-roads.presets.v20';
export const STARTUP_STORAGE_KEY = 'cloud-roads.startup.v20';
export const PRESET_MAX_BYTES = 65536;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function fillPresetDefaults(value: unknown, rules: SettingRules): unknown {
  if (!record(value) || !record(value.settings)) return value;
  const settings = { ...value.settings };
  for (const [key, rule] of Object.entries(rules)) {
    if ('defaultIfMissing' in rule && !Object.hasOwn(settings, key)) settings[key] = rule.defaultIfMissing;
  }
  let world = value.world;
  if (record(world) && !('shoreCityDensity' in world)) world = { shoreCityDensity: DEFAULT_OPTIONS.shoreCityDensity, ...world };
  if (record(world) && !('waterLevel' in world || 'waterCoverage' in world)) {
    const { waterLevel, waterCoverage } = DEFAULT_OPTIONS;
    world = { water: 'off', waterLevel, waterCoverage, ...world };
  }
  if (record(world) && !('eastbound' in world || 'roadSwing' in world || 'roadPeriod' in world || 'regionSize' in world || 'terrainRelief' in world)) {
    const { roadNorth, roadSwing, roadPeriod, regionSize, valleyWidth, terrainRelief } = DEFAULT_OPTIONS;
    world = { ...world, eastbound: false, roadNorth, roadSwing, roadPeriod, regionSize, valleyWidth, terrainRelief };
  }
  if (record(world) && !('interchangeInterval' in world || 'interchangeLayout' in world || 'rampCount' in world || 'rampRadius' in world)) {
    const { interchangeInterval, interchangeLayout, rampCount, rampRadius } = DEFAULT_OPTIONS;
    world = { ...world, interchangeInterval, interchangeLayout, rampCount, rampRadius };
  }
  return { ...value, settings, world };
}

function validSettings(settings: unknown, rules: SettingRules): settings is SettingsPreset['settings'] {
  if (!record(settings) || Object.keys(settings).length !== Object.keys(rules).length) return false;
  return Object.entries(rules).every(([key, rule]) => {
    if (!Object.hasOwn(settings, key)) return false;
    const v = settings[key];
    if ('boolean' in rule) return typeof v === 'boolean';
    if ('choices' in rule) return typeof v === 'string' && rule.choices.includes(v);
    if (typeof v !== 'number' || !Number.isFinite(v) || v < rule.min || v > rule.max) return false;
    if (!rule.step) return true;
    const steps = (v - rule.min) / rule.step;
    return Number.isInteger(rule.min) && Number.isInteger(rule.step) ? Number.isInteger(steps) : Math.abs(steps - Math.round(steps)) < 1e-7;
  });
}

function validName(name: unknown): name is string {
  return typeof name === 'string' && !!name.trim() && name.length <= 60;
}

export function validatePreset(value: unknown, rules: SettingRules): value is SettingsPreset {
  return record(value) && Object.keys(value).sort().join() === 'factorySpeed,format,name,seed,settings,version,world'
    && value.format === 'cloud-roads-preset' && value.version === 20 && typeof value.factorySpeed === 'boolean'
    && validName(value.name) && typeof value.seed === 'string' && !!value.seed.trim() && value.seed.length <= 128
    && validWorldOptions(value.world) && validSettings(value.settings, rules);
}

function readJSON(text: string): unknown {
  if (text.length > PRESET_MAX_BYTES || new TextEncoder().encode(text).byteLength > PRESET_MAX_BYTES) throw new Error('预设文件不能超过 64 KB。');
  try { return JSON.parse(text); } catch { throw new Error('文件不是有效的 JSON。'); }
}

function worldPreset(value: unknown, rules: SettingRules): SettingsPreset {
  const data = fillPresetDefaults(value, rules);
  if (!validatePreset(data, rules)) throw new Error('预设格式或参数范围不正确，请使用本版（格式 20）导出的 JSON。当前设置未改变。');
  return data;
}

export function parsePreset(text: string, rules: SettingRules): SettingsPreset {
  return worldPreset(readJSON(text), rules);
}

export function parsePresetFile(text: string, rules: SettingRules, graphics: SettingRules): PresetFile {
  const data = readJSON(text);
  if (!record(data) || data.format !== 'cloud-roads-graphics') return worldPreset(data, rules);
  if (Object.keys(data).length !== 4 || data.version !== 1 || !validName(data.name) || !validSettings(data.settings, graphics))
    throw new Error('画质预设格式或参数范围不正确。当前设置未改变。');
  return { format: data.format, version: 1, name: data.name, settings: data.settings };
}

export function presetFilename(preset: PresetFile): string {
  const name = preset.name.normalize().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'preset';
  const kind = preset.format === 'cloud-roads-graphics' ? 'graphics' : preset.world.terrain;
  return `cloud-roads-${name}-${kind}-${preset.settings['render-scale']}pct.json`;
}

type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;
export class PresetStore {
  constructor(private readonly storage: StorageAccess, private readonly rules: SettingRules) {}
  startup(): SettingsPreset | undefined {
    const raw = this.storage.getItem(STARTUP_STORAGE_KEY);
    return raw === null || raw === 'null' ? undefined : parsePreset(raw, this.rules);
  }
  setStartup(preset: SettingsPreset | null): void {
    if (preset !== null && !validatePreset(preset, this.rules)) throw new Error('启动设置不完整。');
    this.storage.setItem(STARTUP_STORAGE_KEY, JSON.stringify(preset));
  }
  list(): SettingsPreset[] {
    const raw = this.storage.getItem(PRESET_STORAGE_KEY);
    if (raw === null) return [];
    if (raw.length > PRESET_MAX_BYTES * 32) throw new Error('本机预设数据过大，请先导出或清理。');
    const saved: unknown = JSON.parse(raw);
    const data = Array.isArray(saved) && saved.length <= 32 ? saved.map(p => fillPresetDefaults(p, this.rules)) : [];
    if (!Array.isArray(saved) || saved.length > 32 || !data.every(p => validatePreset(p, this.rules))
      || new Set(data.map(p => p.name)).size !== data.length) throw new Error('本机预设数据不完整，原数据已保留。');
    return data;
  }
  save(preset: SettingsPreset): void {
    if (!validatePreset(preset, this.rules)) throw new Error('预设参数不正确。');
    const entries = this.list(), index = entries.findIndex(p => p.name === preset.name);
    if (index < 0) entries.push(preset); else entries[index] = preset;
    if (entries.length > 32) throw new Error('最多保存 32 个预设，请先删除不需要的预设。');
    this.storage.setItem(PRESET_STORAGE_KEY, JSON.stringify(entries));
  }
  remove(name: string): void { this.storage.setItem(PRESET_STORAGE_KEY, JSON.stringify(this.list().filter(p => p.name !== name))); }
}

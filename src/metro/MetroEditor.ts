import { element } from '../debug/DebugUI';
import { translate, type Language } from '../i18n/Localization';
import {
  DEFAULT_METRO_SETTINGS, METRO_CAR_COUNT_MAX, METRO_CAR_MAX, METRO_CAR_MIN, METRO_DOOR_MAX, METRO_GAP_MAX, METRO_GAP_MIN,
  DEFAULT_RAIL_GEOMETRY, FREIGHT_VEHICLE_MAX, METRO_MODELS, RAIL_CARGO, RAIL_CARGO_TYPES, RAIL_GEOMETRY_RANGES,
  consistLength, freightCount, freightForSupply, freightLength, freightModel, integerRailGeometry, readMetroConsist, readMetroLayout, readMetroModel, readRailFreight, readRailTuning, type MetroSettings,
} from './MetroConfig';

const storageKey = 'cloud-roads.metro.v1';

export function loadMetroSettings(): MetroSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (value) return {
      layout: readMetroLayout(value.layout) ?? DEFAULT_METRO_SETTINGS.layout,
      consist: readMetroConsist(value.consist) ?? DEFAULT_METRO_SETTINGS.consist,
      model: readMetroModel(value.model) ?? DEFAULT_METRO_SETTINGS.model,
      kind: value.kind === 'freight' ? 'freight' : 'metro',
      freight: readRailFreight(value.freight) ?? DEFAULT_METRO_SETTINGS.freight,
      controls: value.controls === 'simple' ? 'simple' : 'simulation',
      npcTraffic: value.npcTraffic !== false,
      tuning: readRailTuning(value.tuning) ?? DEFAULT_METRO_SETTINGS.tuning,
    };
  } catch { /* Use the factory settings when browser storage is unavailable. */ }
  return DEFAULT_METRO_SETTINGS;
}

export function saveMetroSettings(settings: MetroSettings): boolean {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); return true; }
  catch { return false; }
}

interface MetroEditorHost {
  settings(): MetroSettings;
  layoutLocked(): boolean;
  apply(settings: MetroSettings): string | undefined;
  close(): void;
}

const trackKeys = Object.keys(RAIL_GEOMETRY_RANGES) as (keyof typeof RAIL_GEOMETRY_RANGES)[];

export class MetroEditor {
  private readonly dialog = element<HTMLDialogElement>('metro-editor');
  private readonly fields = {
    carLength: element<HTMLInputElement>('metro-car-length'), cars: element<HTMLInputElement>('metro-cars'),
    doors: element<HTMLInputElement>('metro-doors'), firstGap: element<HTMLInputElement>('metro-first-gap'),
    secondGap: element<HTMLInputElement>('metro-second-gap'),
  };
  private readonly trackFields = trackKeys.map(key => [key, element<HTMLInputElement>(`rail-${key}`)] as const);
  private readonly freightFields = {
    wagons: element<HTMLInputElement>('rail-wagons'), wagonLength: element<HTMLInputElement>('rail-wagonLength'),
    load: element<HTMLInputElement>('rail-load'), cargo: element<HTMLSelectElement>('rail-cargo'),
    locomotives: element<HTMLInputElement>('rail-locomotives'),
  };
  private readonly supply = element<HTMLSelectElement>('rail-supply');
  private readonly corridor = element<HTMLSelectElement>('rail-corridor');
  private readonly structure = element<HTMLSelectElement>('rail-structure');
  private readonly altitudeMode = element<HTMLSelectElement>('rail-altitude-mode');
  private readonly flyovers = element<HTMLInputElement>('rail-flyovers');
  private readonly spacing = element<HTMLSelectElement>('metro-spacing');
  private readonly spacingSeed = element<HTMLInputElement>('metro-spacing-seed');
  private readonly mix = element<HTMLInputElement>('rail-mixed');
  private readonly mixGroup = element('rail-cargo-mix');
  private readonly cargoFields = new Map(RAIL_CARGO_TYPES.map(type => {
    const input = document.createElement('input');
    input.id = `rail-cargo-${type}`;
    input.type = 'number'; input.min = '0'; input.max = '20'; input.step = '1'; input.required = true;
    const label = document.createElement('label');
    label.htmlFor = input.id; label.textContent = RAIL_CARGO[type];
    this.mixGroup.append(label, input);
    return [type, input] as const;
  }));
  private readonly speedMode = element<HTMLSelectElement>('rail-speed-mode');
  private readonly speedCap = element<HTMLInputElement>('rail-speed-cap');
  private readonly freightSpeed = element<HTMLInputElement>('rail-freight-speed');
  private readonly metroSpeeds = new Map((Object.keys(METRO_MODELS) as (keyof typeof METRO_MODELS)[]).map(id => {
    const input = document.createElement('input');
    input.id = `metro-speed-${id}`; input.type = 'number'; input.min = '0'; input.max = '320'; input.step = '1'; input.required = true;
    const label = document.createElement('label');
    label.htmlFor = input.id; label.textContent = `${METRO_MODELS[id].name} · km/h`;
    element('metro-model-speeds').append(label, input);
    return [id, input] as const;
  }));
  private readonly customColor = element<HTMLInputElement>('rail-custom-color');
  private readonly color = element<HTMLInputElement>('rail-color');
  private readonly status = element('metro-editor-status');
  private readonly preview = element('metro-editor-preview');
  private readonly npcTraffic = element<HTMLInputElement>('rail-npc');
  private readonly events = new AbortController();

  constructor(private readonly host: MetroEditorHost) {
    this.freightFields.cargo.replaceChildren(...RAIL_CARGO_TYPES.map(type => new Option(RAIL_CARGO[type], type)));
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const ranges = [[carLength, METRO_CAR_MIN, METRO_CAR_MAX, .1], [cars, 1, METRO_CAR_COUNT_MAX, 1], [doors, 1, METRO_DOOR_MAX, 1],
      [firstGap, METRO_GAP_MIN, METRO_GAP_MAX, 1], [secondGap, METRO_GAP_MIN, METRO_GAP_MAX, 1],
      ...this.trackFields.map(([key, input]) => [input, ...RAIL_GEOMETRY_RANGES[key], integerRailGeometry(key) ? 1 : .1] as const)] as const;
    for (const [input, min, max, step] of ranges) {
      input.min = String(min); input.max = String(max); input.step = String(step);
      const unit = input.labels?.[0].querySelector('span:last-child');
      if (unit) unit.textContent = [`${min}–${max}`, unit.textContent].filter(Boolean).join(' ');
    }
    const options = { signal: this.events.signal };
    this.dialog.addEventListener('close', () => host.close(), options);
    element('metro-editor-close').addEventListener('click', () => this.dialog.close(), options);
    element('metro-editor-defaults').addEventListener('click', () => {
      this.write({ ...host.settings(), consist: DEFAULT_METRO_SETTINGS.consist, freight: DEFAULT_METRO_SETTINGS.freight, npcTraffic: true,
        tuning: DEFAULT_METRO_SETTINGS.tuning,
        layout: host.layoutLocked() ? host.settings().layout : DEFAULT_METRO_SETTINGS.layout });
    }, options);
    element('metro-editor-form').addEventListener('input', () => this.sync(), options);
    element('metro-editor-form').addEventListener('invalid', event => {
      if (!(event.target instanceof HTMLElement)) return;
      const details = event.target.closest('details');
      if (details) details.open = true;
    }, { ...options, capture: true });
    element('metro-editor-form').addEventListener('submit', event => {
      event.preventDefault();
      this.sync();
      const settings = this.read();
      if (!settings) return;
      const message = host.apply(settings);
      if (message) {
        this.status.textContent = message;
        return;
      }
      this.dialog.close();
    }, options);
  }

  get open(): boolean { return this.dialog.open; }

  show(): void {
    if (this.open) return;
    const locked = this.host.layoutLocked();
    this.fields.firstGap.disabled = this.fields.secondGap.disabled = locked;
    this.spacing.disabled = this.spacingSeed.disabled = locked;
    this.supply.disabled = locked;
    this.corridor.disabled = this.structure.disabled = this.altitudeMode.disabled = this.flyovers.disabled = locked;
    for (const [, input] of this.trackFields) input.disabled = locked;
    this.status.textContent = locked ? '轨道与站间距随联机房间同步。' : '';
    this.write(this.host.settings());
    this.dialog.showModal();
  }

  private read(): MetroSettings | undefined {
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const consist = readMetroConsist({ carLength: carLength.valueAsNumber, cars: cars.valueAsNumber, doors: doors.valueAsNumber });
    const current = this.host.settings();
    const track = { ...Object.fromEntries(this.trackFields.map(([key, input]) => [key, input.valueAsNumber])),
      supply: this.supply.value, corridor: this.corridor.value, structure: this.structure.value,
      altitudeMode: this.altitudeMode.value, flyovers: this.flyovers.checked };
    const layout = this.host.layoutLocked() ? current.layout
      : readMetroLayout({ firstGap: firstGap.valueAsNumber, secondGap: this.spacing.value === 'fixed' ? firstGap.valueAsNumber : secondGap.valueAsNumber,
        spacing: this.spacing.value, spacingSeed: this.spacingSeed.valueAsNumber, track });
    const { wagons, wagonLength, load, cargo, locomotives } = this.freightFields;
    const mix = this.mix.checked ? Object.fromEntries([...this.cargoFields].map(([type, input]) => [type, input.valueAsNumber])) : undefined;
    const freight = readRailFreight({ model: current.freight.model, wagons: mix ? current.freight.wagons : wagons.valueAsNumber, wagonLength: wagonLength.valueAsNumber,
      load: load.valueAsNumber, cargo: mix ? current.freight.cargo : cargo.value, locomotives: locomotives.valueAsNumber, mix });
    const cap = this.speedCap.valueAsNumber;
    const tuning = readRailTuning({ speedMode: this.speedMode.value, maxSpeed: this.speedCap.disabled && !Number.isFinite(cap)
      ? current.tuning.maxSpeed : cap,
      freightSpeed: this.freightSpeed.valueAsNumber,
      metroSpeeds: Object.fromEntries([...this.metroSpeeds].map(([id, input]) => [id, input.valueAsNumber])),
      color: this.customColor.checked ? this.color.value : '' });
    if (consist && layout && freight && tuning) return { ...current, consist, layout,
      freight: current.kind === 'freight' ? freightForSupply(freight, layout.track?.supply ?? DEFAULT_RAIL_GEOMETRY.supply) : freight,
      tuning, npcTraffic: this.npcTraffic.checked };
  }

  private write(settings: MetroSettings): void {
    const values = { ...settings.consist, ...settings.layout };
    this.npcTraffic.checked = settings.npcTraffic;
    this.spacing.value = settings.layout.spacing ?? 'alternating';
    this.spacingSeed.value = String(settings.layout.spacingSeed ?? 1);
    this.supply.value = settings.layout.track?.supply ?? DEFAULT_RAIL_GEOMETRY.supply;
    this.corridor.value = settings.layout.track?.corridor ?? DEFAULT_RAIL_GEOMETRY.corridor;
    this.structure.value = settings.layout.track?.structure ?? DEFAULT_RAIL_GEOMETRY.structure;
    this.altitudeMode.value = settings.layout.track?.altitudeMode ?? DEFAULT_RAIL_GEOMETRY.altitudeMode;
    this.flyovers.checked = settings.layout.track?.flyovers ?? DEFAULT_RAIL_GEOMETRY.flyovers;
    for (const key of Object.keys(this.fields) as (keyof typeof this.fields)[]) this.fields[key].value = String(values[key]);
    for (const [key, input] of this.trackFields) input.value = String((settings.layout.track ?? DEFAULT_RAIL_GEOMETRY)[key]);
    for (const key of Object.keys(this.freightFields) as (keyof typeof this.freightFields)[]) this.freightFields[key].value = String(settings.freight[key] ?? 1);
    this.mix.checked = !!settings.freight.mix;
    for (const [type, input] of this.cargoFields) input.value = String(settings.freight.mix?.[type] ?? (settings.freight.cargo === type ? settings.freight.wagons : 0));
    this.speedMode.value = settings.tuning.speedMode;
    this.speedCap.value = String(settings.tuning.maxSpeed);
    this.freightSpeed.value = String(settings.tuning.freightSpeed ?? DEFAULT_METRO_SETTINGS.tuning.freightSpeed);
    for (const [id, input] of this.metroSpeeds) input.value = String(settings.tuning.metroSpeeds[id]);
    this.customColor.checked = !!settings.tuning.color;
    this.color.value = settings.tuning.color || '#16888a';
    this.sync();
  }

  private sync(): void {
    const random = this.spacing.value === 'random', fixed = this.spacing.value === 'fixed';
    this.fields.secondGap.disabled = this.host.layoutLocked() || fixed;
    element<HTMLInputElement>('rail-bridgeHeight').disabled = this.host.layoutLocked() || this.structure.value !== 'viaduct' && !this.flyovers.checked;
    this.spacingSeed.disabled = this.host.layoutLocked() || !random;
    element('metro-gap-first-label').textContent = random ? '最小站距' : fixed ? '固定站距' : '奇数站至偶数站';
    element('metro-gap-second-label').textContent = random ? '最大站距' : '偶数站至下一站';
    if (fixed) this.fields.secondGap.value = this.fields.firstGap.value;
    this.mixGroup.hidden = !this.mix.checked;
    for (const input of this.cargoFields.values()) input.disabled = !this.mix.checked;
    this.freightFields.cargo.disabled = this.mix.checked;
    this.freightFields.wagons.disabled = this.mix.checked;
    this.speedCap.disabled = this.speedMode.value !== 'custom';
    this.color.disabled = !this.customColor.checked;
    const { firstGap, secondGap } = this.fields;
    const total = firstGap.valueAsNumber + secondGap.valueAsNumber;
    const invalidRange = random && firstGap.valueAsNumber > secondGap.valueAsNumber;
    const language = document.documentElement.lang as Language;
    secondGap.setCustomValidity(invalidRange ? translate('最大站距不能小于最小站距。', language) : '');
    const altitudeMin = element<HTMLInputElement>('rail-altitudeMin'), altitudeMax = element<HTMLInputElement>('rail-altitudeMax');
    const invalidAltitude = altitudeMin.valueAsNumber > altitudeMax.valueAsNumber;
    altitudeMax.setCustomValidity(invalidAltitude ? translate('上限不能低于下限。', language) : '');
    const wagons = this.mix.checked ? [...this.cargoFields.values()].reduce((sum, input) => sum + input.valueAsNumber, 0) : this.freightFields.wagons.valueAsNumber;
    const tooLong = wagons + this.freightFields.locomotives.valueAsNumber > FREIGHT_VEHICLE_MAX;
    this.freightFields.locomotives.setCustomValidity(tooLong ? translate('货运整列最多 102 节，包含机车。', language) : '');
    const settings = this.read();
    if (!settings) {
      this.preview.textContent = invalidAltitude ? '上限不能低于下限。' : invalidRange ? '最大站距不能小于最小站距。'
        : tooLong ? '货运整列最多 102 节，包含机车。' : '请检查输入的编组和站间距。';
      return;
    }
    const { consist, freight, kind } = settings;
    const count = freightCount(freight);
    this.preview.textContent = kind === 'freight'
      ? `整列 ${freightLength(freight).toFixed(1)} m · ${count} 节货车 · 载货 ${count * freight.load} t · ${freight.locomotives ?? 1} 台机车`
      : `整列 ${consistLength(consist).toFixed(1)} m · 每侧共 ${consist.cars * consist.doors} 组车门 · ${random ? `随机站距 ${firstGap.value}–${secondGap.value} m` : fixed ? `固定站距 ${firstGap.value} m` : `站间共 ${total} m`}`;
    if (kind === 'freight' && freightModel(freight).supply === 'diesel') this.preview.textContent += ' · 内燃机车 · 无需接触网';
    if (settings.layout.track?.structure === 'viaduct') this.preview.textContent += ` · 高架 ${settings.layout.track.bridgeHeight} m`;
    if (this.corridor.value === 'roadside') this.preview.textContent += ' · 沿线公路';
  }

  dispose(): void {
    this.events.abort();
    this.dialog.close();
  }
}

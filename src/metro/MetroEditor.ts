import { element } from '../debug/DebugUI';
import { translate, type Language } from '../i18n/Localization';
import {
  DEFAULT_METRO_SETTINGS, PLATFORM_TRACK_SPACING, METRO_CAR_COUNT_MAX, METRO_CAR_MAX, METRO_CAR_MIN, METRO_DOOR_MAX, METRO_GAP_MAX, METRO_GAP_MIN,
  railGradeFromRoad, DEFAULT_RAIL_GEOMETRY, FREIGHT_MODELS, FREIGHT_VEHICLE_MAX, RAIL_LIVERIES, readRailTraffic, METRO_MODELS, RAIL_CARGO, RAIL_CARGO_TYPES, RAIL_GEOMETRY_RANGES,
  carDoors, inwardDoors, consistLength, serviceLayout, stationThroat, freightCount, freightForSupply, freightLength, freightModel, integerRailGeometry, readMetroConsist, readMetroLayout, readMetroModel, readRailFreight, readRailTuning, type MetroSettings, type RailAppearance,
} from './MetroConfig';

const storageKey = 'cloud-roads.metro.v1';

export function loadMetroSettings(): MetroSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    const layout = readMetroLayout(value?.layout) ?? DEFAULT_METRO_SETTINGS.layout;
    const track = layout.track ?? DEFAULT_METRO_SETTINGS.layout.track!;
    if (value) return {
      layout: { ...layout, track: { ...track, tracks: Math.max(6, track.tracks), separation: Math.max(PLATFORM_TRACK_SPACING, track.separation) } },
      consist: readMetroConsist(value.consist) ?? DEFAULT_METRO_SETTINGS.consist,
      model: readMetroModel(value.model) ?? DEFAULT_METRO_SETTINGS.model,
      kind: value.kind === 'freight' ? 'freight' : 'metro',
      freight: readRailFreight(value.freight) ?? DEFAULT_METRO_SETTINGS.freight,
      controls: value.controls === 'simple' ? 'simple' : 'simulation',
      npcTraffic: value.npcTraffic !== false, traffic: readRailTraffic(value.traffic) ?? DEFAULT_METRO_SETTINGS.traffic,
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
  roadGrade(): number | undefined;
  apply(settings: MetroSettings): string | undefined;
  close(): void;
}

const trackKeys = Object.keys(RAIL_GEOMETRY_RANGES) as (keyof typeof RAIL_GEOMETRY_RANGES)[];
const profiles = {
  four: { tracks: 6, separation: PLATFORM_TRACK_SPACING },
  six: { tracks: 8, separation: PLATFORM_TRACK_SPACING },
  eight: { tracks: 10, separation: PLATFORM_TRACK_SPACING },
  straight: { curve: 0, curveBends: 1, curveCoverage: 100, rise: 0, fall: 0 },
  gentle: { curve: 22, curveBends: 1, curveCoverage: 80, rise: 6, fall: 4, radius: DEFAULT_RAIL_GEOMETRY.radius },
  winding: { curve: 60, curveBends: 2, curveCoverage: 100, rise: 18, fall: 12, radius: 240 },
  mountain: { curve: 100, curveBends: 3, curveCoverage: 100, rise: 45, fall: 35, radius: 150 },
} as const;

export class MetroEditor {
  private readonly dialog = element<HTMLDialogElement>('explorer');
  private readonly section = element('settings-rail');
  private readonly fields = {
    carLength: element<HTMLInputElement>('metro-car-length'), cars: element<HTMLInputElement>('metro-cars'),
    doors: element<HTMLInputElement>('metro-doors'), firstGap: element<HTMLInputElement>('metro-first-gap'),
    secondGap: element<HTMLInputElement>('metro-second-gap'),
  };
  private readonly trackFields = trackKeys.map(key => [key, element<HTMLInputElement>(`rail-${key}`)] as const);
  private readonly sliders = ['radius', 'grade', 'downhillGrade'].map(key => [element<HTMLInputElement>(`rail-${key}-slider`), element<HTMLInputElement>(`rail-${key}`)] as const);
  private readonly freightFields = {
    wagons: element<HTMLInputElement>('rail-wagons'), wagonLength: element<HTMLInputElement>('rail-wagonLength'),
    load: element<HTMLInputElement>('rail-load'), cargo: element<HTMLSelectElement>('rail-cargo'),
    locomotives: element<HTMLInputElement>('rail-locomotives'),
  };
  private readonly supply = element<HTMLSelectElement>('rail-supply');
  private readonly stationStyle = element<HTMLSelectElement>('rail-station-style');
  private readonly structure = element<HTMLSelectElement>('rail-structure');
  private readonly curveDirection = element<HTMLSelectElement>('rail-curve-direction');
  private readonly altitudeMode = element<HTMLSelectElement>('rail-altitude-mode');
  private readonly direction = element<HTMLSelectElement>('rail-elevation-direction');
  private readonly syncGrade = element<HTMLInputElement>('rail-syncRoadGrade');
  private readonly profile = element<HTMLSelectElement>('rail-profile-preset');
  private readonly cityStyle = element<HTMLSelectElement>('rail-city-style');
  private readonly mainOnly = element<HTMLInputElement>('rail-mainOnly');
  private readonly roadCrossings = element<HTMLInputElement>('rail-roadCrossings');
  private readonly flyovers = element<HTMLInputElement>('rail-flyovers');
  private readonly spacing = element<HTMLSelectElement>('metro-spacing');
  private readonly spacingSeed = element<HTMLInputElement>('metro-spacing-seed');
  private readonly wagonStyle = element<HTMLSelectElement>('rail-wagon-style');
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
  private readonly derailment = element<HTMLInputElement>('rail-derailment');
  private readonly dynamics = (['minSpeed', 'acceleration', 'deceleration'] as const)
    .map(key => [key, element<HTMLInputElement>(`rail-${key}`)] as const);
  private readonly speedCap = element<HTMLInputElement>('rail-speed-cap');
  private readonly freightSpeed = element<HTMLInputElement>('rail-freight-speed');
  private readonly metroSpeeds = new Map((Object.keys(METRO_MODELS) as (keyof typeof METRO_MODELS)[]).map(id => {
    const input = document.createElement('input');
    input.id = `metro-speed-${id}`; input.type = 'number'; input.min = '0'; input.step = 'any'; input.required = true;
    const label = document.createElement('label');
    label.htmlFor = input.id; label.textContent = `${METRO_MODELS[id].name} · km/h`;
    element('metro-model-speeds').append(label, input);
    return [id, input] as const;
  }));
  private readonly customColor = element<HTMLInputElement>('rail-custom-color');
  private readonly color = element<HTMLInputElement>('rail-color');
  private readonly customBody = element<HTMLInputElement>('rail-custom-body');
  private readonly bodyColor = element<HTMLInputElement>('rail-body-color');
  private readonly customRoof = element<HTMLInputElement>('rail-custom-roof');
  private readonly roofColor = element<HTMLInputElement>('rail-roof-color');
  private readonly stripe = element<HTMLSelectElement>('rail-stripe-style');
  private readonly status = element('metro-editor-status');
  private readonly preview = element('metro-editor-preview');
  private readonly npcSettings = element<HTMLFieldSetElement>('rail-npc-settings');
  private readonly npcCount = element<HTMLInputElement>('rail-npc-count');
  private readonly npcDensity = element<HTMLInputElement>('rail-npc-density');
  private readonly npcStock = element<HTMLSelectElement>('rail-npc-stock');
  private readonly npcLivery = element<HTMLSelectElement>('rail-npc-livery');
  private readonly livery = element<HTMLSelectElement>('rail-livery');
  private readonly npcTraffic = element<HTMLInputElement>('rail-npc');
  private readonly events = new AbortController();

  constructor(private readonly host: MetroEditorHost) {
    this.npcStock.append(...Object.entries({ ...METRO_MODELS, ...FREIGHT_MODELS }).map(([id, stock]) => new Option(stock.name, id)));
    this.livery.append(...RAIL_LIVERIES.map((paint, i) => new Option(paint.name, String(i))));
    this.livery.addEventListener('input', () => {
      this.writePaint(RAIL_LIVERIES[Number(this.livery.value)] ?? DEFAULT_METRO_SETTINGS.tuning);
    }, { signal: this.events.signal });
    this.freightFields.cargo.replaceChildren(...RAIL_CARGO_TYPES.map(type => new Option(RAIL_CARGO[type], type)));
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const ranges = [[carLength, METRO_CAR_MIN, METRO_CAR_MAX, .1], [cars, 1, METRO_CAR_COUNT_MAX, 1], [doors, 1, METRO_DOOR_MAX, 1],
      [firstGap, METRO_GAP_MIN, METRO_GAP_MAX, 1], [secondGap, METRO_GAP_MIN, METRO_GAP_MAX, 1],
      ...this.trackFields.map(([key, input]) => {
        const [min, max] = RAIL_GEOMETRY_RANGES[key];
        if (key === 'tracks') return [input, 6, 10, 2] as const;
        if (key === 'separation') return [input, PLATFORM_TRACK_SPACING, max, .1] as const;
        return [input, min, max, key === 'climbMin' || key === 'climbMax' ? 50 : integerRailGeometry(key) ? 1 : .1] as const;
      })] as const;
    for (const [input, min, max, step] of ranges) {
      if (!Number.isFinite(max)) { input.min = '0'; input.step = 'any'; continue; }
      input.min = String(min); input.max = String(max); input.step = String(step);
      const unit = input.labels?.[0].querySelector('span:last-child');
      if (unit) unit.textContent = [`${min}–${max}`, unit.textContent].filter(Boolean).join(' ');
    }
    const options = { signal: this.events.signal };
    for (const [slider, number] of this.sliders) {
      slider.min = number.min; slider.max = number.max; slider.step = number.step;
      slider.addEventListener('input', () => { number.value = slider.value; }, options);
    }
    this.dialog.addEventListener('beforetoggle', event => {
      if ((event as ToggleEvent).newState === 'open') this.prepare();
    }, options);
    element('metro-editor-close').addEventListener('click', () => host.close(), options);
    this.profile.addEventListener('change', () => {
      const key = this.profile.value;
      if (!Object.hasOwn(profiles, key)) return;
      const values = profiles[key as keyof typeof profiles];
      for (const [id, value] of Object.entries(values)) element<HTMLInputElement>(`rail-${id}`).value = String(value);
      if (!('tracks' in values)) this.altitudeMode.value = 'relative';
      this.profile.value = '';
      this.sync();
    }, options);
    element('metro-editor-defaults').addEventListener('click', () => {
      this.write({ ...host.settings(), consist: DEFAULT_METRO_SETTINGS.consist, freight: DEFAULT_METRO_SETTINGS.freight, npcTraffic: true,
        tuning: DEFAULT_METRO_SETTINGS.tuning, traffic: DEFAULT_METRO_SETTINGS.traffic,
        layout: host.layoutLocked() ? host.settings().layout : DEFAULT_METRO_SETTINGS.layout });
    }, options);
    element('metro-editor-form').addEventListener('input', event => {
      if (event.target instanceof HTMLInputElement && /^rail-(grade|downhillGrade)(-slider)?$/.test(event.target.id))
        this.syncGrade.checked = false;
      this.sync();
    }, options);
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
      host.close();
    }, options);
  }

  get open(): boolean { return this.dialog.open && !this.section.hidden; }

  private prepare(): void {
    const locked = this.host.layoutLocked();
    this.fields.firstGap.disabled = this.fields.secondGap.disabled = locked;
    this.spacing.disabled = this.spacingSeed.disabled = locked;
    this.supply.disabled = locked;
    this.structure.disabled = this.curveDirection.disabled = this.altitudeMode.disabled = this.flyovers.disabled = locked;
    this.profile.disabled = this.mainOnly.disabled = locked;
    this.stationStyle.disabled = this.cityStyle.disabled = locked;
    for (const [, input] of this.trackFields) input.disabled = locked;
    this.status.textContent = locked ? '轨道与站间距随联机房间同步。' : '';
    this.write(this.host.settings());
  }

  private read(): MetroSettings | undefined {
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const consist = readMetroConsist({ carLength: carLength.valueAsNumber, cars: cars.valueAsNumber, doors: doors.valueAsNumber });
    const current = this.host.settings();
    const existingTrack = current.layout.track ?? DEFAULT_RAIL_GEOMETRY;
    const track = { ...Object.fromEntries(this.trackFields.map(([key, input]) => {
      if (input.disabled && (key === 'climbMin' || key === 'climbMax' || key === 'altitudeMin' || key === 'altitudeMax'))
        return [key, existingTrack[key]];
      const value = input.valueAsNumber, [min, max] = RAIL_GEOMETRY_RANGES[key];
      return [key, input.disabled && !(value >= min && value <= max && (!Number.isFinite(max) || Math.abs(value * 10 - Math.round(value * 10)) < 1e-7))
        ? existingTrack[key] : value];
    })),
      syncRoadGrade: this.syncGrade.checked, supply: this.supply.value, structure: this.structure.value, stationStyle: this.stationStyle.value, curveDirection: this.curveDirection.value,
      altitudeMode: this.altitudeMode.value, elevationDirection: this.direction.value, cityStyle: this.cityStyle.value, mainOnly: this.mainOnly.checked,
      flyovers: this.flyovers.checked, roadCrossings: this.roadCrossings.checked };
    const layout = this.host.layoutLocked() ? current.layout
      : readMetroLayout({ firstGap: firstGap.valueAsNumber, secondGap: this.spacing.value === 'fixed' ? firstGap.valueAsNumber : secondGap.valueAsNumber,
        spacing: this.spacing.value, spacingSeed: this.spacingSeed.valueAsNumber, track });
    const { wagons, wagonLength, load, cargo, locomotives } = this.freightFields;
    const mix = this.mix.checked ? Object.fromEntries([...this.cargoFields].map(([type, input]) => [type, input.valueAsNumber])) : undefined;
    const freight = readRailFreight({ wagonStyle: this.wagonStyle.value, model: current.freight.model, wagons: mix ? current.freight.wagons : wagons.valueAsNumber, wagonLength: wagonLength.valueAsNumber,
      load: load.valueAsNumber, cargo: mix ? current.freight.cargo : cargo.value, locomotives: locomotives.valueAsNumber, mix });
    const cap = this.speedCap.valueAsNumber;
    const tuning = readRailTuning({ speedMode: this.speedMode.value, maxSpeed: this.speedCap.disabled && !Number.isFinite(cap)
      ? current.tuning.maxSpeed : cap,
      ...Object.fromEntries(this.dynamics.map(([key, input]) => [key, input.valueAsNumber])),
      freightSpeed: this.freightSpeed.valueAsNumber, derailment: this.derailment.checked,
      metroSpeeds: Object.fromEntries([...this.metroSpeeds].map(([id, input]) => [id, input.valueAsNumber])),
      color: this.customColor.checked ? this.color.value : '', bodyColor: this.customBody.checked ? this.bodyColor.value : '',
      roofColor: this.customRoof.checked ? this.roofColor.value : '', stripeStyle: this.stripe.value });
    const traffic = readRailTraffic({ count: this.npcCount.valueAsNumber, density: this.npcDensity.valueAsNumber,
      stock: this.npcStock.value, livery: this.npcLivery.value }) ?? (!this.npcTraffic.checked ? current.traffic : undefined);
    if (consist && layout && freight && tuning && traffic) return { ...current, consist, layout, traffic,
      freight: current.kind === 'freight' ? freightForSupply(freight, layout.track?.supply ?? DEFAULT_RAIL_GEOMETRY.supply) : freight,
      tuning, npcTraffic: this.npcTraffic.checked };
  }

  private write(settings: MetroSettings): void {
    const values = { ...settings.consist, ...settings.layout };
    this.npcTraffic.checked = settings.npcTraffic;
    this.npcCount.value = String(settings.traffic.count);
    this.npcDensity.value = String(settings.traffic.density);
    this.npcStock.value = settings.traffic.stock;
    this.npcLivery.value = settings.traffic.livery;
    this.spacing.value = settings.layout.spacing ?? 'alternating';
    this.spacingSeed.value = String(settings.layout.spacingSeed ?? 1);
    this.supply.value = settings.layout.track?.supply ?? DEFAULT_RAIL_GEOMETRY.supply;
    this.stationStyle.value = settings.layout.track?.stationStyle ?? DEFAULT_RAIL_GEOMETRY.stationStyle;
    this.structure.value = settings.layout.track?.structure ?? DEFAULT_RAIL_GEOMETRY.structure;
    this.curveDirection.value = settings.layout.track?.curveDirection ?? DEFAULT_RAIL_GEOMETRY.curveDirection;
    this.altitudeMode.value = settings.layout.track?.altitudeMode ?? DEFAULT_RAIL_GEOMETRY.altitudeMode;
    this.direction.value = settings.layout.track?.elevationDirection ?? DEFAULT_RAIL_GEOMETRY.elevationDirection;
    this.cityStyle.value = settings.layout.track?.cityStyle ?? DEFAULT_RAIL_GEOMETRY.cityStyle;
    this.syncGrade.checked = settings.layout.track?.syncRoadGrade ?? DEFAULT_RAIL_GEOMETRY.syncRoadGrade;
    this.mainOnly.checked = settings.layout.track?.mainOnly ?? DEFAULT_RAIL_GEOMETRY.mainOnly;
    this.roadCrossings.checked = settings.layout.track?.roadCrossings ?? DEFAULT_RAIL_GEOMETRY.roadCrossings;
    this.flyovers.checked = settings.layout.track?.flyovers ?? DEFAULT_RAIL_GEOMETRY.flyovers;
    for (const key of Object.keys(this.fields) as (keyof typeof this.fields)[]) this.fields[key].value = String(values[key]);
    for (const [key, input] of this.trackFields) input.value = String((settings.layout.track ?? DEFAULT_RAIL_GEOMETRY)[key]);
    for (const key of Object.keys(this.freightFields) as (keyof typeof this.freightFields)[]) this.freightFields[key].value = String(settings.freight[key] ?? 1);
    this.wagonStyle.value = settings.freight.wagonStyle ?? 'standard';
    this.mix.checked = !!settings.freight.mix;
    for (const [type, input] of this.cargoFields) input.value = String(settings.freight.mix?.[type] ?? (settings.freight.cargo === type ? settings.freight.wagons : 0));
    this.speedMode.value = settings.tuning.speedMode;
    this.derailment.checked = settings.tuning.derailment;
    this.speedCap.value = String(settings.tuning.maxSpeed);
    for (const [key, input] of this.dynamics) input.value = String(settings.tuning[key]);
    this.freightSpeed.value = String(settings.tuning.freightSpeed ?? DEFAULT_METRO_SETTINGS.tuning.freightSpeed);
    for (const [id, input] of this.metroSpeeds) input.value = String(settings.tuning.metroSpeeds[id]);
    this.writePaint(settings.tuning);
    this.sync();
  }

  private writePaint(paint: RailAppearance): void {
    this.customColor.checked = !!paint.color;
    this.color.value = paint.color || '#16888a';
    this.customBody.checked = !!paint.bodyColor;
    this.bodyColor.value = paint.bodyColor || '#c8d5d5';
    this.customRoof.checked = !!paint.roofColor;
    this.roofColor.value = paint.roofColor || '#5c6268';
    this.stripe.value = paint.stripeStyle ?? 'single';
  }

  private sync(): void {
    const underground = this.structure.value === 'buried' || this.structure.value === 'underground';
    const road = this.host.roadGrade(), relative = this.altitudeMode.value === 'relative' && road !== undefined;
    this.syncGrade.disabled = this.host.layoutLocked() || !relative;
    this.roadCrossings.disabled = this.syncGrade.disabled || this.curveDirection.value !== 'alternating'
      || this.structure.value === 'underground'
      || !element<HTMLInputElement>('rail-curve').valueAsNumber || !element<HTMLInputElement>('rail-roadVariation').valueAsNumber;
    if (relative && this.syncGrade.checked) {
      for (const key of ['grade', 'downhillGrade']) element<HTMLInputElement>('rail-' + key).value = String(railGradeFromRoad(road));
    }
    for (const [slider, number] of this.sliders) {
      slider.disabled = number.disabled;
      if (number.validity.valid) slider.value = number.value;
      slider.style.setProperty('--range-fill', `${(slider.valueAsNumber - Number(slider.min)) / (Number(slider.max) - Number(slider.min)) * 100}%`);
    }
    const random = this.spacing.value === 'random', fixed = this.spacing.value === 'fixed';
    this.fields.secondGap.disabled = this.host.layoutLocked() || fixed;
    element<HTMLInputElement>('rail-bridgeHeight').disabled = this.host.layoutLocked() || this.structure.value !== 'viaduct' && !this.flyovers.checked;
    const noBranches = this.host.layoutLocked() || this.mainOnly.checked;
    for (const key of ['sidingInterval', 'depotInterval', 'yardOffset', 'yardSpeed', 'turnoutSpeed'])
      element<HTMLInputElement>(`rail-${key}`).disabled = noBranches;
    element<HTMLInputElement>('rail-sidingOffset').disabled = noBranches || element<HTMLInputElement>('rail-sidingInterval').valueAsNumber === 0;
    element<HTMLInputElement>('rail-stationCurve').disabled = this.host.layoutLocked() || underground
      || element<HTMLInputElement>('rail-curve').valueAsNumber === 0;
    this.spacingSeed.disabled = this.host.layoutLocked() || !random;
    element('metro-gap-first-label').textContent = random ? '最小站距' : fixed ? '固定站距' : '奇数站至偶数站';
    element('metro-gap-second-label').textContent = random ? '最大站距' : '偶数站至下一站';
    if (fixed) this.fields.secondGap.value = this.fields.firstGap.value;
    this.mixGroup.hidden = !this.mix.checked;
    for (const input of this.cargoFields.values()) input.disabled = !this.mix.checked;
    this.freightFields.cargo.disabled = this.mix.checked;
    this.freightFields.wagons.disabled = this.mix.checked;
    this.speedCap.disabled = this.speedMode.value !== 'custom';
    this.npcSettings.hidden = this.npcSettings.disabled = !this.npcTraffic.checked;
    this.customColor.disabled = this.stripe.value === 'plain';
    this.color.disabled = this.customColor.disabled || !this.customColor.checked;
    this.bodyColor.disabled = !this.customBody.checked;
    this.roofColor.disabled = !this.customRoof.checked;
    const { firstGap, secondGap } = this.fields;
    const invalidRange = random && firstGap.valueAsNumber > secondGap.valueAsNumber;
    const language = document.documentElement.lang as Language;
    secondGap.setCustomValidity(invalidRange ? translate('最大站距不能小于最小站距。', language) : '');
    const altitudeMin = element<HTMLInputElement>('rail-altitudeMin'), altitudeMax = element<HTMLInputElement>('rail-altitudeMax');
    const mode = this.altitudeMode.value, range = mode === 'fixed' || mode === 'random';
    this.direction.disabled = this.host.layoutLocked() || !range;
    for (const [key, input] of this.trackFields) {
      if (key === 'bridgeThreshold' || key === 'bridgeTransition') input.disabled = this.host.layoutLocked() || this.structure.value !== 'ground';
      if (key === 'roadRelief') input.disabled = this.host.layoutLocked() || !relative;
      if (key === 'rise' || key === 'fall') input.disabled = this.host.layoutLocked() || mode !== 'relative';
      if (key === 'climbMin' || key === 'climbMax') input.disabled = this.host.layoutLocked() || mode !== 'cycles';
      if (key === 'altitudeMin' || key === 'altitudeMax') input.disabled = this.host.layoutLocked() || !range && mode !== 'absolute';
    }
    const invalid = (low: HTMLInputElement, high: HTMLInputElement) => {
      const error = !high.disabled && low.valueAsNumber > high.valueAsNumber;
      high.setCustomValidity(error ? translate('上限不能低于下限。', language) : '');
      return error;
    };
    const invalidClimb = invalid(element('rail-climbMin'), element('rail-climbMax'));
    const invalidAltitude = invalid(altitudeMin, altitudeMax) || invalidClimb;
    const wagons = this.mix.checked ? [...this.cargoFields.values()].reduce((sum, input) => sum + input.valueAsNumber, 0) : this.freightFields.wagons.valueAsNumber;
    const tooLong = wagons + this.freightFields.locomotives.valueAsNumber > FREIGHT_VEHICLE_MAX;
    this.freightFields.locomotives.setCustomValidity(tooLong ? translate('货运整列最多 102 节，包含机车。', language) : '');
    const settings = this.read();
    const layout = element('metro-door-layout');
    layout.hidden = !settings || settings.kind === 'freight';
    if (!settings) {
      this.preview.textContent = invalidAltitude ? '上限不能低于下限。' : invalidRange ? '最大站距不能小于最小站距。'
        : tooLong ? '货运整列最多 102 节，包含机车。' : '请检查输入的编组和站间距。';
      return;
    }
    const { consist, freight, kind, tuning } = settings;
    if (!layout.hidden) {
      const { centers, width } = carDoors(consist, settings.model, consist.cars === 1 ? [-1, 1] : [-1]);
      element('metro-door-diagram').replaceChildren(...centers.map(z => {
        const panel = document.createElement('i');
        panel.style.left = (50 + z * 100 / consist.carLength) + '%';
        panel.style.width = (width * 100 / consist.carLength) + '%';
        return panel;
      }));
      element('metro-door-action').textContent = inwardDoors(centers) ? '向内对开' : '双扇平移';
      element('metro-door-size').textContent = width.toFixed(2) + ' × 1.93 m';
      element('metro-door-spacing').hidden = centers.length < 2;
      element('metro-door-pitch').textContent = centers.length < 2 ? '' : (centers[1] - centers[0]).toFixed(2) + ' m';
    }
    const paint = RAIL_LIVERIES.findIndex(value => value.bodyColor === tuning.bodyColor && value.roofColor === tuning.roofColor
      && value.color === tuning.color && value.stripeStyle === (tuning.stripeStyle ?? 'single'));
    this.livery.value = paint >= 0 ? String(paint) : !tuning.color && !tuning.bodyColor && !tuning.roofColor && !tuning.stripeStyle ? 'factory' : 'custom';
    const count = freightCount(freight);
    this.preview.textContent = kind === 'freight'
      ? `整列 ${freightLength(freight).toFixed(1)} m · ${count} 节货车 · 载货 ${count * freight.load} t · ${freight.locomotives ?? 1} 台机车`
      : `整列 ${consistLength(consist).toFixed(1)} m · 每侧共 ${consist.cars * consist.doors} 组车门`;
    const service = serviceLayout(settings), throat = stationThroat(service);
    const spacing = random ? `随机站距 ${throat.firstGap}–${throat.secondGap} m`
      : fixed ? `固定站距 ${throat.firstGap} m` : `站间共 ${throat.firstGap + throat.secondGap} m`;
    this.preview.textContent += ` · ${spacing} · 水平站台 ${service.platformReserve} m · 检修库 ${service.bayLength} m`;
    if (throat.firstGap > service.firstGap || !fixed && throat.secondGap > service.secondGap)
      this.preview.textContent += ` · 道岔所需最小站距 ${Math.min(throat.firstGap, throat.secondGap)} m`;
    if (kind === 'freight' && freightModel(freight).supply === 'diesel') this.preview.textContent += ' · 内燃机车 · 无需接触网';
    if (settings.layout.track?.structure === 'viaduct') this.preview.textContent += ` · 高架 ${settings.layout.track.bridgeHeight} m`;
    if (this.mainOnly.checked) this.preview.textContent += ' · 仅正线';
  }

  dispose(): void {
    this.events.abort();
  }
}

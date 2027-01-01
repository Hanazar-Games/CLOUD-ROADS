import { element, setDisabled, setText } from '../debug/DebugUI';
import { DEFAULT_OPTIONS, isExtraterrestrial, minimumRoadWidth, supportsRoadValley, validWorldOptions, type WorldOptions } from '../world/WorldOptions';

const fields: Record<keyof WorldOptions, [string, number?]> = {
  terrain: ['terrain-kind'], water: ['terrain-water'], waterLevel: ['water-level'], waterCoverage: ['water-coverage'], shoreCityDensity: ['shore-city-density'],
  roadType: ['road-type'], roadWidth: ['road-width'], highwayRadius: ['highway-radius'], routeStyle: ['route-style'],
  roadLanes: ['road-lanes'], oneWay: ['road-one-way'],
  eastbound: ['road-eastbound'], roadNorth: ['road-north', .001], roadSwing: ['road-swing'], roadPeriod: ['road-period', .001],
  terrainRelief: ['terrain-relief', 100], regionSize: ['region-size', .001], valleyWidth: ['valley-width'],
  interchangeInterval: ['interchange-interval', .001], interchangeLayout: ['interchange-layout'],
  rampCount: ['ramp-count'], rampRadius: ['ramp-radius'],
  crossroads: ['crossroads'], crossroadInterval: ['crossroad-interval', 0.001],
  maxGrade: ['max-grade', 100], elevationMode: ['elevation-mode'], climbMin: ['climb-min'], climbMax: ['climb-max'],
  altitudeMin: ['altitude-min'], altitudeMax: ['altitude-max'], elevationDirection: ['elevation-direction'],
  mountainHeight: ['mountain-height'], mountainMin: ['mountain-min'], mountainMax: ['mountain-max'],
  mountainDensity: ['mountain-density', 100], vegetationDensity: ['vegetation-density', 100], junctions: ['junctions'], interchanges: ['interchanges'],
  terrainFollow: ['terrain-follow', 100], bridgeHeight: ['bridge-height'], landmarkBridges: ['landmark-bridges'],
  landmarkFirst: ['landmark-first', 0.001], landmarkMin: ['landmark-min', 0.001], landmarkMax: ['landmark-max', 0.001], landmarkLength: ['landmark-length'], landmarkClearance: ['landmark-clearance'],
};

const units: Record<string, string> = {
  'shore-city-density': '%', 'water-coverage': '%', 'max-grade': '%', 'mountain-density': '%', 'vegetation-density': '%',
  'terrain-follow': '%', 'terrain-relief': '%', 'water-level': ' m', 'bridge-height': ' m', 'landmark-length': ' m',
  'landmark-clearance': ' m', 'road-swing': ' m', 'valley-width': ' m', 'road-period': ' km', 'road-north': ' km', 'region-size': ' km',
};

function updateReadout(id: string): void {
  const input = element<HTMLInputElement>(id);
  const suffix = id === 'highway-radius' ? input.disabled ? ' m · 仅高速生效' : ' m' : units[id];
  if (suffix) setText(id + '-value', input.value + suffix);
}

export class WorldSettings {
  private readonly events = new AbortController();
  private applied: Readonly<WorldOptions> = DEFAULT_OPTIONS;
  private readonly modified = new Set<keyof WorldOptions>();
  private readonly tab = document.querySelector<HTMLElement>('[data-settings-target="world"]')!;
  private readonly controls = (Object.keys(fields) as (keyof WorldOptions)[]).map(key => {
    const [id, scale = 1] = fields[key], node = element<HTMLInputElement>(id);
    return { key, scale, node, label: node.labels?.[0] };
  });
  constructor() {
    const options = { signal: this.events.signal };
    const trips = element<HTMLSelectElement>('world-seed-preset');
    const gallery = element('trip-gallery'), keys = [...trips.options].map(option => option.value).sort();
    const rows = Math.ceil(keys.length / 3);
    gallery.style.setProperty('--atlas-size', `300% ${rows * 100}%`);
    const cards = [...trips.options].map(option => {
      const card = document.createElement('button'), i = keys.indexOf(option.value);
      card.type = 'button'; card.value = option.value; card.textContent = option.text;
      card.style.setProperty('--tile', `${i % 3 * 50}% ${Math.floor(i / 3) * 100 / Math.max(1, rows - 1)}%`);
      card.addEventListener('click', () => {
        trips.value = option.value;
        trips.dispatchEvent(new Event('change', { bubbles: true }));
        element<HTMLDetailsElement>('trip-previews').open = false;
        element('load-seed-preset').focus();
      }, options);
      return card;
    });
    gallery.replaceChildren(...cards);
    const markTrip = () => cards.forEach(card => card.setAttribute('aria-pressed', String(card.value === trips.value)));
    trips.addEventListener('change', markTrip, options);
    markTrip();
    for (const control of this.controls) {
      const { node } = control;
      node.addEventListener('input', () => {
        if (node.type !== 'range') { this.sync(node.id); return; }
        updateReadout(node.id);
        if (node.id === 'road-swing') setDisabled('road-period', node.disabled || node.valueAsNumber === 0);
        this.updateDraft([control]);
      }, options);
    }
    element('world-discard').addEventListener('click', () => {
      this.write(this.applied);
      element('world-options').dispatchEvent(new Event('change', { bubbles: true }));
      this.tab.focus({ preventScroll: true });
    }, options);
    this.write(DEFAULT_OPTIONS);
  }
  read(): WorldOptions {
    const value = Object.fromEntries(this.controls.map(({ key, scale, node }) => {
      const type = typeof DEFAULT_OPTIONS[key];
      const number = Number(node.value), steps = (number - Number(node.min || 0)) / Number(node.step || 1);
      if (type === 'number' && (!node.value.trim() || !Number.isFinite(number) || number < Number(node.min) || node.max && number > Number(node.max)
        || Math.abs(steps - Math.round(steps)) > 1e-7)) {
        if (node.disabled) return [key, this.applied[key]];
        throw new Error('道路宽度、高度与密度数值必须在允许范围内。');
      }
      return [key, type === 'boolean' ? node.checked : type === 'number' ? Number(node.value) / scale : node.value];
    }));
    for (const prefix of ['climb', 'altitude', 'mountain', 'landmark'] as const) {
      const min = `${prefix}Min` as const, max = `${prefix}Max` as const;
      if (element<HTMLInputElement>(`${prefix}-min`).disabled && Number(value[min]) > Number(value[max])) {
        value[min] = this.applied[min]; value[max] = this.applied[max];
      }
    }
    if (!validWorldOptions(value)) throw new Error('请检查道路宽度、车道与高度范围；车道不能过窄，上限不能低于下限。');
    return value;
  }
  write(value: Readonly<WorldOptions>): void {
    this.applied = value;
    for (const { key, scale, node } of this.controls) {
      const v = value[key];
      if (typeof v === 'boolean') node.checked = v;
      else node.value = String(typeof v === 'number' ? v * scale : v);
    }
    this.sync();
  }
  private updateDraft(controls = this.controls): void {
    const previous = this.modified.size;
    for (const { key, scale, node, label } of controls) {
      const value = this.applied[key];
      const changed = typeof value === 'boolean' ? node.checked !== value : typeof value === 'number'
        ? !node.value || Math.abs(Number(node.value) - value * scale) > 1e-7 : node.value !== value;
      if (changed === this.modified.has(key)) continue;
      if (changed) this.modified.add(key); else this.modified.delete(key);
      label?.toggleAttribute('data-modified', changed);
    }
    const count = this.modified.size;
    if (previous === count) return;
    setText('world-change-count', String(count));
    if (previous && count) return;
    element('world-draft').hidden = !count;
    if (count) this.tab.setAttribute('aria-describedby', 'world-pending');
    else this.tab.removeAttribute('aria-describedby');
  }
  sync(changed?: string): void {
    const type = element<HTMLSelectElement>('road-type').value as WorldOptions['roadType'];
    const oneWay = element<HTMLInputElement>('road-one-way').checked, lanes = element<HTMLSelectElement>('road-lanes');
    const highway = type === 'highway' && element<HTMLInputElement>('interchanges').checked;
    element<HTMLInputElement>('interchange-interval').disabled = !highway;
    const layout = element<HTMLSelectElement>('interchange-layout');
    layout.disabled = element<HTMLInputElement>('ramp-radius').disabled = !highway || oneWay;
    element<HTMLSelectElement>('ramp-count').disabled = layout.disabled || layout.value === 'three';
    element<HTMLInputElement>('crossroads').disabled = type === 'highway' || oneWay;
    element<HTMLInputElement>('crossroad-interval').disabled = type === 'highway' || oneWay || !element<HTMLInputElement>('crossroads').checked;
    for (const option of lanes.options) option.disabled = type === 'highway' ? Number(option.value) > 3 : !oneWay && Number(option.value) % 2 !== 0;
    if (lanes.selectedOptions[0]?.disabled) lanes.value = '2';
    const width = element<HTMLInputElement>('road-width'), min = minimumRoadWidth(type, Number(lanes.value));
    if (['road-type', 'road-one-way', 'road-lanes'].includes(changed ?? '') && Number(width.value) < min) width.value = String(min);
    width.setCustomValidity(Number(width.value) < min ? `此布局至少需要 ${min} 米宽路面。` : '');
    element('road-lanes-label').textContent = type === 'highway' && !oneWay ? '每个方向的车道数' : '总车道数';
    element('road-width-help').textContent = `5–12 米，步进 0.5 米，不含路肩；${type === 'highway' && !oneWay ? '每个方向单独计算，中央分隔带 4 米。' : '单幅路面总宽。'}当前布局至少 ${min} 米。`;
    const radius = element<HTMLInputElement>('highway-radius');
    radius.disabled = element<HTMLSelectElement>('road-type').value !== 'highway';
    updateReadout('highway-radius');
    const east = element<HTMLInputElement>('road-eastbound');
    east.disabled = element<HTMLSelectElement>('route-style').value === '0';
    const swing = element<HTMLInputElement>('road-swing');
    element<HTMLInputElement>('road-north').disabled = swing.disabled = east.disabled || !east.checked;
    element<HTMLInputElement>('road-period').disabled = swing.disabled || swing.valueAsNumber === 0;
    const terrain = element<HTMLSelectElement>('terrain-kind').value as WorldOptions['terrain'];
    const water = element<HTMLSelectElement>('terrain-water');
    element('water-style').hidden = terrain === 'ocean';
    water.disabled = isExtraterrestrial(terrain) || terrain === 'ocean';
    const disabled = isExtraterrestrial(terrain) || terrain !== 'ocean' && water.value === 'off';
    element<HTMLInputElement>('water-level').disabled = element<HTMLInputElement>('water-coverage').disabled = disabled;
    element<HTMLInputElement>('shore-city-density').disabled = disabled;
    element('water-help').hidden = disabled;
    element<HTMLInputElement>('region-size').disabled = terrain !== 'mixed';
    element<HTMLInputElement>('valley-width').disabled = !supportsRoadValley(terrain);
    for (const id of Object.keys(units)) updateReadout(id);
    const landmarks = element<HTMLInputElement>('landmark-bridges').checked;
    for (const id of ['landmark-first', 'landmark-min', 'landmark-max', 'landmark-length', 'landmark-clearance']) element<HTMLInputElement>(id).disabled = !landmarks;
    element<HTMLInputElement>('landmark-max').setCustomValidity(landmarks && Number(element<HTMLInputElement>('landmark-min').value) > Number(element<HTMLInputElement>('landmark-max').value) ? '上限不能低于下限。' : '');
    const mode = element<HTMLSelectElement>('elevation-mode').value, absolute = mode === 'fixed' || mode === 'random';
    element<HTMLSelectElement>('elevation-direction').disabled = !absolute;
    for (const [prefix, enabled] of [['climb', mode === 'cycles'], ['altitude', absolute], ['mountain', element<HTMLSelectElement>('mountain-height').value === 'range']] as const) {
      const min = element<HTMLInputElement>(`${prefix}-min`), max = element<HTMLInputElement>(`${prefix}-max`);
      min.disabled = max.disabled = !enabled;
      max.setCustomValidity(enabled && Number(min.value) > Number(max.value) ? '上限不能低于下限。' : '');
    }
    this.updateDraft();
  }
  dispose(): void { this.events.abort(); }
}

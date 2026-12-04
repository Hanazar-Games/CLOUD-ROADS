import { element } from '../debug/DebugUI';
import { translate, type Language } from '../i18n/Localization';
import {
  DEFAULT_METRO_SETTINGS, METRO_CAR_COUNT_MAX, METRO_CAR_MAX, METRO_CAR_MIN, METRO_DOOR_MAX, METRO_GAP_MAX, METRO_GAP_MIN,
  METRO_MAX_SPAN, consistLength, readMetroConsist, readMetroLayout, type MetroSettings,
} from './MetroConfig';

const storageKey = 'cloud-roads.metro.v1';

export function loadMetroSettings(): MetroSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (value) return { layout: readMetroLayout(value.layout) ?? DEFAULT_METRO_SETTINGS.layout, consist: readMetroConsist(value.consist) ?? DEFAULT_METRO_SETTINGS.consist };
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

export class MetroEditor {
  private readonly dialog = element<HTMLDialogElement>('metro-editor');
  private readonly fields = {
    carLength: element<HTMLInputElement>('metro-car-length'), cars: element<HTMLInputElement>('metro-cars'),
    doors: element<HTMLInputElement>('metro-doors'), firstGap: element<HTMLInputElement>('metro-first-gap'),
    secondGap: element<HTMLInputElement>('metro-second-gap'),
  };
  private readonly status = element('metro-editor-status');
  private readonly preview = element('metro-editor-preview');
  private readonly events = new AbortController();

  constructor(private readonly host: MetroEditorHost) {
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const ranges = [[carLength, METRO_CAR_MIN, METRO_CAR_MAX, .1], [cars, 1, METRO_CAR_COUNT_MAX, 1], [doors, 1, METRO_DOOR_MAX, 1],
      [firstGap, METRO_GAP_MIN, METRO_GAP_MAX, 1], [secondGap, METRO_GAP_MIN, METRO_GAP_MAX, 1]] as const;
    for (const [input, min, max, step] of ranges) {
      input.min = String(min); input.max = String(max); input.step = String(step);
      const unit = input.labels?.[0].querySelector('span');
      if (unit) unit.textContent = [`${min}–${max}`, unit.textContent].filter(Boolean).join(' ');
    }
    const options = { signal: this.events.signal };
    this.dialog.addEventListener('close', () => host.close(), options);
    element('metro-editor-close').addEventListener('click', () => this.dialog.close(), options);
    element('metro-editor-defaults').addEventListener('click', () => {
      this.write({ consist: DEFAULT_METRO_SETTINGS.consist, layout: host.layoutLocked() ? host.settings().layout : DEFAULT_METRO_SETTINGS.layout });
    }, options);
    element('metro-editor-form').addEventListener('input', () => this.sync(), options);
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
    this.status.textContent = locked ? '站间距随联机房间同步。' : '';
    this.write(this.host.settings());
    this.dialog.showModal();
  }

  private read(): MetroSettings | undefined {
    const { carLength, cars, doors, firstGap, secondGap } = this.fields;
    const consist = readMetroConsist({ carLength: carLength.valueAsNumber, cars: cars.valueAsNumber, doors: doors.valueAsNumber });
    const layout = readMetroLayout({ firstGap: firstGap.valueAsNumber, secondGap: secondGap.valueAsNumber });
    if (consist && layout) return { consist, layout };
  }

  private write(settings: MetroSettings): void {
    const values = { ...settings.consist, ...settings.layout };
    for (const key of Object.keys(this.fields) as (keyof typeof this.fields)[]) this.fields[key].value = String(values[key]);
    this.sync();
  }

  private sync(): void {
    const { firstGap, secondGap } = this.fields;
    const total = firstGap.valueAsNumber + secondGap.valueAsNumber;
    const overflow = total > METRO_MAX_SPAN;
    const language = document.documentElement.lang as Language;
    secondGap.setCustomValidity(overflow ? `${translate('两段站间距合计上限', language)} ${METRO_MAX_SPAN} m` : '');
    const settings = this.read();
    if (!settings) {
      this.preview.textContent = overflow ? `两段站间距合计上限 ${METRO_MAX_SPAN} m` : '请检查输入的编组和站间距。';
      return;
    }
    const { consist } = settings;
    this.preview.textContent = `整列 ${consistLength(consist).toFixed(1)} m · 每侧共 ${consist.cars * consist.doors} 组车门 · 站间共 ${total} m`;
  }

  dispose(): void {
    this.events.abort();
    this.dialog.close();
  }
}

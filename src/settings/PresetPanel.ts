import { element } from '../debug/DebugUI';
import { setUserMessage, sourceText } from '../i18n/DomLocalizer';
import { trafficControlFields } from './TrafficControlPanel';
import { audioChannels, detailedAudioChannels } from '../audio/AudioSystem';
import { trafficTuning } from '../traffic/TrafficSystem';
import { transmissionTuning } from '../vehicle/Transmission';
import { steeringTuning } from '../vehicle/VehiclePhysics';
import { graphicsControls as graphics, graphicsLabel, visualControls } from '../game/GraphicsSettings';
import { roadNames, terrainNames, type WorldOptions } from '../world/WorldOptions';
import { seedOptions } from '../world/WorldSeed';
import { parsePreset, parsePresetFile, presetFilename, PresetStore, PRESET_MAX_BYTES, type PresetFile, type SettingRules, type SettingsPreset } from './SettingsPreset';

const controls = ['vehicle-kind', 'hud-style', 'beginner-mode', 'vehicle-energy', 'ev-regeneration', 'transmission-mode', 'vehicle-max-speed', 'vehicle-power', 'vehicle-brake', 'vehicle-steering',
  ...trafficControlFields, 'engine-response', 'music-ducking', 'steering-assist', 'steering-assist-strength', 'drift-enabled', 'custom-turning-radius', 'turning-radius', 'steering-response', 'road-grip', 'handbrake-strength', 'countersteer-assist',
  'drift-min-speed', 'drift-delay', 'stability-assist',
  'audio-resume-fade', 'audio-test-volume', 'music-recovery', 'audio-limiter-release', 'rail-echo', 'rail-friction',
  'vehicle-paint', 'driving-view', 'driving-fov', 'camera-distance', 'camera-height', 'suspension', 'suspension-damping',
  'vehicle-lights', 'light-power', 'light-range', 'vehicle-wipers', 'vehicle-windows', 'cabin-fan', 'fog-visibility', 'fridge-temperature',
  'traffic-density', 'traffic-limit', 'traffic-scenario', 'garage-density', 'garage-kind', 'garage-paint', 'garage-loading', 'garage-light', 'season-kind', 'weather-kind', 'fog-density', 'daylight', 'frame-limit', 'radio-station', 'music-style', 'music-pace', 'speed',
  ...Object.keys(trafficTuning).map(key => `traffic-${key}`), ...Object.keys(transmissionTuning).map(key => `engine-${key}`),
  ...Object.keys(steeringTuning).map(key => `steering-${key}`),
  ...audioChannels.map(([name]) => `${name}-volume`), 'horn-focus', 'cabin-isolation', 'vehicle-fog-lights'];
const toggles = ['vegetation-toggle', 'cloud-toggle', 'lights-toggle', 'audio-toggle', 'cabin-light', 'ambient-light', 'vehicle-roof', 'vehicle-fridge'];
const settingsWithDefaults = new Set(['steering-highSpeedRadius', 'steering-assistStart', 'rail-friction', ...visualControls,
  ...detailedAudioChannels.map(([name]) => `${name}-volume`)]);
const graphicsSliders = [...graphics, 'frame-limit'];

function action(id: string, label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = id; button.type = 'button'; button.textContent = label;
  return button;
}

export class PresetPanel {
  private readonly events = new AbortController();
  private readonly rules: SettingRules = {};
  private readonly graphicsRules: SettingRules;
  private readonly store: PresetStore;
  private readonly exportSelected = action('preset-export-selected', '导出所选预设 JSON');
  private readonly exportGraphics = action('preset-export-graphics', '导出当前画质 JSON');
  private readonly applyGraphics = action('preset-apply-graphics', '仅应用画质');
  private readonly differences = document.createElement('details');
  private imported?: PresetFile;
  private entries: SettingsPreset[] = [];
  private importVersion = 0;
  private restoring = false;
  get applying(): boolean { return this.restoring; }

  constructor(private readonly snapshot: () => { seed: string; world: WorldOptions; factorySpeed: boolean },
    private readonly loadWorld: (preset: SettingsPreset) => void, private readonly finish: (preset: SettingsPreset) => void,
    updateGraphics: (clouds: boolean) => void) {
    for (const id of [...controls, ...graphics]) {
      const node = element<HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement>(id);
      this.rules[id] = node instanceof HTMLFieldSetElement ? { choices: [...node.querySelectorAll<HTMLInputElement>('input[type=radio]')].map(o => o.value) }
        : node instanceof HTMLSelectElement ? { choices: [...node.options].filter(o => !o.disabled).map(o => o.value) }
        : node.type === 'checkbox' ? { boolean: true } : {
          min: Number(node.min), max: Number(node.max), step: Number(node.step || 1),
          ...(settingsWithDefaults.has(id) ? { defaultIfMissing: Number(node.defaultValue) } : {}),
        };
    }
    for (const id of toggles) this.rules[id] = { boolean: true };
    this.graphicsRules = Object.fromEntries([...graphicsSliders, 'cloud-toggle'].map(id => [id, this.rules[id]]));
    this.store = new PresetStore({ getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) }, this.rules);
    const options = { signal: this.events.signal };
    element('preset-export').after(this.exportGraphics);
    element('preset-apply').after(this.applyGraphics, this.exportSelected);
    this.differences.id = 'preset-graphics-diff'; this.differences.className = 'world-options';
    element('preset-summary').after(this.differences);
    const section = element('settings-presets'), observer = new MutationObserver(() => {
      if (!section.hidden) this.preview();
    });
    observer.observe(section, { attributes: true, attributeFilter: ['hidden'] });
    this.events.signal.addEventListener('abort', () => observer.disconnect());
    const nameInput = element<HTMLInputElement>('preset-name');
    nameInput.required = true;
    nameInput.addEventListener('input', () => { this.importVersion++; }, options);
    const namedAction = (run: (name: string) => void) => () => {
      this.importVersion++;
      nameInput.value = nameInput.value.trim();
      if (!nameInput.reportValidity()) { this.status(''); return; }
      this.attempt(() => run(nameInput.value));
    };
    element('preset-save').addEventListener('click', namedAction(name => {
      const preset = this.capture(name); this.store.save(preset); this.refresh(preset.name);
      this.status('已保存「{name}」到本机浏览器。', { name: preset.name });
    }), options);
    element('preset-export').addEventListener('click', namedAction(name => {
      this.download(this.capture(name));
      this.status('已导出当前设置，可在另一台设备导入。');
    }), options);
    this.exportGraphics.addEventListener('click', namedAction(name => {
      const settings: Record<string, number | boolean> = Object.fromEntries(graphicsSliders.map(id => [id, element<HTMLInputElement>(id).valueAsNumber]));
      settings['cloud-toggle'] = element('cloud-toggle').getAttribute('aria-pressed') === 'true';
      this.download(parsePresetFile(JSON.stringify({ format: 'cloud-roads-graphics', version: 1, name, settings }), this.rules, this.graphicsRules));
      this.status('已导出画质、帧率上限和云层开关。');
    }), options);
    this.exportSelected.addEventListener('click', () => this.attempt(() => {
      const preset = this.selected(); if (!preset) return;
      this.download(preset); this.status('已导出所选预设。');
    }), options);
    element('preset-list').addEventListener('change', () => { this.importVersion++; this.describe(); }, options);
    this.applyGraphics.addEventListener('click', () => this.attempt(() => {
      const selected = this.selected(); if (!selected) return;
      const { settings } = parsePresetFile(JSON.stringify(selected), this.rules, this.graphicsRules);
      for (const id of graphicsSliders) element<HTMLInputElement>(id).value = String(settings[id]);
      updateGraphics(settings['cloud-toggle'] === true);
      this.preview(); this.status('已应用画质，当前旅程和位置已保留。');
    }), options);
    element('preset-apply').addEventListener('click', () => this.attempt(() => {
      const selected = this.selected(); if (selected?.format !== 'cloud-roads-preset') return;
      const preset = parsePreset(JSON.stringify(selected), this.rules);
      this.apply(preset); this.preview(); this.status('已应用「{name}」，关闭设置后可从新起点出发。', { name: preset.name });
    }), options);
    element('preset-delete').addEventListener('click', () => this.attempt(() => {
      const selected = this.selected(); if (!selected || selected === this.imported) return;
      this.store.remove(selected.name); this.refresh(); this.status('本机预设「{name}」已删除。', { name: selected.name });
    }), options);
    element('preset-import').addEventListener('change', () => { void this.importFile(); }, options);
    element('preset-import-open').addEventListener('click', () => element<HTMLInputElement>('preset-import').click(), options);
    element('startup-save').addEventListener('click', namedAction(name => {
      const preset = this.capture(name); this.store.setStartup(preset);
      setUserMessage(element('startup-status'), '已保存「{name}」；下次打开自动恢复，后续调整请再次保存。', { name: preset.name });
    }), options);
    element('startup-clear').addEventListener('click', () => this.attempt(() => {
      this.store.setStartup(null); element('startup-status').textContent = '已取消启动恢复，命名预设仍保留。';
    }), options);
    this.refresh();
  }

  restoreStartup(seed?: string): boolean {
    try {
      const preset = this.store.startup(); if (!preset) return false;
      this.apply(seed ? { ...preset, seed, world: seedOptions(seed, preset.world) } : preset);
      setUserMessage(element('startup-status'), `已恢复「{name}」${seed ? '，使用链接中的世界种子' : ''}。`, { name: preset.name });
      return true;
    } catch (error) { this.error(error); return false; }
  }

  private apply(preset: SettingsPreset): void {
    this.restoring = true;
    try {
      this.loadWorld(preset);
      for (const id of [...controls, ...graphics]) {
        const node = element<HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement>(id), value = preset.settings[id];
        if (node instanceof HTMLFieldSetElement) {
          for (const radio of node.querySelectorAll<HTMLInputElement>('input[type=radio]')) radio.checked = radio.value === value;
        } else if (node instanceof HTMLInputElement && node.type === 'checkbox') node.checked = value as boolean;
        else node.value = String(value);
        if (controls.includes(id)) node.dispatchEvent(new Event(node instanceof HTMLFieldSetElement || node instanceof HTMLSelectElement || node.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
      }
      for (const id of toggles) {
        const node = element<HTMLButtonElement>(id);
        if ((node.getAttribute('aria-pressed') === 'true') !== preset.settings[id] && !node.disabled) node.click();
      }
      this.finish(preset);
    } finally { this.restoring = false; }
  }

  private capture(name: string): SettingsPreset {
    const settings: SettingsPreset['settings'] = {};
    for (const id of [...controls, ...graphics]) {
      const node = element<HTMLInputElement | HTMLSelectElement | HTMLFieldSetElement>(id);
      settings[id] = node instanceof HTMLFieldSetElement ? node.querySelector<HTMLInputElement>('input:checked')!.value
        : node instanceof HTMLSelectElement ? node.value : node.type === 'checkbox' ? node.checked : Number(node.value);
    }
    for (const id of toggles) settings[id] = element(id).getAttribute('aria-pressed') === 'true';
    const preset = { format: 'cloud-roads-preset', version: 20, name, ...this.snapshot(), settings };
    return parsePreset(JSON.stringify(preset), this.rules);
  }
  private download(preset: PresetFile): void {
    const file = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
    if (file.size > PRESET_MAX_BYTES) throw new Error('预设文件不能超过 64 KB。');
    const link = document.createElement('a'), url = URL.createObjectURL(file);
    link.href = url; link.download = presetFilename(preset);
    try { document.body.append(link); link.click(); }
    finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  private async importFile(): Promise<void> {
    const input = element<HTMLInputElement>('preset-import'), file = input.files?.[0];
    if (!file) return;
    const version = ++this.importVersion;
    input.value = ''; this.imported = undefined; this.populate(''); this.status('');
    try {
      if (file.size > PRESET_MAX_BYTES) throw new Error('预设文件不能超过 64 KB。');
      const text = await file.text();
      if (version !== this.importVersion) return;
      const preset = parsePresetFile(text, this.rules, this.graphicsRules);
      this.imported = preset; this.populate('import');
      this.status('已校验「{name}」。点击应用后生效，当前旅程尚未改变。', { name: preset.name });
    } catch (error) { if (version === this.importVersion) this.error(error); }
  }
  private selected(): PresetFile | undefined {
    const value = element<HTMLSelectElement>('preset-list').value;
    return value === 'import' ? this.imported : value === '' ? undefined : this.entries[Number(value)];
  }
  private refresh(name?: string): void {
    try { this.entries = this.store.list(); } catch (error) { this.entries = []; this.error(error); }
    this.populate(name ? String(this.entries.findIndex(p => p.name === name)) : undefined);
  }
  private populate(value?: string): void {
    const select = element<HTMLSelectElement>('preset-list');
    const namedOption = (name: string, value: string) => { const option = new Option(name, value); option.translate = false; return option; };
    select.replaceChildren(...this.entries.map((preset, i) => namedOption(preset.name, String(i))));
    if (this.imported) {
      const preview = new Option('', 'import');
      setUserMessage(preview, '导入预览 · {name}', { name: this.imported.name }); select.add(preview);
    }
    if (!select.options.length) select.add(new Option('尚无预设', ''));
    if (value !== undefined) select.value = value;
    this.describe();
  }
  private describe(): void {
    const preset = this.selected();
    this.exportSelected.disabled = this.applyGraphics.disabled = !preset;
    element<HTMLButtonElement>('preset-apply').disabled = preset?.format !== 'cloud-roads-preset';
    element<HTMLButtonElement>('preset-delete').disabled = !preset || preset === this.imported;
    if (preset) element<HTMLInputElement>('preset-name').value = preset.name;
    this.differences.open = false;
    this.preview();
  }
  private preview(): void {
    const preset = this.selected(), summary = element('preset-summary');
    this.differences.hidden = true; this.differences.replaceChildren();
    if (!preset) { summary.textContent = '保存当前设置，或选择一个 JSON 文件导入。'; return; }
    if (preset.format === 'cloud-roads-graphics') summary.textContent = '仅包含画质、帧率上限和云层开关。';
    else setUserMessage(summary, `${terrainNames[preset.world.terrain]} · ${roadNames[preset.world.roadType]} · 种子 {seed}`, { seed: preset.seed });
    const changes: string[] = [];
    for (const id of graphicsSliders) {
      const node = element<HTMLInputElement>(id), value = Number(preset.settings[id]);
      const changed = node.valueAsNumber !== value;
      const highlight = id === 'render-scale' || id === 'color-grade' || id === 'water-reflections';
      if (!changed && !highlight) continue;
      const label = sourceText(node.labels![0].firstChild!).trim(), target = graphicsLabel(id, value);
      if (highlight) summary.append(document.createElement('br'), `${label} · ${target}`);
      if (changed) changes.push(`${label} · ${graphicsLabel(id, node.valueAsNumber)} → ${target}`);
    }
    const clouds = element('cloud-toggle').getAttribute('aria-pressed') === 'true';
    if (clouds !== preset.settings['cloud-toggle']) changes.push(`云层 · ${clouds ? '开启 → 关闭' : '关闭 → 开启'}`);
    if (!changes.length) return;
    const title = document.createElement('summary'); title.textContent = `画质差异 · ${changes.length} · 当前值 → 预设值`;
    this.differences.append(title);
    for (const change of changes) {
      const row = document.createElement('p'); row.className = 'panel-help'; row.textContent = change;
      this.differences.append(row);
    }
    this.differences.hidden = false;
  }
  private status(message: string, values?: Record<string, string>): void { setUserMessage(element('preset-status'), message, values); }
  private error(error: unknown): void { this.status(`操作未完成：${error instanceof Error ? error.message : String(error)} 可使用 JSON 导入导出。`); }
  private attempt(action: () => void): void { try { action(); } catch (error) { this.error(error); } }
  dispose(): void {
    this.events.abort(); this.importVersion++;
    this.exportSelected.remove(); this.exportGraphics.remove(); this.applyGraphics.remove(); this.differences.remove();
  }
}

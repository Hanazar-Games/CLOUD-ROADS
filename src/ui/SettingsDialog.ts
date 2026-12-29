import { element } from '../debug/DebugUI';
import { graphicsLabel } from '../game/GraphicsSettings';
import { parameterExplanation } from './SettingsHelp';
import { GraphicsPreview } from './GraphicsPreview';
import { sourceClone } from '../i18n/DomLocalizer';

const noPreview = new Set(['frame-limit', 'adaptive-target', 'adaptive-floor', 'motion-blur', 'reflection-interval', 'model-load-budget', 'model-preload-distance',
  'terrain-upload-budget', 'terrain-upload-limit', 'terrain-preload', 'vegetation-budget', 'garage-cache']);
const graphicsKeywords: Record<string, string> = {
  'adaptive-target': '动态分辨率 自动降档 FPS adaptive resolution', 'adaptive-floor': '动态分辨率 最低清晰度 scale floor',
  'film-temperature': '白平衡 冷暖 色调 white balance', 'film-saturation': '鲜艳度 灰度 褪色 saturation',
  'film-contrast': '反差 明暗 contrast', vignette: '四角渐暗 暗边 vignette', 'film-grain': '胶片颗粒 噪点 grain',
  'sun-shafts': '丁达尔 体积光 光柱 god rays volumetric', 'color-grade': '电影 滤镜 青橙 银蓝 黑白 胶片 film filter',
  'surface-detail': '纹理 噪声 贴图 normal roughness', 'water-reflections': '镜面反射 波纹 planar',
  'ambient-occlusion': 'SSAO AO', 'motion-blur': '运动模糊 拖影', 'air-particles': '浮尘 花粉 dust',
};

export class SettingsDialog {
  private preview?: GraphicsPreview;
  private readonly live = element('graphics-live');
  private readonly rates: number[] = [];
  private sampleStart = 0;
  private frames = 0;
  private readonly dialog = element<HTMLDialogElement>('explorer');
  private readonly events = new AbortController();
  private readonly sliders = new Map<HTMLInputElement, HTMLInputElement>();
  private readonly content = element('settings-content');
  private readonly categories = [...this.content.querySelectorAll<HTMLElement>('.settings-category')];
  private readonly tabs = [...this.dialog.querySelectorAll<HTMLButtonElement>('[data-settings-target]')];
  private readonly positions = new Map<HTMLElement, number>();
  private active = element('settings-driving');
  get open(): boolean { return this.dialog.open; }

  constructor(private readonly clearInput: () => void) {
    const options = { signal: this.events.signal }, button = element('controls-toggle');
    const content = this.content;
    const descriptions: Record<string, string> = {
      driving: '从车型到转向手感，调整适合自己的驾驶方式。', autopilot: '选择接管范围，再调整速度与舒适度。',
      bindings: '按自己的习惯安排按键，也可以恢复默认绑定。', equipment: '灯光、车窗与座舱设备，支持情况随车型变化。',
      traffic: '调整车流规模、速度差异与驾驶行为。', garage: '设置停车场车辆、楼层加载与照明。',
      world: '规划地形与路线；生成参数需应用后生效，并返回起点。', weather: '切换季节、光线与天气，观察沿途风景变化。',
      rail: '调整铁路生成、站台、列车编组与涂装。',
      graphics: '平衡画面细节与性能；先选预设，再微调滑条。', audio: '分层调整音乐、车辆与环境声音，可即时试听。',
      presets: '将喜欢的组合保存到本机，或用 JSON 导入导出。', explore: '快速前往沿途景观，或切换自由探索工具。',
      diagnostics: '查看声音与世界运行记录，导出本次会话的诊断信息。',
      language: '选择界面语言，即时生效并保存到本机。',
    };
    for (const section of content.querySelectorAll<HTMLElement>('.settings-category')) {
      const heading = section.querySelector('h3')!, row = document.createElement('div'); row.className = 'settings-category-heading';
      heading.before(row); row.append(heading);
      const intro = document.createElement('p'); intro.className = 'settings-intro';
      intro.textContent = descriptions[section.id.replace('settings-', '')]; row.after(intro);
      if (!section.querySelector('details') && section.id !== 'settings-bindings') continue;
      const actions = document.createElement('div'); actions.className = 'settings-fold-actions'; row.append(actions);
      for (const open of [true, false]) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = open ? '展开全部' : '收起全部';
        button.dataset[open ? 'settingsExpand' : 'settingsCollapse'] = '';
        button.setAttribute('aria-label', `${open ? '展开' : '收起'}${heading.textContent}全部分组`);
        button.addEventListener('click', () => {
          section.querySelectorAll<HTMLDetailsElement>('details:not(.parameter-help)').forEach(detail => { detail.open = open; });
          if (!open) row.scrollIntoView({ block: 'nearest' });
        }, options);
        actions.append(button);
      }
    }
    content.addEventListener('invalid', event => this.revealControl(event.target as HTMLElement), { ...options, capture: true });
    for (const label of content.querySelectorAll<HTMLLabelElement>('label:not([for])')) {
      const input = label.querySelector<HTMLInputElement>('input[id]'); if (input) label.htmlFor = input.id;
    }
    for (const event of ['input', 'change', 'click']) this.dialog.addEventListener(event, e => {
      if (e.target instanceof Element && e.target.closest('#settings-graphics .parameter-help')) return;
      const field = this.active.id === 'settings-graphics' && e.target instanceof HTMLInputElement
        ? e.target.closest<HTMLElement>('.parameter-control') : null;
      this.syncParameters(field ?? this.active);
    }, options);
    const tabs = this.tabs;
    const search = element<HTMLInputElement>('settings-search'), results = element('settings-search-results');
    const clear = element<HTMLButtonElement>('settings-search-clear'), status = element('settings-search-status');
    const find = () => {
      const terms = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      clear.disabled = !search.value; results.replaceChildren(); results.hidden = !terms.length; status.textContent = '';
      if (!terms.length) return;
      const candidates = new Map<HTMLElement, HTMLElement>();
      for (const label of content.querySelectorAll<HTMLLabelElement>('label[for]')) {
        const target = document.getElementById(label.htmlFor);
        if (target && !target.hidden) candidates.set(target, label);
      }
      for (const target of content.querySelectorAll<HTMLButtonElement>('button[id]:not([hidden]), button[data-binding]')) if (!candidates.has(target)) candidates.set(target, target);
      const matches = [...candidates].filter(([target]) => !target.closest('[hidden]:not(.settings-category)')).map(([target, label]) => {
        const section = target.closest<HTMLElement>('.settings-category')!, groups: string[] = [];
        for (let detail = target.closest('details'); detail; detail = detail.parentElement?.closest('details') ?? null) groups.unshift(detail.querySelector('summary')!.textContent!);
        const copy = label.cloneNode(true) as HTMLElement; copy.querySelectorAll('output').forEach(output => output.remove());
        const title = (label === target ? target.getAttribute('aria-label') : null) ?? copy.textContent!.trim();
        const path = [section.querySelector('h3')!.textContent, ...groups].join(' / ');
        const searchable = `${title} ${target.id} ${path} ${target.closest('.binding-row')?.textContent ?? ''} ${target.closest('fieldset')?.querySelector('legend')?.textContent ?? ''} ${target instanceof HTMLSelectElement ? target.textContent : ''}`.toLocaleLowerCase();
        const direct = terms.every(term => searchable.includes(term));
        const expanded = direct ? '' : `${searchable} ${graphicsKeywords[target.id] ?? ''} ${document.getElementById(target.id + '-parameter-help')?.textContent ?? ''}`.toLocaleLowerCase();
        return { target, label, title, path, direct, expanded };
      }).filter(item => item.direct || terms.every(term => item.expanded.includes(term)))
        .sort((a, b) => Number(b.direct) - Number(a.direct));
      results.hidden = !matches.length;
      status.textContent = matches.length ? `找到 ${matches.length} 项 · ↑↓ 选择，Enter 直达` : '没有匹配项，请尝试“转速”“声音”或“道路”。';
      for (const { target, label, title, path } of matches) {
        const result = document.createElement('button'); result.type = 'button';
        const location = document.createElement('small'), name = document.createElement('strong');
        location.textContent = path; name.textContent = title; result.append(location, name);
        if (target.matches(':disabled')) { const unavailable = document.createElement('span'); unavailable.textContent = '当前不可用 · 查看说明'; result.append(unavailable); }
        result.onclick = () => {
          search.value = ''; find();
          this.revealControl(target); target.focus({ preventScroll: true }); reveal(label);
          if (document.activeElement !== target) { label.tabIndex = -1; label.focus({ preventScroll: true }); }
        };
        results.append(result);
      }
    };
    search.addEventListener('input', find, options);
    search.addEventListener('keydown', event => {
      if (event.isComposing || !['Enter', 'ArrowDown'].includes(event.key)) return;
      const first = results.querySelector('button'); if (!first) return;
      event.preventDefault(); if (event.key === 'Enter') first.click(); else first.focus();
    }, options);
    results.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const buttons = [...results.querySelectorAll('button')], index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      event.preventDefault();
      if (event.key === 'ArrowUp' && index === 0) { search.focus(); return; }
      buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
    }, options);
    clear.addEventListener('click', () => { search.value = ''; find(); search.focus(); }, options);
    const reveal = (target: HTMLElement) => {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) target.animate([
        { backgroundColor: '#79e5ed30' }, { backgroundColor: 'transparent' },
      ], { duration: 500, easing: 'ease-out' });
    };
    this.dialog.addEventListener('keydown', event => {
      if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); event.stopPropagation(); search.focus(); search.select();
      }
    }, options);
    this.dialog.addEventListener('pointerdown', event => {
      if (search.value && !(event.target as HTMLElement).closest('.settings-search')) { search.value = ''; find(); }
    }, options);
    for (const shortcut of this.dialog.querySelectorAll<HTMLButtonElement>('[data-settings-shortcut]')) shortcut.addEventListener('click', () => {
      const target = element<HTMLElement>(shortcut.dataset.settingsShortcut!); this.revealControl(target); target.focus({ preventScroll: true }); reveal(target);
    }, options);
    element('settings-presets-shortcut').addEventListener('click', () => {
      const target = element<HTMLInputElement>('preset-name'); this.revealControl(target); target.focus({ preventScroll: true });
    }, options);
    this.selectCategory(this.active);
    window.addEventListener('resize', () => this.revealActiveTab(), options);
    document.addEventListener('visibilitychange', () => { if (document.hidden && !this.live.hidden) this.resetFrameRate(); }, options);
    button.addEventListener('click', () => this.show(), options);
    element('settings-close').addEventListener('click', () => this.close(), options);
    this.dialog.addEventListener('close', () => {
      if (this.open) return;
      this.clearPreview();
      this.resetFrameRate();
      search.value = ''; find();
      button.setAttribute('aria-expanded', 'false');
      if (document.activeElement === button || document.activeElement === document.body || this.dialog.contains(document.activeElement)) this.focusWorld();
    }, options);
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (search.value) { search.value = ''; find(); search.focus(); }
      else this.close();
    }, options);
    this.dialog.addEventListener('beforetoggle', event => {
      if ((event as ToggleEvent).newState === 'closed') this.positions.set(this.active, this.content.scrollTop);
      clearInput();
    }, options);
    this.dialog.addEventListener('toggle', () => {
      button.setAttribute('aria-expanded', String(this.open));
    }, options);
    for (const tab of tabs) {
      tab.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const index = tabs.indexOf(tab), next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
          : (index + (event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
        tabs[next].focus(); tabs[next].click();
      }, options);
      tab.addEventListener('click', () => {
        const section = element(`settings-${tab.dataset.settingsTarget}`);
        this.selectCategory(section, section === this.active); reveal(section.querySelector('h3')!);
      }, options);
    }
  }

  show(category?: string): void {
    if (category) this.selectCategory(element(`settings-${category}`), true);
    if (this.dialog.inert || this.open) return;
    if (document.pointerLockElement) document.exitPointerLock();
    this.syncParameters(); this.clearInput(); this.dialog.showModal();
    this.content.scrollTop = this.positions.get(this.active) ?? 0;
    this.revealActiveTab();
  }
  private revealActiveTab(): void {
    if (this.open) this.tabs.find(tab => tab.hasAttribute('aria-current'))?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  private selectCategory(section: HTMLElement, top = false): void {
    if (section !== this.active) this.clearPreview();
    if (section !== this.active) this.positions.set(this.active, this.content.scrollTop);
    this.active = section;
    this.live.hidden = section.id !== 'settings-graphics';
    if (this.live.hidden) this.resetFrameRate();
    for (const category of this.categories) category.hidden = category !== section;
    for (const tab of this.tabs) {
      if (`settings-${tab.dataset.settingsTarget}` === section.id) {
        tab.setAttribute('aria-current', 'true'); if (this.open) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else tab.removeAttribute('aria-current');
    }
    this.content.scrollTop = top ? 0 : this.positions.get(section) ?? 0;
    element('settings-context').textContent = section.id === 'settings-world' ? '生成参数需应用 · 应用后返回起点'
      : section.id === 'settings-rail' ? '铁路配置在应用后保存'
      : section.id === 'settings-presets' ? '主动保存后保留设置 · 不保存行驶进度'
        : section.id === 'settings-bindings' ? '按键修改自动保存到本机 · 可恢复默认'
          : section.id === 'settings-diagnostics' ? '日志仅保留于本次会话 · 可手动导出'
            : section.id === 'settings-language' ? '语言即时生效 · 独立于旅程预设' : '参数即时生效 · 下次保留请保存预设';
    this.syncParameters(section);
  }
  private revealControl(target: HTMLElement): void {
    const section = target.closest<HTMLElement>('.settings-category'); if (section) this.selectCategory(section);
    for (let detail = target.parentElement?.closest('details'); detail; detail = detail.parentElement?.closest('details')) detail.open = true;
    target.scrollIntoView({ block: 'center' });
  }
  private resetFrameRate(): void {
    this.sampleStart = this.frames = this.rates.length = 0;
    this.live.querySelector('span')!.textContent = '';
    this.live.querySelector('polyline')!.removeAttribute('points');
  }

  updatePreview(source: HTMLCanvasElement): void {
    if (this.live.hidden) return;
    this.preview?.draw(source);
    const now = performance.now(), elapsed = now - this.sampleStart;
    if (!this.sampleStart) { this.sampleStart = now; return; }
    this.frames++;
    if (elapsed < 500) return;
    const interval = elapsed / this.frames, fps = Math.round(1000 / interval);
    this.frames = 0; this.sampleStart = now;
    this.live.querySelector('span')!.textContent = `${fps} FPS · ${interval.toFixed(1)} ms · ${source.width} × ${source.height}`;
    this.rates.push(fps);
    if (this.rates.length > 24) this.rates.shift();
    const scale = 22 / Math.max(60, ...this.rates);
    this.live.querySelector('polyline')!.setAttribute('points', this.rates.map((rate, i) =>
      `${96 - (this.rates.length - i - 1) * 4},${23 - Math.round(scale * rate)}`).join(' '));
  }

  private clearPreview(): void {
    this.preview?.close(); this.preview = undefined;
    const open = this.dialog.querySelector<HTMLDetailsElement>('details[name="graphics-help"][open]');
    if (open) open.open = false;
  }

  private addHelp(slider: HTMLInputElement, number: HTMLInputElement, wrapper: HTMLElement, label: string): void {
    const help = document.createElement('details'), title = document.createElement('summary'), text = document.createElement('p');
    help.className = 'parameter-help'; title.textContent = '参数说明'; title.setAttribute('aria-label', `${label} · 参数说明`);
    text.id = `${slider.id}-parameter-help`; text.textContent = parameterExplanation(slider);
    help.append(title, text); wrapper.after(help);
    const described = [slider.getAttribute('aria-describedby'), text.id].filter(Boolean).join(' ');
    slider.setAttribute('aria-describedby', described); number.setAttribute('aria-describedby', described);
    if (slider.id === 'motion-blur') {
      const note = document.createElement('p');
      note.textContent = '设置期间镜头静止。返回旅程后转动视角，或沿道路移动即可观察模糊效果。';
      help.append(note);
    }
    if (!slider.closest('#settings-graphics')) return;
    help.name = 'graphics-help';
    const compare = !noPreview.has(slider.id);
    if (compare) {
      title.textContent = '参数说明与画面对比';
      title.setAttribute('aria-label', `${label} · ${title.textContent}`);
    }
    help.addEventListener('toggle', () => {
      help.querySelector('.actions')?.remove();
      if (help.open && this.open) {
        if (compare) (this.preview ??= new GraphicsPreview()).show(help);
        help.append(this.restoreActions(slider, label));
      } else if (help.querySelector('#graphics-preview')) {
        this.preview?.close(); this.preview = undefined;
      }
    }, { signal: this.events.signal });
  }

  private restoreActions(slider: HTMLInputElement, label: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'actions'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    for (const [title, value] of [['恢复展开时的数值', slider.value], ['恢复此项默认值', slider.defaultValue]]) {
      const button = document.createElement('button'), target = document.createElement('small');
      target.textContent = graphicsLabel(slider.id, Number(value));
      button.type = 'button'; button.append(title, target);
      button.onclick = () => {
        if (slider.disabled || slider.value === value) return;
        slider.value = value;
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      };
      row.append(button);
    }
    return row;
  }

  private syncParameters(root: HTMLElement = this.dialog): void {
    for (const slider of root.querySelectorAll<HTMLInputElement>('input[type=range]')) {
      const rail = slider.closest<HTMLElement>('.rail-value');
      if (rail) {
        if (!document.getElementById(slider.id + '-parameter-help'))
          this.addHelp(slider, rail.querySelector<HTMLInputElement>('input[type=number]')!, rail, slider.getAttribute('aria-label')!);
        continue;
      }
      let number = this.sliders.get(slider);
      if (!number) {
        const label = this.dialog.querySelector<HTMLLabelElement>(`label[for="${slider.id}"]`);
        if (!label) continue;
        const copy = sourceClone(label); copy.querySelectorAll('output').forEach(output => output.remove());
        number = document.createElement('input'); number.type = 'number'; number.id = `${slider.id}-number`; number.className = 'parameter-number';
        number.hidden = slider.hasAttribute('data-discrete');
        number.setAttribute('aria-label', `${copy.textContent!.trim()} · 精确数值`);
        const wrapper = document.createElement('div'); wrapper.className = 'parameter-control'; slider.before(wrapper); wrapper.append(slider, number);
        this.addHelp(slider, number, wrapper, copy.textContent!.trim());
        wrapper.classList.toggle('parameter-discrete', number.hidden);
        const field = number, commit = () => {
          const previous = slider.value;
          if (Number.isFinite(field.valueAsNumber)) slider.value = field.value;
          field.value = slider.value;
          if (slider.value !== previous) {
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            if (slider.closest('#settings-graphics')) slider.dispatchEvent(new Event('change', { bubbles: true }));
          }
        };
        field.addEventListener('change', commit, { signal: this.events.signal });
        field.addEventListener('keydown', event => {
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commit(); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); field.value = slider.value; slider.focus(); }
        }, { signal: this.events.signal });
        this.sliders.set(slider, field);
      }
      number.min = slider.min; number.max = slider.max; number.step = slider.step; number.disabled = slider.disabled;
      number.title = `${slider.min}–${slider.max}，步长 ${slider.step || 1}`;
      if (document.activeElement !== number) number.value = slider.value;
      const fill = (slider.valueAsNumber - Number(slider.min)) / (Number(slider.max) - Number(slider.min));
      slider.style.setProperty('--range-fill', `${Math.max(0, Math.min(1, fill)) * 100}%`);
    }
  }
  close(): void { if (this.open) { this.clearInput(); this.dialog.close(); this.focusWorld(); } }
  private focusWorld(): void { if (!element('world').inert && !document.querySelector('dialog[open]')) element('world').focus(); }
  dispose(): void { this.clearPreview(); this.close(); this.events.abort(); }
}

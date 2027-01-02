import { element } from '../debug/DebugUI';
import { sourceText } from '../i18n/DomLocalizer';

const graphicsKeywords: Record<string, string> = {
  'adaptive-target': '动态分辨率 自动降档 FPS adaptive resolution', 'adaptive-floor': '动态分辨率 最低清晰度 scale floor',
  'film-temperature': '白平衡 冷暖 色调 white balance', 'film-saturation': '鲜艳度 灰度 褪色 saturation',
  'film-contrast': '反差 明暗 contrast', vignette: '四角渐暗 暗边 vignette', 'film-grain': '胶片颗粒 噪点 grain',
  'sun-shafts': '丁达尔 体积光 光柱 god rays volumetric', 'color-grade': '电影 滤镜 青橙 银蓝 黑白 胶片 film filter',
  'surface-detail': '纹理 噪声 贴图 normal roughness', 'water-reflections': '镜面反射 波纹 planar',
  'ambient-occlusion': 'SSAO AO', 'motion-blur': '运动模糊 拖影', 'air-particles': '浮尘 花粉 dust',
};

export function labelText(label: HTMLElement, original = false): string {
  let text = '';
  for (const node of label.childNodes) {
    if (node instanceof HTMLOutputElement) continue;
    text += original ? sourceText(node) : node.textContent;
  }
  return text.trim();
}

function indexSettings(content: HTMLElement) {
  const candidates = new Map<HTMLElement, HTMLElement>();
  for (const label of content.querySelectorAll<HTMLLabelElement>('label[for]')) {
    const target = document.getElementById(label.htmlFor);
    if (target) candidates.set(target, label);
  }
  for (const target of content.querySelectorAll<HTMLButtonElement>('button[id], button[data-binding]'))
    if (!candidates.has(target)) candidates.set(target, target);

  return [...candidates].filter(([target]) => !target.closest('[hidden]:not(.settings-category)')).map(([target, label]) => {
    const section = target.closest('.settings-category')!, groups: string[] = [];
    for (let detail = target.closest('details'); detail; detail = detail.parentElement?.closest('details') ?? null)
      groups.unshift(detail.querySelector('summary')!.textContent!);
    const title = (label === target ? target.getAttribute('aria-label') : null) ?? labelText(label);
    const path = [section.querySelector('h3')!.textContent, ...groups].join(' / ');
    const slider = target.closest('.rail-value')?.querySelector('input[type=range]');
    const id = slider?.id ?? target.id;
    const name = title.toLowerCase(), key = target.id.toLowerCase();
    const options = target instanceof HTMLSelectElement ? target.textContent : '';
    const preset = id === 'world-seed-preset';
    const direct = [name, key, slider?.id, path, target.closest('.binding-row')?.textContent,
      target.closest('fieldset')?.querySelector('legend')?.textContent, preset ? '' : options].join(' ').toLowerCase();
    const choices = target.hasAttribute('data-discrete') ? document.getElementById(id + '-choices')?.textContent : '';
    const extra = [graphicsKeywords[id], choices, preset ? options : '', document.getElementById(id + '-parameter-help')?.textContent].join(' ').toLowerCase();
    return { target, label, title, path, name, key, direct, extra, output: label.querySelector('output') };
  });
}

type SearchEntry = ReturnType<typeof indexSettings>[number];

function currentValue({ target, output }: SearchEntry): string | null {
  if (target instanceof HTMLSelectElement) return target.selectedOptions[0]?.textContent ?? null;
  if (target instanceof HTMLInputElement) {
    if (target.type === 'checkbox') return target.checked ? '开启' : '关闭';
    if (target.type === 'range' || target.type === 'number') return output?.textContent || target.getAttribute('aria-valuetext') || target.value;
  }
  return target.dataset.binding ? target.textContent : null;
}

function matchSettings(entries: SearchEntry[], query: string): SearchEntry[] {
  const terms = query.split(/\s+/);
  const ranked: SearchEntry[][] = [[], [], [], []];
  for (const entry of entries) {
    const { name, key, direct, extra } = entry;
    if (query === key || query === name) ranked[0].push(entry);
    else if (terms.every(term => name.includes(term) || key.includes(term))) ranked[1].push(entry);
    else if (terms.every(term => direct.includes(term))) ranked[2].push(entry);
    else if (terms.every(term => direct.includes(term) || extra.includes(term))) ranked[3].push(entry);
  }
  return ranked.flat();
}

export function bindSettingsSearch(content: HTMLElement, jump: (target: HTMLElement, label: HTMLElement) => void, signal: AbortSignal) {
  const search = element<HTMLInputElement>('settings-search'), results = element('settings-search-results');
  const clear = element<HTMLButtonElement>('settings-search-clear'), status = element('settings-search-status');
  let entries: SearchEntry[] | undefined;
  const reset = () => {
    search.value = ''; clear.disabled = true; entries = undefined;
    results.replaceChildren(); results.hidden = true; status.textContent = '';
  };
  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    if (!query) { reset(); return; }
    clear.disabled = false;
    const matches = matchSettings(entries ??= indexSettings(content), query);
    results.hidden = !matches.length;
    status.textContent = matches.length ? `找到 ${matches.length} 项 · ↑↓ 选择，Enter 直达` : '没有匹配项，请尝试“转速”“声音”或“道路”。';
    const list = document.createDocumentFragment();
    for (const item of matches) {
      const result = document.createElement('button'); result.type = 'button';
      const location = document.createElement('small'), name = document.createElement('strong');
      location.textContent = item.path; name.textContent = item.title; result.append(location, name);
      const disabled = item.target.matches(':disabled');
      const value = disabled ? '当前不可用 · 查看说明' : currentValue(item);
      if (value) {
        const badge = document.createElement('span'); badge.textContent = value;
        if (disabled) badge.className = 'unavailable';
        else if (item.target instanceof HTMLSelectElement) badge.translate = false;
        result.append(badge);
      }
      result.onclick = () => { reset(); jump(item.target, item.label); };
      list.append(result);
    }
    results.replaceChildren(list);
    results.scrollTop = 0;
  }, { signal });
  search.addEventListener('keydown', event => {
    if (event.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const button = event.key === 'ArrowUp' ? results.lastElementChild : results.firstElementChild;
    if (!(button instanceof HTMLButtonElement)) return;
    event.preventDefault();
    if (event.key === 'Enter') button.click(); else button.focus();
  }, { signal });
  results.addEventListener('keydown', event => {
    if (!(event.target instanceof HTMLButtonElement)) return;
    const target = event.target;
    let next: Element | null;
    switch (event.key) {
      case 'ArrowUp': next = target.previousElementSibling ?? search; break;
      case 'ArrowDown': next = target.nextElementSibling; break;
      case 'Home': next = results.firstElementChild; break;
      case 'End': next = results.lastElementChild; break;
      default: return;
    }
    event.preventDefault();
    if (next instanceof HTMLElement) next.focus();
  }, { signal });
  clear.addEventListener('click', () => { reset(); search.focus(); }, { signal });
  return { search, reset };
}

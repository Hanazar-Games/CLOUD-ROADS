import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { version } from '../package.json';

test('package, lockfile and release history use consistent application versions', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  expect(lock.version).toBe(version); expect(lock.packages[''].version).toBe(version);
  const notes = readFileSync(new URL('../src/ui/ReleaseNotes.ts', import.meta.url), 'utf8');
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  expect(changelog).toContain(`## 当前版本：${version}`);
  expect(readme).toContain(`**v${version}**`);
  expect(changelog.split('## 历史公告')[1]).toContain('### 5.5.1 — 铁路拱形隧道、山坡衔接与对向列车');
  expect(changelog.split('## 历史公告')[1]).toContain('### 5.5.0 — 公路与铁路隧道照明');
  expect(changelog.split('## 历史公告')[1]).toContain('### 5.4.0 — 航站楼始发、列车会车与行车音效');
  expect(changelog.split('## 历史公告')[1]).toContain('### 5.1.1 — 水岸碰撞、环境声与设置修复');
  expect(changelog.split('## 历史公告')[1]).toContain('### 5.1.0 — 棕榈海岸与滨水街区');
  expect(changelog.split('## 历史公告')[1]).toContain('### 1.32.5 — 铁路生成与沿线街区');
  expect(notes).not.toMatch(/\b0\.[123]\.\d+/);
  expect(changelog).not.toMatch(/\b0\.[123]\.\d+/);
  const versions = [...notes.matchAll(/version: '(\d+\.\d+\.\d+)'/g)].map(match => match[1]);
  expect(versions).toEqual(expect.arrayContaining(['5.5.1', '5.5.0', '5.4.0', '5.3.1', '5.1.1', '5.1.0', '5.0.0', '4.1.0', '4.0.0', '3.4.0', '3.3.0', '3.2.0', '3.1.0', '3.0.0', '1.32.5', '1.3.10', '1.3.8']));
  expect(changelog.split('## 历史公告')[1]).toContain('### 3.3.0 — 主路谷地、弯道贴轨与列车细节');
  expect(changelog.split('## 历史公告')[1]).toContain('### 3.2.0 — 混合地貌、独立主路与弯道站台');
  expect(changelog.split('## 历史公告')[1]).toContain('### 3.1.0 — 铁路 · 站台、沿线车场与伴行公路');
  expect(changelog.split('## 历史公告')[1]).toContain('### 3.0.0 — 铁路 · 高架、侧线与行车声音');
  expect(changelog.split('## 历史公告')[1]).toContain('### 4.0.0 — 自定义高速互通、连续护栏与站台改进');
  expect(new Set(versions).size).toBe(versions.length);
});

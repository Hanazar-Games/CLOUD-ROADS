import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { version } from '../package.json';

test('package, lockfile and release history use consistent application versions', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  expect(lock.version).toBe(version); expect(lock.packages[''].version).toBe(version);
  const notes = readFileSync(new URL('../src/ui/ReleaseNotes.ts', import.meta.url), 'utf8');
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  expect(changelog).toContain(`## 当前版本：${version}`);
  expect(notes).not.toMatch(/\b0\.[123]\.\d+/);
  expect(changelog).not.toMatch(/\b0\.[123]\.\d+/);
  const versions = [...notes.matchAll(/version: '(\d+\.\d+\.\d+)'/g)].map(match => match[1]);
  expect(versions).toContain('1.3.10'); expect(versions).toContain('1.3.8');
  expect(new Set(versions).size).toBe(versions.length);
});

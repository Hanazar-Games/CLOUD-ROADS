import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { audioChannels } from '../src/audio/AudioSystem';
import { graphicsControls, graphicsLabel } from '../src/game/GraphicsSettings';
import { catalog } from '../src/i18n/Localization';
import { parameterExplanation } from '../src/ui/SettingsHelp';

const html = readFileSync('index.html', 'utf8');
const sliders = [...html.matchAll(/<input\b[^>]*type="range"[^>]*>/g)].map(([tag]) => {
  const attr = (name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
  return { id: attr('id')!, defaultValue: attr('value') ?? '', min: attr('min'), max: attr('max'),
    step: attr('step'), dataset: { help: attr('data-help') } };
});

it('explains each graphics control using the displayed default rather than its slider index', () => {
  for (const id of [...graphicsControls, 'frame-limit']) {
    const slider = sliders.find(input => input.id === id)!;
    const text = parameterExplanation(slider);
    expect(text.split('默认')[0].length, id).toBeGreaterThan(15);
    expect(text, id).toContain(graphicsLabel(id, Number(slider.defaultValue)));
  }
});

it('describes the dependencies and costs of the new reflection, film and particle controls', () => {
  const help = (id: string) => parameterExplanation(sliders.find(slider => slider.id === id)!);
  expect(help('water-reflections')).toContain('额外');
  expect(help('reflection-interval')).toContain('倒影');
  expect(help('grade-strength')).toContain('自然原色');
  expect(help('weather-particles')).toContain('湿');
  expect(help('motion-blur')).toContain('镜头');
});

it('explains railway controls with dynamic bounds without printing an empty default', () => {
  for (const id of ['rail-radius-slider', 'rail-grade-slider', 'rail-downhillGrade-slider']) {
    const text = parameterExplanation(sliders.find(slider => slider.id === id)!);
    expect(text, id).toMatch(/正线/);
    expect(text).not.toMatch(/undefined|NaN|默认 。/);
  }
});

it('provides translations for the full text of every built-in parameter guide', () => {
  const ids = [...sliders.map(slider => slider.id), ...audioChannels.map(([name]) => name + '-volume')];
  const missing = ids.filter(id => {
    const body = parameterExplanation({ id, defaultValue: '', dataset: {} });
    return body && !catalog.has(body);
  });
  expect(missing).toEqual([]);
});

it('includes an explanation for every slider and every generated audio channel', () => {
  const audio = audioChannels.map(([name]) => ({ id: name + '-volume', dataset: { help: undefined }, defaultValue: '100' }));
  const missing = [...sliders, ...audio].filter(s => {
    const text = parameterExplanation(s);
    return !text || text.startsWith('默认') || (s.dataset.help && !text.startsWith(s.dataset.help));
  });
  expect(missing.map(s => s.id)).toEqual([]);
});

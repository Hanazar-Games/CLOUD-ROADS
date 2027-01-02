import { expect, test, vi } from 'vitest';
import { CanvasTexture, MeshBasicMaterial } from 'three';
import { DEFAULT_METRO_SETTINGS, DEFAULT_RAIL_GEOMETRY } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { MetroAutopilot } from '../src/metro/MetroAutopilot';
import { updateCabDisplay, type CabDisplay } from '../src/metro/MetroCabDisplay';

test.each([.25, 65, 130, 160])('cab speed arc meets the limit marker when travelling at %s km/h', limit => {
  const arc = vi.fn<(...values: number[]) => void>(), moveTo = vi.fn<(x: number, y: number) => void>();
  const context = { arc, moveTo, fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), stroke: vi.fn(), lineTo: vi.fn() };
  const display: CabDisplay = {
    kind: 'speed', style: 'standard', context: context as unknown as CanvasRenderingContext2D, key: '',
    texture: new CanvasTexture({} as HTMLCanvasElement), material: new MeshBasicMaterial(),
  };
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, speed: limit } });
  const train = new MetroPhysics(line);
  train.speed = limit / 3.6;
  updateCabDisplay(display, train);
  expect(context.fillText.mock.calls.some(([text]) => text === String(limit))).toBe(true);
  const angle = arc.mock.calls[1][4], [x, y] = moveTo.mock.calls[0];
  expect(Math.cos(angle) * (y - 111) - Math.sin(angle) * (x - 100)).toBeCloseTo(0, 6);
  expect(Math.cos(angle) * (x - 100) + Math.sin(angle) * (y - 111)).toBeGreaterThan(0);
  display.texture.dispose(); display.material.dispose();
});

test('the cab follows platform changes and shows the stopping station after a bypass', () => {
  const context = { fillRect: vi.fn(), fillText: vi.fn() };
  const display: CabDisplay = { kind: 'controls', style: 'standard', context: context as unknown as CanvasRenderingContext2D, key: '',
    texture: new CanvasTexture({} as HTMLCanvasElement), material: new MeshBasicMaterial() };
  const line = new MetroLine(DEFAULT_METRO_SETTINGS.layout), train = new MetroPhysics(line), driver = new MetroAutopilot(train);
  train.resetAt(line.stationX(8) + 30);
  const screen = () => {
    context.fillText.mockClear();
    updateCabDisplay(display, train, driver);
    return context.fillText.mock.calls.map(([text]) => text);
  };
  expect(screen()).toContain('1 号站台');
  expect(driver.selectPlatform(2)).toBe(true);
  expect(screen()).toContain('2 号站台');
  driver.toggleSkip();
  expect(screen()).toContain(line.stationAt(10).name);
  expect(driver.selectPlatform()).toBe(true);
  expect(screen()).toEqual(expect.arrayContaining(['2 号站台', line.stationAt(9).name]));
  display.texture.dispose(); display.material.dispose();
});

test('the 1990 cab draws a mechanical dial and a moving needle', () => {
  const context = { arc: vi.fn(), moveTo: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), stroke: vi.fn(), lineTo: vi.fn() };
  const display: CabDisplay = { kind: 'speed', style: 'vintage', context: context as unknown as CanvasRenderingContext2D, key: '',
    texture: new CanvasTexture({} as HTMLCanvasElement), material: new MeshBasicMaterial() };
  const train = new MetroPhysics(); train.speed = 90 / 3.6;
  updateCabDisplay(display, train);
  expect(context.fillText.mock.calls.some(([text]) => text === 'MECHANICAL · 1990')).toBe(true);
  expect(context.moveTo.mock.calls.some(([x, y]) => x === 100 && y === 111)).toBe(true);
  const key = display.key; train.speed = 30 / 3.6; updateCabDisplay(display, train);
  expect(display.key).not.toBe(key);
  display.texture.dispose(); display.material.dispose();
});

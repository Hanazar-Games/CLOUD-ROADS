import { expect, test, vi } from 'vitest';
import { CanvasTexture, MeshBasicMaterial } from 'three';
import { DEFAULT_RAIL_GEOMETRY } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroPhysics } from '../src/metro/MetroPhysics';
import { updateCabDisplay, type CabDisplay } from '../src/metro/MetroCabDisplay';

test.each([65, 130, 160])('cab speed arc meets the limit marker when travelling at %i km/h', limit => {
  const arc = vi.fn<(...values: number[]) => void>(), moveTo = vi.fn<(x: number, y: number) => void>();
  const context = { arc, moveTo, fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), stroke: vi.fn(), lineTo: vi.fn() };
  const display: CabDisplay = {
    kind: 'speed', context: context as unknown as CanvasRenderingContext2D, key: '',
    texture: new CanvasTexture({} as HTMLCanvasElement), material: new MeshBasicMaterial(),
  };
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: { ...DEFAULT_RAIL_GEOMETRY, speed: limit } });
  const train = new MetroPhysics(line);
  train.speed = limit / 3.6;
  updateCabDisplay(display, train);
  const angle = arc.mock.calls[1][4], [x, y] = moveTo.mock.calls[0];
  expect(Math.cos(angle) * (y - 111) - Math.sin(angle) * (x - 100)).toBeCloseTo(0, 6);
  expect(Math.cos(angle) * (x - 100) + Math.sin(angle) * (y - 111)).toBeGreaterThan(0);
  display.texture.dispose(); display.material.dispose();
});

import { expect, it } from 'vitest';
import { AdaptiveResolution } from '../src/game/AdaptiveResolution';

function sequence() {
  const scale = new AdaptiveResolution();
  let time = 0;
  const run = (fps: number, seconds: number) => {
    let changes = 0;
    for (let i = 0; i < fps * seconds; i++) {
      time += 1000 / fps;
      if (scale.frame(time)) changes++;
    }
    return changes;
  };
  return { scale, run };
}

it('leaves manual and capped frame rates alone', () => {
  const { scale, run } = sequence();
  expect(run(15, 8)).toBe(0);
  scale.configure(60, 70, 30);
  expect(run(30, 12)).toBe(0);
  expect(scale.factor).toBe(1);
  scale.configure(60, 100, 0);
  expect(run(20, 10)).toBe(0);
});

it('ignores a transient stall, visibility gaps and separated slow bursts', () => {
  const { scale, run } = sequence();
  scale.configure(60, 65, 0);
  run(60, 3);
  run(20, .5);
  scale.suspend();
  run(20, .5);
  run(60, 3);
  run(1, 1);
  run(60, 5);
  expect(scale.factor).toBe(1);
});

it('distinguishes sustained overload below two FPS from a single interrupted frame', () => {
  const { scale, run } = sequence();
  scale.configure(60, 70, 0);
  run(60, 2);
  run(1, 1);
  run(60, 4);
  expect(scale.factor).toBe(1);
  run(1, 12);
  expect(scale.factor).toBe(.7);
});

it('backs off in bounded steps, recovers gradually and resets on disable', () => {
  const { scale, run } = sequence();
  scale.configure(60, 65, 0);
  expect(run(30, 3)).toBe(1);
  expect(scale.factor).toBeCloseTo(.9);
  expect(run(25, 16)).toBe(3);
  expect(scale.factor).toBe(.65);
  expect(run(53, 12)).toBe(0);
  expect(run(60, 8)).toBe(1);
  expect(scale.factor).toBeCloseTo(.7);
  run(60, 50);
  expect(scale.factor).toBe(1);
  run(25, 8);
  expect(scale.factor).toBeLessThan(1);
  expect(scale.configure(0, 65, 0)).toBe(true);
  expect(scale.factor).toBe(1);
});

it('holds the current ratio for unrelated changes and raises it to a new minimum immediately', () => {
  const { scale, run } = sequence();
  scale.configure(45, 50, 60);
  run(24, 10);
  expect(scale.factor).toBeLessThan(.8);
  const old = scale.factor;
  expect(scale.configure(45, 50, 60)).toBe(false);
  expect(scale.factor).toBe(old);
  expect(scale.configure(45, 85, 60)).toBe(true);
  expect(scale.factor).toBe(.85);
  expect(run(45, 3)).toBe(0);
});

import { expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { RoadSegment } from '../src/road/RoadSegment';
import { RoadSigns } from '../src/road/RoadSigns';
import { createSignAtlas, SIGN_TILE_WIDTH, SIGN_TILE_HEIGHT, SIGN_GUTTER, signLabels } from '../src/road/SignAtlas';

it('matches bilingual ramp previews to their exit boards and enlarges the distance', async () => {
  const panels: { text: string; size: number }[][] = [[]], data = new Uint8Array(SIGN_TILE_WIDTH * SIGN_TILE_HEIGHT * 4);
  const ctx = {
    font: '', fillRect() {}, beginPath() {}, roundRect() {}, stroke() {},
    fillText(text: string) { panels.at(-1)!.push({ text, size: Number(this.font.match(/(\d+)px/)?.[1]) }); },
    getImageData() { data.fill(panels.length); panels.push([]); return { data }; },
  };
  vi.resetModules();
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  try {
    const { createSignAtlas } = await import('../src/road/SignAtlas');
    const atlas = createSignAtlas(), { width, data } = atlas.image;
    const panel = (tile: number) => panels[data![(Math.floor(tile / 4) * SIGN_TILE_HEIGHT * width + tile % 4 * SIGN_TILE_WIDTH) * 4] - 1];
    for (const [head, advance, cn, en, distance] of [
      [45, 51, '右转 ↗', 'RIGHT TURN', '200 m'], [44, 50, '左转 ↖', 'LEFT TURN', '200 m'],
      [46, 52, '掉头 ↗', 'U-TURN', '200 m'], [11, 31, '出口 ↗', 'EXIT', '500 m'], [11, 32, '出口 ↗', 'EXIT', '200 m'],
    ] as const) {
      expect(panel(head)?.map(line => line.text)).toEqual([cn, en]);
      expect(panel(advance)?.map(line => line.text)).toEqual([cn, en, distance]);
      expect(panel(advance)[2].size).toBeGreaterThan(panel(advance)[1].size);
    }
    atlas.dispose();
  } finally { vi.unstubAllGlobals(); }
});

it('draws smooth high-resolution labels inside padded tiles and reuses immutable pixels', () => {
  const atlas = createSignAtlas(), again = createSignAtlas(), { data, width } = atlas.image;
  expect(Math.max(width, atlas.image.height)).toBeLessThanOrEqual(4096);
  expect(width).toBe(2048); expect(atlas.anisotropy).toBe(8); expect(again.image.data).toBe(data);
  for (const [tile] of signLabels.entries()) {
    const tx = tile % 4 * SIGN_TILE_WIDTH, ty = Math.floor(tile / 4) * SIGN_TILE_HEIGHT;
    const read = (x: number, y: number) => data![((ty + y) * width + tx + x) * 4];
    const background = read(0, 0), shades = new Set<number>();
    if (tile < signLabels.indexOf('↓')) {
      const i = (ty * width + tx) * 4;
      expect(data![i + 2]).toBeGreaterThan(data![i + 1] + 60);
    }
    for (let y = 0; y < SIGN_TILE_HEIGHT; y++) {
      expect(read(0, y)).toBe(background); expect(read(SIGN_GUTTER - 1, y)).toBe(background);
      for (let x = SIGN_GUTTER + 25; x < SIGN_TILE_WIDTH - SIGN_GUTTER - 25; x++) shades.add(read(x, y));
    }
    expect(shades.size).toBeGreaterThan(8);
  }
  atlas.dispose(); again.dispose();
});

it('prints both negative pass elevations with a non-emissive minus sign', () => {
  const start = new RoadGenerator('CHECK-21', { sample: () => 0 }).start;
  const pass = new RoadSegment(start, 0, 0).sample(0);
  pass.position.y = -.728;
  const signs = new RoadSigns(new Scene());
  signs.update([pass], [], [], 1, 0, 0, [pass]);
  const tiles = signs.boards.geometry.getAttribute('signTile');
  const labels = Array.from({ length: signs.boards.count }, (_, i) => signLabels[tiles.getX(i)]);
  expect(labels).toEqual(['-', '1', 'PASS', '-', '1', 'PASS']);
  expect(signLabels.indexOf('-')).toBeLessThan(signLabels.indexOf('↓'));
  signs.dispose();
});

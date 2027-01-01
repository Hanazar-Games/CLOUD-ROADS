import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import { drawSignLetter } from './SignFont';

const blue = [7, 81, 174];
export const SIGN_BLUE = 'rgb(' + blue.join(',') + ')';

export const signLabels = ['SERVICE\n500 M', 'SERVICE\nEXIT', 'P', 'FUEL', 'WC', 'TUNNEL', '40', '80', 'KM', '<', '>', 'EXIT >', ...'0123456789', 'PASS', 'REST', 'STEEP', 'SLOW', '20', '-', 'ROUTE >', 'FORK', 'MAIN', 'EXIT >\n500 M', 'EXIT >\n200 M', 'CARS', 'BUS', 'TRUCK', 'SEMI', 'BIKE', 'MALL', 'CAFE', 'MARKET', 'WC\nMEN', 'WC\nWOMEN', 'WC\nACCESS', 'LEFT >', 'RIGHT >', 'RETURN >', 'JUNCTION\n500 M', 'EV', 'INFO', 'LEFT >\n200 M', 'RIGHT >\n200 M', 'RETURN >\n200 M'];
signLabels.push('KEEP\nDISTANCE', 'KEEP\nRIGHT', 'CROSSWIND', 'RETURN\nOVERPASS', 'RETURN\nUNDERPASS', 'TWO WAY\n20');
signLabels.push('.', '≥', '测速监控', '↓', 'X');
const highwaySigns: Record<string, [string, string]> = {
  '测速监控': ['测速监控', 'SPEED CHECK'],
  'KEEP\nDISTANCE': ['保持车距', 'KEEP DISTANCE'], 'KEEP\nRIGHT': ['靠右行驶', 'KEEP RIGHT'],
  CROSSWIND: ['注意横风', 'CROSSWIND'], 'SERVICE\n500 M': ['服务区', 'SERVICE AREA  500 m'],
  'SERVICE\nEXIT': ['服务区 ↗', 'SERVICE AREA'], 'JUNCTION\n500 M': ['前方互通', 'INTERCHANGE  500 m'],
  'RIGHT >': ['右转 ↗', 'RIGHT TURN'], 'LEFT >': ['左转 ↖', 'LEFT TURN'],
  'RETURN >': ['掉头 ↗', 'U-TURN'], 'FORK': ['↑ 返程　前行 ↗', 'RETURN     ONWARD'],
  MAIN: ['主线 ↑', 'THROUGH'], 'EXIT >': ['出口 ↗', 'EXIT'],
  PASS: ['山口海拔', 'ELEVATION · m'], 'ROUTE >': ['前方道路 ↗', 'ROUTE'],
  STEEP: ['连续陡坡', 'STEEP GRADE'], SLOW: ['减速慢行', 'SLOW'],
  'RETURN\nOVERPASS': ['返程天桥', 'RETURN OVERPASS'], 'RETURN\nUNDERPASS': ['返程地道', 'RETURN UNDERPASS'],
  'TWO WAY\n20': ['双向通行', '20 km/h'], TUNNEL: ['隧 道', 'TUNNEL'],
  CARS: ['小客车', 'CARS'], BUS: ['大客车', 'BUS'], TRUCK: ['货车', 'TRUCK'], SEMI: ['半挂车', 'SEMI'],
  BIKE: ['自行车', 'BICYCLE'], EV: ['充电站', 'EV CHARGING'], FUEL: ['加油站', 'FUEL'], REST: ['休息区', 'REST AREA'],
  MALL: ['综合服务楼', 'SERVICE CENTER'], CAFE: ['咖啡厅', 'CAFE'], MARKET: ['便利店', 'MARKET'],
  WC: ['卫生间', 'WC'], 'WC\nMEN': ['男卫生间', 'MEN'], 'WC\nWOMEN': ['女卫生间', 'WOMEN'],
  'WC\nACCESS': ['无障碍卫生间', 'ACCESSIBLE WC'], INFO: ['咨询台', 'INFORMATION'],
};
export const SIGN_ROWS = Math.ceil(signLabels.length / 4);
export const SIGN_TILE_WIDTH = 512, SIGN_TILE_HEIGHT = 256, SIGN_GUTTER = 16;
let pixels: Uint8Array | undefined;

export function createSignAtlas(): DataTexture {
  const width = SIGN_TILE_WIDTH * 4, height = SIGN_ROWS * SIGN_TILE_HEIGHT;
  if (!pixels) {
    const data = pixels = new Uint8Array(width * height * 4);
    const canvas = typeof document === 'undefined' ? undefined : document.createElement('canvas');
    if (canvas) { canvas.width = SIGN_TILE_WIDTH; canvas.height = SIGN_TILE_HEIGHT; }
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    signLabels.forEach((label, tile) => {
      const tx = tile % 4 * SIGN_TILE_WIDTH, ty = Math.floor(tile / 4) * SIGN_TILE_HEIGHT;
      const signal = label === '↓' || label === 'X';
      const background = signal ? [12, 20, 25] : blue;
      const ink = signal ? label === 'X' ? [255, 60, 54] : [64, 255, 139] : [248, 250, 255];
      const border = signal ? [75, 88, 91] : ink;
      const pixel = (x: number, y: number, color: number[]) => {
        if (x < 0 || x >= SIGN_TILE_WIDTH || y < 0 || y >= SIGN_TILE_HEIGHT) return;
        const i = ((ty + SIGN_TILE_HEIGHT - 1 - y) * width + tx + x) * 4;
        data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = 255;
      };
      for (let y = 0; y < SIGN_TILE_HEIGHT; y++) for (let x = 0; x < SIGN_TILE_WIDTH; x++) {
        const edge = Math.min(x, SIGN_TILE_WIDTH - 1 - x, y, SIGN_TILE_HEIGHT - 1 - y);
        pixel(x, y, edge >= SIGN_GUTTER + 3 && edge < SIGN_GUTTER + 8 ? border : background);
      }
      const advance = label.match(/^(.+ >)\n(\d+) M$/);
      const bilingual = highwaySigns[advance?.[1] ?? label];
      if (bilingual && ctx) {
        ctx.fillStyle = SIGN_BLUE; ctx.fillRect(0, 0, SIGN_TILE_WIDTH, SIGN_TILE_HEIGHT);
        ctx.strokeStyle = ctx.fillStyle = '#f7fff8'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.roundRect(24, 24, 464, 208, 16); ctx.stroke();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold 76px "PingFang SC", "Microsoft YaHei", sans-serif';
        const narrow = ['TUNNEL', 'FUEL', 'REST'].includes(label);
        ctx.fillText(bilingual[0], 256, narrow ? 125 : 100, narrow ? 204 : 416);
        ctx.font = 'bold 35px sans-serif';
        if (advance) {
          ctx.fillText(bilingual[1], 161, 181, 225);
          ctx.font = 'bold 56px sans-serif';
          ctx.fillText(`${advance[2]} m`, 374, 181, 175);
        } else if (!narrow) ctx.fillText(bilingual[1], 256, 181, 418);
        const rgba = ctx.getImageData(0, 0, SIGN_TILE_WIDTH, SIGN_TILE_HEIGHT).data;
        for (let y = 0; y < SIGN_TILE_HEIGHT; y++) {
          const from = y * SIGN_TILE_WIDTH * 4;
          data.set(rgba.subarray(from, from + SIGN_TILE_WIDTH * 4), ((ty + SIGN_TILE_HEIGHT - 1 - y) * width + tx) * 4);
        }
        return;
      }
      const aspect = signal ? 1 : label === '.' || label === '≥' || label === '-' ? 0.43 / 0.52 : tile >= 44 ? 2.5 : tile >= 38 ? 3.2 / 0.9 : tile >= 33 ? 3.8 / 1.1 : tile === 26 ? 1.2 / 1.1 : tile >= 24 ? 2.4 / 1.1 : tile === 22 ? 2.5 / 1.1 : tile === 23 ? 5 / 0.65 : [4 / 2.2, 2, 1, 7, 2 / 0.6, 6 / 0.55, 1.2 / 1.1, 1.2 / 1.1, 1.35 / 0.6, 1.6 / 0.85, 1.6 / 0.85, 3][tile] ?? 0.43 / 0.52;
      const lines = (label === '测速监控' ? 'SPEED\nCHECK' : label).split('\n'), sy = Math.min(174 / (lines.length * 10), 440 * aspect / (Math.max(...lines.map(line => line.length)) * 13));
      const sx = sy * 2 / aspect;
      lines.forEach((line, row) => {
        const x = (SIGN_TILE_WIDTH - (line.length * 6.7 - 1.7) * sx) / 2;
        const y = (SIGN_TILE_HEIGHT - ((lines.length - 1) * 10 + 7) * sy) / 2 + row * 10 * sy;
        [...line].forEach((letter, column) => drawSignLetter(letter, x + column * 6.7 * sx, y, sx, sy, (px, py, alpha) =>
          pixel(px, py, ink.map((channel, i) => Math.round(background[i] + (channel - background[i]) * alpha)))));
      });
    });
  }
  const texture = new DataTexture(pixels, width, height);
  texture.colorSpace = SRGBColorSpace; texture.magFilter = LinearFilter; texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8; texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

import { CanvasTexture, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Matrix4 } from 'three';
import type { BridgeSpan } from '../bridge/BridgeDetector';
import type { ServiceArea } from '../service/ServicePlanner';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import { rampApproach } from './HighwayInterchange';
import type { Junction } from './RoadNetwork';
import { LAMP_SPACING } from './RoadProtection';
import type { RoadSample } from './RoadSegment';

export interface Board { sample: RoadSample; side: number; label: string; km: string }

export function destinationBoards(samples: readonly RoadSample[], services: readonly ServiceArea[], tunnels: readonly TunnelSpan[],
  bridges: readonly BridgeSpan[], junctions: readonly Junction[], oneWay: boolean, occupied?: (sample: RoadSample, side: number) => boolean) {
  const routes = new Map<string, RoadSample[]>(), boards: Board[] = [];
  for (const sample of samples) {
    const id = sample.routeId ?? 'root';
    if (!routes.has(id)) routes.set(id, []);
    routes.get(id)!.push(sample);
  }
  const preview = (route: string, side: number, target: number, label: string, exit = false) => {
    const road = routes.get(route);
    if (!road || oneWay && side !== (route === 'back' ? -1 : 1)) return;
    for (const ahead of exit ? [100, 300, 1000, 2000] : [500, 1500]) {
      const at = target - side * ahead;
      if (at < road[0].distance || at > road.at(-1)!.distance) continue;
      let a = 0, b = road.length - 1;
      while (a < b) {
        const mid = (a + b) >>> 1;
        if (road[mid].distance < at) a = mid + 1;
        else b = mid;
      }
      for (let i = a; i < road.length && road[i].distance < at + 95; i++) {
        const sample = road[i], d = sample.distance;
        if (Math.abs(d % LAMP_SPACING - LAMP_SPACING / 2) > 2 || occupied?.(sample, side)
          || (target - d) * side < 50 || sample.opening !== undefined || Math.abs(sample.curvature) > .005
          || tunnels.some(t => t.start.routeId === sample.routeId && d >= t.start.distance - 24 && d <= t.end.distance + 24)
          || services.some(s => s.sample.routeId === sample.routeId && (s.accessWindows
            ? s.accessWindows.some(w => w.side === side && d >= w.start - 14 && d <= w.end + 14)
            : d >= s.start && d <= s.end))
          || boards.some(p => p.sample.routeId === sample.routeId && p.side === side && Math.abs(p.sample.distance - d) < 70)) continue;
        boards.push({ sample, side, label, km: (Math.abs(target - d) / 1000).toFixed(1) });
        break;
      }
    }
  };
  for (const side of [1, -1]) {
    for (const site of services) {
      const route = site.sample.routeId ?? 'root';
      if (site.stationName || site.id === -2) {
        const windows = site.accessWindows?.length ? site.accessWindows : services.find(s => s.sample === site.sample && s.accessWindows?.length)?.accessWindows;
        const entries = windows?.filter(w => w.side === side) ?? [];
        if (!entries.length) continue;
        const target = side > 0 ? Math.min(...entries.map(w => w.start)) : Math.max(...entries.map(w => w.end));
        preview(route, side, target, site.stationName ? site.stationName + '站出口' : '停车场出口', true);
      } else if (site.id >= 0 && site.ground.pads.some(p => p.side === side)) {
        preview(route, side, site.sample.distance - side * (site.mergeEnd ?? 220), '服务区入口', true);
      }
    }
    for (const j of junctions) for (const ramp of j.interchange?.ramps ?? []) {
      const approach = rampApproach(j, ramp);
      if (side === approach.side) preview(approach.route, side, approach.distance, ramp.turn === 'left' ? '互通左转' : '互通右转', true);
    }
    for (const span of [...bridges, ...tunnels]) {
      if (side > 0 ? span.openStart : span.openEnd) continue;
      const p = side > 0 ? span.start : span.end;
      const landmark = span.samples.some(s => s.structure?.landmark);
      if (!landmark && span.end.distance - span.start.distance < 180) continue;
      preview(p.routeId ?? 'root', side, p.distance, landmark ? '斜拉大桥' : 'depth' in span ? '高架桥' : '隧道入口');
    }
  }
  return boards;
}

const columns = 6, rows = 16, width = 320, height = 112;
const capacity = columns * rows;

export class DestinationBoards extends InstancedMesh<PlaneGeometry, MeshBasicMaterial> {
  private readonly context?: CanvasRenderingContext2D;
  private readonly tiles = new InstancedBufferAttribute(new Float32Array(capacity), 1);
  private readonly labels: string[] = [];

  constructor() {
    super(new PlaneGeometry(), new MeshBasicMaterial(), capacity);
    this.name = 'road-destination-boards';
    this.count = 0;
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = width * columns;
    canvas.height = height * rows;
    this.context = canvas.getContext('2d') ?? undefined;
    const texture = this.material.map = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    this.geometry.setAttribute('destinationTile', this.tiles);
    this.material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float destinationTile;\n' + shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vec2 tile = vec2(mod(destinationTile, ${columns}.0), ${rows - 1}.0 - floor(destinationTile / ${columns}.0));
        vMapUv = (tile + mix(vec2(.012, .035), vec2(.988, .965), uv)) / vec2(${columns}.0, ${rows}.0);
      `);
    };
  }

  place(matrix: Matrix4, board: Board) {
    const index = this.count++;
    this.setMatrixAt(index, matrix);
    const ctx = this.context, key = board.label + board.km;
    if (!ctx || this.labels[index] === key) return;
    this.labels[index] = key;
    this.tiles.setX(index, index);
    this.tiles.needsUpdate = true;
    ctx.save();
    ctx.translate(index % columns * width, Math.floor(index / columns) * height);
    ctx.fillStyle = '#006347';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = ctx.fillStyle = '#f6fffa';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(8, 8, width - 16, height - 16, 9); ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(board.label, 21, 37, 235);
    ctx.font = 'bold 44px sans-serif';
    ctx.fillText(board.label === '互通左转' ? '↖' : /出口|互通|服务区/.test(board.label) ? '↗' : '↑', 259, 52, 40);
    ctx.font = 'bold 31px sans-serif';
    ctx.fillText(board.km + ' km', 22, 79);
    ctx.restore();
    this.material.map!.needsUpdate = true;
  }
}

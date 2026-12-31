import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, MeshStandardMaterial, Vector3, type Object3D } from 'three';
import type { BridgeSpan } from '../bridge/BridgeDetector';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import type { ServiceArea } from '../service/ServicePlanner';
import type { HeightFunction } from '../terrain/HeightFunction';
import type { ChunkManager } from '../world/ChunkManager';
import type { RoadSample } from './RoadSegment';
import type { Board } from './DestinationBoards';
import type { RoadCorridor } from './RoadCorridor';
import type { WorldOptions } from '../world/WorldOptions';
import { hashSeed } from '../world/WorldSeed';
import { roadProfile } from './RoadProfile';
import { crossesLampInterval, hasBridgeScreen } from './RoadProtection';
import { roadFrame } from './RoadFrame';
import { barrierMatrix, screenFrameGeometry } from './RoadHardwareGeometry';

type Point = { x: number; y: number; z: number };
type Support = Point & { mesh: InstancedMesh; index: number; top: number; footing: boolean; base: number };
const padWidth = 1.3, corners = [-padWidth / 2, padWidth / 2], embed = .35;

export class RoadsideScenery {
  readonly hardware = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ roughness: 0.65, metalness: 0.25 }), 24576);
  readonly trunks = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ roughness: 1 }), 8192);
  readonly foliage = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ roughness: 1, flatShading: true }), 8192);
  readonly screens = new InstancedMesh(screenFrameGeometry(), new MeshStandardMaterial({ vertexColors: true, roughness: .46, metalness: .32 }), 16384);
  readonly screenGlass = new InstancedMesh(new BoxGeometry(.32, .78, 1).translate(0, .08, 0),
    new MeshStandardMaterial({ color: 0x84b9c9, roughness: .22, metalness: .12, transparent: true, opacity: .28, depthWrite: false }), 0);
  readonly wires = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: 0x343f43 }));
  private readonly batches = [this.hardware, this.trunks, this.foliage, this.screens, this.screenGlass];
  private readonly matrix = new Matrix4();
  private readonly color = new Color();
  private readonly profile;
  private version = -1;
  private readonly supports: Support[] = [];
  private surfaceRevision = -1;
  private x = 0; private z = 0;

  constructor(scene: Object3D, private readonly seed: string, private readonly options: Readonly<WorldOptions>,
    private readonly terrainMesh?: Pick<ChunkManager, 'surfaceRevision' | 'renderedHeight'>) {
    this.profile = roadProfile(options);
    for (const mesh of this.batches) { mesh.count = 0; mesh.castShadow = mesh.receiveShadow = true; }
    this.screenGlass.castShadow = false;
    this.screenGlass.instanceMatrix = this.screens.instanceMatrix;
    for (const mesh of [...this.batches, this.wires]) { mesh.visible = false; scene.add(mesh); }
  }

  update(samples: readonly RoadSample[], bridges: readonly BridgeSpan[], tunnels: readonly TunnelSpan[], services: readonly ServiceArea[],
    corridor: RoadCorridor, terrain: Pick<HeightFunction, 'surface' | 'water'>, version: number, originX: number, originZ: number,
    visible: boolean, vegetation = true, signs: readonly Board[] = []): void {
    if (version !== this.version) {
      this.version = version; this.x = samples[0]?.position.x ?? 0; this.z = samples[0]?.position.z ?? 0;
      for (const mesh of this.batches) mesh.count = 0;
      this.supports.length = 0;
      this.surfaceRevision = -1;
      const land = (x: number, z: number) => {
        const shore = terrain.water?.distance(x, z, corridor);
        return shore !== undefined && shore < 1 ? NaN : terrain.surface(x, z, corridor, shore);
      };
      const wireData: number[] = [], last = new Map<number, { sample: RoadSample; point: Point; high: boolean }>();
      for (let i = 1; i < samples.length; i++) {
        const s = samples[i], previous = samples[i - 1], d = s.distance;
        const tunnel = tunnels.some(b => b.start.routeId === s.routeId && d >= b.start.distance - 12 && d <= b.end.distance + 12);
        const access = s.opening !== undefined || services.some(site => site.sample.routeId === s.routeId && d >= Math.min(site.start, site.sample.distance - (site.mergeEnd ?? 0)) - 20 && d <= Math.max(site.end, site.sample.distance + (site.mergeEnd ?? 0)) + 20);
        if (s.routeId !== previous.routeId || tunnel || access) { last.clear(); continue; }
        const bridge = bridges.some(b => b.start.routeId === s.routeId && previous.distance >= b.start.distance && d <= b.end.distance);
        const cos = Math.cos(s.heading), sin = Math.sin(s.heading), width = this.profile.outerHalfWidth;
        if (bridge && hasBridgeScreen(this.seed, s, this.options)) {
          for (const side of [-1, 1]) {
            if (previous.opening === 0 || previous.opening === side) continue;
            // Seat the panel below the lower rail cap, including where bank changes between samples.
            const offset = side * (width + .25);
            barrierMatrix(this.matrix, previous, s, offset, 2.64, .16, 2.6, this.x, this.z);
            this.instance(this.screens, 0xffffff);
            if (Math.floor(d / 6) !== Math.floor(previous.distance / 6))
              this.screenPost(s, offset, crossesLampInterval(previous, s) ? -.5 : 0);
          }
        }
        if (bridge || this.options.roadType === 'mountain') { last.clear(); continue; }
        const ground = (offset: number): Point | undefined => {
          const x = s.position.x + cos * offset, z = s.position.z + sin * offset;
          if (corridor.serviceCover(x, z) || corridor.tunnelCover(x, z) || corridor.distance(x, z, width + 5) < width + 4) return;
          const y = land(x, z);
          return Math.abs(y - s.position.y) < 22 ? { x, y, z } : undefined;
        };
        if (Math.floor(d / 32) !== Math.floor(previous.distance / 32)) for (const side of [-1, 1]) {
          if (signs.some(b => b.side === side && b.sample.routeId === s.routeId && Math.abs(b.sample.distance - d) < 16)) continue;
          if ((hashSeed(`${this.seed}:avenue-density:${s.routeId}:${Math.floor(d / 32)}:${side}`) % 1000) / 1000 >= Math.min(1, this.options.vegetationDensity)) continue;
          const p = ground(side * (width + 8));
          if (!p || Math.abs(p.y - s.position.y) > 7) continue;
          const arid = ['desert', 'dunes', 'badlands'].includes(this.options.terrain), variation = hashSeed(`${this.seed}:tree:${s.routeId}:${Math.floor(d / 32)}`) % 5;
          const height = arid ? 3.8 : 5.5 + variation * 0.3;
          this.post(this.trunks, p, p.y + height, .25, s.heading, 0x75644e);
          this.box(this.foliage, { ...p, y: p.y + height }, arid ? 2.6 : 2.1, arid ? 1.3 : 2.8, 2.1, s.heading, arid ? 0x858d59 : variation % 2 ? 0x56754b : 0x668552);
        }
        const high = hashSeed(`${this.seed}:utility:${s.routeId}:${Math.floor(d / 1536)}`) % 3 === 0;
        const spacing = high ? 192 : 96;
        if (Math.floor(d / spacing) === Math.floor(previous.distance / spacing)) continue;
        const side = 1, p = ground(width + (high ? 27 : 17));
        if (!p) { last.delete(side); continue; }
        const height = high ? 28 : 11, previousPole = last.get(side);
        if (high) {
          const pads = [];
          let low = p.y, highY = p.y;
          for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
            const x = p.x + dx * 2.5, z = p.z + dz * 2.5;
            let y = land(x, z);
            highY = Math.max(highY, y);
            for (const i of corners) for (const j of corners) {
              const floor = land(x + i, z + j);
              highY = Math.max(highY, floor);
              y = Math.min(y, floor);
            }
            low = Math.min(low, y);
            pads.push({ x, y, z, dx, dz });
          }
          if (!Number.isFinite(low) || highY - low > 4) { last.delete(side); continue; }
          p.y = highY + .32;
          for (const { x, y, z, dx, dz } of pads) {
            this.post(this.hardware, { x, y, z }, p.y, padWidth, 0, 0xa5a69b, true);
            this.beam(this.hardware, { x, y: p.y, z }, { x: p.x + dx * 0.8, y: p.y + height, z: p.z + dz * 0.8 }, 0.24, 0.24, 0x87918d);
            for (let level = 0; level < 4; level++) {
              const y = level * 6, extent = 2.5 - y / height * 1.7, next = 2.5 - (y + 6) / height * 1.7;
              this.beam(this.hardware, { x: p.x + dx * extent, y: p.y + y, z: p.z + dz * extent },
                { x: p.x - dx * next, y: p.y + y + 6, z: p.z + dz * next }, 0.1, 0.1, 0x87918d);
              this.beam(this.hardware, { x: p.x + dx * extent, y: p.y + y, z: p.z + dz * extent },
                { x: p.x + dx * next, y: p.y + y + 6, z: p.z - dz * next }, 0.1, 0.1, 0x87918d);
            }
          }
        } else this.post(this.hardware, p, p.y + height, .34, s.heading, 0x8c8c7d);
        this.box(this.hardware, { ...p, y: p.y + height }, high ? 10 : 4.8, 0.24, 0.3, s.heading, 0x697e80);
        for (const offset of [-1, 0, 1]) this.box(this.hardware,
          { x: p.x + cos * offset * (high ? 4.4 : 2), y: p.y + height - 0.35, z: p.z + sin * offset * (high ? 4.4 : 2) }, 0.25, 0.8, 0.25, s.heading, 0xacc2b8);
        if (previousPole && previousPole.high === high && previousPole.sample.routeId === s.routeId && d - previousPole.sample.distance < spacing * 1.4) {
          for (const offset of [-1, 0, 1]) {
            const width = offset * (high ? 4.4 : 2), a = previousPole.point, heading = previousPole.sample.heading;
            const points = Array.from({ length: 9 }, (_, j) => {
              const t = j / 8;
              return { x: a.x + Math.cos(heading) * width + (p.x + cos * width - a.x - Math.cos(heading) * width) * t,
                y: a.y + (p.y - a.y) * t + height - 0.7 - (high ? 4 : 1.5) * 4 * t * (1 - t),
                z: a.z + Math.sin(heading) * width + (p.z + sin * width - a.z - Math.sin(heading) * width) * t };
            });
            const clear = points.every((q, j) => {
              if (q.y <= terrain.surface(q.x, q.z, corridor) + 6) return false;
              if (!j) return true;
              const a = points[j - 1];
              const reach = this.profile.outerHalfWidth + 1 + Math.hypot(q.x - a.x, q.z - a.z) / 2;
              return corridor.distance((q.x + a.x) / 2, (q.z + a.z) / 2, reach) > reach;
            });
            if (clear) for (let j = 1; j < points.length; j++) for (const q of [points[j - 1], points[j]])
              wireData.push(q.x - this.x, q.y, q.z - this.z);
          }
        }
        last.set(side, { sample: s, point: p, high });
      }
      const geometry = new BufferGeometry(); geometry.setAttribute('position', new Float32BufferAttribute(wireData, 3)); geometry.computeBoundingSphere();
      this.wires.geometry.dispose(); this.wires.geometry = geometry;
      for (const mesh of this.batches) this.refresh(mesh, true);
      this.screenGlass.count = this.screens.count;
      this.screenGlass.boundingSphere = this.screens.boundingSphere;
    }
    this.syncTerrain();
    for (const mesh of [...this.batches, this.wires]) { mesh.position.set(this.x - originX, 0, this.z - originZ); mesh.visible = visible; }
    this.trunks.visible = this.foliage.visible = visible && vegetation;
  }

  private post(mesh: InstancedMesh, p: Point, top: number, width: number, heading: number, color: number, footing = false) {
    const base = p.y - embed;
    this.supports.push({ ...p, mesh, index: mesh.count, top, footing, base });
    this.box(mesh, { ...p, y: (base + top) / 2 }, width, top - base, width, heading, color);
  }

  syncTerrain(): void {
    if (!this.terrainMesh || this.surfaceRevision === this.terrainMesh.surfaceRevision) return;
    this.surfaceRevision = this.terrainMesh.surfaceRevision;
    const height = this.terrainMesh.renderedHeight, changed = new Set<InstancedMesh>();
    for (const support of this.supports) {
      const { x, y, z, mesh, index, top, footing } = support;
      let base = Math.min(y, height(x, z) ?? y);
      if (footing) for (const i of corners) for (const j of corners) base = Math.min(base, height(x + i, z + j) ?? y);
      base -= embed;
      if (Math.abs(base - support.base) < .001) continue;
      support.base = base;
      mesh.getMatrixAt(index, this.matrix);
      this.matrix.elements[5] = top - base;
      this.matrix.elements[13] = (base + top) / 2;
      mesh.setMatrixAt(index, this.matrix);
      changed.add(mesh);
    }
    for (const mesh of changed) this.refresh(mesh, false);
  }

  private refresh(mesh: InstancedMesh, colors: boolean) {
    if (!mesh.count) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (colors && mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
  }

  private screenPost(sample: RoadSample, offset: number, along: number): void {
    const { right: r, normal: n } = roadFrame(sample), { tangent: t, position: p } = sample;
    this.matrix.set(r.x * .22, n.x * 2.66, -t.x * .24, p.x + r.x * offset + n.x * 2.67 + t.x * along - this.x,
      r.y * .22, n.y * 2.66, -t.y * .24, p.y + r.y * offset + n.y * 2.67 + t.y * along,
      r.z * .22, n.z * 2.66, -t.z * .24, p.z + r.z * offset + n.z * 2.67 + t.z * along - this.z, 0, 0, 0, 1);
    this.instance(this.hardware, 0x5c737b);
  }

  private box(mesh: InstancedMesh, p: Point, w: number, h: number, l: number, heading: number, color: number): void {
    const c = Math.cos(heading), s = Math.sin(heading);
    this.matrix.set(c * w, 0, -s * l, p.x - this.x, 0, h, 0, p.y, s * w, 0, c * l, p.z - this.z, 0, 0, 0, 1);
    this.instance(mesh, color);
  }

  private beam(mesh: InstancedMesh, a: Point, b: Point, w: number, h: number, color: number): void {
    const z = new Vector3(a.x - b.x, a.y - b.y, a.z - b.z), length = z.length(); z.normalize();
    const x = new Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
    this.matrix.makeBasis(x.multiplyScalar(w), y.multiplyScalar(h), z.multiplyScalar(length + 0.08));
    this.matrix.setPosition((a.x + b.x) / 2 - this.x, (a.y + b.y) / 2, (a.z + b.z) / 2 - this.z);
    this.instance(mesh, color);
  }

  private instance(mesh: InstancedMesh, color: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) throw new Error('Roadside instance capacity exceeded');
    mesh.setMatrixAt(mesh.count, this.matrix); mesh.setColorAt(mesh.count++, this.color.setHex(color));
  }

  dispose(): void {
    for (const mesh of this.batches) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    this.wires.removeFromParent(); this.wires.geometry.dispose(); this.wires.material.dispose();
  }
}

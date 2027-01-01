import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, PointLight, type PerspectiveCamera, type Object3D } from 'three';
import type { BridgeSpan } from '../bridge/BridgeDetector';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import type { TunnelLamp } from '../tunnel/TunnelMesh';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { hashSeed } from '../world/WorldSeed';
import { roadFrame } from './RoadFrame';
import { roadProfile } from './RoadProfile';
import type { RoadSample } from './RoadSegment';
import { MAX_ROAD_SEGMENTS } from './RoadSpine';
import { ROAD_SAMPLES } from './RoadSegment';
import type { ServiceArea } from '../service/ServicePlanner';
import { BARRIER_RANGE, barrierMatrix, guardrailGeometry, guardrailPostGeometry, roadDistanceSquared, type RoadFocus } from './RoadHardwareGeometry';
import { crossesLampInterval, hasRoadBarrier, stationMedianOpen } from './RoadProtection';
import { LampGlow } from './LampGlow';
import { reflectiveMaterial } from '../render/ReflectiveMaterial';

export class RoadFurniture {
  readonly rails = new InstancedMesh(guardrailGeometry(), new MeshStandardMaterial({ color: 0xa5b2b8, metalness: 0.55, roughness: 0.46 }), MAX_ROAD_SEGMENTS * ROAD_SAMPLES * 4);
  readonly posts = new InstancedMesh(guardrailPostGeometry(), this.rails.material, MAX_ROAD_SEGMENTS * ROAD_SAMPLES);
  readonly poles = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x52636b, metalness: 0.6, roughness: 0.4 }), 8192);
  readonly markers = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15 }), 16384);
  readonly reflectors = new InstancedMesh(new BoxGeometry(), reflectiveMaterial(), 32768);
  private readonly markerColor = new Color();
  readonly heads = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0xffe4b8, emissive: 0xffc781 }), 2048);
  readonly localLights = Array.from({ length: 4 }, () => new PointLight(0xffd4a0, 0, 45, 2));
  private readonly nearest = Array.from({ length: this.localLights.length + 1 },
    () => ({ point: undefined as TunnelLamp | undefined, distance: Infinity, intensity: 0, tunnel: false }));
  readonly lampPositions: (TunnelLamp & { sample: RoadSample })[] = [];
  enabled = true;
  readonly glow = new LampGlow();
  private readonly profile;
  private readonly matrix = new Matrix4();
  private version = -1;
  private anchorX = 0;
  private anchorZ = 0;

  constructor(scene: Object3D, private readonly seed: string, private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS) {
    this.profile = roadProfile(options);
    if (options.roadType === 'avenue') {
      this.poles.material.color.setHex(0x33444d);
      this.heads.material.color.setHex(0xe5f5ff); this.heads.material.emissive.setHex(0xc7e4ff);
      this.glow.halos.material.color.setHex(0xd0e9ff); this.glow.pools.material.color.setHex(0xd0e9ff);
      for (const light of this.localLights) light.color.setHex(0xd7ebff);
    }
    this.poles.castShadow = this.heads.castShadow = true;
    this.reflectors.name = 'road-reflectors';
    for (const mesh of [this.rails, this.posts, this.poles, this.heads, this.markers, this.reflectors]) {
      mesh.count = 0; mesh.visible = false; mesh.receiveShadow = true;
      scene.add(mesh);
    }
    scene.add(...this.localLights);
    scene.add(this.glow.halos, this.glow.pools);
  }

  update(samples: readonly RoadSample[], tunnels: readonly TunnelSpan[], bridges: readonly BridgeSpan[], version: number,
    originX: number, originZ: number, nearRoute: boolean, services: readonly ServiceArea[] = [], focus?: RoadFocus): void {
    if (version !== this.version) {
      this.version = version;
      this.anchorX = samples[0]?.position.x ?? 0;
      this.anchorZ = samples[0]?.position.z ?? 0;
      this.rails.count = this.posts.count = this.poles.count = this.heads.count = this.markers.count = this.reflectors.count = 0;
      this.lampPositions.length = 0;
      this.glow.pools.count = 0;
      const highway = this.options.roadType === 'highway', avenue = this.options.roadType === 'avenue';
      let routeServices = services.filter(site => site.sample.routeId === samples[0]?.routeId);
      for (let i = 1; i < samples.length; i++) {
        const sample = samples[i], previous = samples[i - 1], distance = sample.distance;
        if (sample.routeId !== previous.routeId) {
          routeServices = services.filter(site => site.sample.routeId === sample.routeId);
          continue;
        }
        const rangeSquared = roadDistanceSquared(sample, focus);
        const barrier = rangeSquared <= BARRIER_RANGE ** 2, detail = rangeSquared <= 1000 ** 2;
        const lamp = crossesLampInterval(previous, sample);
        if (!barrier && !lamp) continue;
        if (tunnels.some(span => span.start.routeId === sample.routeId && (highway
          ? previous.distance >= span.start.distance && distance <= span.end.distance
          : distance >= span.start.distance - 8 && distance <= span.end.distance + 8))) continue;
        const serviceAccess = routeServices.some(site => distance >= Math.min(site.start, site.sample.distance - (site.mergeEnd ?? 0)) && distance <= Math.max(site.end, site.sample.distance + (site.mergeEnd ?? 0)));
        const onBridge = bridges.some(span => span.start.routeId === sample.routeId && previous.distance >= span.start.distance && distance <= span.end.distance);
        if (detail && !stationMedianOpen(routeServices, sample) && Math.floor(distance / 12) !== Math.floor(previous.distance / 12)) {
          for (const center of this.profile.centers) for (const side of [-1, 1]) {
            this.box(this.reflectors, sample, center + side * (this.profile.halfWidth - 0.18), 0.055, 0.12, 0.025, 0.19);
            this.reflectors.setColorAt(this.reflectors.count - 1, this.markerColor.setHex(this.profile.centers.length > 1 && Math.sign(center) !== side ? 0xffbf46 : 0xf6f5de));
          }
        }
        if (barrier) {
          const protection = { seed: this.seed, options: this.options, bridges, tunnels, services: routeServices };
          const reflector = detail && !serviceAccess && sample.opening === undefined && Math.floor(distance / 16) !== Math.floor(previous.distance / 16);
          for (const side of [-1, 1]) {
            if (detail && !serviceAccess && this.profile.centers.length === 2 && Math.floor(distance / 24) !== Math.floor(previous.distance / 24)) {
              this.box(this.reflectors, sample, side * 1.89, 0.62, 0.045, 0.13, 0.32);
              this.reflectors.setColorAt(this.reflectors.count - 1, this.markerColor.setHex(0xffb02e));
            }
            if (!onBridge && !hasRoadBarrier(protection, sample, side)) continue;
            if (reflector) {
              this.box(this.reflectors, sample, side * (this.profile.outerHalfWidth + 0.18), 0.87, 0.06, 0.13, 0.3);
              this.reflectors.setColorAt(this.reflectors.count - 1, this.markerColor.setHex(side > 0 ? 0xffbf46 : 0xf6f5de));
            }
            if (onBridge) continue;
            const offset = side * (this.profile.outerHalfWidth + 0.3);
            this.rails.setMatrixAt(this.rails.count++, barrierMatrix(this.matrix, previous, sample, offset, .85, .16, .28, this.anchorX, this.anchorZ));
            if (detail && Math.floor(distance / 8) !== Math.floor(previous.distance / 8)) this.box(this.posts, sample, offset, 0.415, 0.16, 1.13, 0.16);
          }
        }
        if (detail && !onBridge && !serviceAccess && sample.opening === undefined && Math.floor(distance / 32) !== Math.floor(previous.distance / 32)) {
          for (const side of [-1, 1]) for (const [height, tall, width, depth, color] of [
            [0.5, 1, 0.18, 0.18, 0xe3e5dc], [0.82, 0.3, 0.2, 0.22, 0x29383b], [0.83, 0.13, 0.12, 0.24, side > 0 ? 0xe7b14d : 0xe6e7df],
          ]) {
            const mesh = height === 0.83 ? this.reflectors : this.markers;
            this.box(mesh, sample, side * (this.profile.outerHalfWidth + 1.1), height, width, tall, depth);
            mesh.setColorAt(mesh.count - 1, this.markerColor.setHex(color));
          }
        }
        if (!lamp || serviceAccess || sample.opening !== undefined) continue;
        const portal = tunnels.some(span => span.start.routeId === sample.routeId &&
          (!span.openStart && distance >= span.start.distance - 180 && distance < span.start.distance
            || !span.openEnd && distance > span.end.distance && distance <= span.end.distance + 180));
        if (!portal && !avenue && !sample.junction && hashSeed(`${this.seed}:${sample.routeId ?? ''}:lighting:${Math.floor(distance / 720)}`) % 4 !== 0) continue;
        for (const side of this.profile.centers.length === 2 || avenue ? [-1, 1] : [1]) {
          const offset = side * (this.profile.outerHalfWidth + (onBridge ? 0.15 : 0.9));
          this.box(this.poles, sample, offset, 4.5, 0.17, 9, 0.17);
          this.box(this.poles, sample, offset - side * 1.3, 8.95, 2.7, 0.15, 0.15);
          if (detail) this.box(this.poles, sample, offset, 0.13, 0.55, 0.26, 0.55);
          if (avenue) {
            this.box(this.poles, sample, offset, 0.7, 0.28, 1.2, 0.28);
            this.box(this.poles, sample, offset - side * 2.4, 8.91, 0.72, 0.16, 1.65);
          }
          this.box(this.heads, sample, offset - side * 2.4, 8.81, avenue ? 0.58 : 0.85, 0.08, 1.4);
          const { right, normal } = roadFrame(sample), p = sample.position, lateral = offset - side * 2.4;
          this.lampPositions.push({ x: p.x + right.x * lateral + normal.x * 8.65,
            y: p.y + right.y * lateral + normal.y * 8.65, z: p.z + right.z * lateral + normal.z * 8.65, sample });
          this.box(this.glow.pools, sample, side * (avenue ? this.profile.width / 4 : this.profile.outerHalfWidth - this.profile.halfWidth), 0.035,
            avenue ? this.profile.halfWidth : this.profile.halfWidth * 2, 1, 32);
        }
      }
      const positions = this.glow.halos.geometry.getAttribute('position');
      for (const [i, lamp] of this.lampPositions.entries()) positions.setXYZ(i, lamp.x - this.anchorX, lamp.y, lamp.z - this.anchorZ);
      positions.needsUpdate = true; this.glow.halos.geometry.setDrawRange(0, this.lampPositions.length);
      this.glow.halos.geometry.computeBoundingSphere();
      for (const mesh of [this.rails, this.posts, this.poles, this.heads, this.markers, this.reflectors, this.glow.pools]) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
        if (mesh.count) mesh.computeBoundingSphere();
      }
    }
    for (const mesh of [this.glow.halos, this.glow.pools]) {
      mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
      mesh.visible = nearRoute && this.enabled && this.heads.count > 0 && mesh.material.opacity > 0;
    }
    for (const mesh of [this.rails, this.posts, this.poles, this.heads, this.markers, this.reflectors]) {
      mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
      mesh.visible = nearRoute && mesh.count > 0 && (mesh === this.rails || mesh === this.posts || mesh === this.markers || mesh === this.reflectors || this.enabled);
    }
  }

  illuminate(camera: PerspectiveCamera, night: number, tunnelLamps: readonly TunnelLamp[], originX: number, originZ: number, serviceLamps: readonly TunnelLamp[] = []): void {
    this.heads.material.emissiveIntensity = night * 3;
    const lit = this.heads.visible && this.enabled && night > 0;
    this.glow.halos.visible = this.glow.pools.visible = lit;
    this.glow.halos.material.opacity = night * 0.85;
    this.glow.pools.material.opacity = night * 0.24;
    const x = camera.position.x + originX, z = camera.position.z + originZ;
    const nearest = this.nearest;
    for (const slot of nearest) { slot.distance = Infinity; slot.point = undefined; }
    const collect = (points: readonly (TunnelLamp & { covered?: boolean })[], intensity: number, tunnel = false) => {
      for (const point of points) {
        const power = point.covered ? 85 : intensity;
        if (!power) continue;
        const distance = (point.x - x) ** 2 + (point.y - camera.position.y) ** 2 + (point.z - z) ** 2;
        let i = nearest.length - 1;
        if (distance > (tunnel ? 22 ** 2 : 100 ** 2) || distance >= nearest[i].distance) continue;
        const slot = nearest[i];
        while (i > 0 && distance < nearest[i - 1].distance) {
          nearest[i] = nearest[i - 1]; i--;
        }
        nearest[i] = slot;
        slot.point = point; slot.distance = distance; slot.intensity = power; slot.tunnel = tunnel;
      }
    };
    if (lit) collect(this.lampPositions, night * 180);
    collect(tunnelLamps, 12, true);
    collect(serviceLamps, night * 160);
    // Fade at the next candidate so exchanging light slots cannot flash the walls.
    const cutoff = Math.min(22 ** 2, nearest[this.localLights.length].distance);
    this.localLights.forEach((light, i) => {
      const { point, distance, intensity, tunnel } = nearest[i];
      if (!point) { light.intensity = 0; return; }
      const fade = tunnel ? Math.min(1, (cutoff - distance) / 96) : 1;
      light.intensity = intensity * fade * fade * (3 - 2 * fade);
      light.position.set(point.x - originX, point.y, point.z - originZ);
    });
  }

  private box(mesh: InstancedMesh, sample: RoadSample, offset: number, height: number, width: number, tall: number, length: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) throw new Error('Road furniture capacity exceeded');
    const { right: r, normal: n } = roadFrame(sample), p = sample.position, t = sample.tangent;
    this.matrix.set(r.x * width, n.x * tall, -t.x * length, p.x - this.anchorX + r.x * offset + n.x * height,
      r.y * width, n.y * tall, -t.y * length, p.y + r.y * offset + n.y * height,
      r.z * width, n.z * tall, -t.z * length, p.z - this.anchorZ + r.z * offset + n.z * height, 0, 0, 0, 1);
    mesh.setMatrixAt(mesh.count++, this.matrix);
  }

  dispose(): void {
    this.glow.dispose();
    for (const mesh of [this.rails, this.posts, this.poles, this.heads, this.markers, this.reflectors]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    for (const mesh of [this.rails, this.poles, this.heads, this.markers, this.reflectors]) mesh.material.dispose();
    for (const light of this.localLights) { light.removeFromParent(); light.dispose(); }
  }
}

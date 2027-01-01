import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector4, type Object3D } from 'three';
import { BARRIER_RANGE, barrierGeometry, barrierMatrix, roadDistanceSquared, type RoadFocus } from './RoadHardwareGeometry';
import { interchangeExposure, type HighwayInterchange } from './HighwayInterchange';
import { createRoadMaterial } from './RoadMaterial';
import { MAX_ROAD_SEGMENTS, type RoadSpine } from './RoadSpine';
import { stationMedianOpen } from './RoadProtection';
import { roadFrame } from './RoadFrame';
import { ROAD_SAMPLES } from './RoadSegment';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { roadProfile } from './RoadProfile';
import type { ServiceArea } from '../service/ServicePlanner';
import { tunnelLighting } from '../tunnel/TunnelLayout';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import type { SeasonState } from '../season/SeasonState';
import { seasonMaterial } from '../season/SeasonMaterial';
import type { PavementTextures } from './PavementTextures';

export class RoadMesh {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  readonly barriers: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly profile;
  private readonly matrix = new Matrix4();
  private version = -1;
  private anchorX = 0;
  private anchorZ = 0;
  private readonly access = Array.from({ length: 4 }, () => new Vector4(-1, -1, -1, -1));
  private readonly parkingAccess = Array.from({ length: 4 }, () => new Vector4(-1, -1, 0, 0));
  private readonly direction = { value: 1 };

  constructor(scene: Object3D, options: Readonly<WorldOptions> = DEFAULT_OPTIONS, capacity = MAX_ROAD_SEGMENTS, textures?: PavementTextures) {
    this.profile = roadProfile(options);
    this.barriers = new InstancedMesh(barrierGeometry(), new MeshStandardMaterial({ color: 0xbfc2c1, roughness: 0.94, vertexColors: true }),
      options.roadType === 'highway' ? capacity * ROAD_SAMPLES * 2 : 1);
    this.mesh = new Mesh(new BufferGeometry(), createRoadMaterial(options, this.access, this.direction, this.parkingAccess, textures));
    const strips = this.profile.centers.length, stride = strips * 2;
    const rows = capacity * ROAD_SAMPLES + 1;
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['seasonExposure', 1], ['tunnelLight', 1], ['roadAccess', 2]] as const) {
      this.mesh.geometry.setAttribute(name, new BufferAttribute(new Float32Array(rows * stride * size), size).setUsage(DynamicDrawUsage));
    }
    const bands = stride - 1, indices = new Uint16Array((rows - 1) * bands * 6);
    for (let i = 0; i < rows - 1; i++) for (let strip = 0; strip < bands; strip++) {
      const a = i * stride + strip, b = a + stride;
      indices.set([a, a + 1, b, a + 1, b + 1, b], (i * bands + strip) * 6);
    }
    this.mesh.geometry.setIndex(new BufferAttribute(indices, 1));
    this.mesh.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.barriers.count = 0;
    this.barriers.visible = false;
    this.barriers.castShadow = this.barriers.receiveShadow = true;
    this.barriers.instanceMatrix.setUsage(DynamicDrawUsage);
    scene.add(this.mesh, this.barriers);
  }

  setSeason(season: SeasonState): void {
    seasonMaterial(this.mesh.material, season, 'road');
    seasonMaterial(this.barriers.material, season, 'structure');
  }

  update(spine: Pick<RoadSpine, 'version' | 'segments' | 'samples'>, originX: number, originZ: number, nearRoute: boolean, services: readonly ServiceArea[] = [], tunnels: readonly TunnelSpan[] = [], focus?: RoadFocus, interchanges: readonly HighwayInterchange[] = []): void {
    if (this.version !== spine.version && spine.segments.length) {
      this.version = spine.version;
      const first = spine.segments[0].start;
      this.direction.value = first.routeId === 'back' ? -1 : 1;
      this.anchorX = first.position.x;
      this.anchorZ = first.position.z;
      const positions = this.mesh.geometry.getAttribute('position') as BufferAttribute;
      const normals = this.mesh.geometry.getAttribute('normal') as BufferAttribute;
      const uv = this.mesh.geometry.getAttribute('uv') as BufferAttribute;
      const exposure = this.mesh.geometry.getAttribute('seasonExposure') as BufferAttribute;
      const tunnelLight = this.mesh.geometry.getAttribute('tunnelLight') as BufferAttribute;
      const lighting = tunnels.map(tunnelLighting);
      const roadAccess = this.mesh.geometry.getAttribute('roadAccess') as BufferAttribute;
      const cycleStart = Math.floor(first.distance / 78000) * 78000; // Shared period of lane markings, arrows and grooves.
      const facilities = services.filter(site => !site.accessWindows);
      const parking = services.flatMap(site => site.stationId === undefined && !site.airport ? site.accessWindows ?? [] : []);
      const junctions = services.flatMap(site => site.stationId !== undefined || site.airport ? site.accessWindows ?? [] : []);
      this.parkingAccess.forEach((range, i) => {
        const opening = parking[i];
        if (opening) range.set(opening.start - cycleStart, opening.end - cycleStart, opening.side, 0); else range.set(-1, -1, 0, 0);
      });
      this.access.forEach((range, i) => {
        const distance = facilities[i]?.sample.distance;
        if (distance === undefined) range.set(-1, -1, -1, -1);
        else if (facilities[i].accessSide !== undefined) range.set(facilities[i].start - cycleStart, facilities[i].end - cycleStart, -1, -1);
        else range.set(distance - cycleStart - (facilities[i].mergeEnd ?? 230), distance - cycleStart - 155, distance - cycleStart + 155, distance - cycleStart + (facilities[i].mergeEnd ?? 230));
      });
      const { centers, halfWidth } = this.profile, stride = centers.length * 2;
      this.barriers.count = 0;
      for (const [i, sample] of spine.samples.entries()) {
        const { right, normal } = roadFrame(sample);
        const bore = tunnels.findIndex(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance);
        const tunnel = tunnels[bore];
        const phase = tunnel ? lighting[bore](sample.distance) : 0;
        const t = 2 * Math.abs(phase - Math.round(phase));
        const pool = tunnel ? 1 - .78 * t * t * (3 - 2 * t) : 0;
        const cover = tunnel ? Math.max(0, Math.min(1, tunnel.openStart ? 1 : (sample.distance - tunnel.start.distance) / 8,
          tunnel.openEnd ? 1 : (tunnel.end.distance - sample.distance) / 8)) : 0;
        const left = junctions.some(w => w.side < 0 && sample.distance >= w.start && sample.distance <= w.end);
        const rightOpen = junctions.some(w => w.side > 0 && sample.distance >= w.start && sample.distance <= w.end);
        for (const [strip, center] of centers.entries()) for (let side = 0; side < 2; side++) {
          const index = i * stride + strip * 2 + side, offset = center + (side === 0 ? -halfWidth : halfWidth);
          const x = sample.position.x + right.x * offset, y = sample.position.y + right.y * offset, z = sample.position.z + right.z * offset;
          positions.setXYZ(index, x - this.anchorX, y, z - this.anchorZ);
          normals.setXYZ(index, normal.x, normal.y, normal.z);
          uv.setXY(index, offset, sample.distance - cycleStart);
          exposure.setX(index, interchanges.length ? Math.min(1 - cover, interchangeExposure(interchanges, x, y, z)) : 1 - cover);
          tunnelLight.setX(index, pool);
          roadAccess.setXY(index, Number(left || centers.length === 2 && (sample.opening === -1 || sample.opening === 0)),
            Number(rightOpen || centers.length === 2 && (sample.opening === 1 || sample.opening === 0)));
        }
        if (centers.length === 2 && i > 0 && !stationMedianOpen(services, sample) && roadDistanceSquared(sample, focus) <= BARRIER_RANGE ** 2) {
          const previous = spine.samples[i - 1];
          for (const side of [-1.8, 1.8]) this.barriers.setMatrixAt(this.barriers.count++,
            barrierMatrix(this.matrix, previous, sample, side, .425, .35, .85, this.anchorX, this.anchorZ));
        }
      }
      for (const name of ['position', 'normal', 'uv', 'seasonExposure', 'tunnelLight', 'roadAccess']) {
        const attribute = this.mesh.geometry.getAttribute(name) as BufferAttribute;
        attribute.clearUpdateRanges(); attribute.addUpdateRange(0, spine.samples.length * stride * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      this.mesh.geometry.setDrawRange(0, (spine.samples.length - 1) * (stride - 1) * 6);
      this.mesh.geometry.computeBoundingSphere();
      this.barriers.instanceMatrix.clearUpdateRanges();
      this.barriers.instanceMatrix.addUpdateRange(0, this.barriers.count * 16);
      this.barriers.instanceMatrix.needsUpdate = true;
      if (this.barriers.count) this.barriers.computeBoundingSphere();
    }
    this.mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
    this.mesh.visible = nearRoute && spine.segments.length > 0;
    this.barriers.position.copy(this.mesh.position);
    this.barriers.visible = this.mesh.visible && this.barriers.count > 0;
  }

  dispose(): void {
    for (const mesh of [this.mesh, this.barriers]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); }
    this.barriers.dispose();
  }
}

import { BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Shape, Vector2, type BufferGeometry, type Object3D } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAX_ROAD_SEGMENTS } from '../road/RoadSpine';
import { ROAD_SAMPLES, type RoadSample } from '../road/RoadSegment';
import { roadFrame } from '../road/RoadFrame';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { RoadTerrain } from '../road/RoadGenerator';
import { HeightFunction } from '../terrain/HeightFunction';
import type { BridgeSpan } from './BridgeDetector';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { roadProfile } from '../road/RoadProfile';
import { ARCH_HEIGHT, BRIDGE_SPACING, bridgeTier, bridgeDeckDepth } from './BridgeProfile';
import { BridgeDeck } from './BridgeDeck';
import { createConcreteMaterial } from './ConcreteMaterial';
import { isServiceAccess } from '../road/RoadProtection';
import { archAlignment, ArchBridgeMesh } from './ArchBridgeMesh';
import type { ServiceArea } from '../service/ServicePlanner';
import { CableBridgeMesh, cableSpans, cablePylonWidth } from './CableBridgeMesh';
import { BridgeAbutments } from './BridgeAbutments';
import { NearbyDetails } from '../render/NearbyDetails';
import { drainGrateGeometry, expansionJointGeometry } from '../render/InfrastructureGeometry';

const CAPACITY = MAX_ROAD_SEGMENTS * ROAD_SAMPLES;
const RAIL_COLORS = [new Color(0x81949e), new Color(0xb0bec6), new Color(0xbb302b)];

function bridgeFrame(sample: RoadSample) {
  const { right: r, normal: n } = roadFrame(sample);
  const back = { x: r.y * n.z - r.z * n.y, y: r.z * n.x - r.x * n.z, z: r.x * n.y - r.y * n.x };
  return { right: r, normal: n, back, position: sample.position };
}
type BridgeFrame = ReturnType<typeof bridgeFrame>;
interface HeightSurvey {
  x: number; y: number; z: number; heading: number; grade: number; bank: number;
  height: number; version: number;
}

export class BridgeMesh {
  private readonly geometry = new BoxGeometry();
  private readonly materialOrigin = new Vector2();
  private readonly material = createConcreteMaterial(this.materialOrigin);
  readonly deck: BridgeDeck;
  readonly archBridges: ArchBridgeMesh;
  readonly cableBridges: CableBridgeMesh;
  readonly abutments: BridgeAbutments;
  readonly parapets: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  readonly piers: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  readonly columns: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  readonly roundPiers = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 16), this.material, CAPACITY);
  readonly details: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  readonly drains: InstancedMesh<CylinderGeometry, MeshStandardMaterial>;
  readonly railings: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  readonly jointDetails: NearbyDetails;
  readonly drainDetails: NearbyDetails;
  private readonly heights = new Map<string, HeightSurvey>();
  private terrain?: RoadTerrain;
  private readonly profile;
  private readonly matrix = new Matrix4();
  private version = -1;
  private anchorX = 0;
  private anchorZ = 0;
  private supports = 0;

  constructor(scene: Object3D, private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS) {
    this.profile = roadProfile(options);
    this.jointDetails = new NearbyDetails(scene, expansionJointGeometry(this.profile.halfWidth * 2), 'bridge-expansion-joints');
    this.drainDetails = new NearbyDetails(scene, drainGrateGeometry(), 'bridge-drain-grates');
    this.deck = new BridgeDeck(this.material, options);
    this.archBridges = new ArchBridgeMesh(scene, this.material, options);
    this.cableBridges = new CableBridgeMesh(scene, this.material, options);
    this.abutments = new BridgeAbutments(scene, this.material, options);
    this.parapets = new InstancedMesh(this.geometry, this.material, CAPACITY * 3);
    const outline = new Shape();
    [[-0.38, -0.5], [0.38, -0.5], [0.5, -0.38], [0.5, 0.38], [0.38, 0.5], [-0.38, 0.5], [-0.5, 0.38], [-0.5, -0.38]]
      .forEach(([x, z], i) => { if (i) outline.lineTo(x, z); else outline.moveTo(x, z); });
    outline.closePath();
    const cap = new ExtrudeGeometry(outline, { depth: 0.92, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.04, bevelSegments: 1, steps: 1 })
      .rotateX(-Math.PI / 2).translate(0, -0.46, 0).scale(1 / 1.05, 1, 1 / 1.05);
    this.piers = new InstancedMesh(cap, this.material, CAPACITY * this.profile.centers.length * 2);
    const shape = new ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, steps: 1 }).rotateX(-Math.PI / 2).translate(0, -0.5, 0);
    const column = mergeVertices(shape), vertices = column.getAttribute('position'); shape.dispose();
    for (let i = 0; i < vertices.count; i++) {
      const taper = vertices.getY(i) > 0 ? 0.7 : 1;
      vertices.setXYZ(i, vertices.getX(i) * taper, vertices.getY(i), vertices.getZ(i) * taper);
    }
    column.computeVertexNormals();
    this.columns = new InstancedMesh(column, this.material, CAPACITY * this.profile.centers.length);
    this.details = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x586a71, metalness: 0.45, roughness: 0.6 }), CAPACITY * 8);
    this.drains = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 10, 1, true), this.details.material, CAPACITY);
    this.drains.name = 'bridge-drains';
    this.railings = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0xffffff, metalness: 0.6, roughness: 0.44 }), CAPACITY * 24);
    this.deck.visible = false;
    this.deck.castShadow = this.deck.receiveShadow = true;
    scene.add(this.deck);
    for (const mesh of [this.parapets, this.piers, this.columns, this.roundPiers, this.details, this.drains, this.railings]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      scene.add(mesh);
    }
  }

  get pierCount(): number { return this.supports; }

  update(spans: readonly BridgeSpan[], corridor: RoadCorridor, terrain: RoadTerrain, version: number,
    originX: number, originZ: number, nearRoute: boolean, services: readonly ServiceArea[] = []): void {
    const changed = this.version !== version || this.terrain !== terrain;
    if (changed) {
      // Only a stable world height function can reuse surveys across streamed windows.
      if (this.terrain !== terrain || !(terrain instanceof HeightFunction)) this.heights.clear();
      this.terrain = terrain;
      this.version = version;
      this.anchorX = spans[0]?.start.position.x ?? 0;
      this.anchorZ = spans[0]?.start.position.z ?? 0;
      this.jointDetails.clear(this.anchorX, this.anchorZ); this.drainDetails.clear(this.anchorX, this.anchorZ);
      this.archBridges.reset(this.anchorX, this.anchorZ);
      this.parapets.count = this.piers.count = this.columns.count = this.roundPiers.count = this.details.count = this.drains.count = this.railings.count = this.supports = 0;
      this.deck.rebuild(spans, this.anchorX, this.anchorZ);
      this.abutments.rebuild(spans, terrain, corridor, this.anchorX, this.anchorZ);
      const cables = cableSpans(spans, terrain, corridor, this.options);
      this.cableBridges.rebuild(cables, this.anchorX, this.anchorZ);
      const heightAt = (sample: RoadSample, frame?: BridgeFrame) => {
        const key = `${sample.routeId ?? ''}:${sample.distance}`;
        const cached = this.heights.get(key), { position: { x, y, z }, heading, grade, bank } = sample;
        if (cached && cached.x === x && cached.y === y && cached.z === z
          && cached.heading === heading && cached.grade === grade && cached.bank === bank) {
          cached.version = version;
          return cached.height;
        }
        const { right } = frame ?? roadFrame(sample);
        let height = -Infinity;
        for (const center of this.profile.centers)
          height = Math.max(height, y + right.y * center - terrain.sample(x + right.x * center, z + right.z * center));
        this.heights.set(key, { x, y, z, heading, grade, bank, height, version });
        return height;
      };
      const deckWidth = this.profile.halfWidth * 2 + 0.8, depth = bridgeDeckDepth(this.options);
      const carriageways = this.profile.centers.map(center => ({ center, sides: this.profile.centers.length === 1
        ? [-deckWidth / 2 + .15, deckWidth / 2 - .15] : [center + Math.sign(center) * (deckWidth / 2 - .15)] }));
      for (const span of spans) {
        const routeServices = services.filter(site => site.sample.routeId === span.start.routeId);
        for (let i = 1; i < span.samples.length; i++) {
          const a = span.samples[i - 1], b = span.samples[i], sample = this.between(a, b, 0.5);
          const frame = bridgeFrame(sample), { right, normal } = frame, { x, y, z } = sample.position;
          const tier = bridgeTier(heightAt(sample, frame)), color = RAIL_COLORS[tier];
          const length = Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y, b.position.z - a.position.z)
            + (this.profile.outerHalfWidth * 2 + 1) * Math.sin(Math.abs(b.heading - a.heading) / 2) + 0.03;
          const diagonal = tier ? Math.hypot(length, .9) : 0;
          const post = Math.floor(a.distance / 4) !== Math.floor(b.distance / 4);
          const drain = Math.floor(a.distance / 24) !== Math.floor(b.distance / 24);
          for (const { center, sides } of carriageways) {
            for (const side of sides) {
              if (sample.opening === 0 || sample.opening === Math.sign(side)) continue;
              if (isServiceAccess(this.options, routeServices, sample.distance, Math.sign(side))) continue;
              const base = tier ? 0.12 : 0.45;
              this.box(this.parapets, x + right.x * side + normal.x * base,
                y + right.y * side + normal.y * base, z + right.z * side + normal.z * base, 0.35, tier ? 0.2 : 0.8, length, frame);
              for (const level of tier ? [0.4, 0.92, 1.45] : [1.35]) this.railing(frame, side, level, 0.16, 0.16, length, color);
              if (post) this.railing(frame, side, tier ? 0.8 : 1.1, 0.18, tier ? 1.5 : 0.6, 0.18, color);
              if (tier) for (const direction of [-1, 1]) this.railing(frame, side, 0.92, 0.09, 0.09,
                diagonal, color, length / diagonal, direction * .9 / diagonal);
              if (drain) {
                this.drainDetails.addRoad(sample, side - Math.sign(side) * 0.42, 0.008);
                const outlet = side + Math.sign(side) * 0.3;
                this.box(this.drains, x + right.x * outlet - normal.x * 0.95, y + right.y * outlet - normal.y * 0.95,
                  z + right.z * outlet - normal.z * 0.95, 0.16, 1.1, 0.16, frame);
                this.box(this.details, x + right.x * (outlet - Math.sign(side) * 0.2) - normal.x * 0.45,
                  y + right.y * (outlet - Math.sign(side) * 0.2) - normal.y * 0.45,
                  z + right.z * (outlet - Math.sign(side) * 0.2) - normal.z * 0.45, 0.45, 0.12, 0.2, frame);
              }
            }
            if (Math.abs(sample.curvature) > 0.0015 && drain) {
              this.box(this.parapets, x + right.x * center - normal.x * (depth - 0.54), y + right.y * center - normal.y * (depth - 0.54),
                z + right.z * center - normal.z * (depth - 0.54), deckWidth * 0.9, 1.15, 0.65, frame);
            }
          }
        }
        if (!span.openStart) this.support(span.start, true, corridor, terrain);
        const first = span.start.distance + (span.openStart ? 0 : 12), last = span.end.distance - (span.openEnd ? 0 : 12);
        const at = (distance: number) => {
          let low = 1, high = span.samples.length - 1;
          while (low < high) {
            const middle = (low + high) >>> 1;
            if (span.samples[middle].distance < distance) low = middle + 1; else high = middle;
          }
          const index = low;
          const a = span.samples[index - 1], b = span.samples[index];
          return this.between(a, b, (distance - a.distance) / (b.distance - a.distance));
        };
        let previous: RoadSample | undefined;
        for (let distance = Math.ceil(first / BRIDGE_SPACING) * BRIDGE_SPACING; distance < last - 1e-6; distance += BRIDGE_SPACING) {
          if (cables.some(cable => cable.routeId === span.start.routeId && distance > cable.start + 0.01 && distance < cable.end - 0.01)) { previous = undefined; continue; }
          const point = at(distance), clear = this.support(point, false, corridor, terrain);
          if (previous && clear && archAlignment([previous, point]) && heightAt(previous) > ARCH_HEIGHT && heightAt(point) > ARCH_HEIGHT) {
            const bay = [previous, ...Array.from({ length: 15 }, (_, i) => at(distance - BRIDGE_SPACING * (1 - (i + 1) / 16))), point];
            if (archAlignment(bay) && bay.every((s, i) => !i || i === bay.length - 1
              || heightAt(s) > ARCH_HEIGHT && !corridor.crossesBelow(s, this.profile.outerHalfWidth + 12)))
              this.archBridges.add(bay);
          }
          previous = clear ? point : undefined;
        }
        if (!span.openEnd) this.support(span.end, true, corridor, terrain);
      }
      for (const cable of cables) if (!cable.railWidth) for (const [i, tower] of cable.towers.entries())
        this.support(tower, false, corridor, terrain, 1.6, cablePylonWidth(cable.depths[i], (cable.end - cable.start) / 4));
      this.heights.forEach((survey, key) => { if (survey.version !== version) this.heights.delete(key); });
      const colors = this.railings.instanceColor;
      if (colors) {
        colors.setUsage(DynamicDrawUsage); colors.clearUpdateRanges();
        if (this.railings.count) { colors.addUpdateRange(0, this.railings.count * 3); colors.needsUpdate = true; }
      }
      for (const mesh of [this.parapets, this.piers, this.columns, this.roundPiers, this.details, this.drains, this.railings]) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.count) { mesh.computeBoundingBox(); mesh.computeBoundingSphere(); }
      }
    }
    this.materialOrigin.set(originX % 4096, originZ % 4096);
    this.archBridges.update(originX, originZ, nearRoute, changed);
    this.cableBridges.update(originX, originZ, nearRoute);
    this.abutments.update(originX, originZ, nearRoute);
    this.deck.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
    this.deck.visible = nearRoute && this.deck.geometry.drawRange.count > 0;
    for (const mesh of [this.parapets, this.piers, this.columns, this.roundPiers, this.details, this.drains, this.railings]) {
      mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
      mesh.visible = nearRoute && mesh.count > 0;
    }
  }

  private between(a: RoadSample, b: RoadSample, t: number): RoadSample {
    const heading = a.heading + (b.heading - a.heading) * t, grade = a.grade + (b.grade - a.grade) * t;
    const speed = Math.hypot(1, grade);
    return { ...a,
      position: { x: a.position.x + (b.position.x - a.position.x) * t,
        y: a.position.y + (b.position.y - a.position.y) * t, z: a.position.z + (b.position.z - a.position.z) * t },
      heading, grade, tangent: { x: Math.sin(heading) / speed, y: grade / speed, z: -Math.cos(heading) / speed },
      curvature: a.curvature + (b.curvature - a.curvature) * t,
      bank: a.bank + (b.bank - a.bank) * t, distance: a.distance + (b.distance - a.distance) * t,
    };
  }

  private support(sample: RoadSample, abutment: boolean, corridor: RoadCorridor, terrain: RoadTerrain, strength = 1, pylonWidth = 0): boolean {
    if (corridor.crossesBelow(sample, this.profile.outerHalfWidth + 12)) return false;
    const frame = bridgeFrame(sample), { right } = frame;
    const upright = bridgeFrame({ ...sample, grade: 0, bank: 0 });
    for (const offset of this.profile.centers) this.supportCarriageway({ ...sample, position: {
      x: sample.position.x + right.x * offset, y: sample.position.y + right.y * offset, z: sample.position.z + right.z * offset,
    } }, frame, upright, abutment, corridor, terrain, strength, pylonWidth);
    return true;
  }

  private supportCarriageway(sample: RoadSample, frame: BridgeFrame, upright: BridgeFrame, abutment: boolean,
    corridor: RoadCorridor, terrain: RoadTerrain, strength: number, pylonWidth: number): void {
    const { x, y, z } = sample.position;
    const ocean = terrain instanceof HeightFunction && terrain.water?.kind === 'ocean' ? terrain : undefined;
    const ground = (px: number, pz: number) => {
      const natural = terrain.sample(px, pz);
      // The road's shoreline buffer can lower the seabed beneath the original survey.
      return Math.min(natural, corridor.height(px, pz, natural), ocean?.surface(px, pz, corridor, undefined, Infinity, natural) ?? Infinity);
    };
    const deckWidth = this.profile.halfWidth * 2 + 0.8, depth = bridgeDeckDepth(this.options);
    const center = ground(x, z), height = y - center, tier = bridgeTier(height), tall = !abutment && tier > 0;
    const round = !abutment && tier === 0 && Math.round(sample.distance / 48) % 2 === 1;
    const width = abutment ? deckWidth : (2.2 + Math.sqrt(Math.max(0, height)) * 0.32) * strength;
    const separation = round ? deckWidth * 0.22 : 0;
    const footing = width + separation * 2 + 2;
    let bottom = Math.min(center, y - 5);
    for (const dx of [-footing / 2, footing / 2]) for (const dz of [-footing / 2, footing / 2]) bottom = Math.min(bottom, ground(x + dx, z + dz));
    bottom -= 4;
    const base = bottom + 2;
    this.box(this.piers, x, bottom + 1.5, z, footing, 3, footing);
    const { right, normal } = frame;
    for (const offset of round ? [-separation, separation] : [0]) {
      const dx = upright.right.x * offset, dz = upright.right.z * offset;
      const top = y - (depth + 1.71 + normal.x * dx + normal.z * dz) / normal.y
        + (Math.abs(normal.x) + Math.abs(normal.z)) * width / (2 * normal.y) + 0.02;
      this.box(round ? this.roundPiers : this.columns, x + dx, (base + top) / 2, z + dz, width, top - base, abutment ? 4 : width, upright);
      const soil = offset ? ground(x + dx, z + dz) : center;
      this.box(this.piers, x + dx, Math.min(top - 0.3, soil + 0.3), z + dz, width + 0.5, 0.6, width + 0.5, upright);
      const joints = round || abutment ? 0 : Math.min(10, Math.floor((top - base) / 8));
      for (let i = 1; i <= joints; i++) {
        const level = base + (top - base) * i / (joints + 1), taper = 1 - 0.3 * (level - base) / (top - base);
        for (const side of [-1, 1]) this.box(this.details,
          x + dx + upright.right.x * side * (width * taper / 2 + 0.008), level,
          z + dz + upright.right.z * side * (width * taper / 2 + 0.008), 0.02, 0.035, width * taper * 0.7, upright);
      }
    }
    this.box(pylonWidth ? this.parapets : this.piers, x - normal.x * (depth + 1.11), y - normal.y * (depth + 1.11), z - normal.z * (depth + 1.11),
      Math.max(deckWidth + (pylonWidth ? pylonWidth * 2 + 0.6 : 0), separation * 2 + width * 0.7 + 1), 1.2, Math.max(tier === 2 ? 6 : 4, pylonWidth * 1.15 + 0.2), frame);
    for (const offset of [-deckWidth * 0.28, deckWidth * 0.28]) {
      this.box(this.details, x + right.x * offset - normal.x * (depth + 0.26), y + right.y * offset - normal.y * (depth + 0.26),
        z + right.z * offset - normal.z * (depth + 0.26), 1.2, 0.5, 1.4, frame);
      for (const level of [0.05, 0.47]) {
        this.box(this.details, x + right.x * offset - normal.x * (depth + level), y + right.y * offset - normal.y * (depth + level),
          z + right.z * offset - normal.z * (depth + level), 1.55, 0.08, 1.75, frame);
      }
      const forward = sample.tangent;
      for (const dx of [-0.66, 0.66]) for (const dz of [-0.76, 0.76]) this.box(this.details,
        x + right.x * (offset + dx) + forward.x * dz - normal.x * (depth + 0.4),
        y + right.y * (offset + dx) + forward.y * dz - normal.y * (depth + 0.4),
        z + right.z * (offset + dx) + forward.z * dz - normal.z * (depth + 0.4), 0.085, 0.06, 0.085, frame);
    }
    for (const side of [-1, 1]) {
      const offset = side * deckWidth * 0.36;
      this.box(this.piers, x + right.x * offset - normal.x * (depth + 1.66), y + right.y * offset - normal.y * (depth + 1.66),
        z + right.z * offset - normal.z * (depth + 1.66), deckWidth * 0.2, 0.85, 3.6, frame);
      this.box(this.details, x + right.x * offset - normal.x * (depth + 0.56), y + right.y * offset - normal.y * (depth + 0.56),
        z + right.z * offset - normal.z * (depth + 0.56), 1.8, 0.16, 1.9, frame);
    }
    if (tall) {
      this.box(this.details, x, y - 8, z, deckWidth + 1.2, 0.2, width + 2, upright);
      const along = upright.back;
      for (const side of [-1, 1]) {
        for (const level of [-7.4, -6.8]) {
          this.box(this.details, x + upright.right.x * side * (deckWidth / 2 + 0.5), y + level,
            z + upright.right.z * side * (deckWidth / 2 + 0.5), 0.09, 0.09, width + 2, upright);
          this.box(this.details, x + along.x * side * (width / 2 + 0.95), y + level,
            z + along.z * side * (width / 2 + 0.95), deckWidth + 1.2, 0.09, 0.09, upright);
        }
        const posts = Math.ceil((deckWidth + 1) / 1.8);
        for (let i = 0; i <= posts; i++) {
          const offset = (i / posts - 0.5) * (deckWidth + 1);
          this.box(this.details, x + upright.right.x * offset + along.x * side * (width / 2 + 0.95), y - 7.35,
            z + upright.right.z * offset + along.z * side * (width / 2 + 0.95), 0.085, 1.3, 0.085, upright);
        }
      }
    }
    this.box(this.details, x + normal.x * 0.003, y + normal.y * 0.003, z + normal.z * 0.003,
      deckWidth - 0.8, 0.012, 0.28, frame);
    this.jointDetails.addRoad(sample, 0, 0.008);
    this.supports++;
  }

  private railing(frame: BridgeFrame, side: number, level: number, width: number, height: number, length: number, color: Color, c = 1, s = 0): void {
    const { right, normal, position: { x, y, z } } = frame;
    this.box(this.railings, x + right.x * side + normal.x * level, y + right.y * side + normal.y * level,
      z + right.z * side + normal.z * level, width, height, length, frame, c, s);
    this.railings.setColorAt(this.railings.count - 1, color);
  }

  private box(mesh: InstancedMesh, x: number, y: number, z: number, width: number, height: number, length: number, frame?: BridgeFrame, c = 1, s = 0): void {
    if (mesh.count >= mesh.instanceMatrix.count) throw new Error('Bridge instance capacity exceeded');
    const { right: r, normal: n, back: b } = frame ?? {
      right: { x: 1, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, back: { x: 0, y: 0, z: 1 },
    };
    this.matrix.set(r.x * width, (n.x * c - b.x * s) * height, (b.x * c + n.x * s) * length, x - this.anchorX,
      r.y * width, (n.y * c - b.y * s) * height, (b.y * c + n.y * s) * length, y,
      r.z * width, (n.z * c - b.z * s) * height, (b.z * c + n.z * s) * length, z - this.anchorZ, 0, 0, 0, 1);
    mesh.setMatrixAt(mesh.count++, this.matrix);
  }

  dispose(): void {
    this.jointDetails.dispose(); this.drainDetails.dispose();
    this.archBridges.dispose();
    this.cableBridges.dispose(); this.abutments.dispose();
    this.deck.removeFromParent(); this.deck.geometry.dispose();
    for (const mesh of [this.parapets, this.piers, this.columns, this.roundPiers, this.details, this.drains, this.railings]) { mesh.removeFromParent(); mesh.dispose(); }
    this.drains.geometry.dispose();
    this.heights.clear(); this.terrain = undefined; this.railings.material.dispose();
    this.columns.geometry.dispose();
    this.piers.geometry.dispose();
    this.roundPiers.geometry.dispose();
    this.details.material.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

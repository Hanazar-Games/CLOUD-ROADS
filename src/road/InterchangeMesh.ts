import { BoxGeometry, BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Uint8BufferAttribute, Vector2, type Object3D } from 'three';
import { interchangeExposure, type HighwayInterchange } from './HighwayInterchange';
import type { ServicePoint } from '../service/ServiceTerrain';
import type { RoadCorridor } from './RoadCorridor';
import type { RoadTerrain } from './RoadGenerator';
import { createConcreteMaterial } from '../bridge/ConcreteMaterial';
import { addRetroreflection } from '../render/ReflectiveMaterial';
import { accessQuads, ribbonHeight, type SurfaceQuad } from './SurfaceRibbon';
import { appendPierHaunch, appendRibbonSlab } from './RibbonGeometry';
import { createPavementMaterial } from './PavementMaterial';
import type { PavementTextures } from './PavementTextures';

function addMarkingExposure(mesh: InstancedMesh): InstancedBufferAttribute {
  const mask = new InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count * 2), 2, true);
  mesh.geometry.setAttribute('markingExposure', mask);
  return mask;
}

const openSky = () => 255, sheltered = () => 0;

function paintExposure(q: SurfaceQuad, values: number[], exposed: (p: ServicePoint) => number) {
  const i = values.length - 6, a = values[i], b = values[i + 1], c = values[i + 2], d = values[i + 4];
  if (a === b && a === c && a === d) return a === 255 ? openSky : a === 0 ? sheltered : () => a;
  // Use the pavement's triangle split, interpolating exposure in place of height.
  const mask = { leftA: { ...q.leftA, y: a }, rightA: { ...q.rightA, y: b },
    leftB: { ...q.leftB, y: c }, rightB: { ...q.rightB, y: d } };
  return (p: ServicePoint) => Math.round(ribbonHeight(mask, p.x, p.z) ?? exposed(p));
}

export class InterchangeMesh {
  private readonly pavementOrigin = new Vector2();
  readonly pavement: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly concreteOrigin = new Vector2();
  decks = new InstancedMesh(new BoxGeometry(), createConcreteMaterial(this.concreteOrigin), 12000);
  readonly slabs = new Mesh(new BufferGeometry(), this.decks.material);
  rails = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0xa6b2b8, metalness: 0.6, roughness: 0.48 }), 40000);
  markings = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0xeee9d6, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 20000);
  private markingExposure = addMarkingExposure(this.markings);
  private readonly matrix = new Matrix4();
  private plans: readonly HighwayInterchange[] = [];
  private signature = '';
  private corridor?: RoadCorridor;
  private blocked: boolean[] = [];
  private x = 0; private z = 0;

  constructor(scene: Object3D, textures?: PavementTextures) {
    this.pavement = new Mesh(new BufferGeometry(), createPavementMaterial(this.pavementOrigin, textures));
    this.pavement.material.defines = { ...this.pavement.material.defines, PAVEMENT_EXPOSURE: 1 };
    this.markings.material.defines = { ...this.markings.material.defines, MARKING_EXPOSURE: 1 };
    addRetroreflection(this.markings.material);
    this.pavement.name = 'interchange-ramp-pavement';
    for (const mesh of [this.pavement, this.slabs, this.decks, this.rails, this.markings]) { mesh.visible = false; mesh.receiveShadow = true; scene.add(mesh); }
    this.slabs.castShadow = true;
    this.decks.castShadow = this.rails.castShadow = true;
  }

  update(plans: readonly HighwayInterchange[], origin: { x: number; z: number }, corridor: RoadCorridor, terrain: RoadTerrain, detail = 1): void {
    this.concreteOrigin.set(origin.x, origin.z);
    const signature = `${detail}:${plans.map(p => p.id).join('|')}`;
    const changed = signature !== this.signature || plans.some((p, i) => p !== this.plans[i]);
    let clearanceChanged = false;
    if (changed || corridor !== this.corridor) {
      const blocked: boolean[] = [];
      for (const plan of plans) for (const ramp of plan.ramps) for (let i = 8; i < ramp.points.length; i += 8)
        blocked.push(corridor.crossesBelow({ ...plan.center, position: ramp.points[i - 1], routeId: `${plan.id}:ramp`, distance: i * 6 }, corridor.roadHalfWidth + 6));
      clearanceChanged = blocked.length !== this.blocked.length || blocked.some((value, i) => value !== this.blocked[i]);
      this.blocked = blocked; this.corridor = corridor;
    }
    if (changed || clearanceChanged) {
      this.signature = signature; this.plans = plans;
      this.x = plans[0]?.center.position.x ?? 0; this.z = plans[0]?.center.position.z ?? 0;
      this.pavementOrigin.set(this.x % 40, this.z % 40);
      for (const [key, capacity] of [['decks', 12000], ['rails', 40000], ['markings', 20000]] as const) {
        const old = this[key];
        if (old.instanceMatrix.count >= capacity * plans.length) continue;
        const mesh = new InstancedMesh(key === 'markings' ? new BoxGeometry() : old.geometry, old.material, capacity * plans.length);
        if (key === 'markings') {
          old.geometry.dispose();
          this.markingExposure = addMarkingExposure(mesh);
        }
        mesh.receiveShadow = old.receiveShadow; mesh.castShadow = old.castShadow;
        old.parent?.add(mesh); old.removeFromParent(); old.dispose(); this[key] = mesh;
      }
      this.decks.count = this.rails.count = this.markings.count = 0;
      const positions: number[] = [], slabs: number[] = [], exposure: number[] = [];
      const anchor = { x: this.x, z: this.z };
      let support = 0;
      const exposed = (p: ServicePoint) => Math.round(255 * interchangeExposure(plans, p.x, p.y, p.z));
      for (const plan of plans) {
        const ribbons = accessQuads(plan.ground.access), rims = accessQuads(plan.ground.access, 0.25);
        let ribbon = 0, previousPaint: (p: ServicePoint) => number = exposed;
        for (const ramp of plan.ramps) for (let i = 1; i < ramp.points.length; i++) {
          const a = ramp.points[i - 1], b = ramp.points[i], length = Math.hypot(b.x - a.x, b.z - a.z), nx = (a.z - b.z) / length, nz = (b.x - a.x) / length;
          const side = (p: typeof a, offset: number) => ({ x: p.x + nx * offset, y: p.y + (p.slopeX * nx + p.slopeZ * nz) * offset, z: p.z + nz * offset });
          const q = ribbons[ribbon], { leftA, rightA, leftB, rightB } = q;
          for (const p of [leftA, rightA, leftB, rightA, rightB, leftB]) positions.push(p.x - this.x, p.y + 0.015, p.z - this.z);
          const ra = exposed(rightA), lb = exposed(leftB);
          exposure.push(exposed(leftA), ra, lb, ra, exposed(rightB), lb);
          appendRibbonSlab(slabs, q, rims[ribbon++], anchor, 1.4, i === 1, i === ramp.points.length - 1);
          const currentPaint = paintExposure(q, exposure, exposed);
          const inset = (edge: ServicePoint, p: typeof a) => {
            const t = 0.4 / (p.halfWidth ?? 3.7);
            return { x: edge.x + (p.x - edge.x) * t, y: edge.y + (p.y - edge.y) * t, z: edge.z + (p.z - edge.z) * t };
          };
          for (const [sign, edgeA, edgeB] of [[-1, leftA, leftB], [1, rightA, rightB]] as const)
            if (sign === 1 || i > ramp.entryEnd && i <= ramp.exitStart || i % 3 === 0)
              this.edge(this.markings, inset(edgeA, a), inset(edgeB, b), 0.12, 0.02, 0.04, currentPaint);
          const entry = i <= ramp.entryEnd, exit = i >= ramp.exitStart;
          if (entry || exit ? i % 10 === 5 : i % 24 === 12) {
            const shift = entry ? 1 : exit ? -1 : ramp.turn === 'left' ? -.5 : .5;
            const along = (d: number, offset = 0) => ({ x: a.x + nz * d + nx * offset,
              y: a.y + (b.y - a.y) / length * d + (a.slopeX * nx + a.slopeZ * nz) * offset, z: a.z - nx * d + nz * offset });
            const arrowExposure = (p: ServicePoint) => (p.x - a.x) * nz - (p.z - a.z) * nx < 0 && i > 1 ? previousPaint(p) : currentPaint(p);
            const paint = (from: ServicePoint, to: ServicePoint) => this.edge(this.markings, from, to, .24, .02, .047, arrowExposure);
            paint(along(-3.2), along(-.8));
            paint(along(-.8), along(1.2, shift));
            const tip = along(3.2, shift);
            paint(along(1.2, shift), tip);
            for (const s of [-1, 1]) paint(along(1.5, shift + s * .83), tip);
          }
          previousPaint = currentPaint;
          if (i % 8 === 0 && !this.blocked[support++]) {
            const ground = terrain.sample(a.x, a.z), height = a.y - 1.45 - ground;
            if (height > 2) {
              const width = Math.min(6, 1.5 + height * 0.02), tx = (b.x - a.x) / length, tz = (b.z - a.z) / length;
              const point = (across: number, along: number, y: number) => ({ x: a.x + nx * across + tx * along, y, z: a.z + nz * across + tz * along });
              let floor = ground;
              for (const across of [-(width + 2) / 2, (width + 2) / 2]) for (const along of [-2, 2]) {
                const p = point(across, along, 0); floor = Math.min(floor, terrain.sample(p.x, p.z));
              }
              floor -= 0.6;
              const top = a.y - 2.3 + Math.abs(a.slopeX * tx + a.slopeZ * tz)
                + Math.abs(a.slopeX * nx + a.slopeZ * nz) * width / 2 + 0.03;
              const base = floor + 0.6, cap = Math.min(3.2, (a.halfWidth ?? 3.7) - 0.45);
              this.edge(this.decks, point(0, -1, (base + top) / 2), point(0, 1, (base + top) / 2), width, top - base, 0);
              this.edge(this.decks, point(0, -2, floor + 0.45), point(0, 2, floor + 0.45), width + 2, 0.9, 0);
              this.edge(this.decks, side(a, -cap), side(a, cap), 1.8, 0.7, -1.95);
              if (detail) appendPierHaunch(slabs, anchor, a, nx, nz, a.slopeX * nx + a.slopeZ * nz, width / 2, cap - .12);
              for (const offset of [-Math.min(2.3, cap - 0.35), Math.min(2.3, cap - 0.35)]) {
                const p = side(a, offset);
                const rise = (a.slopeX * tx + a.slopeZ * tz) * 0.325;
                this.edge(this.rails, { x: p.x - tx * 0.325, y: p.y - rise, z: p.z - tz * 0.325 },
                  { x: p.x + tx * 0.325, y: p.y + rise, z: p.z + tz * 0.325 }, 0.7, 0.2, -1.55);
              }
            }
          }
        }
        for (const [i, { a, b }] of plan.ground.barriers.entries()) {
          if (!detail) { this.edge(this.rails, a, b, 0.22, 1.2, 0.6); continue; }
          for (const y of [0.55, 1.05]) this.edge(this.rails, a, b, 0.13, 0.15, y);
          const length = Math.hypot(b.x - a.x, b.z - a.z);
          const posts = Math.max(1, Math.ceil(length / 4));
          for (let i = 0; i <= posts; i++) {
            const t = i / posts, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
            this.edge(this.rails, p, { ...p, z: p.z + 0.12 }, 0.13, 1.2, 0.6);
          }
          if (i % 2 === 0 && length > 0.1) {
            const t = Math.min(0.5, 0.3 / length);
            this.edge(this.markings, a, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, 0.18, 0.11, 1.05, exposed);
          }
        }
      }
      for (const [mesh, data] of [[this.pavement, positions], [this.slabs, slabs]] as const) {
        mesh.geometry.dispose(); mesh.geometry = new BufferGeometry();
        mesh.geometry.setAttribute('position', new Float32BufferAttribute(data, 3));
        if (mesh === this.pavement) mesh.geometry.setAttribute('seasonExposure', new Uint8BufferAttribute(exposure, 1, true));
        mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingSphere();
      }
      this.markingExposure.clearUpdateRanges();
      this.markingExposure.addUpdateRange(0, this.markings.count * 2);
      this.markingExposure.needsUpdate = true;
      for (const mesh of [this.decks, this.rails, this.markings]) {
        mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true; if (mesh.count) mesh.computeBoundingSphere();
      }
    }
    for (const mesh of [this.pavement, this.slabs, this.decks, this.rails, this.markings]) { mesh.position.set(this.x - origin.x, 0, this.z - origin.z); mesh.visible = plans.length > 0; }
  }

  private edge(mesh: InstancedMesh, a: ServicePoint, b: ServicePoint, width: number, height: number, lift: number, exposed?: (p: ServicePoint) => number): void {
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length < 1e-8) return;
    if (mesh.count >= mesh.instanceMatrix.count) throw new Error('Interchange geometry capacity exceeded');
    if (exposed) {
      this.markingExposure.array[mesh.count * 2] = exposed(a);
      this.markingExposure.array[mesh.count * 2 + 1] = exposed(b);
    }
    this.matrix.set(-dz / length * width, 0, -dx, (a.x + b.x) / 2 - this.x,
      0, height, a.y - b.y, (a.y + b.y) / 2 + lift, dx / length * width, 0, -dz, (a.z + b.z) / 2 - this.z, 0, 0, 0, 1);
    mesh.setMatrixAt(mesh.count++, this.matrix);
  }

  dispose(): void {
    this.slabs.removeFromParent(); this.slabs.geometry.dispose();
    for (const mesh of [this.pavement, this.decks, this.rails, this.markings]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); if (mesh instanceof InstancedMesh) mesh.dispose(); }
  }
}

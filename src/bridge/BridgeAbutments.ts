import { BufferAttribute, BufferGeometry, Mesh, Vector3, type MeshStandardMaterial, type Object3D } from 'three';
import type { RoadSample } from '../road/RoadSegment';
import type { RoadTerrain } from '../road/RoadGenerator';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { BridgeSpan } from './BridgeDetector';
import { roadFrame } from '../road/RoadFrame';
import { roadProfile } from '../road/RoadProfile';
import type { WorldOptions } from '../world/WorldOptions';

export class BridgeAbutments {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  endCount = 0;
  private anchorX = 0; private anchorZ = 0;
  constructor(scene: Object3D, material: MeshStandardMaterial, private readonly options: Readonly<WorldOptions>) {
    this.mesh = new Mesh(new BufferGeometry(), material); this.mesh.visible = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true; scene.add(this.mesh);
  }

  rebuild(spans: readonly BridgeSpan[], terrain: RoadTerrain, corridor: RoadCorridor, anchorX: number, anchorZ: number): void {
    this.anchorX = anchorX; this.anchorZ = anchorZ; this.endCount = 0;
    const positions: number[] = [], profile = roadProfile(this.options);
    const points = Array.from({ length: 8 * 4 }, () => new Vector3());
    const faces = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5], [2, 6, 3], [3, 6, 7], [0, 1, 4], [1, 5, 4]];
    const front = faces.flat(), back = faces.flatMap(([a, b, c]) => [c, b, a]);
    const add = (sample: RoadSample, direction: number) => {
      if (corridor.crossesBelow(sample, profile.outerHalfWidth + 20)) return;
      this.endCount++;
      const { right: r } = roadFrame(sample), p = sample.position;
      const winding = direction < 0 ? front : back;
      for (const center of profile.centers) for (const side of [-1, 1]) {
        let previousClear = false;
        for (let step = 0; step < 8; step++) {
          const along = direction * step * 2, base = step * 4;
          let clear = true;
          for (let edge = 0; edge < 2; edge++) {
            const offset = center + side * (profile.halfWidth + 0.4 + step * 0.4) + (edge ? 0.25 : -0.25);
            const x = p.x + sample.tangent.x * along + r.x * offset, z = p.z + sample.tangent.z * along + r.z * offset;
            const pavement = p.y + sample.tangent.y * along + r.y * offset, ground = terrain.sample(x, z);
            const top = Math.max(pavement - 0.12, Math.min(pavement + 0.3, corridor.height(x, z, ground) + 0.2));
            const point = points[base + edge].set(x - anchorX, Math.min(top - 0.65, ground - 0.8), z - anchorZ);
            points[base + edge + 2].set(point.x, top, point.z);
            if (corridor.distance(point.x + anchorX, point.z + anchorZ, profile.outerHalfWidth + 1) < profile.outerHalfWidth + 0.05) clear = false;
          }
          if (previousClear && clear) for (const index of winding) {
            const point = points[base - 4 + index];
            positions.push(point.x, point.y, point.z);
          }
          previousClear = clear;
        }
      }
    };
    for (const span of spans) { if (!span.openStart) add(span.start, -1); if (!span.openEnd) add(span.end, 1); }
    this.mesh.geometry.dispose(); this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    this.mesh.geometry.computeVertexNormals(); this.mesh.geometry.setDrawRange(0, positions.length / 3);
    if (positions.length) this.mesh.geometry.computeBoundingSphere();
  }
  update(originX: number, originZ: number, visible: boolean): void {
    this.mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ); this.mesh.visible = visible && this.endCount > 0;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshStandardMaterial, Sphere, Vector3 } from 'three';
import { CHUNK_SIZE, type ChunkRequest, type TerrainCells } from '../world/ChunkPlanner';
import type { WaterMaterial } from './WaterMaterial';
import type { TerrainData } from './TerrainGenerator';
import { createTerrainLayout } from './TerrainTopology';
import { TerrainSurface } from './TerrainSurface';

export class TerrainChunk {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  x = 0;
  z = 0;
  private excavated = false;
  private surface?: TerrainSurface;
  private water?: Mesh<BufferGeometry, WaterMaterial>;

  constructor(readonly cells: TerrainCells, material: MeshStandardMaterial, private readonly waterMaterial?: WaterMaterial) {
    const geometry = new BufferGeometry();
    const layout = createTerrainLayout(cells);
    const length = layout.coordinates.length / 2 * 3;
    for (const name of ['position', 'normal', 'color']) {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(length), 3).setUsage(DynamicDrawUsage));
    }
    geometry.setIndex(new BufferAttribute(layout.indices, 1));
    this.mesh = new Mesh(geometry, material);
    this.mesh.castShadow = cells !== 8;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  apply(request: ChunkRequest, data: TerrainData, originX: number, originZ: number): void {
    this.x = request.x;
    this.z = request.z;
    if (data.indices || this.excavated) {
      this.mesh.geometry.dispose();
      this.surface = undefined;
      this.mesh.geometry = new BufferGeometry();
      for (const name of ['position', 'normal', 'color'])
        this.mesh.geometry.setAttribute(name, new BufferAttribute(new Float32Array(data.positions.length), 3).setUsage(DynamicDrawUsage));
      this.mesh.geometry.setIndex(new BufferAttribute(data.indices ?? createTerrainLayout(this.cells).indices, 1));
      this.excavated = !!data.indices;
    }
    for (const [name, array] of [['position', data.positions], ['normal', data.normals], ['color', data.colors]] as const) {
      const attribute = this.mesh.geometry.getAttribute(name) as BufferAttribute;
      attribute.set(array);
      attribute.needsUpdate = true;
    }
    this.mesh.geometry.computeBoundingSphere();
    if (data.water && this.waterMaterial) {
      if (!this.water) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(data.water.positions, 3).setUsage(DynamicDrawUsage));
        geometry.setIndex(new BufferAttribute(createTerrainLayout(this.cells).indices, 1));
        const half = CHUNK_SIZE / 2;
        geometry.boundingSphere = new Sphere(new Vector3(half, 0, half), Math.SQRT2 * half);
        this.water = new Mesh(geometry, this.waterMaterial);
        this.water.name = 'surface-water';
        this.mesh.add(this.water);
      } else {
        const position = this.water.geometry.getAttribute('position') as BufferAttribute;
        position.set(data.water.positions); position.needsUpdate = true;
      }
      this.water.position.y = data.water.level;
      this.water.visible = true;
    } else if (this.water) this.water.visible = false;
    this.setOrigin(originX, originZ);
    this.mesh.visible = true;
  }

  heightAt(x: number, z: number): number {
    this.surface ??= new TerrainSurface(this.cells, this.mesh.geometry.attributes.position.array as Float32Array);
    return this.surface.sample(x - this.x * CHUNK_SIZE, z - this.z * CHUNK_SIZE).height;
  }

  get hasWater(): boolean { return this.water?.visible ?? false; }

  setOrigin(x: number, z: number): void {
    this.mesh.position.set(this.x * CHUNK_SIZE - x, 0, this.z * CHUNK_SIZE - z);
    this.mesh.updateWorldMatrix(false, false);
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.water?.geometry.dispose(); }
}

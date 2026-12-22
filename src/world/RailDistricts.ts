import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, MeshStandardMaterial, Object3D } from 'three';
import type { AirportPlacement } from '../aviation/AirportPlacement';
import { airportClearance } from '../aviation/AirportPlacement';
import { railLocal, railWorld } from '../metro/RailFrame';
import type { MetroLine } from '../metro/MetroLine';
import type { RoadCorridor } from '../road/RoadCorridor';
import { createRng, hashSeed } from './WorldSeed';

const RADIUS = 1400;
const MAX_BUILDINGS = 120;
const districts = {
  residential: { width: 17, length: 16, height: 8, variation: 14, colors: [0xd0b9a4, 0xbca294, 0xc5c7b3] },
  commercial: { width: 20, length: 18, height: 20, variation: 40, colors: [0x8b9ea6, 0xa2b5b8, 0x798f9f] },
  industrial: { width: 28, length: 26, height: 7, variation: 9, colors: [0x889c97, 0xaab1ae, 0x9d8e79] },
} as const;
type DistrictStyle = keyof typeof districts;

interface DistrictBuilding {
  x: number; z: number; base: number; ground: number; width: number; length: number; height: number; color: number; style: DistrictStyle;
}

function gableRoof(): BufferGeometry {
  const vertices = [[-.5, 0, -.5], [.5, 0, -.5], [0, 1, -.5], [-.5, 0, .5], [.5, 0, .5], [0, 1, .5]];
  const faces = [0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4];
  const roof = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(faces.flatMap(index => vertices[index]), 3));
  roof.computeVertexNormals();
  return roof;
}

export function railDistrictBuildings(seed: string, line: MetroLine, airports: readonly AirportPlacement[], corridor: RoadCorridor,
  ground: (x: number, z: number) => number, center: number) {
  const buildings: DistrictBuilding[] = [];
  const density = line.geometry.cityDensity / 100;
  if (!density) return buildings;
  for (const station of line.stationsIn(center - RADIUS, center + RADIUS)) {
    const rng = createRng(hashSeed(`${seed}:rail-district:${station.id}`));
    if (rng() > density) continue;
    const requested = line.geometry.cityStyle;
    const styles = Object.keys(districts) as DistrictStyle[];
    const style = requested === 'mixed' ? styles[hashSeed(`${seed}:district-style:${station.id}`) % styles.length] : requested;
    const district = districts[style];
    const railEdge = line.centerZ(station.x) + line.extraWidth;
    for (let row = 0; row < 4; row++) for (let column = -3; column <= 3; column++) {
      const along = station.x + column * 49 + (rng() - .5) * 10;
      const across = railEdge + 92 + row * 53 + (rng() - .5) * 12;
      const { x, z } = railWorld(along, across);
      const length = district.width + rng() * (style === 'industrial' ? 9 : 16);
      const width = district.length + rng() * (style === 'industrial' ? 13 : 17);
      const height = district.height + rng() * district.variation * (style === 'commercial' && Math.abs(column) < 2 ? 1.15 : 1);
      const color = district.colors[Math.floor(rng() * district.colors.length)];
      if (rng() > .78 || buildings.length === MAX_BUILDINGS) continue;
      const west = x - width / 2, east = x + width / 2, north = z - length / 2, south = z + length / 2;
      if (corridor.overlapsFootprint({ minX: west, maxX: east, minZ: north, maxZ: south }, 12)
        || airportClearance(airports, x, z, width / 2 + 14, length / 2 + 14)) continue;
      const inner = across - width / 2;
      if ([along - length / 2 - 4, along, along + length / 2 + 4].some(px => inner <= line.outerTrackZ(px) + 46
        || !line.geometry.mainOnly && px <= line.turnout + 28 && inner <= line.centerZ(px, 'yard') + 28
        || px >= line.airport.start && px <= line.airport.join && Math.abs(across - line.centerZ(px, 'airport')) < 160)) continue;
      for (const scale of [1, .72]) {
        const w = width * scale, l = length * scale;
        const left = x - w / 2, right = x + w / 2, top = z - l / 2, bottom = z + l / 2;
        const nw = ground(left, top), sw = ground(left, bottom), ne = ground(right, top), se = ground(right, bottom);
        const levels = [nw, sw, ne, se, ground(x, z), ground(left, z), ground(right, z), ground(x, top), ground(x, bottom)];
        const low = Math.min(...levels), high = Math.max(...levels);
        const slope = Math.max(Math.abs(ne - nw) / w, Math.abs(se - sw) / w, Math.abs(sw - nw) / l, Math.abs(se - ne) / l);
        if (!Number.isFinite(high) || slope > .42 || high - low > 13.5) continue;
        buildings.push({ x, z, base: low - .75, ground: high + .08, width: w, length: l, height, color, style });
        break;
      }
    }
  }
  return buildings;
}

export class RailDistricts {
  private readonly root = new Group();
  private readonly geometry = new BoxGeometry();
  private readonly gable = gableRoof();
  private readonly walls = new InstancedMesh(this.geometry, new MeshStandardMaterial({ roughness: .86 }), MAX_BUILDINGS * 2);
  private readonly roofs = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x525f64, roughness: .8 }), MAX_BUILDINGS * 3);
  private readonly pitched = new InstancedMesh(this.gable, new MeshStandardMaterial({ color: 0x816454, roughness: .92 }), MAX_BUILDINGS);
  private readonly base = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x757e7d, roughness: .92 }), MAX_BUILDINGS);
  private readonly windows = new InstancedMesh(this.geometry, new MeshStandardMaterial({ color: 0x456470, roughness: .48, emissive: 0x263a43, emissiveIntensity: .36 }), MAX_BUILDINGS * 20);
  private corridor?: RoadCorridor;
  private center = NaN;

  constructor(parent: Group, private readonly seed: string, private readonly line: MetroLine, private readonly airports: readonly AirportPlacement[]) {
    this.root.name = 'rail-station-districts';
    for (const mesh of [this.walls, this.roofs, this.pitched, this.base, this.windows]) { mesh.count = 0; this.root.add(mesh); }
    parent.add(this.root);
  }

  update(x: number, z: number, origin: { x: number; z: number }, corridor: RoadCorridor, ground: (x: number, z: number) => number, enabled: boolean): void {
    const rail = railLocal(x, z);
    this.root.visible = enabled && this.line.geometry.cityDensity > 0 && rail.x >= this.line.railStart && Math.abs(rail.z - this.line.centerZ(rail.x)) < 1800;
    if (!this.root.visible) return;
    const center = Math.round(rail.x / 350) * 350, anchor = railWorld(center, 0);
    this.root.position.set(anchor.x - origin.x, 0, anchor.z - origin.z);
    if (center === this.center && corridor === this.corridor) return;
    this.center = center;
    this.corridor = corridor;
    const meshes = [this.walls, this.roofs, this.pitched, this.base, this.windows];
    for (const mesh of meshes) mesh.count = 0;
    const matrix = new Object3D(), tint = new Color();
    const put = (mesh: InstancedMesh, x: number, y: number, z: number, width: number, height: number, length: number) => {
      matrix.position.set(x - anchor.x, y, z - anchor.z); matrix.scale.set(width, height, length); matrix.updateMatrix();
      mesh.setMatrixAt(mesh.count++, matrix.matrix);
    };
    for (const { x, z, base, ground: grade, width, length, height, color, style } of railDistrictBuildings(this.seed, this.line, this.airports, corridor, ground, center)) {
      put(this.base, x, (base + grade) / 2, z, width + .35, grade - base, length + .35);
      const bodyHeight = style === 'commercial' ? height * .77 : height;
      this.walls.setColorAt(this.walls.count, tint.setHex(color));
      put(this.walls, x, grade + bodyHeight / 2, z, width, bodyHeight, length);
      if (style === 'residential') {
        put(this.pitched, x, grade + height, z, width + 1.1, Math.min(4.5, width * .24), length + .85);
        put(this.roofs, x - width * .21, grade + height + 3.1, z, 1.2, 3.5, 1.4);
      } else if (style === 'commercial') {
        this.walls.setColorAt(this.walls.count, tint.multiplyScalar(.87));
        put(this.walls, x, grade + (height + bodyHeight) / 2, z, width * .75, height - bodyHeight, length * .78);
        put(this.roofs, x, grade + bodyHeight + .14, z, width + .4, .28, length + .38);
        put(this.roofs, x, grade + height + .5, z, width * .76, 1, length * .80);
      } else {
        put(this.roofs, x, grade + height + .23, z, width + .5, .46, length + .5);
        for (const side of [-1, 1]) put(this.roofs, x + side * width * .22, grade + height + .65, z, width * .18, .7, length * .56);
      }
      const floors = style === 'industrial' ? 1 : Math.min(5, Math.max(2, Math.floor(bodyHeight / 6)));
      for (let level = 0; level < floors; level++) for (const side of [-1, 1]) {
        const y = grade + (level + .62) / floors * bodyHeight;
        put(this.windows, x, y, z + side * length / 2, width * .77, 1.17, .08);
        put(this.windows, x + side * width / 2, y, z, .08, 1.17, length * .77);
      }
    }
    for (const mesh of meshes) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
    if (this.walls.instanceColor) this.walls.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of [this.walls, this.roofs, this.pitched, this.base, this.windows]) { mesh.dispose(); mesh.material.dispose(); }
    this.geometry.dispose();
    this.gable.dispose();
  }
}

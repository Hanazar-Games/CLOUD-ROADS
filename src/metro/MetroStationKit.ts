import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D,
} from 'three';
import { createRng } from '../world/WorldSeed';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { disposeAircraftObject } from '../aviation/aircraft-models.js';

const stationUrl = new URL('../../assets/metro/station-kit.glb', import.meta.url).href;
const required = ['bench-seat', 'bench-frame', 'platform-floor', 'platform-edge', 'platform-tactile', 'wall-panel'] as const;
type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
const themes = [0x167e85, 0xa76b42, 0x416e9d, 0x6a617f, 0x457354, 0xaf5345];

export function stationDesign(seed: number, id: number) {
  const random = createRng(seed ^ Math.imul(id + 1, 0x45d9f3b));
  const theme = Math.floor(random() * themes.length);
  const roof = Math.floor(random() * 3);
  return { theme, color: themes[theme], roof, panelWidth: 4.5 + random() * 1.8 };
}

export function platformSupports(length: number): number[] {
  const posts: number[] = [];
  for (let x = -length / 2 + 19; x < length / 2 - 17; x += 16) if (Math.abs(x) > 3.5) posts.push(x);
  return posts;
}

export function platformBenches(length: number, posts: readonly number[]) {
  const offsets: number[] = [];
  for (let x = -length / 2 + 11; x < length / 2 - 6; x += 16)
    if (Math.abs(x) > 36 && posts.every(post => Math.abs(post - x) > 3.5)) offsets.push(x);
  return offsets;
}

export function bendPlatformMeshes(group: Group, bend: (x: number) => number, rise?: (x: number) => number): void {
  const offsets = new Map<number, number>();
  group.traverse(mesh => {
    if (!(mesh instanceof Mesh) || mesh instanceof InstancedMesh) return;
    const points = mesh.geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const x = mesh.position.x + points.getX(i) * mesh.scale.x;
      if (rise) points.setY(i, points.getY(i) + rise(x) / mesh.scale.y);
      let offset = offsets.get(x);
      if (offset === undefined) { offset = bend(x); offsets.set(x, offset); }
      points.setZ(i, points.getZ(i) + offset / mesh.scale.z);
    }
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
  });
}

export function boardingMarks(doors: readonly number[], side: number, bend?: (x: number) => number) {
  const shape = new BufferGeometry();
  // The centre arrow points away from the train, the smaller arrows towards it.
  shape.setAttribute('position', new Float32BufferAttribute([
    -.59, 0, -.10, .59, 0, -.10, .59, 0, .10, -.59, 0, .10,
    -.13, .002, .065, .13, .002, .065, 0, .002, -.073,
    -.5, .002, -.06, -.32, .002, -.06, -.41, .002, .055,
    .32, .002, -.06, .5, .002, -.06, .41, .002, .055,
  ], 3));
  shape.setAttribute('color', new Float32BufferAttribute([
    ...Array(4).fill([.01, .12, .17]).flat(), ...Array(27).fill(1),
  ], 3));
  shape.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const mesh = new InstancedMesh(shape, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }), doors.length);
  mesh.name = 'metro-boarding-marks';
  const matrix = new Matrix4();
  mesh.scale.z = side;
  for (const [i, x] of doors.entries()) {
    const slope = bend ? bend(x + .5) - bend(x - .5) : 0;
    matrix.makeShear(0, side * slope, 0, 0, 0, 0).setPosition(x, 0, side * (bend?.(x) ?? 0));
    mesh.setMatrixAt(i, matrix);
  }
  mesh.computeBoundingSphere();
  return mesh;
}

export class MetroStationKit {
  private constructor(private readonly source: Group, private readonly parts: ReadonlyMap<string, Part>) {}

  static async load(signal: AbortSignal): Promise<MetroStationKit> {
    const response = await fetch(stationUrl, { signal });
    if (!response.ok) throw new Error(`Station GLB: HTTP ${response.status}`);
    return this.parse(await response.arrayBuffer());
  }

  static async parse(data: ArrayBuffer): Promise<MetroStationKit> {
    const { scene } = await new GLTFLoader().parseAsync(data, '');
    const parts = new Map<string, Part>();
    scene.traverse(object => {
      if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) parts.set(object.name, object as Part);
    });
    for (const name of required) if (!parts.has(name)) {
      disposeAircraftObject(scene);
      throw new Error(`Station GLB: missing mesh ${name}`);
    }
    return new MetroStationKit(scene, parts);
  }

  build(length: number, width: number, underground: boolean, station: number, bend?: (x: number) => number, partialPosts?: readonly number[]): Group {
    const root = new Group(), fixtures = new Group();
    root.name = 'metro-station-details';
    fixtures.name = 'metro-station-fittings';
    const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    const part = (name: typeof required[number], count?: number) => {
      const source = this.parts.get(name)!;
      let material = materials.get(source.material);
      if (!material) {
        material = source.material.clone();
        if (underground) {
          material.emissive.copy(material.color);
          material.emissiveIntensity = name === 'platform-floor' ? .18 : .28;
        }
        materials.set(source.material, material);
      }
      let geometry: BufferGeometry;
      if (bend && (name.startsWith('platform-') || name === 'wall-panel')) {
        source.geometry.computeBoundingBox();
        const { min, max } = source.geometry.boundingBox!;
        geometry = new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z, Math.ceil(length / 4))
          .translate((max.x + min.x) / 2, (max.y + min.y) / 2, (max.z + min.z) / 2);
      } else geometry = source.geometry.clone();
      const mesh = count === undefined ? new Mesh(geometry, material) : new InstancedMesh(geometry, material, count);
      mesh.name = `metro-${name}`;
      mesh.castShadow = name.startsWith('bench'); mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };
    const floor = part('platform-floor');
    floor.scale.set(length, 1, width);
    for (const name of ['platform-edge', 'platform-tactile'] as const) {
      const strip = part(name);
      strip.scale.x = length; strip.position.z = width / 2;
    }
    const offsets = platformBenches(length, partialPosts ?? platformSupports(length));
    const transform = new Object3D();
    for (const name of ['bench-seat', 'bench-frame'] as const) {
      const benches = part(name, offsets.length) as InstancedMesh;
      for (const [index, x] of offsets.entries()) {
        transform.position.set(x, 0, -width / 2 + .68 + (bend?.(x) ?? 0));
        if (bend) transform.rotation.y = -Math.atan(bend(x + .5) - bend(x - .5));
        transform.updateMatrix(); benches.setMatrixAt(index, transform.matrix);
      }
      benches.computeBoundingSphere();
    }
    const trim = new MeshStandardMaterial({ color: themes[station % themes.length], roughness: .38, metalness: .24 });
    const steel = new MeshStandardMaterial({ color: 0x9ba9ab, roughness: .31, metalness: .73 });
    const dark = new MeshStandardMaterial({ color: 0x29383e, roughness: .69 });
    const joints = new MeshStandardMaterial({ color: 0x2d383c, roughness: .9 });
    const light = new MeshBasicMaterial({ color: 0xd4f2ed });
    const add = (material: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z: number, w: number, h: number, l: number) => {
      const mesh = new Mesh(new BoxGeometry(w, h, l, bend ? Math.ceil(w / 4) : 1), material);
      mesh.position.set(x, y, z); fixtures.add(mesh); return mesh;
    };
    if (!partialPosts) for (const side of [-1, 1]) {
      const x = side * (length / 2 - .28);
      for (const z of [-width / 2 + .24, -.35, width / 2 - .94]) add(steel, x, .58, z, .085, 1.16, .085);
      for (const y of [.52, 1.13]) add(steel, x, y, -.35, .085, .08, width - 1.1);
      add(trim, x, .83, -.35, .09, .16, width - 1.1);
    }
    const wallFace = -width / 2 + .16;
    for (const [from, to] of [[-length / 2, -6], [38, length / 2]]) {
      if (to <= from) continue;
      if (underground) {
        const wall = part('wall-panel');
        wall.position.set((from + to) / 2, -.16, wallFace);
        wall.scale.set(to - from, 3.15, .16);
        wall.material.color.lerp(trim.color, .13);
        add(trim, (from + to) / 2, 1.31, wallFace + .01, to - from, .13, .028);
        add(light, (from + to) / 2, 2.82, wallFace + .03, to - from, .055, .085);
      }
      add(steel, (from + to) / 2, .13, wallFace, to - from, .14, .034);
    }
    for (let x = -length / 2 + .75; x < length / 2; x += 1.5) {
      add(joints, x, .001, -.12, .012, .002, width - .30);
    }
    for (const z of [-width * .25, .25]) add(joints, 0, .002, z, length - .1, .002, .012);
    let glass: MeshStandardMaterial | undefined;
    for (const x of offsets) {
      const back = -width / 2 + .04, roof = underground ? 3.62 : 3.76;
      for (const dx of [-.74, .74]) add(steel, x + dx, .68, back + .39, .05, .6, .05).rotation.x = -.12;
      for (const h of [.73, .89]) add(trim, x, h, back + .43 - (h - .73) * .12, 1.8, .13, .06).rotation.x = -.12;
      for (const dx of [-.9, -.3, .3, .9]) {
        add(steel, x + dx, .57, back + .8, .036, .2, .045);
        add(dark, x + dx, .68, back + .64, .054, .05, .38);
      }
      for (const dx of [-1.22, 1.22])
        add(steel, x + dx, roof + .11, -width / 4 - .1, .055, .09, width / 2);
      add(steel, x, roof + .025, -.25, 3.25, .10, .38);
      add(light, x, roof - .031, -.25, 3.05, .025, .21);
      add(trim, x + 2.35, .40, -width / 2 + .65, .39, .79, .39);
      add(dark, x + 2.35, .79, -width / 2 + .65, .31, .08, .31);
      add(steel, x + 2.35, .92, -width / 2 + .65, .47, .055, .45);
      if (underground) {
        for (const edge of [-2.8, 2.8]) add(steel, x + edge, 1.44, wallFace, .022, 2.9, .04);
      } else {
        glass ??= new MeshStandardMaterial({ color: 0x83aeb5, roughness: .23, metalness: .12,
          transparent: true, opacity: .23, depthWrite: false, side: DoubleSide });
        const pane = wallFace + .04;
        add(glass, x, 1.43, pane, 3.06, 1.65, .025);
        for (const edge of [-1.55, 1.55]) add(steel, x + edge, 1.19, pane, .065, 2.36, .065);
        add(trim, x, 2.37, pane, 3.16, .085, .08);
        for (const h of [1.32, 1.43]) add(trim, x, h, pane + .016, 3.06, .045, .008);
      }
    }
    const lip = width / 2;
    add(steel, 0, -.018, lip, length, .055, .026);
    add(dark, 0, .011, lip - .067, length, .004, .086);
    const lights = new InstancedMesh(new BoxGeometry(.44, .006, .043), light, Math.floor(length / 2));
    lights.name = 'metro-platform-edge-lights';
    for (let i = 0; i < lights.count; i++) {
      const x = (i - (lights.count - 1) / 2) * 2;
      transform.position.set(x, .014, lip - .067 + (bend?.(x) ?? 0));
      transform.rotation.y = bend ? -Math.atan(bend(x + .5) - bend(x - .5)) : 0;
      transform.updateMatrix();
      lights.setMatrixAt(i, transform.matrix);
    }
    lights.computeBoundingSphere();
    root.add(lights);
    const count = Math.floor(length / .28), bumps = new InstancedMesh(new CylinderGeometry(.023, .023, .009, 6),
      new MeshStandardMaterial({ color: 0xd3b057, roughness: .72 }), count * 2);
    bumps.name = 'metro-tactile-studs';
    transform.rotation.y = 0;
    for (let index = 0; index < count; index++) for (let row = 0; row < 2; row++) {
      const x = -length / 2 + (index + .5) * length / count;
      transform.position.set(x, .012, width / 2 - .46 - row * .25 + (bend?.(x) ?? 0));
      transform.updateMatrix(); bumps.setMatrixAt(index * 2 + row, transform.matrix);
    }
    bumps.receiveShadow = true; bumps.computeBoundingSphere(); root.add(bumps);
    root.add(batchMeshes(fixtures));
    for (const mesh of fixtures.children) if (mesh instanceof Mesh && mesh.material === glass) {
      mesh.name = 'metro-platform-windbreak';
      mesh.castShadow = mesh.receiveShadow = false;
    }
    if (bend) bendPlatformMeshes(root, bend);
    return root;
  }

  dispose(): void { disposeAircraftObject(this.source); }
}

import {
  BoxGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, type BufferGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { disposeAircraftObject } from '../aviation/aircraft-models.js';

const stationUrl = new URL('../../assets/metro/station-kit.glb', import.meta.url).href;
const required = ['bench-seat', 'bench-frame', 'platform-floor', 'platform-edge', 'platform-tactile', 'wall-panel'] as const;
type Part = Mesh<BufferGeometry, MeshStandardMaterial>;
const themes = [0x267e86, 0x9b7155, 0x3a658c];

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

  build(length: number, width: number, underground: boolean, station: number): Group {
    const root = new Group(), fixtures = new Group();
    root.name = 'metro-station-details';
    fixtures.name = 'metro-station-fittings';
    const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    const part = (name: typeof required[number], count?: number) => {
      const source = this.parts.get(name)!;
      let material = materials.get(source.material);
      if (!material) { material = source.material.clone(); materials.set(source.material, material); }
      const geometry = source.geometry.clone();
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
    const offsets: number[] = [];
    for (let x = -length / 2 + 12; x < length / 2 - 4; x += 14) if (x < -6 || x > 38) offsets.push(x);
    const transform = new Object3D();
    for (const name of ['bench-seat', 'bench-frame'] as const) {
      const benches = part(name, offsets.length) as InstancedMesh;
      for (const [index, x] of offsets.entries()) {
        transform.position.set(x, 0, -width / 2 + .68);
        transform.updateMatrix(); benches.setMatrixAt(index, transform.matrix);
      }
      benches.computeBoundingSphere();
    }
    const trim = new MeshStandardMaterial({ color: themes[station % themes.length], roughness: .38, metalness: .24 });
    const steel = new MeshStandardMaterial({ color: 0x9ba9ab, roughness: .31, metalness: .73 });
    const dark = new MeshStandardMaterial({ color: 0x29383e, roughness: .69 });
    const joints = new MeshStandardMaterial({ color: 0x2d383c, roughness: .9 });
    const light = new MeshBasicMaterial({ color: 0xd4f2ed });
    const boarding = new MeshBasicMaterial({ color: 0x81bcc1 });
    const add = (material: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z: number, w: number, h: number, l: number) => {
      const mesh = new Mesh(new BoxGeometry(w, h, l), material);
      mesh.position.set(x, y, z); fixtures.add(mesh); return mesh;
    };
    for (const [from, to] of [[-length / 2, -6], [38, length / 2]]) {
      if (to <= from) continue;
      if (underground) {
        const wall = part('wall-panel');
        wall.position.set((from + to) / 2, -.16, -width / 2);
        wall.scale.set(to - from, 3.15, 1);
        wall.material.color.lerp(trim.color, .13);
        add(trim, (from + to) / 2, 1.98, -width / 2 + .02, to - from, .13, .028);
      }
      add(steel, (from + to) / 2, .13, -width / 2 + .02, to - from, .14, .034);
    }
    for (let x = -length / 2 + .75; x < length / 2; x += 1.5) {
      add(joints, x, .001, -.12, .012, .002, width - .30);
    }
    for (const z of [-width * .25, .25]) add(joints, 0, .002, z, length - .1, .002, .012);
    for (const x of offsets) {
      for (const side of [-1, 1]) {
        add(boarding, x + side * .65, .005, width / 2 - .91, .052, .008, .46);
        add(boarding, x + side * .44, .005, width / 2 - 1.13, .46, .008, .05);
      }
      const back = -width / 2 + .04, roof = underground ? 3.62 : 3.76;
      add(steel, x, roof + .025, -.25, 3.25, .10, .38);
      add(light, x, roof - .031, -.25, 3.05, .025, .21);
      add(trim, x + 2.35, .40, -width / 2 + .65, .39, .79, .39);
      add(dark, x + 2.35, .79, -width / 2 + .65, .31, .08, .31);
      add(steel, x + 2.35, .92, -width / 2 + .65, .47, .055, .45);
      if (underground) {
        for (const edge of [-2.8, 2.8]) add(steel, x + edge, 1.44, back + .014, .022, 2.9, .04);
      } else {
        const glass = new MeshStandardMaterial({ color: 0x83aeb5, roughness: .23, metalness: .12,
          transparent: true, opacity: .23, depthWrite: false, side: DoubleSide });
        const screen = new Mesh(new BoxGeometry(3.0, 1.65, .025), glass);
        screen.position.set(x, 1.43, back); screen.name = 'metro-platform-windbreak'; root.add(screen);
        for (const edge of [-1.55, 1.55]) add(steel, x + edge, 1.19, back, .065, 2.36, .065);
        add(trim, x, 2.37, back, 3.16, .085, .08);
      }
    }
    const count = Math.floor(length / .28), bumps = new InstancedMesh(new CylinderGeometry(.023, .023, .009, 6),
      new MeshStandardMaterial({ color: 0xd3b057, roughness: .72 }), count * 2);
    bumps.name = 'metro-tactile-studs';
    for (let index = 0; index < count; index++) for (let row = 0; row < 2; row++) {
      transform.position.set(-length / 2 + (index + .5) * length / count, .012, width / 2 - .46 - row * .25);
      transform.updateMatrix(); bumps.setMatrixAt(index * 2 + row, transform.matrix);
    }
    bumps.receiveShadow = true; bumps.computeBoundingSphere(); root.add(bumps);
    root.add(batchMeshes(fixtures));
    return root;
  }

  dispose(): void { disposeAircraftObject(this.source); }
}

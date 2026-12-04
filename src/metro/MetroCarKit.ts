import {
  BoxGeometry, CanvasTexture, DynamicDrawUsage, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchMeshes } from '../aviation/model-utils.js';

const kitUrl = new URL('../../assets/metro/metro-car-kit.glb', import.meta.url).href;
const partNames = ['nose', 'roof', 'destination', 'headlamps', 'door-frame', 'windscreen', 'window', 'door-window', 'sill',
  'bogie', 'wheelset', 'floor', 'roof-equipment', 'seat-bay', 'grab-pole', 'gangway'] as const;
type Part = typeof partNames[number];
type PartMesh = Mesh<BufferGeometry, MeshStandardMaterial>;

export interface MetroDoors {
  panels: { mesh: InstancedMesh; x: number; y: number; width: number; height: number; depth: number }[];
  centers: number[];
  halfWidth: number;
  position: number;
}

export interface MetroCarDetails {
  doors: MetroDoors;
  wheelsets: PartMesh[];
  lamps: { mesh: PartMesh; side: number; head: MeshStandardMaterial; tail: MeshStandardMaterial }[];
}

export class MetroCarKit {
  private readonly materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  private readonly movingGeometry = new Map<Part, BufferGeometry>();
  private tailLamp?: MeshStandardMaterial;
  private headsign?: MeshBasicMaterial;
  private routeSign?: MeshBasicMaterial;

  private constructor(private readonly parts: ReadonlyMap<Part, PartMesh>) {}

  static async load(signal: AbortSignal): Promise<MetroCarKit> {
    const response = await fetch(kitUrl, { signal });
    if (!response.ok) throw new Error(`Metro GLB: HTTP ${response.status}`);
    return this.parse(await response.arrayBuffer());
  }

  static async parse(data: ArrayBuffer): Promise<MetroCarKit> {
    const { scene } = await new GLTFLoader().parseAsync(data, '');
    const parts = new Map<Part, PartMesh>();
    for (const name of partNames) {
      const object = scene.getObjectByName(name);
      if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) throw new Error(`Metro GLB: missing mesh ${name}`);
      parts.set(name, object as PartMesh);
    }
    return new MetroCarKit(parts);
  }

  // The scene owns the current formation's copies. Disposing it releases the GPU resources.
  beginFormation(): void {
    this.materials.clear();
    this.movingGeometry.clear();
    this.tailLamp = undefined;
    this.headsign = undefined;
    this.routeSign = undefined;
  }

  private material(name: Part): MeshStandardMaterial {
    const source = this.parts.get(name)!.material;
    let material = this.materials.get(source);
    if (!material) { material = source.clone(); this.materials.set(source, material); }
    return material;
  }

  private geometry(name: Part, moving: boolean): BufferGeometry {
    const source = this.parts.get(name)!.geometry;
    if (!moving) return source.clone();
    let geometry = this.movingGeometry.get(name);
    if (!geometry) { geometry = source.clone(); this.movingGeometry.set(name, geometry); }
    return geometry;
  }

  private mesh(name: Part, moving = false): PartMesh {
    const mesh = new Mesh(this.geometry(name, moving), this.material(name));
    mesh.name = `metro-glb-${name}`;
    return mesh;
  }

  private place(group: Group, part: Part, z: number, stretch = 1, reverse = false): PartMesh {
    const mesh = this.mesh(part);
    mesh.position.z = z;
    mesh.scale.z = stretch;
    if (reverse) mesh.rotation.y = Math.PI;
    group.add(mesh);
    return mesh;
  }

  private box(group: Group, material: MeshStandardMaterial, x: number, y: number, z: number, width: number, height: number, length: number): void {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  }

  buildCar(root: Group, length: number, centers: number[], width: number, cabEnds: readonly number[]): MetroCarDetails {
    const opaque = new Group(), glass = new Group();
    opaque.name = 'metro-glb-body';
    glass.name = 'metro-glb-glazing';
    const paint = new MeshStandardMaterial({ color: 0xd0dbdc, metalness: .24, roughness: .37, emissive: 0x223235, emissiveIntensity: .21 });
    const gasket = new MeshStandardMaterial({ color: 0x203239, roughness: .78 });
    const teal = new MeshStandardMaterial({ color: 0x138580, roughness: .38, metalness: .2 });
    const cabinLight = new MeshStandardMaterial({ color: 0xd2e6dc, emissive: 0xc3e0cd, emissiveIntensity: .48 });
    const lining = new MeshStandardMaterial({ color: 0xabbdbb, roughness: .55, emissive: 0x6e8986, emissiveIntensity: .43 });
    const cushions = new MeshStandardMaterial({ color: 0x297475, roughness: .69, emissive: 0x194548, emissiveIntensity: .4 });
    const westCab = cabEnds.includes(1), eastCab = cabEnds.includes(-1);
    const lo = -length / 2, hi = length / 2;
    const first = lo + (eastCab ? .3 : 0), last = hi - (westCab ? .3 : 0);
    const midpoint = (first + last) / 2, span = last - first;
    const wheelsets: PartMesh[] = [], lamps: MetroCarDetails['lamps'] = [];

    for (const part of ['roof', 'sill', 'floor'] as const) this.place(opaque, part, midpoint, span);
    for (const location of [-.31, 0, .31]) this.place(opaque, 'roof-equipment', length * location);
    for (const side of [-1, 1]) {
      const bogie = side * length * .31;
      this.place(opaque, 'bogie', bogie);
      for (const offset of [-1.1, 1.1]) {
        const wheelset = this.mesh('wheelset', true);
        wheelset.position.set(0, .42, bogie + offset);
        wheelset.castShadow = true;
        wheelsets.push(wheelset);
        root.add(wheelset);
      }
      if (cabEnds.includes(side)) {
        const end = side * length / 2, reversed = side > 0;
        this.place(opaque, 'nose', end, 1, reversed);
        this.place(opaque, 'destination', end, 1, reversed);
        this.place(glass, 'windscreen', end, 1, reversed);
        this.box(opaque, gasket, 0, 2.00, end + side * .005, 2.59, .084, .04);
        this.box(opaque, teal, 0, 1.81, end + side * .012, 2.51, .195, .045);
        this.box(opaque, gasket, 0, 1.035, end + side * .006, 2.42, .1, .034);
        for (const across of [-1, 1]) {
          this.box(opaque, gasket, across * 1.224, 2.57, end - side * .021, .082, 1.15, .07);
          this.box(opaque, gasket, across * 1.15, 1.415, end - side * .024, .34, .205, .039);
        }
        this.addHeadsign(root, end, side);
        const lights = this.mesh('headlamps', true);
        const head = lights.material;
        if (!this.tailLamp) {
          this.tailLamp = head.clone();
          this.tailLamp.color.setHex(0xba231b);
          this.tailLamp.emissive.setHex(0xfc3329);
        }
        lights.position.z = end;
        lights.rotation.y = reversed ? Math.PI : 0;
        lamps.push({ mesh: lights, side, head, tail: this.tailLamp });
        root.add(lights);
      } else {
        const end = side * (length / 2 - .045);
        this.box(opaque, paint, 0, 3.23, end, 2.89, .24, .09);
        this.box(opaque, gasket, 0, 1.13, end, 1.48, .1, .14);
        for (const across of [-1, 1]) {
          this.box(opaque, paint, across * 1.10, 2.16, end, .69, 2.14, .09);
          const jamb = this.place(opaque, 'gangway', end + side * .11, .4, side > 0);
          jamb.scale.x = .12;
          jamb.position.x = across * .79;
        }
      }
    }
    this.box(opaque, lining, 0, 3.33, midpoint, 2.76, .055, span);
    for (const side of [-1, 1]) this.box(opaque, cabinLight, side * .48, 3.289, midpoint, .074, .029, span - cabEnds.length * 1.7);
    const halfWidth = width / 2;
    for (let i = 0; i <= centers.length; i++) {
      const start = i === 0 ? first : centers[i - 1] + halfWidth, end = i === centers.length ? last : centers[i] - halfWidth;
      const bay = end - start, center = (start + end) / 2;
      for (const side of [-1, 1]) {
        this.box(opaque, paint, side * 1.416, 1.56, center, .068, .88, bay);
        this.box(opaque, teal, side * 1.454, 1.80, center, .024, .16, bay);
        this.box(opaque, paint, side * 1.416, 3.174, center, .068, .354, bay);
        const windows = Math.ceil(bay / 2.9), pitch = bay / windows;
        for (let slot = 0; slot < windows; slot++) {
          const pillar = start + slot * pitch;
          const windowCenter = pillar + pitch / 2;
          this.box(opaque, paint, side * 1.416, 2.50, pillar + .054, .068, 1, .108);
          this.box(opaque, gasket, side * 1.45, 2.019, windowCenter, .029, .039, pitch - .11);
          this.box(opaque, gasket, side * 1.45, 2.979, windowCenter, .029, .039, pitch - .11);
          this.place(glass, 'window', windowCenter, pitch - .14, side > 0);
        }
        this.box(opaque, paint, side * 1.416, 2.50, end - .042, .068, 1, .084);
      }
      const seatStart = Math.max(start + .16, eastCab ? lo + 2.25 : lo);
      const seatEnd = Math.min(end - .16, westCab ? hi - 2.25 : hi);
      const seatLength = seatEnd - seatStart;
      if (seatLength > .75) {
        this.place(opaque, 'seat-bay', (seatStart + seatEnd) / 2, seatLength);
        const seats = Math.max(1, Math.round(seatLength / .49)), pitch = seatLength / seats;
        for (let seat = 0; seat < seats; seat++) {
          const z = seatStart + (seat + .5) * pitch;
          for (const side of [-1, 1]) {
            this.box(opaque, cushions, side * 1.123, 1.595, z, .361, .053, pitch - .028);
            this.box(opaque, cushions, side * 1.306, 1.807, z, .058, .399, pitch - .027);
          }
        }
      }
    }
    for (const center of centers) {
      this.place(opaque, 'grab-pole', center);
      for (const side of [-1, 1]) {
        this.box(opaque, gasket, side * 1.42, 3.191, center, .097, .322, width);
        this.box(opaque, cabinLight, side * 1.45, 3.19, center, .025, .048, Math.min(.38, width * .5));
        this.addRouteSign(opaque, center, side, width);
      }
      for (const offset of [-1, 1]) {
        const z = center + offset * halfWidth / 2;
        for (const [part, group] of [['door-frame', opaque], ['door-window', glass]] as const) {
          const panel = this.place(group, part, z, halfWidth - .008, true);
          panel.position.x = 1.48;
        }
      }
    }

    const panels = (['door-frame', 'door-window'] as const).map((name, index) => {
      const mesh = new InstancedMesh(this.geometry(name, true), this.material(name), centers.length * 2);
      mesh.name = index === 0 ? 'metro-sliding-doors' : 'metro-door-windows';
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      root.add(mesh);
      return { mesh, x: -1.48, y: 0, width: 1, height: 1, depth: halfWidth - .008 };
    });
    root.add(batchMeshes(opaque), batchMeshes(glass));
    for (const panel of glass.children) panel.castShadow = false;
    return { doors: { panels, centers, halfWidth, position: -1 }, wheelsets, lamps };
  }

  private addHeadsign(root: Group, end: number, side: number): void {
    if (typeof document === 'undefined') return;
    if (!this.headsign) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 42;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#0b201d'; ctx.fillRect(0, 0, 512, 42);
      ctx.fillStyle = '#7af5ce'; ctx.font = '600 31px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('1  云海地铁', 256, 22);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      this.headsign = new MeshBasicMaterial({ map: texture, toneMapped: false });
    }
    const screen = new Mesh(new PlaneGeometry(1.85, .13), this.headsign);
    screen.position.set(0, 3.24, end + side * .006);
    if (side < 0) screen.rotation.y = Math.PI;
    root.add(screen);
  }

  private addRouteSign(root: Group, z: number, side: number, width: number): void {
    if (typeof document === 'undefined') return;
    if (!this.routeSign) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 108;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#12313a'; ctx.fillRect(0, 0, 512, 108);
      ctx.fillStyle = '#67d2b9'; ctx.fillRect(55, 29, 402, 6);
      ctx.textAlign = 'center'; ctx.font = '600 28px system-ui, sans-serif';
      for (const [index, name] of ['山路口', '云海中央', '机场西'].entries()) {
        const position = 74 + index * 182;
        ctx.beginPath(); ctx.arc(position, 32, 9, 0, Math.PI * 2); ctx.fillStyle = '#a6f8e2'; ctx.fill();
        ctx.fillStyle = '#eff9f7'; ctx.fillText(name, position, 79);
      }
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      this.routeSign = new MeshBasicMaterial({ map: texture, toneMapped: false });
    }
    const sign = new Mesh(new PlaneGeometry(Math.min(1.04, width - .055), .19), this.routeSign);
    sign.position.set(side * 1.368, 3.173, z);
    sign.rotation.y = -side * Math.PI / 2;
    root.add(sign);
  }
}

import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedMesh,
  Float32BufferAttribute, MathUtils, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Shape, SRGBColorSpace, TorusGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { translate, type Language } from '../i18n/Localization';
import { detailSurface } from '../render/SurfaceDetail';
import type { MetroAutopilot } from './MetroAutopilot';
import type { MetroStation } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';
import { RouteDisplay } from './RouteDisplay';
import { cabPartitionDepth, DEFAULT_METRO_MODEL, METRO_NOSE_DEPTH, METRO_ROOF_COLORS, RAIL_BOGIE_FRACTION, type MetroModelId, type RailAppearance } from './MetroConfig';
import { vintageWindshield } from './MetroWindshield';
import { createMetroNose, hasMetroNose, vintageLamps, type MetroLamps } from './MetroNose';

const kitUrl = new URL('../../assets/metro/metro-car-kit.glb', import.meta.url).href;
const fleetUrls: Partial<Record<MetroModelId, string>> = {
  vintage: new URL('../../assets/metro/vintage-cab.glb', import.meta.url).href,
  express: new URL('../../assets/metro/express-cab.glb', import.meta.url).href,
};
export const metroCarProfiles = {
  steel: { body: 0xb8babc, lower: 0x939a9e, band: 0x283c50, interior: 0xe1c9a3, seats: 0xb35627,
    sill: 2.02, windowTop: 2.81, wallTop: 3.35, ceiling: 3.29, ceilingWidth: 2.76 },
  jade: { body: 0xe3dfcc, lower: 0x284e45, band: 0xd2a743, interior: 0xd7cdb7, seats: 0x376351,
    sill: 1.96, windowTop: 2.94, wallTop: 3.35, ceiling: 3.32, ceilingWidth: 2.76 },
  vista: { body: 0xf3e4ce, lower: 0x33485e, band: 0xe45e46, interior: 0xe2d7c6, seats: 0x325f7d,
    sill: 1.73, windowTop: 3.12, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  maglev: { body: 0xe0eff6, lower: 0x263b50, band: 0x0bd8ed, interior: 0xcddfea, seats: 0x37527a,
    sill: 1.87, windowTop: 3.05, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  standard: { body: 0xd0dbdc, lower: 0xd0dbdc, band: 0x138580, interior: 0xabbdbb, seats: 0x297475,
    sill: 2, windowTop: 2.999, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  vintage: { body: 0xd9bf95, lower: 0xa9362e, band: 0xe6b663, interior: 0xc8af8e, seats: 0x693a38,
    sill: 2.08, windowTop: 2.72, wallTop: 3.10, ceiling: 3.18, ceilingWidth: 2.38 },
  express: { body: 0xdde8ec, lower: 0x435668, band: 0x32d2cd, interior: 0xb6c9d0, seats: 0x356c72,
    sill: 1.98, windowTop: 2.93, wallTop: 3.16, ceiling: 3.28, ceilingWidth: 2.48 },
  airport: { body: 0xdae5ea, lower: 0xa5bbc6, band: 0x267baf, interior: 0xc5d3d9, seats: 0x2f527e,
    sill: 2.02, windowTop: 2.9, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  mountain: { body: 0xb8c9a6, lower: 0x4c6959, band: 0xb18c47, interior: 0xc6c8ae, seats: 0x5b735d,
    sill: 1.84, windowTop: 3.04, wallTop: 3.36, ceiling: 3.33, ceilingWidth: 2.76 },
  urban: { body: 0xdedee8, lower: 0x483c59, band: 0x895bc2, interior: 0xd2ccd9, seats: 0x604077,
    sill: 1.91, windowTop: 2.93, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  rapid: { body: 0xaec6d4, lower: 0x334556, band: 0xe88534, interior: 0xc0d1db, seats: 0x3c596e,
    sill: 1.82, windowTop: 3.03, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  coastal: { body: 0xe4e9e3, lower: 0x376467, band: 0xb67c46, interior: 0xd5e3dc, seats: 0x376e67,
    sill: 1.79, windowTop: 3.04, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
  intercity: { body: 0xb5b4cd, lower: 0x33324d, band: 0x6868bc, interior: 0xcbd1db, seats: 0x4d4d7a,
    sill: 1.87, windowTop: 3.02, wallTop: 3.35, ceiling: 3.33, ceilingWidth: 2.76 },
} as const;
const partNames = ['roof', 'door-frame', 'window', 'door-window', 'sill',
  'bogie', 'wheelset', 'floor', 'roof-equipment', 'gangway'] as const;
type PartMesh = Mesh<BufferGeometry, MeshStandardMaterial>;

export interface MetroDoors {
  panels: { mesh: InstancedMesh; x: number; y: number; width: number; height: number; depth: number }[];
  centers: number[];
  halfWidth: number;
  position: number;
  bank?: Group;
  indicator?: MeshBasicMaterial;
}

export function saloonLights(group: Group, light: MeshBasicMaterial | MeshStandardMaterial,
  left: number, right: number, ceiling: number, rim?: MeshStandardMaterial) {
  const count = Math.ceil((right - left) / (rim ? 1.55 : 2));
  const bezel = rim && new CylinderGeometry(.136, .136, .035, 12);
  const lens = rim ? new CylinderGeometry(.101, .112, .024, 12) : new CircleGeometry(.115, 6).rotateX(Math.PI / 2);
  for (const x of [-.71, .71]) for (let i = 0; i < count; i++) {
    const z = left + (i + .5) * (right - left) / count;
    if (bezel) {
      const ring = new Mesh(bezel, rim);
      ring.position.set(x, ceiling - .046, z);
      group.add(ring);
    }
    const lamp = new Mesh(lens, light);
    lamp.position.set(x, ceiling - (rim ? .071 : .012), z);
    group.add(lamp);
  }
}

export function doorBank(root: Group, centers: number[], width: number, header: number, interior = true) {
  const bank = new Group(), lamps = new Group();
  bank.name = 'metro-door-bank';
  lamps.name = 'metro-door-lights';
  const indicator = new MeshBasicMaterial({ color: 0x33484b, toneMapped: false });
  const lens = new CircleGeometry(.048, 8).rotateY(-Math.PI / 2);
  const marker = new CircleGeometry(.028, 6).rotateX(-Math.PI / 2);
  for (const z of centers) {
    for (const offset of [-.18, 0, .18]) {
      const lamp = new Mesh(lens, indicator);
      lamp.position.set(-1.505, header, z + offset);
      lamps.add(lamp);
    }
    for (const side of [-1, 1]) {
      if (interior) {
        const inner = new Mesh(lens, indicator);
        inner.rotation.y = Math.PI;
        inner.position.set(-1.35, header, z + side * (width / 2 - .075));
        lamps.add(inner);
      }
      const step = new Mesh(marker, indicator);
      step.position.set(-1.517, 1.152, z + side * width * .4);
      lamps.add(step);
    }
  }
  bank.add(batchMeshes(lamps));
  root.add(bank);
  return { bank, indicator };
}

export interface MetroCarDetails {
  doors: MetroDoors;
  wheelsets: PartMesh[];
  lamps: MetroLamps[];
}

function saloonSurface(material: MeshStandardMaterial, kind: 'concrete' | 'paint') {
  material.vertexColors = true;
  // Baked lamp fill keeps the inlay and seat colours under cover without a light per car.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * .24;
    `);
  };
  detailSurface(material, kind);
}

function wheelsetGeometry(source: BufferGeometry): BufferGeometry {
  const wheels = source.clone(), position = wheels.attributes.position;
  // The kit's inner wheel faces sit on the rail centreline. Extend only the inside of each tread.
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    if (Math.abs(x) < .75) position.setX(i, Math.sign(x) * .675);
  }
  const parts: BufferGeometry[] = [];
  function add(part: BufferGeometry, shade: number) {
    part.deleteAttribute('uv');
    part.setAttribute('color', new Float32BufferAttribute(new Float32Array(part.attributes.position.count * 3).fill(shade), 3));
    parts.push(part);
  }
  add(wheels, .75);
  add(new CylinderGeometry(.078, .078, 2.3, 12).rotateZ(Math.PI / 2), .58);
  for (const side of [-1, 1]) {
    const angle = -side * Math.PI / 2;
    const ring = (profile: number[][]) => new LatheGeometry(profile.map(([x, r]) => new Vector2(r, x)), 28).rotateZ(angle);
    add(ring([[.677, .38], [.647, .419], [.651, .443], [.666, .445], [.675, .42]]), 1.16);
    add(ring([[.784, .375], [.803, .361], [.803, .276], [.784, .266]]), 1.48);
    add(new CylinderGeometry(.142, .154, .086, 16).rotateZ(angle).translate(side * .826, 0, 0), .54);
    for (let i = 0; i < 4; i++) {
      const theta = i * Math.PI / 2;
      add(new CylinderGeometry(.018, .018, .016, 6).rotateZ(angle)
        .translate(side * .876, .109 * Math.sin(theta), .109 * Math.cos(theta)), 1.38);
    }
  }
  return mergeGeometries(parts)!;
}

function seatShell() {
  const contour = new Shape();
  contour.moveTo(.885, 1.515);
  contour.quadraticCurveTo(.866, 1.63, .985, 1.604);
  contour.lineTo(1.17, 1.572);
  contour.quadraticCurveTo(1.246, 1.567, 1.251, 1.677);
  contour.lineTo(1.292, 2.008);
  contour.quadraticCurveTo(1.309, 2.063, 1.356, 2.012);
  contour.lineTo(1.305, 1.601);
  contour.quadraticCurveTo(1.29, 1.49, 1.167, 1.495);
  contour.closePath();
  const raw = new ExtrudeGeometry(contour, { depth: 1, steps: 4, curveSegments: 3, bevelSegments: 1, bevelSize: .008, bevelThickness: .017 })
    .translate(0, 0, -.5);
  raw.deleteAttribute('normal').deleteAttribute('uv').clearGroups();
  const shell = mergeVertices(raw);
  raw.dispose();
  const vertices = shell.attributes.position, colours = [];
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    const rim = Math.min(1, 4 * z * z), back = MathUtils.smoothstep(y, 1.59, 1.81);
    vertices.setXY(i, x - .027 * rim * back, y + .024 * rim * (1 - back) * MathUtils.smoothstep(y, 1.5, 1.57));
    const seam = MathUtils.smoothstep(Math.abs(z), .5, .517);
    const shade = (.54 + .52 * MathUtils.smoothstep(y, 1.51, 1.62)) * (1 + .14 * rim - .59 * seam);
    colours.push(shade, shade, shade);
  }
  shell.setAttribute('color', new Float32BufferAttribute(colours, 3));
  shell.computeVertexNormals();
  return shell;
}

function finishFloor(group: Group, floor: PartMesh, centers: number[], halfWidth: number, benches: [number, number][]) {
  const { geometry, material } = floor;
  const { normal, position } = geometry.attributes;
  // Keep the GLB edges and underside, replacing only the top so inlays never overlap it.
  geometry.setIndex(Array.from(geometry.index!.array).filter(i => normal.getY(i) < .99));
  geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(position.count * 3).fill(1), 3));
  geometry.computeBoundingBox();
  const { x: edge, y: top } = geometry.boundingBox!.max;
  const start = floor.position.z - floor.scale.z / 2, end = start + floor.scale.z;
  const cuts = [0, .56, .74, .94, 1.12, 1.155, 1.165, 1.235, 1.245, edge];
  const xs = [...cuts.slice(1).reverse().map(x => -x), ...cuts];
  const rows = new Set([start, end]);
  for (const z of centers) for (const side of [-1, 1]) {
    rows.add(z + side * halfWidth);
    rows.add(z + side * (halfWidth - .025));
  }
  for (const [a, b] of benches) for (const z of [a - .09, a + .2, b - .2, b + .09]) rows.add(z);
  const zs = [...rows].sort((a, b) => a - b);
  const surface = new PlaneGeometry(1, 1, xs.length - 1, zs.length - 1).rotateX(-Math.PI / 2);
  surface.deleteAttribute('uv');
  const colours = [];
  let i = 0;
  for (const z of zs) {
    const door = centers.some(center => Math.abs(z - center) < halfWidth - .01);
    const bench = benches.some(([a, b]) => z >= a && z <= b);
    for (const x of xs) {
      const d = Math.abs(x);
      surface.attributes.position.setXYZ(i++, x, top, z);
      const shade = 1 - .27 * MathUtils.smoothstep(d, 1.12, edge) - (bench ? .59 : .08) * MathUtils.smoothstep(d, .56, 1.12);
      if (door && d > 1.16 && d < 1.24) colours.push(3.9, 1.82, .33);
      else colours.push(shade, shade, shade);
    }
  }
  surface.setAttribute('color', new Float32BufferAttribute(colours, 3));
  group.add(new Mesh(surface, material));
}

export function maglevSuspension(start: number, end: number, panel: MeshStandardMaterial, trim: MeshStandardMaterial, detailed: boolean): Group {
  const root = new Group(), span = end - start, center = (start + end) / 2;
  root.name = 'maglev-suspension';
  const skirt = new MeshStandardMaterial({ color: 0x192e42, metalness: .53, roughness: .33 });
  const line = new MeshBasicMaterial({ color: trim.color });
  const part = (material: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z: number, w: number, h: number, l: number) => {
    const mesh = new Mesh(new BoxGeometry(w, h, l), material);
    mesh.position.set(x, y, z); root.add(mesh);
  };
  part(skirt, 0, .79, center, 2.55, .58, span);
  const segments = Math.ceil(span / 2.6), pitch = span / segments;
  for (const side of [-1, 1]) {
    part(skirt, side * 1.26, .66, center, .30, .74, span - .14);
    part(line, side * 1.42, .46, center, .022, .045, span - .28);
    for (let i = 0; i < segments; i++) {
      const z = start + (i + .5) * pitch;
      part(panel, side * 1.38, .84, z, .12, .58, pitch - .046);
      part(skirt, side * .72, .34, z, .44, .39, pitch - .082);
      if (detailed) for (let j = -2; j <= 2; j++) part(skirt, side * 1.446, .84, z + j * .095, .019, .23, .042);
    }
  }
  return batchMeshes(root);
}

function routeLabel(stop: MetroStation, language: Language) {
  if (stop.id === -1 && (language === 'en' || language === 'es')) return language === 'en' ? 'Airport' : 'Aeropuerto';
  return translate(stop.name, language);
}

function createRouteSign(ctx: CanvasRenderingContext2D) {
  const texture = new CanvasTexture(ctx.canvas);
  texture.colorSpace = SRGBColorSpace;
  const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
  const route = new RouteDisplay();
  let direction = 0;
  let language: Language;
  const colors: string[] = [];
  function update(train: MetroPhysics, driver?: MetroAutopilot) {
    const previous = route.stops;
    const { stops, active, bypass } = route.update(train, driver);
    const currentLanguage = (document.documentElement?.lang || 'zh-CN') as Language;
    let redraw = previous !== stops || direction !== train.direction || language !== currentLanguage;
    language = currentLanguage;
    direction = train.direction;
    for (let i = 0; i < 3; i++) {
      const color = bypass[i] ? '#82989e' : stops[i].id === active ? '#ffce74' : '#eff9f7';
      if (colors[i] !== color) { colors[i] = color; redraw = true; }
    }
    if (!redraw) return;
    ctx.fillStyle = '#12313a'; ctx.fillRect(0, 0, 512, 108);
    ctx.fillStyle = '#67d2b9'; ctx.fillRect(84, 29, 344, 6);
    for (const x of [170, 342]) {
      ctx.beginPath(); ctx.moveTo(x - 6, 21); ctx.lineTo(x + 10, 32); ctx.lineTo(x - 6, 43); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.font = '600 28px system-ui, sans-serif';
    for (let i = 0; i < 3; i++) {
      const index = direction > 0 ? i : 2 - i, position = 84 + 172 * i;
      ctx.fillStyle = colors[index];
      ctx.beginPath(); ctx.arc(position, 32, stops[index].id === active ? 13 : 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(routeLabel(stops[index], language), position, 82, 154);
    }
    texture.needsUpdate = true;
  }
  return { material, update };
}

export class MetroCarKit {
  private seatGeometry?: BufferGeometry;
  private readonly materials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  private readonly movingGeometry = new Map<string, BufferGeometry>();
  private headsign?: MeshBasicMaterial;
  private routeSign?: ReturnType<typeof createRouteSign>;

  private constructor(private readonly parts: ReadonlyMap<string, PartMesh>, private readonly model: MetroModelId) {}

  static async load(model: MetroModelId, signal: AbortSignal): Promise<MetroCarKit> {
    const fetchModel = async (url: string) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`Metro GLB: HTTP ${response.status}`);
      return response.arrayBuffer();
    };
    const url = fleetUrls[model];
    const [data, fleet] = await Promise.all([fetchModel(kitUrl), url ? fetchModel(url) : undefined]);
    return this.parse(data, model, fleet);
  }

  static async parse(data: ArrayBuffer, model = DEFAULT_METRO_MODEL, fleet?: ArrayBuffer): Promise<MetroCarKit> {
    const loader = new GLTFLoader();
    const files = await Promise.all([loader.parseAsync(data, ''), fleet ? loader.parseAsync(fleet, '') : undefined]);
    const parts = new Map<string, PartMesh>();
    for (const file of files) file?.scene.traverse(object => {
      if (object instanceof Mesh && object.material instanceof MeshStandardMaterial) parts.set(object.name, object as PartMesh);
    });
    const required = fleetUrls[model] ? [...partNames, 'front-glass', 'front-upper', 'roof-shell'] : partNames;
    for (const name of required) if (!parts.has(name)) throw new Error(`Metro GLB: missing mesh ${name}`);
    return new MetroCarKit(parts, model);
  }

  // The scene owns the current formation's copies. Disposing it releases the GPU resources.
  beginFormation(): void {
    this.materials.clear();
    this.movingGeometry.clear();
    this.seatGeometry = undefined;
    this.headsign = undefined;
    this.routeSign = undefined;
  }

  takeRouteSign() {
    const update = this.routeSign?.update;
    this.routeSign = undefined;
    return update;
  }

  private material(name: string): MeshStandardMaterial {
    const source = this.parts.get(name)!.material;
    let material = this.materials.get(source);
    if (!material) {
      material = source.clone();
      if (name === 'wheelset') material.vertexColors = true;
      if (name === 'floor') saloonSurface(material, 'concrete');
      else if (source.metalness >= .15 && source.roughness >= .3 && !source.transparent)
        detailSurface(material, source.metalness >= .28 || this.model === 'steel' ? 'steel' : 'paint');
      this.materials.set(source, material);
    }
    return material;
  }

  private geometry(name: string, moving: boolean): BufferGeometry {
    const source = this.parts.get(name)!.geometry;
    if (!moving) return source.clone();
    let geometry = this.movingGeometry.get(name);
    if (!geometry) {
      geometry = name === 'wheelset' ? wheelsetGeometry(source) : source.clone();
      this.movingGeometry.set(name, geometry);
    }
    return geometry;
  }

  private mesh(name: string, moving = false): PartMesh {
    const mesh = new Mesh(this.geometry(name, moving), this.material(name));
    mesh.name = `metro-glb-${name}`;
    return mesh;
  }

  private place(group: Group, part: string, z: number, stretch = 1, reverse = false): PartMesh {
    const mesh = this.mesh(part);
    mesh.position.z = z;
    mesh.scale.z = stretch;
    if (reverse) mesh.rotation.y = Math.PI;
    group.add(mesh);
    return mesh;
  }

  private box(group: Group, material: MeshStandardMaterial, x: number, y: number, z: number, width: number, height: number, length: number): Mesh {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  }

  private rod(group: Group, material: MeshStandardMaterial, from: [number, number, number], to: [number, number, number], radius: number): void {
    const start = new Vector3(...from), end = new Vector3(...to), axis = end.clone().sub(start);
    const mesh = new Mesh(new CylinderGeometry(radius, radius, axis.length(), 8), material);
    mesh.position.copy(start).lerp(end, .5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
    group.add(mesh);
  }

  buildCar(root: Group, length: number, centers: number[], width: number, cabEnds: readonly number[], appearance: RailAppearance = { color: '' }): MetroCarDetails {
    const opaque = new Group(), glass = new Group(), fittings = new Group();
    const lights = new Group(), fixedDoors = new Group();
    lights.name = 'metro-saloon-lighting';
    fittings.name = 'metro-passenger-fittings';
    opaque.name = 'metro-glb-body';
    glass.name = 'metro-glb-glazing';
    const profile = metroCarProfiles[this.model], standard = !fleetUrls[this.model];
    const { color, bodyColor, roofColor, stripeStyle } = appearance;
    const paint = new MeshStandardMaterial({ color: bodyColor || profile.body, metalness: .24, roughness: .37 });
    const lower = profile.lower === profile.body ? paint : paint.clone();
    if (lower !== paint) {
      if (bodyColor) lower.color.multiplyScalar(.73);
      else lower.color.setHex(profile.lower);
    }
    const gasket = new MeshStandardMaterial({ color: 0x203239, roughness: .78 });
    const serviceMetal = new MeshStandardMaterial({ color: 0x7c8d92, roughness: .52, metalness: .54 });
    const band = stripeStyle === 'plain' ? paint : new MeshStandardMaterial({ color: color || profile.band, roughness: .38, metalness: .2 });
    const warm = this.model === 'vintage' || this.model === 'steel';
    if (this.model === 'steel') { paint.metalness = .64; lower.metalness = .66; }
    const cabinLight = new MeshStandardMaterial({ color: 0xf3f5ec, emissive: warm ? 0xffcb80 : 0xd2f4ff, emissiveIntensity: 1.65 });
    const lining = new MeshStandardMaterial({ color: profile.interior, roughness: .55, emissive: 0x6e8986, emissiveIntensity: .43 });
    const seating: { z: number; width: number; priority: boolean }[] = [];
    const benches: [number, number][] = [];
    const doorFrame = this.material('door-frame');
    doorFrame.color.set(bodyColor || profile.body);
    for (const material of new Set([paint, lower, doorFrame, band, serviceMetal])) {
      material.emissive.copy(material.color);
      material.emissiveIntensity = material === serviceMetal ? .19 : .115;
    }
    const westCab = cabEnds.includes(1), eastCab = cabEnds.includes(-1);
    const lo = -length / 2, hi = length / 2;
    const depth = METRO_NOSE_DEPTH[this.model];
    const first = lo + (eastCab ? depth : 0), last = hi - (westCab ? depth : 0);
    const midpoint = (first + last) / 2, span = last - first;
    const wheelsets: PartMesh[] = [], lamps: MetroCarDetails['lamps'] = [];

    const roof = this.place(opaque, standard ? 'roof' : 'roof-shell', midpoint, span);
    const roofTint = roofColor || METRO_ROOF_COLORS[this.model];
    const roofPaint = roofTint ? new MeshStandardMaterial({ color: roofTint, roughness: .48, metalness: .34 }) : undefined;
    for (const material of new Set([paint, lower, band])) detailSurface(material, this.model === 'steel' ? 'steel' : 'paint');
    detailSurface(serviceMetal, 'steel');
    if (roofPaint) {
      detailSurface(roofPaint, 'paint');
      roof.material = roofPaint;
      roof.geometry.deleteAttribute('uv');
    }
    // The rounded GLB roof narrows before it reaches the vertical side panels.
    for (const side of [-1, 1]) {
      this.box(opaque, paint, side * 1.384, profile.wallTop + .021, midpoint, .14, .086, span);
      this.box(opaque, serviceMetal, side * 1.455, profile.wallTop + .026, midpoint, .02, .021, span);
    }
    this.place(opaque, 'sill', midpoint, span);
    if (this.model === 'maglev' || this.model === 'express' || this.model === 'rapid' || this.model === 'intercity') {
      for (const z of [-length * .19, length * .19]) {
        const geometry = new CapsuleGeometry(.41, 2.05, 4, 16).rotateX(Math.PI / 2);
        if (roofPaint) geometry.deleteAttribute('uv');
        const fairing = new Mesh(geometry, roofPaint ?? paint);
        fairing.position.set(0, 3.57, z); fairing.scale.set(1.8, .34, 1);
        opaque.add(fairing);
      }
      for (const side of [-1, 1]) this.box(opaque, lower, side * 1.34, .94, 0, .15, .33, length * .43);
    } else if (this.model === 'steel') {
      const vents = Math.floor(span / 3);
      for (let i = 0; i < vents; i++) {
        const z = first + (i + .5) * span / vents;
        this.box(opaque, gasket, 0, 3.63, z, 1.23, .105, .69);
        for (const offset of [-.23, 0, .23]) {
          this.box(opaque, serviceMetal, 0, 3.69, z + offset, 1.32, .052, .158).rotation.x = .22;
        }
      }
    } else if (this.parts.has('roof-detail')) this.place(opaque, 'roof-detail', 0, Math.min(1, length / 15));
    else for (const location of standard ? [-.29, .29] : [-.23, .23]) {
      const z = length * location, roofY = standard ? 3.60 : 3.62;
      const podWidth = this.model === 'airport' ? 1.74 : 1.42;
      const podLength = this.model === 'airport' ? 2.78 : this.model === 'vintage' ? 1.56 : 2.45;
      this.box(opaque, gasket, 0, roofY + .055, z, podWidth - .13, .15, podLength - .16);
      this.box(opaque, serviceMetal, 0, roofY + .17, z, podWidth, .17, podLength);
      for (const side of [-1, 1]) {
        this.box(opaque, gasket, side * (podWidth / 2 + .006), roofY + .155, z, .027, .11, podLength - .30);
        for (let slot = .21; slot < podLength - .16; slot += .19) {
          this.box(opaque, serviceMetal, side * (podWidth / 2 + .02), roofY + .154, z - podLength / 2 + slot, .028, .092, .035);
        }
      }
      this.box(opaque, gasket, 0, roofY + .258, z, podWidth * .57, .035, podLength * .57);
      for (const x of [-.3, -.15, 0, .15, .3]) this.box(opaque, serviceMetal, x, roofY + .281, z, .042, .024, podLength * .51);
    }
    if (this.model === 'maglev') root.add(maglevSuspension(first, last, lower, band, true));
    else for (const side of [-1, 1]) {
      const z = side * length * .12;
      this.box(opaque, gasket, side * .76, .76, z, .82, .41, length * .135);
      this.box(opaque, serviceMetal, side * 1.19, .76, z, .048, .31, length * .13);
      for (const offset of [-.37, 0, .37]) this.box(opaque, gasket, side * 1.219, .75, z + offset, .021, .20, .046);
      for (const offset of [-.47, .47]) {
        this.box(opaque, serviceMetal, side * 1.22, .81, z + offset, .035, .034, .14);
        this.box(opaque, gasket, side * 1.204, .42, z + offset, .075, .15, .065);
      }
      this.rod(opaque, serviceMetal, [side * 1.17, .48, z - .63], [side * 1.17, .48, z + .63], .019);
      this.box(opaque, gasket, side * 1.12, .49, -z, .25, .24, 1.39);
      this.box(opaque, serviceMetal, side * 1.265, .63, -z, .049, .21, 1.22);
      for (const offset of [-.42, -.14, .14, .42]) {
        this.box(opaque, gasket, side * 1.291, .63, -z + offset, .014, .105, .08);
      }
    }
    for (const side of [-1, 1]) {
      if (this.model !== 'maglev') {
        const bogie = new Group();
        bogie.name = 'rail-bogie';
        bogie.position.z = side * length * RAIL_BOGIE_FRACTION;
        this.place(bogie, 'bogie', 0);
        for (const across of [-1, 1]) {
          this.box(bogie, gasket, across * 1.123, .59, 0, .068, .095, 2.28);
          this.rod(bogie, serviceMetal, [across * 1.16, .5, -.43], [across * 1.16, .5, .43], .073);
          for (const end of [-1, 1]) {
            const axle = end * 1.1;
            this.box(bogie, serviceMetal, across * 1.16, .43, axle, .09, .21, .25);
            this.rod(bogie, gasket, [across * 1.19, .43, axle], [across * 1.23, .43, axle], .077);
            this.rod(bogie, serviceMetal, [across * 1.16, .54, axle], [across * 1.18, .76, end * .80], .038);
            for (const y of [.63, .69, .75]) {
              this.rod(bogie, gasket, [across * 1.06, y, end * .64], [across * 1.06, y + .04, end * .64], .108);
            }
          }
        }
        root.add(batchMeshes(bogie));
        for (const offset of [-1.1, 1.1]) {
          const wheelset = this.mesh('wheelset', true);
          wheelset.position.set(0, .42, offset);
          wheelset.castShadow = true;
          wheelsets.push(wheelset);
          bogie.add(wheelset);
        }
      }
      if (cabEnds.includes(side)) {
        const end = side * length / 2, sign = this.destinationSign();
        const joint = end - side * depth;
        if (this.model === 'express') for (const edge of [-1, 1]) {
          this.box(opaque, lining, edge * 1.275, 3.229, joint, .17, .098, .105).rotation.z = -edge * .62;
        }
        if (hasMetroNose(this.model)) {
          const nose = createMetroNose(this.model, end, side, paint, gasket, band, { sign, lower, doubleStripe: stripeStyle === 'double' });
          root.add(nose.root, nose.glazing);
          lamps.push(nose.lamps);
        } else {
          const nose = new Group(); nose.name = `metro-nose-${this.model}`;
          for (const part of this.parts.keys()) {
            if (!part.startsWith('front-') || part === 'front-lamps') continue;
            const placed = this.place(part === 'front-glass' ? glass : nose, part, end, 1, side > 0);
            if (part === 'front-upper' && bodyColor) placed.material = paint;
          }
          this.vintageFront(nose, end, side, gasket, serviceMetal);
          root.add(batchMeshes(nose));
          const lights = vintageLamps(nose, end, side);
          const pane = this.geometry('front-glass', false);
          if (side > 0) pane.rotateY(Math.PI);
          lights.windshield = vintageWindshield(nose, pane.translate(0, 0, end), end, side);
          lamps.push(lights);
          if (sign) {
            const screen = new Mesh(new PlaneGeometry(1.14, .13), sign);
            screen.position.set(0, 2.86, end - side * .043);
            if (side < 0) screen.rotation.y = Math.PI;
            root.add(screen);
          }
        }
      } else {
        const end = side * (length / 2 - .045);
        const cap = new Shape();
        const shoulder = standard ? 3.39 : profile.wallTop, crown = standard ? 3.46 : 3.49;
        cap.moveTo(-1.45, 3.09);
        cap.lineTo(1.45, 3.09);
        cap.lineTo(1.45, shoulder);
        cap.lineTo(standard ? 1.32 : .87, crown);
        cap.lineTo(0, standard ? 3.47 : 3.58);
        cap.lineTo(standard ? -1.32 : -.87, crown);
        cap.lineTo(-1.45, shoulder);
        cap.closePath();
        const header = new Mesh(new ExtrudeGeometry(cap, { depth: .1, bevelEnabled: false }), paint);
        header.position.z = end - .05;
        opaque.add(header);
        this.box(opaque, gasket, 0, 3.137, end + side * .058, 1.78, .096, .075);
        this.box(opaque, gasket, 0, 1.10, end, 1.48, .1, .14);
        if (this.model === 'steel') this.box(opaque, serviceMetal, 0, 3.14, end, 1.53, .10, .13);
        for (const across of [-1, 1]) {
          this.box(opaque, paint, across * 1.067, 2.125, end, .766, 2.02, .09);
          const x = across * .76, grip = end - side * .13;
          this.rod(opaque, serviceMetal, [x, 1.38, grip], [x, 2.82, grip], .024);
          for (const y of [1.38, 2.82]) this.rod(opaque, serviceMetal, [x, y, grip], [x, y, end], .026);
          const jamb = this.place(opaque, 'gangway', end + side * .11, .4, side > 0);
          jamb.scale.x = .12;
          jamb.position.x = across * .79;
        }
      }
    }
    this.box(opaque, lining, 0, profile.ceiling, midpoint, profile.ceilingWidth, .055, span);
    const partition = cabPartitionDepth(this.model);
    for (const end of cabEnds) {
      const wall = new Group();
      wall.name = 'metro-cab-partition';
      wall.position.z = end * (length / 2 - partition);
      const h = profile.ceiling - 1.12;
      for (const side of [-1, 1]) {
        this.box(wall, lining, side * .935, 1.12 + h / 2, 0, .88, h, .083);
        this.box(wall, serviceMetal, side * .484, 1.12 + h / 2, 0, .052, h, .114);
        this.box(wall, gasket, side * .406, 2.505, 0, .10, .83, .072);
        this.box(wall, serviceMetal, .34, 2.005, side * .065, .17, .032, .07);
        this.box(wall, gasket, .408, 1.98, side * .045, .086, .19, .03);
      }
      this.box(wall, gasket, 0, 1.606, 0, .912, .97, .074);
      this.box(wall, lining, 0, 1.61, 0, .87, .91, .08);
      this.box(wall, gasket, 0, (profile.ceiling + 2.91) / 2, 0, .912, profile.ceiling - 2.91, .086);
      this.box(wall, cabinLight, 0, 3.008, -end * .046, .32, .024, .016);
      for (let row = 0; row < 5; row++) this.box(wall, serviceMetal, 0, 1.34 + row * .042, -end * .044, .53, .015, .017);
      this.box(glass, this.material('window'), 0, 2.502, wall.position.z, .72, .83, .022).geometry.deleteAttribute('uv');
      root.add(batchMeshes(wall));
    }
    const left = eastCab ? lo + partition : lo, right = westCab ? hi - partition : hi;
    saloonLights(lights, cabinLight, left, right, profile.ceiling, serviceMetal);
    const bays = Math.ceil((right - left) / 1.85), bayLength = (right - left) / bays;
    for (const side of [-1, 1]) {
      this.rod(opaque, gasket, [side * 1.08, .72, -length * .23], [side * 1.08, .72, length * .23], .031);
      this.rod(fittings, serviceMetal, [side * .48, profile.ceiling - .105, left], [side * .48, profile.ceiling - .105, right], .019);
      for (let i = 0; i < bays; i++) {
        const z = left + (i + .5) * bayLength;
        for (const vent of [.94, 1, 1.06]) this.box(lights, gasket, side * vent, profile.ceiling - .034, z, .024, .014, bayLength - .18);
      }
    }
    root.add(batchMeshes(lights));
    const halfWidth = width / 2;
    for (let i = 0; i <= centers.length; i++) {
      const start = i === 0 ? first : centers[i - 1] + halfWidth, end = i === centers.length ? last : centers[i] - halfWidth;
      const bay = end - start, center = (start + end) / 2;
      for (const side of [-1, 1]) {
        if (bay < .53) {
          this.box(opaque, paint, side * 1.416, (1.12 + profile.wallTop) / 2, center, .068, profile.wallTop - 1.12, bay);
          continue;
        }
        this.box(opaque, lower, side * 1.416, (1.12 + profile.sill) / 2, center, .068, profile.sill - 1.12, bay);
        if (stripeStyle !== 'plain') this.box(opaque, band, side * 1.454, 1.80, center, .024, standard ? .16 : .09, bay);
        if (stripeStyle === 'double') this.box(opaque, band, side * 1.454, 1.61, center, .022, .061, bay);
        this.box(opaque, paint, side * 1.416, (profile.wallTop + profile.windowTop) / 2, center, .068, profile.wallTop - profile.windowTop, bay);
        const windows = Math.ceil(bay / (this.model === 'steel' ? 1.62 : this.model === 'vista' ? 3.8 : 2.9)), pitch = bay / windows;
        const windowHeight = profile.windowTop - profile.sill, windowY = (profile.windowTop + profile.sill) / 2;
        for (let slot = 0; slot < windows; slot++) {
          const pillar = start + slot * pitch;
          const windowCenter = pillar + pitch / 2;
          this.box(opaque, paint, side * 1.416, windowY, pillar + (slot ? 0 : .04), .068, windowHeight, slot ? .16 : .08);
          for (const edge of [-1, 1]) {
            this.box(opaque, gasket, side * 1.428, windowY, windowCenter + edge * (pitch / 2 - .087), .064, windowHeight, .033);
            this.box(opaque, gasket, side * 1.428, windowY + edge * (windowHeight / 2 - .017), windowCenter, .064, .038, pitch - .174);
            this.box(opaque, serviceMetal, side * 1.387, windowY, windowCenter + edge * (pitch / 2 - .081), .028, windowHeight, .022);
            this.box(opaque, serviceMetal, side * 1.387, windowY + edge * (windowHeight / 2 - .008), windowCenter, .028, .021, pitch - .184);
          }
          const glazing = this.place(glass, 'window', windowCenter, pitch - .14, side > 0);
          glazing.scale.y = windowHeight / .998;
          glazing.position.y = profile.sill - 2.001 * glazing.scale.y;
        }
        this.box(opaque, paint, side * 1.416, windowY, end - .042, .068, windowHeight, .084);
        if (this.model === 'steel') {
          for (const y of [1.22, 1.31, 1.40, 1.49, 1.58, 1.67, 2.91, 3.00, 3.09]) {
            this.box(opaque, serviceMetal, side * 1.458, y, center, .034, .048, bay - .07);
          }
          this.box(opaque, serviceMetal, side * 1.46, 2.59, center, .025, .035, bay - .08);
        }
        if (this.model === 'vintage' || this.model === 'steel') {
          for (let z = start + .16; z < end; z += .38) {
            this.rod(opaque, serviceMetal, [side * 1.45, 1.25, z], [side * 1.466, 1.25, z], .017);
            this.rod(opaque, serviceMetal, [side * 1.45, 3.04, z], [side * 1.466, 3.04, z], .014);
          }
          if (this.model === 'vintage') this.box(opaque, serviceMetal, side * 1.46, 2.44, center, .021, .026, bay - .14);
        }
      }
      const seatStart = Math.max(start + .16, left + .1);
      const seatEnd = Math.min(end - .16, right - .1);
      const seatLength = seatEnd - seatStart;
      if (seatLength > .75) {
        benches.push([seatStart, seatEnd]);
        const rackY = profile.ceiling - .43, middle = (seatStart + seatEnd) / 2;
        for (const side of [-1, 1]) {
          this.box(fittings, serviceMetal, side * 1.157, 1.461, middle, .304, .08, seatLength);
          for (const x of [.92, 1.30]) this.rod(fittings, serviceMetal, [side * x, rackY, seatStart], [side * x, rackY, seatEnd], .017);
          for (let z = seatStart + .12; z < seatEnd; z += .34) {
            this.rod(fittings, serviceMetal, [side * .92, rackY, z], [side * 1.30, rackY, z], .009);
          }
          for (const z of [seatStart + .045, seatEnd - .045]) {
            this.rod(fittings, serviceMetal, [side * 1.32, rackY - .19, z], [side * .91, rackY + .05, z], .016);
            this.box(fittings, gasket, side * 1.10, 1.79, z, .40, .055, .054);
            this.rod(fittings, serviceMetal, [side * .91, 1.14, z], [side * .91, rackY + .05, z], .018);
            this.rod(fittings, serviceMetal, [side * 1.25, 1.14, z], [side * 1.04, 1.46, z], .034);
          }
          for (const offset of [-.32, .32])
            this.box(fittings, cabinLight, side * 1.355, rackY - .14, middle + seatLength * offset, .014, .048, .048);
        }
        const seats = Math.max(1, Math.round((seatLength - .14) / .49)), pitch = (seatLength - .14) / seats;
        for (let seat = 0; seat < seats; seat++) {
          seating.push({ z: seatStart + .07 + (seat + .5) * pitch, width: pitch - .034, priority: i === 1 && seat < 2 });
        }
      }
    }
    finishFloor(opaque, this.place(opaque, 'floor', midpoint, span), centers, halfWidth, benches);
    if (seating.length) {
      const cushions = new MeshStandardMaterial({ roughness: .54 });
      saloonSurface(cushions, 'paint');
      const seats = new InstancedMesh(this.seatGeometry ??= seatShell(), cushions, seating.length * 2);
      seats.name = 'metro-moulded-seats';
      const matrix = new Matrix4(), regular = new Color(profile.seats), priority = new Color(warm ? 0xbb845b : 0xc47254);
      let index = 0;
      for (const seat of seating) for (const side of [-1, 1]) {
        matrix.makeScale(side, 1, side * seat.width).setPosition(0, 0, seat.z);
        seats.setMatrixAt(index, matrix);
        seats.setColorAt(index++, seat.priority ? priority : regular);
      }
      seats.receiveShadow = true;
      root.add(seats);
    }
    const doorTop = 3.05;
    const header = (doorTop + profile.wallTop) / 2;
    const { bank, indicator } = doorBank(root, centers, width, header);
    const seals = new Group();
    for (const edge of [-1, 1]) {
      this.box(seals, gasket, 0, 2.085, edge * (halfWidth / 2 - .007), .046, 1.93, .018);
      this.box(seals, gasket, 0, 2.51, edge * halfWidth * .374, .047, .948, .026);
      this.box(seals, gasket, 0, 2.51 + edge * .46, 0, .047, .028, .75 * halfWidth);
    }
    const seal = batchMeshes(seals).children[0] as PartMesh;
    for (const center of centers) {
      this.rod(fittings, serviceMetal, [0, 1.14, center], [0, profile.ceiling, center], .022);
      for (const side of [-1, 1]) {
        this.box(fittings, gasket, side * 1.294, 1.152, center, .068, .005, width);
        this.box(fittings, serviceMetal, side * 1.347, 1.154, center, .029, .008, width);
        for (const offset of [-.62, 0, .62]) {
          const z = center + halfWidth * offset;
          this.rod(fittings, serviceMetal, [side * .48, profile.ceiling - .10, z], [side * .48, profile.ceiling - .36, z], .012);
          const handle = new Mesh(new TorusGeometry(.077, .013, 5, 12), serviceMetal);
          handle.position.set(side * .48, profile.ceiling - .43, z);
          fittings.add(handle);
        }
        this.box(opaque, cabinLight, side * 1.464, 1.98, center + halfWidth + .033, .028, .07, .04);
        this.box(fittings, gasket, side * 1.37, 2.14, center - halfWidth - .033, .024, .14, .05);
      }
      for (const side of [-1, 1]) {
        this.box(opaque, gasket, side * 1.42, header, center, .097, profile.wallTop - doorTop + .01, width);
        this.box(opaque, gasket, side * 1.47, header, center, .044, .078, width * .75);
        this.box(opaque, serviceMetal, side * 1.462, 1.10, center, .15, .053, width + .05);
        this.box(opaque, gasket, side * 1.501, 1.13, center, .053, .010, width - .07);
        for (const mark of [-.33, -.11, .11, .33]) this.box(opaque, serviceMetal, side * 1.50, 1.139, center + width * mark, .047, .008, .032);
        for (const edge of [-1, 1]) this.box(opaque, serviceMetal, side * 1.456, 2.08, center + edge * (halfWidth + .014), .049, 1.91, .028);
        this.addRouteSign(opaque, center, header, side, width);
      }
      for (const offset of [-1, 1]) {
        const z = center + offset * halfWidth / 2;
        for (const part of ['door-frame', 'door-window']) {
          const panel = this.place(fixedDoors, part, z, halfWidth, true);
          panel.position.set(1.48, 0, z);
        }
        const edge = seal.clone();
        edge.position.set(1.46, 0, z);
        fixedDoors.add(edge);
      }
    }

    const panels: MetroDoors['panels'] = (['door-frame', 'door-window'] as const).map((name, index) => {
      const mesh = new InstancedMesh(this.geometry(name, true), this.material(name), centers.length * 2);
      mesh.name = index === 0 ? 'metro-sliding-doors' : 'metro-door-windows';
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      bank.add(mesh);
      return { mesh, x: -1.48, y: 0, width: 1, height: 1, depth: halfWidth };
    });
    const edging = new InstancedMesh(seal.geometry.clone(), gasket, centers.length * 2);
    edging.name = 'metro-door-seals';
    edging.instanceMatrix.setUsage(DynamicDrawUsage);
    bank.add(edging);
    panels.push({ mesh: edging, x: -1.46, y: 0, width: 1, height: 1, depth: 1 });
    if (stripeStyle !== 'plain') {
      const stripes = [[1.80, standard ? .16 : .09]];
      if (stripeStyle === 'double') stripes.push([1.61, .061]);
      for (const [index, [y, height]] of stripes.entries()) {
        const mesh = new InstancedMesh(new BoxGeometry(), band, centers.length * 2);
        mesh.name = `metro-door-stripe-${index}`;
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        bank.add(mesh);
        const depth = halfWidth - .016;
        panels.push({ mesh, x: -1.484, y, width: .012, height, depth });
        for (const center of centers) for (const side of [-1, 1])
          this.box(fixedDoors, band, 1.484, y, center + side * halfWidth / 2, .012, height, depth);
      }
    }
    bank.add(batchMeshes(fixedDoors));
    for (const panel of fixedDoors.children as PartMesh[]) panel.castShadow = !panel.material.transparent;
    root.add(batchMeshes(opaque), batchMeshes(glass), batchMeshes(fittings));
    for (const panel of glass.children) panel.castShadow = false;
    return { doors: { bank, indicator, panels, centers, halfWidth, position: -1 }, wheelsets, lamps };
  }

  private vintageFront(nose: Group, end: number, side: number, trim: MeshStandardMaterial, steel: MeshStandardMaterial): void {
    const z = end - side * .033;
    const depth = METRO_NOSE_DEPTH.vintage;
    this.box(nose, trim, 0, 1.074, end - side * (depth + .08) / 2, 2.854, .092, depth - .073);
    for (const a of [-1, 1]) {
      this.box(nose, trim, a * 1.411, 2.24, end - side * (depth - .055), .053, .856, .135);
      this.rod(nose, steel, [a * .54, 1.18, z], [a * .54, 1.79, z], .019);
      for (const y of [1.18, 1.79]) this.rod(nose, steel, [a * .54, y, z], [a * .54, y, end - side * .095], .023);
      for (const y of [1.07, 1.21, 1.35, 1.49, 1.63, 1.77]) {
        this.rod(nose, steel, [a * 1.26, y, end - side * .09], [a * 1.26, y, end - side * .068], .015);
      }
    }
    this.box(nose, trim, 0, .85, end - side * .018, .31, .18, .03);
    this.box(nose, steel, 0, .85, end + side * .003, .15, .067, .036);
  }

  private destinationSign(): MeshBasicMaterial | undefined {
    if (typeof document === 'undefined') return;
    if (!this.headsign) {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 42;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#0b201d'; ctx.fillRect(0, 0, 512, 42);
      ctx.fillStyle = this.model === 'steel' ? '#fff3ca' : this.model === 'maglev' ? '#68ecff' : this.model === 'standard' ? '#7af5ce' : '#ffd08e';
      ctx.font = '600 32px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.translate(256, 0);
      ctx.scale(1.34, 1);
      ctx.fillText(this.model === 'steel' ? '①  银城线' : this.model === 'maglev' ? 'M  星弧快线' : '1  云海地铁', 0, 22);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      this.headsign = new MeshBasicMaterial({ map: texture, toneMapped: false });
    }
    return this.headsign;
  }

  private addRouteSign(root: Group, z: number, y: number, side: number, width: number): void {
    if (typeof document === 'undefined') return;
    if (!this.routeSign) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 108;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      this.routeSign = createRouteSign(ctx);
    }
    const sign = new Mesh(new PlaneGeometry(Math.min(1.04, width - .26), .19), this.routeSign.material);
    sign.position.set(side * 1.368, y, z);
    sign.rotation.y = -side * Math.PI / 2;
    root.add(sign);
  }
}

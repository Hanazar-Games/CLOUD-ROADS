import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, ExtrudeGeometry,
  Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Shape, TorusGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import { detailSurface } from '../render/SurfaceDetail';
import { carDoors, FREIGHT_MODELS, METRO_NOSE_DEPTH, METRO_ROOF_COLORS, RAIL_BOGIE_FRACTION, type FreightModelId, type MetroConsist, type MetroModelId, type RailAppearance, type RailCargo, type RailSupply } from './MetroConfig';
import { CONTACT_SHOE_Y } from './RailCatenary';
import { maglevSuspension, metroCarProfiles } from './MetroCarKit';
import { createMetroNose, setMetroLampDirection } from './MetroNose';

const railOffset = .7175;
const axleHeight = .40;
const roofProfiles = {
  tundra: { length: 2.89, slope: .70, width: 2.4, shoulder: .37, grilles: [-3.85, -2.45, 2.45, 3.85], nose: 0xa6dff2, axles: 3 },
  canyon: { length: 2.35, slope: .24, width: 2.52, shoulder: .14, grilles: [-4.4, -2.95, -1.50, 1.5, 2.95, 4.4], nose: 0xf3b452, axles: 3 },
  atlas: { length: 2.55, slope: .34, width: 2.47, shoulder: .23, grilles: [-3.5, -.65, 2.3], nose: 0xd8a748, axles: 2 },
  summit: { length: 2.72, slope: .63, width: 2.31, shoulder: .31, grilles: [-2.95, 2.95], nose: 0xead8b4, axles: 3 },
  delta: { length: 2.16, slope: .15, width: 2.48, shoulder: .13, grilles: [-4.3, -2.1, 2.6, 4.35], nose: 0xe7ae45, axles: 2 },
  ridge: { length: 2.46, slope: .41, width: 2.45, shoulder: .22, grilles: [-4.1, -.15, 3.52], nose: 0xd5dce2, axles: 3 },
  harbor: { length: 2.2, slope: .095, width: 2.24, shoulder: .17, grilles: [-3.75, -1.3, 2.7], nose: 0xf5cf66, axles: 2 },
} as const;
const cargoPaint: Record<RailCargo, number> = {
  containers: 0xbf633e, ore: 0x80594a, tank: 0x90a1a5, timber: 0x945431, grain: 0xb5aa86, coal: 0x46484b,
  steel: 0x637b86, vehicles: 0x8da1a7, machinery: 0xc99739, refrigerated: 0xdeebe6,
};

function metal(color: number | string, roughness = .66, metalness = .18): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness });
}

function box(root: Group, material: Material, x: number, y: number, z: number, w: number, h: number, l: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, l), material);
  mesh.position.set(x, y, z);
  root.add(mesh);
  return mesh;
}

function tube(root: Group, material: Material, from: [number, number, number], to: [number, number, number], radius: number, sides = 8): void {
  const start = new Vector3(...from), end = new Vector3(...to), axis = end.clone().sub(start);
  const mesh = new Mesh(new CylinderGeometry(radius, radius, axis.length(), sides), material);
  mesh.position.copy(start).lerp(end, .5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize());
  root.add(mesh);
}

// Extrude a cross section along the vehicle's longitudinal axis.
function section(root: Group, material: Material, outline: [number, number][], start: number, end: number, bevel = .035): void {
  const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
  const geometry = new ExtrudeGeometry(shape, {
    depth: end - start, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 1,
  });
  const mesh = new Mesh(geometry, material);
  mesh.position.z = start;
  root.add(mesh);
}

function windscreen(root: Group, material: Material, side: number, end: number, x1: number, x2: number, slope: number): void {
  const top1 = x1 + Math.sign(x1) * -.045, top2 = x2 + Math.sign(x2) * -.045;
  const bottom = side * (end - .017), top = side * (end - slope + .015);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    x1, 2.178, bottom, x2, 2.178, bottom, top2, 3.13, top, top1, 3.13, top,
  ], 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  root.add(new Mesh(geometry, material));
}

function underframe(root: Group, frame: MeshStandardMaterial, start: number, end: number): void {
  const middle = (start + end) / 2;
  box(root, frame, 0, .80, middle, 2.63, .31, end - start - .16);
  for (const side of [-1, 1]) {
    box(root, frame, side * 1.21, .94, middle, .16, .12, end - start - .35);
    box(root, frame, 0, .63, side < 0 ? start + .04 : end - .04, .61, .20, .08);
  }
}

function bogies(root: Group, length: number, frame: MeshStandardMaterial, wheel: MeshStandardMaterial,
  detail: boolean, axles = 2, moving?: Group): void {
  const axlePoints = axles === 3 ? [-.98, 0, .98] : [-.78, .78];
  for (const pivot of [-length * RAIL_BOGIE_FRACTION, length * RAIL_BOGIE_FRACTION]) {
    const truck = moving ? new Group() : root, bogie = moving ? 0 : pivot;
    const wheels: Group[] = [];
    box(truck, frame, 0, .55, bogie, 2.05, .18, axles === 3 ? 2.9 : 2.43);
    for (const z of axlePoints) {
      const axle = moving ? new Group() : root, y = moving ? 0 : axleHeight, center = moving ? 0 : bogie + z;
      if (moving) { axle.name = 'rail-wheelset'; axle.position.set(0, axleHeight, bogie + z); }
      tube(axle, wheel, [-1.16, y, center], [1.16, y, center], .081, 8);
      for (const side of [-1, 1]) {
        const across = railOffset * side;
        tube(axle, wheel, [across - .089, y, center], [across + .089, y, center], axleHeight, detail ? 20 : 10);
        if (!detail) continue;
        tube(axle, wheel, [across - side * .10, y, center], [across - side * .067, y, center], .422, 20);
        tube(axle, wheel, [across + side * .045, y, center], [across + side * .109, y, center], .364, 20);
        tube(axle, wheel, [side * .90, y, center], [side * .95, y, center], .135, 12);
        for (let bolt = 0; bolt < 6; bolt++) {
          const angle = bolt * Math.PI / 3;
          tube(axle, wheel, [side * .95, y + Math.cos(angle) * .085, center + Math.sin(angle) * .085],
            [side * .965, y + Math.cos(angle) * .085, center + Math.sin(angle) * .085], .018, 6);
        }
        box(truck, frame, side * .99, .44, bogie + z, .26, .26, .31);
        tube(truck, wheel, [side * 1.09, .43, bogie + z], [side * 1.15, .43, bogie + z], .117);
        for (const spacer of [-.136, .136]) {
          tube(truck, wheel, [side * 1.039, .53, bogie + z + spacer], [side * 1.039, .67, bogie + z + spacer], .041);
        }
        for (const ridge of [0, .065, .13]) {
          tube(truck, frame, [side * .98, .65 + ridge, bogie + z - .11], [side * .98, .65 + ridge, bogie + z + .11], .044);
        }
      }
      if (moving) wheels.push(batchMeshes(axle));
    }
    if (detail) {
      tube(truck, frame, [-.73, .58, bogie], [.73, .58, bogie], .13, 12);
      for (const side of [-1, 1]) {
        box(truck, frame, side * .99, .54, bogie, .24, .24, 1.37);
        tube(truck, wheel, [side * .82, .49, bogie - .5], [side * .82, .49, bogie + .5], .024);
        tube(truck, frame, [side * .99, .57, bogie - .21], [side * .99, .57, bogie + .21], .112, 10);
        tube(truck, wheel, [side * .99, .57, bogie + .21], [side * 1.11, .51, bogie + .56], .037, 8);
        for (const offset of [-.34, .34]) {
          box(truck, wheel, side * 1.035, .724, bogie + offset, .255, .045, .265);
          tube(truck, frame, [side * 1.035, .64, bogie + offset], [side * 1.035, .72, bogie + offset], .073, 8);
        }
      }
    }
    if (moving) {
      truck.name = 'rail-bogie';
      truck.position.z = pivot;
      batchMeshes(truck).add(...wheels);
      moving.add(truck);
    }
  }
}

function freightFittings(length: number, frame: MeshStandardMaterial, steel: MeshStandardMaterial, locomotive = false): Group {
  const root = new Group(); root.name = 'rail-freight-fittings';
  const rubber = metal(0x171f22, .88), reflector = metal(0xeac574, .39);
  tube(root, steel, [-.46, .52, -.85], [-.46, .52, .85], .19, 12);
  tube(root, rubber, [.55, .63, -length * .34], [.55, .63, length * .34], .028);
  for (const side of [-1, 1]) {
    const z = side * (length / 2 - .13);
    for (const across of [-1, 1]) {
      tube(root, steel, [across * .53, .78, z], [across * .53, .55, z + side * .11], .038);
      tube(root, rubber, [across * .53, .55, z + side * .11], [across * .43, .27, z + side * .23], .034);
      tube(root, rubber, [across * .43, .27, z + side * .23], [across * .29, .32, z + side * .20], .034);
      box(root, reflector, across * 1.17, .95, z, .17, .074, .032);
      box(root, steel, across * 1.16, .76, z - side * .15, .37, .055, .35);
      for (const x of [-.11, 0, .11]) box(root, frame, across * 1.16 + x, .793, z - side * .15, .027, .016, .28);
    }
    if (locomotive) {
      for (const across of [-1, 1]) {
        tube(root, steel, [across * 1.04, 1.15, z], [across * 1.04, 1.95, z], .022);
        box(root, frame, across * .98, 1.12, z, .12, .09, .06);
      }
    } else {
      const wheel = new Mesh(new TorusGeometry(.19, .022, 6, 18), steel);
      wheel.position.set(.83, 1.55, z); root.add(wheel);
      for (let spoke = 0; spoke < 3; spoke++) {
        const angle = spoke * Math.PI * 2 / 3;
        tube(root, steel, [.83, 1.55, z], [.83 + .18 * Math.cos(angle), 1.55 + .18 * Math.sin(angle), z], .014);
      }
      tube(root, steel, [.83, .90, z], [.83, 1.55, z], .028);
    }
  }
  return batchMeshes(root);
}

function addRailPantograph(root: Group, z: number, base: number): void {
  const frame = metal(0x2c383e, .48), arm = metal(0xaa5443, .43), ceramic = metal(0xa28d73, .57);
  box(root, frame, 0, base, z, 1.04, .086, 1.06);
  for (const side of [-1, 1]) {
    const x = side * .24;
    tube(root, ceramic, [x, base, z - .37], [x, base + .145, z - .37], .072);
    tube(root, ceramic, [x, base, z + .38], [x, base + .145, z + .38], .072);
    tube(root, arm, [x, base + .15, z - .37], [x, 4.095, z + .31], .029);
    tube(root, frame, [x, 4.095, z + .31], [x, 4.235, z], .021);
    tube(root, arm, [x, base + .15, z + .38], [x, 4.095, z + .31], .014);
    tube(root, ceramic, [x - .052, 4.095, z + .31], [x + .052, 4.095, z + .31], .043);
    box(root, frame, x, 4.236, z, .055, .048, .32);
  }
  for (const at of [z - .105, z + .105]) {
    box(root, frame, 0, CONTACT_SHOE_Y - .018, at, 1.44, .036, .069);
    box(root, arm, 0, CONTACT_SHOE_Y - .043, at, 1.34, .018, .073);
    for (const side of [-1, 1]) {
      tube(root, frame, [side * .71, 4.274, at], [side * .83, 4.24, at], .018);
      tube(root, frame, [side * .83, 4.24, at], [side * .91, 4.14, at], .018);
    }
  }
}

export function createPantograph(z: number, base: number) {
  const collector = new Group();
  collector.name = 'metro-roof-pantograph';
  collector.userData.base = base;
  collector.position.z = z;
  addRailPantograph(collector, 0, base);
  return batchMeshes(collector);
}

export interface LocomotiveAppearance {
  root: Group;
  lamps: { side: number; white: Group; red: Group }[];
  wheelsets: Group[];
}

export function createLocomotiveModel(model: FreightModelId, length: number, supply: RailSupply,
  appearance: RailAppearance = { color: '' }, workingCab = false, animated = false, detail = true): LocomotiveAppearance {
  const locomotive = FREIGHT_MODELS[model], shape = roofProfiles[model], electric = locomotive.supply === 'electric';
  const root = new Group(), solid = new Group(), windows = new Group();
  solid.name = `rail-locomotive-shell-${model}`;
  windows.name = 'rail-cab-glazing';
  const paint = metal(appearance.bodyColor || locomotive.color, .39, .32);
  const stripe = appearance.stripeStyle === 'plain' ? paint : metal(appearance.color || shape.nose, .44);
  const frame = metal(0x29343a), steel = metal(0x797e7a, .47, .53), grille = metal(0x172026, .88, .10);
  const roofPaint = appearance.roofColor ? metal(appearance.roofColor, .48, .34) : frame;
  for (const material of new Set([paint, stripe, roofPaint])) detailSurface(material, 'paint');
  detailSurface(steel, 'steel');
  const glass = new MeshStandardMaterial({
    color: 0x476f85, metalness: .27, roughness: .19, transparent: workingCab, opacity: workingCab ? .24 : 1,
    depthWrite: !workingCab, side: DoubleSide, emissive: 0x0c2638, emissiveIntensity: .25,
  });
  const headLight = new MeshBasicMaterial({ color: 0xfff1cd }), tailLight = new MeshBasicMaterial({ color: 0xfb5143 });
  const end = length / 2, cabStart = end - shape.length;
  const moving = animated ? new Group() : undefined;
  if (moving) moving.name = 'rail-running-gear';
  underframe(solid, frame, -length / 2, length / 2);
  bogies(solid, length, frame, steel, detail, shape.axles, moving);
  section(solid, paint, [[-1.37, 1.06], [1.37, 1.06], [1.4, 3.12], [1.4 - shape.shoulder, 3.56],
    [-1.4 + shape.shoulder, 3.56], [-1.4, 3.12]], -cabStart, cabStart);
  section(solid, roofPaint, [[-1.28, 3.555], [1.28, 3.555], [1.04, 3.80], [-1.04, 3.80]], -cabStart - .34, cabStart + .34);
  for (const half of [-1, 1]) {
    box(solid, frame, half * .79, .85, 0, .48, .42, 4.9);
    box(solid, steel, half * 1.386, 1.29, 0, .023, .045, 2 * cabStart);
    if (stripe !== paint) box(solid, stripe, half * 1.414, 1.58, 0, .031, .165, 2 * cabStart);
    if (appearance.stripeStyle === 'double') box(solid, stripe, half * 1.414, 1.77, 0, .029, .057, 2 * cabStart);
    for (const z of shape.grilles) {
      box(solid, grille, half * 1.414, 2.62, z, .045, .88, 1.12);
      for (let slat = -4; detail && slat <= 4; slat++) box(solid, steel, half * 1.442, 2.62 + slat * .083, z, .022, .027, 1.02);
      box(solid, frame, half * 1.414, 1.87, z, .028, .34, 1.05);
    }
    const hatch = half * cabStart * .55;
    box(solid, frame, half * 1.386, 2.19, hatch, .025, .24, .65);
    box(solid, paint, half * 1.402, 2.19, hatch, .025, .205, .602);
    box(solid, steel, half * 1.425, 2.19, hatch + .21, .024, .039, .12);
  }
  if (model === 'tundra') {
    for (const side of [-1, 1]) {
      for (let i = -4; i <= 4; i++) box(solid, steel, side * 1.422, 2.43, i * .39, .05, 1.12, .067);
      box(solid, stripe, side * 1.419, 3.11, 0, .04, .074, 2 * cabStart);
      for (const height of [.36, .5, .64]) box(solid, frame, 0, height, side * (end - .18), 2.43, .13, .18);
    }
  } else if (model === 'canyon') {
    for (const side of [-1, 1]) {
      tube(solid, stripe, [side * 1.46, 1.42, -4.9], [side * 1.46, 1.42, 4.9], .029);
      for (let i = -4; i <= 4; i += 2) tube(solid, stripe, [side * 1.46, .94, i], [side * 1.46, 1.42, i], .023);
      box(solid, steel, side * 1.29, .97, 0, .42, .09, 10.3);
    }
  }
  if (electric && supply === 'overhead') {
    for (const z of [-3.55, 3.55]) {
      if (animated) root.add(createPantograph(z, 3.845));
      else addRailPantograph(solid, z, 3.845);
    }
    tube(solid, frame, [-.47, 3.845, -2.61], [-.47, 3.845, 2.61], .035);
  } else if (!electric) {
    for (const z of model === 'harbor' ? [-1.15] : model === 'canyon' ? [-3.5, -2, -.5, 1] : [-2.1, .63]) {
      tube(solid, frame, [0, 3.76, z], [0, 3.97, z], .32, 16);
      for (const x of [-.13, 0, .13]) box(solid, steel, x, 3.985, z, .035, .025, .47);
    }
    for (const z of [2.02, 2.63]) box(solid, grille, model === 'ridge' ? -.42 : .42, 3.94, z, .26, .37, .33);
  } else if (supply === 'third') for (const side of [-1, 1]) for (const z of [-length * .32, length * .32])
    box(solid, steel, side * 1.28, .22, z, .17, .083, .42);
  const lamps: LocomotiveAppearance['lamps'] = [];
  for (const side of [-1, 1]) {
    const nose = side * (end - .80), roof = side * (end - (shape.length + shape.slope) / 2);
    const lower = Math.min(nose - side * .70, nose + side * .70), upper = Math.max(nose - side * .70, nose + side * .70);
    section(solid, paint, [[-1.28, 1.08], [1.28, 1.08], [1.37, 1.53], [1.28, 2.08], [-1.28, 2.08], [-1.37, 1.53]], lower, upper);
    box(solid, paint, 0, 2.105, side * (end - .058), 2.56, .085, .10);
    box(solid, stripe, 0, 1.57, side * (end - .078), 2.49, .30, .093);
    box(solid, frame, 0, .67, side * (end - .13), 2.30, .38, .18);
    box(solid, steel, 0, .66, side * (end - .01), .52, .24, .27);
    box(solid, frame, 0, .65, side * (end + .14), .34, .16, .16);
    const capLength = shape.length - shape.slope + .15;
    box(solid, paint, 0, 3.315, roof, shape.width + .16, .33, capLength);
    box(solid, roofPaint, 0, 3.526, roof, shape.width, .145, capLength - .13);
    for (const half of [-1, 1]) {
      const edge = half * 1.256;
      tube(solid, frame, [edge, 2.17, side * (end - .02)], [edge * .95, 3.19, side * (end - shape.slope + .022)], .052);
      tube(solid, paint, [half * 1.375, 2.16, side * (end - .95)], [half * 1.375, 3.26, side * (end - .95)], .087);
      box(windows, glass, half * 1.352, 2.695, side * (end - 1.22), .021, .93, .66);
      box(solid, paint, half * 1.367, 2.462, side * (end - shape.length + .46), .102, 1.78, .62);
      box(windows, glass, half * 1.425, 2.846, side * (end - shape.length + .46), .016, .47, .314);
      box(solid, steel, half * 1.427, 2.20, side * (end - shape.length + .30), .048, .052, .16);
      for (const height of [.39, .59, .78]) box(solid, frame, half * 1.275, height, side * (end - .69), .37, .074, .48);
      tube(solid, steel, [half * 1.43, .79, side * (end - .54)], [half * 1.43, 1.91, side * (end - .54)], .033);
      const glassZ = (y: number) => side * (end + .014 - (shape.slope - .032) * (y - 2.178) / .952);
      tube(solid, frame, [half * .31, 2.18, glassZ(2.18)], [half * .73, 2.43, glassZ(2.43)], .015, 6);
      tube(solid, grille, [half * .36, 2.39, glassZ(2.39)], [half * 1.10, 2.47, glassZ(2.47)], .022, 6);
      tube(solid, steel, [half * .26, 2.18, glassZ(2.18)], [half * .26, 2.18, glassZ(2.18) + side * .04], .04);
      tube(solid, steel, [half * .47, 1.90, side * (end - .086)], [half * .47, 1.90, side * (end + .014)], .023);
      tube(solid, steel, [half * .47, 1.90, side * (end + .014)], [half * .98, 1.90, side * (end + .014)], .023);
      tube(solid, steel, [half * .98, 1.90, side * (end - .086)], [half * .98, 1.90, side * (end + .014)], .023);
      tube(solid, frame, [half * .59, .71, side * (end - .012)], [half * .48, .46, side * (end + .05)], .027);
    }
    const face = side * (end - .012);
    box(solid, grille, 0, 1.30, side * (end - .084), 1.08, .216, .054);
    for (const y of [1.235, 1.30, 1.365]) box(solid, steel, 0, y, side * (end - .048), .97, .027, .041);
    box(solid, frame, 0, 2.175, face, 2.52, .093, .058);
    tube(solid, frame, [0, 2.18, face], [0, 3.15, side * (end - shape.slope + .024)], model === 'summit' ? .037 : .055);
    windscreen(windows, glass, side, end, -1.20, -.044, shape.slope);
    windscreen(windows, glass, side, end, .044, 1.20, shape.slope);
    const white = new Group(), red = new Group();
    for (const across of [-1, 1]) {
      const x = across * (model === 'summit' ? .98 : .87);
      box(solid, frame, x, 1.59, side * (end - .038), .49, .31, .133);
      box(white, headLight, x, 1.64, side * (end + .04), model === 'harbor' ? .22 : .31, .108, .025);
      box(red, tailLight, x, 1.48, side * (end + .04), .158, .062, .025);
      const horn = across * (electric ? .56 : .45), elevation = electric ? 3.63 : 3.68;
      const z = side * (end - shape.slope - .41);
      tube(solid, steel, [horn, elevation, z], [horn, elevation, z + side * .20], .046);
      tube(solid, grille, [horn, elevation, z + side * .18], [horn, elevation, z + side * .23], .067);
    }
    if (electric) box(white, headLight, 0, 3.18, side * (end - shape.slope + .041), .23, .096, .051);
    lamps.push({ side, white: batchMeshes(white), red: batchMeshes(red) });
  }
  root.add(batchMeshes(solid), batchMeshes(windows), freightFittings(length, frame, steel, detail));
  for (const pane of windows.children) pane.castShadow = false;
  for (const { white, red } of lamps) {
    white.visible = false;
    red.visible = false;
    root.add(white, red);
  }
  if (moving) root.add(moving);
  return { root, lamps, wheelsets: moving?.getObjectsByProperty('name', 'rail-wheelset') as Group[] ?? [] };
}

export function createStagedMetroCar(model: MetroModelId, consist: MetroConsist, cabEnd: -1 | 0 | 1, powered: boolean): Group {
  const root = new Group(), profile = metroCarProfiles[model], length = consist.carLength;
  const roof = model === 'express' ? 3.51 : 3.6;
  root.name = `rail-staged-metro-${model}`;
  const paint = metal(profile.body, .37), lower = metal(profile.lower, .45), stripe = metal(profile.band, .43);
  const frame = metal(0x26363f), steel = metal(0x899395, .52, .41), window = metal(0x294456, .22, .37);
  for (const material of [paint, lower, stripe]) detailSurface(material, model === 'steel' ? 'steel' : 'paint');
  detailSurface(steel, 'steel');
  const cabs = consist.cars === 1 ? [-1, 1] : cabEnd ? [cabEnd] : [];
  const { width, centers } = carDoors(consist, model, cabs);
  const half = length / 2, rake = METRO_NOSE_DEPTH[model];
  const start = -half + (cabs.includes(-1) ? rake : 0), end = half - (cabs.includes(1) ? rake : 0);
  underframe(root, frame, start, end);
  if (model !== 'maglev') bogies(root, length, frame, steel, false);
  const height = roof - .22;
  section(root, paint, [[-1.43, 1.10], [1.43, 1.10], [1.43, height], [1.10, roof], [-1.10, roof],
    [-1.43, height]], start, end, .027);
  const roofTint = METRO_ROOF_COLORS[model];
  if (roofTint) section(root, metal(roofTint, .48), [[-1.07, roof], [1.07, roof], [.97, roof + .06],
    [-.97, roof + .06]], start + .1, end - .1, .014);
  for (const side of [-1, 1]) {
    const midpoint = (start + end) / 2;
    box(root, lower, side * 1.443, 1.48, midpoint, .039, .62, end - start - .10);
    box(root, stripe, side * 1.47, 1.80, midpoint, .019, .082, end - start - .09);
    for (const center of centers) {
      box(root, frame, side * 1.469, 2.06, center, .034, 1.95, width + .054);
      for (const offset of [-1, 1]) {
        const z = center + offset * width / 4;
        box(root, paint, side * 1.492, 2.085, z, .025, 1.93, width / 2 - .008);
        box(root, window, side * 1.512, 2.60, z, .022, .69, width / 2 - .16);
      }
      box(root, steel, side * 1.457, 1.095, center, .125, .046, width + .05);
    }
    for (let i = 0; i <= centers.length; i++) {
      const from = i ? centers[i - 1] + width / 2 : start, to = i < centers.length ? centers[i] - width / 2 : end;
      if (to - from < .53) continue;
      const windows = Math.max(1, Math.round((to - from) / 1.85)), pitch = (to - from) / windows;
      for (let slot = 0; slot < windows; slot++) {
        const z = from + pitch * (slot + .5), y = (profile.windowTop + profile.sill) / 2;
        box(root, frame, side * 1.463, y, z, .026, profile.windowTop - profile.sill + .06, pitch - .17);
        box(root, window, side * 1.482, y, z, .022, profile.windowTop - profile.sill, pitch - .26);
      }
    }
    if (!cabs.includes(side)) box(root, frame, 0, 2.23, side * (half + .025), 1.55, 2.23, .16);
  }
  for (const z of [-length * .23, length * .24]) box(root, steel, 0, roof + .11, z, model === 'airport' ? 1.70 : 1.36, .25, 2.26);
  if (powered && model !== 'maglev') addRailPantograph(root, 0, roof + .062);
  batchMeshes(root);
  if (model === 'maglev') root.add(maglevSuspension(start, end, lower, stripe, false));
  for (const side of cabs) {
    const nose = createMetroNose(model, side * half, side, paint, frame, stripe, { interior: false, lower });
    root.add(nose.root, nose.glazing);
    setMetroLampDirection([nose.lamps], 0);
  }
  return root;
}

function hopper(root: Group, kind: 'ore' | 'coal' | 'grain', length: number, load: number, detail: boolean,
  paint: MeshStandardMaterial, frame: MeshStandardMaterial): void {
  const covered = kind === 'grain', half = length / 2 - .57;
  const material = metal(kind === 'coal' ? 0x221d19 : 0x634337, .95, .025);
  const width = kind === 'ore' ? 1.15 : 1.28, rim = covered ? 3.21 : 2.81;
  const outline: [number, number][] = [[-.70, .97], [.70, .97], [width - .10, 1.98], [width, rim],
    [-width, rim], [-width + .10, 1.98]];
  if (covered) section(root, paint, outline, -half, half);
  else box(root, paint, 0, .99, 0, 1.41, .12, 2 * half);
  for (const side of [-1, 1]) {
    if (!covered) {
      section(root, paint, [[.70, .97], [width - .10, 1.98], [width, rim], [width - .10, rim],
        [width - .20, 1.98], [.61, .97]].map(([x, y]) => [side * x, y]), -half, half, .014);
      const end = side * (half - .052);
      section(root, paint, outline, end - .052, end + .052, .013);
    }
    box(root, frame, side * width, rim, 0, .14, .105, length - .97);
    for (let z = -half + .58; detail && z < half - .31; z += .95) {
      const brace = box(root, paint, side * (width - .07), (rim + 1.64) / 2, z, .15, rim - 1.64, .103);
      brace.rotation.z = -side * .086;
    }
    box(root, frame, 0, .71, side * length * .2, .73, .27, .66);
  }
  if (covered) {
    section(root, paint, [[-width, 3.205], [width, 3.205], [.79, 3.59], [-.79, 3.59]], -half + .08, half - .08);
    for (const z of [-length * .31, 0, length * .31]) box(root, frame, 0, 3.62, z, .86, .088, .72);
  } else {
    if (load > 0) {
      const fill = load / 75, surface = 1.02 + fill * (rim - .90), cargoWidth = .59 + fill * (width - .71);
      section(root, material, [[-cargoWidth, surface - .085], [cargoWidth, surface - .085], [.56, surface + .10],
        [-.51, surface + .08]], -half + .15, half - .15, .008);
      const stones = Math.ceil(length * (.7 + 1.3 * fill));
      for (let i = 0; detail && i < stones; i++) {
        const stone = new Mesh(new DodecahedronGeometry(.14 + .052 * (i % 3), 0), material);
        stone.position.set(((i * 7) % 11 - 5) * cargoWidth * .143, surface + .055, -half + .35 + i * (2 * half - .7) / stones);
        stone.rotation.set(i * .43, i * 1.38, i * .29); stone.scale.y = .56;
        root.add(stone);
      }
    }
  }
}

function tanker(root: Group, length: number, detail: boolean, paint: MeshStandardMaterial, frame: MeshStandardMaterial,
  steel: MeshStandardMaterial): void {
  const canister = new Mesh(new CapsuleGeometry(1.12, length - 3.99, detail ? 7 : 4, detail ? 24 : 14).rotateX(Math.PI / 2), paint);
  canister.position.y = 2.21;
  root.add(canister);
  for (const z of [-length * .285, length * .285]) {
    box(root, frame, 0, 1.24, z, 1.85, .50, .61);
    tube(root, frame, [0, 2.21, z - .072], [0, 2.21, z + .072], 1.139, detail ? 24 : 14);
  }
  tube(root, steel, [0, 3.25, 0], [0, detail ? 3.57 : 3.48, 0], .33, 16);
  if (!detail) return;
  box(root, frame, 0, 3.46, 0, 1.92, .07, 1.48);
  tube(root, paint, [0, 3.57, 0], [0, 3.63, 0], .39, 16);
  tube(root, frame, [-.13, 3.59, -.37], [.13, 3.59, -.37], .045);
  tube(root, frame, [-.1, 3.71, 0], [.1, 3.71, 0], .018);
  for (const side of [-1, 1]) {
    tube(root, frame, [side * .1, 3.63, 0], [side * .1, 3.71, 0], .018);
    box(root, frame, 0, 3.36, side * .62, .5, .15, .12);
    tube(root, frame, [-.9, 3.77, side * .7], [.9, 3.77, side * .7], .026);
    for (const z of [-.7, .7]) {
      tube(root, frame, [side * .9, 3.48, z], [side * .9, 3.77, z], .027);
      tube(root, frame, [side * .9, 3.77, z], [side * .9, 3.77, z / 2], .026);
    }
    const foot = side * 1.25, landing = side * .93, bendY = 2.69, topY = 3.47;
    for (const z of [-.28, .28]) {
      tube(root, steel, [foot, .99, z], [foot, bendY, z], .026);
      tube(root, steel, [foot, bendY, z], [landing, topY, z], .026);
    }
    for (let y = 1.12; y < 3.46; y += .285) {
      const x = foot + (landing - foot) * Math.max(0, y - bendY) / (topY - bendY);
      tube(root, steel, [x, y, -.29], [x, y, .29], .021);
    }
  }
}

function boxLoad(root: Group, kind: 'containers' | 'refrigerated', length: number, load: number, detail: boolean,
  paint: MeshStandardMaterial, frame: MeshStandardMaterial, steel: MeshStandardMaterial): void {
  if (!load && kind === 'containers') return;
  const count = kind === 'containers' && length >= 14 ? 2 : 1;
  const span = (length - 1.12) / count;
  for (let i = 0; i < count; i++) {
    const center = (i - (count - 1) / 2) * span, end = center + span / 2 - .08;
    box(root, paint, 0, 2.15, center, 2.52, 2.20, span - .18);
    for (const side of [-1, 1]) {
      for (const y of [1.085, 3.21]) box(root, frame, side * 1.265, y, center, .093, .09, span - .18);
      for (const z of [center - span / 2 + .09, end]) box(root, frame, side * 1.265, 2.15, z, .091, 2.20, .094);
      if (!detail) continue;
      for (let z = center - span / 2 + .28; z < end - .22; z += .31)
        box(root, paint, side * 1.269, 2.15, z, .061, 1.986, .11);
      tube(root, steel, [side * .44, 1.22, end + .02], [side * .44, 3.12, end + .02], .027);
      box(root, frame, side * .22, 1.73, end + .024, .31, .077, .035);
    }
    if (kind === 'refrigerated') {
      const nose = center - span / 2 + .072;
      box(root, frame, 0, 2.35, nose, 1.61, 1.42, .17);
      for (let i = 0; detail && i < 9; i++) box(root, steel, 0, 1.81 + i * .129, nose - .095, 1.35, .038, .019);
    }
  }
}

function reinforceWagon(root: Group, kind: RailCargo, length: number, load: number, frame: Material, steel: Material, paint: Material) {
  const end = length / 2 - .49;
  for (const side of [-1, 1]) {
    box(root, frame, side * 1.30, .93, 0, .14, .19, length - .56);
    switch (kind) {
      case 'tank':
        tube(root, steel, [0, 2.21, side * (end * .32 - .05)], [0, 2.21, side * (end * .32 + .05)], 1.15, 16);
        box(root, frame, side * .51, 3.29, 0, .33, .074, length - 3.8);
        break;
      case 'ore': case 'coal': {
        const x = side * (kind === 'ore' ? 1.16 : 1.29);
        box(root, paint, x, 3.02, 0, .11, .36, 2 * end);
        box(root, steel, 0, 3.02, side * end, 2 * Math.abs(x), .36, .11);
        for (let z = -end + .13; z < end - .12; z += 1.5)
          tube(root, frame, [x * .84, 1.47, z], [x * 1.06, 3.16, z], .068);
        break;
      }
      case 'grain':
        box(root, frame, side * .69, 3.67, 0, .24, .09, 2 * end - .22);
        for (let z = -end + .28; z < end - .22; z += 1.8)
          tube(root, steel, [side * 1.32, 3.17, z], [side * .74, 3.64, z], .049);
        break;
      case 'timber':
        box(root, paint, 0, 1.94, side * end, 2.58, 1.95, .12);
        for (const x of [-1.16, 0, 1.16]) box(root, frame, x, 1.94, side * (end + .09), .12, 2, .08);
        break;
      case 'steel':
        box(root, paint, side * 1.11, 1.68, 0, .09, 1.31, 2 * end);
        box(root, frame, 0, 1.68, side * end, 2.33, 1.31, .10);
        break;
      case 'vehicles':
        box(root, paint, side * 1.36, 2.12, 0, .063, 2.24, 2 * end);
        for (const y of [1.78, 2.98]) box(root, frame, side * 1.398, y, 0, .033, .22, 2 * end - .13);
        break;
      case 'machinery':
        for (const z of [-end, 0, end]) box(root, frame, side * 1.26, 1.69, z, .15, 1.47, .15);
        box(root, steel, side * 1.26, 2.33, 0, .14, .13, 2 * end);
        break;
      case 'containers': case 'refrigerated':
        if (!load && kind === 'containers') break;
        for (const y of [1.19, 3.09]) box(root, steel, side * 1.335, y, 0, .068, .085, 2 * end - .22);
        for (let z = -end + .21; z < end; z += 2.3) box(root, frame, side * 1.335, 2.14, z, .073, 1.98, .11);
        break;
    }
  }
  if (kind === 'vehicles' || kind === 'steel') {
    const height = kind === 'vehicles' ? 3.28 : 2.4;
    section(root, steel, [[-1.4, height], [1.4, height], [1.07, height + .23], [-1.07, height + .23]], -end, end);
  }
}

export function createWagonModel(kind: RailCargo, length: number, load: number, detail = true, animated = false, reinforced = false): Group {
  const root = new Group();
  root.name = `rail-cargo-${kind}${reinforced ? '-reinforced' : ''}`;
  const frame = metal(0x353c3d), steel = metal(0x9a9d95, .43, .55), paint = metal(cargoPaint[kind], .59);
  detailSurface(steel, 'steel');
  if (kind !== 'timber') detailSurface(paint, kind === 'steel' ? 'steel' : 'paint');
  const moving = animated && detail ? new Group() : undefined;
  if (moving) moving.name = 'rail-running-gear';
  underframe(root, frame, -length / 2, length / 2);
  bogies(root, length, frame, steel, detail, 2, moving);
  if (kind === 'ore' || kind === 'coal' || kind === 'grain') hopper(root, kind, length, load, detail, paint, frame);
  else if (kind === 'tank') tanker(root, length, detail, paint, frame, steel);
  else if (kind === 'containers' || kind === 'refrigerated') boxLoad(root, kind, length, load, detail, paint, frame, steel);
  else if (kind === 'timber') {
    const endGrain = metal(0xbe8e5b, .94, .02);
    for (const side of [-1, 1]) for (const z of [-length * .39, 0, length * .39]) {
      box(root, frame, side * 1.229, 1.84, z, .134, 1.82, .159);
      if (detail) box(root, steel, side * 1.229, 2.734, z, .15, .068, .165);
    }
    for (let row = 0; load && row < Math.ceil(load / 25); row++) for (let i = row % 2; i < 5 - row % 2; i++) {
      const x = (i - 2) * .445 + (row % 2 ? .192 : 0), y = 1.178 + row * .368, edge = length / 2 - .65 - (i % 3) * .15;
      const radius = .212 + i % 3 * .015;
      tube(root, paint, [x, y, -edge], [x, y, edge], radius, detail ? 10 : 6);
      if (detail) for (const side of [-1, 1]) {
        tube(root, endGrain, [x, y, side * edge], [x, y, side * (edge + .012)], radius * .88, 10);
        tube(root, paint, [x, y, side * (edge + .012)], [x, y, side * (edge + .017)], radius * .48, 10);
      }
    }
    if (load) for (const z of [-length * .28, length * .28]) box(root, frame, 0, 1.25 + .368 * (Math.ceil(load / 25) - 1) + .16, z, 2.31, .055, .086);
  } else if (kind === 'steel' && load) {
    for (let z = -length / 2 + 1.78; z < length / 2 - 1.19; z += 2.3) {
      // The lathe creates a hollow coil, including the inside of the bore.
      const profile = [[.28, -.65], [.68, -.65], [.72, -.60], [.72, .60], [.68, .65], [.28, .65], [.28, -.65]]
        .map(([r, y]) => new Vector2(r, y));
      const coil = new Mesh(new LatheGeometry(profile, detail ? 20 : 12).rotateZ(Math.PI / 2), paint);
      coil.position.set(0, 1.61, z);
      root.add(coil);
      for (const side of [-1, 1]) box(root, frame, 0, 1.057, z + side * .64, 1.69, .19, .30);
    }
  } else if (kind === 'vehicles') {
    const glass = metal(0x1e3c51, .24), accent = metal(0xa54a40, .42);
    for (const y of [.98, 2.18]) {
      box(root, frame, 0, y, 0, 2.64, .10, length - .56);
      for (let z = -length / 2 + 2.55; load && z < length / 2 - 1.65; z += 4.3) {
        box(root, y < 2 ? paint : accent, 0, y + .32, z, 1.79, .39, 3.65);
        section(root, glass, [[-.67, y + .50], [.67, y + .50], [.54, y + .91], [-.54, y + .91]], z - .63, z + .91, .05);
        for (const side of [-1, 1]) for (const wheel of [-1.08, 1.11])
          tube(root, frame, [side * .72, y + .21, z + wheel], [side * .942, y + .21, z + wheel], .23, 8);
      }
    }
    for (const side of [-1, 1]) {
      for (let z = -length / 2 + .5; z < length / 2; z += detail ? 2.28 : 3.55)
        box(root, paint, side * 1.274, 2.04, z, .10, 2.16, .14);
      box(root, steel, side * 1.277, 3.091, 0, .098, .095, length - .56);
    }
  } else if (kind === 'machinery' && load) {
    const glass = metal(0x29434c, .31);
    for (const z of [-length * .24, length * .25]) {
      for (const side of [-1, 1]) box(root, frame, side * .67, 1.23, z, .57, .47, 3.27);
      box(root, paint, -.16, 1.69, z, 1.57, .71, 2.13);
      box(root, glass, -.53, 2.305, z + .53, .79, .81, 1.05);
      box(root, paint, -.53, 2.73, z + .53, .88, .096, 1.15);
      tube(root, paint, [.38, 1.89, z + .18], [.42, 2.64, z - 1.04], .129);
      tube(root, paint, [.42, 2.64, z - 1.04], [.44, 1.42, z - 1.77], .097);
      box(root, frame, .44, 1.17, z - 1.53, .60, .31, .72);
      if (detail) tube(root, steel, [.49, 1.85, z - .12], [.50, 2.36, z - .92], .036);
    }
  }
  if (reinforced) reinforceWagon(root, kind, length, load, frame, steel, paint);
  batchMeshes(root);
  if (detail) root.add(freightFittings(length, frame, steel));
  if (moving) root.add(moving);
  return root;
}

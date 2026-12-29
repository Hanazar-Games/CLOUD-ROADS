import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  Vector3, type Material,
} from 'three';
import { MetroWindshield, vintageWindshield } from './MetroWindshield';
import { batchMeshes } from '../aviation/model-utils.js';
import { METRO_NOSE_DEPTH, type MetroModelId } from './MetroConfig';

const noseShapes = {
  steel:     { round: 3.48, rake: .19, glass: .78, gap: .24, rise: 0, brow: 1.71 },
  jade:      { round: 1.94, rake: .48, glass: .73, gap: .17, rise: .07, brow: 1.73 },
  vista:     { round: 1.29, rake: .54, glass: .89, gap: .07, rise: .18, brow: 1.68 },
  maglev:    { round: .91, rake: .73, glass: .67, gap: .012, rise: .26, brow: 1.58 },
  standard:  { round: 1.48, rake: .51, glass: .74, gap: .19, rise: .08, brow: 1.76 },
  airport:   { round: 1.52, rake: .59, glass: .71, gap: .06, rise: .16, brow: 1.70 },
  mountain:  { round: 1.85, rake: .44, glass: .83, gap: .29, rise: .02, brow: 1.76 },
  urban:     { round: 1.86, rake: .42, glass: .77, gap: .23, rise: -.09, brow: 1.82 },
  rapid:     { round: 1.17, rake: .63, glass: .67, gap: .13, rise: .23, brow: 1.66 },
  coastal:   { round: 1.24, rake: .58, glass: .79, gap: .16, rise: .29, brow: 1.61 },
  express:   { round: 1.03, rake: .70, glass: .67, gap: 0, rise: .19, brow: 1.68 },
  intercity: { round: .93, rake: .74, glass: .62, gap: .035, rise: .14, brow: 1.63 },
};

export function hasMetroNose(model: MetroModelId): model is keyof typeof noseShapes {
  return Object.hasOwn(noseShapes, model);
}

function lampGroups(side: number, vintage = false): MetroLamps {
  const white = new Group(), red = new Group();
  white.name = 'metro-headlights';
  red.name = 'metro-tail-lights';
  white.visible = side < 0;
  red.visible = !white.visible;
  const head = new MeshStandardMaterial({ color: 0xfffefa, emissive: vintage ? 0xffcb87 : 0xc3f4ff, emissiveIntensity: 1.5 });
  const tail = new MeshStandardMaterial({ color: 0xbf1015, emissive: 0xff0811, emissiveIntensity: 1.6 });
  return { side, white, red, head, tail };
}

export interface MetroLamps {
  side: number;
  white: Group;
  red: Group;
  head: MeshStandardMaterial;
  tail: MeshStandardMaterial;
  windshield?: MetroWindshield;
}

export function setMetroLampDirection(lamps: MetroLamps[], direction: number): void {
  for (const { side, white, red } of lamps) {
    white.visible = side === -direction;
    red.visible = !white.visible;
  }
}

export function vintageLamps(root: Group, end: number, side: number): MetroLamps {
  const lamps = lampGroups(side, true);
  for (const across of [-1, 1]) {
    for (const [group, mat, y, r] of [[lamps.white, lamps.head, 1.4, .075], [lamps.red, lamps.tail, 1.65, .042]] as const) {
      const lens = new Mesh(new CylinderGeometry(r, r, .026, 20).rotateX(Math.PI / 2), mat);
      lens.position.set(across * .881, y, end - side * .013);
      group.add(lens);
    }
  }
  root.add(batchMeshes(lamps.white), batchMeshes(lamps.red));
  return lamps;
}

function patch(parent: Group, material: Material, side: number, columns: number, rows: number,
  point: (u: number, v: number) => Vector3): void {
  const vertices: number[] = [], uv: number[] = [], indices: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const u = i / columns, v = j / rows;
    point(u, v).toArray(vertices, vertices.length);
    uv.push(side < 0 ? 1 - u : u, v);
    if (i && j) {
      const d = j * (columns + 1) + i, c = d - 1, b = d - columns - 1, a = b - 1;
      if (side > 0) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  parent.add(new Mesh(geometry, material));
}

function vintageShell(root: Group, glazing: Group, end: number, side: number, paint: Material, lower: Material,
  band: Material, trim: Material, glass: Material) {
  const depth = METRO_NOSE_DEPTH.vintage;
  const panel = (material: Material, x: number, y: number, width: number, height: number, inset = .08, length = depth - inset) => {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, end - side * (inset + length / 2));
    root.add(mesh);
  };
  panel(trim, 0, .73, 2.49, .44, .17);
  panel(lower, 0, 1.365, 2.84, .93);
  panel(band, 0, 1.87, 2.84, .08);
  panel(paint, 0, 2.84, 2.84, .36);
  panel(trim, 0, 2.86, 1.14, .14, .057, .03);
  const cap = new BoxGeometry(2.84, .58, depth - .08, 1, 8, 1);
  const vertices = cap.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const height = vertices.getY(i) + .29;
    vertices.setX(i, vertices.getX(i) * (1 - .21 * (1 - Math.sqrt(Math.max(0, 1 - (height / .58) ** 2)))));
  }
  cap.computeVertexNormals();
  const roof = new Mesh(cap, trim);
  roof.position.set(0, 3.31, end - side * (depth + .08) / 2);
  root.add(roof);
  for (const a of [-1, 1]) {
    panel(paint, a * 1.29, 2.285, .26, .75);
    panel(paint, a * .38, 2.285, .14, .75, .08, .085);
    panel(trim, a * .35, 1.97, .026, 1.68, .058, .026);
    for (const [y, radius] of [[1.40, .119], [1.65, .057]]) {
      const bezel = new Mesh(new CylinderGeometry(radius, radius, .078, 16).rotateX(Math.PI / 2), trim);
      bezel.position.set(a * .881, y, end - side * .058);
      root.add(bezel);
    }
  }
  for (const x of [-.805, 0, .805]) {
    const width = x ? .71 : .62;
    for (const a of [-1, 1]) {
      panel(trim, x + a * width / 2, 2.285, .044, .77, .052, .046);
      panel(trim, x, 2.285 + a * .375, width, .044, .052, .046);
    }
    patch(glazing, glass, side, 1, 1, (s, t) => new Vector3(x + (s - .5) * width, 1.91 + .75 * t, end - side * .084));
  }
  batchMeshes(root);
  batchMeshes(glazing);
  return vintageLamps(root, end, side);
}

export function createMetroNose(model: MetroModelId, end: number, side: number,
  paint: MeshStandardMaterial, trim: MeshStandardMaterial, band: MeshStandardMaterial,
  { interior = true, sign, lower = paint, doubleStripe = false }: {
    interior?: boolean; sign?: Material; lower?: MeshStandardMaterial; doubleStripe?: boolean;
  } = {}) {
  const root = new Group(), glazing = new Group();
  root.name = `metro-nose-${model}`;
  glazing.name = 'metro-nose-glazing';
  const glass = new MeshStandardMaterial({ color: 0x153951, roughness: .14, metalness: .28,
    transparent: interior, opacity: interior ? .34 : 1, depthWrite: !interior, side: DoubleSide, forceSinglePass: true });
  if (model === 'vintage') {
    const lamps = vintageShell(root, glazing, end, side, paint, lower, band, trim, glass);
    if (interior) lamps.windshield = vintageWindshield(root, (glazing.children[0] as Mesh).geometry, end, side);
    return { root, glazing, lamps };
  }
  const shape = noseShapes[model], depth = METRO_NOSE_DEPTH[model], express = model === 'express';
  const shell = interior ? paint.clone() : paint;
  const apron = interior ? trim.clone() : trim;
  if (interior) shell.side = apron.side = DoubleSide;
  const mask = new MeshStandardMaterial({ color: 0x101e29, metalness: .24, roughness: .23, side: DoubleSide });
  const lamps = lampGroups(side, model === 'steel');
  const roof = express ? 3.50 : 3.60, streamlined = depth > 1.5;
  const lightBar = shape.gap < .1;
  // Each section specifies height, half width and setback from the coupling plane.
  const sections = [
    [.49, 1.10, .17 + depth * .06], [.55, 1.20, .13 + depth * .06], [.88, 1.32, .07 + depth * .04],
    [1.04, 1.37, .058], [1.09, 1.41, .052], [1.12, 1.45, .036], [1.36, 1.45, .009],
    [1.54, 1.45, 0], [1.72, 1.45, depth * .012], [1.88, 1.45, depth * .046],
    [1.98, 1.45, depth * .093], [2.04, 1.45, depth * .133],
    [2.12, 1.45, depth * (.122 + shape.rake * .08)], [2.26, 1.45, depth * (.102 + shape.rake * .22)],
    [2.76, 1.45, depth * (.034 + shape.rake * .72)], [2.92, 1.45, depth * (.013 + shape.rake * .88)],
    [3.00, 1.45, depth * (.004 + shape.rake * .96)],
    [3.04, 1.45, depth * shape.rake], [3.18, express ? 1.38 : 1.45, depth * (shape.rake + .084)],
    [3.32, express ? 1.31 : 1.45, depth * (shape.rake + .175)],
    [roof - .085, express ? 1.22 : 1.43, depth * (.68 + shape.rake * .33)],
    [roof - .022, express ? 1.09 : 1.39, depth * .96], [roof, express ? .95 : 1.33, depth],
  ];
  const point = (u: number, y: number, lift = 0, out = new Vector3()) => {
    let row = 1;
    while (row < sections.length - 1 && y > sections[row][0]) row++;
    const [y0, w0, z0] = sections[row - 1], [y1, w1, z1] = sections[row];
    const t = (y - y0) / (y1 - y0), width = w0 + t * (w1 - w0), inset = z0 + t * (z1 - z0);
    const a = u * Math.PI / 2, cos = Math.cos(a);
    const sweep = (depth - inset) * (1 - cos) ** shape.round;
    const corner = Math.max(0, Math.min(1, (y - 1.88) * 5.5, (3.36 - y) * 3.2));
    const arch = corner * (2.51 - y) * (1 - cos) * (streamlined ? .36 : .22);
    const crown = express ? Math.max(0, y - 3.32) * .44 * cos ** 2 : 0;
    return out.set((width + lift) * Math.sin(a), y + arch + crown, end - side * (inset + sweep - lift * cos));
  };
  const span = interior ? 32 : 16;
  const frame = (row: number) => shape.glass - (row === 11 ? .085 : row === 12 ? .022 :
    row === 15 ? .038 : row === 16 ? .092 : row >= 17 ? .17 : 0);
  const surface = (parent: Group, material: Material, start: number, stop: number, edge = 0) => {
    patch(parent, material, side, edge ? span / 4 : span, stop - start, (s, t) => {
      const row = start + Math.round(t * (stop - start)), width = frame(row);
      const u = edge ? (edge < 0 ? -1 : width) + s * (1 - width) : (s * 2 - 1) * width;
      return point(u, sections[row][0]);
    });
  };
  for (const edge of [-1, 0, 1]) {
    surface(root, apron, 0, 4, edge);
    surface(root, shell, 4, 10, edge);
    surface(root, mask, 10, 11, edge);
    surface(edge ? root : glazing, edge ? mask : glass, 11, 17, edge);
    surface(root, mask, 17, 19, edge);
    surface(root, shell, 19, sections.length - 1, edge);
  }
  patch(root, apron, -side, span, 1, (s, t) => {
    const p = point(2 * s - 1, .49);
    p.z += (end - side * depth - p.z) * t;
    return p;
  });
  patch(root, apron, -side, 1, 5, (s, t) => {
    const p = point(s * 2 - 1, sections[t * 5][0]);
    p.z = end - side * depth;
    return p;
  });
  if (express) {
    patch(root, trim, side, span, 5, (s, t) => {
      const y = sections[17 + t * 5][0];
      const p = point(s * 2 - 1, y);
      p.z = end - side * (depth + .012);
      return p;
    });
  }
  if (sign) patch(root, sign, side, 18, 2, (s, t) => point((s - .5) * .67, 3.072 + t * .19, .012));

  const ribbon = (group: Group, material: Material, from: number, to: number, lift: number,
    y: (u: number) => number, height: (s: number) => number) => {
    const segments = Math.max(interior ? 10 : 6, Math.ceil((to - from) * span * 1.5));
    patch(group, material, side, segments, 2, (s, t) => {
      const along = .5 - .5 * Math.cos(s * Math.PI);
      const u = from + (to - from) * along;
      return point(u, y(u) + (t - .5) * height(along), lift);
    });
  };
  const arch = (s: number) => Math.sqrt(4 * s * (1 - s));
  const brow = (u: number) => shape.brow + shape.rise * (u / .66) ** 2;
  if (model === 'steel' || model === 'jade') {
    const posts = model === 'steel' ? [-.21, .21] : [0];
    for (const u of posts) patch(root, paint, side, 2, 12, (s, t) => point(u + (s - .5) * .029, 2.005 + t * 1.07, .022));
    if (model === 'steel') {
      for (const u of posts) patch(root, trim, side, 1, 6, (s, t) => point(u + (s - .5) * .009, 1.10 + .92 * t, .024));
      for (const y of [1.51, 1.59, 1.67, 1.75]) ribbon(root, trim, -.185, .185, .023, () => y, () => .026);
    }
  }
  if (lightBar) {
    const wing = (u: number) => Math.sin(u * Math.PI / .71) ** 2;
    ribbon(root, mask, -.71, .71, .023, u => brow(u) - .026 - .056 * wing(u), t => {
      const u = t * 2 - 1;
      return .14 + .21 * wing(.71 * u) - .116 * u ** 12;
    });
  }
  for (const across of [-1, 1]) {
    const wing = (group: Group, material: Material, from: number, to: number, lift: number,
      line: (u: number) => number, height: (t: number) => number) =>
      ribbon(group, material, across > 0 ? from : -to, across > 0 ? to : -from, lift, line, t => height(across > 0 ? t : 1 - t));
    if (lower !== paint) {
      patch(root, lower, side, span / 2, 4, (s, t) => {
        const f = across > 0 ? s : 1 - s;
        return point(across * (.46 + .54 * f), 1.12 + t * (.02 + .64 * f), .008);
      });
    }
    const stripe = (u: number) => 1.29 + .51 * Math.sin((Math.abs(u) - .2) * Math.PI / 1.6);
    if (model === 'steel' && band !== paint) wing(root, band, .205, 1, .013, () => 1.80, () => .095);
    else if (band !== paint) wing(root, band, .2, 1, .013, stripe,
      t => t * (express ? .09 : .16) + (streamlined ? .16 : .09) * Math.sin(t * Math.PI));
    if (doubleStripe && model !== 'steel') wing(root, band, .35, 1, .013, u => stripe(u) - .19, t => .061 * t);
    if (model === 'steel') {
      for (const [u, y, r, group, material] of [[.39, 1.46, .112, lamps.white, lamps.head], [.53, 1.69, .07, lamps.red, lamps.tail]] as const) {
        const a = r / (2.27 * Math.cos(u * Math.PI / 2));
        wing(root, trim, u - a, u + a, .029, () => y, t => r * 2 * arch(t));
        wing(group, material, u - a * .74, u + a * .74, .037, () => y, t => r * 1.48 * arch(t));
      }
      wing(root, trim, .58, .73, .026, () => 1.46, () => .08);
      wing(lamps.white, lamps.head, .62, .69, .033, () => 1.46, () => .045);
      for (const y of [1.16, 1.24]) wing(root, trim, .235, .75, .026, () => y, () => .033);
      continue;
    }
    if (!lightBar) wing(root, mask, shape.gap - .035, .71, .023, u => brow(u) - .082, t => .034 + .30 * arch(t));
    wing(lamps.white, lamps.head, shape.gap, .65, .029, brow, t => .019 + .030 * arch(t));
    wing(lamps.red, lamps.tail, .36, .65, .030, brow, t => .026 + .044 * arch(t));
    if (model === 'intercity' || model === 'airport' || model === 'maglev') {
      wing(lamps.white, lamps.head, shape.gap + .014, .285, .029, u => brow(u) - .061, () => .018);
    }
    if (streamlined || model === 'urban') {
      const count = model === 'urban' ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const offset = .31 + i * .215 / count;
        const line = (u: number) => brow(u) - .125;
        wing(root, trim, offset, offset + .19 / count, .029, line, t => .055 + .046 * arch(t));
        wing(lamps.white, lamps.head, offset + .008, offset + .19 / count - .008, .036, line, t => .028 + .026 * arch(t));
      }
      wing(lamps.red, lamps.tail, .32, .525, .038, u => brow(u) - .125, () => .025);
    } else {
      for (const offset of model === 'mountain' ? [.43] : [.365, .46]) {
        const y = brow(offset) - .135, radius = model === 'mountain' ? .096 : .061;
        const lens = (group: Group, material: Material, r: number, lift: number) => {
          const angle = Math.asin(r / (1.45 * Math.cos(offset * Math.PI / 2))) * 2 / Math.PI;
          wing(group, material, offset - angle, offset + angle, lift, () => y, t => 2 * r * arch(t));
        };
        lens(root, paint, radius + .012, .027);
        lens(root, trim, radius, .032);
        lens(lamps.white, lamps.head, radius * .76, .039);
      }
    }
    if (interior) {
      wing(root, mask, .235, .65, .017, () => .836, t => .032 + .185 * arch(t));
      for (const y of [.80, .858]) wing(root, trim, .26, .615, .033, () => y, () => .022);
    }
  }
  ribbon(root, mask, -.213, .213, .021, () => 1.30, t => .115 + .094 * arch(t));
  ribbon(root, mask, -.186, .186, .014, () => .865, t => .223 + .152 * arch(t));
  ribbon(root, paint, -.167, .167, .024, () => .865, t => .18 + .14 * arch(t));
  ribbon(root, trim, -.056, .056, .037, () => .89, t => .026 + .034 * arch(t));
  if (interior) {
    ribbon(root, mask, -.94, .94, .014, () => .567, t => .049 * arch(t));
    for (const y of [1.246, 1.30, 1.354]) ribbon(root, trim, -.196, .196, .028, () => y, () => .018);
  }
  batchMeshes(root);
  if (interior) {
    lamps.windshield = new MetroWindshield(root, (glazing.children[0] as Mesh).geometry, (x, y, lift, out) => {
      const u = Math.asin(x / 1.45) * 2 / Math.PI;
      const arch = point(u, y, 0, out).y - y;
      return point(u, y - arch, lift, out);
    });
  }
  root.add(batchMeshes(lamps.white), batchMeshes(lamps.red));
  return { root, glazing, lamps };
}

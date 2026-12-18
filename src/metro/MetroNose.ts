import { BoxGeometry, BufferGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, TubeGeometry, Vector3 } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import { METRO_NOSE_DEPTH, type MetroModelId } from './MetroConfig';

const outline = [[-.82, 0], [.82, 0], [1, .12], [1, .56], [.97, .77], [.80, .94], [.55, 1],
  [-.55, 1], [-.80, .94], [-.97, .77], [-1, .56], [-1, .12]];

const noseShapes = {
  standard: { tip: 1.20, roof: 3.60, taper: 1, lampWidth: 2.04, lampY: 1.91, slopedGlass: false, lampGap: 0, lampAngle: 0 },
  express: { tip: .68, roof: 3.51, taper: 1, lampWidth: 1.18, lampY: 1.73, slopedGlass: true, lampGap: 0, lampAngle: 0 },
  urban: { tip: 1.32, roof: 3.60, taper: 1, lampWidth: 1.78, lampY: 1.89, slopedGlass: false, lampGap: 0, lampAngle: 0 },
  rapid: { tip: .92, roof: 3.60, taper: 1, lampWidth: 1.52, lampY: 1.83, slopedGlass: true, lampGap: 0, lampAngle: 0 },
  coastal: { tip: 1.05, roof: 3.60, taper: .84, lampWidth: 1.62, lampY: 1.76, slopedGlass: false, lampGap: .30, lampAngle: .18 },
  intercity: { tip: .74, roof: 3.60, taper: 1.55, lampWidth: 1.28, lampY: 1.75, slopedGlass: true, lampGap: .085, lampAngle: .04 },
};

export function hasMetroNose(model: MetroModelId): model is keyof typeof noseShapes {
  return Object.hasOwn(noseShapes, model);
}

export function createMetroNose(model: keyof typeof noseShapes, end: number, side: number,
  paint: MeshStandardMaterial, trim: MeshStandardMaterial, band: MeshStandardMaterial, interior = true) {
  const { tip, roof, taper, lampWidth, lampY, slopedGlass: future, lampGap, lampAngle } = noseShapes[model], depth = METRO_NOSE_DEPTH[model];
  const root = new Group(), glazing = new Group();
  root.name = `metro-nose-${model}`;
  glazing.name = 'metro-nose-glazing';
  const positions: number[] = [], uv: number[] = [], hull: number[] = [], windscreen: number[] = [], accents: number[] = [];
  const rings = 17, count = outline.length, bottom = 1.12;
  const radius = (t: number) => tip + (1.43 - tip) * Math.sin(Math.min(1, t) * Math.PI / 2) ** taper;
  for (let ring = 0; ring < rings; ring++) {
    const t = ring / (rings - 1), width = radius(t);
    const top = 1.96 + (roof - 1.96) * (t * t * (3 - 2 * t));
    for (const [x, y] of outline) {
      positions.push(x * width, bottom + y * (top - bottom), end - side * depth * t);
      uv.push((x + 1) / 2, t);
    }
    if (ring === 0) continue;
    for (let edge = 0; edge < count; edge++) {
      const a = (ring - 1) * count + edge, b = (ring - 1) * count + (edge + 1) % count;
      const c = ring * count + edge, d = ring * count + (edge + 1) % count;
      const glass = future ? ring >= 6 && ring <= 14 && edge >= 4 && edge <= 8
        : ring >= 4 && ring <= 15 && edge >= 3 && edge <= 9;
      const indices = glass ? windscreen : edge === 2 || edge === 10 ? accents : hull;
      indices.push(...(side > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
  }
  for (let edge = 1; edge < count - 1; edge++) hull.push(...(side > 0 ? [0, edge, edge + 1] : [0, edge + 1, edge]));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex([...hull, ...windscreen, ...accents]);
  geometry.computeVertexNormals();
  const glass = new MeshStandardMaterial({ color: 0x234c60, roughness: .16, metalness: .28,
    transparent: interior, opacity: interior ? .42 : 1, depthWrite: !interior, side: DoubleSide });
  for (const [indices, material, parent] of [[hull, paint, root], [windscreen, glass, glazing], [accents, band, root]] as const) {
    const surface = geometry.clone();
    surface.setIndex(indices);
    parent.add(new Mesh(surface, material));
  }
  geometry.dispose();
  const skirt = new BoxGeometry(2, 1, 1, 1, 3, 8);
  const vertices = skirt.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const down = .5 - vertices.getY(i), back = .5 - side * vertices.getZ(i);
    const inset = .025 + .14 * down ** 2 + back * (1.04 - .14 * down ** 2);
    const width = radius(inset / depth) * (.81 - .14 * down ** 2);
    vertices.setXYZ(i, vertices.getX(i) * width, bottom - down * .62, end - side * inset);
  }
  skirt.computeVertexNormals();
  root.add(new Mesh(skirt, trim));
  const hatch = new Mesh(new BoxGeometry(.55, .25, .08), paint);
  hatch.position.set(0, .87, end - side * .047);
  const latch = new Mesh(new BoxGeometry(.21, .055, .032), trim);
  latch.position.set(0, .89, end - side * .002);
  root.add(hatch, latch);
  const first = future ? 5 : 3, last = future ? 14 : 15, left = future ? 4 : 3, right = future ? 9 : 10;
  const point = (ring: number, edge: number) => new Vector3().fromArray(positions, (ring * count + edge) * 3);
  const perimeter: Vector3[] = [];
  for (let edge = left; edge <= right; edge++) perimeter.push(point(first, edge));
  for (let ring = first + 1; ring <= last; ring++) perimeter.push(point(ring, right));
  for (let edge = right - 1; edge >= left; edge--) perimeter.push(point(last, edge));
  for (let ring = last - 1; ring > first; ring--) perimeter.push(point(ring, left));
  root.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(perimeter, true, 'centripetal'), 72, .022, 6, true), trim));
  const lampMaterial = new MeshStandardMaterial({ color: 0xe4ffff, emissive: 0xb5fff8, emissiveIntensity: 1.4 });
  const lights = new Group();
  const lens = lampGap ? (lampWidth - lampGap) / 2 : lampWidth;
  for (const sideOfLens of lampGap ? [-1, 1] : [0]) {
    const lamps = new Mesh(new BoxGeometry(lens, future ? .047 : .072, .035), lampMaterial);
    lamps.position.set(sideOfLens * (lens + lampGap) / 2, lampY, end + side * .025);
    lamps.rotation.z = sideOfLens * lampAngle;
    const recess = new Mesh(new BoxGeometry(lens + .085, .137, .045), trim);
    recess.position.copy(lamps.position); recess.position.z -= side * .025;
    recess.rotation.z = lamps.rotation.z;
    root.add(recess); lights.add(lamps);
  }
  for (const across of [-1, 1]) {
    const lower = new Mesh(new BoxGeometry(future ? .22 : .31, .08, .03), lampMaterial);
    lower.position.set(across * (future ? .43 : .92), 1.35, end + side * .024);
    lights.add(lower);
    const bezel = new Mesh(new BoxGeometry(future ? .27 : .37, .128, .032), trim);
    bezel.position.copy(lower.position); bezel.position.z -= side * .018;
    root.add(bezel);
  }
  const grilleWidth = future ? .51 : 1.21;
  const recess = new Mesh(new BoxGeometry(grilleWidth, .23, .024), trim);
  recess.position.set(0, 1.40, end + side * .009);
  root.add(recess);
  for (const y of [1.335, 1.4, 1.465]) {
    const slat = new Mesh(new BoxGeometry(grilleWidth - .06, .018, .019), paint);
    slat.position.set(0, y, end + side * .026);
    root.add(slat);
  }
  batchMeshes(root);
  if (interior) {
    const wipers = new Group();
    wipers.name = 'metro-windscreen-wipers';
    const onGlass = (ring: number, x: number) => {
      const p = point(ring, 6);
      if (Math.abs(x) > 1) p.lerp(point(ring, 5), (Math.abs(x) - 1) * .55 / .25);
      else p.x *= Math.abs(x);
      return p.set(Math.sign(x) * p.x, p.y + .013, p.z + side * .014);
    };
    for (const across of [-1, 1]) {
      const ring = first + (future ? 1 : 2);
      const pivot = onGlass(first, across * 1.32), joint = onGlass(ring, across);
      const arm = [pivot, pivot.clone().lerp(joint, .54), joint];
      const blade = [onGlass(ring, across * .61), joint, onGlass(ring, across * 1.38)];
      for (const [curve, radius] of [[arm, .009], [blade, .012]] as const) {
        wipers.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(curve), 8, radius, 6), trim));
      }
    }
    root.add(batchMeshes(wipers));
  }
  return { root, glazing, lamps: batchMeshes(lights).children[0] as Mesh<BufferGeometry, MeshStandardMaterial> };
}

import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Uint8BufferAttribute } from 'three';
import { accessRoadProfile } from '../road/RoadProfile';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import { AIRPORT_ACCESS, airportAccessHeight } from './AirportAccess';
import { batchMeshes } from './model-utils.js';

export function createAirportAccess(elevation: number, material: MeshStandardMaterial, profile = accessRoadProfile()): Group {
  const root = new Group(); root.name = 'airport-road-access'; root.position.y = elevation;
  const marking = new MeshStandardMaterial({ color: 0xe9ebdf, emissive: 0x303430, roughness: .9,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const yellow = marking.clone(); yellow.color.setHex(0xf1bd4c);
  const concrete = new MeshStandardMaterial({ color: 0x849097, emissive: 0x252932, roughness: .88 });
  const lamp = new MeshStandardMaterial({ color: 0xfff5de, emissive: 0xffebca, emissiveIntensity: 1.6 });
  const guide = new MeshStandardMaterial({ color: 0x449eab, emissive: 0x176875 });
  const { halfWidth, divided, dividers } = profile;
  const { end, z, west, east, portal, descent, clearance } = AIRPORT_ACCESS;
  const entry = west + portal, exit = east - portal;
  material.defines = { ...material.defines, PAVEMENT_EXPOSURE: 1 };
  const strip = (a: number, b: number, offset: number, width: number, finish: MeshStandardMaterial,
    bottom: number, top = bottom, levelTop = false) => {
    const geometry = bottom === top ? new PlaneGeometry(b - a, width).rotateX(-Math.PI / 2) : new BoxGeometry(b - a, 1, width);
    const positions = geometry.attributes.position;
    const exposure = finish === material ? new Uint8BufferAttribute(positions.count, 1, true) : undefined;
    for (let i = 0; i < positions.count; i++) {
      const x = (a + b) / 2 + positions.getX(i), floor = airportAccessHeight(x);
      exposure?.setX(i, 1 - Math.max(0, Math.min(1, (x - entry) / 8, (exit - x) / 8)));
      positions.setY(i, positions.getY(i) < 0 ? floor + bottom : (levelTop ? 0 : floor) + top);
    }
    if (exposure) geometry.setAttribute('seasonExposure', exposure);
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, finish);
    mesh.position.set((a + b) / 2, 0, z + offset); mesh.receiveShadow = true; root.add(mesh);
  };
  const cuts: number[] = [west, east, end];
  for (let d = 8; d <= descent; d += 8) cuts.push(west + d, east - d);
  cuts.sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], covered = a >= entry && b <= exit;
    strip(a, b, 0, halfWidth * 2, material, -.16, 0);
    if (divided && b <= east) strip(a, b, 0, 3.6, concrete, 0, 1.4);
    if (covered) strip(a, b, 0, halfWidth * 2, concrete, clearance, clearance + .5);
    for (const side of [-1, 1]) {
      strip(a, b, side * (halfWidth - .6), .15, marking, .015);
      strip(a, b, side * (divided ? 2.2 : .18), .14, yellow, .015);
      if (b > east) continue;
      strip(a, b, side * (halfWidth + .25), .5, concrete, -.16, covered ? clearance + .5 : .95, !covered);
      strip(a, b, side * (halfWidth - .02), .05, guide, .39, .58);
    }
  }
  for (const x of [entry, exit]) strip(x - .6, x + .6, 0, halfWidth * 2 + 1, concrete, clearance, .95, true);
  const lights = new TunnelLightStrip(entry, exit);
  for (let x = entry + 8; x < exit - 4; x += 25) {
    lights.lamp(x + .5, entry, exit);
    strip(x, x + 1, 0, halfWidth * 2, concrete, clearance - .3, clearance);
    strip(x, x + 1, 0, halfWidth * 1.2, lamp, clearance - .4, clearance - .3);
    for (const side of [-1, 1]) {
      strip(x, x + 1, side * (halfWidth - .1), .2, concrete, .58, clearance);
      strip(x, x + .7, side * (halfWidth - .22), .05, lamp, .75, .95);
    }
  }
  for (let x = west; x < end; x += 16) for (const side of [-1, 1])
    for (const offset of dividers) strip(x, Math.min(end, x + 8), side * offset, .15, marking, .015);
  lights.bind([concrete, material, marking, yellow], 0, true);
  return batchMeshes(root);
}

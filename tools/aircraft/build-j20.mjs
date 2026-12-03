import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFile } from 'node:fs/promises';
import { AIRCRAFT } from '../../src/aviation/aircraft-flight.js';
import { batchMeshes } from '../../src/aviation/model-utils.js';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

const aircraft = AIRCRAFT.find(({ id }) => id === 'j20');
const root = new THREE.Group(), airframe = new THREE.Group(), gear = new THREE.Group();
root.name = 'Chengdu J-20 original flight-display model';
root.userData = { author: 'Cloud Roads project', license: 'CC0-1.0' };
gear.name = 'landing-gear';
root.add(airframe, gear);

const materials = Object.fromEntries([
  ['skin', 0x74818a, .63, .25], ['edge', 0x515e6a, .58, .25], ['light', 0x9dabb1, .72, .2],
  ['canopy', 0x3d5262, .14, .58], ['dark', 0x19212a, .76, .18], ['metal', 0x8a9298, .41, .72],
].map(([key, color, roughness, metalness]) => [key, new THREE.MeshStandardMaterial({ color, roughness, metalness })]));

function add(geometry, material, position = [0, 0, 0], rotation = [0, 0, 0], parent = airframe) {
  geometry.deleteAttribute('uv');
  const mesh = new THREE.Mesh(geometry, materials[material]);
  mesh.position.set(...position); mesh.rotation.set(...rotation); parent.add(mesh);
  return mesh;
}

function loft(sections, material) {
  const vertices = [], indices = [], sides = 16;
  for (const [z, width, height, y] of sections) {
    for (let i = 0; i < sides; i++) {
      const angle = i * Math.PI * 2 / sides;
      vertices.push(width * Math.cos(angle), y + height * Math.sin(angle), z);
    }
  }
  for (let ring = 0; ring < sections.length - 1; ring++) for (let side = 0; side < sides; side++) {
    const a = ring * sides + side, b = ring * sides + (side + 1) % sides;
    indices.push(a, b, b + sides, a, b + sides, a + sides);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  add(geometry, material);
}

function plate(points, material, thickness, parent = airframe, y = 0) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  add(geometry, material, [0, y, 0], [-Math.PI / 2, 0, 0], parent);
}

loft([
  [-aircraft.length / 2, .01, .01, -.08], [-8.9, .38, .25, -.04], [-6.95, .87, .55, .04],
  [-4.9, 1.17, .73, .02], [-2.9, 1.7, .74, -.06], [.5, 1.72, .67, -.08],
  [3.75, 1.68, .62, -.09], [7.15, 1.54, .53, -.12], [8.6, 1.36, .45, -.13], [9, 1.16, .34, -.13],
], 'skin');
loft([[-7.55, .04, .03, .36], [-6.72, .51, .36, .65], [-5.63, .64, .49, .75],
  [-4.7, .56, .32, .77], [-3.66, .29, .13, .71], [-3.25, .06, .035, .64]], 'canopy');

for (const side of [-1, 1]) {
  const hand = side < 0 ? 'port' : 'starboard';
  const mirror = points => points.map(([x, z]) => [x * side, z]);
  plate(mirror([[.65, -6.9], [1.97, -3.84], [2.03, -.85], [1.55, 1.4], [.82, -1.4]]), 'edge', .085, airframe, -.22);
  plate(mirror([[1.36, -4.27], [2.08, -3.76], [1.93, -3.24], [1.3, -3.45]]), 'dark', .055, airframe, -.48);
  plate(mirror([[1.38, -2.02], [aircraft.span / 2, 3.32], [6.2, 4.18], [2.18, 5.05], [1.46, 4.73]]), 'skin', .105, airframe, -.19);
  plate(mirror([[1.58, -1.49], [6.4, 3.41], [6.34, 3.56], [1.64, -1.17]]), 'light', .025, airframe, -.06);

  const canard = new THREE.Group(), elevon = new THREE.Group();
  canard.name = `canard-${hand}`; canard.position.set(side * 1.15, .16, -4.02);
  elevon.name = `elevon-${hand}`; elevon.position.set(side * 2.16, -.16, 4.75);
  plate(mirror([[0, -.35], [1.97, .58], [2.05, 1.02], [0, .68]]), 'edge', .085, canard);
  plate(mirror([[0, -.015], [3.91, -.67], [3.55, .055], [.48, .59], [0, .42]]), 'edge', .08, elevon);
  root.add(canard, elevon);

  const tail = new THREE.Shape([[0, 0], [1.3, 2.24], [2.4, 2.08], [3.26, .05]].map(p => new THREE.Vector2(...p)));
  const tailGeometry = new THREE.ExtrudeGeometry(tail, { depth: .09, bevelEnabled: false });
  tailGeometry.rotateY(-Math.PI / 2);
  add(tailGeometry, 'edge', [side * 1.16, .32, 5.85], [0, 0, -side * .38]);
  plate(mirror([[1, 5.86], [1.86, 7.95], [1.58, 9.08], [.99, 8.82]]), 'edge', .08, airframe, -.44);

  add(new THREE.CylinderGeometry(.62, .7, 1.09, 16, 1, true), 'metal', [side * .78, -.15, 9.3], [Math.PI / 2, 0, 0]);
  add(new THREE.CylinderGeometry(.545, .59, .32, 16, 1, true), 'dark', [side * .78, -.15, 9.78], [Math.PI / 2, 0, 0]);
  add(new THREE.CircleGeometry(.56, 16), 'dark', [side * .78, -.15, 9.57]);
}

for (const [x, z] of [[0, -5.85], [-1.38, 2.12], [1.38, 2.12]]) {
  const radius = x ? .38 : .29, wheelY = radius - aircraft.gearHeight, mountY = -.35;
  add(new THREE.CylinderGeometry(.073, .1, mountY - wheelY, 8), 'metal', [x, (wheelY + mountY) / 2, z], [0, 0, 0], gear);
  for (const offset of x ? [0] : [-.11, .11]) {
    add(new THREE.CylinderGeometry(radius, radius, .18, 14), 'dark', [x + offset, wheelY, z], [0, 0, Math.PI / 2], gear);
    add(new THREE.CylinderGeometry(radius * .47, radius * .47, .185, 12), 'metal', [x + offset, wheelY, z], [0, 0, Math.PI / 2], gear);
  }
}

batchMeshes(airframe); batchMeshes(gear);
const buffer = await new GLTFExporter().parseAsync(root, { binary: true });
await writeFile(new URL('../../assets/aircraft/j20.glb', import.meta.url), Buffer.from(buffer));
console.log(`Generated j20: ${buffer.byteLength} bytes`);

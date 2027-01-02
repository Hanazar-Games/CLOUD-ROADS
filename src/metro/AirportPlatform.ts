import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Material } from 'three';
import { batchMeshes } from '../aviation/model-utils.js';
import { seatShell } from './PlatformInterior';

// Coordinates relative to the train stop at the entrance to each airport platform.
export const bayPosts = [-1.25, -5.7, -10.3, -13.1];
export const linkPosts = [5, 15, 24];
const seatX = -8;
const signY = 3.89;

export function mountAirportSigns(bay: Group, title: Mesh, transfer: Mesh) {
  title.name = 'airport-platform-title';
  const wall = title.clone(), back = transfer.clone();
  wall.position.set(seatX, 2.29, -1.662);
  title.position.set(seatX + .104, signY, 0);
  title.rotation.y = Math.PI / 2;
  back.position.set(seatX - .104, signY, 0);
  back.rotation.y = -Math.PI / 2;
  bay.add(title, wall, back);
}

export function airportWaitingBay() {
  const bay = new Group();
  bay.name = 'airport-waiting-bay';
  const finish = (color: number, metalness = .18) => new MeshStandardMaterial({
    color, metalness, roughness: .48, emissive: color, emissiveIntensity: .34,
  });
  const frame = finish(0x193548, .46), silver = finish(0xb5c6ce, .42), enamel = finish(0x087d82);
  const oak = finish(0xba7545, .04), light = new MeshBasicMaterial({ color: 0xfff5dc });
  const glass = new MeshStandardMaterial({ color: 0x80baba, transparent: true, opacity: .31, depthWrite: false, roughness: .24 });
  const cube = new BoxGeometry();
  const box = (material: Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new Mesh(cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    bay.add(mesh);
    return mesh;
  };
  for (const [i, x] of bayPosts.entries()) {
    box(frame, x, 2.64, -2.07, .22, 5.28, .23);
    box(silver, x, .32, -2.07, .32, .64, .32);
    box(enamel, x, 1.38, -2.07, .25, .48, .26);
    box(silver, x, 4.2, -1.32, .16, 1.94, .18).rotation.x = .87;
    box(frame, x, 5.05, 0, .24, .24, 4.74);
    if (!i) continue;
    const span = bayPosts[i - 1] - x, mid = x + span / 2;
    box(glass, mid, 1.63, -2.12, span - .21, 2.86, .032);
    for (const y of [.2, 3.08]) box(frame, mid, y, -2.12, span, .086, .11);
    for (const y of [1.32, 1.48]) box(enamel, mid, y, -2.097, span, .066, .014);
  }
  box(frame, -6.75, 4.92, 0, 13.5, .13, 4.72);
  for (let i = -7; i <= 7; i++) box(oak, -6.75, 4.8, i * .218, 13.5, .16, .116);
  const lamp = new CylinderGeometry(.154, .154, .035, 16);
  for (const side of [-1, 1]) {
    box(silver, -6.75, 4.8, side * 1.98, 13.5, .19, .68);
    box(enamel, -6.75, 4.78, side * 2.34, 13.5, .29, .065);
    for (let i = 0; i < 10; i++) {
      const led = new Mesh(lamp, light);
      led.position.set(-.675 - i * 1.35, 4.692, side * 1.98);
      bay.add(led);
    }
    box(silver, seatX, 4.55, side * 1.54, .058, .43, .058);
  }
  box(frame, seatX, signY, 0, .18, .92, 4.24);
  box(light, seatX, signY - .462, 0, .14, .028, 3.95);
  box(frame, seatX, 1.71, -1.96, 4.28, 3.34, .16);
  for (let i = -13; i <= 13; i++) box(oak, seatX + i * .155, 1.7, -1.85, .119, 3.25, .081);
  box(frame, seatX, 2.29, -1.75, 4.18, .88, .15);
  box(light, seatX, 1.85, -1.73, 4.04, .033, .12);
  box(frame, seatX, .32, -1.34, 3.6, .11, .13);
  const shell = seatShell();
  for (let i = -2; i <= 2; i++) {
    const x = seatX + i * .7;
    const chair = new Mesh(shell, enamel);
    chair.rotation.y = -Math.PI / 2;
    chair.position.set(x, .015, -1.47);
    bay.add(chair);
    if (i % 2 === 0) {
      box(silver, x, .17, -1.34, .11, .31, .18);
      box(frame, x, .062, -1.34, .22, .08, .55);
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = seatX - 1.75 + i * .7;
    box(silver, x, .49, -1.39, .05, .34, .068);
    box(oak, x, .67, -1.3, .075, .065, .41);
  }
  for (let i = 0; i < 3; i++) box(enamel, -6.75, .035, .48 + i * .083, 13.5, .009, .045);
  const model = batchMeshes(bay);
  for (const mesh of model.children) if (mesh instanceof Mesh && mesh.material === glass) mesh.castShadow = false;
  return model;
}

export function blockAirportBay(body: { x: number; z: number }, along: number, across: number, previousX: number, previousZ: number) {
  const solid = (x: number, z: number, halfX: number, halfZ: number) => {
    const dx = along - x, dz = across - z;
    const end = halfX - Math.abs(dx), side = halfZ - Math.abs(dz);
    if (end <= 1e-6 || side <= 1e-6) return false;
    if (end < side) body.z += dx - (Math.sign(dx + body.z - previousZ) || 1) * halfX;
    else body.x += (Math.sign(dz + previousX - body.x) || 1) * halfZ - dz;
    return true;
  };
  if (along > 0) return linkPosts.some(x => solid(x, -1.62, .42, .42));
  const first = bayPosts[0], last = bayPosts[bayPosts.length - 1];
  return solid(seatX, -1.59, 2.14, .96) || solid((first + last) / 2, -2.07, (first - last) / 2 + .46, .48);
}

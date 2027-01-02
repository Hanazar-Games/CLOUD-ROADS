import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Shape, type Material } from 'three';
import { PLATFORM_HEADROOM } from './MetroLine';

export const PLATFORM_INTERIOR_HALF = 34;
export const terminalSeatOffset = (length: number) => Math.min(5.3, length / 2 - 2.3);

type Interior = {
  center: number; floor: number; half: number; side: number; length: number; foot: number; roof: number;
  shaft: { start: number; end: number }; seats: number[]; bend?: (x: number) => number;
  frame: Material; trim: Material; light: Material; steel: Material;
};

export function seatShell() {
  const section = new Shape();
  section.moveTo(-.08, .94);
  section.quadraticCurveTo(-.01, .82, 0, .6);
  section.quadraticCurveTo(.01, .46, .14, .46);
  section.lineTo(.43, .46);
  section.quadraticCurveTo(.5, .46, .49, .4);
  section.lineTo(.12, .4);
  section.quadraticCurveTo(-.05, .4, -.06, .6);
  section.lineTo(-.14, .94);
  section.closePath();
  return new ExtrudeGeometry(section, { depth: .56, bevelSize: .018, bevelThickness: .018, bevelSegments: 2, curveSegments: 4 })
    .translate(0, 0, -.28);
}

export function platformInterior(parent: Group, structure: Group, options: Interior) {
  const { center, floor, half, side, length, foot, roof, seats, shaft, bend, frame, trim, light, steel } = options;
  const ceramic = new MeshStandardMaterial({ color: 0xe7e6db, emissive: 0xdedbc8, emissiveIntensity: .34, roughness: .48 });
  const oak = new MeshStandardMaterial({ color: 0xc48e61, emissive: 0xa16843, emissiveIntensity: .32, roughness: .69 });
  const enamel = new MeshStandardMaterial({ color: 0x167583, emissive: 0x146071, emissiveIntensity: .56, roughness: .32 });
  const cube = new BoxGeometry();
  const box = (material: Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const shape = bend && w > 4 ? new BoxGeometry(1, 1, 1, Math.ceil(w / 4)) : cube;
    const mesh = new Mesh(shape, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, floor + y, center + side * z);
    structure.add(mesh);
  };
  const span = Math.min(PLATFORM_INTERIOR_HALF, length / 2), top = PLATFORM_HEADROOM - .16;
  const count = Math.ceil(span / 1.15);
  const lights = new InstancedMesh(new CylinderGeometry(.121, .132, .035, 16), light, count * 2);
  lights.name = 'metro-platform-downlights';
  lights.count = 0;
  const matrix = new Matrix4();
  const left = shaft.start - .07, right = shaft.end + .07;
  for (const row of [-1, 1]) {
    const z = row * (half - .41);
    for (const [a, b] of row === -1 ? [[-span, left], [right, span]] : [[-span, span]]) {
      const mid = (a + b) / 2;
      box(frame, mid, top, z, b - a, .22, .64);
      box(ceramic, mid, top - .11, z, b - a, .055, .5);
      box(trim, mid, top - .13, z - row * .29, b - a, .068, .064);
      if (roof > floor + PLATFORM_HEADROOM)
        for (let x = a + .6; x < b; x += 4)
          box(steel, x, (roof - floor + top) / 2, z, .055, roof - floor - top, .055);
    }
    for (let i = 0; i < count; i++) {
      const x = span * ((2 * i + 1) / count - 1);
      if (row === -1 && x > left - .17 && x < right + .17) continue;
      box(frame, x, top - .14, z, .33, .036, .33);
      matrix.makeTranslation(x, floor + top - .165, center + side * z + (bend?.(x) ?? 0));
      lights.setMatrixAt(lights.count++, matrix);
    }
  }
  parent.add(lights);
  // Keep the lift shaft and both escalator wells open through the suspended ceiling.
  for (const [a, b] of [[-foot, left], [right, foot]]) {
    if (b <= a) continue;
    const mid = (a + b) / 2;
    box(frame, mid, top + .07, 0, b - a, .12, half * 2 - 1.46);
    for (let z = .12 - half + .73; z < half - .73; z += .24)
      box(oak, mid, top - .032, z, b - a, .095, .125);
    for (let x = a + .2; x < b; x += 2.8)
      box(steel, x, top - .09, 0, .064, .052, half * 2 - 1.46);
  }
  const wall = -half, panels = Math.ceil(span * 2 / 1.32), pitch = span * 2 / panels;
  for (let i = 0; i < panels; i++) {
    const x = (i + .5) * pitch - span;
    box(ceramic, x, 2.34, wall + .18, pitch - .023, 2.64, .04);
    box(steel, x, .56, wall + .18, pitch - .023, .84, .04);
  }
  box(trim, 0, 1.19, wall + .21, span * 2, .24, .038);
  box(frame, 0, .09, wall + .2, span * 2, .16, .08);
  box(light, 0, 3.58, wall + .22, span * 2, .045, .046);
  const shell = seatShell();
  for (const x of seats) {
    box(frame, x, 1.83, wall + .24, 2.46, 3.36, .055);
    for (let i = -8; i <= 8; i++) box(oak, x + i * .144, 1.83, wall + .29, .113, 3.3, .075);
    box(light, x, 3.44, wall + .34, 2.35, .038, .09);
    box(frame, x, .32, wall + .71, 2.06, .11, .13);
    for (const dx of [-.7, .7]) {
      box(steel, x + dx, .19, wall + .71, .105, .33, .18);
      box(frame, x + dx, .046, wall + .71, .22, .07, .47);
    }
    for (const dx of [-.68, 0, .68]) {
      const seat = new Mesh(shell, enamel);
      seat.rotation.y = -side * Math.PI / 2;
      seat.position.set(x + dx, floor, center + side * (wall + .55));
      structure.add(seat);
    }
    for (const dx of [-1.02, -.34, .34, 1.02]) {
      box(steel, x + dx, .49, wall + .71, .046, .34, .075);
      box(steel, x + dx, .67, wall + .77, .063, .045, .36);
      box(frame, x + dx, .702, wall + .77, .067, .025, .32);
    }
  }
}

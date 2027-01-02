import { BufferGeometry, Color, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Shape } from 'three';
import type { MetroLine, MetroStation, MountainTunnel } from './MetroLine';
import { LINK_RISE, LINK_SPRING } from './TerminalLink';

export const HALL_HALF = 39;
const divisions = 12;

export function terminalVault(radius: number) {
  const shape = new Shape();
  shape.moveTo(-radius - .36, 6.52);
  shape.lineTo(-radius - .36, LINK_SPRING);
  for (let i = 0; i <= 2 * divisions; i++) {
    const angle = i * Math.PI / (2 * divisions);
    shape.lineTo(-radius * Math.cos(angle), LINK_SPRING + LINK_RISE * Math.sin(angle));
  }
  shape.lineTo(radius + .36, LINK_SPRING);
  shape.lineTo(radius + .36, 6.52);
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
}

// The hall slab is separate so the stairs, escalators and lift keep their openings.
export function railBoreLining(line: MetroLine, section: MetroStation | MountainTunnel, trainLength: number) {
  const mountain = 'start' in section;
  const half = mountain ? (section.end - section.start) / 2 : line.geometry.tunnelLength / 2;
  const center = mountain ? section.start + half : section.x;
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tint = new Color();
  const row = (dx: number, rib: boolean) => {
    const x = center + dx, bore = mountain ? line.mountainBore(x) : line.stationBore(section, x, trainLength);
    const y = line.railY(x), roof = mountain ? line.hallDepth ? line.tunnelRoofY(x) : bore.crown + .65
      : Math.abs(dx) <= HALL_HALF ? line.hallY(x) : line.tunnelRoofY(x);
    const vertex = (z: number, h: number, color: number, along = dx) => {
      positions.push(along, h, z);
      tint.setHex(color);
      colors.push(tint.r, tint.g, tint.b);
      return positions.length / 3 - 1;
    };
    const arch: number[] = [], walls: number[][] = [], top: number[] = [];
    for (const sign of [1, -1]) {
      const edge = sign > 0 ? bore.north : bore.south;
      const at = (offset: number, height: number, color: number) => vertex(edge + sign * offset, y + height, color);
      const concrete = rib ? 0x4b6069 : 0x778893;
      const side = [at(-.55, -.64, 0x596971), at(.52, -.64, 0x45535b), at(.52, .03, 0x566774),
        at(.09, .03, 0x839191), at(.09, .32, 0x40525e), at(0, .32, concrete),
        at(0, 1.24, concrete), at(.045, 1.25, 0x138b96), at(.045, 1.4, 0x46c9bd),
        at(0, 1.41, concrete), at(0, 2.67, concrete), at(.12, 2.68, 0x2a3943),
        at(.12, 2.81, 0x293941), at(0, 2.82, concrete)];
      walls.push(side);
      top.push(vertex(edge - sign * .55, roof, 0x6d7476));
      for (let j = 0; j <= divisions; j++) {
        const angle = j / divisions * Math.PI / 2;
        const z = edge + sign * bore.margin * (1 - Math.cos(angle));
        arch.push(vertex(z, bore.crown - bore.arch * (1 - Math.sin(angle)) - (rib ? .075 : 0), concrete));
      }
    }
    const arc = [...arch.slice(0, divisions + 1), ...arch.slice(divisions + 1).reverse()];
    if (Math.abs(dx) === half && !(mountain ? line.hallDepth : line.linkedBore(dx < 0 ? section.id - 1 : section.id))) {
      // Solid spandrel and jambs follow the real opening at either portal.
      const front = dx + Math.sign(dx) * 1.24;
      const rim = arc.map((index, i) => {
        const z = positions[3 * index + 2], h = positions[3 * index + 1];
        const angle = Math.min(i, arc.length - 1 - i) / divisions * Math.PI / 2;
        const outward = Math.sign(z - (bore.north + bore.south) / 2) * Math.cos(angle) * .38;
        const rise = .38 * Math.sin(angle);
        return [index, vertex(z, h, 0x384750, front), vertex(z + outward, h + rise, 0x7d939a, front),
          vertex(z + outward, h + rise, 0x4a5357), vertex(z, roof, 0x595c5e)];
      });
      for (let i = 1; i < rim.length; i++) {
        for (let j = 1; j < rim[i].length; j++) join(rim[i - 1][j - 1], rim[i - 1][j], rim[i][j - 1], rim[i][j]);
      }
      for (const [i, side] of walls.entries()) {
        const corner = arc[i ? arc.length - 1 : 0];
        indices.push(top[i], side[0], corner, side[0], corner, side.at(-1)!);
      }
    }
    return { walls, arc, top, dx };
  };
  let previous: ReturnType<typeof row> | undefined;
  const join = (a: number, b: number, c: number, d: number) => indices.push(a, c, b, b, c, d);
  const append = (x: number, rib = false) => {
    const next = row(x, rib);
    if (previous) {
      const a = previous, b = next;
      for (let i = 0; i < 2; i++) {
        const left = a.walls[i], right = b.walls[i];
        for (let j = 1; j < left.length; j++) join(left[j - 1], left[j], right[j - 1], right[j]);
        const end = i ? a.arc.length - 1 : 0;
        join(left.at(-1)!, a.arc[end], right.at(-1)!, b.arc[end]);
        join(left[0], a.top[i], right[0], b.top[i]);
      }
      join(a.walls[1][1], a.walls[0][1], b.walls[1][1], b.walls[0][1]);
      if (mountain || a.dx >= HALL_HALF || b.dx <= -HALL_HALF) {
        for (let j = 1; j < a.arc.length; j++) join(a.arc[j - 1], a.arc[j], b.arc[j - 1], b.arc[j]);
        join(a.top[1], a.top[0], b.top[1], b.top[0]);
      }
    }
    previous = next;
  };
  const n = Math.ceil(half / 4);
  for (let i = -n; i <= n; i++) {
    const dx = Math.max(-half, Math.min(half, i * 4));
    if (dx === -40) { append(dx); append(-HALL_HALF); continue; }
    if (dx === 40) append(HALL_HALF);
    if ((mountain || Math.abs(dx) > HALL_HALF) && Math.abs(dx) < half - .5 && i % 3 === 0) {
      append(dx - .22); append(dx - .13, true); append(dx + .13, true); append(dx + .22);
    } else append(dx);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: .88,
    emissive: 0x141d23, side: DoubleSide }));
  mesh.name = 'rail-bore-lining';
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}

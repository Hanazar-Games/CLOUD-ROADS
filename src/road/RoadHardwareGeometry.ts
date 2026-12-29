import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, type Matrix4, Shape } from 'three';
import { roadFrame } from './RoadFrame';
import type { RoadSample } from './RoadSegment';

export type RoadFocus = { x: number; z: number };
export const BARRIER_RANGE = 1800;
export function roadDistanceSquared(sample: RoadSample, focus?: RoadFocus): number {
  return focus ? (sample.position.x - focus.x) ** 2 + (sample.position.z - focus.z) ** 2 : 0;
}

export function barrierMatrix(matrix: Matrix4, a: RoadSample, b: RoadSample, offset: number, height: number,
  width: number, tall: number, anchorX: number, anchorZ: number): Matrix4 {
  const from = roadFrame(a), { right, normal } = roadFrame(b);
  const x = a.position.x + from.right.x * offset + from.normal.x * height;
  const y = a.position.y + from.right.y * offset + from.normal.y * height;
  const z = a.position.z + from.right.z * offset + from.normal.z * height;
  const dx = x - (b.position.x + right.x * offset + normal.x * height);
  const dy = y - (b.position.y + right.y * offset + normal.y * height);
  const dz = z - (b.position.z + right.z * offset + normal.z * height);
  const scale = 1 + .08 / Math.max(.01, Math.hypot(dx, dy, dz));
  return matrix.set(right.x * width, normal.x * tall, dx * scale, x - dx / 2 - anchorX,
    right.y * width, normal.y * tall, dy * scale, y - dy / 2,
    right.z * width, normal.z * tall, dz * scale, z - dz / 2 - anchorZ, 0, 0, 0, 1);
}

function profile(points: number[][]): ExtrudeGeometry {
  const shape = new Shape();
  points.forEach(([x, y], i) => { if (i) shape.lineTo(x, y); else shape.moveTo(x, y); });
  shape.closePath();
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, steps: 1 }).translate(0, 0, -0.5);
}

export function barrierGeometry(): ExtrudeGeometry {
  const geometry = profile([
    [-0.5, -0.5], [0.5, -0.5], [0.5, -0.32], [0.26, -0.1], [0.2, 0.45], [0.12, 0.5],
    [-0.12, 0.5], [-0.2, 0.45], [-0.26, -0.1], [-0.5, -0.32],
  ]);
  const position = geometry.getAttribute('position'), colors = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const height = position.getY(i), shade = height < -0.4 ? 0.38 : height < -0.2 ? 0.61 : height < 0 ? 0.82 : 1;
    colors.setXYZ(i, shade, shade * 0.97, shade * 0.9);
  }
  return geometry.setAttribute('color', colors);
}

export function screenFrameGeometry() {
  const pieces = [
    new BoxGeometry(1, .18, 1).translate(0, -.41, 0),
    new BoxGeometry(1.12, .028, 1).translate(0, -.316, 0),
    new BoxGeometry(1.12, .034, 1).translate(0, .483, 0),
    ...[-.176, -.15].map(y => new BoxGeometry(.38, .01, 1).translate(0, y, 0)),
  ];
  for (const [index, piece] of pieces.entries()) {
    const colors = new Float32BufferAttribute(new Float32Array(piece.attributes.position.count * 3), 3);
    const shade = index === 0 ? .62 : index < 3 ? .28 : 1;
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, shade * .84, shade, shade);
    piece.setAttribute('color', colors);
  }
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  return geometry;
}

export function guardrailPostGeometry() {
  const pieces = [
    new BoxGeometry(.34, 1, .86),
    ...[-1, 1].map(side => new BoxGeometry(1, 1, .14).translate(0, 0, side * .43)),
    new BoxGeometry(1.55, .11, 1.5).translate(0, -.4, 0),
    new BoxGeometry(1.06, .095, .85).translate(0, .385, 0),
    new CylinderGeometry(.145, .145, 1.34, 6).rotateZ(Math.PI / 2).scale(1, .16 / 1.13, 1).translate(0, .385, 0),
    ...[-1, 1].map(side => new BoxGeometry(.16, .15, .16).rotateZ(-side * .34).translate(side * .38, -.288, 0)),
    new BoxGeometry(1.08, .035, 1.08).translate(0, .48, 0),
  ];
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  return geometry;
}

export const guardrailGeometry = () => profile([
  [-0.4, -0.5], [-0.4, -0.4], [0.4, -0.2], [-0.25, 0], [0.4, 0.2], [-0.4, 0.4], [-0.4, 0.5],
  [-0.5, 0.5], [-0.5, 0.33], [0.2, 0.2], [-0.45, 0], [0.2, -0.2], [-0.5, -0.33], [-0.5, -0.5],
]);

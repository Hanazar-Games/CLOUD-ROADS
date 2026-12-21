import { ExtrudeGeometry, type Matrix4, Shape } from 'three';
import { roadFrame } from './RoadFrame';
import type { RoadSample } from './RoadSegment';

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

export const barrierGeometry = () => profile([
  [-0.5, -0.5], [0.5, -0.5], [0.5, -0.32], [0.26, -0.1], [0.2, 0.5], [-0.2, 0.5], [-0.26, -0.1], [-0.5, -0.32],
]);

export const guardrailGeometry = () => profile([
  [-0.4, -0.5], [-0.4, -0.4], [0.4, -0.2], [-0.25, 0], [0.4, 0.2], [-0.4, 0.4], [-0.4, 0.5],
  [-0.5, 0.5], [-0.5, 0.33], [0.2, 0.2], [-0.45, 0], [0.2, -0.2], [-0.5, -0.33], [-0.5, -0.5],
]);

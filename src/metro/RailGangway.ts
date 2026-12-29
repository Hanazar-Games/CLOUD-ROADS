import { BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Group } from 'three';

export function addGangway(joint: Group, length: number) {
  const shape: number[] = [], colors: number[] = [], indices: number[] = [];
  const color = new Color();
  const ring = (t: number, x: number, bottom: number, top: number, paint: number) => {
    const start = shape.length / 3;
    shape.push(-x, bottom, t, x, bottom, t, x, top, t, -x, top, t);
    color.setHex(paint);
    for (let i = 0; i < 4; i++) colors.push(color.r, color.g, color.b);
    return start;
  };
  const connect = (a: number, b: number) => {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      indices.push(a + i, a + j, b + j, a + i, b + j, b + i);
    }
  };
  const front = ring(0, .685, 1.15, 3.09, 0x829197), back = ring(1, .685, 1.15, 3.09, 0x829197);
  connect(back, front);
  let previous = front;
  for (let i = 0; i <= 14; i++) {
    const fold = i % 2 * .078;
    const edge = ring(i / 14, .837 + fold, 1.02, 3.25 + fold, i % 2 ? 0x48535a : 0x182028);
    connect(previous, edge);
    previous = edge;
  }
  connect(previous, back);

  const geometry = new BufferGeometry();
  const position = new Float32BufferAttribute(shape.length, 3).setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, flatShading: true, side: DoubleSide, roughness: .86 }));
  mesh.name = 'metro-gangway';
  joint.add(mesh);

  const inverse = new Matrix4(), a = new Matrix4(), b = new Matrix4();
  const p = new Vector3(), q = new Vector3(), relative = new Matrix4();
  // Each collar sits 7 cm inside its own end wall, even when the cars have different rolls and pitches.
  const inset = length / 2 - .07;
  return (first: Group, second: Group) => {
    first.updateMatrix();
    second.updateMatrix();
    joint.updateMatrix();
    inverse.copy(joint.matrix).invert();
    relative.multiplyMatrices(inverse, first.matrix);
    inverse.multiply(second.matrix);
    if (a.equals(relative) && b.equals(inverse)) return;
    a.copy(relative);
    b.copy(inverse);
    for (let i = 0; i < shape.length; i += 3) {
      p.set(shape[i], shape[i + 1], -inset).applyMatrix4(a);
      q.set(shape[i], shape[i + 1], inset).applyMatrix4(b);
      p.lerp(q, shape[i + 2]);
      position.setXYZ(i / 3, p.x, p.y, p.z);
    }
    position.needsUpdate = true;
    geometry.computeBoundingSphere();
  };
}

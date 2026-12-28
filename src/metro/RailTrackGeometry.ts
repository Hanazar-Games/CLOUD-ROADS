import { ExtrudeGeometry, Float32BufferAttribute, Shape, Vector2 } from 'three';

export function createRailProfile(): ExtrudeGeometry {
  const side = [[.07, -.16], [.07, -.145], [.016, -.135], [.009, -.123], [.009, -.057],
    [.016, -.047], [.035, -.04], [.035, -.01], [.029, -.003], [.018, 0]];
  const outline = [...side, ...side.map(([x, y]) => [-x, y]).reverse()];
  const geometry = new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), {
    depth: 1, bevelEnabled: false, curveSegments: 1,
  }).translate(0, 0, -.5);
  const { position } = geometry.attributes;
  const colors = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const polished = Math.max(0, 1 + position.getY(i) * 55);
    colors.setXYZ(i, .64 + .68 * polished, .35 + 1.04 * polished, .24 + 1.19 * polished);
  }
  return geometry.setAttribute('color', colors);
}

export function createConcreteSleeper(): ExtrudeGeometry {
  const shape = new Shape([[-.5, -.5], [.5, -.5], [.47, .14], [.38, .5], [.22, .5],
    [.12, .23], [-.12, .23], [-.22, .5], [-.38, .5], [-.47, .14]].map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -.5);
}

export function createBallastProfile(): ExtrudeGeometry {
  const outline = new Shape([[-.5, -.5], [.5, -.5], [.37, .5], [-.37, .5]].map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
}

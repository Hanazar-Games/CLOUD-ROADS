import { ExtrudeGeometry, Shape, Vector2 } from 'three';

export function createRailProfile(): ExtrudeGeometry {
  const outline = [[-.07, -.16], [.07, -.16], [.07, -.145], [.011, -.145], [.011, -.04],
    [.035, -.04], [.035, 0], [-.035, 0], [-.035, -.04], [-.011, -.04], [-.011, -.145], [-.07, -.145]];
  return new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), {
    depth: 1, bevelEnabled: false, curveSegments: 1,
  }).translate(0, 0, -.5);
}

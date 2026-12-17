import { ExtrudeGeometry, Shape, Vector2 } from 'three';

export function createRailProfile(): ExtrudeGeometry {
  const outline = [[-.07, -.16], [.07, -.16], [.07, -.145], [.011, -.145], [.011, -.04],
    [.035, -.04], [.035, 0], [-.035, 0], [-.035, -.04], [-.011, -.04], [-.011, -.145], [-.07, -.145]];
  return new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), {
    depth: 1, bevelEnabled: false, curveSegments: 1,
  }).translate(0, 0, -.5);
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

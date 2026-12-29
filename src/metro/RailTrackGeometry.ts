import { ExtrudeGeometry, Float32BufferAttribute, Shape, Vector2 } from 'three';

function profile(points: number[][]): ExtrudeGeometry {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -.5);
}

export function createRailProfile(): ExtrudeGeometry {
  const side = [[.07, -.16], [.07, -.145], [.016, -.135], [.009, -.123], [.009, -.057],
    [.016, -.047], [.035, -.04], [.035, -.01], [.029, -.003], [.018, 0]];
  const geometry = profile([...side, ...side.map(([x, y]) => [-x, y]).reverse()]);
  const { position } = geometry.attributes;
  const colors = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  for (let i = 0; i < position.count; i++) {
    const polished = Math.max(0, 1 + position.getY(i) * 55);
    colors.setXYZ(i, .64 + .68 * polished, .35 + 1.04 * polished, .24 + 1.19 * polished);
  }
  return geometry.setAttribute('color', colors);
}

export function createConcreteSleeper(): ExtrudeGeometry {
  return profile([[-.5, -.5], [.5, -.5], [.47, .14], [.38, .5], [.22, .5],
    [.12, .23], [-.12, .23], [-.22, .5], [-.38, .5], [-.47, .14]]);
}

export function createBallastProfile(): ExtrudeGeometry {
  return profile([[-.5, -.5], [.5, -.5], [.37, .5], [-.37, .5]]);
}

export function createRailClamp(): ExtrudeGeometry {
  return profile([[-.03, 0], [.03, 0], [.03, .016], [.055, .016], [.055, .036], [.025, .062],
    [-.025, .062], [-.055, .036], [-.055, .016], [-.03, .016]]);
}

export function createRailDrain(): ExtrudeGeometry {
  return profile([[-.15, 0], [.15, 0], [.15, .34], [.095, .34], [.095, .225], [-.095, .225], [-.095, .34], [-.15, .34]]);
}

export function createThirdRailInsulator(): ExtrudeGeometry {
  const side = [[.16, 0], [.16, .075], [.07, .09], [.07, .15], [.115, .15], [.07, .19],
    [.07, .23], [.115, .23], [.07, .27], [.07, .32], [.105, .32], [.105, .365]];
  return profile([...side, ...side.map(([x, y]) => [-x, y]).reverse()]);
}

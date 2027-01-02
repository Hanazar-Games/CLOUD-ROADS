const TURN = Math.PI * 2;
const OUTER = 16;
export const RAMP_X = -28;
export const RAMP_HALF = 7.5;
export const RAMP_EXTENT = OUTER - RAMP_X;
export const GARAGE_HEIGHT_LIMIT = 2.4;

export function stationRamp(front: number, street: number, first: number, second: number) {
  const outer = OUTER, half = RAMP_HALF;
  const turns = Math.max(1, Math.floor((street - first) / 5));
  const stops = [{ angle: 0, y: street }, { angle: turns * TURN, y: first }, { angle: (turns + 1) * TURN, y: second }];
  return { x: RAMP_X, z: front - 20, front, gate: front - 2.7, inner: 6, outer, half, turns, stops,
    mouth: Math.sqrt(outer * outer - half * half), arc: Math.asin(half / outer) };
}

export type StationRamp = ReturnType<typeof stationRamp>;

export function rampHeight(r: StationRamp, angle: number) {
  const i = angle <= r.stops[1].angle ? 0 : 1;
  const a = r.stops[i], b = r.stops[i + 1];
  const run = b.angle - a.angle - 2 * r.arc;
  const t = Math.max(0, Math.min(run, angle - a.angle - r.arc));
  // Ease into the horizontal landings without flattening intermediate turns.
  const ease = .42, d = Math.min(ease, t, run - t);
  const travel = d === ease ? t - ease / 2 : t < ease ? d * d / (2 * ease) : run - ease - d * d / (2 * ease);
  return a.y + (b.y - a.y) * travel / (run - ease);
}

export function rampSurface(r: StationRamp, dx: number, across: number, ceiling: number) {
  const x = dx - r.x, z = across - r.z;
  if (Math.abs(x) > r.outer || z < -r.outer || across > r.front) return;
  const radius = Math.hypot(x, z);
  if (radius > r.outer) {
    if (Math.abs(x) <= r.half && z >= r.mouth)
      return r.stops.find(s => s.y <= ceiling)?.y;
    return;
  }
  if (radius < r.inner) return;
  const start = Math.atan2(x, z);
  for (let t = start < -r.arc ? start + TURN : start; t <= r.stops[2].angle + r.arc + 1e-8; t += TURN) {
    const y = rampHeight(r, t);
    if (y <= ceiling + 1e-6) return y;
  }
}

// Work in the same station frame for tyre samples, pedestrians and the mesh.
export function constrainRamp(r: StationRamp, point: { x: number; z: number }, height: number, margin: number) {
  const x = point.x - r.x, z = point.z - r.z;
  if (Math.abs(x) > r.outer + margin || z < -r.outer - margin || point.z > r.front + margin ||
    height > r.stops[0].y + 1.1 || height < r.stops[2].y - 1) return;
  const radius = Math.hypot(x, z);
  const landing = r.stops.find(s => height >= s.y - .8 && height < s.y + 3);
  if (landing === r.stops[0] && point.z > r.gate + margin) return;
  if (landing && z >= r.mouth - margin && Math.abs(x) < r.half + margin && radius >= r.outer - margin) {
    if (Math.abs(x) <= r.half - margin) return false;
    point.x = r.x + Math.sign(x) * (r.half - margin);
    return true;
  }
  if (radius > r.outer + margin || radius < r.inner - margin) return;
  const side = landing === r.stops[0] ? -1 : landing === r.stops[2] ? 1 : 0;
  if (side && z > 0) {
    const shift = side * x * Math.cos(r.arc) - z * Math.sin(r.arc);
    if (Math.abs(shift) < margin) {
      point.x -= side * (shift + margin) * Math.cos(r.arc);
      point.z += (shift + margin) * Math.sin(r.arc);
      return true;
    }
  }
  if (radius >= r.inner + margin && radius <= r.outer - margin) return false;
  const target = radius > r.outer ? r.outer + margin : radius < r.inner + margin ? r.inner + margin : r.outer - margin;
  point.x = r.x + x * target / radius;
  point.z = r.z + z * target / radius;
  return true;
}

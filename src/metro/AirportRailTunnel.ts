import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { HALL_HALF } from './RailBore';
import { railTunnelLighting } from './RailTunnelLighting';
import { AIRPORT_PLATFORM_COUNT, TUNNEL_CEILING, TUNNEL_ROOF, type MetroLine } from './MetroLine';

type Section = ReturnType<MetroLine['airportTunnelSection']>;

export function airportRailTunnel(line: MetroLine, minX: number, maxX: number): Group | undefined {
  const apron = line.airport.platformEnd + 22;
  const start = Math.max(minX, Math.min(apron, line.underpass.start)), end = Math.min(maxX, line.underpass.end);
  if (end <= start) return;
  const root = new Group();
  root.name = 'airport-rail-underpass';
  root.position.x = start;
  const concrete: number[] = [], fittings: number[] = [], lamps: number[] = [], stripe: number[] = [];
  const floor = .38 - line.airportDepth - .62, ceiling = TUNNEL_CEILING;
  const cuts = [start, end, apron, line.underpass.start, line.airport.tunnelStart];
  const ramps = [];
  const halls: number[] = [];
  for (const station of line.stationsIn(start - HALL_HALF, end + HALL_HALF)) {
    if (!line.inTunnel(station.x)) continue;
    halls.push(station.x);
    cuts.push(station.x - HALL_HALF, station.x + HALL_HALF);
    for (const opening of line.hallPlan(station).holes) {
      const from = station.x + opening.start, to = station.x + opening.end;
      cuts.push(from, to);
      ramps.push({ start: from, end: to, dz: opening.z - line.centerZ(station.x), half: opening.halfWidth });
    }
  }
  for (let x = Math.ceil(start / 6) * 6; x < end; x += 6) cuts.push(x);
  const xs = [...new Set(cuts.filter(x => x >= start && x <= end))].sort((a, b) => a - b);
  const sections = xs.map(x => line.airportTunnelSection(x));
  // The two ends have independent widths so the lining follows the turnout fan.
  const panel = (data: number[], x: number, to: number, lo: number, hi: number, l: number, r: number, l2 = l, r2 = r, lo2 = lo, hi2 = hi) => {
    if (to <= x || r <= l && r2 <= l2) return;
    const a = x - start, b = to - start;
    const p = [[a, lo, l], [a, lo, r], [b, lo2, r2], [b, lo2, l2], [a, hi, l], [a, hi, r], [b, hi2, r2], [b, hi2, l2]];
    for (const [i, j, k, m] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [0, 1, 5, 4], [2, 3, 7, 6]])
      data.push(...p[i], ...p[j], ...p[k], ...p[i], ...p[k], ...p[m]);
  };
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i - 1], to = xs[i], a = sections[i - 1], b = sections[i];
    if (x >= apron && x < line.airport.tunnelStart) {
      const y = line.railY(x, 'airport') - .62, y2 = line.railY(to, 'airport') - .62;
      panel(concrete, x, to, y - .3, y, a.inner, a.outer, b.inner, b.outer, y2 - .3, y2);
      for (const side of ['inner', 'outer'] as const) {
        const z = a[side], z2 = b[side];
        panel(concrete, x, to, y - .3, TUNNEL_ROOF, z - .23, z + .23, z2 - .23, z2 + .23, y2 - .3);
        panel(fittings, x, to, TUNNEL_ROOF, TUNNEL_ROOF + .24, z - .28, z + .28, z2 - .28, z2 + .28);
        if (y < -1.8 && y2 < -1.8) panel(stripe, x, to, y + 1.7, y + 1.94, z - .25, z + .25, z2 - .25, z2 + .25, y2 + 1.7, y2 + 1.94);
      }
    }
    if (x < line.underpass.start) continue;
    const branch = x >= line.airport.tunnelStart;
    const split = !branch || a.inner > a.south && b.inner > b.south;
    const right = branch && !split ? 'outer' : 'south';
    const hall = halls.find(at => x >= at - HALL_HALF && to <= at + HALL_HALF);
    const slab = (l: number, r: number, l2: number, r2: number) => {
      if (hall === undefined) return panel(concrete, x, to, ceiling, TUNNEL_ROOF, l, r, l2, r2);
      const plan = line.hallPlan(line.nearestStation(hall));
      const edge = plan.right + line.centerZ(x) - line.centerZ(hall), edge2 = edge + line.centerZ(to) - line.centerZ(x);
      panel(concrete, x, to, ceiling, line.hallY(hall), l, Math.min(r, edge), l2, Math.min(r2, edge2));
      panel(concrete, x, to, ceiling, TUNNEL_ROOF, Math.max(l, edge), r, Math.max(l2, edge2), r2);
    };
    let left = a.north, left2 = b.north;
    for (const ramp of ramps) {
      if (x < ramp.start || to > ramp.end) continue;
      const z = line.centerZ(x) + ramp.dz, z2 = line.centerZ(to) + ramp.dz;
      slab(left, z - ramp.half, left2, z2 - ramp.half);
      left = z + ramp.half; left2 = z2 + ramp.half;
    }
    slab(left, a[right], left2, b[right]);
    // Carry street-level exits across gaps between the diverging tunnel roofs.
    if (hall === undefined && (a.deck > a.south || b.deck > b.south))
      panel(concrete, x, to, ceiling + .26, .3, a.south - .2, a.deck, b.south - .2, b.deck);
    panel(concrete, x, to, floor - .3, floor, a.north, a[right], b.north, b[right]);
    if (branch && split) {
      slab(a.inner, a.outer, b.inner, b.outer);
      panel(concrete, x, to, floor - .3, floor, a.inner, a.outer, b.inner, b.outer);
    }
    const wall = (key: keyof Section, side: number) => {
      const edge = (data: number[], lo: number, hi: number, offset: number, w: number) => {
        const left = side * offset - w / 2;
        panel(data, x, to, lo, hi, a[key] + left, a[key] + left + w, b[key] + left, b[key] + left + w);
      };
      edge(concrete, floor, ceiling, .18, .4);
      edge(fittings, floor, floor + .44, .63, .6);
      edge(stripe, floor + 1.7, floor + 1.94, .4, .04);
      edge(fittings, ceiling - .8, ceiling - .65, .48, .22);
    };
    wall('north', 1);
    wall(right, -1);
    if (branch && split) { wall('inner', 1); wall('outer', -1); }
  }
  for (let x = Math.ceil(Math.max(start, line.airport.tunnelStart + 2) / 24) * 24; x < Math.min(end, line.airport.join); x += 24) {
    const { inner, outer, south } = line.airportTunnelSection(x);
    if (outer - inner < 8) continue;
    const beam = Math.min(.46, ceiling - line.railY(x) - 4.55);
    if (beam > 0) panel(fittings, x - .43, x + .43, ceiling - beam, ceiling, inner + .75, outer - .75);
    for (let lane = 1; lane + 1 < AIRPORT_PLATFORM_COUNT; lane += 2) {
      const left = line.centerZ(x, 'airport', lane), right = line.centerZ(x, 'airport', lane + 1);
      const z = (left + right) / 2;
      if (right - left < Math.max(7, line.geometry.bedWidth + 2) || z < south + 1
        || !line.mastClearsTracks(x, z)) continue;
      panel(concrete, x - .43, x + .43, floor, ceiling - beam, z - .4, z + .4);
      panel(fittings, x - .64, x + .64, floor, floor + .62, z - .57, z + .57);
      panel(stripe, x - .45, x + .45, floor + 1.7, floor + 1.94, z - .42, z + .42);
      panel(lamps, x - .45, x + .45, floor + 3.1, floor + 3.18, z - .42, z + .42);
    }
  }
  const spacing = line.geometry.tunnelLightSpacing;
  for (let x = Math.ceil(Math.max(start, line.underpass.start) / spacing) * spacing; x < end; x += spacing) {
    const { north, south, inner, outer } = line.airportTunnelSection(x);
    const light = (z: number) => panel(lamps, x - 1.3, x + 1.3, ceiling - .13, ceiling, z - .14, z + .14);
    light(north + 1.6);
    light(south - 1.6);
    if (x > line.airport.tunnelStart + 2 && outer > south + 4) {
      for (let z = outer - 2; z > inner; z -= 13) light(z);
    }
  }
  const lighting = railTunnelLighting(line, start, end);
  for (const [vertices, material] of [
    [concrete, new MeshStandardMaterial({ color: 0x687580, emissive: 0x364451, emissiveIntensity: .62, roughness: .88 })],
    [fittings, new MeshStandardMaterial({ color: 0x39434a, emissive: 0x1f2b33, roughness: .82 })],
    [stripe, new MeshBasicMaterial({ color: 0x248e96 })], [lamps, new MeshBasicMaterial({ color: 0xcde8fb })],
  ] as const) {
    if (!vertices.length) { material.dispose(); continue; }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    if (material instanceof MeshStandardMaterial) lighting?.bind([material], start);
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = mesh.castShadow = vertices === concrete;
    root.add(mesh);
  }
  return root;
}

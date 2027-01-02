import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Vector2 } from 'three';
import { BiomeSystem, createBiomeSample } from '../biome/BiomeSystem';
import { seasonMaterial } from '../season/SeasonMaterial';
import type { SeasonState } from '../season/SeasonState';
import { Noise } from '../terrain/Noise';
import { createTerrainMaterial } from '../terrain/TerrainMaterial';
import { plantGeometry } from '../vegetation/PlantGeometry';
import { createRng } from '../world/WorldSeed';
import { RAIL_ORIGIN } from './RailFrame';
import { stationStreetOffset, type MetroLine } from './MetroLine';

const ease = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

export interface RailLandscape { biomes: BiomeSystem; season: SeasonState; density: number }

// A second surface preserves the track bed and open passages under the mountain.
export class RailTunnelLand {
  trainLength = 0;
  private readonly noise: Noise;
  private readonly biomes: BiomeSystem;

  constructor(private readonly line: MetroLine, private readonly elevation = 0, private readonly landscape?: RailLandscape) {
    this.biomes = landscape?.biomes ?? new BiomeSystem(String(line.bendSeed));
    this.noise = new Noise(line.bendSeed);
  }

  private section(x: number, branch: boolean) {
    const line = this.line, main = line.centerZ(x);
    const tunnel = line.mountainAt(x);
    if (tunnel) {
      if (branch) return;
      const bore = line.mountainBore(x), a = bore.north - .55, b = bore.south + .55;
      const left = main - 46, right = b + 92, height = line.hallDepth ? line.tunnelRoofY(x) : bore.crown + .65;
      const ends = Math.min(x - tunnel.start, tunnel.end - x);
      const gain = ease(ends / 52);
      const crest = (z: number) => Math.min(line.naturalY(x, z)!, height + Math.min(ends * 1.2, 55 + (z - a) * .75));
      const ground = (z: number) => line.terrainHeight(x, z, 0, line.naturalY(x, z)!) - .35;
      return { a, b, left, right, height, gain, main, west: ground(left), east: ground(right),
        crest: [crest(a), crest(b)], ridge: 0, amplitude: 0 };
    }
    const station = line.nearestStation(x), gap = Math.abs(x - station.x);
    const airport = x >= line.underpass.start && x <= line.underpass.end;
    const from = airport ? branch ? line.airport.tunnelStart : line.underpass.start : station.x - line.geometry.tunnelLength / 2;
    const to = airport ? line.underpass.end : station.x + line.geometry.tunnelLength / 2;
    const ends = Math.min(x - from, to - x);
    if (ends < 0 || branch && !airport || !airport && !line.isCoveredStation(station.id)) return;
    const bore = airport ? undefined : line.stationBore(station, x, this.trainLength);
    let a = bore ? bore.north - .55 : main, b = bore ? bore.south + .55 : main;
    let left = a - 20, right = b + 45;
    if (airport) {
      const { north, south, inner, outer } = line.airportTunnelSection(x);
      a = branch ? inner : north;
      b = branch ? outer : south;
      const divide = (south + inner) / 2;
      left = branch ? Math.max(a - 38, divide) : a - 20;
      right = !branch && x >= line.airport.tunnelStart ? Math.min(b + 38, divide) : b + 38;
    }
    const height = line.tunnelRoofY(x);
    const natural = airport ? undefined : line.naturalY(x, (a + b) / 2);
    const ridge = natural === undefined ? 0 : ease((natural - height - 4) / 100);
    const district = !airport && line.inDistrict(station.x, line.centerZ(station.x) + line.extraWidth + 100);
    const gain = ease((gap - 67) / (63 + ridge * 24)) * ease(ends / (42 + ridge * 39));
    const apron = district && gap >= 67 && gap < 120 && station.x > line.underpass.end
      ? { level: line.stationEntranceY(station.x) - .55, blend: ease((120 - gap) / 38) } : undefined;
    const amplitude = (airport ? 1.8 : natural === undefined ? 17 : 3 + ridge * 55)
      + this.noise.sample(x / 161, 18) * (1 + 3 * ridge);
    if (natural !== undefined) {
      const room = line.guide?.verge(x, main - 35) ?? 52;
      left = Math.max(a - Math.min(room + 14, 34 + 104 * ridge), main - stationStreetOffset(gap) + 10);
      right = b + (district ? 30 : 49 + 139 * ridge);
    }
    if (!branch && x >= line.airport.start && x < line.airport.tunnelStart)
      right = Math.min(right, line.centerZ(x, 'airport') - 12);
    // Sink both shoulders into the actual cut, including the airport's diverging bores.
    const shoulder = (z: number) => {
      const ground = line.naturalY(x, z);
      const bed = -line.tunnelDepth - 1.8;
      if (ground === undefined) return bed;
      const edge = line.terrainHeight(x, z, 0, ground) - height - 3;
      return airport ? Math.min(bed, edge) : edge;
    };
    return { a, b, left, right, height, amplitude, gain, main, apron, west: shoulder(left), east: shoulder(right), ridge };
  }

  private profile(x: number, z: number, s: NonNullable<ReturnType<RailTunnelLand['section']>>) {
    const { a, b, left, right, height, amplitude, gain, main, west, east, ridge } = s;
    const span = z < a ? a - left : right - b;
    const run = s.crest ? span : Math.min(span, .55 + span * gain);
    const f = ease(1 - Math.max(0, a - z, z - b) / Math.max(.01, run));
    if (s.crest) {
      const t = Math.max(0, Math.min(1, (z - a) / (b - a)));
      const surface = Math.max(height + 1, s.crest[0] + t * (s.crest[1] - s.crest[0]));
      const edge = z < a ? west : east;
      return edge + f * (height - .05 + gain * (surface - height) - edge);
    }
    const crest = this.noise.fractal((x + (z - main) * .32) / 63, z / 55, 3) * (1 + 11 * ridge)
      + this.noise.sample(x / 11, z / 12) * (.24 + ridge);
    const ground = z < main ? west : east;
    const base = Math.min(-this.line.tunnelDepth - 1.8, ground);
    const edge = base + gain * (Math.min(ground, amplitude * 1.5) - base);
    const mound = height - .05 + f * gain * Math.max(1.6, amplitude + crest) + (1 - f) * edge;
    if (!s.apron) return mound;
    const inset = ease((Math.max(a - z, z - b) / span - .55) / .45);
    const street = Math.max(s.apron.level, height + .09);
    const terrace = street + (height + ground - street) * inset;
    return mound + s.apron.blend * (terrace - mound);
  }

  surface(x: number, z: number) {
    if (!this.line.inTunnel(x)) return;
    for (const branch of [false, true]) {
      const section = this.section(x, branch);
      if (section && section.gain > 0 && z >= section.left && z <= section.right)
        return this.profile(x, z, section);
    }
  }

  mesh(start: number, end: number, branch = false) {
    const points: number[] = [], colors: number[] = [], triangles: number[] = [];
    const planted = new Set<number>();
    const density = this.landscape?.density ?? 0;
    const rows = Math.ceil((end - start) / 4), columns = branch ? 44 : start >= this.line.underpass.end ? 64 : 32;
    const flank = Math.floor(columns * .375);
    let previous = -1, active = false;
    for (let i = 0; i <= rows; i++) {
      const x = start + (end - start) * (i / rows), section = this.section(x, branch);
      if (!section) { previous = -1; continue; }
      const row = points.length / 3, { a, b, left, right, gain } = section;
      // Anchor both shoulders to the walls, even where the slope pinches down to the portal.
      for (let j = 0; j <= columns; j++) {
        const z = j < flank ? a - (a - left) * (1 - j / flank) ** 2
          : j > columns - flank ? b + (right - b) * (1 - (columns - j) / flank) ** 2
          : a + (b - a) * (j - flank) / (columns - 2 * flank);
        const y = this.profile(x, z, section);
        if (density && !branch && gain > .3 && (x < this.line.underpass.start || x > this.line.underpass.end)
          && y > section.height + 4 && j > 1 && j < columns - 1) planted.add(points.length);
        points.push(x - start, y, z);
        if (j && previous >= 0 && (active || gain > 0)) {
          const p = previous + j, q = row + j;
          triangles.push(p - 1, p, q - 1, p, q, q - 1);
        }
      }
      previous = row;
      active = gain > 0;
    }
    if (!triangles.length) return;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(triangles);
    geometry.computeVertexNormals();
    const biome = createBiomeSample(), normals = geometry.attributes.normal;
    const scatter = { pine: [] as Matrix4[], rock: [] as Matrix4[] };
    const random = createRng(this.line.bendSeed ^ Math.floor(start));
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i] + start, y = points[i + 1] + this.elevation, z = points[i + 2];
      const up = normals.getY(i / 3);
      this.biomes.sample(RAIL_ORIGIN.x + z, RAIL_ORIGIN.z - x, y, up, biome);
      const shade = .96 + .17 * this.noise.sample(x / 12, z / 13) + (1 - up) * .16 * Math.cos(y * 1.9);
      for (const channel of biome.color) colors.push(channel * shade);
      if (!planted.has(i) || up < .54 || biome.weights.snow > .6) continue;
      const pine = !this.biomes.barren && up > .77 && random() < density * biome.treeDensity * (.18 * biome.weights.forest + .09 * biome.weights.valley);
      if (!pine && random() > density * (.018 + .12 * biome.weights.rock)) continue;
      const scale = pine ? .53 + .56 * random() : .66 + 1.27 * random();
      const transform = new Matrix4().makeRotationY(random() * Math.PI * 2);
      transform.multiply(new Matrix4().makeScale(scale, scale, scale));
      scatter[pine ? 'pine' : 'rock'].push(transform.setPosition(points[i], points[i + 1] - .4 * scale, z));
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const season = this.landscape?.season;
    const surface = createTerrainMaterial(season?.origin.value ?? new Vector2());
    if (season) seasonMaterial(surface, season, 'terrain');
    const mesh = new Mesh(geometry, surface);
    for (const kind of ['pine', 'rock'] as const) {
      const instances = scatter[kind];
      if (!instances.length) continue;
      const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
      if (season) seasonMaterial(material, season, kind === 'pine' ? 'evergreen' : 'terrain');
      const plants = new InstancedMesh(plantGeometry(kind, 'middle'), material, instances.length);
      plants.name = 'rail-ridge-' + kind;
      instances.forEach((matrix, i) => plants.setMatrixAt(i, matrix));
      plants.castShadow = plants.receiveShadow = true;
      mesh.add(plants);
    }
    mesh.name = 'rail-tunnel-land';
    mesh.position.x = start;
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  }
}

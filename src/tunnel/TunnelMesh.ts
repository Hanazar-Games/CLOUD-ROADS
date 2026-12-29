import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, RingGeometry, Vector2, Vector3, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BiomeSystem } from '../biome/BiomeSystem';
import type { RoadCorridor } from '../road/RoadCorridor';
import { roadFrame } from '../road/RoadFrame';
import type { RoadTerrain } from '../road/RoadGenerator';
import { roadProfile } from '../road/RoadProfile';
import type { RoadSample } from '../road/RoadSegment';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import type { TunnelSpan } from './TunnelDetector';
import { tunnelLighting, tunnelSignalSamples } from './TunnelLayout';
import { createTerrainMaterial } from '../terrain/TerrainMaterial';
import { reflectiveMaterial } from '../render/ReflectiveMaterial';
import { NearbyDetails } from '../render/NearbyDetails';
import { emergencyCabinetGeometry } from '../render/InfrastructureGeometry';

type Point = [number, number, number];
export interface TunnelLamp { x: number; y: number; z: number }
const quad = (data: number[], a: Point, b: Point, c: Point, d: Point) => data.push(...a, ...b, ...c, ...b, ...d, ...c);

function fanGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  const add = (geometry: BufferGeometry, tint: number) => {
    const color = new Color(tint), colors = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3)); pieces.push(geometry);
  };
  add(new CylinderGeometry(0.45, 0.45, 2.2, 16, 1, true).rotateX(Math.PI / 2), 0x91a0a1);
  for (const side of [-1, 1]) {
    add(new RingGeometry(0.33, 0.45, 16).rotateY(side < 0 ? Math.PI : 0).translate(0, 0, side * 1.1), 0xb1bdb7);
    add(new CylinderGeometry(0.33, 0.33, 0.04, 16).rotateX(Math.PI / 2).translate(0, 0, side * 0.86), 0x26373c);
    add(new CylinderGeometry(0.085, 0.085, 0.1, 8).rotateX(Math.PI / 2).translate(0, 0, side * 1.07), 0xabb5ae);
    for (let blade = 0; blade < 3; blade++) add(new BoxGeometry(0.12, 0.58, 0.04).rotateZ(blade * Math.PI / 3).translate(0, 0, side * 1.04), 0x6b8085);
  }
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  return geometry;
}

export class TunnelMesh {
  private readonly terrainOrigin = new Vector2();
  readonly lining = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: 0x939b9c, roughness: 0.91, side: DoubleSide }));
  readonly cover = new Mesh(new BufferGeometry(), createTerrainMaterial(this.terrainOrigin));
  readonly portals = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: 0xbcb8a8, roughness: 0.85, side: DoubleSide }));
  readonly ribs = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: 0x64777b, roughness: 0.82, side: DoubleSide }));
  readonly lights = new InstancedMesh(new BoxGeometry(),
    new MeshStandardMaterial({ color: 0xffdeb4, emissive: 0xffc982, emissiveIntensity: 2 }), 16384);
  readonly reflectors = new InstancedMesh(new BoxGeometry(),
    reflectiveMaterial(), 16384);
  readonly equipment = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ roughness: 0.72 }), 100000);
  readonly fans = new InstancedMesh(fanGeometry(), new MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.5, side: DoubleSide }), 2048);
  readonly lampPositions: TunnelLamp[] = [];
  readonly cabinetDetails: NearbyDetails;
  private readonly profile;
  private readonly biomes;
  private version = -1;
  private spanKey = '';
  private anchorX = 0;
  private anchorZ = 0;
  private readonly matrix = new Matrix4();
  private readonly across = new Vector3();
  private readonly up = new Vector3();
  private readonly back = new Vector3();
  private readonly color = new Color();

  constructor(scene: Object3D, seed: string, options: Readonly<WorldOptions> = DEFAULT_OPTIONS) {
    this.profile = roadProfile(options);
    this.cabinetDetails = new NearbyDetails(scene, emergencyCabinetGeometry(), 'tunnel-emergency-cabinets', 32);
    this.biomes = new BiomeSystem(seed, options.terrain, options.regionSize);
    this.cover.material.side = DoubleSide;
    this.lining.material.onBeforeCompile = shader => {
      shader.vertexShader = `attribute float lampPhase; varying float vLampPhase; varying vec2 vTunnelUv;\n${shader.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\nvTunnelUv = uv; vLampPhase = lampPhase;');
      shader.fragmentShader = `varying float vLampPhase; varying vec2 vTunnelUv;\n${shader.fragmentShader}`.replace('#include <color_fragment>', `
        #include <color_fragment>
        float aa = max(fwidth(vTunnelUv.x), 0.015);
        float joint = 1.0 - smoothstep(0.02, 0.02 + aa, abs(mod(vTunnelUv.x + 6.0, 12.0) - 6.0));
        float band = 1.0 - smoothstep(0.12, 0.15, abs(vTunnelUv.y - 0.95));
        float tiled = 1.0 - smoothstep(2.75, 3.0, vTunnelUv.y);
        float tileJoint = 1.0 - smoothstep(0.006, 0.006 + max(fwidth(vTunnelUv.y), 0.006), abs(mod(vTunnelUv.y + 0.2, 0.4) - 0.2));
        float bond = mod(floor(vTunnelUv.y / 0.4), 2.0) * 0.4;
        float verticalJoint = 1.0 - smoothstep(0.004, 0.004 + max(fwidth(vTunnelUv.x), 0.006), abs(mod(vTunnelUv.x + bond + 0.4, 0.8) - 0.4));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.62, 0.59), tiled * 0.6);
        diffuseColor.rgb *= 1.0 - max(tileJoint, verticalJoint) * tiled * 0.13;
        diffuseColor.rgb *= 1.0 - 0.08 * (1.0 - smoothstep(0.25, 0.75, vTunnelUv.y));
        diffuseColor.rgb *= 1.0 - joint * 0.35;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.48, 0.31, 0.075), band * 0.7);
      `).replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        float d = abs(fract(vLampPhase + .5) - .5);
        float blur = smoothstep(.08, .5, fwidth(vLampPhase));
        float pool = mix(1.0 - smoothstep(.0, .5, d), .5, blur);
        float crown = smoothstep(3.2, 7.0, vTunnelUv.y);
        float h = vTunnelUv.y - 7.15;
        float hotspot = 1.0 / (1.0 + 2.8 * h * h + 145.0 * d * d);
        float light = .12 + pool * (.38 + .24 * crown) + 1.9 * mix(hotspot, .0, blur);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .81, .59) * light;
      `);
    };
    this.lights.count = this.reflectors.count = 0;
    this.equipment.count = this.fans.count = 0;
    for (const mesh of [this.lining, this.cover, this.portals, this.ribs, this.lights, this.reflectors, this.equipment, this.fans]) {
      mesh.visible = false;
      mesh.receiveShadow = true;
      mesh.castShadow = mesh !== this.lights && mesh !== this.reflectors;
      scene.add(mesh);
    }
  }

  update(spans: readonly TunnelSpan[], corridor: RoadCorridor, terrain: RoadTerrain, version: number,
    originX: number, originZ: number, nearRoute: boolean): void {
    const spanKey = this.version === version ? this.spanKey : spans.map(span => `${span.start.routeId ?? ''}:${span.start.distance}:${span.end.distance}:${!!span.openStart}:${!!span.openEnd}:${span.entrance}:${span.exit}`).join(',');
    this.version = version;
    if (this.spanKey !== spanKey) {
      this.spanKey = spanKey;
      this.anchorX = spans[0]?.start.position.x ?? 0;
      this.anchorZ = spans[0]?.start.position.z ?? 0;
      this.cabinetDetails.clear(this.anchorX, this.anchorZ);
      const lining: number[] = [], cover: number[] = [], portals: number[] = [], ribs: number[] = [];
      const coverIndices: number[] = [], coverVertices = new Map<Point, number>();
      const coverQuad = (a: Point, b: Point, c: Point, d: Point) => {
        const indices = [a, b, c, d].map(point => {
          let index = coverVertices.get(point);
          if (index === undefined) { index = cover.length / 3; coverVertices.set(point, index); cover.push(...point); }
          return index;
        });
        coverIndices.push(indices[0], indices[1], indices[2], indices[1], indices[3], indices[2]);
      };
      const uv: number[] = [], phases: number[] = [], liningNormals: number[] = [], liningIndices: number[] = [];
      this.lights.count = this.reflectors.count = 0;
      this.equipment.count = this.fans.count = 0;
      this.lampPositions.length = 0;
      const half = this.profile.halfWidth + 0.75;
      const arch: [number, number][] = [[-half, -0.2], [-half, 4.2]];
      for (let i = 1; i <= 24; i++) arch.push([-half * Math.cos(i * Math.PI / 24), 4.2 + Math.sin(i * Math.PI / 24) * 3.4]);
      arch.push([half, -0.2]);
      const stride = arch.length * this.profile.centers.length;
      const section = arch.map(([x, y]) => {
        const nx = x / (half * half), ny = Math.max(0, y - 4.2) / (3.4 * 3.4);
        const length = Math.hypot(nx, ny);
        return { x, y, nx: nx / length, ny: ny / length };
      });
      const columns = [...new Set([-this.profile.outerHalfWidth - 2,
        ...this.profile.centers.flatMap(center => [center - half - 0.01, ...arch.map(([x]) => center + x), center + half + 0.01]),
        this.profile.outerHalfWidth + 2])].sort((a, b) => a - b);
      const surface = (x: number, z: number) => corridor.height(x, z, terrain.sample(x, z), true);
      const terrainTop = (x: number, z: number) => {
        const gx = Math.floor(x / 4) * 4, gz = Math.floor(z / 4) * 4, tx = (x - gx) / 4, tz = (z - gz) / 4;
        const a = surface(gx, gz), b = surface(gx + 4, gz), c = surface(gx, gz + 4), d = surface(gx + 4, gz + 4);
        return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
      };
      for (const span of spans) {
        const phaseAt = tunnelLighting(span);
        const uvStart = Math.floor(span.start.distance / 4800) * 4800;
        const rows = span.samples.filter((sample, i) => i === 0 || i === span.samples.length - 1
          || Math.floor(sample.distance / (Math.abs(sample.curvature) > 0.01 ? 4 : 8)) !== Math.floor(span.samples[i - 1].distance / (Math.abs(sample.curvature) > 0.01 ? 4 : 8)));
        for (let i = 0; i < rows.length; i++) {
          const sample = rows[i], phase = phaseAt(sample.distance);
          if (i > 0) {
            const previous = rows[i - 1];
            for (const center of this.profile.centers) for (const side of [-1, 1]) {
              this.strip(previous, sample, center + side * (half - 0.35), 0.12, 0.7, 0.24, 0x92958d);
              this.strip(previous, sample, center + side * (half - 0.11), 3.45, 0.14, 0.14, 0x39474f);
              const a = center + side * (half - 0.6), b = center + side * (half - 0.46);
              quad(ribs, this.point(previous, a, 0.245), this.point(previous, b, 0.245), this.point(sample, a, 0.245), this.point(sample, b, 0.245));
            }
            if (Math.floor(sample.distance / 12) !== Math.floor(previous.distance / 12)) {
              for (const center of this.profile.centers) for (let j = 1; j < arch.length; j++) {
                const [ax, ay] = arch[j - 1], [bx, by] = arch[j];
                quad(ribs, this.point(sample, center + ax * 0.99, ay - 0.035, -0.15), this.point(sample, center + bx * 0.99, by - 0.035, -0.15),
                  this.point(sample, center + ax * 0.99, ay - 0.035, 0.15), this.point(sample, center + bx * 0.99, by - 0.035, 0.15));
              }
            }
          }
          const { right, normal } = roadFrame(sample), p = sample.position;
          for (const center of this.profile.centers) for (let j = 0; j < section.length; j++) {
            const { x, y, nx, ny } = section[j], offset = center + x, index = phases.length;
            lining.push(p.x - this.anchorX + right.x * offset + normal.x * y,
              p.y + right.y * offset + normal.y * y, p.z - this.anchorZ + right.z * offset + normal.z * y);
            liningNormals.push(right.x * nx + normal.x * ny, right.y * nx + normal.y * ny, right.z * nx + normal.z * ny);
            uv.push(sample.distance - uvStart, y);
            phases.push(phase);
            if (i && j) {
              const a = index - stride - 1;
              liningIndices.push(a, a + 1, index - 1, a + 1, index, index - 1);
            }
          }
          if (Number.isInteger(phase)) {
            for (const center of this.profile.centers) for (const side of [-1, 1]) {
              const offset = center + side * half * 0.5;
              const [x, y, z] = this.point(sample, offset, 6.85);
              this.box(sample, offset, 6.95, 0.45, 0.1, 1.8, 0xffffff, this.lights);
              this.lampPositions.push({ x: x + this.anchorX, y: y - 0.3, z: z + this.anchorZ });
            }
          }
          if (i > 0 && Math.floor(sample.distance / 16) !== Math.floor(rows[i - 1].distance / 16))
            for (const center of this.profile.centers) for (const side of [-1, 1]) {
              this.box(sample, center + side * (half - 0.13), 0.8, 0.16, 0.16, 1.2, side < 0 ? 0xe0f9ea : 0xffd875, this.reflectors);
              this.box(sample, center + side * (half - 0.12), 2.8, 0.14, 0.08, 0.65, 0xd5f0e7, this.reflectors);
              this.box(sample, center + side * (half - 0.16), 0.45, 0.08, 0.055, 0.25, 0x66ffab, this.lights);
              this.box(sample, center + side * (half - 0.03), 0.8, 0.12, 0.22, 1.3, 0x263339);
              for (const offset of [-0.22, 0, 0.22]) {
                const grate = { ...sample, position: { x: sample.position.x + sample.tangent.x * offset,
                  y: sample.position.y + sample.tangent.y * offset, z: sample.position.z + sample.tangent.z * offset } };
                this.box(grate, center + side * (half - 0.53), 0.252, 0.16, 0.012, 0.065, 0x344246);
              }
            }
          if (i > 0 && Math.floor(sample.distance / 96) !== Math.floor(rows[i - 1].distance / 96)) {
            for (const center of this.profile.centers) {
              this.box(sample, center + half - 0.22, 1.4, 0.35, 1.3, 0.65, 0xac3935);
              this.cabinetDetails.addRoad(sample, center + half - 0.4, 1.4, -1);
              this.box(sample, center - half + 0.17, 2.2, 0.22, 0.4, 1.2, 0x46b78b);
            }
          }
        }
        // A separate phase keeps fans between lamp rows and away from the 192 m signals.
        const entrance = span.entrance ?? (span.openStart ? -Infinity : span.start.distance);
        const exit = span.exit ?? (span.openEnd ? Infinity : span.end.distance);
        const roof = 4.2 + 3.4 * Math.sqrt(1 - (1.65 / half) ** 2) + .06;
        for (let i = 1; i < span.samples.length; i++) {
          const sample = span.samples[i], d = sample.distance;
          if (d - entrance < 10 || exit - d < 10 || Math.floor((d - 44) / 96) === Math.floor((span.samples[i - 1].distance - 44) / 96)) continue;
          for (const center of this.profile.centers) for (const offset of [-1.65, 1.65]) {
            this.orient(sample, center + offset, 6.45);
            this.instance(this.fans);
            for (const along of [-.7, .7]) {
              this.orient(sample, center + offset, (roof + 6.85) / 2, .12, roof - 6.85, .12, along);
              this.instance(this.equipment, 0x6d7b7a);
            }
          }
        }
        for (const sample of tunnelSignalSamples(span)) for (const lane of this.profile.lanes) {
          const center = this.profile.centers.reduce((a, b) => Math.abs(a - lane.offset) < Math.abs(b - lane.offset) ? a : b);
          const ceiling = 4.2 + 3.4 * Math.sqrt(Math.max(0, 1 - ((lane.offset - center) / half) ** 2));
          this.box(sample, lane.offset, (ceiling + 6.5) / 2, 0.07, Math.max(0.05, ceiling - 6.5), 0.08, 0x778585);
          this.box(sample, lane.offset, 6.1, 0.9, 0.9, 0.15, 0x1c2b31);
        }
        for (const sample of [span.start, span.end]) {
          if (sample === span.start ? span.openStart : span.openEnd) continue;
          const end = sample === span.end ? 1 : -1;
          const bottom = (offset: number): Point => {
            for (const center of this.profile.centers) {
              const x = offset - center;
              if (Math.abs(x) <= half + 0.0001) return this.point(sample, offset, 4.2 + Math.sqrt(Math.max(0, 1 - (x / half) ** 2)) * 3.4);
            }
            const p = this.point(sample, offset, -0.2);
            p[1] = corridor.height(p[0] + this.anchorX, p[2] + this.anchorZ, terrain.sample(p[0] + this.anchorX, p[2] + this.anchorZ)) - 0.4;
            return p;
          };
          const row = columns.map(offset => {
            const base = bottom(offset), top: Point = [...base];
            top[1] = Math.max(base[1], terrainTop(top[0] + this.anchorX, top[2] + this.anchorZ));
            return { base, top };
          });
          for (let j = 1; j < row.length; j++) coverQuad(row[j - 1].base, row[j].base, row[j - 1].top, row[j].top);
          for (const center of this.profile.centers) for (let j = 1; j < arch.length; j++) {
            const [ax, ay] = arch[j - 1], [bx, by] = arch[j];
            const outerHeight = (height: number) => height < 0 ? height : height + 0.85;
            const innerA = this.point(sample, center + ax, ay, end * 2.6), innerB = this.point(sample, center + bx, by, end * 2.6);
            const outerA = this.point(sample, center + ax * 1.14, outerHeight(ay), end * 2.6), outerB = this.point(sample, center + bx * 1.14, outerHeight(by), end * 2.6);
            quad(portals, innerA, innerB, outerA, outerB);
            quad(portals, innerA, innerB, this.point(sample, center + ax, ay), this.point(sample, center + bx, by));
            quad(portals, outerA, outerB, this.point(sample, center + ax * 1.14, outerHeight(ay)), this.point(sample, center + bx * 1.14, outerHeight(by)));
          }
          for (const center of this.profile.centers) {
            this.box(sample, center, 9.5, Math.max(6.4, half * 1.4), 1.5, 2.4, 0x465b5c);
            const face = { ...sample, position: { x: sample.position.x + sample.tangent.x * end * 2.65,
              y: sample.position.y + sample.tangent.y * end * 2.65, z: sample.position.z + sample.tangent.z * end * 2.65 } };
            for (const side of [-1, 1]) for (let y = 0.45; y < 4; y += 0.45) {
              this.box(face, center + side * (half + 0.25), y, 0.35, 0.3, 0.045, 0xffc743, this.reflectors);
              this.box(face, center + side * (half + 0.25), y + 0.21, 0.36, 0.12, 0.05, 0x293135);
            }
            for (const side of [-1, 1]) {
              const wing = { ...sample, position: { x: sample.position.x + sample.tangent.x * end * 4,
                y: sample.position.y + sample.tangent.y * end * 4, z: sample.position.z + sample.tangent.z * end * 4 } };
              this.box(wing, center + side * (half + 0.55), 1.05, 0.6, 2.1, 8, 0xa7a697);
              for (let stripe = 0; stripe < 6; stripe++) {
                const marker = { ...sample, position: { x: sample.position.x + sample.tangent.x * end * 2.72,
                  y: sample.position.y + sample.tangent.y * end * 2.72, z: sample.position.z + sample.tangent.z * end * 2.72 } };
                this.box(marker, center + side * (half + 0.25), 0.35 + stripe * 0.34, 0.42, 0.29, 0.05, stripe % 2 ? 0xeac365 : 0x29373c);
              }
            }
          }
        }
      }
      for (const [mesh, data] of [[this.lining, lining], [this.cover, cover], [this.portals, portals], [this.ribs, ribs]] as const) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(data, 3));
        if (mesh === this.cover) geometry.setIndex(coverIndices);
        if (mesh === this.lining) {
          geometry.setIndex(liningIndices);
          geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
          geometry.setAttribute('lampPhase', new Float32BufferAttribute(phases, 1));
          geometry.setAttribute('normal', new Float32BufferAttribute(liningNormals, 3));
        } else geometry.computeVertexNormals();
        if (mesh === this.cover) {
          const colors: number[] = [], normals = geometry.getAttribute('normal'), positions = geometry.getAttribute('position');
          for (let i = 0; i < positions.count; i++) colors.push(...this.biomes.sample(positions.getX(i) + this.anchorX, positions.getZ(i) + this.anchorZ, positions.getY(i), Math.abs(normals.getY(i))).color);
          geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
        }
        geometry.computeBoundingSphere();
        mesh.geometry.dispose();
        mesh.geometry = geometry;
      }
      for (const mesh of [this.lights, this.reflectors, this.equipment, this.fans]) {
        mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges(); mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
        if (mesh.count) mesh.computeBoundingSphere();
      }
    }
    this.terrainOrigin.set(originX, originZ);
    for (const mesh of [this.lining, this.cover, this.portals, this.ribs, this.lights, this.reflectors, this.equipment, this.fans]) {
      mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ);
      mesh.visible = nearRoute && spans.length > 0;
    }
  }

  private strip(start: RoadSample, end: RoadSample, offset: number, height: number, width: number, tall: number, color: number): void {
    const first = roadFrame(start), last = roadFrame(end);
    const a = this.point(start, offset, height, 0, first), b = this.point(end, offset, height, 0, last);
    const back = this.back.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const length = back.length();
    if (!length) return;
    this.up.addVectors(first.normal, last.normal);
    this.across.crossVectors(this.up, back).normalize().multiplyScalar(width);
    this.up.crossVectors(back, this.across).normalize().multiplyScalar(tall);
    this.matrix.makeBasis(this.across, this.up, back.multiplyScalar(1 + .12 / length))
      .setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.instance(this.equipment, color);
  }

  private orient(sample: RoadSample, offset: number, height: number, width = 1, tall = 1, length = 1, along = 0): void {
    const frame = roadFrame(sample), { right: r, normal: n } = frame, p = this.point(sample, offset, height, along, frame), t = sample.tangent;
    this.matrix.set(r.x * width, n.x * tall, -t.x * length, p[0], r.y * width, n.y * tall, -t.y * length, p[1],
      r.z * width, n.z * tall, -t.z * length, p[2], 0, 0, 0, 1);
  }

  private box(sample: RoadSample, offset: number, height: number, width: number, tall: number, length: number, color: number, mesh = this.equipment): void {
    this.orient(sample, offset, height, width, tall, length);
    this.instance(mesh, color);
  }

  private instance(mesh: InstancedMesh, color?: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) throw new Error('Tunnel equipment capacity exceeded');
    mesh.setMatrixAt(mesh.count, this.matrix);
    if (color !== undefined) mesh.setColorAt(mesh.count, this.color.setHex(color));
    mesh.count++;
  }

  private point(sample: RoadSample, offset: number, height: number, along = 0, frame = roadFrame(sample)): Point {
    const { right, normal } = frame, p = sample.position;
    return [p.x - this.anchorX + right.x * offset + normal.x * height + sample.tangent.x * along,
      p.y + right.y * offset + normal.y * height + sample.tangent.y * along,
      p.z - this.anchorZ + right.z * offset + normal.z * height + sample.tangent.z * along];
  }

  dispose(): void {
    this.cabinetDetails.dispose();
    for (const mesh of [this.lining, this.cover, this.portals, this.ribs, this.lights, this.reflectors, this.equipment, this.fans]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); }
    this.lights.dispose(); this.reflectors.dispose(); this.equipment.dispose(); this.fans.dispose();
  }
}

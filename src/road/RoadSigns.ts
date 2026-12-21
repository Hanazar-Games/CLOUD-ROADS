import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, type Object3D } from 'three';
import type { ServiceArea } from '../service/ServicePlanner';
import { padPoint, type ServicePoint } from '../service/ServiceTerrain';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import { tunnelSignalSamples } from '../tunnel/TunnelLayout';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { roadFrame } from './RoadFrame';
import { roadProfile } from './RoadProfile';
import type { RoadSample } from './RoadSegment';
import { createSignAtlas, SIGN_ROWS, SIGN_GUTTER, SIGN_TILE_WIDTH, SIGN_TILE_HEIGHT, signLabels } from './SignAtlas';
import type { Junction } from './RoadNetwork';

const CAPACITY = 8192;
const servicePreviewOffset = (site: ServiceArea) => (site.mergeEnd ?? 220) + 500;

export class RoadSigns {
  private readonly atlas = createSignAtlas();
  readonly boards = new InstancedMesh(new PlaneGeometry(), new MeshStandardMaterial({ map: this.atlas, emissiveMap: this.atlas, emissive: 0xffffff, emissiveIntensity: 0.06, roughness: 0.72 }), CAPACITY);
  readonly posts = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x84918b, metalness: 0.45, roughness: 0.6 }), CAPACITY);
  readonly backs = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x536c65, metalness: 0.35, roughness: 0.65 }), CAPACITY);
  readonly cameras = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ metalness: .36, roughness: .44 }), 1024);
  private readonly color = new Color();
  private readonly tiles = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
  private readonly matrix = new Matrix4();
  private readonly profile;
  private version = -1;
  private anchorX = 0;
  private anchorZ = 0;

  constructor(scene: Object3D, private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS) {
    this.profile = roadProfile(options);
    this.boards.geometry.setAttribute('signTile', this.tiles);
    this.boards.material.onBeforeCompile = shader => {
      shader.vertexShader = `attribute float signTile; varying float vLaneSignal;\n${shader.vertexShader}`.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vLaneSignal = step(${signLabels.indexOf('↓')}.0, signTile);
        vec2 inset = vec2(${SIGN_GUTTER / SIGN_TILE_WIDTH}, ${SIGN_GUTTER / SIGN_TILE_HEIGHT});
        vMapUv = (mix(inset, 1.0 - inset, uv) + vec2(mod(signTile, 4.0), floor(signTile / 4.0))) / vec2(4.0, ${SIGN_ROWS}.0);
        vEmissiveMapUv = vMapUv;
      `);
      shader.fragmentShader = `varying float vLaneSignal;\n${shader.fragmentShader}`.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(1.0, 22.0, vLaneSignal);');
    };
    this.cameras.name = 'highway-speed-cameras';
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras]) {
      mesh.count = 0; mesh.visible = false; scene.add(mesh);
    }
  }

  update(samples: readonly RoadSample[], tunnels: readonly TunnelSpan[], services: readonly ServiceArea[], version: number, originX: number, originZ: number, passes: readonly RoadSample[] = [], junctions: readonly Junction[] = []): void {
    if (version !== this.version) {
      this.version = version; this.anchorX = samples[0]?.position.x ?? 0; this.anchorZ = samples[0]?.position.z ?? 0;
      this.boards.count = this.posts.count = this.backs.count = this.cameras.count = 0;
      for (const junction of junctions) if (junction.interchange) for (const ramp of junction.interchange.ramps) {
        const heading = junction.sample.heading + ramp.from * Math.PI / 2, point = ramp.points[0];
        const position = { x: point.x + Math.cos(heading) * 5.6, y: point.y + 3.8, z: point.z + Math.sin(heading) * 5.6 };
        this.add(position, heading, 4.8, 2.25, signLabels.indexOf(ramp.turn === 'left' ? 'LEFT\nLOOP >' : 'RIGHT >'), 4);
        if (ramp.turn === 'right' && ramp.from % 2 === 0) {
          const side = ramp.from === 0 ? 1 : -1;
          const target = junction.distance + ramp.entry.v - side * 500;
          const p = samples.find(s => (s.routeId ?? 'root') === junction.route && Math.abs(s.distance - target) < 2);
          if (p && p.opening === undefined) this.add(this.position(p, side * (this.profile.outerHalfWidth + 3), 4),
            p.heading + (side < 0 ? Math.PI : 0), 5, 2.4, signLabels.indexOf('JUNCTION\n500 M'), 4.2);
        }
        if (junction.interchange.stub && ramp.from === 3 && ramp.turn === 'left') {
          const end = { ...junction.sample, heading, position: {
            x: junction.sample.position.x + Math.sin(heading) * (junction.interchange.stub - 1),
            y: junction.interchange.upperHeight, z: junction.sample.position.z - Math.cos(heading) * (junction.interchange.stub - 1) } };
          for (const lane of this.profile.lanes) if (lane.direction > 0)
            this.add(this.position(end, lane.offset, 2.1), heading, 1.5, 1.5, signLabels.indexOf('X'), 2.2);
        }
      }
      for (const junction of junctions.filter(j => !j.interchange && j.kind !== 'crossroads')) for (const [i, ramp] of junction.ramps.entries()) {
        const sample = ramp.sample, offset = this.profile.outerHalfWidth + 3, distance = sample.distance;
        const direction = signLabels.indexOf(ramp.direction === 'left' ? 'LEFT\nLOOP >' : ramp.direction === 'return' ? 'RETURN >' : 'RIGHT >');
        const advance = signLabels.indexOf(`${ramp.direction === 'left' ? 'LEFT LOOP >' : ramp.direction === 'return' ? 'RETURN >' : 'RIGHT >'}\n200 M`);
        const approaches = i ? [[200, advance]] : [[500, signLabels.indexOf('JUNCTION\n500 M')], [200, advance]];
        for (const [ahead, tile] of approaches) {
          const approach = samples.find(p => p.distance >= distance - ahead);
          if (approach && Math.abs(approach.distance - distance + ahead) < 16) this.add(this.position(approach, offset, 4.2), approach.heading, 5, 2, tile, 4.4);
        }
        this.add(this.position(sample, offset, 3.5), sample.heading, 4.4, 1.6, direction, 3.7);
        this.add(this.position(sample, -offset, 3.5), sample.heading, 3, 1.6, 30, 3.7);
        const gantry = samples.find(p => p.distance >= distance - 90);
        if (gantry && Math.abs(gantry.distance - distance + 90) < 3) {
          const center = this.profile.centers.at(-1)!;
          for (const [offset, tile] of [[center - 1.8, 30], [center + 1.8, direction]]) {
            const face = this.position(gantry, offset, 6.1), ahead = gantry.distance - distance + 90 + 0.3;
            face.x -= gantry.tangent.x * ahead; face.y -= gantry.tangent.y * ahead; face.z -= gantry.tangent.z * ahead;
            this.add(face, gantry.heading, 3.2, 1.1, tile);
          }
        }
      }
      for (let i = 1; i < samples.length; i++) {
        const sample = samples[i], previous = samples[i - 1];
        if (sample.routeId !== previous.routeId || sample.opening !== undefined
          || tunnels.some(span => span.start.routeId === sample.routeId && sample.distance >= span.start.distance && sample.distance <= span.end.distance)
          || services.some(site => site.sample.routeId === sample.routeId && (site.mergeEnd
            ? Math.abs(sample.distance - site.sample.distance) <= site.mergeEnd
            : sample.distance >= site.start && sample.distance <= site.end))) continue;
        if (this.options.roadType === 'highway' && !sample.junction && !sample.structure?.landmark
          && Math.floor((previous.distance - 516) / 3000) !== Math.floor((sample.distance - 516) / 3000)
          && !tunnels.some(span => span.start.routeId === sample.routeId && sample.distance >= span.start.distance - 120 && sample.distance <= span.end.distance + 120)
          && !services.some(site => site.sample.routeId === sample.routeId && Math.abs(sample.distance - site.sample.distance) < servicePreviewOffset(site) + 80))
          this.speedGantry(sample);
        for (const side of [-1, 1]) {
          const point = this.position(sample, side * (this.profile.outerHalfWidth + 2), 2.4), heading = sample.heading + (side < 0 ? Math.PI : 0);
          if (this.options.roadType !== 'mountain' && Math.floor(sample.distance / 768) !== Math.floor(previous.distance / 768))
            this.add({ ...point, y: point.y + 1 }, heading, 3.5, 1.4, signLabels.indexOf(['KEEP\nDISTANCE', 'KEEP\nRIGHT', 'CROSSWIND'][Math.floor(sample.distance / 768) % 3]), 3.6);
          if (Math.floor(sample.distance / 1000) !== Math.floor(previous.distance / 1000)) {
            this.add(point, heading, 1.35, 0.6, 8, 2.6);
            const digits = String(Math.floor(sample.distance / 1000));
            [...digits].forEach((digit, j) => this.add({ x: point.x + Math.cos(heading) * (j - (digits.length - 1) / 2) * 0.42,
              y: point.y - 0.55, z: point.z + Math.sin(heading) * (j - (digits.length - 1) / 2) * 0.42 }, heading, 0.43, 0.52, 12 + Number(digit)));
          }
          if (Math.floor(sample.distance / 2000) !== Math.floor(previous.distance / 2000)) this.add({ ...point, y: point.y + 1.2 }, heading, 1.2, 1.1,
            this.options.routeStyle >= 4 ? 26 : this.profile.centers.length === 2 && this.options.routeStyle < 2 ? 7 : 6);
          if (Math.abs(sample.grade) > 0.1 && Math.floor(sample.distance / 384) !== Math.floor(previous.distance / 384)) {
            this.add(point, heading, 2.4, 1.1, 24, 2.6);
            this.add({ ...point, y: point.y - 1.15 }, heading, 2.4, 1.1, 25);
          }
          if (Math.abs(sample.curvature) > 0.004 && Math.floor(sample.distance / 48) !== Math.floor(previous.distance / 48)) this.add(point, heading, 1.6, 0.85, sample.curvature * side > 0 ? 10 : 9, 2.6);
        }
      }
      for (const span of tunnels) for (const [sample, flip] of [[span.start, false], [span.end, true]] as const) for (const center of this.profile.centers) {
        if (flip ? span.openEnd : span.openStart) continue;
        const p = this.tunnelPosition(sample, center, 9.75), sign = flip ? 1 : -1, heading = sample.heading + (flip ? Math.PI : 0);
        p.x += sample.tangent.x * sign * 2.8; p.y += sample.tangent.y * sign * 2.8; p.z += sample.tangent.z * sign * 2.8;
        this.add(p, heading, 6, 0.55, 5);
        const exact = span.entrance !== undefined && span.exit !== undefined || !span.openStart && !span.openEnd;
        const length = span.length ?? span.end.distance - span.start.distance;
        const digits = `${exact ? '' : '≥'}${(Math.floor(length / 10) / 100).toFixed(2)}`;
        const width = digits.length * 0.4 + 1;
        [...digits].forEach((digit, i) => {
          const offset = i * 0.4 - width / 2 + 0.2;
          this.add({ x: p.x + Math.cos(heading) * offset, y: p.y - 0.65, z: p.z + Math.sin(heading) * offset }, heading, 0.4, 0.48, signLabels.indexOf(digit));
        });
        this.add({ x: p.x + Math.cos(heading) * (width / 2 - 0.5), y: p.y - 0.65, z: p.z + Math.sin(heading) * (width / 2 - 0.5) }, heading, 0.9, 0.48, 8);
      }
      for (const span of tunnels) for (const sample of tunnelSignalSamples(span)) {
        for (const direction of this.options.oneWay ? [1] : [1, -1]) for (const lane of this.profile.lanes) {
          const p = this.tunnelPosition(sample, lane.offset, 6.1);
          p.x -= sample.tangent.x * direction * 0.3; p.y -= sample.tangent.y * direction * 0.3; p.z -= sample.tangent.z * direction * 0.3;
          this.add(p, sample.heading + (direction < 0 ? Math.PI : 0), 0.8, 0.8, signLabels.indexOf(lane.direction === direction ? '↓' : 'X'));
        }
      }
      for (const span of tunnels) for (let i = 1; i < span.samples.length; i++) {
        const sample = span.samples[i];
        if (Math.floor(sample.distance / 96) === Math.floor(span.samples[i - 1].distance / 96)) continue;
        for (const center of this.profile.centers) this.add(this.tunnelPosition(sample, center - this.profile.halfWidth - 0.41, 2.2), sample.heading - Math.PI / 2, 1.2, 0.4, 11);
      }
      for (const site of services) {
        for (const pad of site.ground.pads) {
          const side = pad.side, heading = pad.heading + (side < 0 ? Math.PI : 0);
          if (site.ground.crossover) {
            this.add(padPoint(pad, -side * (pad.halfWidth - 0.5), 68, 3.3), pad.heading, 4, 1.6,
              signLabels.indexOf(site.ground.crossover.kind === 'over' ? 'RETURN\nOVERPASS' : 'RETURN\nUNDERPASS'), 3.5);
            this.add(padPoint(pad, -side * (pad.halfWidth - 0.5), 68, 1.8), pad.heading, 2.5, 1, signLabels.indexOf('TWO WAY\n20'));
          }
          this.add(padPoint(pad, -side * (pad.halfWidth - 1), -side * 90, 4), heading, 4, 2, 1, 4.2);
          this.add(padPoint(pad, -side * 10, -12, 2.2), heading, 1.2, 1.2, 2, 2.4);
          this.add(padPoint(pad, -side * 52, -64, 4.58), pad.heading - side * Math.PI / 2, 2.5, 0.8, signLabels.indexOf('EV'));
          this.add(padPoint(pad, side * 7, 83.35, 2.2), pad.heading, 1.8, 0.5, signLabels.indexOf('INFO'));
          this.add(padPoint(pad, side * 14, -49.6, 5.62), pad.heading, 3.5, 0.5, 3);
          this.add(padPoint(pad, side * 2.9, 28, 3.8), pad.heading + side * Math.PI / 2, 2, 0.6, 4);
          this.add(padPoint(pad, side * 3.8, 28, 4.65), pad.heading + side * Math.PI / 2, 5, 0.65, 23);
          for (const [label, x, along] of [['CARS', -61, 89], ['BUS', -13, 90], ['TRUCK', 43, -98], ['SEMI', 66, -101], ['BIKE', 6, -106]] as const)
            this.add(padPoint(pad, side * x, along, 2.8), heading, 3.8, 1.1, signLabels.indexOf(label), 3);
          for (const [label, x, along, height] of [['MALL', 39.3, 30, 6.8], ['CAFE', 32.4, 18, 3.5], ['MARKET', 32.4, 42, 3.5],
            ['WC\nMEN', 40.2, 68, 2.7], ['WC\nWOMEN', 40.2, 74, 2.7], ['WC\nACCESS', 40.2, 80, 2.7]] as const)
            this.add(padPoint(pad, side * x, along, height), pad.heading + side * Math.PI / 2, 3.2, 0.9, signLabels.indexOf(label));
          const target = site.sample.distance - side * servicePreviewOffset(site);
          const sample = samples.find(p => p.routeId === site.sample.routeId && Math.abs(p.distance - target) < 2);
          if (sample && sample.opening === undefined && !tunnels.some(span => span.start.routeId === sample.routeId
            && sample.distance >= span.start.distance - 10 && sample.distance <= span.end.distance + 10))
            this.add(this.position(sample, side * (this.profile.outerHalfWidth + 3), 4.5), sample.heading + (side < 0 ? Math.PI : 0), 4, 2.2, 0, 4.7);
        }
      }
      for (const sample of passes) for (const side of [-1, 1]) {
        const point = this.position(sample, side * (this.profile.outerHalfWidth + 2.5), 3.5), heading = sample.heading + (side < 0 ? Math.PI : 0);
        this.add(point, heading, 2.5, 1.1, 22, 3.7);
        const digits = String(Math.round(sample.position.y));
        [...digits].forEach((digit, i) => this.add({ x: point.x + Math.cos(heading) * (i - (digits.length - 1) / 2) * 0.42,
          y: point.y - 0.85, z: point.z + Math.sin(heading) * (i - (digits.length - 1) / 2) * 0.42 }, heading, 0.43, 0.52, 12 + Number(digit)));
      }
      this.tiles.needsUpdate = true;
      if (this.cameras.instanceColor) this.cameras.instanceColor.needsUpdate = true;
      for (const mesh of [this.boards, this.posts, this.backs, this.cameras]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.count) mesh.computeBoundingSphere();
      }
    }
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras]) { mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ); mesh.visible = mesh.count > 0; }
  }

  private speedGantry(sample: RoadSample): void {
    const { right } = roadFrame(sample), { heading } = sample, span = this.profile.outerHalfWidth + .7;
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const part = (offset: number, y: number, depth: number, w: number, h: number, l: number, color: number) => {
      const p = this.position(sample, offset, y);
      this.matrix.set(right.x * w, 0, -sin * l, p.x - this.anchorX - sin * depth,
        right.y * w, h, 0, p.y, right.z * w, 0, cos * l, p.z - this.anchorZ + cos * depth, 0, 0, 0, 1);
      this.cameras.setMatrixAt(this.cameras.count, this.matrix);
      this.cameras.setColorAt(this.cameras.count++, this.color.setHex(color));
    };
    for (const side of [-1, 1]) {
      part(side * (span - .4), -.19, 0, 1.46, .4, 1.22, 0x77878b);
      part(side * span, 3.4, 0, .38, 7.4, .38, 0x8c9b9f);
      part(0, 6.82 + side * .24, 0, span * 2, .18, .34, 0x9dabad);
    }
    for (const lane of this.profile.lanes) {
      const sign = this.options.oneWay && sample.routeId === 'back' ? -1 : lane.direction;
      part(lane.offset, 6.44, 0, .14, .86, .14, 0x536265);
      part(lane.offset, 6.06, sign * .13, .65, .4, .75, 0xdde1dd);
      part(lane.offset, 6.06, sign * .54, .31, .26, .12, 0x16272d);
      part(lane.offset + .55 * sign, 6.62, sign * .2, .55, .29, .27, 0xfff0bc);
    }
    for (const offset of this.profile.centers) {
      const sign = this.options.oneWay ? sample.routeId === 'back' ? -1 : 1 : Math.sign(offset);
      const point = this.position(sample, offset, 8.06);
      this.add(point, heading + (sign < 0 ? Math.PI : 0), 4.5, 2.08, signLabels.indexOf('测速监控'));
    }
  }

  private position(sample: RoadSample, offset: number, height: number): ServicePoint {
    const { right } = roadFrame(sample), p = sample.position;
    return { x: p.x + right.x * offset, y: p.y + right.y * offset + height, z: p.z + right.z * offset };
  }

  private tunnelPosition(sample: RoadSample, offset: number, height: number): ServicePoint {
    const { right, normal } = roadFrame(sample), p = sample.position;
    return { x: p.x + right.x * offset + normal.x * height, y: p.y + right.y * offset + normal.y * height,
      z: p.z + right.z * offset + normal.z * height };
  }

  private add(point: ServicePoint, heading: number, width: number, height: number, tile: number, post = 0): void {
    if (this.boards.count >= CAPACITY) throw new Error('Road sign capacity exceeded');
    const cos = Math.cos(heading), sin = Math.sin(heading);
    this.matrix.set(cos * width, 0, -sin, point.x - this.anchorX, 0, height, 0, point.y,
      sin * width, 0, cos, point.z - this.anchorZ, 0, 0, 0, 1);
    this.boards.setMatrixAt(this.boards.count, this.matrix); this.tiles.setX(this.boards.count++, tile);
    this.matrix.set(cos * (width + 0.05), 0, -sin * 0.07, point.x - this.anchorX + sin * 0.04,
      0, height + 0.05, 0, point.y, sin * (width + 0.05), 0, cos * 0.07, point.z - this.anchorZ - cos * 0.04, 0, 0, 0, 1);
    this.backs.setMatrixAt(this.backs.count++, this.matrix);
    if (post) {
      this.matrix.makeScale(0.14, post, 0.14).setPosition(point.x - this.anchorX, point.y - post / 2, point.z - this.anchorZ);
      this.posts.setMatrixAt(this.posts.count++, this.matrix);
    }
  }

  dispose(): void {
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    this.atlas.dispose();
  }
}

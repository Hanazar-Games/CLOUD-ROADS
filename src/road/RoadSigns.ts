import { BoxGeometry, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, type Object3D } from 'three';
import type { BridgeSpan } from '../bridge/BridgeDetector';
import { AIRPORT_ACCESS, airportAccessHeight } from '../aviation/AirportAccess';
import { HUB_LAYOUT } from '../aviation/airport-layout.js';
import type { ServiceArea } from '../service/ServicePlanner';
import { padPoint, type ServicePoint } from '../service/ServiceTerrain';
import type { TunnelSpan } from '../tunnel/TunnelDetector';
import { tunnelSignalSamples } from '../tunnel/TunnelLayout';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { roadFrame } from './RoadFrame';
import { crossesLampInterval } from './RoadProtection';
import { accessRoadProfile, roadProfile } from './RoadProfile';
import type { RoadSample } from './RoadSegment';
import { createSignAtlas, SIGN_ROWS, SIGN_GUTTER, SIGN_TILE_WIDTH, SIGN_TILE_HEIGHT, signLabels } from './SignAtlas';
import { rampApproach } from './HighwayInterchange';
import type { Junction } from './RoadNetwork';
import { DestinationBoards, destinationBoards, type Board, type Legend } from './DestinationBoards';

const CAPACITY = 8192;
type Panel = [tile: number | string, width: number, height: number];
const servicePreviewOffset = (site: ServiceArea) => (site.mergeEnd ?? 220) + 500;

export class RoadSigns {
  private readonly atlas = createSignAtlas();
  readonly directions = new DestinationBoards();
  destinations: readonly Board[] = [];
  readonly boards = new InstancedMesh(new PlaneGeometry(), new MeshStandardMaterial({ map: this.atlas, emissiveMap: this.atlas, emissive: 0xffffff, emissiveIntensity: 0.06, roughness: 0.72 }), CAPACITY);
  readonly posts = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x84918b, metalness: 0.45, roughness: 0.6 }), CAPACITY);
  readonly backs = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial({ color: 0x697684, metalness: 0.35, roughness: 0.65 }), CAPACITY);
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
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras, this.directions]) {
      mesh.count = 0; mesh.visible = false; scene.add(mesh);
    }
  }

  update(samples: readonly RoadSample[], tunnels: readonly TunnelSpan[], services: readonly ServiceArea[], version: number,
    originX: number, originZ: number, passes: readonly RoadSample[] = [], junctions: readonly Junction[] = [], bridges: readonly BridgeSpan[] = []): void {
    if (version !== this.version) {
      this.version = version; this.anchorX = samples[0]?.position.x ?? 0; this.anchorZ = samples[0]?.position.z ?? 0;
      this.boards.count = this.posts.count = this.backs.count = this.cameras.count = this.directions.count = 0;
      const lampSites = new Set<RoadSample>();
      const directions = (p: RoadSample) => this.options.oneWay ? [p.routeId === 'back' ? -1 : 1] : [-1, 1];
      const bridgeAt = (p: RoadSample) => bridges.find(b => b.start.routeId === p.routeId
        && p.distance >= b.start.distance && p.distance <= b.end.distance);
      const stacks = new Map<string, { sample: RoadSample; side: number; panels: Panel[]; bottom: number; verge: number }>();
      const stackKey = (sample: RoadSample, side: number) => `${sample.routeId ?? 'root'}:${sample.distance}:${side}`;
      const stack = (sample: RoadSample, side: number, panels: Panel[], bottom: number, verge: number) => {
        const key = stackKey(sample, side), existing = stacks.get(key);
        if (!existing) stacks.set(key, { sample, side, panels, bottom, verge });
        else {
          existing.panels.push(...panels);
          existing.bottom = Math.min(existing.bottom, bottom);
          existing.verge = Math.max(existing.verge, verge);
        }
      };
      for (const junction of junctions) if (junction.interchange) for (const ramp of junction.interchange.ramps) {
        const heading = junction.sample.heading + ramp.from * Math.PI / 2, point = ramp.points[0];
        const position = { x: point.x + Math.cos(heading) * 5.6, y: point.y + 3.8, z: point.z + Math.sin(heading) * 5.6 };
        const label = ramp.turn === 'left' ? 'LEFT >' : 'RIGHT >';
        this.add(position, heading, 4.8, 2.25, signLabels.indexOf(label), 4);
        const outside = ramp.turn === 'left' ? 1 : -1;
        for (let i = ramp.entryEnd + 1, marker = 1; i < ramp.exitStart && marker <= 5; i++) {
          const a = ramp.points[i - 1], p = ramp.points[i], b = ramp.points[i + 1];
          const tangent = Math.atan2(b.x - a.x, a.z - b.z);
          if (outside * Math.sin(heading - tangent) < Math.sin(marker * Math.PI / 12)) continue;
          const offset = outside * ((p.halfWidth ?? 3.7) + .2);
          this.add({ x: p.x + offset * Math.cos(tangent), y: p.y + 1.85, z: p.z + offset * Math.sin(tangent) },
            tangent + outside * .2, 1.28, .74, signLabels.indexOf(outside > 0 ? '<' : '>'), 1.9);
          marker++;
        }
        const { route, side, distance } = rampApproach(junction, ramp);
        const first = ramp.turn === 'left' || !junction.interchange.ramps.some(r => r.from === ramp.from && r.turn === 'left');
        for (const ahead of first ? [500, 200] : [200]) {
          const target = distance - side * ahead;
          const p = samples.find(s => (s.routeId ?? 'root') === route && Math.abs(s.distance - target) < 2);
          if (!p || p.opening === side || p.opening === 0) continue;
          stack(p, side, [[signLabels.indexOf(ahead === 500 ? 'JUNCTION\n500 M' : label + '\n200 M'), 5, 2.4]], 2.8, 3);
        }
      }
      for (const junction of junctions.filter(j => !j.interchange && j.kind !== 'crossroads')) for (const [i, ramp] of junction.ramps.entries()) {
        const sample = ramp.sample, offset = this.profile.outerHalfWidth + 3, distance = sample.distance;
        const label = ramp.direction === 'left' ? 'LEFT >' : 'RIGHT >';
        const direction = signLabels.indexOf(label), advance = signLabels.indexOf(`${label}\n200 M`);
        const approaches = i ? [[200, advance]] : [[500, signLabels.indexOf('JUNCTION\n500 M')], [200, advance]];
        for (const [ahead, tile] of approaches) {
          const approach = samples.find(p => p.routeId === sample.routeId && p.distance >= distance - ahead);
          if (approach && Math.abs(approach.distance - distance + ahead) < 16) stack(approach, 1, [[tile, 5, 2]], 3.2, 3);
        }
        this.add(this.position(sample, offset, 3.5), sample.heading, 4.4, 1.6, direction, 3.7);
        this.add(this.position(sample, -offset, 3.5), sample.heading, 3, 1.6, 30, 3.7);
        const gantry = samples.find(p => p.routeId === sample.routeId && p.distance >= distance - 90);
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
        const lamp = crossesLampInterval(previous, sample);
        if (lamp) lampSites.add(sample);
        if (this.options.roadType === 'highway' && !sample.junction && !sample.structure?.landmark
          && Math.floor((previous.distance - 516) / 3000) !== Math.floor((sample.distance - 516) / 3000)
          && !tunnels.some(span => span.start.routeId === sample.routeId && sample.distance >= span.start.distance - 120 && sample.distance <= span.end.distance + 120)
          && !services.some(site => site.sample.routeId === sample.routeId && Math.abs(sample.distance - site.sample.distance) < servicePreviewOffset(site) + 80))
          this.speedGantry(sample, bridgeAt(sample), lamp);
        const km = Math.floor(sample.distance / 1000), notice = Math.floor(sample.distance / 768);
        const marker = km !== Math.floor(previous.distance / 1000);
        const warning = this.options.roadType !== 'mountain' && notice !== Math.floor(previous.distance / 768);
        const steep = Math.abs(sample.grade) > .1 && Math.floor(sample.distance / 384) !== Math.floor(previous.distance / 384);
        const bend = Math.abs(sample.curvature) > .004 && Math.floor(sample.distance / 48) !== Math.floor(previous.distance / 48);
        if (!marker && !warning && !steep && !bend) continue;
        for (const side of directions(sample)) {
          const panels: Panel[] = [];
          if (marker) panels.push([String(km), .43, .52], [8, 1.35, .6]);
          if (marker && km % 2 === 0)
            panels.push([this.options.routeStyle >= 4 ? 26 : this.profile.centers.length === 2 && this.options.routeStyle < 2 ? 7 : 6, 1.2, 1.1]);
          if (bend) panels.push([sample.curvature * side > 0 ? 10 : 9, 1.6, .85]);
          if (steep) panels.push([25, 2.4, 1.1], [24, 2.4, 1.1]);
          if (warning) panels.push([signLabels.indexOf(['KEEP\nDISTANCE', 'KEEP\nRIGHT', 'CROSSWIND'][notice % 3]), 3.5, 1.4]);
          stack(sample, side, panels, marker || steep ? 1.55 : bend ? 1.98 : 2.7, 2);
        }
      }
      for (const span of tunnels) for (const [sample, flip] of [[span.start, false], [span.end, true]] as const) for (const center of this.profile.centers) {
        if ((flip ? span.openEnd : span.openStart) || !directions(sample).includes(flip ? -1 : 1)
          || center && (center < 0) !== flip) continue;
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
        for (const direction of directions(sample)) for (const lane of this.profile.lanes) {
          if (this.profile.centers.length > 1 && lane.direction !== direction) continue;
          const p = this.tunnelPosition(sample, lane.offset, 6.1);
          p.x -= sample.tangent.x * direction * 0.3; p.y -= sample.tangent.y * direction * 0.3; p.z -= sample.tangent.z * direction * 0.3;
          this.add(p, sample.heading + (direction < 0 ? Math.PI : 0), 0.8, 0.8, signLabels.indexOf(this.options.oneWay || lane.direction === direction ? '↓' : 'X'));
        }
      }
      for (const span of tunnels) for (let i = 1; i < span.samples.length; i++) {
        const sample = span.samples[i];
        if (Math.floor(sample.distance / 96) === Math.floor(span.samples[i - 1].distance / 96)) continue;
        for (const center of this.profile.centers) this.add(this.tunnelPosition(sample, center - this.profile.halfWidth - 0.41, 2.2), sample.heading - Math.PI / 2, 1.2, 0.4, 11);
      }
      for (const site of services) {
        if (site.airport && site.ground.access.length) this.airportSigns(site);
        if (site.airport) for (const { a, b } of site.ground.access) {
          if (!a.destination) continue;
          const heading = Math.atan2(b.x - a.x, a.z - b.z), offset = (a.halfWidth ?? 3.7) + .22;
          this.add({ x: a.x + Math.cos(heading) * offset, y: a.y + 4, z: a.z + Math.sin(heading) * offset },
            heading, 4.5, 1.9, { label: a.destination, subtitle: '机场高速', arrow: '↗' }, 4.3);
        }
        if (site.crossroadSide) {
          for (const side of directions(site.sample)) {
            const heading = site.sample.heading + (side < 0 ? Math.PI : 0);
            const p = this.position(site.sample, side * (this.profile.outerHalfWidth + 3.6), 3.6);
            const { tangent } = site.sample;
            p.x += tangent.x * side * 11;
            p.y += tangent.y * side * 11;
            p.z += tangent.z * side * 11;
            this.add(p, heading, 5.5, 2, { label: site.stationName + '站', subtitle: '接送区 · 出租车',
              arrow: side === site.crossroadSide ? '→' : '←' }, 4.1);
          }
        }
        const fork = !site.airport && site.accessWindows?.length === 4 && site.ground.access.find(({ a, b }) =>
          a.forkDistance !== undefined && a.forkDistance < 8 && b.forkDistance! >= 8);
        if (fork) {
          const { a, b } = fork, heading = Math.atan2(a.x - b.x, b.z - a.z), offset = (b.halfWidth ?? 8) + .18;
          this.add({ x: b.x + Math.cos(heading) * offset, y: b.y + 4, z: b.z + Math.sin(heading) * offset },
            heading, 6, 2.45, signLabels.indexOf('FORK'), 4.2);
        }
        if (site.id < 0) continue;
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
          if (sample && directions(sample).includes(side) && sample.opening === undefined && !tunnels.some(span => span.start.routeId === sample.routeId
            && sample.distance >= span.start.distance - 10 && sample.distance <= span.end.distance + 10))
            stack(sample, side, [[0, 4, 2.2]], 3.4, 3);
        }
      }
      for (const sample of passes) for (const side of directions(sample)) {
        stack(sample, side, [[String(Math.round(sample.position.y)), .43, .52], [22, 2.5, 1.1]], 2.3, 2.5);
      }
      for (const { sample, side, panels, bottom, verge } of stacks.values()) {
        const bridge = bridgeAt(sample);
        const frame = bridge && this.mountingFrame(sample, bridge, lampSites.has(sample));
        this.roadside(sample, side, frame, panels, bottom, verge);
      }
      const occupied = (sample: RoadSample, side: number) => stacks.has(stackKey(sample, side));
      this.destinations = destinationBoards(samples, services, tunnels, bridges, junctions, this.options.oneWay, occupied)
        .slice(0, this.directions.instanceMatrix.count - this.directions.count);
      for (const board of this.destinations) {
        const { sample, side } = board, bridge = bridgeAt(sample);
        const frame = bridge && this.mountingFrame(sample, bridge, lampSites.has(sample));
        const point = frame ? { x: side * (this.profile.outerHalfWidth + .25), y: 7.1, z: side * .14 }
          : this.position(sample, side * (this.profile.outerHalfWidth + 4.2), 4.3);
        this.add(point, (frame ? 0 : sample.heading) + (side < 0 ? Math.PI : 0), 6.2, 2.2, board, point.y - (frame ? 0 : sample.position.y) + .1, frame);
      }
      this.tiles.needsUpdate = true;
      if (this.cameras.instanceColor) this.cameras.instanceColor.needsUpdate = true;
      for (const mesh of [this.boards, this.posts, this.backs, this.cameras, this.directions]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.count) mesh.computeBoundingSphere();
      }
    }
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras, this.directions]) { mesh.position.set(this.anchorX - originX, 0, this.anchorZ - originZ); mesh.visible = mesh.count > 0; }
  }

  private airportSigns(site: ServiceArea) {
    const { z, y } = site.sample.position;
    const { lane } = accessRoadProfile(this.options);
    for (const x of [1030, 1650, 2620, 3350]) for (const side of [-1, 1]) {
      const local = x - HUB_LAYOUT.worldX, floor = y - 1 + airportAccessHeight(local);
      const distance = side > 0 ? AIRPORT_ACCESS.end - local : x - site.sample.position.x;
      this.add({ x, y: floor + 6.37, z: z + side * lane }, side * Math.PI / 2, 5.4, 1.8,
        { label: side > 0 ? '机场航站楼' : '主路互通', km: (distance / 1000).toFixed(1), arrow: '↑' }, 6.37 - AIRPORT_ACCESS.clearance - .1);
    }
  }

  private mountingFrame(sample: RoadSample, bridge: BridgeSpan | undefined, lamp: boolean): Matrix4 {
    const { right: r, normal: n } = roadFrame(sample), { tangent: t, position: p } = sample;
    // Keep the entire fixture on the rail and clear of lamps on the same sample.
    const shift = !bridge || !lamp ? 0
      : sample.distance - bridge.start.distance < 2 ? 1 : bridge.end.distance - sample.distance < 2 ? -1 : Math.sign(sample.grade) || 1;
    return new Matrix4().set(r.x, n.x, -t.x, p.x - this.anchorX + t.x * shift,
      r.y, n.y, -t.y, p.y + t.y * shift, r.z, n.z, -t.z, p.z - this.anchorZ + t.z * shift, 0, 0, 0, 1);
  }

  private roadside(sample: RoadSample, side: number, frame: Matrix4 | undefined, panels: Panel[], bottom: number, verge: number): void {
    const heading = (frame ? 0 : sample.heading) + (side < 0 ? Math.PI : 0);
    const point = frame ? { x: side * (this.profile.outerHalfWidth + .25), y: 0, z: side * .13 }
      : this.position(sample, side * (this.profile.outerHalfWidth + verge), 0);
    if (frame) bottom = 5.9;
    for (const [i, [tile, width, height]] of panels.entries()) {
      const y = bottom + height / 2;
      if (typeof tile === 'string') {
        for (const [j, digit] of [...tile].entries()) {
          const dx = (j - (tile.length - 1) / 2) * (width + .05);
          this.add({ x: point.x + Math.cos(heading) * dx, y: point.y + y, z: point.z + Math.sin(heading) * dx },
            heading, width, height, signLabels.indexOf(digit), 0, frame);
        }
      } else this.add({ ...point, y: point.y + y }, heading, width, height, tile, i === panels.length - 1 ? y + .2 : 0, frame);
      bottom += height + .14;
    }
  }

  private speedGantry(sample: RoadSample, bridge: BridgeSpan | undefined, lamp: boolean): void {
    const frame = this.mountingFrame(sample, bridge, lamp), span = this.profile.outerHalfWidth + (bridge ? .25 : .7);
    const part = (offset: number, y: number, depth: number, w: number, h: number, l: number, color: number) => {
      this.matrix.makeScale(w, h, l).setPosition(offset, y, depth).premultiply(frame);
      this.cameras.setMatrixAt(this.cameras.count, this.matrix);
      this.cameras.setColorAt(this.cameras.count++, this.color.setHex(color));
    };
    for (const side of [-1, 1]) {
      part(side * (bridge ? span : span - .4), -.19, 0, bridge ? .28 : 1.46, .4, 1.22, 0x77878b);
      part(side * span, 3.4, 0, bridge ? .24 : .38, 7.4, .38, 0x8c9b9f);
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
      this.add({ x: offset, y: 8.06, z: sign * .235 }, sign < 0 ? Math.PI : 0, 4.5, 2.08, signLabels.indexOf('测速监控'), 0, frame);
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

  private add(point: ServicePoint, heading: number, width: number, height: number, tile: number | Legend, post = 0, frame?: Matrix4): void {
    if (this.backs.count >= CAPACITY) throw new Error('Road sign capacity exceeded');
    const cos = Math.cos(heading), sin = Math.sin(heading);
    const x = frame ? point.x : point.x - this.anchorX, z = frame ? point.z : point.z - this.anchorZ;
    this.matrix.set(cos * width, 0, -sin, x, 0, height, 0, point.y, sin * width, 0, cos, z, 0, 0, 0, 1);
    if (frame) this.matrix.premultiply(frame);
    if (typeof tile === 'number') {
      this.boards.setMatrixAt(this.boards.count, this.matrix); this.tiles.setX(this.boards.count++, tile);
    } else this.directions.place(this.matrix, tile);
    this.matrix.set(cos * (width + 0.05), 0, -sin * 0.07, x + sin * 0.04,
      0, height + 0.05, 0, point.y, sin * (width + 0.05), 0, cos * 0.07, z - cos * 0.04, 0, 0, 0, 1);
    if (frame) this.matrix.premultiply(frame);
    this.backs.setMatrixAt(this.backs.count++, this.matrix);
    if (post) {
      this.matrix.set(cos * .14, 0, -sin * .14, x + sin * .13,
        0, Math.abs(post), 0, point.y - post / 2, sin * .14, 0, cos * .14, z - cos * .13, 0, 0, 0, 1);
      if (frame) this.matrix.premultiply(frame);
      this.posts.setMatrixAt(this.posts.count++, this.matrix);
    }
  }

  dispose(): void {
    this.directions.material.map?.dispose();
    for (const mesh of [this.boards, this.posts, this.backs, this.cameras, this.directions]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    this.atlas.dispose();
  }
}

import { railLocal } from '../metro/RailFrame';
import { constrainRamp, GARAGE_HEIGHT_LIMIT, rampSurface } from '../metro/StationRamp';
import { parkingFloor, plazaPosition } from '../metro/StationPlaza';
import { underInterchange } from '../road/HighwayInterchange';
import { roadFrame } from '../road/RoadFrame';
import { RoadIndex } from '../road/RoadIndex';
import { roadProfile } from '../road/RoadProfile';
import type { World } from '../world/World';
import type { SurfaceContact, VehiclePhysics } from './VehiclePhysics';
import { hasBridgeScreen, hasRoadBarrier, stationMedianOpen } from '../road/RoadProtection';
import { vehicleOffset, vehicleProfiles, type VehicleProfile } from './VehicleConfig';
import { padPoint, crossoverShelter } from '../service/ServiceTerrain';
import { constrainObstacle, constrainVehicle } from '../service/ServiceCollision';
import { serviceObstacles } from '../service/ServiceAmenities';
import { vehicleSupport } from './VehicleSolids';
import { accessQuads, ribbonHeight } from '../road/SurfaceRibbon';
import { RoadDeckSurface } from '../road/RoadDeckSurface';
import { collideVehicles } from './VehicleContact';

type DrivingWorld = Pick<World, 'seed' | 'road' | 'options' | 'bridges' | 'services' | 'tunnels' | 'groundHeight'> & Partial<Pick<World, 'network' | 'season' | 'garage' | 'garages' | 'connections' | 'interchanges' | 'metro' | 'constrainShore'>>
  & { parkedVehicles?: Pick<World['parkedVehicles'], 'fleet'>; traffic?: World['traffic']; airports?: World['airports'] };

function accessGeometry(world: DrivingWorld) {
  const sites = [...world.services, ...world.connections ?? []];
  const edges = sites.flatMap(({ ground }) => [...ground.access, ...ground.crossover?.access ?? []]);
  const barriers = sites.flatMap(({ ground }) => [...ground.barriers, ...ground.crossover?.barriers ?? []]);
  const elevated = new Uint8Array(edges.length);
  let first = 0;
  for (const { ground } of sites) {
    const end = first + ground.access.length + (ground.crossover?.access.length ?? 0);
    elevated.fill(1, ground.elevated ? first : first + ground.access.length, end);
    first = end;
  }
  const ribbons = accessQuads(edges);
  const index = new RoadIndex(ribbons.map(({ leftA: a, rightA: b, leftB: c, rightB: d }) => ({
    a: { x: Math.min(a.x, b.x, c.x, d.x), z: Math.min(a.z, b.z, c.z, d.z) },
    b: { x: Math.max(a.x, b.x, c.x, d.x), z: Math.max(a.z, b.z, c.z, d.z) },
  })));
  return { sites, ribbons, index, elevated, barriers, barrierIndex: new RoadIndex(barriers),
    services: world.services, connections: world.connections };
}

export class DrivingSurface {
  wet = 0;
  level: number | undefined;
  parkedVehicle?: VehiclePhysics;
  walking = false;
  private readonly profile;
  private access;
  private readonly decks = new WeakMap<DrivingWorld['road'], { version: number; bridges: DrivingWorld['bridges']; surface: RoadDeckSurface }>();

  constructor(private readonly world: DrivingWorld) {
    this.profile = roadProfile(world.options);
    this.access = accessGeometry(world);
  }

  readonly sample = (x: number, z: number, ceiling = Infinity, level = this.level): SurfaceContact => {
    const ground = this.ground(x, z, ceiling, Number.isFinite(ceiling) ? ceiling : level);
    if (!this.walking || !Number.isFinite(ceiling)) return ground;
    const supports = [this.parkedVehicle && vehicleSupport(this.parkedVehicle, x, z, ceiling),
      this.world.parkedVehicles?.fleet.support(x, z, ceiling), this.world.traffic?.support(x, z, ceiling)];
    for (const height of supports) if (height !== undefined && height > ground.height) ground.height = height;
    return ground;
  };

  private ground(x: number, z: number, ceiling: number, reference?: number): SurfaceContact {
    const station = this.world.metro;
    if (station && reference !== undefined) {
      const location = plazaPosition(station.line, x, z, 2);
      if (location) {
        const { plan, dx, across } = location;
        const max = Math.min(ceiling, reference + 1) - station.elevation;
        const ramp = rampSurface(plan.ramp, dx, across, max);
        if (ramp !== undefined) return { height: station.elevation + ramp, grip: 1 };
        const floor = parkingFloor(plan, dx, across, max, 2);
        if (floor) return { height: station.elevation + floor.y, grip: 1 };
        if (Math.abs(dx) <= plan.plaza.half && across >= plan.plaza.front && across < plan.left)
          ceiling = Math.min(ceiling, reference + 1);
      }
    }
    const surfaces: SurfaceContact[] = [];
    const add = (height: number, sheltered = false) => {
      if (height <= ceiling && (reference === undefined || height < reference + 9)) {
        const covered = sheltered || this.world.interchanges && underInterchange(this.world.interchanges, x, height, z);
        surfaces.push({ height, grip: covered ? 1 : (1 - this.wet * 0.38) * (this.world.season?.grip(height) ?? 1) });
      }
    };
    const access = this.world.airports?.underpass(x, z);
    const airport = this.world.airports?.surface(x, z, ceiling);
    if (airport !== undefined && (!access || (reference ?? Infinity) <= access.ceiling)) add(airport, !!access && Number.isFinite(access.ceiling));
    const metro = this.world.metro?.surface(x, z, ceiling);
    if (metro !== undefined) add(metro);
    for (const garage of this.garages) {
      const height = garage.surface(x, z, reference, ceiling);
      if (height !== undefined) surfaces.push({ height, grip: garage.shelter(x, height + 0.5, z) ? 1
        : (1 - this.wet * 0.38) * (this.world.season?.grip(height) ?? 1) });
    }
    const samples = (this.world.network?.routes ?? [this.world]).flatMap(route => {
      const sample = route.road.nearest(x, z); return sample ? [{ sample, route }] : [];
    });
    samples.sort((a, b) => {
      const error = ({ sample: p }: typeof a) => Math.hypot(x - p.position.x, z - p.position.z) + (reference === undefined ? 0 : Math.abs(p.position.y - reference) * 1.5);
      return error(a) - error(b);
    });
    for (const { sample, route } of samples) {
      let deck = this.decks.get(route.road);
      if (!deck || deck.version !== route.road.version || deck.bridges !== route.bridges) {
        deck = { version: route.road.version, bridges: route.bridges, surface: new RoadDeckSurface(route.road.samples, this.world.options, route.bridges) };
        this.decks.set(route.road, deck);
      }
      const contacts = deck.surface.sample(x, z);
      if (contacts.length) {
        for (const contact of contacts) add(contact.height, route.tunnels.some(span => contact.sample.distance >= span.start.distance && contact.sample.distance <= span.end.distance));
        continue;
      }
      const dx = x - sample.position.x, dz = z - sample.position.z;
      const lateral = dx * Math.cos(sample.heading) + dz * Math.sin(sample.heading);
      const along = dx * Math.sin(sample.heading) - dz * Math.cos(sample.heading);
      if (Math.abs(along) < 1 && Math.abs(lateral) <= this.profile.outerHalfWidth) {
        const { normal } = roadFrame(sample);
        const height = sample.position.y - (normal.x * dx + normal.z * dz) / normal.y;
        add(height, route.tunnels.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance));
      }
    }
    this.refreshServices();
    for (const site of this.access.sites) for (const pad of site.ground.pads) {
      const dx = x - pad.x, dz = z - pad.z;
      const lateral = dx * Math.cos(pad.heading) + dz * Math.sin(pad.heading);
      const along = dx * Math.sin(pad.heading) - dz * Math.cos(pad.heading);
      const height = pad.y + pad.grade * along;
      if (Math.abs(lateral) <= pad.halfWidth && Math.abs(along) <= pad.halfLength) add(height);
    }
    for (const i of this.access.index.within(x - 1e-6, z - 1e-6, x + 1e-6, z + 1e-6)) {
      const height = ribbonHeight(this.access.ribbons[i], x, z);
      if (height !== undefined) add(height + 0.015);
    }
    const height = this.world.groundHeight(x, z, reference === undefined ? ceiling : Math.min(ceiling, reference + 9));
    const terrain: SurfaceContact = { height, grip: (0.58 - this.wet * 0.24) * (this.world.season?.grip(height) ?? 1), loose: true };
    if (!surfaces.length) return terrain;
    if (reference === undefined) return surfaces[0];
    const deck = surfaces.reduce((best, s) => Math.abs(s.height - reference) < Math.abs(best.height - reference) ? s : best);
    // Suspension sag can put the chassis reference closer to the buried roadbed than to the asphalt.
    if (height <= deck.height && deck.height - height < .3) return deck;
    return height <= ceiling && height < reference + 9 && Math.abs(height - reference) < Math.abs(deck.height - reference) ? terrain : deck;
  }

  spawn(x: number, z: number, vehicle: VehicleProfile = vehicleProfiles.roadster): { x: number; z: number; heading: number; trailerHeadings: number[] } | undefined {
    const road = this.world.road, nearest = road.nearest(x, z);
    if (!nearest) return undefined;
    const margin = Math.max(6, vehicle.length + 3);
    const start = road.segments[0].start.distance + margin, end = road.segments.at(-1)!.end.distance - margin;
    if (end < start) return undefined;
    const distance = Math.max(start, Math.min(end, nearest.distance));
    const direction = this.world.options.oneWay && this.world.network?.active.id === 'back' ? -1 : 1;
    const lanes = this.profile.lanes.filter(lane => lane.direction === 1).reverse();
    const clearance = vehicle.width / 2 + 0.18;
    const point = (d: number, offset: number) => {
      const sample = road.segments.find(segment => segment.start.distance <= d && segment.end.distance >= d)!.atDistance(d);
      const { right } = roadFrame(sample);
      return { x: sample.position.x + right.x * offset, z: sample.position.z + right.z * offset, heading: sample.heading + (direction < 0 ? Math.PI : 0) };
    };
    for (const lane of lanes) for (let attempt = 0; attempt < 81; attempt++) {
      const d = distance + Math.ceil(attempt / 2) * 6 * (attempt % 2 ? 1 : -1);
      if (d < start || d > end) continue;
      const offset = lane.offset * direction, spawn = point(d, offset), trailerHeadings: number[] = [];
      const bodies = [{ ...spawn, front: vehicle.chassisLength / 2, rear: -vehicle.chassisLength / 2 }];
      let parent = spawn, hitchDistance = d;
      for (const trailer of vehicle.trailers ?? []) {
        hitchDistance += direction * trailer.hitchAlong;
        const hitch = { x: parent.x + Math.sin(parent.heading) * trailer.hitchAlong, z: parent.z - Math.cos(parent.heading) * trailer.hitchAlong };
        const rear = point(hitchDistance - direction * trailer.wheelbase, offset);
        const heading = Math.atan2(hitch.x - rear.x, rear.z - hitch.z);
        trailerHeadings.push(heading); parent = { ...hitch, heading };
        bodies.push({ ...parent, front: trailer.front, rear: trailer.front - trailer.length });
      }
      const fits = bodies.every(body => {
        const steps = Math.ceil(body.front - body.rear);
        for (let i = 0; i <= steps; i++) {
          const along = body.rear + (body.front - body.rear) * i / steps;
          const x = body.x + Math.sin(body.heading) * along, z = body.z - Math.cos(body.heading) * along;
          const sample = road.nearest(x, z);
          if (!sample) return false;
          const lateral = (x - sample.position.x) * Math.cos(sample.heading) + (z - sample.position.z) * Math.sin(sample.heading);
          if (!this.world.options.oneWay && lateral < clearance) return false;
          if (!this.profile.centers.some(center => Math.abs(lateral - center) + clearance < this.profile.halfWidth)) return false;
          const point = { x, y: sample.position.y, z };
          if (this.constrainService(point, x, z, vehicle.width / 2 + 0.15, point.y, vehicle.height)) return false;
        }
        return true;
      });
      if (fits) { this.level = road.nearest(spawn.x, spawn.z)!.position.y; return { ...spawn, trailerHeadings }; }
    }
    return undefined;
  }

  underOverpass(x: number, z: number): boolean {
    return this.level !== undefined && !!this.world.interchanges && underInterchange(this.world.interchanges, x, this.level, z);
  }

  stationLift(car: VehiclePhysics) {
    const metro = this.world.metro;
    if (!metro || car.motionSpeed > .1 || car.trailers.length || car.profile.height > GARAGE_HEIGHT_LIMIT) return;
    const location = plazaPosition(metro.line, car.x, car.z);
    if (!location) return;
    const { plan: { carLift, carStops, parking }, dx, across } = location;
    const s = Math.abs(Math.sin(car.heading)), c = Math.abs(Math.cos(car.heading));
    const { length, width } = car.profile;
    if (2 * Math.abs(dx - carLift.x) + c * length + s * width > carLift.w
      || 2 * Math.abs(across - carLift.z) + s * length + c * width > carLift.d) return;
    const feet = car.y - car.profile.radius - car.profile.rest - metro.elevation;
    const current = carStops.findIndex(y => y !== undefined && Math.abs(y - feet) < .35);
    if (current >= 0) return { current, carStops, parking };
  }

  useStationLift(car: VehiclePhysics, stop: number) {
    const lift = this.stationLift(car), destination = lift?.carStops[stop];
    if (!lift || destination === undefined || stop === lift.current) return false;
    car.y += destination - lift.carStops[lift.current]!;
    car.park();
    this.level = this.world.metro!.elevation + destination;
    return true;
  }

  inTunnel(x: number, z: number, margin = 0): boolean {
    const station = this.world.metro;
    if (station && this.level !== undefined) {
      const location = plazaPosition(station.line, x, z);
      if (location) {
        const { plan, dx, across } = location, feet = this.level - station.elevation;
        if (parkingFloor(plan, dx, across, feet + 1) ||
          feet < plan.street - 3.8 && rampSurface(plan.ramp, dx, across, feet + 1) !== undefined) return true;
      }
    }
    const access = this.world.airports?.underpass(x, z);
    if (access && (this.level ?? Infinity) < access.ceiling && Number.isFinite(access.ceiling)) return true;
    if (this.garages.some(g => g.shelter(x, (this.level ?? Infinity) + 1.5, z))) return true;
    if (this.level !== undefined && this.world.services.some(site => crossoverShelter(site.ground.crossover, x, this.level!, z) > 0.5)) return true;
    const route = this.route(x, z), sample = route.road.nearest(x, z);
    return !!sample && Math.hypot(x - sample.position.x, z - sample.position.z) < this.profile.outerHalfWidth + 1
      && (this.level === undefined || this.level < sample.position.y + 9)
      && route.tunnels.some(span => sample.distance >= span.start.distance - margin && sample.distance <= span.end.distance + margin);
  }

  exit(car: VehiclePhysics): { x: number; y: number; z: number; heading: number } | undefined {
    return this.exits(car)[0];
  }

  cargoExit(point: { x: number; y: number; z: number }, heading: number, car: VehiclePhysics) {
    const y = this.sample(point.x, point.z, point.y + 0.1).height;
    if (point.y - y < -0.2 || point.y - y > 2.8 || this.ceiling(point.x, point.z, y) < y + 1.8) return;
    const candidate = { x: point.x, y, z: point.z, heading };
    if (constrainVehicle(candidate, candidate.x, candidate.z, 0.42, y, car)) return;
    if (!this.constrainWalker(candidate, candidate.x, candidate.z)) return candidate;
  }

  canBoard(car: VehiclePhysics, person: { x: number; y: number; z: number }): boolean {
    return this.boardingDistance(car, person) < 2.2;
  }

  boardingDistance(car: VehiclePhysics, person: { x: number; y: number; z: number }): number {
    let distance = Infinity;
    for (const point of this.exits(car)) if (Math.abs(point.y - person.y) < 0.6 && !this.constrainWalker({ ...point }, person.x, person.z))
      distance = Math.min(distance, Math.hypot(point.x - person.x, point.z - person.z));
    return distance;
  }

  private exits(car: VehiclePhysics): { x: number; y: number; z: number; heading: number }[] {
    const offset = vehicleOffset(0, car.profile.eye.along, car.pitch, car.roll);
    const cos = Math.cos(car.heading), sin = Math.sin(car.heading);
    const cabX = car.x - sin * offset.z, cabZ = car.z + cos * offset.z;
    const floor = this.sample(cabX, cabZ, car.y + offset.y + 0.3).height;
    const points: { x: number; y: number; z: number; heading: number }[] = [];
    const clearance = car.y + offset.y - floor;
    if (clearance < -0.3 || clearance > car.profile.radius + car.profile.rest + car.profile.travel + 0.5) return points;
    const metro = this.world.metro;
    const position = metro && plazaPosition(metro.line, cabX, cabZ);
    const atCurb = metro && position && Math.abs(floor - metro.elevation - position.plan.plaza.y) < .3
      && Math.abs(position.across - position.plan.plaza.taxis[0].z) < 1.5;
    for (const side of car.profile.bus ? [1] : atCurb && cos > 0 ? [1, -1] : [-1, 1]) {
      const lateral = side * (car.profile.width / 2 + 0.65);
      const x = cabX + cos * lateral, z = cabZ + sin * lateral;
      const y = this.sample(x, z, floor + 0.45).height, point = { x, y, z, heading: car.heading };
      if (Math.abs(y - floor) > 0.5 || this.ceiling(x, z, y) < y + 1.8) continue;
      if (this.constrainWalker(point, cabX, cabZ)) continue;
      points.push(point);
    }
    return points;
  }

  readonly constrain = (car: VehiclePhysics, previousX: number, previousZ: number, dt = 1 / 60): boolean => {
    const before = car.bodies(previousX, previousZ, true);
    let vehicleHit = false;
    for (const entry of this.world.traffic?.entries ?? []) vehicleHit = collideVehicles(car, entry.car, previousX, previousZ) || vehicleHit;
    const fleet = this.world.parkedVehicles?.fleet;
    for (const entry of fleet?.entries ?? []) {
      const reach = vehicleProfiles[entry.kind].length + car.profile.length + 2;
      if (entry.x < Math.min(car.x, previousX) - reach || entry.x > Math.max(car.x, previousX) + reach
        || entry.z < Math.min(car.z, previousZ) - reach || entry.z > Math.max(car.z, previousZ) + reach
        || entry.y > car.y + car.profile.height + 2 || entry.y + vehicleProfiles[entry.kind].height + 2 < car.y) continue;
      vehicleHit = collideVehicles(car, fleet!.vehicle(entry), previousX, previousZ) || vehicleHit;
    }
    let hit = false;
    for (let pass = 0; pass < 5; pass++) {
      const bodies = car.bodies();
      let correctionX = 0, correctionZ = 0, depth = 1e-7;
      for (let b = 0; b < bodies.length; b++) {
        const body = bodies[b], previous = before[b], steps = Math.ceil((body.front - body.rear) / 1.25);
        for (let i = 0; i <= steps; i++) {
          const along = body.rear + (body.front - body.rear) * i / steps;
          const offset = vehicleOffset(0, along, body.pitch, body.roll), old = vehicleOffset(0, along, previous.pitch, previous.roll);
          const point = { x: body.x - Math.sin(body.heading) * offset.z, y: body.y + offset.y,
            z: body.z + Math.cos(body.heading) * offset.z };
          const px = previous.x - Math.sin(previous.heading) * old.z, pz = previous.z + Math.cos(previous.heading) * old.z;
          const ox = point.x, oz = point.z;
          if (this.constrainBody(point, px, pz, car.profile.width / 2, car.profile.radius + car.profile.rest, car.profile.height)) {
            const length = Math.hypot(point.x - ox, point.z - oz);
            if (length > depth) { depth = length; correctionX = point.x - ox; correctionZ = point.z - oz; }
          }
        }
      }
      if (depth === 1e-7) break;
      if (!hit) { car.restoreHeading(this.sample); hit = true; continue; }
      car.slideMotion(correctionX, correctionZ, correctionX / depth, correctionZ / depth, pass === 1 ? Math.min(0.1, Math.max(0, dt)) : 0, this.sample);
    }
    return hit || vehicleHit;
  };

  private constrainStation(car: { x: number; y: number; z: number }, previousX: number, previousZ: number, width: number, ride: number, height: number) {
    const station = this.world.metro;
    if (!station) return;
    const location = plazaPosition(station.line, car.x, car.z, width + .5);
    if (!location) return;
    const { dx, across, plan } = location;
    const feet = car.y - ride - station.elevation;
    const floor = parkingFloor(plan, dx, across, feet + .5, width + .5);
    const upper = Math.abs(feet - plan.plaza.y) < 1;
    const point = { x: dx, z: across };
    const hit = ({ x, z, w, d }: { x: number; z: number; w: number; d: number }) =>
      constrainObstacle(point, dx + car.z - previousZ, across + previousX - car.x, width + .05,
        { x, z, width: w, front: d / 2, rear: -d / 2, heading: 0 });
    const ramp = height > GARAGE_HEIGHT_LIMIT && plan.ramp.stops.some(s => Math.abs(feet - s.y) < 1)
      && hit({ x: plan.ramp.x, z: plan.ramp.gate, w: 2 * plan.ramp.half, d: .2 })
      || constrainRamp(plan.ramp, point, feet, width + .16);
    if (ramp !== undefined) {
      car.z -= point.x - dx;
      car.x += point.z - across;
      return ramp;
    }
    if (!floor && !upper && Math.abs(feet - plan.street) >= 1) return;
    const blocked = floor ? plan.walls.some(hit) || floor.obstacles.some(hit) ||
      plan.parkingLifts.some(lift => hit({ ...lift, w: 2.08, d: 2.08 })) :
      hit({ x: 0, z: plan.plaza.curb, w: 2 * plan.plaza.half, d: .14 }) ||
      upper && (plan.plaza.taxis.some(hit) || plan.plaza.barriers.some(hit));
    if (blocked) {
      car.z -= point.x - dx;
      car.x += point.z - across;
      return true;
    }
    if (floor) return false;
  }

  private constrainBody(car: { x: number; y: number; z: number }, previousX: number, previousZ: number, width: number, ride: number, height: number): boolean {
    const station = this.constrainStation(car, previousX, previousZ, width, ride, height);
    if (station !== undefined) return station;
    if (this.world.constrainShore?.(car, previousX, previousZ, width + .08)) return true;
    if (this.constrainService(car, previousX, previousZ, width + 0.08, car.y - ride, height, false)) return true;
    return this.constrainRoad(car, previousX, previousZ, width + 0.06, car.y - ride, height);
  }

  constrainWalker(body: { x: number; y: number; z: number }, previousX: number, previousZ: number): boolean {
    if (this.world.constrainShore?.(body, previousX, previousZ, .42)) return true;
    const parked = this.parkedVehicle && constrainVehicle(body, previousX, previousZ, 0.42, body.y, this.parkedVehicle);
    const world = this.world.metro?.constrainWalker(body, previousX, previousZ) || this.constrainService(body, previousX, previousZ, 0.42, body.y)
      || this.constrainRoad(body, previousX, previousZ, 0.32, body.y, 1.75);
    return world || !!parked;
  }

  private constrainRoad(body: { x: number; y: number; z: number }, previousX: number, previousZ: number, radius: number, feet: number, height: number): boolean {
    const route = this.route(body.x, body.z, feet), sample = route.road.nearest(body.x, body.z);
    if (!sample) return false;
    const { x, y, z } = sample.position, cos = Math.cos(sample.heading), sin = Math.sin(sample.heading);
    let along = (body.x - x) * sin - (body.z - z) * cos;
    const { right, normal } = roadFrame(sample);
    const roadHeight = y - (normal.x * (body.x - x) + normal.z * (body.z - z)) / normal.y;
    if (feet + height < roadHeight - 0.2) return false;
    const endpoint = !route.road.openStart && sample.distance < route.road.samples[0].distance + 2 && along < 2;
    const end = sample.distance > route.road.samples.at(-1)!.distance - 2 && along > -2;
    if (!endpoint && !end && Math.abs(along) > 2) return false;
    const bridge = route.bridges.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance);
    const tunnel = route.tunnels.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance);
    const previous = (previousX - x) * cos + (previousZ - z) * sin;
    let lateral = (body.x - x) * cos + (body.z - z) * sin, hit = false;
    if ((endpoint || end) && feet < roadHeight + 2 && this.profile.centers.some(center => Math.abs(lateral - center) < this.profile.halfWidth + radius)) {
      along = endpoint ? Math.max(along, radius + 0.2) : Math.min(along, -radius - 0.2); hit = true;
    }
    for (const center of this.profile.centers) for (const side of [-1, 1]) {
      const inner = center !== 0 && side * center < 0;
      if (sample.opening !== undefined && this.connectedSurface(body.x, body.z, feet, radius)) continue;
      if (inner && stationMedianOpen(this.world.connections ?? [], sample)) continue;
      if (!inner && !hasRoadBarrier({ ...route, options: this.world.options,
        services: [...route.services, ...(this.world.connections ?? []).filter(site => (site.accessSide !== undefined || site.accessWindows) && site.sample.routeId === sample.routeId)] }, sample, side)) continue;
      const offset = center + side * (this.profile.halfWidth + (inner ? 0.2 : tunnel ? 0.65 : bridge ? 0.25 : 0.3));
      const railHeight = y + right.y * offset;
      const screen = bridge && hasBridgeScreen(this.world.seed, sample, this.world.options)
        && !this.access.sites.some(site => sample.distance >= site.start - 20 && sample.distance <= site.end + 20);
      if (feet > railHeight + (inner ? 0.85 : tunnel ? 7 : bridge ? screen ? 4 : 1.55 : 1.02) || feet + height < railHeight - 0.2) continue;
      const rail = offset * Math.cos(sample.bank), clearance = radius + (inner || bridge ? 0.175 : 0.08);
      const before = previous - rail, after = lateral - rail;
      if (before * after > 0 && (Math.abs(after) >= clearance - 1e-7 || Math.abs(after) > Math.abs(before) + 1e-7)) continue;
      lateral = rail + (Math.sign(before) || -side) * clearance;
      hit = true;
    }
    if (hit) { body.x = x + cos * lateral + sin * along; body.z = z + sin * lateral - cos * along; }
    return hit;
  }

  ceiling(x: number, z: number, feet: number): number {
    this.refreshServices();
    const access = this.world.airports?.underpass(x, z);
    let ceiling = Math.min(access && feet < access.ceiling ? access.ceiling : Infinity, ...this.garages.map(g => g.ceiling(x, z, feet)));
    const metro = this.world.metro;
    const rail = railLocal(x, z);
    const hall = metro?.line.stationCeiling(rail.x, rail.z, feet - metro.elevation, metro.train.length);
    if (metro && hall !== undefined) ceiling = Math.min(ceiling, metro.elevation + hall);
    const tube = metro?.line.link.interior(rail.x, rail.z, metro.line.linkRadius);
    const inside = tube?.ceiling ?? metro?.line.boreCeiling(rail.x, rail.z, metro.train.length);
    if (metro && inside !== undefined && feet < metro.elevation + inside) ceiling = Math.min(ceiling, metro.elevation + inside);
    for (const site of this.access.sites) if (site.ground.elevated) for (const pad of site.ground.pads) {
      const dx = x - pad.x, dz = z - pad.z;
      const along = dx * Math.sin(pad.heading) - dz * Math.cos(pad.heading), height = pad.y + pad.grade * along;
      if (feet < height - 0.15 && Math.abs(along) <= pad.halfLength
        && Math.abs(dx * Math.cos(pad.heading) + dz * Math.sin(pad.heading)) <= pad.halfWidth) ceiling = Math.min(ceiling, height - 1.45);
    }
    for (const i of this.access.index.within(x - 1e-6, z - 1e-6, x + 1e-6, z + 1e-6)) {
      if (!this.access.elevated[i]) continue;
      const height = ribbonHeight(this.access.ribbons[i], x, z);
      if (height !== undefined && feet < height - 0.15) ceiling = Math.min(ceiling, height - 1.45);
    }
    for (const site of this.access.sites) {
      const cross = site.ground.crossover;
      if (cross?.roof === undefined || feet >= cross.roof) continue;
      if (cross.access.some(({ a, b }) => Math.abs(a.y - cross.deck) < 0.01 && Math.abs(b.y - cross.deck) < 0.01
        && Math.hypot(x - (a.x + b.x) / 2, z - (a.z + b.z) / 2) < 4.5)) ceiling = Math.min(ceiling, cross.roof);
    }
    for (const route of this.world.network?.routes ?? [this.world]) {
    const sample = route.road.nearest(x, z);
    if (!sample) continue;
    const dx = x - sample.position.x, dz = z - sample.position.z;
    const lateral = dx * Math.cos(sample.heading) + dz * Math.sin(sample.heading);
    if (Math.abs(lateral) >= this.profile.outerHalfWidth + .4) continue;
    const { normal } = roadFrame(sample), road = sample.position.y - (normal.x * dx + normal.z * dz) / normal.y;
    if (feet < road - 0.15 && route.bridges.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance)) ceiling = Math.min(ceiling, road - 3);
    if (feet >= road - 0.15 && feet < road + 7.6 && route.tunnels.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance)) ceiling = Math.min(ceiling, road + 4.5);
    }
    return ceiling;
  }

  private route(x: number, z: number, height = this.level) {
    return this.world.network?.nearest(x, z, height === undefined ? undefined : height + 1)?.route ?? this.world;
  }

  private connectedSurface(x: number, z: number, y: number, margin: number): boolean {
    const airport = this.world.airports?.surface(x, z);
    if (airport !== undefined && Math.abs(airport - y) < 1.2) return true;
    const metro = this.world.metro?.surface(x, z);
    if (metro !== undefined && Math.abs(metro - y) < 1.2) return true;
    return this.world.network?.routes.some(route => {
      const sample = route.road.nearest(x, z);
      if (!sample || Math.abs(sample.position.y - y) > 1.2) return false;
      const dx = x - sample.position.x, dz = z - sample.position.z;
      const lateral = dx * Math.cos(sample.heading) + dz * Math.sin(sample.heading);
      return Math.abs(dx * Math.sin(sample.heading) - dz * Math.cos(sample.heading)) < 2
        && this.profile.centers.some(center => Math.abs(lateral - center) + margin < this.profile.halfWidth);
    }) ?? false;
  }

  private get garages() { return this.world.garages ?? (this.world.garage ? [this.world.garage] : []); }

  private refreshServices(): void {
    if (this.access.services !== this.world.services || this.access.connections !== this.world.connections)
      this.access = accessGeometry(this.world);
  }

  private constrainService(body: { x: number; y: number; z: number }, previousX: number, previousZ: number, radius: number, feet: number, height = 1.75, vehicles = true): boolean {
    this.refreshServices();
    let hit = vehicles && (this.world.parkedVehicles?.fleet.constrain(body, previousX, previousZ, radius, feet, height) ?? false);
    hit = this.world.airports?.constrain(body, previousX, previousZ, radius, feet, height) || hit;
    for (const garage of this.garages) hit = garage.constrain(body, previousX, previousZ, radius, feet, height) || hit;
    hit = vehicles && (this.world.traffic?.constrain(body, previousX, previousZ, radius, feet, height) ?? false) || hit;
    for (const site of this.access.sites) for (const pad of site.ground.pads) {
      if (pad.x < Math.min(body.x, previousX) - 150 || pad.x > Math.max(body.x, previousX) + 150
        || pad.z < Math.min(body.z, previousZ) - 150 || pad.z > Math.max(body.z, previousZ) + 150) continue;
      for (const [x, along, width, length, obstacleHeight] of serviceObstacles) {
        const height = site.facility === 'mall' && x === 53 ? 16 : obstacleHeight;
        const p = padPoint(pad, x * pad.side, along);
        if (feet < p.y - 0.6 || feet > p.y + height) continue;
        hit = constrainObstacle(body, previousX, previousZ, radius, { ...p, heading: pad.heading, width, front: length / 2, rear: -length / 2 }) || hit;
      }
    }
    const reach = radius + 0.08;
    for (const index of this.access.barrierIndex.within(Math.min(body.x, previousX) - reach, Math.min(body.z, previousZ) - reach,
      Math.max(body.x, previousX) + reach, Math.max(body.z, previousZ) + reach)) {
      const { a, b } = this.access.barriers[index], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
      if (length < 1e-8) continue;
      const t = ((body.x - a.x) * dx + (body.z - a.z) * dz) / (length * length);
      const floor = a.y + (b.y - a.y) * Math.max(0, Math.min(1, t));
      if (feet + height < floor || feet > floor + (this.access.barriers[index].height ?? 1.5)) continue;
      hit = constrainObstacle(body, previousX, previousZ, radius, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2,
        heading: Math.atan2(dx, -dz), width: 0.16, front: length / 2, rear: -length / 2 }) || hit;
    }
    return hit;
  }
}

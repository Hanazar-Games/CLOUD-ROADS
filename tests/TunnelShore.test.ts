import { expect, it } from 'vitest';
import { BridgeDetector } from '../src/bridge/BridgeDetector';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadDeckSurface } from '../src/road/RoadDeckSurface';
import { roadProfile } from '../src/road/RoadProfile';
import { RoadSpine } from '../src/road/RoadSpine';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TunnelDetector } from '../src/tunnel/TunnelDetector';
import { DrivingSurface } from '../src/vehicle/DrivingSurface';
import { VehiclePhysics, type SurfaceSampler } from '../src/vehicle/VehiclePhysics';
import { DEFAULT_OPTIONS, WORLD_TRIPS } from '../src/world/WorldOptions';

function oceanTunnel() {
  const seed = 'CLOUD-OCEAN', options = { ...DEFAULT_OPTIONS, ...WORLD_TRIPS.get(seed), maxGrade: .4,
    elevationMode: 'fixed' as const, altitudeMin: 0, altitudeMax: 5000, elevationDirection: 'down' as const, landmarkBridges: false };
  const h = new TerrainGenerator(seed, options).height, road = new RoadSpine(h.mainRoad);
  while (!road.advanceToDistance(3800)) { /* Load the descent. */ }
  const bridges = new BridgeDetector(h, options).detect(road.samples);
  const tunnels = new TunnelDetector(h, options).detect(road.samples, bridges);
  const corridor = RoadCorridor.fromSamples(road.samples, bridges, options, tunnels);
  const groundHeight = (x: number, z: number, ceiling?: number) => h.surface(x, z, corridor, undefined, ceiling);
  const surface = new DrivingSurface({ seed, options, road, bridges, tunnels, services: [], groundHeight });
  return { h, road, options, surface, corridor, groundHeight, deck: new RoadDeckSurface(road.samples, options, bridges) };
}

it('keeps ocean shoreline blending above the tunnel without raising the buried roadbed', () => {
  const { h, corridor, deck, groundHeight } = oceanTunnel();
  const x = 137.96146, z = -2476.517, pavement = deck.sample(x, z)[0].height;
  expect(corridor.tunnelCover(x, z)).toBe(true);
  expect(h.water!.distance(x, z, corridor)).toBeLessThan(96);
  expect(groundHeight(x, z)).toBeGreaterThan(pavement + 900);
  expect(groundHeight(x, z, pavement + 9)).toBeCloseTo(pavement - .08, 3);
});

it.each(['sedan', 'coach15'] as const)('keeps %s wheel contacts on the submerged tunnel pavement', kind => {
  const { road, options, surface, deck } = oceanTunnel();
  const start = road.segments.find(segment => segment.end.distance >= 2789)!.atDistance(2789);
  const car = new VehiclePhysics(kind), lane = roadProfile(options).lanes.at(-1)!;
  surface.level = start.position.y;
  car.reset(start.position.x + lane.offset, start.position.z, start.heading, surface.sample);
  car.parked = false; car.speed = 6;
  let worst = 0;
  const contact: SurfaceSampler = (x, z, ceiling, level) => {
    const hit = surface.sample(x, z, ceiling, level);
    worst = Math.max(worst, Math.abs(hit.height - deck.sample(x, z)[0].height));
    return hit;
  };
  for (let frame = 0; frame < 100; frame++) {
    surface.level = car.y - car.profile.radius - car.profile.rest;
    car.update(1 / 60, { throttle: 0, steer: 0, handbrake: false }, contact, surface.constrain);
  }
  expect(worst).toBeLessThan(.001);
});

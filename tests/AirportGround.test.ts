import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Raycaster, Scene, ShaderLib, Vector2, Vector3 } from 'three';
import { createAirportAccess } from '../src/aviation/AirportAccessView';
import { createPavementMaterial } from '../src/road/PavementMaterial';
import { seasonMaterial } from '../src/season/SeasonMaterial';
import { SeasonState } from '../src/season/SeasonState';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { AirportWorld } from '../src/aviation/AirportWorld';
import { AIRCRAFT, createAircraftFlight, updateAircraftFlight } from '../src/aviation/aircraft-flight.js';
import { airportPavementHeight, airportSpawn } from '../src/aviation/AirportGround';
import { RoadGenerator } from '../src/road/RoadGenerator';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';

describe('starting airport ground access', () => {
  const height = new HeightFunction('STARTING-AIRPORT');
  const airports = new AirportWorld(new Scene(), height, (x, z) => height.sample(x, z));
  const site = airports.sites[0];

  it('anchors the international airport to the original world starting road', () => {
    expect(site.worldX).toBe(4608);
    expect(site.worldZ).toBe(228);
    expect(site.runway.length).toBeGreaterThanOrEqual(4000);
    expect(height.sample(128, 128)).toBe(site.elevation);
    expect(airportPavementHeight(site, 128, 128)).toBeUndefined();
    let previous = site.elevation + .3;
    for (let x = 560; x <= site.worldX - 610; x += 5) {
      const surface = airportPavementHeight(site, x, 128);
      expect(surface).toBeDefined();
      expect(Math.abs(surface! - previous)).toBeLessThan(.5);
      if (x >= 754 && x <= 3456) expect(surface!).toBeLessThan(site.elevation - 10);
      previous = surface!;
      const body = { x, y: surface!, z: 128 };
      expect(airports.constrain(body, x - 5, 128, 1, surface!, 2)).toBe(false);
    }
    expect(previous).toBeCloseTo(site.elevation + .3);
  });

  it.each([8, 16, 64] as const)('cuts only the two access ramps into the %i-cell terrain', cells => {
    const generator = new TerrainGenerator('STARTING-AIRPORT');
    for (const [cx, open, covered] of [[2, 670, 762], [13, 3490, 3392]]) {
      const data = generator.generate(cx, 0, cells);
      const mesh = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(data.positions, 3)));
      mesh.geometry.setIndex(new BufferAttribute(data.indices!, 1));
      const hits = (x: number, z: number) => new Raycaster(new Vector3(x - cx * 256, site.elevation + 200, z), new Vector3(0, -1, 0)).intersectObject(mesh);
      expect(hits(open, 128)).toHaveLength(0);
      expect(hits(open, 144).length).toBeGreaterThan(0);
      expect(hits(covered, 128).length).toBeGreaterThan(0);
      mesh.geometry.dispose();
    }
  });

  it('encloses the airport link with a solid roof and walls without blocking the land above', () => {
    const approach = createAirportAccess(site.elevation, new MeshStandardMaterial());
    approach.updateMatrixWorld(true);
    const x = 2000, floor = airportPavementHeight(site, x, 128)!;
    const eye = new Vector3(x - site.worldX, floor + 1.6, 128 - site.worldZ);
    const ray = (dy: number, dz: number) => new Raycaster(eye, new Vector3(0, dy, dz)).intersectObject(approach)[0]?.distance;
    expect(ray(-1, 0)).toBeCloseTo(1.6, 1);
    expect(ray(1, 0)).toBeGreaterThan(5);
    expect(ray(1, 0)).toBeLessThan(8);
    expect(ray(0, 1)).toBeCloseTo(10);
    const body = { x, z: 144 };
    expect(airports.constrain(body, x, 128, 1, floor, 2)).toBe(true);
    expect(body.z).toBeCloseTo(137);
    expect(airports.constrain({ x, z: 144 }, x, 128, 1, site.elevation, 2)).toBe(false);
  });

  it.each([1, 2, 3])('keeps the airport expressway at %i lanes each way through the tunnel', roadLanes => {
    const options = { ...DEFAULT_OPTIONS, roadType: 'highway' as const, roadWidth: roadLanes * 3 + 3, roadLanes };
    const h = new HeightFunction('AIRPORT-HIGHWAY', options.terrain, options.roadType, options);
    const world = new AirportWorld(new Scene(), h, () => 0);
    const x = 2004, edge = options.roadWidth + 4.4, floor = world.surface(x, 132)!;
    expect(world.underpass(x, 128 + edge - .1)?.floor).toBeCloseTo(floor);
    expect(world.underpass(x, 128 + edge + .1)).toBeUndefined();
    expect(world.constrain({ x, z: 127 }, x, 133, 1, floor, 2)).toBe(true);
    expect(world.constrain({ x, z: 133 }, x - 4, 133, 1, floor, 2)).toBe(false);
    world.dispose();
  });

  it('marks two lanes in each direction without a second ground road beneath the bridge', () => {
    const asphalt = new MeshStandardMaterial();
    const approach = createAirportAccess(site.elevation, asphalt);
    approach.updateMatrixWorld(true);
    expect(airportPavementHeight(site, 192, 128)).toBeUndefined();
    for (const offset of [-9.4, -4.7, -.18, 0, .18, 4.7, 9.4]) {
      const x = 2004, z = 128 + offset;
      const pavement = airportPavementHeight(site, x, z)!;
      const ray = new Raycaster(new Vector3(x - site.worldX, pavement + 2, z - site.worldZ), new Vector3(0, -1, 0));
      const hits = ray.intersectObject(approach);
      expect(hits.find(hit => Math.abs(hit.point.y - pavement) < .001)?.object).toHaveProperty('material', asphalt);
      expect(hits[0].point.y - pavement).toBeCloseTo(offset ? .015 : 0, 3);
    }
  });

  it('fades rain and snow at both airport portals without splitting the lit asphalt batch', () => {
    const material = createPavementMaterial(new Vector2());
    const approach = createAirportAccess(site.elevation, material);
    approach.updateMatrixWorld(true);
    const batches = approach.children.filter(mesh => mesh instanceof Mesh && mesh.material === material) as Mesh[];
    expect(batches).toHaveLength(1);
    const mesh = batches[0], exposure = mesh.geometry.getAttribute('seasonExposure');
    expect(exposure?.count).toBe(mesh.geometry.getAttribute('position').count);
    for (const [x, expected] of [[624, 1], [752, 1], [756, .5], [760, 0], [2000, 0], [3448, 0], [3452, .5], [3456, 1], [3600, 1]]) {
      const eye = new Vector3(x - site.worldX, site.elevation + 2, 128 - site.worldZ);
      const { face, barycoord } = new Raycaster(eye, new Vector3(0, -1, 0)).intersectObject(mesh)[0];
      const values = new Vector3(exposure.getX(face!.a), exposure.getX(face!.b), exposure.getX(face!.c));
      expect(values.dot(barycoord!)).toBeCloseTo(expected);
    }
    seasonMaterial(material, new SeasonState('alpine'), 'pavement');
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(shader, null!);
    expect(shader.uniforms.tunnelStrip).toBeDefined();
    expect(shader.vertexShader).toContain('vSeasonExposure = seasonExposure');
    expect(shader.fragmentShader).toContain('surfaceWet *= vSeasonExposure');
    expect(shader.fragmentShader).toContain('seasonalSnow *= vSeasonExposure');
    for (const child of approach.children) if (child instanceof Mesh) { child.geometry.dispose(); child.material.dispose(); }
  });

  it('spawns outside buildings on visible pavement and blocks swept building crossings', () => {
    const spawn = airportSpawn(site);
    expect(airportPavementHeight(site, spawn.x, spawn.z)).toBeCloseTo(spawn.y);
    expect(airports.constrain({ ...spawn }, spawn.x, spawn.z, .42, spawn.y, 1.75)).toBe(false);
    const wall = site.buildings.find((building: { kind: string }) => building.kind === 'terminal')!;
    const x = site.worldX + wall.x, z = site.worldZ + wall.z;
    const body = { x: x + wall.width, y: site.elevation + .34, z };
    expect(airports.constrain(body, x - wall.width, z, .42, body.y, 1.75)).toBe(true);
    expect(body.x).toBeLessThan(x - wall.width / 2);
    const over = { x: x + wall.width, y: site.elevation + wall.height + 1, z };
    expect(airports.constrain(over, x - wall.width, z, .42, over.y, 1.75)).toBe(false);
  });

  it('lets all twelve aircraft board the apron without spawning in a building', () => {
    for (const aircraft of AIRCRAFT) {
      const flight = createAircraftFlight(aircraft.id, false, { airport: site, departure: 'apron' });
      expect(flight.x).toBe(-265);
      expect(flight.z).toBe(-295);
      expect(flight.heading).toBeCloseTo(Math.PI / 2);
      expect(flight.y).toBeCloseTo(site.elevation + .34 + aircraft.gearHeight);
      expect(flight.systems.parkingBrake).toBe(true);
      flight.status = 'running';
      for (let i = 0; i < 120; i++) updateAircraftFlight(flight, {}, 1 / 60);
      expect(flight.status).toBe('running');
      expect(flight.speed).toBeLessThan(.01);
    }
  });

  it('joins the starting road at its configured absolute elevation', () => {
    for (const elevationDirection of ['up', 'down', 'random'] as const) {
      const options = { ...DEFAULT_OPTIONS, elevationMode: 'fixed' as const, elevationDirection, altitudeMin: 600, altitudeMax: 1800 };
      const terrain = new HeightFunction('AIRPORT-ALTITUDE', 'alpine', 'mountain', options);
      const road = new RoadGenerator('AIRPORT-ALTITUDE', terrain, options);
      const airport = new AirportWorld(new Scene(), terrain, (x, z) => terrain.sample(x, z));
      expect(airport.surface(560, 128)).toBeCloseTo(road.start.position.y - .7);
      airport.dispose();
    }
  });

  it('turns at taxi speeds and can leave the apron without clipping a jetway', () => {
    for (const id of ['a380', 'su30', 't6']) {
      const flight = createAircraftFlight(id, false, { airport: site, departure: 'apron' });
      flight.status = 'running'; flight.systems.parkingBrake = false;
      Object.assign(flight, { speed: 5, throttle: .2, engineOutput: .2 });
      for (let i = 0; i < 120; i++) updateAircraftFlight(flight, { yaw: -.65 }, 1 / 60);
      expect(flight.status).toBe('running');
      expect(Math.PI / 2 - flight.heading).toBeGreaterThan(.12);
      expect(flight.x).toBeGreaterThan(-260);
    }
  });

  it('keeps pavement height queries bounded and honors ceilings', () => {
    expect(airports.surface(site.worldX, site.worldZ + site.runway.center)).toBeCloseTo(site.elevation + .45);
    expect(airports.surface(site.worldX, site.worldZ + site.runway.center, site.elevation)).toBeUndefined();
    expect(airports.surface(1e8, 1e8)).toBeUndefined();
  });
});

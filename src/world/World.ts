import { Group, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { HeightFunction } from '../terrain/HeightFunction';
import { startingCrater } from '../terrain/Volcanoes';
import { TerrainWorkers } from '../terrain/TerrainWorkers';
import { ChunkManager } from './ChunkManager';
import { CHUNK_SIZE, FAST_FLIGHT_SPEED } from './ChunkPlanner';
import { FloatingOrigin } from './FloatingOrigin';
import { RoadSpine } from '../road/RoadSpine';
import { airportInterchange } from '../aviation/AirportInterchange';
import { RoadNetwork } from '../road/RoadNetwork';
import { RoadDebug } from '../road/RoadDebug';
import type { RoadSample } from '../road/RoadSegment';
import { RoadMesh } from '../road/RoadMesh';
import { RoadCorridor } from '../road/RoadCorridor';
import { BridgeDetector, type BridgeSpan } from '../bridge/BridgeDetector';
import { BridgeMesh } from '../bridge/BridgeMesh';
import { BiomeSystem, type BiomeSample } from '../biome/BiomeSystem';
import { surfaceGravity, DEFAULT_OPTIONS, type WorldOptions } from './WorldOptions';
import { roadProfile } from '../road/RoadProfile';
import { RoadIndex } from '../road/RoadIndex';
import { roadFrame } from '../road/RoadFrame';
import { TunnelDetector, openTunnelAccess, type TunnelSpan } from '../tunnel/TunnelDetector';
import { TunnelMesh } from '../tunnel/TunnelMesh';
import { RoadFurniture } from '../road/RoadFurniture';
import { RoadsideScenery } from '../road/RoadsideScenery';
import { ServicePlanner, type ServiceArea } from '../service/ServicePlanner';
import { SERVICE_SEARCH_RADIUS, serviceTarget } from '../service/ServiceSchedule';
import { ServiceMesh } from '../service/ServiceMesh';
import { padPoint, crossoverShelter } from '../service/ServiceTerrain';
import { ParkedVehicles } from '../service/ParkedVehicles';
import { RoadSigns } from '../road/RoadSigns';
import type { Crossing } from '../road/Crossings';
import { CrossingPlanner } from '../road/CrossingPlanner';
import { CrossingMesh } from '../road/CrossingMesh';
import { SeasonState, type Season } from '../season/SeasonState';
import { seasonMaterial } from '../season/SeasonMaterial';
import { INTERCHANGE_EXTENT, crossroadsEnabled, junctionInterval, junctionLead, junctionsEnabled, junctionTail } from '../road/JunctionSchedule';
import { TrafficSignals } from '../traffic/TrafficSignals';
import { SignalMesh } from '../road/SignalMesh';
import { crossroadSite } from '../road/CrossroadSite';
import { JunctionMesh } from '../road/JunctionMesh';
import { underInterchange, type HighwayInterchange } from '../road/HighwayInterchange';
import { InterchangeMesh } from '../road/InterchangeMesh';
import { TrafficSystem } from '../traffic/TrafficSystem';
import { TrafficVehicles } from '../traffic/TrafficVehicles';
import { ModelLoadQueue } from '../render/ModelLoadQueue';
import { Garage } from '../garage/Garage';
import { GarageLights, GarageMesh } from '../garage/GarageMesh';
import { placeRoadGarage } from '../garage/GarageAccess';
import { PavementTextures } from '../road/PavementTextures';
import { CollisionEffects } from '../vehicle/CollisionEffects';
import { roadRenderWindows } from '../road/RoadRenderWindow';
import { AirportWorld } from '../aviation/AirportWorld';
import { inHall } from '../aviation/terminal-hall.js';
import { railLocal } from '../metro/RailFrame';
import { airportTunnelChunks } from '../metro/AirportRailTunnel';
import { MetroWorld } from '../metro/MetroWorld';
import { DEFAULT_METRO_SETTINGS, serviceLayout, type MetroSettings } from '../metro/MetroConfig';
import { RailDistricts } from './RailDistricts';
import { stationRoads } from './StationRoads';

export interface GroundSample {
  height: number;
  normalY: number;
  water: boolean;
  biome: BiomeSample;
}

export class World {
  detailLevel = 1;
  garageCache = 4;
  detailDistance = 1;
  readonly pavementTextures = new PavementTextures();
  readonly season: SeasonState;
  readonly origin = new FloatingOrigin();
  readonly chunks: ChunkManager;
  readonly height: HeightFunction;
  readonly airports: AirportWorld;
  readonly metro: MetroWorld;
  readonly network: RoadNetwork;
  get road(): RoadSpine { return this.network.active.road; }
  readonly roadDebug: RoadDebug;
  readonly roadMesh: RoadMesh;
  readonly bridgeMesh: BridgeMesh;
  readonly tunnelMesh: TunnelMesh;
  readonly furniture: RoadFurniture;
  readonly roadside: RoadsideScenery;
  readonly serviceMesh: ServiceMesh;
  readonly parkedVehicles: ParkedVehicles;
  readonly traffic: TrafficSystem;
  readonly signals: TrafficSignals;
  readonly signalMesh: SignalMesh;
  readonly trafficVehicles: TrafficVehicles;
  readonly collisionEffects: CollisionEffects;
  readonly modelLoads = new ModelLoadQueue();
  readonly garage: Garage;
  readonly garageMesh: GarageMesh;
  private readonly garageLights: GarageLights;
  private readonly serviceGarages = new Map<Garage, GarageMesh>();
  garages: readonly Garage[];
  readonly signs: RoadSigns;
  readonly crossingMesh: CrossingMesh;
  readonly junctionMesh: JunctionMesh;
  readonly interchangeMesh: InterchangeMesh;
  interchanges: readonly HighwayInterchange[] = [];
  crossings: Crossing[] = [];
  private readonly crossingPlanner: CrossingPlanner;
  services: readonly ServiceArea[] = [];
  connections: readonly ServiceArea[] = [];
  serviceView: { heading: number; pitch: number } | undefined;
  passes: readonly RoadSample[] = [];
  tunnels: readonly TunnelSpan[] = [];
  shelter = 0;
  underOverpass = false;
  get weatherShelter(): number { return this.underOverpass ? 1 : this.shelter; }
  tunnelCover = 0;
  bridges: readonly BridgeSpan[] = [];
  private readonly extraRoads = new Map<string, RoadMesh>();
  private renderRoutes: { id: string; source: Pick<RoadSpine, 'version' | 'samples' | 'segments'>; services: readonly ServiceArea[]; tunnels: readonly TunnelSpan[] }[] = [];
  private renderBridges: BridgeSpan[] = [];
  private renderTunnels: TunnelSpan[] = [];
  private renderServices: ServiceArea[] = [];
  private renderSamples: RoadSample[] = [];
  private scout: { road: RoadSpine; kind: 'service' | 'pass' | 'junction' | 'landmark'; id: number; progress: number; limit?: number } | undefined;
  junctionStatus = '';
  viewStatus = '';
  private readonly biomes: BiomeSystem;
  roadSample: RoadSample | undefined;
  roadReady = false;
  private readonly forward = new Vector3();
  private corridor = new RoadCorridor([]);
  private readonly basicTerrain = new RoadCorridor([]);
  private readonly groundScenery = new Group();
  private readonly railDistricts: RailDistricts;
  private corridorVersion = -1;
  private networkVersion = -1;
  private renderX = Infinity;
  private renderZ = Infinity;
  private garageEntrance?: ServiceArea;
  private airportLinks: ServiceArea[] = [];
  private garagePlacementVersion = -1;

  constructor(scene: Scene, readonly seed: string, readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS, metro: MetroSettings = DEFAULT_METRO_SETTINGS) {
    this.groundScenery.name = 'ground-scenery';
    scene.add(this.groundScenery);
    const layout = serviceLayout(metro);
    this.height = new HeightFunction(seed, options.terrain, options.roadType, options, layout);
    const water = this.height.water;
    this.airports = new AirportWorld(scene, this.height, (x, z) => this.flightSurface(x, z), this.pavementTextures, water && {
      isWater: (x, z) => water.distance(x, z, this.corridor) < 0,
      roofHeight: (x, z, hx, hz) => this.chunks.waterfront.roofHeight(x, z, hx, hz),
    });
    this.season = new SeasonState(options.terrain);
    this.biomes = new BiomeSystem(seed, options.terrain, options.regionSize);
    this.metro = new MetroWorld(scene, this.airports.sites[0].elevation, this.height.metroLine,
      metro.consist, metro.model, metro.kind, metro.freight, metro.controls, metro.npcTraffic, metro.tuning, metro.traffic,
      { biomes: this.biomes, season: this.season, density: options.vegetationDensity });
    this.railDistricts = new RailDistricts(this.groundScenery, seed, this.metro.line, this.height.airports);
    this.garage = new Garage(seed, { x: 640, y: this.height.sample(640, 384), z: 384 });
    this.garages = [this.garage];
    this.garageMesh = new GarageMesh(this.groundScenery, this.garage);
    this.garageLights = new GarageLights(this.groundScenery);
    this.crossingPlanner = new CrossingPlanner(seed, this.height);
    this.chunks = new ChunkManager(scene, seed, new TerrainWorkers(options, layout), airportTunnelChunks(this.metro.line), (cx, cz) => {
      const { x, z } = railLocal((cx + .5) * CHUNK_SIZE, (cz + .5) * CHUNK_SIZE);
      return x > this.metro.line.airportClimbEnd && this.metro.line.overlapsTracks(x, z, CHUNK_SIZE / 2, CHUNK_SIZE / 2);
    });
    const road = new RoadSpine(this.height.mainRoad);
    this.network = new RoadNetwork(seed, this.height, options, road);
    this.roadDebug = new RoadDebug(this.groundScenery);
    this.roadMesh = new RoadMesh(this.groundScenery, options, undefined, this.pavementTextures);
    this.bridgeMesh = new BridgeMesh(this.groundScenery, options);
    this.tunnelMesh = new TunnelMesh(this.groundScenery, seed, options);
    this.furniture = new RoadFurniture(this.groundScenery, seed, options);
    this.roadside = new RoadsideScenery(this.groundScenery, seed, options, this.chunks);
    this.serviceMesh = new ServiceMesh(this.groundScenery, options, this.height, this.pavementTextures);
    this.parkedVehicles = new ParkedVehicles(this.groundScenery, seed, surfaceGravity(options.terrain), this.modelLoads);
    this.traffic = new TrafficSystem(seed, options);
    this.signals = new TrafficSignals(options); this.traffic.signals = this.signals;
    this.signalMesh = new SignalMesh(this.groundScenery);
    this.trafficVehicles = new TrafficVehicles(this.groundScenery, this.traffic, this.modelLoads);
    this.collisionEffects = new CollisionEffects(this.groundScenery);
    this.signs = new RoadSigns(this.groundScenery, options);
    this.crossingMesh = new CrossingMesh(this.groundScenery, seed, options);
    this.junctionMesh = new JunctionMesh(this.groundScenery, options);
    this.interchangeMesh = new InterchangeMesh(this.groundScenery, this.pavementTextures);
    this.traffic.covered = ({ x, y, z }) => underInterchange(this.interchanges, x, y, z);
    this.traffic.surfaceGrip = (height, sheltered) => this.season.grip(height, sheltered);
    this.chunks.setSeason(this.season);
    this.roadMesh.setSeason(this.season);
    seasonMaterial(this.airports.accessMaterial, this.season, 'pavement');
    for (const mesh of [this.tunnelMesh.cover, this.crossingMesh.tunnels.cover]) seasonMaterial(mesh.material, this.season, 'terrain');
    for (const mesh of [this.tunnelMesh.portals, this.crossingMesh.tunnels.portals, this.crossingMesh.parts,
      this.bridgeMesh.piers, this.bridgeMesh.details, this.bridgeMesh.railings, this.furniture.rails, this.furniture.poles,
      this.interchangeMesh.decks, this.interchangeMesh.rails,
      this.serviceMesh.structures, this.serviceMesh.railings, this.serviceMesh.buildings, this.serviceMesh.treeTrunks,
      this.serviceMesh.roofs, this.junctionMesh.parts, this.roadside.hardware, this.roadside.trunks, this.roadside.screens]) seasonMaterial(mesh.material, this.season, 'structure');
    for (const mesh of [this.serviceMesh.pavement, this.interchangeMesh.pavement, this.serviceMesh.markings,
      this.interchangeMesh.markings, this.junctionMesh.markings]) seasonMaterial(mesh.material, this.season, 'pavement');
    seasonMaterial(this.serviceMesh.landscaping.material, this.season, 'foliage');
    seasonMaterial(this.roadside.foliage.material, this.season, 'foliage');
    for (const details of [this.bridgeMesh.jointDetails, this.bridgeMesh.drainDetails, this.serviceMesh.chargerDetails, this.serviceMesh.picnicDetails])
      seasonMaterial(details.mesh.material, this.season, 'structure');
  }

  setSeason(kind: Season): void { this.season.set(kind); this.chunks.vegetation.setSeason(this.season); }

  resetCamera(camera: PerspectiveCamera): void {
    this.traffic.clear();
    this.network.reset();
    this.scout = undefined; this.serviceView = undefined;
    this.viewStatus = this.junctionStatus = '';
    this.roadReady = false;
    this.origin.reset();
    this.chunks.setOrigin(0, 0);
    const { terrain, water, mountainDensity, waterCoverage } = this.options;
    if (terrain === 'volcanic') {
      const { x, z } = startingCrater(this.height.noise, mountainDensity);
      const rim = Math.max(this.height.sample(x + 135, z), this.height.sample(x, z + 135));
      camera.position.set(x + 585, Math.max(rim + 520, this.height.sample(x + 585, z - 325) + 360), z - 325);
      camera.lookAt(x, rim - 70, z);
      return;
    }
    const height = this.height.sample(128, 128);
    const view = (west: number, down: number, altitude = 450) => {
      camera.position.set(128, height + altitude, 128);
      camera.rotation.set(-down, west, 0, 'YXZ');
    };
    switch (terrain) {
      case 'alpine': return this.options.routeStyle >= 3 ? view(.52, .53) : view(0, .25);
      case 'moon': return view(1.34, .74);
      case 'mars': return view(.62, .83);
      case 'ocean': return view(waterCoverage === 100 ? .14 : .62, .68);
      case 'glacial': return view(.57, .56, 630);
      case 'karst': case 'badlands': case 'desert': return view(1.07, .42);
      case 'terraces': return view(.85, .5, 365);
      case 'mixed': return view(.74, .57);
      case 'autumn': case 'forest': return view(.48, .55, 310);
      default: return water === 'lakes' ? view(.61, .68) : view(.52, .53);
    }
  }

  private updateGarageLights(viewer: { x: number; y: number; z: number }): void {
    const garage = this.garages.find(g => g.floor(viewer.x, viewer.y, viewer.z) !== undefined);
    const mesh = garage && (garage === this.garage ? this.garageMesh : this.serviceGarages.get(garage));
    this.garageLights.update(this.origin, viewer, mesh);
  }

  private updateTerrain(viewer: { x: number; y: number; z: number }, position: { x: number; z: number }, corridor: RoadCorridor | null) {
    this.chunks.update(position.x, position.z, this.forward, corridor);
    this.metro.update(this.origin, viewer, this.chunks.vegetation.enabled, this.chunks);
  }

  update(camera: PerspectiveCamera, explore = true, travelHeading?: number, travelPosition?: { x: number; y: number; z: number }, streamOnly = false, flightSpeed?: number, highAltitude = false): void {
    const rebased = this.origin.rebase(camera.position);
    if (rebased) this.chunks.setOrigin(this.origin.x, this.origin.z);
    const viewer = { x: camera.position.x + this.origin.x, y: camera.position.y, z: camera.position.z + this.origin.z };
    this.airports.update(this.origin, this.detailDistance, viewer);
    this.season.setOrigin(this.origin.x, this.origin.z);
    camera.getWorldDirection(this.forward);
    if (travelHeading !== undefined) this.forward.set(Math.sin(travelHeading), 0, -Math.cos(travelHeading));
    const { x, z } = viewer;
    const position = travelPosition ?? viewer;
    const enteringGround = !highAltitude && !this.groundScenery.visible;
    this.groundScenery.visible = !highAltitude;
    if (highAltitude || streamOnly && !rebased && !enteringGround) {
      this.underOverpass = !highAltitude && underInterchange(this.interchanges, x, viewer.y, z);
      if (highAltitude) this.shelter = this.tunnelCover = 0;
      this.updateTerrain(viewer, position, highAltitude || !this.roadReady ? this.basicTerrain : this.corridor);
      if (!highAltitude) {
        this.roadside.syncTerrain();
        this.updateGarageLights(viewer);
      }
      return;
    }
    const fastFlight = (flightSpeed ?? 0) >= FAST_FLIGHT_SPEED;
    this.roadReady = this.network.update(position.x, position.z, travelPosition?.y, Math.max(4000, (this.chunks.viewRadius + 2) * 256 + 1600));
    if (this.roadReady && !this.airportLinks.length) this.airportLinks = airportInterchange(this.network.routes, this.options);
    if (this.roadReady && !this.garageEntrance && this.garagePlacementVersion !== this.network.version) {
      this.garagePlacementVersion = this.network.version;
      for (const route of this.network.routes.filter(route => (route.id === 'root' || route.id === 'back') && route.ready)) {
        const crossings = this.crossingPlanner.plan([route.road.samples], RoadCorridor.fromSamples(route.road.samples, route.bridges, this.options, route.tunnels));
        this.garageEntrance = placeRoadGarage(this.garage, route.road.samples, this.height, roadProfile(this.options).outerHalfWidth,
          [...route.services, ...this.airportLinks], crossings.flatMap(site => site.samples.map(p => p.position)), this.options.oneWay);
        if (this.garageEntrance) break;
      }
      if (this.garageEntrance) this.networkVersion = -1;
    }
    const routeRefreshDistance = fastFlight ? Math.max(384, (flightSpeed ?? 0) * .9) : 128;
    const roadChanged = this.networkVersion !== this.network.version;
    if (this.roadReady && ((!fastFlight && roadChanged) || Math.hypot(position.x - this.renderX, position.z - this.renderZ) > routeRefreshDistance)) {
      const entrance = this.garageEntrance;
      for (const link of this.airportLinks) {
        const route = this.network.routes.find(r => r.id === (link.sample.routeId ?? 'root'))!;
        if (route.road.samples[0]?.distance === 0) route.tunnels = openTunnelAccess(route.tunnels, [link]);
      }
      if (entrance?.accessWindows) {
        const route = this.network.routes.find(r => r.id === (entrance.sample.routeId ?? 'root'));
        if (route) route.tunnels = openTunnelAccess(route.tunnels, entrance.accessWindows);
      }
      this.services = this.network.active.services;
      this.bridges = this.network.active.bridges;
      this.tunnels = this.network.active.tunnels;
      const passes: RoadSample[] = [], samples = this.road.samples;
      if (this.options.terrain === 'alpine' && this.network.active.id === 'root') {
        const axis = (sample: RoadSample) => this.road.coordinate(sample.position.x, sample.position.z);
        const first = this.height.ranges.sample(axis(samples[0])).id, last = this.height.ranges.sample(axis(samples.at(-1)!)).id;
        for (let id = first; id <= last; id++) {
          const z = this.height.ranges.passZ(id);
          if (axis(samples[0]) < z + 600 || axis(samples.at(-1)!) > z - 600) continue;
          const pass = this.openPass(this.road, z, this.tunnels);
          if (pass) passes.push(pass);
        }
      }
      this.passes = passes;
      this.networkVersion = this.network.version; this.corridorVersion++;
      this.renderX = position.x; this.renderZ = position.z;
      this.prepareRoutes(position.x, position.z);
    }
    this.updateTerrain(viewer, position, this.roadReady || flightSpeed !== undefined ? this.corridor : null);
    this.railDistricts.update(x, z, this.origin, this.corridor, (px, pz) =>
      this.height.water && this.height.water.distance(px, pz, this.corridor) < 6 ? NaN : this.terrainHeight(px, pz), this.roadReady && !this.season.extraterrestrial);
    this.roadSample = this.road.nearest(position.x, position.z);
    const range = this.chunks.viewRadius * CHUNK_SIZE + 1500;
    const nearActive = !!this.roadSample && Math.hypot(this.roadSample.position.x - x, this.roadSample.position.z - z) < range;
    let nearRoute = nearActive;
    this.roadDebug.update({ version: this.corridorVersion, segments: this.road.segments, samples: this.road.samples }, this.origin.x, this.origin.z, nearRoute);
    for (const [i, route] of this.renderRoutes.entries()) {
      let mesh = i === 0 ? this.roadMesh : this.extraRoads.get(route.id);
      if (!mesh) { mesh = new RoadMesh(this.groundScenery, this.options, 64, this.pavementTextures); mesh.setSeason(this.season); this.extraRoads.set(route.id, mesh); }
      const visible = nearActive || i > 0 && route.source.segments.some(({ start }) => Math.hypot(start.position.x - x, start.position.z - z) < range);
      nearRoute ||= visible;
      mesh.update(route.source, this.origin.x, this.origin.z, visible, route.services, route.tunnels, position, this.interchanges);
    }
    this.bridgeMesh.update(this.renderBridges, this.corridor, this.height, this.corridorVersion, this.origin.x, this.origin.z, nearRoute, this.renderServices);
    this.crossingMesh.update(this.crossings, this.corridor, this.height, this.origin.x, this.origin.z, nearRoute);
    this.tunnelMesh.update(this.renderTunnels, this.corridor, this.height, this.corridorVersion, this.origin.x, this.origin.z, nearRoute);
    this.furniture.update(this.renderSamples, this.renderTunnels, this.renderBridges, this.corridorVersion, this.origin.x, this.origin.z, nearRoute, this.renderServices, position);
    this.signs.update(this.renderSamples, this.renderTunnels, this.renderServices, this.corridorVersion, this.origin.x, this.origin.z, this.passes,
      this.network.junctions, this.renderBridges);
    this.roadside.update(this.renderSamples, this.renderBridges, this.renderTunnels, this.renderServices, this.corridor, this.height,
      this.corridorVersion, this.origin.x, this.origin.z, nearRoute, this.chunks.vegetation.enabled && !this.season.extraterrestrial, this.signs.destinations);
    this.serviceMesh.update(this.renderServices, this.corridorVersion, this.origin.x, this.origin.z, this.chunks.vegetation.enabled && !this.season.extraterrestrial, this.corridor);
    this.parkedVehicles.update(this.renderServices, this.origin, camera.position, this.garage, [...this.serviceGarages.keys()]);
    this.garageMesh.cacheLimit = this.garageCache; this.garageMesh.update(this.origin, camera.position);
    for (const mesh of this.serviceGarages.values()) { mesh.cacheLimit = this.garageCache; mesh.update(this.origin, camera.position); }
    this.updateGarageLights(viewer);
    this.junctionMesh.update(this.network.junctions, this.network.routes, this.corridorVersion, this.origin.x, this.origin.z);
    this.signals.sync(this.network.junctions); this.signalMesh.update(this.signals, this.origin);
    this.interchangeMesh.update(this.interchanges, this.origin, this.corridor, this.height, this.detailLevel);
    for (const details of [this.bridgeMesh.jointDetails, this.bridgeMesh.drainDetails, this.tunnelMesh.cabinetDetails,
      this.crossingMesh.tunnels.cabinetDetails, this.serviceMesh.chargerDetails, this.serviceMesh.picnicDetails])
      details.update({ x, y: camera.position.y, z }, this.origin.x, this.origin.z, this.detailLevel, nearRoute, this.detailDistance);
    this.tunnelCover = this.tunnelShelter(x, camera.position.y, z);
    this.shelter = this.tunnelCover || this.buildingShelter(x, camera.position.y, z);
    this.underOverpass = underInterchange(this.interchanges, x, viewer.y, z);
    if (explore && this.scout) this.advanceServiceView(camera);
  }

  get searching(): boolean { return !!this.scout; }

  get nextJunction() {
    return this.network.junctions.filter(j => j.route === this.network.active.id && (j.interchange ? j.distance + INTERCHANGE_EXTENT : j.ramps.at(-1)!.sample.distance) > (this.roadSample?.distance ?? 0) - 200).sort((a, b) => a.distance - b.distance)[0];
  }

  inspectJunction(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    if (!this.roadReady || this.scout || !junctionsEnabled(this.options)) return undefined;
    this.viewStatus = this.junctionStatus = '';
    const junction = this.nextJunction;
    if (!junction) {
      const id = Math.max(1, Math.ceil(((this.roadSample?.distance ?? 0) + 200) / junctionInterval(this.options)));
      this.scout = { road: this.road.fork(), kind: 'junction', id, progress: 0,
        limit: id + (crossroadsEnabled(this.options) ? Math.max(3, Math.ceil(100000 / junctionInterval(this.options))) : 10) };
      return undefined;
    }
    if (junction.interchange) {
      const p = junction.sample.position, heading = junction.sample.heading + Math.PI / 4;
      const range = 400 + this.options.rampRadius;
      const x = p.x - Math.sin(heading) * range, z = p.z + Math.cos(heading) * range;
      const y = Math.max(p.y + range / 1.4, this.height.sample(x, z) + 120);
      camera.position.set(x - this.origin.x, y, z - this.origin.z);
      return { heading, pitch: -Math.atan2(y - p.y, range) };
    }
    const segment = this.road.segments.find(s => s.start.distance <= junction.distance - 100 && s.end.distance >= junction.distance - 100);
    if (!segment) return undefined;
    const sample = segment.atDistance(junction.distance - 100);
    this.placeOnRoad(camera, sample, 6);
    return { heading: sample.heading, pitch: -0.04 };
  }

  private prepareRoutes(x: number, z: number): void {
    const windows = roadRenderWindows(this.network.routes, this.network.active, x, z);
    this.renderRoutes = []; this.renderSamples = []; this.renderBridges = []; this.renderTunnels = []; this.renderServices = [];
    const corridors: RoadCorridor[] = [];
    for (const { route, segments } of windows) {
      const min = segments[0].start.distance, max = segments.at(-1)!.end.distance;
      const samples = route.road.samples.filter(p => p.distance >= min - 1e-6 && p.distance <= max + 1e-6);
      const bridges = route.bridges.flatMap(span => {
        const points = span.samples.filter(p => p.distance >= min && p.distance <= max);
        return points.length < 2 ? [] : [{ ...span, start: points[0], end: points.at(-1)!, samples: points,
          openStart: span.openStart || span.start.distance < min, openEnd: span.openEnd || span.end.distance > max }];
      });
      const tunnels = route.tunnels.flatMap(span => {
        const points = span.samples.filter(p => p.distance >= min && p.distance <= max);
        return points.length < 2 ? [] : [{ ...span, start: points[0], end: points.at(-1)!, samples: points,
          openStart: span.openStart || span.start.distance < min, openEnd: span.openEnd || span.end.distance > max }];
      });
      const entrance = this.garageEntrance && (this.garageEntrance.sample.routeId ?? 'root') === route.id ? [this.garageEntrance] : [];
      const services = [...route.services, ...entrance].filter(site => Math.min(site.start, site.sample.distance - (site.mergeEnd ?? 0)) >= min && Math.max(site.end, site.sample.distance + (site.mergeEnd ?? 0)) <= max);
      this.renderRoutes.push({ id: route.id, source: { version: this.corridorVersion, samples, segments }, services, tunnels });
      this.renderSamples.push(...samples); this.renderBridges.push(...bridges); this.renderTunnels.push(...tunnels); this.renderServices.push(...services);
      corridors.push(RoadCorridor.fromSamples(samples, bridges, this.options, tunnels, services.map(site => site.ground)));
    }
    const garages = this.renderServices.flatMap(site => site.garages ?? []);
    for (const [garage, mesh] of this.serviceGarages) if (!garages.includes(garage)) { mesh.dispose(); this.serviceGarages.delete(garage); }
    for (const garage of garages) if (!this.serviceGarages.has(garage)) this.serviceGarages.set(garage, new GarageMesh(this.groundScenery, garage));
    this.garages = [this.garage, ...garages];
    this.interchanges = this.network.junctions.flatMap(j => j.interchange ? [j.interchange] : []);
    const interchanges = this.interchanges.map(({ center, ground }) => ({ id: -1, sample: center,
      start: center.distance - INTERCHANGE_EXTENT, end: center.distance + INTERCHANGE_EXTENT, ground }));
    const garageAccess = this.garages.map(garage => garage === this.garage && this.garageEntrance ? this.garageEntrance
      : { id: -3, sample: this.road.samples[0], start: -Infinity, end: -Infinity, ground: garage.ground });
    const protection = this.network.junctions.filter(j => j.protection).map(j => ({ id: -4, sample: j.sample, start: j.distance - 24,
      end: j.ramps.at(-1)!.sample.distance + 304, ground: j.protection! }));
    const airport = this.airportLinks.filter(link => this.renderRoutes.some(route =>
      route.id === (link.sample.routeId ?? 'root') && route.source.samples[0]?.distance === 0));
    this.connections = [...interchanges, ...protection, ...garageAccess, ...airport];
    const grounds = [...this.renderServices.filter(site => site !== this.garageEntrance).map(site => site.ground), ...this.connections.map(site => site.ground)];
    this.renderServices.push(...garageAccess.filter(site => !this.renderServices.includes(site)));
    this.corridor = new RoadCorridor(corridors.flatMap(corridor => corridor.edges), this.options, grounds);
    const approaches = stationRoads(this.height, this.renderSamples, this.renderTunnels, this.corridor, z);
    this.connections = [...this.connections, ...approaches];
    this.renderServices.push(...airport, ...approaches);
    for (const route of this.renderRoutes) {
      route.services = [...route.services, ...airport.concat(approaches).filter(site => (site.sample.routeId ?? 'root') === route.id)];
    }
    const stationAccess = new RoadIndex(approaches.flatMap(road => road.ground.access));
    this.crossings = this.crossingPlanner.plan(this.renderRoutes.map(route => route.source.samples), this.corridor)
      .filter(site => site.samples.every(({ position }) => !stationAccess.nearest(position.x, position.z, 14)))
      .sort((a, b) => Math.hypot(a.anchor.position.x - x, a.anchor.position.z - z) - Math.hypot(b.anchor.position.x - x, b.anchor.position.z - z))
      .filter((site, i, all) => all.slice(0, i).every(other => Math.hypot(site.anchor.position.x - other.anchor.position.x, site.anchor.position.z - other.anchor.position.z) > 2000)).slice(0, 3);
    this.corridor = new RoadCorridor([...this.corridor.edges, ...this.crossings.flatMap(site => site.edges)], this.options,
      [...grounds, ...approaches.map(site => site.ground)],
      (point, radius) => this.metro.line.crossesBelow({ ...railLocal(point.x, point.z), y: point.y }, radius));
    this.metro.updateRoadClearance(this.corridor);
    for (const [id, mesh] of this.extraRoads) if (!this.renderRoutes.slice(1).some(route => route.id === id)) { mesh.dispose(); this.extraRoads.delete(id); }
  }
  get serviceSearchProgress(): number | null { return this.scout?.kind === 'service' ? this.scout.progress : null; }
  get junctionSearchProgress(): number | null { return this.scout?.kind === 'junction' ? this.scout.progress : null; }
  get landmarkSearchProgress(): number | null { return this.scout?.kind === 'landmark' ? this.scout.progress : null; }

  inspectSharedBridge(camera: PerspectiveCamera) {
    const bridge = this.height.metroLine.sharedBridge, entry = this.height.mainRoad.firstBridge;
    if (!bridge || !entry || this.scout) return;
    this.network.reset();
    const length = bridge.end - bridge.start, p = entry.position;
    const side = 155, along = Math.min(205, length * .22);
    const x = p.x - side, z = p.z - length / 2 + along;
    const y = Math.max(p.y + 13, this.height.sample(x, z) + 10);
    camera.position.set(x - this.origin.x, y, z - this.origin.z);
    this.roadReady = false;
    this.viewStatus = `公路 ${(entry.distance / 1000).toFixed(1)} km · 铁路 ${(bridge.start / 1000).toFixed(1)} km · ${length.toFixed(0)} m 双塔斜拉桥 · 上层公路，下层铁路`;
    return { heading: Math.atan2(side, along), pitch: Math.atan2(p.y + 9 - y, Math.hypot(side, along)) };
  }

  requestLandmarkView(): void {
    if (this.scout?.kind === 'landmark') { this.scout = undefined; this.viewStatus = '已取消定位。'; return; }
    if (this.scout || !this.roadReady || !this.options.landmarkBridges) return;
    this.viewStatus = '沿当前分支寻找可衔接的大桥，可再次点击取消。';
    this.scout = { road: this.road.fork(), kind: 'landmark', id: (this.roadSample?.distance ?? 0) + 200, progress: 0 };
  }

  inspectCrossing(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    const site = this.crossings[0];
    if (!this.roadReady || !site) return undefined;
    const p = site.anchor.position, heading = site.anchor.heading + Math.PI / 4;
    const x = p.x + Math.cos(heading) * 180, z = p.z + Math.sin(heading) * 180;
    const y = Math.max(p.y + 65, this.height.sample(x, z) + 40);
    camera.position.set(x - this.origin.x, y, z - this.origin.z);
    return { heading: Math.atan2(p.x - x, z - p.z), pitch: -Math.atan2(y - p.y + 20, 180) };
  }
  get passSearchProgress(): number | null { return this.scout?.kind === 'pass' ? this.scout.progress : null; }
  get routeStage(): string {
    if (this.network.active.id !== 'root') return this.network.active.id === 'back' ? '反向路线' : '岔路探索';
    const stage = this.height.route(this.roadSample ? this.road.coordinate(this.roadSample.position.x, this.roadSample.position.z) : 128)?.stage;
    return stage ? { valley: '山谷', climb: '上山', pass: '垭口', descent: '下山' }[stage] : '自由路线';
  }

  private openPass(road: RoadSpine, z: number, tunnels: readonly TunnelSpan[]): RoadSample | undefined {
    let best: RoadSample | undefined;
    const radius = Math.min(1800, this.height.ranges.length * .049);
    for (const sample of road.samples) {
      if (Math.abs(road.coordinate(sample.position.x, sample.position.z) - z) >= radius
        || this.height.roadTerrain.sample(sample.position.x, sample.position.z) > sample.position.y + 11
        || tunnels.some(span => sample.distance >= span.start.distance - 12 && sample.distance <= span.end.distance + 12)) continue;
      if (!best || sample.position.y > best.position.y) best = sample;
    }
    return best;
  }

  requestPassView(): void {
    if (this.scout || !this.roadReady || this.options.terrain !== 'alpine' || this.network.active.id !== 'root') return;
    const z = this.roadSample ? this.road.coordinate(this.roadSample.position.x, this.roadSample.position.z) : 128;
    let id = this.height.ranges.sample(z).id;
    while (this.height.ranges.passZ(id) > z - 2100) id++;
    this.viewStatus = '';
    this.scout = { road: this.road.fork(), kind: 'pass', id, progress: 0, limit: id + 6 };
  }

  requestServiceView(): void {
    if (this.scout || !this.roadReady) return;
    let id = Math.max(1, Math.floor((this.roadSample?.distance ?? 0) / 15000));
    while (serviceTarget(this.network.active.seed, id, this.options) < (this.roadSample?.distance ?? 0) + 1000) id++;
    this.viewStatus = '';
    this.scout = { road: this.road.fork(), kind: 'service', id, progress: 0, limit: id + 12 };
  }

  private advanceServiceView(camera: PerspectiveCamera): void {
    const scout = this.scout!;
    if (scout.limit !== undefined && scout.id >= scout.limit) {
      this.scout = undefined;
      if (scout.kind === 'junction' && crossroadsEnabled(this.options))
        this.junctionStatus = '未找到适合的信号路口，请降低山体密度或选择较平缓地形。';
      else if (scout.kind === 'junction') this.junctionStatus = '前方未找到合适的露天路段，请继续行驶或调整地形与海拔。';
      else this.viewStatus = '前方未找到合适的露天路段，请继续行驶或调整地形与海拔。';
      return;
    }
    if (scout.kind === 'landmark') {
      const limit = scout.id + this.options.landmarkMax * 2 + 12000;
      const distance = scout.road.segments.at(-1)?.end.distance ?? scout.id;
      scout.road.advanceToDistance(Math.max(scout.id, distance) + 384);
      scout.progress = Math.min(1, (scout.road.segments.at(-1)?.end.distance ?? 0) / limit);
      const segment = scout.road.segments.find(s => s.start.structure?.landmark && s.start.structure.start > scout.id
        && s.start.distance >= s.start.structure.start - 1e-6);
      if (segment) {
        const sample = segment.sample(0); this.placeOnRoad(camera, sample, 6); this.roadReady = false;
        this.serviceView = { heading: sample.heading, pitch: -0.03 };
        const shared = this.height.railDeckWidth(sample.position.x, sample.position.z - 1) > 0;
        this.viewStatus = `已到达 ${(sample.distance / 1000).toFixed(1)} km · ${(sample.structure!.end - sample.structure!.start).toFixed(0)} m 双塔斜拉桥${shared ? ' · 上层公路，下层铁路' : ''}。`;
        this.scout = undefined;
      } else if (distance > limit) {
        this.scout = undefined; this.viewStatus = '当前范围未找到可衔接桥位，请提高最大坡度或使用自然起伏。';
      }
      return;
    }
    if (scout.kind === 'junction') {
      const target = scout.id * junctionInterval(this.options);
      const end = target + junctionTail(this.options) + 200;
      const ready = scout.road.advanceToDistance(end);
      scout.progress = Math.min(1, (scout.road.segments.at(-1)?.end.distance ?? 0) / end);
      if (!ready) return;
      const sample = scout.road.segments.find(s => s.start.distance <= target - 100 && s.end.distance >= target - 100)!.atDistance(target - 100);
      if (sample.structure?.landmark) { scout.id++; return; }
      const bridges = crossroadsEnabled(this.options) ? new BridgeDetector(this.height, this.options).detect(scout.road.samples) : [];
      const tunnels = new TunnelDetector(this.height, this.options).detect(scout.road.samples, bridges);
      if (crossroadsEnabled(this.options)) {
        const center = scout.road.segments.find(s => s.start.distance <= target && s.end.distance >= target)!.atDistance(target);
        const services = new ServicePlanner(this.network.active.seed, this.height, this.options).detect(scout.road.samples, tunnels);
        if (!crossroadSite(center, this.height, this.options, { bridges, tunnels, services, samples: scout.road.samples })) { scout.id++; return; }
      }
      if (tunnels.some(span => span.start.distance < target + junctionTail(this.options) && span.end.distance > target - junctionLead(this.options))) { scout.id++; return; }
      this.placeOnRoad(camera, sample, 6);
      this.roadReady = false;
      this.serviceView = { heading: sample.heading, pitch: -0.04 };
      this.scout = undefined;
      return;
    }
    if (scout.kind === 'pass') {
      const z = this.height.ranges.passZ(scout.id), ready = scout.road.update(z, 4, 3200);
      const end = scout.road.segments.at(-1)?.end.position;
      scout.progress = end ? Math.min(1, (128 - scout.road.coordinate(end.x, end.z)) / (1128 - z)) : 0;
      if (!ready) return;
      const bridges = new BridgeDetector(this.height, this.options).detect(scout.road.samples);
      const tunnels = new TunnelDetector(this.height, this.options).detect(scout.road.samples, bridges);
      const sample = this.openPass(scout.road, z, tunnels);
      if (!sample) { scout.id++; return; }
      const x = sample.position.x + Math.cos(sample.heading) * 100 - Math.sin(sample.heading) * 140;
      const pz = sample.position.z + Math.sin(sample.heading) * 100 + Math.cos(sample.heading) * 140;
      const y = Math.max(sample.position.y + 85, this.height.sample(x, pz) + 35);
      camera.position.set(x - this.origin.x, y, pz - this.origin.z);
      this.roadReady = false;
      this.serviceView = { heading: Math.atan2(sample.position.x - x, pz - sample.position.z), pitch: -Math.atan2(y - sample.position.y, Math.hypot(x - sample.position.x, pz - sample.position.z)) };
      this.scout = undefined;
      return;
    }
    const target = serviceTarget(this.network.active.seed, scout.id, this.options) + SERVICE_SEARCH_RADIUS + 4;
    const ready = scout.road.advanceToDistance(target);
    scout.progress = Math.min(1, (scout.road.segments.at(-1)?.end.distance ?? 0) / target);
    if (!ready) return;
    const site = this.network.active.servicePlanner.detect(scout.road.samples).find(site => site.id === scout.id);
    if (!site) { scout.id++; return; }
    const pad = site.ground.pads.at(-1)!, point = padPoint(pad, -pad.side * 75, -110, 75);
    const ground = this.height.sample(point.x, point.z);
    point.y = Math.max(point.y, ground + 35);
    camera.position.set(point.x - this.origin.x, point.y, point.z - this.origin.z);
    this.roadReady = false;
    this.serviceView = { heading: Math.atan2(pad.x - point.x, point.z - pad.z), pitch: -Math.atan2(point.y - pad.y, Math.hypot(pad.x - point.x, pad.z - point.z)) };
    this.scout = undefined;
  }

  private buildingShelter(x: number, y: number, z: number): number {
    const hub = this.airports.sites[0];
    if (inHall(x - hub.worldX, z - hub.worldZ) && y >= hub.elevation && y <= hub.elevation + 16) return 1;
    const rail = railLocal(x, z);
    if (this.metro.line.stationCeiling(rail.x, rail.z, y - this.metro.elevation, this.metro.train.length) !== undefined) return 1;
    if (this.garages.some(garage => garage.shelter(x, y, z))) return 1;
    return this.renderServices.reduce((best, site) => Math.max(best, crossoverShelter(site.ground.crossover, x, y, z)), 0);
  }

  private tunnelShelter(x: number, y: number, z: number): number {
    const access = this.airports.underpass(x, z);
    if (access && Number.isFinite(access.ceiling) && y >= access.floor && y < access.ceiling) return 1;
    if (this.metro.sheltered(x, y, z)) return 1;
    const sample = this.roadSample;
    if (!sample) return 0;
    const span = this.tunnels.find(tunnel => sample.distance >= tunnel.start.distance && sample.distance <= tunnel.end.distance);
    if (!span) return 0;
    const { right, normal } = roadFrame(sample), dx = x - sample.position.x, dy = y - sample.position.y, dz = z - sample.position.z;
    const lateral = dx * right.x + dy * right.y + dz * right.z, height = dx * normal.x + dy * normal.y + dz * normal.z;
    const profile = roadProfile(this.options), offset = Math.min(...profile.centers.map(center => Math.abs(lateral - center)));
    if (offset > profile.halfWidth + 0.65 || height < -0.5 || height > 4.2 + 3.3 * Math.sqrt(1 - (offset / (profile.halfWidth + 0.75)) ** 2)) return 0;
    return Math.max(0, Math.min(1, span.openStart ? 1 : (sample.distance - span.start.distance) / 8,
      span.openEnd ? 1 : (span.end.distance - sample.distance) / 8));
  }

  inspectTunnel(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    if (!this.roadReady) return undefined;
    const span = this.tunnels.find(tunnel => tunnel.start.distance > (this.roadSample?.distance ?? 0) + 50) ?? this.tunnels[0];
    if (!span) return undefined;
    const sample = this.road.samples.reduce((best, point) => Math.abs(point.distance - span.start.distance + 18) < Math.abs(best.distance - span.start.distance + 18) ? point : best);
    this.placeOnRoad(camera, sample, 3);
    return { heading: sample.heading, pitch: Math.atan(sample.grade) };
  }

  inspectLights(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    if (!this.roadReady) return undefined;
    const exposed = this.furniture.lampPositions.filter(point => !this.renderTunnels.some(span => span.start.routeId === point.sample.routeId
      && point.sample.distance >= span.start.distance - 120 && point.sample.distance <= span.end.distance + 120));
    const lamp = exposed.find(point => point.sample.distance > (this.roadSample?.distance ?? 0) + 100) ?? exposed[0] ?? this.furniture.lampPositions[0];
    if (!lamp) return undefined;
    this.placeOnRoad(camera, lamp.sample, 3);
    return { heading: lamp.sample.heading, pitch: Math.atan(lamp.sample.grade) };
  }

  private placeOnRoad(camera: PerspectiveCamera, sample: RoadSample, height: number): void {
    const offset = roadProfile(this.options).centers.at(-1)!, { right, normal } = roadFrame(sample), p = sample.position;
    camera.position.set(p.x + right.x * offset + normal.x * height - this.origin.x,
      p.y + right.y * offset + normal.y * height, p.z + right.z * offset + normal.z * height - this.origin.z);
  }

  private terrainHeight(x: number, z: number, ceiling = Infinity): number {
    return this.height.surface(x, z, this.corridor, undefined, ceiling);
  }

  constrainShore(body: { x: number; y: number; z: number }, previousX: number, previousZ: number, radius: number): boolean {
    return this.height.water?.constrain(body, previousX, previousZ, this.corridor)
      || this.chunks.waterfront.constrain(body, previousX, previousZ, radius);
  }

  groundHeight(x: number, z: number, ceiling = Infinity): number {
    // Unbounded probes measure clearance for flight and overview cameras.
    const access = Number.isFinite(ceiling) && this.airports?.underpass(x, z);
    if (access && ceiling >= access.floor && ceiling <= access.ceiling) return access.floor;
    if (Number.isFinite(ceiling) && this.metro) {
      const local = railLocal(x, z), platform = this.metro.terminalFloor(local.x, local.z, ceiling);
      if (platform !== undefined) return platform;
    }
    const street = this.railDistricts?.surface(x, z);
    return Math.max(street !== undefined && street <= ceiling ? street : -Infinity, this.terrainHeight(x, z, ceiling), this.airports?.surface(x, z, ceiling) ?? -Infinity,
      this.metro?.surface(x, z, ceiling) ?? -Infinity);
  }

  private flightSurface(x: number, z: number): number {
    const water = this.height.water;
    return water && water.distance(x, z, this.corridor) < 0 ? water.level : this.groundHeight(x, z);
  }

  shoreAmbience(x: number, y: number, z: number) {
    const water = this.height.water;
    if (!water) return { surf: 0, offshore: false };
    const distance = water.distance(x, z, this.corridor);
    const strength = water.kind === 'lakes' ? .2 : water.kind === 'river' ? .35 : water.kind === 'coast' ? .8 : 1;
    const surf = strength * Math.max(0, 1 - Math.abs(distance) / 70) * Math.max(0, 1 - Math.abs(y - water.level) / 42);
    return { surf, offshore: distance < -10 };
  }

  sampleGround(x: number, z: number): GroundSample {
    const water = this.height.water;
    if (water && water.distance(x, z, this.corridor) < 0)
      return { height: water.level, normalY: 1, water: true, biome: this.biomes.sample(x, z, water.level, 1) };
    const y = this.terrainHeight(x, z);
    const normalY = 4 / Math.hypot(this.terrainHeight(x - 2, z) - this.terrainHeight(x + 2, z), 4, this.terrainHeight(x, z - 2) - this.terrainHeight(x, z + 2));
    return { height: y, normalY, water: false, biome: this.biomes.sample(x, z, y, normalY) };
  }

  inspectRoad(camera: PerspectiveCamera): number | undefined {
    if (!this.roadReady) return undefined;
    const sample = this.roadSample;
    if (!sample) return undefined;
    this.placeOnRoad(camera, sample, this.tunnels.some(span => sample.distance >= span.start.distance && sample.distance <= span.end.distance) ? 3 : 25);
    return sample.heading;
  }

  inspectValley(camera: PerspectiveCamera, altitude: number): { heading: number; pitch: number } | undefined {
    if (!this.roadReady) return undefined;
    const startX = camera.position.x + this.origin.x, startZ = camera.position.z + this.origin.z;
    for (let radius = 0; radius <= 24; radius++) {
      for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const x = startX + dx * 128, z = startZ + dz * 128;
        if (this.flightSurface(x, z) > altitude - 80) continue;
        camera.position.set(x - this.origin.x, altitude, z - this.origin.z);
        let heading = 0, lowest = Infinity;
        for (let direction = 0; direction < 8; direction++) {
          const angle = direction * Math.PI / 4;
          const px = x + Math.sin(angle) * 400, pz = z - Math.cos(angle) * 400;
          const ahead = this.flightSurface(px, pz);
          if (ahead < lowest) { lowest = ahead; heading = angle; }
        }
        return { heading, pitch: 0.08 };
      }
    }
    return undefined;
  }

  inspectHairpin(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    if (!this.roadReady) return undefined;
    const turns = this.road.segments.filter((segment) => segment.kind === 'hairpin');
    const turn = turns.find((segment) => segment.start.distance > (this.roadSample?.distance ?? 0) + 100) ?? turns[0];
    if (!turn) return undefined;
    const sample = turn.sample(0.5);
    const x = sample.position.x - Math.sin(sample.heading) * 140, z = sample.position.z + Math.cos(sample.heading) * 140;
    const ground = this.groundHeight(x, z);
    const y = Math.max(sample.position.y + 140, ground + 80);
    camera.position.set(x - this.origin.x, y, z - this.origin.z);
    return { heading: sample.heading, pitch: -Math.atan2(y - sample.position.y, 140) };
  }

  inspectBridge(camera: PerspectiveCamera): { heading: number; pitch: number } | undefined {
    if (!this.roadReady) return undefined;
    const ahead = this.bridges.filter(bridge => bridge.end.distance > (this.roadSample?.distance ?? 0) + 100);
    const span = ahead.find(bridge => bridge.depth > 200) ?? ahead.find(bridge => bridge.depth >= 80) ?? ahead[0] ?? this.bridges[0];
    if (!span) return undefined;
    const sample = span.samples[Math.floor(span.samples.length / 2)];
    const distance = Math.max(180, Math.min(550, (span.end.distance - span.start.distance) * 0.7));
    const ground = (x: number, z: number) => this.groundHeight(x, z);
    const viewpoints = [-1, 1].flatMap(side => [-Math.PI / 4, 0, Math.PI / 4].map(turn => {
      const angle = sample.heading + turn;
      const x = sample.position.x + Math.cos(angle) * distance * side, z = sample.position.z + Math.sin(angle) * distance * side;
      let y = Math.max(sample.position.y + distance * 0.35, ground(x, z) + 80);
      const steps = Math.ceil(distance / 4);
      for (let i = 1; i < steps; i++) {
        const t = i / steps, px = sample.position.x + (x - sample.position.x) * t, pz = sample.position.z + (z - sample.position.z) * t;
        y = Math.max(y, sample.position.y + (ground(px, pz) + 12 - sample.position.y) / t);
      }
      return { x, y, z, heading: angle - side * Math.PI / 2 };
    }));
    const { x, y, z, heading } = viewpoints.reduce((best, point) => point.y < best.y ? point : best);
    camera.position.set(x - this.origin.x, y, z - this.origin.z);
    return { heading, pitch: -Math.atan2(y - sample.position.y, distance) };
  }

  dispose(): void {
    this.airports.dispose();
    this.metro.dispose();
    this.railDistricts.dispose();
    this.modelLoads.dispose();
    this.garageMesh.dispose(); this.garageLights.dispose();
    for (const mesh of this.serviceGarages.values()) mesh.dispose(); this.serviceGarages.clear();
    for (const mesh of this.extraRoads.values()) mesh.dispose(); this.extraRoads.clear();
    this.chunks.dispose(); this.roadDebug.dispose(); this.roadMesh.dispose(); this.bridgeMesh.dispose();
    this.tunnelMesh.dispose(); this.furniture.dispose();
    this.roadside.dispose();
    this.serviceMesh.dispose(); this.parkedVehicles.dispose(); this.scout = undefined;
    this.trafficVehicles.dispose(); this.traffic.clear();
    this.collisionEffects.dispose();
    this.signs.dispose();
    this.crossingMesh.dispose(); this.crossingPlanner.clear();
    this.junctionMesh.dispose();
    this.signalMesh.dispose();
    this.interchangeMesh.dispose();
    this.groundScenery.removeFromParent();
  }
}

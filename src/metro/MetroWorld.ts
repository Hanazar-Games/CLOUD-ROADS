import {
  Box3, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Quaternion, SpotLight, SRGBColorSpace, Vector3, type Material, type Raycaster, type Scene,
} from 'three';
import { disposeAircraftObject } from '../aviation/aircraft-models.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { detailSurface } from '../render/SurfaceDetail';
import { RAIL_ORIGIN, RAIL_ROTATION, railLocal, railPose } from './RailFrame';
import { AIRPORT_PLATFORM_COUNT, AIRPORT_PLATFORM_SPACING, BRIDGE_DECK_Y, BRIDGE_MIN_LIFT, CATENARY_MAST_OFFSET, PLATFORM_DEPTH, PLATFORM_HEIGHT, PLATFORM_HEADROOM, TUNNEL_ROOF, type MetroLine, type MetroStation, type MountainTunnel, type RailDepot } from './MetroLine';
import { AIRPORT_FREIGHT_MODELS, AIRPORT_METRO_MODELS, DEFAULT_RAIL_TRAFFIC, DEFAULT_METRO_CONSIST, DEFAULT_METRO_MODEL, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TUNING, FREIGHT_LOCOMOTIVE_LENGTH, FREIGHT_MODELS, METRO_MODELS,
  METRO_CABS, METRO_COUPLER_GAP, METRO_NOSE_DEPTH, METRO_ROOF_COLORS, RAIL_BOGIE_FRACTION, RAIL_CARGO_TYPES, cabPartitionDepth, carDoors, inwardDoors, freightForSupply,
  type RailTrafficSettings, type MetroConsist, type MetroModelId, type RailCargo, type RailControls, type RailFreight, type RailKind, type RailRoute, type RailTuning } from './MetroConfig';
import { LINK_PLATFORM_WALL } from './TerminalLink';
import { translate, type Language } from '../i18n/Localization';
import type { MetroAutopilot } from './MetroAutopilot';
import { MetroPhysics } from './MetroPhysics';
import { placeRailVehicle } from './TrainPose';
import { bendPlatformMeshes, boardingMarks, MetroStationKit, platformBenches, platformSupports } from './MetroStationKit';
import { createBallastProfile, createConcreteSleeper, createRailClamp, createRailDrain, createRailProfile, createThirdRailInsulator } from './RailTrackGeometry';
import { HALL_HALF, railBoreLining, terminalVault } from './RailBore';
import { RailTunnelLand, type RailLandscape } from './RailTunnelLand';
import { stationHall } from './StationHall';
import { PLATFORM_INTERIOR_HALF, platformInterior, terminalSeatOffset } from './PlatformInterior';
import { drawPillarNumber, drawPlatformGuide, drawPlatformMap, drawPlatformNumber, drawPlatformTitle, drawStationLabel, stationSignText } from './StationSigns';
import { StationTransit } from './StationTransit';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import { PORTAL_LAMP_LENGTH, RUNNING_LAMP_LENGTH, lightTerminalTube, portalLamps, railTunnelLighting, stationLamps, terminalLamps } from './RailTunnelLighting';
import { airportRailTunnel } from './AirportRailTunnel';
import { airportWaitingBay, bayPosts, blockAirportBay, linkPosts, mountAirportSigns } from './AirportPlatform';
import { createRailSignals, stationDistance } from './RailSignals';
import { addGangway } from './RailGangway';
import { addRailCatenary, CONTACT_SHOE_Y, railContactPoint } from './RailCatenary';
import { RailTraffic } from './RailTraffic';
import { createCabDisplay, updateCabDisplay, type CabDisplay } from './MetroCabDisplay';
import { doorBank, saloonLights, maglevSuspension, MetroCarKit, metroCarProfiles, type MetroCarDetails, type MetroDoors } from './MetroCarKit';
import { createMetroNose, setMetroLampDirection, type MetroLamps } from './MetroNose';
import { createPantograph, createLocomotiveModel, createStagedMetroCar, createWagonModel, type LocomotiveAppearance } from './RailVehicleModel';
import { runtimeLog } from '../debug/RuntimeLog';
import { createFlyoverTracks, createRailBridge, createRailTurnout, updateRailBridgeClearance } from './RailInfrastructure';
import type { RoadCorridor } from '../road/RoadCorridor';
import type { ChunkManager } from '../world/ChunkManager';

const cabEndsFor = (index: number, cars: number) => [-1, 1].filter(side => side < 0 ? index === cars - 1 : index === 0);
const railOffset = .7175;
const signWidth = 5.7;
const RAIL_CHUNK_METRES = 768;
const mainBallast = [0x68706c, 0x747872, 0x5d6764];
const depotBallast = [0x747367, 0x817c6e, 0x646a65];
const AIRPORT_FREIGHT_LOADS = [
  ['containers', 'refrigerated', 'grain'], ['ore', 'coal', 'steel'], ['timber', 'machinery', 'containers'],
  ['tank', 'machinery', 'steel'], ['vehicles', 'refrigerated', 'timber'],
] satisfies readonly RailCargo[][];
interface CabControls {
  lever: Group;
  side: number;
  door: MeshBasicMaterial;
  protection: MeshBasicMaterial;
  active: MeshBasicMaterial;
}
interface RailCar {
  root: Group; controls: CabControls[]; doors: MetroDoors; details?: MetroCarDetails;
  locomotiveLamps?: LocomotiveAppearance['lamps']; wheelsets?: Group[]; wagonLod?: true;
}
interface Formation {
  root: Group; cars: (RailCar & { bogies: Object3D[]; collectors: Object3D[] })[]; couplers: { root: Group; seal?: ReturnType<typeof addGangway> }[];
  detailed: boolean;
  updateRouteSign?: ReturnType<MetroCarKit['takeRouteSign']>;
  request?: AbortController;
}

export class MetroWorld {
  train: MetroPhysics;
  readonly transit: StationTransit;
  private root?: Group;
  private readonly linkChunks = new Map<number, Group>();
  clock = '13:00';
  driver?: MetroAutopilot;
  private forecastAge = 0;
  private forecastRevision = 0;
  private readonly forecasts = new Map<number, ReturnType<RailTraffic['departures']>>();
  private readonly halls = new WeakMap<Object3D, ReturnType<typeof stationHall>>();
  private readonly signUpdates = new WeakMap<Material, (language: Language) => void>();
  private signLanguage?: Language = 'zh-CN';
  private readonly chunks = new Map<number, Group>();
  private readonly signals = new WeakMap<Object3D, NonNullable<ReturnType<typeof createRailSignals>>>();
  private readonly airportTracks = new Map<number, Group>();
  private airportPlatforms?: Group;
  private yardTrack?: Group;
  private streamIndex = -Infinity;
  private readonly traffic = new RailTraffic();
  private bridgeTraffic = false;
  private readonly npcModels = new Map<MetroPhysics, Formation>();
  private formation?: Formation;
  private highDetail = true;
  private get cars() { return this.formation?.cars ?? []; }
  private instruments: CabDisplay[] = [];
  private readonly panelMatrix = new Matrix4();
  private readonly contact = new Vector3();
  private readonly inverseBody = new Quaternion();
  private readonly cabin = new Box3();
  private readonly interiorLight = new PointLight(0xe5f6ff, 0, 7, 1.6);
  private readonly trackLampColor = new Color();
  private readonly trackSpill = new Color(0);
  private readonly beam = new SpotLight(0xfff1d8, 0, 115, .32, .72, 1.55);
  private kit?: MetroCarKit;
  private stationKit?: MetroStationKit;
  private fittings?: { id: number; length: number; posts: number[]; benches: number[]; seats: number[]; foot: number };
  private stationRequest?: AbortController;
  private modelRequest?: AbortController;
  private selectedModel: MetroModelId;
  private roadCorridor?: RoadCorridor;
  private terrain?: Pick<ChunkManager, 'surfaceRevision' | 'renderedHeight'>;
  private readonly bridges = new WeakMap<Object3D, Group>();
  private readonly tunnelLand: RailTunnelLand;

  constructor(private readonly scene: Scene, readonly elevation: number, readonly line: MetroLine,
    consist: MetroConsist = DEFAULT_METRO_CONSIST, model = DEFAULT_METRO_MODEL, kind: RailKind = 'metro',
    private freightSetup: RailFreight = DEFAULT_RAIL_FREIGHT, controls: RailControls = 'simulation', public npcTraffic = true,
    tuning: RailTuning = DEFAULT_RAIL_TUNING, public trafficSettings: RailTrafficSettings = DEFAULT_RAIL_TRAFFIC,
    landscape?: RailLandscape) {
    if (kind === 'freight') this.freightSetup = freightForSupply(freightSetup, line.geometry.supply);
    this.transit = new StationTransit(line, elevation);
    this.tunnelLand = new RailTunnelLand(line, elevation, landscape);
    this.train = new MetroPhysics(line, consist, kind === 'freight' ? this.freightSetup : undefined, tuning, model);
    this.tunnelLand.trainLength = this.train.length;
    this.train.setControls(controls);
    this.selectedModel = model;
    this.beam.name = 'metro-headlight-beam';
  }

  get model(): MetroModelId { return this.selectedModel; }
  get cabProfile() { return METRO_CABS[this.train.freight ? DEFAULT_METRO_MODEL : this.model]; }
  get kind(): RailKind { return this.train.freight ? 'freight' : 'metro'; }
  get freight(): RailFreight { return this.freightSetup; }
  get trafficCount(): number { return this.traffic.services.length; }
  get hasPassengerView(): boolean { return !this.train.freight; }
  get hasDetailedModel(): boolean { return this.kit !== undefined; }
  get modelLoading(): boolean { return this.modelRequest !== undefined; }
  get opposingTrains() { return this.traffic.services.map(service => service.train); }
  get opposingTrain(): MetroPhysics | undefined {
    let nearest: MetroPhysics | undefined;
    for (const { train } of this.traffic.services) {
      if (!nearest || Math.abs(train.x - this.train.x) < Math.abs(nearest.x - this.train.x)) nearest = train;
    }
    return nearest;
  }

  private forecast(station: MetroStation) {
    let rows = this.forecasts.get(station.id);
    if (!rows) {
      rows = this.traffic.departures(station);
      this.forecasts.set(station.id, rows);
    }
    return rows;
  }

  departureInfo(station?: MetroStation, driver = this.driver) {
    const { train } = this;
    const language = typeof document === 'undefined' ? 'zh-CN' : document.documentElement.lang as Language;
    const label = (text: string) => translate(text, language);
    const countdown = (time: number) => {
      const seconds = Math.max(0, Math.ceil(time));
      return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    };
    let departure = '', standing = '', next = '';
    if (station && !train.freight && (train.station?.id === station.id || station.id === -1 && train.airportPlatform)) {
      const seconds = driver?.departureSeconds;
      departure = seconds !== undefined ? countdown(seconds)
        : !train.powered || train.emergency || train.derailed || !train.hasSupply ? label('暂停发车')
          : driver?.active ? label('准备发车') : label('手动发车');
    }
    if (station && this.npcTraffic) for (const service of this.forecast(station)) {
      const number = station.id < 0 ? service.lane + 1 : this.line.platformNumber(service.lane);
      const platform = (language === 'en' || language === 'es' ? label('号站台') + ' ' + number : number + label('号站台')) + ' · ';
      if (!service.arrival) standing = platform + (service.departure === undefined ? label('本站终到') : countdown(service.departure));
      else if (Number.isFinite(service.arrival)) {
        next = platform + '≈ ' + countdown(service.arrival);
        break;
      }
    }
    return { departure, standing, next };
  }

  get opposingStyle() {
    const npc = this.opposingTrain;
    return this.traffic.services.find(service => service.train === npc)?.driver.profile.style;
  }

  setTrainDetail(high: boolean): void {
    if (high === this.highDetail) return;
    this.highDetail = high;
    this.clearNpcModels();
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    this.kit = undefined;
    if (!this.root) return;
    this.buildFormation(this.root);
    this.loadModel(this.root);
  }

  updateRoadClearance(corridor: RoadCorridor): void {
    this.roadCorridor = corridor;
    if (this.line.geometry.structure === 'viaduct' || this.line.geometry.flyovers || this.line.spansValleys || this.line.sharedBridge) {
      this.root?.traverse(object => {
        if (object.name === 'rail-bridge') updateRailBridgeClearance(object, corridor, this.elevation, this.terrain?.renderedHeight);
      });
    }
  }

  surface(worldX: number, worldZ: number, ceiling = Infinity): number | undefined {
    const { x, z } = railLocal(worldX, worldZ);
    const terminal = this.terminalFloor(x, z, ceiling);
    if (terminal !== undefined) return terminal;
    if (x < this.line.openStart) return;
    const limit = ceiling - this.elevation;
    const pedestrian = this.line.pedestrianSurface(x, z, this.train.length, limit);
    const road = this.line.roadSurface(x, z), roof = this.line.roofSurface(x, z, this.train.length);
    const hall = this.line.concourseSurface(x, z, limit);
    const land = this.tunnelLand.surface(x, z);
    const below = (y?: number) => y !== undefined && y <= limit ? y : -Infinity;
    const relative = Math.max(below(land), below(hall), pedestrian ?? -Infinity, below(road), hall === undefined ? below(roof) : -Infinity);
    if (relative !== -Infinity) return this.elevation + relative;
  }

  pressLiftButton(ray: Raycaster): boolean {
    const { station, choices } = this.transit;
    if (!station || !choices.length) return false;
    for (const chunk of this.chunks.values()) {
      const root = chunk.children.find(o => o.userData.stop?.id === station.id);
      if (!root) continue;
      const buttons = root.getObjectsByProperty('name', 'station-lift-button')
        .filter(key => this.transit.choosing === (key.userData.to !== undefined));
      const hit = ray.intersectObjects(buttons, false)[0];
      if (!hit || hit.distance > 4) return false;
      const { index, from, direction, to } = hit.object.userData;
      return this.transit.pressButton({ index, from, direction, to });
    }
    return false;
  }

  taxiStand(station: MetroStation) {
    const { left, plaza } = this.line.hallPlan(station), x = station.x - 9;
    return railPose({ x, z: left - 11.25 + this.line.centerZ(x) - this.line.centerZ(station.x),
      y: this.elevation + plaza.y, heading: Math.PI + 1.07 });
  }

  entrance(station: MetroStation) {
    const point = this.line.departure('station', station);
    return railPose({ ...point, y: this.elevation + point.y });
  }

  terminalFloor(x: number, z: number, ceiling: number) {
    const { link } = this.line, floor = this.elevation + link.y + 1.04;
    if (ceiling >= floor && ceiling < floor + 7 && Math.abs(x - link.x) <= this.terminalLength / 2 && z > link.z + 1.6 && z < link.z + 8) return floor;
  }

  platform(station: MetroStation, lane = 0) {
    if (station.id === this.line.terminal.id) {
      const p = this.line.departure('terminal');
      return railPose({ ...p, x: p.accessX, y: this.elevation + p.y });
    }
    const platform = this.line.platform(station, lane);
    let heading = this.line.platformSide(lane, station.id) < 0 ? Math.PI : 0;
    if (lane === 0 && this.line.inTunnel(station.x)) {
      const { end } = this.line.stationRamp(station);
      heading = Math.PI / 2 + Math.atan2(this.line.platform(station, lane, end).z - platform.z, end - station.x);
    }
    return railPose({ x: station.x, y: this.elevation + platform.y, z: platform.z, heading });
  }

  sheltered(worldX: number, y: number, worldZ: number): boolean {
    const { x, z } = railLocal(worldX, worldZ);
    const inside = this.line.link.interior(x, z, this.line.linkRadius);
    if (inside && y >= this.elevation + inside.floor && y < this.elevation + inside.ceiling) return true;
    const ceiling = this.line.boreCeiling(x, z, this.train.length);
    return ceiling !== undefined && y < this.elevation + ceiling && y >= this.elevation + this.line.railY(x) - 1;
  }

  private platformFittings(station: MetroStation, length: number) {
    if (this.fittings?.id === station.id && this.fittings.length === length) return this.fittings;
    const supports = platformSupports(length);
    const benches = platformBenches(length, supports);
    const posts = supports.filter(x => Math.abs(x) >= 40);
    if (this.line.trackCount >= 6 && length >= 17) posts.push(-7, 7);
    const foot = this.line.stationRamp(station).start - station.x;
    const seats = foot >= 6 ? [-4.5, 3.2] : [1.32];
    return this.fittings = { id: station.id, length, posts, benches, seats, foot };
  }

  private blockTrain(body: { x: number; y: number; z: number }, x: number, y: number, z: number, train: MetroPhysics) {
    if (train.x > this.line.openStart + train.length / 2 && Math.abs(x - train.x) > train.length / 2 + 3) return false;
    const car = train.nearestCar(x, y, z);
    if (y < car.point.y - 1.65 || y > car.point.y + (train.freight ? 4.65 : 3.64)) return false;
    const side = (train.freight ? 2 : 1.86) - Math.abs(car.lateral);
    const end = car.half + .42 - Math.abs(car.along);
    if (side <= 0 || end <= 0) return false;
    const nose = car.index === (car.along > 0 ? train.vehicleLengths.length - 1 : 0);
    if (nose && end < side) {
      body.x -= Math.sign(car.along) * end * car.cos;
      body.z -= Math.sign(car.along) * end * car.sin;
    } else {
      const push = (Math.sign(car.lateral) || -1) * side;
      body.x += push * car.sin;
      body.z -= push * car.cos;
    }
    return true;
  }

  constrainWalker(body: { x: number; y: number; z: number }, previousX: number, previousZ = body.z): boolean {
    const { x, z } = railLocal(body.x, body.z);
    const { link } = this.line;
    const limit = this.terminalLength / 2 - .42;
    if (Math.abs(body.y - this.elevation - link.y - 1.04) < 3 && Math.abs(x - link.x) < limit + 2 && Math.abs(z - link.z - 4) < 8) {
      const along = Math.max(-limit, Math.min(limit, x - link.x));
      const bay = Math.round(along / 10);
      const seating = Math.abs(Math.abs(along) - terminalSeatOffset(this.terminalLength)) < 1.35;
      const atBay = Math.abs(bay * 10) <= this.terminalLength / 2 - 5 && Math.abs(along - bay * 10) < 2.12;
      const back = Math.abs(along) < 2.6 ? 5.55 : seating ? 6.69 : atBay ? bay % 4 ? 6.22 : 7.05 : 7.5;
      const across = Math.max(2.05, Math.min(back, z - link.z));
      body.x = RAIL_ORIGIN.x + link.z + across;
      body.z = RAIL_ORIGIN.z - link.x - along;
      return Math.abs(z - link.z - across) > .0001 || Math.abs(x - link.x - along) > .0001;
    }
    const y = body.y - this.elevation;
    if (this.blockTrain(body, x, y, z, this.train)) return true;
    for (const { train } of this.traffic.services) if (this.blockTrain(body, x, y, z, train)) return true;
    const along = x - this.line.airport.stop;
    if (along >= -14 && along <= 25 && y > -.35 && y < 3.5) {
      const offset = z - (this.line.centerZ(this.line.airport.stop, 'airport') - 4.45);
      const lane = Math.round(offset / AIRPORT_PLATFORM_SPACING);
      if (lane >= 0 && lane < AIRPORT_PLATFORM_COUNT
        && blockAirportBay(body, along, offset - lane * AIRPORT_PLATFORM_SPACING, previousX, previousZ)) return true;
    }
    for (const parked of this.airportPlatforms?.children ?? []) {
      if (!parked.visible || parked.userData.parkedLane === undefined || y < -1 || y > 5) continue;
      for (const car of parked.children) {
        const dz = z - car.position.z;
        if (Math.abs(dz) >= 1.92 || Math.abs(x - this.airportPlatforms!.position.x - car.position.x) >= car.userData.halfLength) continue;
        body.x += (Math.sign(dz) || -1) * 1.92 - dz;
        return true;
      }
    }
    if (this.transit.constrain(body, previousX, previousZ)) return true;
    const station = this.line.nearestStation(x);
    const dx = x - station.x, length = this.line.platformLength(station, this.train.length), end = length / 2 - .16;
    if (Math.abs(dx) > Math.max(33, end + .42)) return false;
    for (const lane of this.line.platformLanesAt(station.id)) {
      const platform = this.line.platform(station, lane, x), feet = y - platform.y;
      const offset = this.line.platformWidth(station, lane) / 2 - .06;
      const side = -this.line.platformSide(lane, station.id), across = (z - platform.z) * side;
      if (feet < -2.52 || feet > 3.97 || Math.abs(across) > offset + .42) continue;
      if (Math.abs(Math.abs(dx) - end) < .42) {
        const opening = length < 68 && Math.abs(across) < 1.6 && this.line.rampAt(x, z, station);
        if (opening && y >= this.line.rampHeight(x, opening) - .16) continue;
        const before = Math.abs(dx + body.z - previousZ);
        body.z += dx - Math.sign(dx) * (end + (before > end ? .42 : -.42));
        return true;
      }
      if (Math.abs(dx) > end) continue;
      if (feet < -.15 && Math.abs(across) < offset + .36) {
        body.x += side * ((Math.sign(across) || 1) * (offset + .36) - across);
        return true;
      }
      if (Math.abs(across - offset) < .36) {
        const before = across + (previousX - body.x) * side - offset;
        body.x += side * (offset + (Math.sign(before) || -1) * .36 - across);
        return true;
      }
      if (across > offset - 1.44 && across < offset) {
        const { posts, benches, seats } = this.platformFittings(station, length);
        const seat = feet < 1.1 && (seats.some(x => Math.abs(dx - x) < 1.35) || this.stationKit &&
          benches.some(x => Math.abs(dx - x) < 1.99 || Math.abs(dx - x - 2.35) < .56));
        const limit = seat ? offset - 1.44 : offset - 1.22;
        if (across > limit && (seat || posts.some(x => Math.abs(dx - x) < .69))) {
          body.x += side * (limit - across);
          return true;
        }
      }
      const before = across + (previousX - body.x) * side;
      if (before < -offset && across >= -offset) {
        body.x += side * (-offset - .01 - across);
        return true;
      }
    }
    const ramp = this.line.rampAt(x, z, station);
    if (!ramp) return false;
    const height = body.y - this.elevation, floor = this.line.rampHeight(x, ramp);
    if ((height < floor - .16 || height > floor + 1.12) && (height < ramp.highY - .16 || height > ramp.highY + 1.12)) return false;
    const edge = RAIL_ORIGIN.x + ramp.z + Math.sign(z - ramp.z) * (ramp.halfWidth - .06);
    const before = previousX - edge, after = body.x - edge, clearance = .33;
    if (before * after > 0 && (Math.abs(after) >= clearance || Math.abs(after) >= Math.abs(before))) return false;
    body.x = edge + (Math.sign(before) || Math.sign(after) || 1) * clearance;
    return true;
  }

  load(): void {
    if (this.root) return;
    const root = new Group();
    this.root = root;
    root.name = 'cloud-metro-line';
    root.rotation.y = RAIL_ROTATION;
    if (!this.line.geometry.mainOnly) {
      this.yardTrack = this.createTrack('yard', 0, this.line.yardStart, this.line.turnout);
      root.add(this.yardTrack, this.createYard());
    }
    root.add(this.createTrackside());
    this.buildFormation(root);
    this.scene.add(root);
    this.loadModel(root);
    this.loadStationModel();
  }

  private loadStationModel(): void {
    if (typeof document === 'undefined') return;
    const controller = this.stationRequest = new AbortController();
    void MetroStationKit.load(controller.signal).then(kit => {
      if (controller.signal.aborted) { kit.dispose(); return; }
      this.stationKit = kit;
      this.invalidateStations();
    }).catch(error => {
      if (!controller.signal.aborted) runtimeLog.write('warn', 'metro', `Station GLB unavailable: ${String(error)}`);
    }).finally(() => {
      if (this.stationRequest === controller) this.stationRequest = undefined;
    });
  }

  setModel(model: MetroModelId): void {
    if (model === this.model) return;
    this.resetTraffic();
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    this.selectedModel = model;
    this.train.model = model;
    this.kit = undefined;
    if (!this.root || this.train.freight) return;
    for (const chunk of this.chunks.values()) for (const node of chunk.children) {
      if (node.userData.stop) this.updateBoardingMarks(node, node.userData.stop);
    }
    this.buildFormation(this.root);
    this.loadModel(this.root);
  }

  private loadModel(root: Group): void {
    if (!this.highDetail || typeof document === 'undefined' || this.train.freight) return;
    const controller = this.modelRequest = new AbortController();
    void MetroCarKit.load(this.model, controller.signal).then(kit => {
      if (controller.signal.aborted) return;
      this.kit = kit;
      this.buildFormation(root);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (this.kit) {
        this.kit = undefined;
        this.buildFormation(root);
      }
      runtimeLog.write('warn', 'metro', `Metro GLB unavailable: ${String(error)}`);
    }).finally(() => {
      if (this.modelRequest === controller) this.modelRequest = undefined;
    });
  }

  setConsist(consist: MetroConsist): void {
    this.setService(this.kind, consist, this.freight, this.train.controls);
  }

  setService(kind: RailKind, consist: MetroConsist, freight: RailFreight, controls: RailControls, tuning = this.train.tuning): void {
    if (kind === 'freight') freight = freightForSupply(freight, this.line.geometry.supply);
    this.resetTraffic();
    const previous = this.train;
    const changeKind = kind !== this.kind;
    const oldFreight = this.freightSetup;
    this.freightSetup = freight;
    const sameConsist = consist.carLength === previous.consist.carLength && consist.cars === previous.consist.cars && consist.doors === previous.consist.doors;
    const sameFreight = freight.wagonStyle === oldFreight.wagonStyle && freight.wagons === oldFreight.wagons && freight.wagonLength === oldFreight.wagonLength
      && freight.cargo === oldFreight.cargo && freight.load === oldFreight.load && freight.model === oldFreight.model
      && freight.locomotives === oldFreight.locomotives && RAIL_CARGO_TYPES.every(type => freight.mix?.[type] === oldFreight.mix?.[type]);
    if (!changeKind && sameConsist && (kind === 'metro' || sameFreight)) {
      if (previous.controls !== controls) previous.setControls(controls);
      const repaint = previous.tuning.color !== tuning.color || previous.tuning.bodyColor !== tuning.bodyColor
        || previous.tuning.roofColor !== tuning.roofColor || previous.tuning.stripeStyle !== tuning.stripeStyle;
      previous.tuning = tuning;
      if (repaint && this.root) this.buildFormation(this.root);
      return;
    }
    this.train = new MetroPhysics(this.line, consist, kind === 'freight' ? freight : undefined, tuning, this.model);
    this.tunnelLand.trainLength = this.train.length;
    this.train.lane = previous.route === 'airport' ? previous.lane : previous.mainLane;
    this.train.resetAt(previous.x, previous.route);
    this.train.direction = previous.direction;
    this.invalidateStations(previous.length);
    this.train.setControls(controls);
    if (changeKind && kind === 'freight') {
      this.modelRequest?.abort();
      this.modelRequest = undefined;
      this.kit = undefined;
    }
    if (!this.root) return;
    this.buildFormation(this.root);
    if (changeKind && kind === 'metro') this.loadModel(this.root);
  }

  private buildFormation(root: Group): void {
    this.interiorLight.removeFromParent();
    this.beam.removeFromParent();
    this.beam.target.removeFromParent();
    if (this.formation) disposeAircraftObject(this.formation.root);
    this.instruments = typeof document === 'undefined' ? [] : ([createCabDisplay('speed', this.model), createCabDisplay('controls', this.model)]
      .filter((display): display is CabDisplay => display !== undefined));
    this.formation = this.createFormation(this.train, this.kit);
    root.add(this.formation.root);
  }

  private createFormation(train: MetroPhysics, kit?: MetroCarKit, detailed = this.highDetail): Formation {
    kit?.beginFormation();
    const root = new Group(), count = train.vehicleLengths.length;
    root.name = train === this.train ? 'metro-train-and-platforms' : 'metro-npc-train';
    const wagonTemplates = new Map<string, RailCar>();
    const middleTemplates = new Map<boolean, RailCar>();
    const cars = Array.from({ length: count }, (_, i): RailCar => {
      const cargo = train.cargoAt(i);
      if (train.freight) {
        const key = cargo && `${cargo}:${train.reinforcedWagon(i)}`;
        const template = key && wagonTemplates.get(key);
        if (template) {
          const root = template.root.clone();
          root.name = `rail-freight-wagon-${i + 1}`;
          return { ...template, root, wheelsets: root.getObjectsByProperty('name', 'rail-wheelset') as Group[] };
        }
        const car = this.createFreightCar(train, i, cargo, train === this.train && i === train.drivingCabIndex, train.freight, detailed);
        if (key) wagonTemplates.set(key, car);
        return car;
      }
      const powered = !train.maglev && this.line.geometry.supply === 'overhead' && (i % 3 === 1 || count === 1);
      const middle = i > 0 && i < count - 1;
      const template = middle && middleTemplates.get(powered);
      if (template) {
        const root = template.root.clone();
        root.name = `metro-car-${i + 1}`;
        const doors = { ...template.doors, bank: root.getObjectByName('metro-door-bank') as Group,
          panels: template.doors.panels.map(panel => ({ ...panel, mesh: root.getObjectByName(panel.mesh.name) as InstancedMesh })) };
        const wheelsets = root.getObjectsByProperty('name', 'metro-glb-wheelset') as MetroCarDetails['wheelsets'];
        return { root, controls: [], doors, details: { doors, lamps: [], wheelsets } };
      }
      const car = this.createCar(train, kit, i, powered);
      if (middle) middleTemplates.set(powered, car);
      return car;
    }).map(car => ({ ...car, bogies: car.root.getObjectsByProperty('name', 'rail-bogie'),
      collectors: car.root.getObjectsByProperty('name', 'metro-roof-pantograph') }));
    const couplers = this.createCouplers(count - 1, train);
    root.add(...cars.map(car => car.root), ...couplers.map(c => c.root));
    return { root, cars, couplers, detailed, updateRouteSign: kit?.takeRouteSign() };
  }

  update(origin: { x: number; z: number }, position: { x: number; y: number; z: number }, vegetation = true,
    terrain?: Pick<ChunkManager, 'surfaceRevision' | 'renderedHeight'>): void {
    this.terrain = terrain;
    const viewer = { ...railLocal(position.x, position.z), y: position.y };
    const { x, y, z } = viewer, { airport } = this.line;
    const point = this.line.link.nearby(x, z, 959);
    const link = point && Math.abs(y - this.elevation - point.y) < 956 ? point.s : undefined;
    const near = link !== undefined || x >= this.line.openStart - 1500 && Math.abs(y - this.elevation - this.line.datum(x)) < 1750
      && (Math.abs(z - this.line.centerZ(x)) < 1500 || x >= airport.start - 1500 && x <= airport.join + 1500
        && Math.abs(z - this.line.centerZ(x, 'airport')) < 1550);
    if (!this.root && near) this.load();
    if (!this.root) return;
    this.root.visible = near;
    this.root.position.set(RAIL_ORIGIN.x - origin.x, this.elevation, RAIL_ORIGIN.z - origin.z);
    if (!near) return;
    const language = typeof document === 'undefined' ? 'zh-CN' : document.documentElement.lang as Language;
    if (language !== this.signLanguage) {
      this.signLanguage = language;
      this.root.traverse(object => {
        if (object instanceof Mesh) this.signUpdates.get(object.material)?.(language);
      });
    }
    this.streamLink(link);
    if (point && link !== undefined) {
      const across = Math.hypot(x - point.x, z - point.z);
      for (const tube of this.linkChunks.values()) this.setTrackDetail(tube.getObjectByName('metro-tracks')!, link, across);
    }
    if (link === undefined || link > this.line.openStart - 1000) {
      this.stream(viewer.x);
      this.streamAirport(viewer.x, viewer.z);
    }
    if (this.yardTrack) this.updateTrackDetail(this.yardTrack, viewer);
    for (const section of this.airportTracks.values()) for (const track of section.children) this.updateTrackDetail(track, viewer);
    const opponents = this.opposingTrains;
    for (const chunk of this.chunks.values()) this.signals.get(chunk)?.update(this.train, opponents);
    for (const chunk of this.chunks.values()) for (const track of chunk.children) {
      if (track.name === 'metro-tunnel') {
        const land = track.getObjectByName('rail-tunnel-land');
        if (land) for (const plants of land.children) plants.visible = vegetation;
      } else if (track.name.startsWith('metro-station-')) {
        const detailed = Math.abs(track.position.x - x) < 300 && Math.abs(this.line.centerZ(track.position.x) - z) < 300;
        const active = this.transit.station?.x === track.position.x;
        const refresh = detailed && (track.userData.clock !== this.clock || track.userData.forecast !== this.forecastRevision || track.userData.language !== language);
        if (active || track.userData.activeHall || refresh) {
          this.halls.get(track)?.(active ? this.transit : undefined, this.clock, refresh ? this.departureInfo(track.userData.stop) : undefined);
          track.userData.clock = this.clock;
          track.userData.forecast = detailed ? this.forecastRevision : undefined;
          track.userData.language = language;
          track.userData.activeHall = active;
        }
        if (track.userData.hallDetail !== detailed) {
          track.userData.hallDetail = detailed;
          track.getObjectByName('rail-hall-details')!.visible = detailed;
        }
      } else this.updateTrackDetail(track, viewer, opponents);
    }
    this.updateNpcModels(viewer);
    for (const display of this.instruments) updateCabDisplay(display, this.train, this.driver);
    if (this.formation) this.updateFormation(viewer, this.train, this.formation);
  }

  private updateFormation(viewer: { x: number; y: number; z: number }, train: MetroPhysics, formation: Formation): void {
    const { cars, couplers } = formation;
    const mileage = train.x < this.line.openStart + train.length ? this.line.link.mileage(viewer.x, viewer.z) : viewer.x;
    if (Math.abs(mileage - train.x) < 1700 + train.length / 2)
      formation.updateRouteSign?.(train, train === this.train ? this.driver : undefined);
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const offset = train.carOffset(i);
      car.root.visible = Math.abs(mileage - train.x - offset) < 1700;
      if (!car.root.visible) continue;
      const frame = train.carFrame(i);
      placeRailVehicle(car.root, train, frame.body);
      if (car.wagonLod) {
        const { x, y, z } = car.root.position, [near, far] = car.root.children;
        const distanceSquared = (viewer.x - x) ** 2 + (viewer.y - this.elevation - y) ** 2 + (viewer.z - z) ** 2;
        near.visible = distanceSquared < (near.visible ? 120 : 105) ** 2;
        far.visible = !near.visible;
      }
      if (!car.wagonLod || car.root.children[0].visible) {
        if (!train.derailed) {
          this.inverseBody.copy(car.root.quaternion).invert();
          for (const collector of car.collectors) {
            const rail = train.trackAtOffset(offset - collector.position.z);
            const base = collector.userData.base;
            const y = railContactPoint(rail, this.contact, CONTACT_SHOE_Y).sub(car.root.position).applyQuaternion(this.inverseBody).y;
            collector.scale.y = Math.max(.45, Math.min(1.55, (y - base) / (CONTACT_SHOE_Y - base)));
            collector.position.y = base * (1 - collector.scale.y);
          }
          for (const truck of car.bogies) {
            const point = truck.position.z < 0 ? frame.front : frame.rear;
            truck.position.set(point.x, point.y, point.z).sub(car.root.position).applyQuaternion(this.inverseBody);
            truck.rotation.set(point.pitch, -point.heading, point.bank, 'YXZ');
            truck.quaternion.premultiply(this.inverseBody);
          }
        }
        if (car.wheelsets) for (const wheelset of car.wheelsets) wheelset.rotation.x = -train.x / .40;
      }
      if (car.locomotiveLamps) for (const { side, white, red } of car.locomotiveLamps) {
        const outerEnd = side < 0 ? i === cars.length - 1 : i === 0;
        white.visible = outerEnd && side === -train.direction;
        red.visible = outerEnd && side === train.direction;
      }
      for (const { lever, side, door, protection, active } of car.controls) {
        lever.rotation.x = side * train.notch * .44 / train.maxNotch;
        door.color.setHex(train.locked ? 0xf4bd6f : 0x486265);
        protection.color.setHex(train.emergency ? 0xff7569 : train.protectionBrake ? 0xf4bd6f : 0x543d43);
        active.color.setHex(side === -train.direction ? 0x80ecc8 : 0x384e58);
      }
      if (car.details) {
        for (const wheel of car.details.wheelsets) wheel.rotation.x = -train.x / .42;
        setMetroLampDirection(car.details.lamps, train.direction);
      }
      if (car.doors.bank && car.doors.indicator) {
        car.doors.bank.scale.x = train.route === 'airport' ? 1 : this.line.platformSide(train.mainLane, train.station?.id);
        const open = train.doors && train.doorPosition === 1;
        car.doors.indicator.color.setHex(open ? 0x57ffd0 : train.locked ? 0xffa529 : 0x33484b);
      }
      if (car.doors.position !== train.doorPosition) this.updateDoors(car.doors, train.doorPosition);
    }
    for (let i = 0; i < couplers.length; i++) {
      const offset = train.couplerOffset(i), { root: coupler, seal } = couplers[i];
      coupler.visible = Math.abs(mileage - train.x - offset) < 1700 && (!seal || cars[i].root.visible && cars[i + 1].root.visible);
      if (!coupler.visible) continue;
      const a = train.carTrack(i, train.vehicleLengths[i] / 2), b = train.carTrack(i + 1, -train.vehicleLengths[i + 1] / 2);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      placeRailVehicle(coupler, train, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2,
        heading: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), bank: (a.bank + b.bank) / 2 });
      coupler.scale.z = Math.hypot(dx, dy, dz) / METRO_COUPLER_GAP;
      seal?.(cars[i].root, cars[i + 1].root);
    }
  }

  carInterior(index: number | undefined, cab = false) {
    const light = this.interiorLight;
    light.visible = false;
    if (index === undefined) return;
    const car = this.cars[index];
    if (!car?.root.visible) return;
    const half = this.train.vehicleLengths[index] / 2 - .12;
    if (light.parent !== car.root) car.root.add(light);
    light.visible = true;
    light.color.setHex(this.model === 'vintage' || this.model === 'steel' ? 0xffdbaf : 0xe3f5ff);
    light.position.set(0, 3.045, cab ? -this.train.direction * (half - this.cabProfile.eyeDepth) : 0);
    light.intensity = cab ? 1.25 : 4.1;
    this.cabin.min.set(-1.42, 1.1, -half);
    this.cabin.max.set(1.42, 3.32, half);
    car.root.updateWorldMatrix(true, false);
    return { bounds: this.cabin, matrixWorld: car.root.matrixWorld };
  }

  private cabSheltered(index: number, side: number): boolean {
    const p = this.train.carTrack(index, -side * (this.train.vehicleLengths[index] / 2 - .2));
    if (p.s < this.line.openStart) return true;
    const ceiling = this.line.boreCeiling(p.x, p.z, this.train.length);
    return ceiling !== undefined && p.y + 2.5 < ceiling;
  }

  private updateWindshield(index: number, dt: number, rain: number, active: boolean): void {
    const car = this.cars[index];
    if (!car.root.visible || !car.details) return;
    for (const { side, windshield } of car.details.lamps) {
      const wet = rain > 0 && !this.cabSheltered(index, side);
      windshield?.update(dt, wet ? rain : 0, this.train.speed, active && side === -this.train.direction);
    }
  }

  updateWeather(dt: number, rain: number, night: number, visibility: number, driving = true): void {
    if (!this.root?.visible) return;
    const light = Math.max(night, rain * .35, 1 - visibility / 500);
    this.trackSpill.setRGB(.74 * light, .58 * light, .39 * light);
    this.trackLampColor.setRGB(.42 + 2.8 * light, .46 + 2.4 * light, .45 + 1.65 * light);
    const train = this.train, beam = this.beam, index = train.drivingCabIndex;
    const active = driving && train.powered && train.hasSupply;
    if (!train.freight && dt > 0) {
      this.updateWindshield(0, dt, rain, active);
      if (this.cars.length > 1) this.updateWindshield(this.cars.length - 1, dt, rain, active);
    }
    const car = this.cars[index]?.root;
    if (!active || !car?.visible || (train.freight && train.direction < 0)) {
      beam.visible = false;
      beam.intensity = 0;
      return;
    }
    const side = -train.direction, end = side * (train.drivingCabLength / 2 + .12);
    if (beam.parent !== car) car.add(beam, beam.target);
    const tunnel = this.cabSheltered(index, side);
    const fog = tunnel ? 0 : Math.min(1, Math.max(0, (600 - visibility) / 510));
    beam.position.set(0, 1.65, end);
    beam.target.position.set(0, -.4, end + side * (36 - fog * 22));
    beam.distance = 115 - fog * 83;
    beam.angle = .32 + fog * .19;
    beam.intensity = 720 * Math.max(night, tunnel ? .82 : rain * .42, fog * .66) * (1 - .44 * fog);
    beam.visible = beam.intensity > 1;
  }

  private updateTrackDetail(track: Object3D, viewer: { x: number; z: number }, opponents?: readonly MetroPhysics[]): void {
    if (track.userData.railPoints) {
      const { start, end, lane, route, id } = track.userData.railPoints;
      const train = this.train;
      const occupied = train.lane === lane && (train.route === 'main' || train.route === route)
        && train.x + train.length / 2 + 3 >= start && train.x - train.length / 2 - 3 <= end;
      const approaching = (t: MetroPhysics) => t.laneAt(track.position.x) === lane && t.routeAt(track.position.x) !== 'airport'
        && Math.abs(t.x - track.position.x) < t.length / 2 + 160;
      const lead = route === 'airport' ? this.line.airportLead(id) : undefined;
      const diverging = route === 'airport' ? train.route === route && (lead === id ? this.line.airportLead(train.lane) : train.lane) === id
        : route === 'station' ? approaching(train) || opponents?.some(approaching)
        : route === 'depot' ? train.mainLane === lane && train.depot?.id === id && (!occupied || train.route === route)
        : occupied ? train.route === route : train.sidingSelected;
      const lever = track.getObjectByName('rail-points-lever');
      if (lever) lever.rotation.z = diverging ? -.45 : .45;
      const side = route === 'station' ? Math.sign(lane - this.line.throughLane(lane))
        : (lead !== undefined && id < lead || route === 'siding' && lane === 0) ? -1 : 1;
      track.getObjectByName('rail-points-blades')!.position.x = side * (diverging ? .082 : -.027);
      const indicator = track.getObjectByName('rail-points-indicator') as Mesh<BoxGeometry, MeshBasicMaterial> | undefined;
      indicator?.material.color.setHex(diverging ? 0xf3c271 : 0x81ddc0);
      return;
    }
    const { railLane, railRoute } = track.userData;
    if (typeof railLane !== 'number') return;
    const bridge = this.bridges.get(track);
    if (bridge && this.terrain && bridge.userData.surfaceRevision !== this.terrain.surfaceRevision) {
      updateRailBridgeClearance(bridge, this.roadCorridor, this.elevation, this.terrain.renderedHeight);
      bridge.userData.surfaceRevision = this.terrain.surfaceRevision;
    }
    this.setTrackDetail(track, viewer.x, Math.abs(viewer.z - this.line.centerZ(viewer.x, railRoute, railLane)));
  }

  private setTrackDetail(track: Object3D, mileage: number, across: number): void {
    const close = Math.max(track.position.x - mileage, mileage - track.userData.railEnd, 0) < 180;
    const detailed = close && across < 22, sleepersVisible = close && across < 85;
    const detail = detailed ? 2 : sleepersVisible ? 1 : 0;
    if (track.userData.detail === detail) return;
    track.userData.detail = detail;
    for (const name of ['rail-detailed-profile', 'rail-track-fasteners', 'rail-drainage-channels', 'rail-third-rail-insulators']) {
      const mesh = track.getObjectByName(name);
      if (mesh) mesh.visible = detailed;
    }
    const far = track.getObjectByName('rail-distant-profile'), sleepers = track.getObjectByName('rail-track-sleepers');
    if (far) far.visible = !detailed;
    if (sleepers) sleepers.visible = sleepersVisible;
  }

  private streamLink(s?: number): void {
    const { openStart, railStart, terminal } = this.line;
    const index = s === undefined ? -10 : Math.max(0, Math.floor((openStart - s) / RAIL_CHUNK_METRES));
    for (const [id, chunk] of this.linkChunks) {
      if (Math.abs(id - index) <= 2) continue;
      disposeAircraftObject(chunk);
      this.linkChunks.delete(id);
    }
    for (let id = Math.max(0, index - 2); id <= index + 2; id++) {
      if (this.linkChunks.has(id)) continue;
      const end = openStart - id * RAIL_CHUNK_METRES, start = Math.max(railStart, end - RAIL_CHUNK_METRES);
      if (start >= end) break;
      const chunk = this.linkTube(start, end);
      if (start <= terminal.x && end > terminal.x) chunk.add(this.terminalPlatform());
      this.root!.add(chunk);
      this.linkChunks.set(id, chunk);
    }
  }

  private linkTube(start: number, end: number): Group {
    const root = new Group(), matrix = new Object3D(), geometry = new BoxGeometry();
    root.name = 'terminal-rail-tube';
    const count = Math.ceil((end - start) / 10), step = (end - start) / count;
    const batch = (color: number, perBay: number, light = false) => {
      const material = light ? new MeshBasicMaterial({ color }) : new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .42 });
      const mesh = new InstancedMesh(geometry, material, count * perBay);
      mesh.count = 0; root.add(mesh);
      return mesh;
    };
    const radius = this.line.linkRadius;
    const wall = batch(0x52606a, 5), ribs = batch(0x303b44, 5), stripe = batch(0x52c3bd, 2, true);
    const lamps = batch(0xffe6ba, 4, true);
    lamps.name = 'terminal-side-lamps';
    const vault = new InstancedMesh(terminalVault(radius), wall.material, count);
    vault.name = 'terminal-rail-vault';
    vault.count = 0;
    root.add(vault);
    const right = radius + .18, platformWall = -LINK_PLATFORM_WALL - .18;
    const mount = (s: number) => {
      const p = this.line.track(s);
      return (mesh: InstancedMesh, across: number, up: number, w: number, h: number, length = step / Math.cos(p.pitch) + .13, along = 0) => {
        matrix.position.set(p.x + across * Math.cos(p.heading), p.y + up, p.z + across * Math.sin(p.heading));
        matrix.rotation.set(p.pitch, -p.heading, 0, 'YXZ');
        if (along) matrix.translateZ(-along);
        matrix.scale.set(w, h, length); matrix.updateMatrix();
        mesh.setMatrixAt(mesh.count++, matrix.matrix);
      };
    };
    for (const s of terminalLamps(this.line, start, end)) {
      const put = mount(s), station = this.line.link.atPlatform(s);
      for (const edge of [station ? platformWall : -right, right])
        put(lamps, edge - Math.sign(edge) * (station ? .53 : .26), station ? 5.22 : 3.06,
          .23, .15, station ? Math.min(8.6, this.line.geometry.tunnelLightSpacing - .6) : 2.15);
    }
    for (let i = 0; i < count; i++) {
      const s = start + (i + .5) * step, put = mount(s), delta = s - this.line.terminal.x;
      const station = this.line.link.atPlatform(s), left = station ? platformWall : -right;
      for (const edge of [left, right]) {
        const sign = Math.sign(edge);
        put(wall, edge, station ? 2.7 : 1.33, .36, station ? 7.15 : 4.4);
        put(ribs, edge - sign * .18, station ? 2.7 : 1.38, .22, station ? 6.9 : 4.32, .28);
        put(ribs, edge - sign * .28, .27, .36, .65);
        put(stripe, edge - sign * .2, 1.45, .05, .075);
      }
      const center = (left + right) / 2, width = right - left;
      put(wall, center, -.74, width, .38);
      if (station) {
        put(wall, center, 6.31, width, .42);
        put(ribs, center, 5.98, width, .24, .28);
        if (!this.line.link.atPlatform(s + Math.sign(delta) * step))
          put(wall, (left - right) / 2, 2.7, -left - right, 7.15, .26, Math.sign(delta) * step / 2);
      } else put(vault, 0, 0, 1, 1);
    }
    root.add(this.createTrack('main', 0, start, end));
    lightTerminalTube(this.line, root, start, end);
    return root;
  }

  private get terminalLength() { return this.line.platformLength(this.line.terminal, this.train.length); }

  private terminalPlatform(): Group {
    const root = new Group(), hall = new Group(), { link } = this.line;
    root.name = 'terminal-rail-platform';
    root.position.set(link.x, link.y + 1.04, link.z);
    const stone = new MeshStandardMaterial({ color: 0xabb6bd, emissive: 0x59666b });
    const metal = new MeshStandardMaterial({ color: 0x385467, emissive: 0x1d3541, metalness: .35 });
    const trim = new MeshBasicMaterial({ color: 0xf5c867 }), light = new MeshBasicMaterial({ color: 0xf3fbff });
    const teal = new MeshBasicMaterial({ color: 0x249e98 });
    const length = this.terminalLength, reach = Math.floor((length / 2 - 5) / 10) * 10;
    this.box(hall, stone, 0, -.81, 4.9, length, 1.62, 6.48);
    this.box(hall, trim, 0, .012, 2.23, length, .024, .31);
    this.box(hall, light, 0, .015, 1.76, length, .03, .09);
    this.box(hall, teal, 0, 1.89, 8.04, length, .41, .08);
    for (let x = -length / 2 + 1.5; x < length / 2; x += 1.5)
      this.box(hall, metal, x, .002, 5.2, .013, .004, 5.58);
    for (const z of [3.8, 5.3, 6.8]) this.box(hall, metal, 0, .002, z, length, .005, .012);
    for (const dz of [-.08, 0, .08]) this.box(hall, trim, 0, .012, 4.12 + dz, length - 1, .014, .042);
    for (let i = -4; i <= 4; i++) this.box(hall, trim, i * .15, .013, 5.33, .072, .023, .34);
    const offset = terminalSeatOffset(length);
    platformInterior(root, hall, { center: 4.9, floor: 0, half: 3.24, side: -1, length, foot: Math.min(14, length / 2),
      shaft: { start: -2.175, end: 2.175 }, seats: [-offset, offset], roof: 4.91,
      frame: metal, trim: teal, light, steel: stone });
    const terminalName = this.sign('中央航站楼   T1', 3.98, .81);
    if (terminalName) this.paintPanel(terminalName, 960, 164, (ctx, language) =>
      drawPlatformTitle(ctx, this.line.terminal.name, 'T1', '', '#087971', language));
    const nameplate = (x: number, y: number, z: number, width: number, height: number) => {
      this.box(hall, metal, x, y, z + .09, width + .12, height + .14, .15);
      this.box(hall, light, x, y - height / 2 - .055, z, width, .04, .05);
      if (!terminalName) return;
      const name = terminalName.clone();
      name.position.set(x, y, z);
      name.rotation.y = Math.PI;
      name.scale.set(width / 3.98, height / .81, 1);
      root.add(name);
    };
    for (const x of [-offset, offset]) nameplate(x, 2.36, 7.63, 3.98, .81);
    for (let x = -reach; x <= reach; x += 10) {
      this.box(hall, metal, x, 4.78, 4.84, .18, .28, 6.35);
      if (Math.abs(x) > PLATFORM_INTERIOR_HALF) this.box(hall, light, x, 4.63, 3.2, 9.7, .08, .22);
      if (x === 0) continue;
      this.box(hall, stone, x, 2.32, 7.78, .58, 4.64, .63);
      this.box(hall, teal, x, 1.89, 7.76, .61, .41, .69);
      if (x % 40 === 0) {
        nameplate(x, 2.21, 7.32, 5.9, .94);
      } else {
        this.box(hall, metal, x, .45, 6.97, 3.45, .12, .63);
        this.box(hall, metal, x, .79, 7.24, 3.45, .63, .1);
        for (const dx of [-1.28, 1.28]) this.box(hall, metal, x + dx, .21, 6.97, .1, .42, .5);
      }
    }
    this.box(hall, metal, 0, 2.39, 7.03, 4.35, 4.78, 2.14);
    for (const side of [-1, 1]) {
      this.box(hall, stone, side * .63, 1.34, 5.92, 1.22, 2.68, .08);
      this.box(hall, metal, side * .45, 1.69, 5.868, .38, 1.05, .035);
      this.box(hall, teal, side * .45, 1.69, 5.848, .29, .96, .014);
      this.box(hall, teal, side * .63, .93, 5.872, 1.22, .074, .024);
      this.box(hall, stone, side * 1.35, 1.38, 5.91, .13, 2.76, .2);
      this.box(hall, light, side * 1.38, 1.57, 5.796, .043, 2.22, .04);
    }
    this.box(hall, light, 0, 2.75, 5.85, 2.78, .063, .1);
    this.box(hall, stone, -1.72, 1.28, 5.91, .34, .78, .13);
    this.box(hall, teal, -1.72, 1.54, 5.83, .25, .085, .032);
    const key = this.sign('↑', .25, .25);
    if (key) { key.position.set(-1.72, 1.23, 5.833); key.rotation.y = Math.PI; root.add(key); }
    const lift = this.sign('↑ 航站楼 · 值机大厅', 4.1, .75);
    if (lift) { lift.position.set(0, 3.32, 5.87); lift.rotation.y = Math.PI; root.add(lift); }
    root.add(batchMeshes(hall));
    return root;
  }

  private stream(x: number): void {
    const index = Math.max(0, Math.floor((x - this.line.openStart) / RAIL_CHUNK_METRES));
    if (this.streamIndex === index) return;
    this.streamIndex = index;
    const from = Math.max(0, index - 3), through = index + 3;
    for (const [id, chunk] of this.chunks) {
      if (id >= from && id <= through) continue;
      disposeAircraftObject(chunk);
      this.chunks.delete(id);
    }
    for (let id = from; id <= through; id++) {
      if (this.chunks.has(id)) continue;
      const chunk = new Group();
      chunk.name = `metro-section-${id}`;
      const start = this.line.openStart + id * RAIL_CHUNK_METRES, end = start + RAIL_CHUNK_METRES;
      const lighting = railTunnelLighting(this.line, start, end, false, this.trackSpill);
      for (const lead of this.line.mainTracksIn(start, end)) {
        const begin = Math.max(start, lead.start), finish = Math.min(end, lead.end);
        if (begin < finish) chunk.add(this.createTrack('main', lead.lane, begin, finish, lighting));
        if (Number.isFinite(lead.end)) for (const x of [lead.start, lead.end]) {
          if (x >= start && x < end)
            chunk.add(createRailTurnout(this.line, x, lead.lane, { ...lead, id: this.line.nearestStationId(x) }, 'station'));
        }
      }
      for (const station of this.line.stationsIn(start, end - .001)) {
        chunk.add(this.createStation(station));
        if (this.line.isCoveredStation(station.id) && (station.x < this.line.underpass.start || station.x > this.line.underpass.end)) {
          chunk.add(this.createTunnel(station));
        }
      }
      for (const tunnel of this.line.mountainsIn(start, end)) {
        if (this.line.hallDepth) {
          const a = Math.max(tunnel.start, start), b = Math.min(tunnel.end, end);
          if (a < b) chunk.add(this.createMountainTunnel({ start: a, end: b }));
          continue;
        }
        const center = (tunnel.start + tunnel.end) / 2;
        if (center >= start && center < end) chunk.add(this.createMountainTunnel(tunnel));
      }
      for (const siding of this.line.passingSidingsIn(start, end)) {
        const [open, close] = this.line.passingTrackExtent(siding);
        const begin = Math.max(start, open), finish = Math.min(end, close);
        if (begin < finish) chunk.add(this.createTrack('main', 1, begin, finish, lighting));
      }
      // Reuse the main-line shader without borrowing its lamp positions.
      let unlit: TunnelLightStrip | undefined;
      const branchLighting = () => unlit ??= new TunnelLightStrip(0, 0, this.trackSpill);
      for (const branch of this.line.branchesIn(start, end - .001)) {
        const [open, close] = this.line.branchTrackExtent(branch);
        for (const lane of this.line.trackCount > 1 ? [0, this.line.trackCount - 1] : [0]) {
          const begin = Math.max(start, open), finish = Math.min(end, close);
          if (begin < finish) chunk.add(this.createTrack('siding', lane, begin, finish, branchLighting()));
          for (const x of [open, close]) if (x >= start && x < end) chunk.add(createRailTurnout(this.line, x, lane, branch));
        }
      }
      for (const depot of this.line.depotsIn(start, end)) {
        for (let lane = 0; lane < this.line.trackCount; lane++) {
          if (this.line.trackCount >= 6 && lane !== 0 && lane !== this.line.trackCount - 1) continue;
          for (const [open, close] of this.line.depotTracks(depot, lane)) {
            const begin = Math.max(start, open), finish = Math.min(end, close);
            if (begin < finish) chunk.add(this.createTrack('depot', lane, begin, finish, branchLighting()));
          }
          for (const x of [depot.start, depot.end]) {
            if (x >= start && x < end) chunk.add(createRailTurnout(this.line, x, lane, depot, 'depot'));
          }
        }
        if (depot.center >= start && depot.center < end) chunk.add(this.createServiceDepot(depot));
      }
      for (const flyover of this.line.flyoversIn(start, end - .001)) chunk.add(createFlyoverTracks(this.line, flyover.x, this.line.datum(flyover.x) + flyover.lowerY));
      const tunnel = airportRailTunnel(this.line, start, end);
      if (tunnel) {
        chunk.add(tunnel);
        for (const branch of [false, true]) {
          const from = Math.max(start, branch ? this.line.airport.tunnelStart : this.line.underpass.start);
          const to = Math.min(end, this.line.underpass.end);
          if (to <= from) continue;
          const land = this.tunnelLand.mesh(from, to, branch);
          if (land) chunk.add(land);
        }
      }
      const signals = createRailSignals(this.line, start, end, this.train.length, this.sign.bind(this));
      if (signals) {
        this.signals.set(chunk, signals);
        chunk.add(signals.root);
      }
      this.chunks.set(id, chunk);
      this.root?.add(chunk);
    }
  }

  private streamAirport(x: number, z: number): void {
    const { airport } = this.line;
    const nearby = z > 300 || x >= airport.platformEnd - 500 && x <= airport.join + 950
      || this.train.route === 'airport' && this.train.x - this.train.length / 2 < airport.join;
    const section = Math.floor((x - airport.start) / RAIL_CHUNK_METRES);
    const lo = nearby ? Math.max(0, section - 2) : 0;
    const hi = nearby ? Math.min(section + 2, Math.ceil((airport.join - airport.start) / RAIL_CHUNK_METRES) - 1) : -1;
    for (const [index, root] of this.airportTracks) {
      if (index >= lo && index <= hi) continue;
      disposeAircraftObject(root);
      this.airportTracks.delete(index);
    }
    for (let index = lo; index <= hi; index++) {
      if (this.airportTracks.has(index)) continue;
      const start = airport.start + index * RAIL_CHUNK_METRES, end = Math.min(airport.join, start + RAIL_CHUNK_METRES);
      const root = new Group();
      const lighting = railTunnelLighting(this.line, start, end, true);
      for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
        const exit = this.line.airportTrackEnd(lane), through = Math.min(end, exit);
        if (start < through) root.add(this.createTrack('airport', lane, start, through, lighting));
        if (start <= exit && exit < end) root.add(createRailTurnout(this.line, exit, this.line.airportMainLane(lane),
          { id: lane, start: airport.platformEnd, end: exit }, 'airport'));
      }
      this.airportTracks.set(index, root);
      this.root?.add(root);
    }
    if (x > airport.platformStart - 950 && x < airport.platformEnd + 1650 && !this.airportPlatforms) {
      this.airportPlatforms = this.createAirportPlatforms();
      this.root?.add(this.airportPlatforms);
    }
    for (const platform of this.airportPlatforms?.children ?? []) {
      const lane = platform.userData.parkedLane;
      if (typeof lane === 'number') platform.visible = !(this.train.route === 'airport' && lane === this.train.lane);
      const detailLane = platform.userData.detailLane;
      if (typeof detailLane === 'number') platform.visible = Math.abs(x - this.airportPlatforms!.position.x - platform.position.x) < 350
        && Math.abs(z - (this.line.centerZ(airport.platformEnd, 'airport', detailLane) - 4.45)) < 22;
    }
  }

  private invalidateStations(previousLength = this.train.length): void {
    if (this.airportPlatforms) { disposeAircraftObject(this.airportPlatforms); this.airportPlatforms = undefined; }
    if (previousLength !== this.train.length && this.chunks.size) {
      // Platform clearance affects masts, lights and signals in adjoining sections too.
      const x = this.line.openStart + this.streamIndex * RAIL_CHUNK_METRES;
      for (const [id, chunk] of this.chunks) {
        const start = this.line.openStart + id * RAIL_CHUNK_METRES;
        const stop = this.line.nearestStation(start + RAIL_CHUNK_METRES / 2);
        if (stop.x < start - 365 || stop.x > start + RAIL_CHUNK_METRES + 365) continue;
        disposeAircraftObject(chunk);
        this.chunks.delete(id);
      }
      this.streamIndex = -Infinity;
      this.stream(x);
      return;
    }
    for (const chunk of this.chunks.values()) {
      for (const station of chunk.children.filter(node => node.name.startsWith('metro-station-'))) {
        const id = Number(station.name.slice('metro-station-'.length));
        disposeAircraftObject(station);
        chunk.add(this.createStation(this.line.stationAt(id)));
      }
    }
  }

  configureTraffic(enabled: boolean, settings: RailTrafficSettings): void {
    this.npcTraffic = enabled;
    this.trafficSettings = settings;
    this.resetTraffic();
  }

  private clearNpcModels(): void {
    for (const formation of this.npcModels.values()) {
      formation.request?.abort();
      disposeAircraftObject(formation.root);
    }
    this.npcModels.clear();
  }

  resetTraffic(): void {
    this.bridgeTraffic = false;
    this.clearNpcModels();
    this.traffic.reset();
    this.invalidateForecasts();
  }

  private invalidateForecasts(): void {
    this.forecastAge = 0;
    this.forecastRevision++;
    this.forecasts.clear();
  }

  get bridgeTrain() {
    const bridge = this.line.sharedBridge;
    if (bridge) return this.traffic.services.find(({ train }) => train.x >= bridge.start && train.x <= bridge.end)?.train;
  }

  stepBridgeTraffic(viewer: { x: number; y: number; z: number }, dt: number) {
    const bridge = this.line.sharedBridge;
    if (!bridge) return;
    const { x, z } = railLocal(viewer.x, viewer.z);
    const near = this.npcTraffic && this.line.trackCount > 1 && x > bridge.start - 800 && x < bridge.end + 800
      && Math.abs(z - bridge.z) < 800 && Math.abs(viewer.y - this.elevation) < 600;
    if (near) this.stepTraffic(dt, (bridge.start + bridge.end) / 2);
    else if (this.bridgeTraffic) this.resetTraffic();
  }

  stepTraffic(dt: number, bridgeCenter?: number): void {
    if (this.bridgeTraffic !== (bridgeCenter !== undefined)) {
      this.resetTraffic();
      this.bridgeTraffic = bridgeCenter !== undefined;
    }
    this.forecastAge += dt;
    if (this.forecastAge >= .5) this.invalidateForecasts();
    if (!this.npcTraffic) {
      if (this.traffic.services.length) this.resetTraffic();
      return;
    }
    const first = this.traffic.services[0]?.train, doors = first?.doors;
    this.traffic.step(this.train, this.freightSetup, this.trafficSettings, dt, bridgeCenter);
    if (first !== this.traffic.services[0]?.train || doors !== first?.doors) this.invalidateForecasts();
    for (const [train, model] of this.npcModels) {
      if (this.traffic.services.some(service => service.train === train)) continue;
      model.request?.abort();
      disposeAircraftObject(model.root);
      this.npcModels.delete(train);
    }
  }

  private updateNpcModels(viewer: { x: number; y: number; z: number }): void {
    for (const { train } of this.traffic.services) {
      const distance = Math.abs(viewer.x - train.x) - train.length / 2;
      let model = this.npcModels.get(train);
      const near = this.highDetail && distance < (model?.detailed || model?.request ? 320 : 220);
      const matching = !train.freight && !this.train.freight && train.model === this.model;
      const kit = matching && near ? this.kit : undefined;
      const detailed = !!kit || !!train.freight && near;
      const changeDetail = train.freight || matching ? detailed !== model?.detailed : !near && (model?.detailed || model?.request);
      if (model && (distance > 1850 || changeDetail)) {
        model.request?.abort();
        disposeAircraftObject(model.root);
        this.npcModels.delete(train);
        model = undefined;
      }
      if (distance > 1700) {
        if (model) model.root.visible = false;
        continue;
      }
      if (!model) {
        model = this.createFormation(train, kit, detailed);
        this.npcModels.set(train, model);
        this.root!.add(model.root);
      }
      if (near && !matching && !train.freight && !model.detailed && !model.request && typeof document !== 'undefined') {
        const request = model.request = new AbortController();
        void MetroCarKit.load(train.model, request.signal).then(kit => {
          if (request.signal.aborted) return;
          const detailed = this.createFormation(train, kit);
          disposeAircraftObject(model.root);
          this.npcModels.set(train, detailed);
          this.root!.add(detailed.root);
        }).catch(error => {
          if (!request.signal.aborted) runtimeLog.write('warn', 'metro', `NPC GLB unavailable: ${String(error)}`);
        });
      }
      model.root.visible = true;
      this.updateFormation(viewer, train, model);
    }
  }

  private updateDoors(doors: MetroDoors, position: number): void {
    const release = Math.min(1, position / .14);
    const travel = doors.halfWidth * (.5 + Math.max(0, position - .14) / .86);
    const inward = inwardDoors(doors.centers);
    const angle = inward ? position * Math.PI / 2 : 0;
    const c = Math.cos(angle), sin = Math.sin(angle);
    for (const { mesh, x, y, width, height, depth } of doors.panels) {
      const matrix = this.panelMatrix.makeScale(width, height, depth);
      for (const [index, center] of doors.centers.entries()) {
        if (inward) {
          // Pivot both rigid leaves into the vestibule when there is no sliding pocket.
          const hinge = doors.halfWidth - .035;
          for (const sign of [-1, 1]) {
            const s = -sign * sin, dx = x + 1.465, dz = sign * (doors.halfWidth / 2 - hinge);
            matrix.set(c * width, 0, s * depth, -1.465 + c * dx + s * dz,
              0, height, 0, y, -s * width, 0, c * depth, center + sign * hinge - s * dx + c * dz, 0, 0, 0, 1);
            mesh.setMatrixAt(index * 2 + (sign + 1) / 2, matrix);
          }
          continue;
        }
        mesh.setMatrixAt(index * 2, matrix.setPosition(x - .052 * release, y, center - travel));
        mesh.setMatrixAt(index * 2 + 1, matrix.setPosition(x - .052 * release, y, center + travel));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    doors.position = position;
  }

  private createCouplers(count: number, train: MetroPhysics) {
    if (count === 0) return [];
    const joint = new Group();
    joint.name = 'metro-coupler';
    const rubber = new MeshStandardMaterial({ color: 0x26323a, roughness: .94 });
    const metal = new MeshStandardMaterial({ color: 0x4d5a5f, metalness: .6, roughness: .53 });
    if (train.freight) {
      this.box(joint, metal, 0, .76, 0, .49, .13, .25);
      for (const side of [-1, 1]) {
        this.box(joint, rubber, side * .41, .48, 0, .065, .065, METRO_COUPLER_GAP + .22);
        for (const end of [-1, 1]) this.box(joint, metal, side * .41, .48, end * METRO_COUPLER_GAP / 2, .10, .10, .10);
      }
    }
    this.box(joint, metal, 0, .64, 0, .38, .24, METRO_COUPLER_GAP + .26);
    batchMeshes(joint);
    return Array.from({ length: count }, (_, index) => index === 0 ? joint : joint.clone())
      .map(root => ({ root, seal: train.freight ? undefined : addGangway(root, train.consist.carLength) }));
  }

  private createTrack(route: RailRoute, lane: number, start: number, end: number, lighting?: TunnelLightStrip): Group {
    const root = new Group();
    root.name = route === 'depot' ? 'rail-depot-track' : route === 'siding' ? 'rail-siding-branch' : route === 'airport' ? `airport-rail-${lane + 1}` : route === 'yard' ? 'rail-yard-tracks'
      : lane === 0 ? 'metro-tracks' : this.line.trackCount === 1 ? 'rail-passing-siding' : `metro-parallel-${lane + 1}`;
    root.position.x = start;
    root.userData.railLane = lane; root.userData.railEnd = end; root.userData.railRoute = route;
    const boxes = new BoxGeometry();
    const steel = new MeshStandardMaterial({ color: 0x848f96, metalness: .55, roughness: .38, emissive: 0x1e2c35, emissiveIntensity: .3 });
    const timber = new MeshStandardMaterial({ color: route === 'yard' ? 0x615b51 : route === 'depot' ? 0x928a78 : 0x82908e, roughness: .94 });
    const ballast = new MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const profile = steel.clone();
    profile.vertexColors = true;
    detailSurface(profile, 'steel');
    detailSurface(steel, 'steel');
    detailSurface(ballast, 'ballast', start);
    detailSurface(timber, 'concrete', start);
    lighting?.bind([ballast, steel, profile, timber], start);
    const ballastColor = new Color();
    const steps = Math.ceil((end - start) / 5);
    const path = [this.line.track(start, route, lane)];
    const append = (b: ReturnType<MetroLine['track']>) => {
      const a = path[path.length - 1];
      if (b.s - a.s > 1) {
        const mid = this.line.track((a.s + b.s) / 2, route, lane);
        const dx = mid.x - (a.x + b.x) / 2, dy = mid.y - (a.y + b.y) / 2, dz = mid.z - (a.z + b.z) / 2;
        if (dx * dx + dy * dy + dz * dz > .007 ** 2) {
          append(mid);
          append(b);
          return;
        }
      }
      path.push(b);
    };
    for (let i = 1; i <= steps; i++) append(this.line.track(i === steps ? end : start + (end - start) * i / steps, route, lane));
    const spans = path.length - 1;
    const sleepers = Math.ceil((end - start) / (route === 'airport' ? 1 : .76));
    const rails = new InstancedMesh(createRailProfile(), profile, spans * 2);
    rails.name = 'rail-detailed-profile';
    const elevated = start >= this.line.openStart ? path.map(p => this.line.bridgeClearance(p.s, route, lane) >= BRIDGE_MIN_LIFT) : [];
    const bed = start < this.line.openStart ? new InstancedMesh(createBallastProfile(), ballast, spans) : undefined;
    if (bed) bed.name = 'rail-ballast-formation';
    const shades = route === 'depot' ? depotBallast : mainBallast;
    const ties = new InstancedMesh(route === 'airport' || route === 'yard' ? boxes : createConcreteSleeper(), timber, sleepers);
    ties.name = 'rail-track-sleepers';
    const clips = new InstancedMesh(createRailClamp(), steel, Math.ceil(sleepers / 2) * 4);
    clips.name = 'rail-track-fasteners';
    const drains = new InstancedMesh(createRailDrain(), timber, spans * 2);
    drains.name = 'rail-drainage-channels';
    const { separation, supply } = this.line.geometry;
    const bedWidth = route === 'main' ? Math.min(this.line.geometry.bedWidth, separation - .18) : this.line.geometry.bedWidth;
    const conductor = supply === 'third' ? new InstancedMesh(boxes,
      new MeshStandardMaterial({ color: 0x615747, roughness: .51, metalness: .35 }), spans) : undefined;
    if (conductor) conductor.name = 'rail-third-rail';
    const cover = supply === 'third' ? new InstancedMesh(boxes, new MeshStandardMaterial({ color: 0xbd9c55, roughness: .67 }), spans) : undefined;
    if (cover) cover.name = 'rail-third-rail-cover';
    const insulators = cover ? new InstancedMesh(createThirdRailInsulator(),
      new MeshStandardMaterial({ color: 0x817169, roughness: .51 }), Math.ceil(sleepers / 6)) : undefined;
    if (insulators) insulators.name = 'rail-third-rail-insulators';
    const hardwareSide = route === 'main' ? this.line.platformSide(lane, this.line.nearestStationId(start)) : 1;
    const thirdRailSide = hardwareSide * 1.29;
    const matrix = new Object3D();
    const leftEnd = new Vector3(), rightEnd = new Vector3();
    const local = (out: Vector3, p: ReturnType<MetroLine['track']>, across: number, height: number) => {
      matrix.rotation.set(p.pitch, -p.heading, p.bank, 'YXZ');
      out.set(across, height, 0).applyQuaternion(matrix.quaternion).add(p);
      out.x -= start;
    };
    const bedCenter = -.37 - lane * .002 - (route === 'siding' || route === 'depot' ? .012 : 0);
    const deckY = BRIDGE_DECK_Y - (route === 'depot' ? .035 + lane * .018 : 0);
    // Both the terrain bench and the deck rise along X only, even when the rails lean.
    const seat = (out: Vector3, i: number) => {
      const p = path[i];
      out.y = p.y + (elevated[i] ? deckY : -.65) + (out.x + start - p.x) * Math.tan(p.pitch) / Math.sin(p.heading);
    };
    if (!bed) {
      const positions: number[] = [], colors: number[] = [], indices: number[] = [];
      const crown = Math.min(1.45, bedWidth * .37);
      for (const [i, p] of path.entries()) {
        ballastColor.setHex(shades[Math.abs(Math.floor(p.s / 5)) % shades.length]);
        for (let j = 0; j < 4; j++) {
          const base = j < 2, side = j === 0 || j === 3 ? -1 : 1;
          local(leftEnd, p, side * (base ? bedWidth / 2 : crown), bedCenter + (base ? -.18 : .18));
          if (base) seat(leftEnd, i);
          positions.push(leftEnd.x, leftEnd.y, leftEnd.z);
          colors.push(ballastColor.r, ballastColor.g, ballastColor.b);
          if (i === spans) continue;
          const a = i * 4 + j, b = i * 4 + (j + 1) % 4;
          indices.push(a, a + 4, b + 4, a, b + 4, b);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      ballast.vertexColors = true;
      ballast.flatShading = true;
      const foundation = new Mesh(geometry, ballast);
      foundation.name = 'rail-ballast-formation';
      foundation.receiveShadow = true;
      root.add(foundation);
    }
    let cachedTrack: ReturnType<MetroLine['track']> | undefined;
    const pointAt = (x: number) => cachedTrack?.s === x ? cachedTrack : (cachedTrack = this.line.track(x, route, lane));
    const put = (mesh: InstancedMesh, slot: number, x: number, across: number, y: number, w: number, h: number, len: number) => {
      const track = pointAt(x);
      if (mesh === ties || mesh === clips || mesh === bed || mesh === insulators) {
        local(matrix.position, track, across, y);
      } else {
        matrix.position.set(track.x - start + across * Math.cos(track.heading), track.y + y, track.z + across * Math.sin(track.heading));
        matrix.rotation.set(0, -track.heading, 0);
      }
      matrix.scale.set(w, h, len);
      matrix.updateMatrix();
      mesh.setMatrixAt(slot, matrix.matrix);
    };
    const span = (mesh: InstancedMesh, slot: number, i: number, across: number, height: number, width: number, thickness: number) => {
      const a = path[i], b = path[i + 1];
      local(leftEnd, a, across, height);
      local(rightEnd, b, across, height);
      const channel = mesh === drains && !bed;
      if (channel) {
        seat(leftEnd, i);
        seat(rightEnd, i + 1);
      }
      matrix.position.addVectors(leftEnd, rightEnd).multiplyScalar(.5);
      const { x: dx, y: dy, z: dz } = rightEnd.sub(leftEnd);
      const length = Math.hypot(dx, dz, dy);
      const bank = channel ? Math.atan2(-dy * dz, dx * length) : (a.bank + b.bank) / 2;
      matrix.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), -Math.atan2(dx, -dz), bank, 'YXZ');
      matrix.scale.set(width, thickness, length + .028);
      matrix.updateMatrix();
      mesh.setMatrixAt(slot, matrix.matrix);
    };
    for (let i = 0; i < spans; i++) {
      if (bed) {
        const left = path[i], right = path[i + 1], x = (left.s + right.s) / 2;
        const length = Math.hypot(right.x - left.x, right.y - left.y, right.z - left.z);
        const bend = Math.abs(right.heading - left.heading);
        put(bed, i, x, 0, bedCenter, bedWidth, .36, length + bend * bedWidth / 2 + .13);
        bed.setColorAt(i, ballastColor.setHex(shades[Math.abs(Math.floor(x / 5)) % shades.length]));
      }
      span(rails, i * 2, i, railOffset, 0, 1, 1);
      span(rails, i * 2 + 1, i, -railOffset, 0, 1, 1);
      for (const side of [-1, 1]) span(drains, i * 2 + Number(side > 0), i, side * (bedWidth / 2 - .16), -.54, 1, 1);
      if (cover) span(cover, i, i, thirdRailSide, .21, .18, .035);
      if (conductor) span(conductor, i, i, thirdRailSide, .16, .06, .07);
    }
    for (let i = 0; i < sleepers; i++) {
      const x = start + (i + .5) * (end - start) / sleepers;
      put(ties, i, x, 0, -.22, 2.50, .12, .245);
      if (insulators && i % 6 === 0) put(insulators, i / 6, x, thirdRailSide, -.23, 1, 1, .2);
      if (i % 2 === 0) for (let slot = 0; slot < 4; slot++) {
        const across = (slot < 2 ? -railOffset : railOffset) + (slot % 2 ? .105 : -.105);
        put(clips, i / 2 * 4 + slot, x, across, -.16, 1, 1, .10);
      }
    }
    for (const mesh of [bed, ties, rails, conductor, clips, drains, cover, insulators]) if (mesh) {
      mesh.receiveShadow = true; mesh.computeBoundingSphere(); root.add(mesh);
      if (mesh === rails) addRailCatenary(root, this.line, route, lane, start, end, path, this.train.length, steel);
    }
    const mainDeck = route === 'main' && lane === this.line.throughLane(0);
    if (mainDeck && end > this.line.openStart) {
      const first = Math.ceil((start - 16) / 42) * 42;
      const positions: number[] = [];
      const offset = -Math.max(CATENARY_MAST_OFFSET, bedWidth / 2 + .5);
      for (let x = first; x < end + 16; x += 42) {
        if (x < this.line.openStart || this.line.tunnelOverlaps(x - 16, x + 16) || this.line.platformStationAt(x, this.train.length, 20)
          || this.line.branchAt(x) || this.line.depotAt(x)) continue;
        if (lane && this.line.onMainTrack(x, 0)) continue;
        const point = pointAt(x);
        if (!this.line.mastClearsTracks(x + offset * Math.cos(point.heading), point.z + offset * Math.sin(point.heading))) continue;
        lighting?.waysideLamp(x);
        if (x >= start && x < end) positions.push(x);
      }
      if (positions.length) {
        const frames = new InstancedMesh(boxes, steel, positions.length * 4);
        const glow = new MeshBasicMaterial({ toneMapped: false });
        glow.color = this.trackLampColor;
        const lamps = new InstancedMesh(boxes, glow, positions.length);
        frames.name = 'rail-light-poles';
        lamps.name = 'rail-line-lights';
        for (const [i, x] of positions.entries()) {
          put(frames, i * 4, x, offset, -.37, .54, .62, .52);
          put(frames, i * 4 + 1, x, offset, 2.63, .125, 5.52, .13);
          put(frames, i * 4 + 2, x, offset + .53, 5.36, 1.16, .1, .12);
          put(frames, i * 4 + 3, x, offset + 1.22, 5.31, .75, .15, .41);
          put(lamps, i, x, offset + 1.22, 5.215, .66, .065, .33);
        }
        root.add(frames, lamps);
      }
    }
    const distant = new InstancedMesh(new BoxGeometry(.07, .16, 1).translate(0, -.08, 0), steel, rails.count);
    distant.name = 'rail-distant-profile';
    distant.instanceMatrix.copy(rails.instanceMatrix);
    distant.receiveShadow = true; distant.visible = false; distant.computeBoundingSphere();
    root.add(distant);
    const bridge = start >= this.line.openStart && (route !== 'main' || mainDeck)
      && createRailBridge(this.line, route, mainDeck ? 0 : lane, start, end);
    if (bridge) {
      this.bridges.set(root, bridge);
      if (this.roadCorridor && !this.terrain) updateRailBridgeClearance(bridge, this.roadCorridor, this.elevation);
      root.add(bridge);
    }
    return root;
  }

  private createAirportPlatforms(): Group {
    const root = new Group(), structures = new Group();
    root.name = 'airport-rail-terminal';
    const { platformStart, platformEnd, stop } = this.line.airport;
    const length = platformEnd - platformStart, middle = (platformStart + platformEnd) / 2;
    const deck = stop - platformStart, link = platformEnd - stop, detail = Math.min(deck, 140);
    const detailCenter = stop - middle - detail / 2;
    root.position.x = middle;
    const concrete = new MeshStandardMaterial({ color: 0xa9aeb1, roughness: .8 });
    const beams = new MeshStandardMaterial({ color: 0x254251, metalness: .25, roughness: .52 });
    const glass = new MeshStandardMaterial({ color: 0x497785, metalness: .32, roughness: .32 });
    const deckLight = new MeshBasicMaterial({ color: 0xe4f4fe });
    const yellow = new MeshBasicMaterial({ color: 0xe9c256 });
    const concourse = new Group(); concourse.name = 'airport-rail-concourse';
    const metro = AIRPORT_METRO_MODELS, freight = AIRPORT_FREIGHT_MODELS;
    const carLength = Math.min(this.line.bayLength, this.train.consist.carLength);
    const cars = Math.min(4, Math.floor((this.line.bayLength + METRO_COUPLER_GAP + 1e-6) / (carLength + METRO_COUPLER_GAP)));
    const display = { ...this.train.consist, carLength, cars };
    const supply = this.line.geometry.supply;
    const first = this.line.centerZ(platformEnd, 'airport'), last = this.line.centerZ(platformEnd, 'airport', AIRPORT_PLATFORM_COUNT - 1);
    this.box(structures, concrete, length / 2 + 10, .19, (first + last) / 2, 23, .32, last - first + 16);
    this.box(structures, beams, length / 2 + 10, 7.9, (first + last) / 2, 31, .48, last - first + 18);
    const transfer = this.sign('航站楼换乘 · 铁路出发', 12, 1.15);
    if (transfer) { transfer.rotation.y = Math.PI / 2; transfer.position.set(length / 2 + 23, 4.5, (first + last) / 2); root.add(transfer); }
    for (const side of [-1, 1]) {
      const edge = (side < 0 ? first : last) + side * 6;
      this.box(concourse, beams, length / 2 + 10, 3.8, edge, 21, .17, .15);
      for (const along of [-8, 1, 10]) this.box(concourse, beams, length / 2 + along, 3.1, edge, .18, 6.2, .18);
      this.box(concourse, glass, length / 2 + 10, 2.5, edge, 21, 4.5, .06);
    }
    this.box(concourse, deckLight, length / 2 + 10, 7.58, (first + last) / 2, 12, .045, last - first + 10);
    const sign = this.sign('云海国际机场铁路总站', 18, 1.82);
    if (sign) { sign.rotation.y = Math.PI / 2; sign.position.set(length / 2 + 25.6, 6.65, (first + last) / 2); root.add(sign); }
    const bay = airportWaitingBay(), transferBoard = this.sign('↑  航站楼换乘', 4.1, .8, '#0f624d');
    const run = Math.max(0, deck - 14), count = Math.ceil(run / 19);
    const posts = Array.from({ length: count }, (_, i) => -length / 2 + (i + .5) * run / count);
    const supports = [...posts.map(x => x - detailCenter), ...bayPosts.map(x => x + detail / 2)];
    for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
      const center = this.line.centerZ(platformEnd, 'airport', lane), platform = center - 4.45;
      const metroModel = metro[lane], freightModel = freight[lane - metro.length];
      const name = metroModel ? METRO_MODELS[metroModel].name : FREIGHT_MODELS[freightModel].name;
      const marker = length / 2 - 6;
      const number = this.sign(`${String(lane + 1).padStart(2, '0')}  ${name}`, 3.6, .7);
      if (number) { number.rotation.y = Math.PI / 2; number.position.set(marker + .096, 3.64, platform); root.add(number); }
      this.box(structures, beams, marker, 3.64, platform, .16, .83, 3.75);
      for (const side of [-1, 1]) this.box(structures, concrete, marker, 4.86, platform + side * 1.34, .06, 1.64, .06);
      const waiting = bay.clone();
      waiting.userData.detailLane = lane;
      waiting.position.set(stop - middle, .35, platform);
      const title = this.sign('', 4.1, .8);
      if (title && transferBoard) {
        this.paintPanel(title, 960, 164, (ctx, language) =>
          drawPlatformTitle(ctx, '机场总站', lane + 1, '1F', metroModel ? '#087971' : '#985325', language));
        mountAirportSigns(waiting, title, transferBoard);
      }
      root.add(waiting);
      this.box(structures, concrete, -link / 2, .18, platform, deck, .35, 4.75);
      this.box(structures, concrete, deck / 2, .18, platform, link, .35, 3.6);
      this.box(structures, yellow, -link / 2, .363, platform + 2.18, deck, .025, .18);
      for (const direction of [-1, 1]) this.box(structures, deckLight, length / 2 - 8, .375, platform + direction * .6, 7.5, .02, .06);
      if (this.stationKit) {
        const fixtures = this.stationKit.build(detail, 4.75, false, lane, undefined, supports);
        fixtures.userData.detailLane = lane;
        fixtures.position.set(detailCenter, .365, platform); root.add(fixtures);
      }
      this.box(structures, glass, -link / 2, 5.78, platform, deck, .26, 5.16);
      this.box(structures, beams, deck / 2, 5.78, platform, link, .26, 3.94);
      for (const side of [-1, 1]) {
        this.box(structures, concrete, -link / 2, 5.56, platform + side * 2.28, deck, .18, .45);
        this.box(structures, glass, deck / 2, 5.54, platform + side * 1.84, link, .24, .24);
      }
      for (const d of linkPosts) {
        this.box(structures, beams, stop - middle + d, 3, platform - 1.62, .2, 5.35, .21);
        this.box(structures, deckLight, stop - middle + d, 5.61, platform, 1.15, .06, .48);
      }
      for (const x of posts) {
        this.box(structures, beams, x, 3.04, platform - 1.67, .24, 5.45, .24);
        this.box(structures, concrete, x, 4.75, platform - .84, .17, 2.32, .16).rotation.x = .81;
        this.box(structures, beams, x, 5.54, platform, .32, .18, 4.42);
        for (const dz of [-1.25, 0, 1.25]) this.box(structures, deckLight, x, 5.43, platform + dz, .25, .055, .25);
        if (x + 3.2 < stop - middle - 14 && (!this.stationKit || x + 3.2 < detailCenter - detail / 2))
          this.box(structures, beams, x + 2.1, .82, platform - 1.1, 2.2, .13, .66);
      }
      const parked = new Group();
      parked.userData.parkedLane = lane;
      parked.name = `airport-parked-train-${lane + 1}`;
      let front = stop;
      const park = (body: Group, carLength: number) => {
        const point = this.line.track(front - carLength / 2, 'airport', lane);
        body.userData.halfLength = carLength / 2 + .4;
        body.position.set(point.x - middle, point.y, point.z);
        body.rotation.set(point.pitch, -point.heading, 0, 'YXZ');
        front -= carLength + METRO_COUPLER_GAP;
        parked.add(body);
      };
      if (metroModel) {
        for (let i = 0; i < cars; i++) {
          const end = !i ? -1 : i === cars - 1 ? 1 : 0;
          park(createStagedMetroCar(metroModel, display, end, !end && supply === 'overhead'), carLength);
        }
      } else {
        if (deck < FREIGHT_LOCOMOTIVE_LENGTH) continue;
        const engine = createLocomotiveModel(freightModel, FREIGHT_LOCOMOTIVE_LENGTH, supply);
        for (const { side, red } of engine.lamps) red.visible = side < 0;
        park(engine.root, FREIGHT_LOCOMOTIVE_LENGTH);
        for (const cargo of AIRPORT_FREIGHT_LOADS[lane - metro.length]) {
          if (front - DEFAULT_RAIL_FREIGHT.wagonLength < platformStart - 1e-6) break;
          park(createWagonModel(cargo, DEFAULT_RAIL_FREIGHT.wagonLength, 55), DEFAULT_RAIL_FREIGHT.wagonLength);
        }
      }
      root.add(parked);
    }
    root.add(batchMeshes(structures), batchMeshes(concourse));
    return root;
  }

  private createServiceDepot(depot: RailDepot): Group {
    const root = new Group(), shed = new Group();
    const point = this.line.track(depot.center, 'depot', this.line.trackCount - 1);
    const lift = this.line.bridgeLift(depot.center);
    root.name = `rail-service-depot-${depot.id}`;
    root.position.set(point.x, point.y, point.z);
    const concrete = new MeshStandardMaterial({ color: 0x8b9696, roughness: .9 });
    const steel = new MeshStandardMaterial({ color: 0x33484f, metalness: .4, roughness: .65 });
    const cladding = new MeshStandardMaterial({ color: 0x839ca4, metalness: .18, roughness: .72 });
    const glazing = new MeshStandardMaterial({ color: 0x497982, emissive: 0x213d44, emissiveIntensity: .52, roughness: .36 });
    const marker = new MeshBasicMaterial({ color: 0xf4ce76 });
    const lamps = new MeshBasicMaterial({ color: 0xffeac2 });
    const length = this.line.bayLength, bays = Math.ceil(length / 12), span = length / bays;
    const cuts = Math.ceil(length / 4);
    for (const side of [-1, 1]) {
      this.box(shed, cladding, 0, 6.81, side * 2.96, length, .22, 5.86, cuts).rotation.x = side * .13;
      this.box(shed, steel, 0, 6.3, side * 5.78, length, .34, .25, cuts);
      this.box(shed, concrete, 0, -.17, side * 4.6, length, .32, 2.55, cuts);
      this.box(shed, marker, 0, .001, side * 3.48, length, .015, .11, cuts);
    }
    this.box(shed, steel, 0, 7.32, 0, length, .15, .32, cuts);
    for (let i = 0; i <= bays; i++) {
      const x = i * span - length / 2;
      for (const side of [-1, 1]) {
        this.box(shed, steel, x, 3.09, side * 5.36, .38, 6.47, .44);
        this.box(shed, concrete, x, -.3 - lift / 2, side * 5.36, 1.3, lift + .6, 1.18);
        this.box(shed, lamps, x, 5.98, side * 3.85, 1.6, .09, .22);
      }
      this.box(shed, steel, x, 6.04, 0, .29, .27, 10.92);
      if (i === bays) continue;
      this.box(shed, steel, x + 2, .57, 4.85, 1.4, 1.16, .67);
      this.box(shed, marker, x + 2, .97, 4.5, 1.21, .13, .04);
      for (let i = 0; i < 4; i++) this.box(shed, concrete, x + 2, .15 + i * .21, 4.5, 1.22, .18, .05);
      this.box(shed, cladding, x + span / 2, 1.55, 5.48, span - .35, 3.12, .18);
      this.box(shed, glazing, x + span / 2, 3.95, 5.48, span - .35, 1.68, .19);
      this.box(shed, cladding, x + span / 2, 5.5, 5.48, span - .35, 1.42, .18);
    }
    for (const side of [-1, 1]) {
      this.box(shed, steel, side * (length / 2 + .2), 5.45, 0, .16, .53, 6.4);
      for (const z of [-2.6, 2.6]) this.box(shed, marker, side * (length / 2 + .3), 5.46, z, .05, .18, .65);
    }
    batchMeshes(shed);
    if (this.line.guide) bendPlatformMeshes(shed, dx => this.line.centerZ(point.x + dx, 'depot', this.line.trackCount - 1) - point.z,
      dx => this.line.railY(point.x + dx, 'depot', this.line.trackCount - 1) - point.y);
    root.add(shed);
    return root;
  }

  private createYard(): Group {
    const root = new Group(), structure = new Group();
    root.name = 'rail-maintenance-yard';
    const { yardStart, yardSpawn, yardEnd, bayLength } = this.line;
    const sections = new Map<number, { z: number; rise: number }>();
    const at = (x: number) => {
      let section = sections.get(x);
      if (!section) {
        section = { z: this.line.centerZ(x, 'yard'), rise: this.line.yardSurface(x) - .22 };
        sections.set(x, section);
      }
      return section;
    };
    const { z } = at(yardSpawn), start = yardStart + 10, end = yardEnd + 24;
    const grounded = (material: Material, x: number, top: number, across: number, width: number, depth: number) => {
      const base = -.32; // Five centimetres into the track bed.
      this.box(structure, material, x, (top + base) / 2, z + across, width, top - base, depth, Math.ceil(width / 4));
    };
    const asphalt = new MeshStandardMaterial({ color: 0x41484a, roughness: 1 });
    const steel = new MeshStandardMaterial({ color: 0x37525b, metalness: .25, roughness: .75 });
    const siding = new MeshStandardMaterial({ color: 0x74868a, roughness: .86 });
    const paint = new MeshBasicMaterial({ color: 0xe6b964 });
    const lighting = new MeshBasicMaterial({ color: 0xe9f3e8 });
    grounded(asphalt, (start + end) / 2, .22, -11.5, end - start, 13);
    this.box(structure, steel, yardStart + 1.3, .84, z, .36, .92, 3.05);
    this.box(structure, paint, yardStart + 1.52, 1.16, z, .08, .23, 3.08);
    const bays = Math.ceil(bayLength / 12), span = bayLength / bays, cuts = Math.ceil(bayLength / 4);
    this.box(structure, siding, yardSpawn, 6.2, z, bayLength, .33, 19.2, cuts);
    grounded(steel, yardSpawn, 6.13, 9.2, bayLength, .31);
    this.box(structure, steel, yardSpawn, 5.69, z - 9.2, bayLength, .68, .31, cuts);
    for (let i = 0; i < bays; i++) {
      const x = yardEnd - (i + .5) * span;
      this.box(structure, steel, x, 3.14, z - 9.2, .38, 6.02, .4);
      this.box(structure, steel, x, 5.75, z, .28, .32, 18.5);
      this.box(structure, paint, x, 1.16, z - 9.2, .4, .24, .42);
      for (const side of [-1, 1]) {
        this.box(structure, lighting, x, 5.53, z + side * 3.1, 3.4, .08, .23);
        grounded(siding, x, .44, side * 3.6, span, 1.65);
        this.box(structure, paint, x, .45, z + side * 2.98, span - .03, .02, .09, 3);
      }
      this.box(structure, steel, x + 3, 1.01, z + 4.13, 1.35, 1.14, .58);
      for (let i = 0; i < 4; i++) this.box(structure, siding, x + 3, .65 + i * .25, z + 3.83, 1.22, .21, .04);
    }
    for (let x = yardEnd + 2; x < end - 4; x += 3) this.box(structure, paint, x, .228, z - 6.6, 1.5, .016, .085);
    for (const x of [start + 3, yardEnd + 5]) {
      this.box(structure, steel, x, 2.6, z - 15, .18, 4.8, .18);
      this.box(structure, lighting, x, 4.99, z - 14.6, .32, .13, .88);
    }
    const board = this.sign('云海车辆段', 5.8, .92);
    if (board) {
      board.rotation.y = Math.PI / 2;
      board.position.set(673, 2.76 + at(673).rise, at(673).z - 11);
      this.box(structure, steel, 672.9, 1.34, z - 11, .15, 2.6, .18);
      root.add(board);
    }
    batchMeshes(structure);
    bendPlatformMeshes(structure, x => at(x).z - z, x => at(x).rise);
    root.add(structure);
    return root;
  }

  private createMountainTunnel(tunnel: MountainTunnel) {
    const { start, end } = tunnel, center = (start + end) / 2;
    const root = new Group(), line = this.line;
    root.name = 'metro-tunnel';
    root.position.x = center;
    const lamp = new MeshBasicMaterial({ color: 0xe4f3ff });
    const marker = new MeshBasicMaterial({ color: 0xf2bc52 });
    const coping = new MeshStandardMaterial({ color: 0xb5b7ad, roughness: .88 });
    for (const x of terminalLamps(line, start, end)) {
      const bore = line.mountainBore(x);
      const angle = -Math.atan(line.centerZ(x + .5) - line.centerZ(x - .5));
      for (const z of [bore.north + .14, bore.south - .14])
        this.box(root, lamp, x - center, line.railY(x) + 3.06, z, RUNNING_LAMP_LENGTH, .16, .21).rotation.y = angle;
    }
    if (!line.hallDepth) for (const x of [start, end]) {
      const bore = line.mountainBore(x), dx = x - center, y = line.railY(x), outward = Math.sign(dx);
      const width = bore.south - bore.north, mid = (bore.north + bore.south) / 2;
      this.box(root, coping, dx, y + 6.87, mid, 2.7, .54, width + 2.6);
      this.box(root, lamp, dx + outward * 1.37, y + 6.82, mid, .07, .09, width - .6);
      for (const side of [-1, 1]) {
        const edge = side < 0 ? bore.north : bore.south;
        this.box(root, coping, dx, y + 3, edge + side * .56, 2.54, 7.24, 1.12);
        for (let i = 0; i < 5; i++)
          this.box(root, marker, dx + outward * 1.3, y + .28 + i * .65, edge + side * .55, .08, .26, .87).rotation.x = side * .24;
      }
    }
    batchMeshes(root);
    const lining = railBoreLining(line, tunnel, 0);
    railTunnelLighting(line, start, end)?.bind([lining.material], center);
    root.add(lining);
    const land = this.tunnelLand.mesh(start, end);
    if (land) { land.position.x -= center; root.add(land); }
    return root;
  }

  private createTunnel(station: MetroStation): Group {
    const root = new Group(), line = this.line;
    root.name = 'metro-tunnel';
    root.position.x = station.x;
    const concrete = new MeshStandardMaterial({ color: 0x697680, roughness: .88, emissive: 0x182028 });
    const coping = new MeshStandardMaterial({ color: 0xb9b6aa, roughness: .8 });
    const marker = new MeshBasicMaterial({ color: 0xf2bc52 });
    const lamp = new MeshStandardMaterial({ color: 0xe4eefe, emissive: 0xc5e5ff, emissiveIntensity: 1.15 });
    const half = line.geometry.tunnelLength / 2, length = this.train.length;
    const { y, z } = line.track(station.x), level = line.datum(station.x);
    const bend = line.platformBend(station), center = line.stationBore(station, station.x, length);
    const lining = railBoreLining(line, station, length);
    const slabDepth = line.hallY(station.x) - center.crown;
    line.hallSlabs(station, HALL_HALF, center.north - .55, center.south + .55, (west, east, left, right) =>
      this.box(root, concrete, (west + east) / 2, center.crown + slabDepth / 2, (left + right) / 2,
        east - west, slabDepth, right - left, bend ? Math.ceil((east - west) / 4) : 1));
    const lamps = (dx: number, portal = false) => {
      const x = station.x + dx, span = portal ? PORTAL_LAMP_LENGTH : RUNNING_LAMP_LENGTH;
      const edge = (at: number) => {
        const b = line.stationBore(station, at, length), shift = z - line.centerZ(at);
        return [b.north + shift + .12, b.south + shift - .12];
      };
      const a = edge(x - span / 2), b = edge(x + span / 2);
      for (let i = 0; i < 2; i++) {
        const dz = b[i] - a[i];
        this.box(root, lamp, dx, y + 3.06, (a[i] + b[i]) / 2, Math.hypot(span, dz), .16, .21).rotation.y = -Math.atan2(dz, span);
      }
    };
    for (const dx of stationLamps(line)) lamps(dx);
    const { speed, tunnelSpeed } = line.geometry;
    const board = (limit: number, color: string) => this.sign(Number.isFinite(limit) ? String(limit) : '∞', .8, .76, color, '#14232a');
    const portals = [-1, 1].filter(out => !line.linkedBore(out < 0 ? station.id - 1 : station.id));
    const entry = portals.length ? board(Math.min(speed || Infinity, tunnelSpeed || Infinity), '#ffcd68') : undefined;
    const exit = portals.length ? board(speed || Infinity, '#c5f3d9') : undefined;
    for (const out of [-1, 1]) {
      const dx = half * out, x = station.x + dx, section = line.stationBore(station, x, length);
      for (const offset of portalLamps) lamps(dx - out * offset, true);
      if (!portals.includes(out)) continue;
      const shift = z - line.centerZ(x), top = TUNNEL_ROOF + level;
      this.box(root, coping, dx, top + .16, shift + (section.north + section.south) / 2, 2.6, .32, section.south - section.north + 2.7);
      for (const sign of [-1, 1]) {
        const edge = shift + (sign < 0 ? section.north : section.south);
        const panel = (sign === out ? exit : entry)?.clone();
        if (panel) {
          this.box(root, coping, dx - out * .68, y + 2.08, edge - sign * .43, .14, .87, .92);
          panel.position.set(dx - out * .68 - sign * .08, y + 2.08, edge - sign * .43);
          panel.rotation.y = -sign * Math.PI / 2;
          root.add(panel);
        }
        this.box(root, coping, dx, (y + top - .64) / 2, edge + sign * .57, 2.6, top - y + .64, 1.14);
        for (let i = 0; i < 5; i++)
          this.box(root, marker, dx + out * 1.32, y + .18 + i * .67, edge + sign * .54, .08, .27, .92).rotation.x = sign * .26;
        for (let i = 0; i < 4; i++) {
          const h = (top - y + .64) * (1 - (i + 1) * .19), along = dx + out * (2.8 + 3 * i);
          this.box(root, concrete, along, y - .64 + h / 2, edge + sign * (.65 + i * .21), 3.1, h, 1.06);
          this.box(root, coping, along, y - .56 + h, edge + sign * (.65 + i * .21), 3.14, .22, 1.27);
        }
      }
    }
    railTunnelLighting(line, station.x - half, station.x + half)?.bind([concrete, lining.material], station.x);
    batchMeshes(root);
    const markers = root.children.find(child => (child as Mesh).material === marker);
    if (markers) markers.name = 'rail-portal-markers';
    if (bend) bendPlatformMeshes(root, bend, dx => line.datum(station.x + dx) - level);
    root.add(lining);
    const land = this.tunnelLand.mesh(station.x - half, station.x + half);
    if (land) {
      land.position.x = -half;
      root.add(land);
    }
    return root;
  }

  private createTrackside(): Group {
    const root = new Group(), fixtures = new Group();
    root.name = 'metro-trackside';
    const steel = new MeshStandardMaterial({ color: 0x52636b, roughness: .72, emissive: 0x26343b, emissiveIntensity: .32 });
    const red = new MeshBasicMaterial({ color: 0xde633d });
    const marker = new MeshBasicMaterial({ color: 0xe9d195 });
    for (let lane = 0; lane < this.line.trackCount; lane++) {
      if (this.line.trackCount >= 6 && lane !== 0 && lane !== this.line.trackCount - 1) continue;
      const s = (lane ? this.line.parallelStart : this.line.railStart) + 1, direction = lane ? 1 : -1;
      const p = this.line.track(s, 'main', lane), x = p.x;
      this.box(fixtures, red, x, p.y + .93, p.z, .22, .32, 3.12);
      for (const side of [-1, 1]) {
        const lateral = p.z + side * 1.06;
        this.box(fixtures, steel, x + direction * .34, p.y + .36, lateral, 1.45, .21, .33);
        this.box(fixtures, steel, x, p.y + .52, lateral, .22, .94, .24);
        this.box(fixtures, marker, x + direction * .125, p.y + .94, lateral, .04, .14, .28);
      }
    }
    if (!this.line.geometry.mainOnly) {
      const x = this.line.yardEnd + 23, speed = this.line.yardSpeed;
      const p = this.line.track(x, 'yard'), z = p.z + 3.65;
      this.box(fixtures, steel, x, p.y + 1.22, z, .14, 2.55, .14);
      const sign = this.sign(speed === 0 ? '∞' : String(speed), .64, .61, '#ead59b', '#14232a');
      if (sign) {
        sign.position.set(x - .09, p.y + 2.43, z);
        sign.rotation.y = -Math.PI / 2;
        root.add(sign);
      }
    }
    for (let x = this.line.start + 44; x < this.line.firstSectionEnd - 20; x += 70) {
      const p = this.line.track(x);
      if (!this.line.mastClearsTracks(x, p.z + 2.8)) continue;
      this.box(fixtures, steel, x, p.y + .17, p.z + 2.8, .56, .56, .45);
      this.box(fixtures, marker, x, p.y + .45, p.z + 2.8, .27, .018, .24);
    }
    root.add(batchMeshes(fixtures));
    return root;
  }

  private updateBoardingMarks(root: Object3D, station: MetroStation) {
    if (this.train.freight) return;
    for (const child of root.children.filter(node => node.name === 'metro-boarding-marks')) disposeAircraftObject(child);
    const { consist } = this.train, parked = new MetroPhysics(this.line, consist);
    parked.resetAt(station.x);
    const half = this.line.platformLength(station, parked.length) / 2, bend = this.line.platformBend(station);
    for (const lane of this.line.platformLanesAt(station.id)) {
      const side = this.line.platformSide(lane, station.id), doors: { x: number; width: number }[] = [];
      for (let i = 0; i < consist.cars; i++) {
        const { body } = parked.carFrame(i);
        const { centers, width } = carDoors(consist, this.model, cabEndsFor(i, consist.cars));
        for (const z of centers) {
          const x = body.x - station.x - z * Math.sin(body.heading) - side * 1.555 * Math.cos(body.heading);
          if (Math.abs(x) < half - width / 2) doors.push({ x, width });
        }
      }
      const marks = boardingMarks(doors, side, bend), platform = this.line.platform(station, lane);
      marks.position.set(0, platform.y + .02, platform.z + side * (this.line.platformWidth(station, lane) / 2 - .24));
      root.add(marks);
    }
  }

  private createStation(station: MetroStation): Group {
    const root = new Group(), staticParts = new Group();
    root.name = `metro-station-${station.id}`;
    root.userData.stop = station;
    const y = this.line.railY(station.x);
    const x = 0, underground = this.line.inTunnel(station.x);
    root.position.x = station.x;
    const platformLength = this.line.platformLength(station, this.train.length), canopyLength = platformLength - 24;
    const near = this.line.platform(station);
    const bend = this.line.platformBend(station);
    const ceiling = near.y + PLATFORM_HEADROOM;
    const platform = new MeshStandardMaterial({ color: 0xa4abaa, roughness: .8, emissive: 0x253137, emissiveIntensity: .42 });
    const canopy = new MeshStandardMaterial({ color: 0x273c47, roughness: .69 });
    const { design, floors, shafts } = this.line.hallPlan(station);
    const trim = new MeshStandardMaterial({ color: design.color, roughness: .55, emissive: 0x103b3d, emissiveIntensity: .28 });
    const roofing = new MeshStandardMaterial({ color: 0x677d84, roughness: .6, metalness: .27,
      emissive: underground ? 0x596c73 : 0x4c6069, emissiveIntensity: .76 });
    const yellow = new MeshBasicMaterial({ color: 0xd7af42 });
    const paving = new MeshStandardMaterial({ color: 0x393e43, roughness: .88 });
    const streetLight = new MeshBasicMaterial({ color: 0xd9ecee });
    const glazing = new MeshStandardMaterial({ color: 0x40758a, emissive: 0x183648, metalness: .22, roughness: .26 });
    if (underground) railTunnelLighting(this.line, station.x - platformLength / 2, station.x + platformLength / 2)
      ?.bind([platform, canopy, trim, roofing], station.x);
    const strip = (group: Group, material: Material, center: number, total: number, width: number, height: number, aboveRail: number, cant = 0, offset = 0) => {
      this.box(group, material, offset, y + aboveRail, center, total, height, width, bend ? Math.ceil(total / 4) : 1).rotation.x = cant;
    };
    const deck = (group: Group, center: number, side: number, platformWidth: number) => {
      strip(group, platform, center, platformLength, platformWidth, PLATFORM_DEPTH, PLATFORM_HEIGHT - PLATFORM_DEPTH / 2);
      const back = center - side * (platformWidth / 2 - .06);
      const wall = underground ? canopy : glazing;
      strip(group, wall, back, platformLength, .1, 4.12, 3.04);
      strip(group, trim, back, platformLength, .15, .17, 2.35);
      strip(group, canopy, back, platformLength, .16, .29, 1.18);
      strip(group, streetLight, back + side * .08, platformLength, .045, .045, 4.73);
      if (!underground) {
        strip(group, platform, back, platformLength, .26, 1.85, .13);
        const span = Math.min(78, platformLength);
        strip(group, glazing, back, span, .11, 1.36, 5.76);
        strip(group, canopy, back, span, .26, .25, 6.31);
        strip(group, streetLight, back - side * .14, span, .046, .078, 6.21);
        strip(group, trim, back, platformLength, .18, .16, 1.4);
      }
      const panels = Math.ceil(platformLength / design.panelWidth);
      for (let i = 0; i <= panels; i++) {
        const along = platformLength * (i / panels - .5);
        const top = !underground && Math.abs(along) < 39 ? 6.42 : 5.09;
        this.box(group, canopy, along, y + (top + 1) / 2, back, .15, top - 1, .2);
      }
      for (const sign of [-1, 1]) {
        const along = sign * (platformLength / 2 - .16);
        if (platformLength < 68) {
          const wing = (platformWidth - 3.2) / 2;
          for (const side of [-1, 1]) this.box(group, wall, along, y + 2.52, center + side * (1.6 + wing / 2), .13, 3.04, wing);
          continue;
        }
        this.box(group, wall, along, y + 2.52, center, .13, 3.04, platformWidth);
        for (const h of [1.19, 2.34, 3.99]) this.box(group, trim, along, y + h, center, .18, .13, platformWidth);
      }
      strip(group, canopy, center + side * platformWidth / 2, platformLength, .045, .18, .87);
      strip(group, trim, center + side * platformWidth / 2, platformLength, .052, .12, .54);
      strip(group, streetLight, center + side * platformWidth / 2, platformLength, .054, .035, .75);
      strip(group, yellow, center + side * (platformWidth / 2 - .24), platformLength, .22, .015, 1.049);
      for (let along = -platformLength / 2 + 15; along < platformLength / 2 - 8; along += 32) {
        const lift = this.line.bridgeLift(station.x + along);
        if (lift <= 3 || this.line.crossesStationPassage(station.x + along, .66)) continue;
        this.box(group, platform, along, y - lift / 2, center, 1.3, lift, 1.8);
        this.box(group, platform, along, y - .23, center, 2.03, .48, platformWidth);
      }
    };
    const shelter = (group: Group, center: number, trackSide: number, platformWidth: number) => {
      const outer = center - trackSide * (platformWidth / 2 - .4);
      const panel = (platformWidth + .66) / 2, rise = design.roof.canopyRise;
      const pitch = Math.atan(rise / panel);
      const tail = canopyLength / 2 - 39;
      if (tail <= 0) return;
      for (const direction of [-1, 1]) {
        const offset = direction * (39 + tail / 2);
        for (const side of [-1, 1]) {
          strip(group, roofing, center + side * (panel / 2 + .025), tail, Math.hypot(panel, rise), .17, 5.01 + rise / 2, side * pitch, offset);
          strip(group, side === trackSide ? trim : canopy, center + side * panel, tail, .14, .24, 4.99, 0, offset);
        }
        strip(group, canopy, center, tail, .19, .12, 5.07 + rise, 0, offset);
      }
      for (const along of this.platformFittings(station, platformLength).posts) {
        if (Math.abs(along) < 40) continue;
        this.box(group, canopy, along, y + 4.91, center, .21, .20, platformWidth + .35);
        this.box(group, trim, along, y + 4.46, outer + trackSide * .5, .16, 1.38, .16).rotation.x = -trackSide * .78;
        if (Math.abs(along - 2.3) > 5.3) this.box(group, glazing, along - 2.3, y + 3.28, outer, 4.28, 1.22, .075);
        for (const dz of [-1.2, 0, 1.2]) this.box(group, streetLight, along, y + 4.79, center + dz, .17, .05, .17);
      }
    };
    const platformCover = (group: Group, center: number, trackSide: number, platformWidth: number, lane: number) => {
      if (!underground) {
        shelter(group, center, trackSide, platformWidth);
        return;
      }
      const mid = this.line.platform(station, lane).z, half = platformWidth / 2;
      this.line.hallSlabs(station, platformLength / 2, mid - half, mid + half, (a, b, left, right) => {
        strip(group, roofing, center + (left + right) / 2 - mid, b - a, right - left, .13,
          PLATFORM_HEIGHT + PLATFORM_HEADROOM + .065, 0, (a + b) / 2);
      });
      const edge = center + trackSide * (half - .14);
      strip(group, canopy, edge, platformLength, .28, .23, PLATFORM_HEIGHT + PLATFORM_HEADROOM + .03);
      strip(group, trim, edge, platformLength, .29, .048, PLATFORM_HEIGHT + PLATFORM_HEADROOM - .08);
      for (let along = -platformLength / 2 + 3; along < platformLength / 2 - 2; along += 6) {
        if (Math.abs(along) < 36) continue;
        this.box(group, canopy, along, ceiling - .02, center, .062, .05, platformWidth - .3);
        for (const side of [-1, 1]) {
          const z = center + side * (half - .75);
          this.box(group, canopy, along, ceiling - .058, z, 4.82, .12, .33);
          for (const dx of [-1.8, -.6, .6, 1.8]) this.box(group, streetLight, along + dx, ceiling - .134, z, .24, .036, .24);
        }
        for (const dz of [-.24, 0, .24]) this.box(group, canopy, along + 1.4, ceiling - .018, center + dz, 1.48, .04, .11);
      }
    };
    const buildPlatform = (parent: Group, center: number, side: number, lane: number) => {
      const structure = new Group();
      const platformWidth = this.line.platformWidth(station, lane);
      const { posts, benches, seats, foot } = this.platformFittings(station, platformLength);
      const pillarZ = center - side * (platformWidth / 2 - .58);
      for (const along of posts) {
        const top = underground ? ceiling : Math.abs(along) < 39 ? this.line.hallY(station.x) - .4 : y + 5.03;
        this.box(structure, platform, along, (near.y + top) / 2, pillarZ, .54, top - near.y, .54);
        this.box(structure, canopy, along, near.y + .16, pillarZ, .69, .32, .69);
        this.box(structure, trim, along, near.y + 1.44, pillarZ, .56, .23, .56);
        for (const h of [.46, .62]) this.box(structure, yellow, along, near.y + h, pillarZ, .555, .069, .555);
        this.box(structure, canopy, along, near.y + 1.82, pillarZ + side * .27, .38, .28, .006);
        for (const dx of [-.095, 0, .095])
          this.box(structure, streetLight, along + dx, near.y + 1.82, pillarZ + side * .275, .032, .062, .004);
        this.box(structure, streetLight, along, top - .46, pillarZ, .59, .04, .59);
        this.box(structure, canopy, along, top - .32, pillarZ, .84, .24, .8);
        this.box(structure, platform, along, top - .1, pillarZ + side * .17, 1.24, .2, 1.12);
      }
      deck(structure, center, side, platformWidth);
      platformCover(structure, center, side, platformWidth, lane);
      platformInterior(parent, structure, { center, floor: near.y, half: platformWidth / 2, side, length: platformLength,
        foot, seats, shaft: shafts[0], bend, roof: underground ? ceiling : this.line.hallY(station.x) - .4,
        frame: canopy, trim, light: streetLight, steel: roofing });
      for (const end of [-1, 1]) {
        const mark = end * this.train.length / 2;
        if (Math.abs(mark) >= platformLength / 2) continue;
        const edge = center + side * (platformWidth / 2 - .39);
        this.box(structure, canopy, mark, y + 1.62, edge, .10, 1.16, .11);
        this.box(structure, yellow, mark, y + 2.18, edge, .12, .31, .43);
      }
      const accent = '#' + trim.color.getHexString(), number = this.line.platformNumber(lane);
      const back = center - side * (platformWidth / 2 - .393);
      const angle = (x: number) => (side < 0 ? Math.PI : 0) - Math.atan(bend ? bend(x + .5) - bend(x - .5) : 0);
      const pillar = posts.length && this.sign('', .47, .705);
      if (pillar && pillar.material.map) {
        this.paintPanel(pillar, 128, 192, ctx => drawPillarNumber(ctx, number, floors.platform, accent));
        const faces = new InstancedMesh(pillar.geometry, pillar.material, posts.length * 3);
        faces.name = 'metro-platform-pillar-signs';
        const matrix = new Matrix4();
        let index = 0;
        for (const x of posts) {
          this.box(structure, trim, x, near.y + 2.58, pillarZ, .568, .79, .568);
          for (const end of [0, -1, 1]) {
            const along = x + end * .29;
            matrix.makeRotationY(end ? end * Math.PI / 2 : angle(x));
            matrix.setPosition(along, near.y + 2.58, pillarZ + (end ? 0 : side * .29) + (bend?.(along) ?? 0));
            faces.setMatrixAt(index++, matrix);
          }
        }
        parent.add(faces);
      }
      const badge = seats.length > 1 && this.sign('', 2.1, 1.4);
      if (badge) {
        const x = seats[0];
        this.paintPanel(badge, 480, 320, (ctx, language) => drawPlatformNumber(ctx, number, floors.platform, accent, language));
        badge.name = 'metro-platform-number';
        badge.position.set(x, near.y + 2.19, back + side * .06 + (bend?.(x) ?? 0));
        badge.rotation.y = angle(x);
        this.box(structure, canopy, x, near.y + 2.19, back, 2.21, 1.51, .096);
        parent.add(badge);
      }
      const sites = [3.2, ...benches.filter((_, i) => i % 2 === 0)];
      const chart = this.sign('', 4.8, .9);
      if (chart) {
        const adjacent = (direction: 1 | -1) => {
          const stop = this.line.nextStation(station.x, direction, lane);
          return stop && { name: stop.name, distance: stationDistance(this.line, station.x, stop.x, lane) };
        };
        const stops = [adjacent(-1), { name: station.name, distance: 0 }, adjacent(1)];
        if (side < 0) stops.reverse();
        this.paintPanel(chart, 960, 180, (ctx, language) => drawPlatformMap(ctx, stops, accent, language));
        const maps = new InstancedMesh(chart.geometry, chart.material, sites.length), matrix = new Matrix4();
        maps.name = 'metro-platform-map';
        for (const [i, along] of sites.entries()) {
          matrix.makeRotationY(angle(along));
          matrix.setPosition(along, near.y + 1.88, back + side * .06 + (bend?.(along) ?? 0));
          maps.setMatrixAt(i, matrix);
          this.box(structure, canopy, along, near.y + 1.88, back, 4.93, 1.03, .096);
        }
        parent.add(maps);
      }
      const board = this.sign('', 4.8, .82);
      if (board) {
        this.paintPanel(board, 960, 164, (ctx, language) =>
          drawPlatformTitle(ctx, station.name, number, floors.platform, accent, language));
        for (const [i, along] of sites.entries()) {
          if (underground && !this.line.inTunnel(station.x + along)) continue;
          const height = near.y + 2.9;
          const sign = i ? board.clone() : board;
          sign.name = 'metro-platform-sign';
          sign.position.set(along, height, back + side * .083 + (bend?.(along) ?? 0));
          sign.rotation.y = angle(along);
          parent.add(sign);
          this.box(structure, canopy, along, height, back, 4.93, .94, .14);
          this.box(structure, streetLight, along, height - .445, back, 4.8, .026, .16);
          for (const dx of [-1.68, 1.68]) this.box(structure, canopy, along + dx, height, back - side * .17, .08, .42, .3);
        }
      }
      if (this.stationKit) {
        const details = this.stationKit.build(platformLength, platformWidth, underground, design.theme, bend && (along => side * bend(along)));
        if (!underground) for (const mesh of details.children) {
          if (!(mesh instanceof Mesh) || !['metro-platform-floor', 'metro-platform-tactile'].includes(mesh.name)) continue;
          mesh.material.emissive.copy(mesh.material.color);
          mesh.material.emissiveIntensity = mesh.name === 'metro-platform-floor' ? .09 : .21;
        }
        details.position.set(0, near.y + .001, center);
        details.scale.z = side;
        parent.add(details);
      }
      batchMeshes(structure);
      if (bend) bendPlatformMeshes(structure, bend);
      parent.add(structure);
    };
    buildPlatform(root, near.z, 1, 0);
    for (const lane of this.line.platformLanesAt(station.id).slice(1)) {
      const far = new Group();
      far.name = `metro-platform-${station.id}-${lane + 1}`;
      far.position.z = this.line.platform(station, lane).z;
      buildPlatform(far, 0, this.line.platformSide(lane, station.id), lane);
      root.add(far);
    }
    this.updateBoardingMarks(root, station);
    if (underground) glazing.dispose();
    const access = this.line.stationAccess(station);
    this.walkway(staticParts, platform, x, access.startZ, access.endZ - 2.16, access.startY, access.endY, access.halfWidth * 2, false);
    const signs = new Map<string, Mesh>();
    this.halls.set(root, stationHall(root, this.line, station, (text, width, height, background, guide) => {
      if (!text) return this.sign(text, width, height, background);
      const key = `${width}/${height}/${background}/${text}/${guide}`;
      const existing = signs.get(key);
      if (existing) return new Mesh(existing.geometry, existing.material);
      const board = this.sign(guide ? '' : text, width, height, background);
      if (board && guide) {
        const pixels = Math.round(600 * height / width);
        this.paintPanel(board, 600, pixels, (ctx, language) => drawPlatformGuide(ctx, pixels, guide, floors, language));
      }
      if (board) signs.set(key, board);
      return board;
    }, this.train.length));
    const { court, bollard } = this.line.hallPlan(station);
    this.walkway(staticParts, paving, x, court.startZ, court.endZ, court.startY, court.endY, 12, false);
    for (const side of [-1, 1]) {
      const post = x + side * bollard.x;
      this.box(staticParts, canopy, post, court.startY + .47, bollard.z, .2, .94, .2);
      this.box(staticParts, streetLight, post, court.startY + .84, bollard.z, bollard.width, .1, bollard.width);
    }
    for (let i = -5; i <= 5; i++)
      this.box(staticParts, platform, x + i * .78, court.endY + .031, court.endZ - 5.35, .39, .02, 2.4);
    root.add(batchMeshes(staticParts));
    return root;
  }

  private walkway(root: Group, material: MeshStandardMaterial, across: number, from: number, to: number, high: number, low: number, width: number, alongX: boolean): void {
    const run = to - from, drop = low - high, middle = (from + to) / 2;
    const deck = new Mesh(new BoxGeometry(alongX ? Math.hypot(run, drop) : width, .18, alongX ? width : Math.hypot(run, drop)), material);
    deck.position.set(alongX ? middle : across, (high + low) / 2 - .085, alongX ? across : middle);
    deck.rotation.set(alongX ? 0 : -Math.atan2(drop, run), 0, alongX ? Math.atan2(drop, run) : 0);
    root.add(deck);
  }

  private paintPanel(panel: Mesh<PlaneGeometry, MeshBasicMaterial>, width: number, height: number,
    draw: (ctx: CanvasRenderingContext2D, language: Language) => void) {
    const texture = panel.material.map;
    if (!texture) return;
    const canvas = texture.image as HTMLCanvasElement;
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d')!;
    let painted: Language | undefined;
    const paint = (language: Language) => {
      if (painted === language) return;
      draw(context, language);
      painted = language;
      texture.needsUpdate = true;
    };
    paint(document.documentElement.lang as Language);
    this.signUpdates.set(panel.material, paint);
  }

  private sign(text: string, width = signWidth, height = .86, background = '#194e58', color = '#f4f5ed') {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    const wide = width > height * 2;
    canvas.width = wide ? 384 : 96; canvas.height = wide ? 72 : 96;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = wide ? 'bold 42px sans-serif' : 'bold 65px sans-serif';
    context.fillStyle = color; context.textAlign = 'center'; context.textBaseline = 'middle';
    const icon = wide && (/盘旋车道|汽车升降台|车库.*出口|出口.*车库|^↑\s+(车库|出口.*站前路)/.test(text) ? 'parking'
      : /电梯|直梯/.test(text) ? 'lift' : /卫生间/.test(text) ? 'wc'
      : /站台入口|候车厅/.test(text) ? 'train' : /安检|出口|出站/.test(text) ? 'gate' : undefined);
    if (icon) {
      context.save();
      context.translate(37, 36);
      context.fillStyle = '#ecf9f8';
      context.beginPath();
      context.roundRect(-26, -26, 52, 52, 9);
      context.fill();
      context.fillStyle = background;
      if (icon === 'parking') {
        context.fillRect(-18, -6, 36, 15);
        context.fillRect(-12, -14, 24, 9);
        for (const x of [-16, 10]) context.fillRect(x, 8, 6, 6);
        context.fillStyle = color;
        context.fillRect(-9, -11, 18, 5);
        for (const x of [-14, 8]) context.fillRect(x, -1, 6, 4);
      } else if (icon === 'train') {
        context.fillRect(-15, -18, 30, 30);
        for (const x of [-13, 8]) context.fillRect(x, 11, 5, 7);
        context.fillStyle = color;
        context.fillRect(-11, -14, 22, 12);
        for (const x of [-10, 6]) context.fillRect(x, 4, 4, 4);
      } else if (icon === 'wc') {
        for (const x of [-10, 10]) {
          context.beginPath(); context.arc(x, -14, 4, 0, 2 * Math.PI); context.fill();
          context.fillRect(x - 5, -8, 10, 16);
          for (const d of [-4, 1]) context.fillRect(x + d, 8, 3, 10);
        }
        context.beginPath(); context.moveTo(10, -8); context.lineTo(1, 9); context.lineTo(19, 9); context.fill();
      } else if (icon === 'gate') {
        context.fillRect(-18, -19, 36, 5);
        for (const x of [-18, 13]) context.fillRect(x, -15, 5, 34);
        context.beginPath(); context.arc(0, -7, 4, 0, 2 * Math.PI); context.fill();
        context.fillRect(-6, -1, 12, 12);
        for (const x of [-5, 1]) context.fillRect(x, 11, 4, 8);
      } else {
        context.font = 'bold 34px sans-serif';
        context.fillText('↑↓', 1, 1, 36);
      }
      context.restore();
    }
    const fixed = wide && !!text;
    const language = document.documentElement.lang as Language;
    if (fixed && language !== this.signLanguage) this.signLanguage = undefined;
    let label = fixed ? stationSignText(text, language) : text;
    const draw = () => {
      if (fixed) drawStationLabel(context, label, !!icon);
      else if (label) context.fillText(label, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 12);
    };
    draw();
    const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map });
    if (fixed) this.signUpdates.set(material, language => {
      const next = stationSignText(text, language);
      if (next === label) return;
      label = next;
      context.fillStyle = background;
      context.fillRect(icon ? 70 : 0, 0, canvas.width, canvas.height);
      context.fillStyle = color;
      draw();
      map.needsUpdate = true;
    });
    return new Mesh(new PlaneGeometry(width, height), material);
  }

  private createCar(train: MetroPhysics, kit: MetroCarKit | undefined, index: number, powered: boolean) {
    const westCab = index === 0, eastCab = index === train.consist.cars - 1;
    const root = new Group(), body = new Group();
    root.name = `metro-car-${index + 1}`;
    const length = train.consist.carLength;
    const cabEnds = cabEndsFor(index, train.consist.cars);
    const { centers, width } = carDoors(train.consist, train.model, cabEnds);
    if (powered) {
      root.add(createPantograph(0, !kit && train.model === 'express' ? 3.53 : 3.62));
    }
    if (kit) {
      const details = kit.buildCar(root, length, centers, width, cabEnds, train.tuning);
      const controls = train !== this.train ? [] : cabEnds.map(side => this.createCab(root, body, side * length / 2, side));
      if (controls.length) {
        body.name = 'metro-cab-interior';
        body.scale.x = METRO_CABS[train.model].width;
        root.add(batchMeshes(body));
      }
      this.prepareDoors(details.doors, train);
      return { root, controls, details, doors: details.doors };
    }
    return this.createFallbackCar(train, root, body, length, centers, width / 2, westCab, eastCab);
  }

  private createFreightCar(train: MetroPhysics, index: number, cargoKind: RailCargo | undefined, drivingCab: boolean, freight: RailFreight, detailed: boolean) {
    const root = new Group(), controls: CabControls[] = [];
    const length = train.vehicleLengths[index];
    const doors: MetroDoors = { panels: [], centers: [], halfWidth: 0, position: 0 };
    if (cargoKind) {
      root.name = `rail-freight-wagon-${index + 1}`;
      const reinforced = train.reinforcedWagon(index);
      if (!detailed) {
        root.add(createWagonModel(cargoKind, length, freight.load, false, false, reinforced));
        return { root, controls, doors };
      }
      const detail = createWagonModel(cargoKind, length, freight.load, true, true, reinforced);
      const distant = createWagonModel(cargoKind, length, freight.load, false, false, reinforced);
      distant.visible = false;
      root.add(detail, distant);
      return { root, controls, doors, wheelsets: detail.getObjectsByProperty('name', 'rail-wheelset') as Group[], wagonLod: true as const };
    }
    root.name = 'rail-freight-locomotive';
    const { root: model, lamps, wheelsets } = createLocomotiveModel(freight.model ?? 'atlas', length,
      this.line.geometry.supply, train.tuning, drivingCab, detailed, detailed);
    root.add(model);
    if (drivingCab) {
      const interior = new Group();
      for (const side of [-1, 1]) controls.push(this.createCab(root, interior, side * length / 2, side));
      root.add(batchMeshes(interior));
    }
    return { root, controls, doors, locomotiveLamps: lamps, wheelsets };
  }

  private createFallbackCar(train: MetroPhysics, root: Group, body: Group, length: number, centers: number[], halfWidth: number, westCab: boolean, eastCab: boolean) {
    const { bodyColor, color, roofColor, stripeStyle } = train.tuning;
    const model = train.model, profile = metroCarProfiles[model];
    const white = new MeshStandardMaterial({ color: bodyColor || profile.body, roughness: .5, metalness: .17 });
    const dark = new MeshStandardMaterial({ color: 0x202d37, roughness: .76 });
    const roofTint = roofColor || METRO_ROOF_COLORS[model];
    const roof = roofTint ? new MeshStandardMaterial({ color: roofTint, roughness: .52, metalness: .22 }) : dark;
    const teal = stripeStyle === 'plain' ? white : new MeshStandardMaterial({ color: color || profile.band, metalness: .18, roughness: .58 });
    const window = new MeshStandardMaterial({ color: 0x233c4e, roughness: .32, metalness: .29, emissive: 0x152839, emissiveIntensity: .55 });
    const interior = train === this.train;
    window.transparent = true;
    window.opacity = interior ? .38 : .68;
    window.depthWrite = false;
    const seats = new MeshStandardMaterial({ color: profile.seats, roughness: .72, emissive: profile.seats, emissiveIntensity: .22 });
    const lining = new MeshStandardMaterial({ color: profile.interior, emissive: profile.interior, emissiveIntensity: .23 });
    for (const material of [white, teal]) {
      material.emissive.copy(material.color);
      material.emissiveIntensity = .115;
    }
    const lights = new MeshBasicMaterial({ color: model === 'steel' || model === 'vintage' ? 0xffe2a8 : 0xe5faff });
    const lamps: MetroLamps[] = [];
    const controls: CabControls[] = [];
    const lower = profile.lower !== profile.body && !bodyColor ? new MeshStandardMaterial({ color: profile.lower }) : white;
    for (const material of new Set([white, lower, teal, roof])) detailSurface(material, model === 'steel' ? 'steel' : 'paint');
    const first = -length / 2 + (eastCab ? METRO_NOSE_DEPTH[model] : 0);
    const last = length / 2 - (westCab ? METRO_NOSE_DEPTH[model] : 0);
    const middle = (first + last) / 2, span = last - first, top = model === 'express' ? 3.51 : 3.60;
    const left = -length / 2 + (eastCab ? cabPartitionDepth(model) : 0);
    const right = length / 2 - (westCab ? cabPartitionDepth(model) : 0);
    this.box(body, lower, 0, .92, middle, 2.88, .46, span);
    this.box(body, white, 0, top - .325, middle, 2.86, .12, span);
    const poleHeight = top - .39 - 1.15;
    const pole = interior ? new CylinderGeometry(.019, .019, poleHeight, 6, 1, true) : undefined;
    let backrest: BoxGeometry | undefined;
    if (interior) {
      this.box(body, lining, 0, top - .39, middle, 2.66, .014, span);
      saloonLights(body, lights, left, right, top - .39);
    }
    const cap = new BoxGeometry(2.9, .29, span, 1, 4);
    const vertices = cap.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      const t = (vertices.getY(i) + .145) / .29;
      vertices.setX(i, vertices.getX(i) * (1 - .13 * t ** 3));
    }
    cap.computeVertexNormals();
    const crown = new Mesh(cap, roof);
    crown.position.set(0, top - .145, middle);
    body.add(crown);
    this.box(body, dark, 0, .67, middle, 2.05, .48, span - .9);
    for (const cabSide of [-1, 1]) {
      const z = cabSide * length / 2;
      const cab = cabSide < 0 ? eastCab : westCab;
      if (cab) {
        const nose = createMetroNose(model, z, cabSide, white, dark, teal, { lower, interior: train === this.train, doubleStripe: stripeStyle === 'double' });
        const seam = z - cabSide * METRO_NOSE_DEPTH[model];
        for (const side of [-1, 1]) this.box(body, white, side * 1.389, 2.22, seam, .124, 2.21, .074);
        this.box(body, roof, 0, top - .16, seam, 2.78, .29, .062);
        if (interior) {
          const partition = cabSide < 0 ? left : right;
          for (const side of [-1, 1]) this.box(body, white, side * .93, 2.18, partition, .95, 2.14, .08);
          this.box(body, dark, 0, 1.62, partition, .92, .98, .08);
          this.box(body, window, 0, 2.66, partition, .92, 1.10, .06);
          const desk = new Group(); desk.name = 'metro-cab-interior'; desk.scale.x = this.cabProfile.width;
          controls.push(this.createCab(root, desk, z, cabSide));
          root.add(batchMeshes(desk));
        }
        root.add(nose.root, nose.glazing);
        lamps.push(nose.lamps);
        continue;
      }
      this.box(body, dark, 0, 3.225, z - cabSide * .045, 2.88, .27, .09);
      for (const side of [-1, 1]) this.box(body, dark, side * 1.066, 2.11, z - cabSide * .045, .768, 1.98, .09);
    }
    // Keep the leaf transforms rigid and cut the glazing aperture into the shared mesh.
    const frame = new Group(), depth = halfWidth - .008;
    this.box(frame, white, 0, -.5, 0, 1, .93, depth);
    this.box(frame, white, 0, .925, 0, 1, .08, depth);
    for (const sign of [-1, 1]) {
      this.box(frame, white, 0, .425, sign * depth * .435, 1, .92, depth * .13);
      this.box(frame, white, 0, 0, sign * depth / 2, .8, 1.93, .01);
    }
    const frameGeometry = (batchMeshes(frame).children[0] as Mesh).geometry.scale(1, 1 / 1.93, 1 / depth);
    const doorParts = [
      { name: 'metro-sliding-doors', x: 1.463, y: 2.085, width: .07, height: 1.93, depth, material: white },
      { name: 'metro-door-windows', x: 1.463, y: 2.51, width: .035, height: .93, depth: depth * .75, material: window },
      { name: 'metro-door-trim', x: 1.51, y: 1.82, width: .03, height: .12, depth: halfWidth - .02, material: teal },
    ];
    if (stripeStyle === 'double') doorParts.push({ name: 'metro-door-stripe-1', x: 1.51, y: 1.64, width: .03, height: .055, depth: halfWidth - .02, material: teal });
    const { bank, indicator } = doorBank(root, centers, halfWidth * 2, 3.19, interior);
    const fixedDoors = new Group(), doorGeometry = new BoxGeometry();
    const panels = doorParts.map(({ name, material, x, ...size }) => {
      const mesh = new InstancedMesh(name === 'metro-sliding-doors' ? frameGeometry : doorGeometry, material, centers.length * 2);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      bank.add(mesh);
      const fixedGeometry = mesh.geometry.clone();
      for (const z of centers) for (const direction of [-1, 1]) {
        const panel = new Mesh(fixedGeometry, material);
        panel.position.set(x, size.y, z + direction * halfWidth / 2);
        panel.scale.set(size.width, size.height, size.depth);
        fixedDoors.add(panel);
      }
      return { mesh, x: -x, ...size };
    });
    const doors: MetroDoors = { bank, indicator, panels, centers, halfWidth, position: 0 };
    this.prepareDoors(doors, train);
    bank.add(batchMeshes(fixedDoors));
    for (const side of [-1, 1]) {
      for (const z of centers) {
        this.box(body, dark, side * 1.407, 3.185, z, .174, .274, halfWidth * 2);
        this.box(body, roof, side * 1.45, 1.12, z, .17, .056, halfWidth * 2 + .05);
        for (const sign of [-1, 1]) this.box(body, dark, side * 1.41, 2.1, z + sign * (halfWidth + .012), .142, 1.91, .028);
      }
      for (let i = 0; i <= centers.length; i++) {
        const start = i === 0 ? first : centers[i - 1] + halfWidth;
        const end = i === centers.length ? last : centers[i] - halfWidth;
        const span = end - start, center = (start + end) / 2;
        const lo = Math.max(start, left), hi = Math.min(end, right);
        const bay = hi - lo, seatCenter = (lo + hi) / 2;
        if (pole && (bay > .5 || i > 0 && i < centers.length)) {
          const posts = bay > .5 ? [lo + .1, hi - .1] : [seatCenter];
          for (const z of posts) {
            const post = new Mesh(pole, lining);
            post.position.set(side * .84, 1.15 + poleHeight / 2, z);
            body.add(post);
          }
          if (posts.length === 2) {
            const rail = new Mesh(pole, lining);
            rail.rotation.x = Math.PI / 2;
            rail.scale.y = (posts[1] - posts[0]) / poleHeight;
            rail.position.set(side * .84, 2.96, seatCenter);
            body.add(rail);
          }
        }
        if (span < .53) {
          this.box(body, white, side * 1.385, 2.22, center, .13, 2.2, span);
          continue;
        }
        const sill = profile.sill, upper = profile.windowTop;
        this.box(body, lower, side * 1.385, (sill + 1.12) / 2, center, .13, sill - 1.12, span);
        this.box(body, white, side * 1.385, (upper + 3.32) / 2, center, .13, 3.32 - upper, span);
        const windows = Math.ceil(span / (model === 'steel' ? 1.62 : model === 'vista' ? 3.8 : 2.9));
        for (let j = 0; j < windows; j++) {
          const pitch = span / windows, z = start + pitch * (j + .5);
          for (const sign of [-1, 1]) {
            this.box(body, white, side * 1.385, (sill + upper) / 2, z + sign * (pitch / 2 - .034), .13, upper - sill, .068);
            this.box(body, dark, side * 1.39, (sill + upper) / 2, z + sign * (pitch / 2 - .077), .114, upper - sill, .02);
          }
          this.box(body, window, side * 1.39, (sill + upper) / 2, z, .04, upper - sill + .01, pitch - .16);
        }
        const seatLength = bay - .32;
        if (interior && seatLength > .55) {
          const count = seatLength < .86 ? 1 : 2 * Math.round(seatLength / .98), pitch = seatLength / count;
          this.box(body, dark, side * 1.13, 1.31, seatCenter, .34, .32, seatLength - .04);
          this.box(body, seats, side * 1.1, 1.53, seatCenter, .43, .12, seatLength);
          for (let j = 0; j < count; j++) {
            const pad = new Mesh(backrest ??= new BoxGeometry(.096, .434, 1), seats);
            pad.position.set(side * 1.248, 1.79, lo + .16 + (j + .5) * pitch);
            pad.scale.z = pitch - .022;
            pad.rotation.z = -side * .08;
            body.add(pad);
          }
        }
        if (model === 'steel') for (const y of [1.28, 1.40, 1.52, 3.03]) this.box(body, roof, side * 1.455, y, center, .025, .045, span - .06);
        if (stripeStyle !== 'plain') this.box(body, teal, side * 1.438, 1.82, center, .035, .12, span);
        if (stripeStyle === 'double') this.box(body, teal, side * 1.438, 1.64, center, .029, .055, span);
      }
      if (train.maglev) continue;
      const truck = new Group();
      truck.name = 'rail-bogie';
      truck.position.z = side * length * RAIL_BOGIE_FRACTION;
      this.box(truck, dark, 0, .58, 0, 2.05, .22, 2.15);
      for (const x of [-railOffset, railOffset]) for (const z of [-.8, .8]) {
        const wheel = new Mesh(new CylinderGeometry(.37, .37, .165, 12).rotateZ(Math.PI / 2), dark);
        wheel.position.set(x, .37, z); truck.add(wheel);
      }
      root.add(batchMeshes(truck));
    }
    if (train.maglev) root.add(maglevSuspension(first, last, lower, teal, false));
    root.add(batchMeshes(body));
    return { root, controls, doors, details: { doors, lamps, wheelsets: [] } };
  }

  private prepareDoors(doors: MetroDoors, train: MetroPhysics): void {
    this.updateDoors(doors, 1);
    for (const { mesh } of doors.panels) {
      mesh.computeBoundingSphere();
      if (inwardDoors(doors.centers)) mesh.boundingSphere!.radius += doors.halfWidth;
    }
    this.updateDoors(doors, train.doorPosition);
  }

  private createCab(root: Group, body: Group, front: number, side: number): CabControls {
    const profile = this.cabProfile;
    const deskZ = front - side * profile.deskDepth;
    const desk = new MeshStandardMaterial({ color: profile.desk, roughness: .68, emissive: profile.desk, emissiveIntensity: .26 });
    const bezel = new MeshStandardMaterial({ color: 0x1f2c34, roughness: .62, emissive: 0x1d2b38, emissiveIntensity: .54 });
    const ribs = new MeshStandardMaterial({ color: profile.trim, roughness: .7, emissive: 0x314753, emissiveIntensity: .35 });
    const red = new MeshBasicMaterial({ color: 0xd75046 });
    const door = new MeshBasicMaterial(), active = new MeshBasicMaterial(), protection = new MeshBasicMaterial();
    const seatZ = deskZ - side * 1.51;
    this.box(body, ribs, side * .23, 1.35, seatZ, .29, .38, .3);
    this.box(body, bezel, side * .23, 1.59, seatZ, .53, .16, .53);
    this.box(body, desk, side * .23, 1.97, seatZ - side * .24, .50, .72, .11);
    this.box(body, bezel, side * .23, 2.39, seatZ - side * .25, .39, .16, .115);
    for (const arm of [-1, 1]) {
      this.box(body, ribs, side * .23 + arm * .31, 1.74, seatZ, .047, .3, .065);
      this.box(body, bezel, side * .23 + arm * .31, 1.9, seatZ, .082, .063, .35);
    }
    for (let i = 0; i < 4; i++) {
      const x = -side * (.78 + i * .085);
      this.box(body, bezel, x, 2.09, deskZ - side * .18, .069, .04, .16);
      this.box(body, ribs, x, 2.12, deskZ - side * .19, .049, .04, .08).rotation.x = (i % 2 ? 1 : -1) * .19;
    }
    this.box(body, desk, 0, 1.91, deskZ, 2.63, .32, .77);
    this.box(body, ribs, 0, 2.035, deskZ - side * .385, 2.6, .08, .055);
    this.box(body, bezel, 0, 2.115, deskZ + side * .07, 1.49, .12, .46);
    this.instruments.forEach(({ material }, index) => {
      const screen = new Mesh(new PlaneGeometry(.64, .32), material);
      const x = (index ? -.37 : .37) * side;
      const frame = this.box(body, bezel, x, 2.239, deskZ + side * .07, .701, .366, .085);
      frame.rotation.set(-Math.PI / 2 + .54, side > 0 ? Math.PI : 0, 0, 'YXZ');
      screen.rotation.copy(frame.rotation);
      screen.position.copy(frame.position);
      screen.translateZ(.044);
      body.add(screen);
      for (let i = -3; i <= 3; i++) {
        this.box(body, ribs, x + i * .092, 2.18, deskZ - side * .128, .072, .021, .045);
      }
    });
    if (profile === METRO_CABS.standard) {
      for (const across of [-1, 1]) {
        this.box(body, desk, across * 1.26, 2.07, deskZ, .11, .54, .80);
        this.box(body, ribs, across * 1.21, 2.35, deskZ, .055, .045, .82);
      }
      this.box(body, bezel, 0, 3.24, deskZ, 1.92, .12, .11);
      this.box(body, ribs, side * .7, 1.87, deskZ - side * .39, .96, .035, .032);
    }
    const leverSide = side * .96;
    this.box(body, bezel, leverSide, 2.08, deskZ, .43, .075, .48);
    for (let i = 0; i < 6; i++) this.box(body, ribs, leverSide + .13, 2.126, deskZ + (i - 2.5) * .063, .076, .014, .027);
    const lever = new Group();
    lever.name = 'metro-cab-lever';
    lever.position.set((leverSide - .065) * profile.width, 2.111, deskZ - side * .055);
    lever.scale.x = profile.width;
    this.box(lever, ribs, 0, .104, 0, .046, .21, .048);
    this.box(lever, bezel, 0, .215, 0, .19, .078, .083);
    root.add(batchMeshes(lever));
    for (const [index, lamp] of [active, door, protection].entries()) {
      this.box(body, bezel, -side * (.84 + index * .129), 2.103, deskZ + side * .2, .113, .1, .125);
      this.box(body, lamp, -side * (.84 + index * .129), 2.158, deskZ + side * .2, .077, .02, .074);
    }
    const emergency = new Mesh(new CylinderGeometry(.073, .079, .066, 16), red);
    emergency.position.set(-side * 1.12, 2.15, deskZ - side * .14);
    body.add(emergency);
    return { lever, side, door, protection, active };
  }

  private box(root: Group, material: Material, x: number, y: number, z: number,
    width: number, height: number, length: number, segments = 1): Mesh {
    const mesh = new Mesh(new BoxGeometry(width, height, length, segments), material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }

  dispose(): void {
    this.stationRequest?.abort();
    this.stationRequest = undefined;
    this.stationKit?.dispose();
    this.stationKit = undefined;
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    this.interiorLight.removeFromParent();
    this.beam.removeFromParent();
    this.beam.target.removeFromParent();
    this.beam.dispose();
    this.interiorLight.dispose();
    this.resetTraffic();
    if (this.root) disposeAircraftObject(this.root);
    this.kit = undefined;
    this.root = undefined;
    this.formation = undefined;
    this.linkChunks.clear();
    this.chunks.clear();
    this.airportTracks.clear();
    this.yardTrack = undefined;
    this.airportPlatforms = undefined;
    this.instruments = [];
  }
}

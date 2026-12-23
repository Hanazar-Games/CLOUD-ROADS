import {
  Box3, BoxGeometry, CanvasTexture, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Quaternion, SpotLight, SRGBColorSpace, type Material, type Scene,
} from 'three';
import { disposeAircraftObject } from '../aviation/aircraft-models.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { RAIL_ORIGIN, RAIL_ROTATION, railLocal, railPose } from './RailFrame';
import { AIRPORT_PLATFORM_COUNT, CATENARY_MAST_OFFSET, TUNNEL_CEILING, TUNNEL_HALF_WIDTH, TUNNEL_ROOF, type MetroLine, type MetroStation, type RailDepot } from './MetroLine';
import { AIRPORT_METRO_MODELS, DEFAULT_METRO_CONSIST, DEFAULT_METRO_MODEL, DEFAULT_RAIL_FREIGHT, DEFAULT_RAIL_TUNING, FREIGHT_LOCOMOTIVE_LENGTH, FREIGHT_MODELS, METRO_MODELS,
  METRO_CABS, METRO_COUPLER_GAP, METRO_NOSE_DEPTH, METRO_ROOF_COLORS, RAIL_BOGIE_FRACTION, RAIL_CARGO_TYPES, carDoors, freightForSupply,
  type FreightModelId, type MetroConsist, type MetroModelId, type RailCargo, type RailControls, type RailFreight, type RailKind, type RailRoute, type RailTuning } from './MetroConfig';
import { MetroPhysics } from './MetroPhysics';
import { bendPlatformMeshes, MetroStationKit, platformSupports } from './MetroStationKit';
import { createBallastProfile, createConcreteSleeper, createRailProfile } from './RailTrackGeometry';
import { airportRailTunnel } from './AirportRailTunnel';
import { MetroAutopilot } from './MetroAutopilot';
import { createCabDisplay, updateCabDisplay, type CabDisplay } from './MetroCabDisplay';
import { doorBank, MetroCarKit, metroCarProfiles, type MetroCarDetails, type MetroDoors } from './MetroCarKit';
import { createMetroNose, setMetroLampDirection, type MetroLamps } from './MetroNose';
import { addRailPantograph, createLocomotiveModel, createStagedMetroCar, createWagonModel, type LocomotiveAppearance } from './RailVehicleModel';
import { runtimeLog } from '../debug/RuntimeLog';
import { createFlyoverTracks, createRailBridge, createRailTurnout, updateRailBridgeClearance } from './RailInfrastructure';
import type { RoadCorridor } from '../road/RoadCorridor';

const railOffset = .7175;
const signWidth = 5.7;
const RAIL_CHUNK_METRES = 768;
const mainBallast = [0x68706c, 0x747872, 0x5d6764];
const depotBallast = [0x747367, 0x817c6e, 0x646a65];
const AIRPORT_FREIGHT_LOADS = [
  ['containers', 'refrigerated', 'grain'], ['ore', 'coal', 'steel'], ['timber', 'machinery', 'containers'],
  ['tank', 'machinery', 'steel'], ['vehicles', 'refrigerated', 'timber'],
] satisfies readonly RailCargo[][];
const npcFleet = ['standard', 'coastal', 'rapid', 'intercity'] as const;
interface CabControls {
  lever: Group;
  side: number;
  door: MeshBasicMaterial;
  protection: MeshBasicMaterial;
  active: MeshBasicMaterial;
}
export class MetroWorld {
  train: MetroPhysics;
  private root?: Group;
  private readonly chunks = new Map<number, Group>();
  private readonly airportTracks = new Map<number, Group>();
  private airportPlatforms?: Group;
  private streamIndex = -Infinity;
  private npc?: { train: MetroPhysics; driver: MetroAutopilot; root?: Group; siding: number; lamps: MetroLamps[] };
  private lastSiding = -1;
  private formation?: Group;
  private cars: {
    root: Group; bogies: Object3D[]; controls: CabControls[]; doors: MetroDoors; details?: MetroCarDetails;
    locomotiveLamps?: LocomotiveAppearance['lamps']; wheelsets?: Group[]; wagonLod?: true;
  }[] = [];
  private couplers: Group[] = [];
  private instruments: CabDisplay[] = [];
  private readonly panelMatrix = new Matrix4();
  private readonly inverseBody = new Quaternion();
  private readonly cabin = new Box3();
  private readonly interiorLight = new PointLight(0xe5f6ff, 0, 7, 1.6);
  private readonly beam = new SpotLight(0xfff1d8, 0, 115, .32, .72, 1.55);
  private kit?: MetroCarKit;
  private stationKit?: MetroStationKit;
  private stationRequest?: AbortController;
  private modelRequest?: AbortController;
  private selectedModel: MetroModelId;
  private roadCorridor?: RoadCorridor;

  constructor(private readonly scene: Scene, readonly elevation: number, readonly line: MetroLine,
    consist: MetroConsist = DEFAULT_METRO_CONSIST, model = DEFAULT_METRO_MODEL, kind: RailKind = 'metro',
    private freightSetup: RailFreight = DEFAULT_RAIL_FREIGHT, controls: RailControls = 'simulation', public npcTraffic = true,
    tuning: RailTuning = DEFAULT_RAIL_TUNING) {
    if (kind === 'freight') this.freightSetup = freightForSupply(freightSetup, line.geometry.supply);
    this.train = new MetroPhysics(line, consist, kind === 'freight' ? this.freightSetup : undefined, tuning, model);
    this.train.setControls(controls);
    this.selectedModel = model;
    this.beam.name = 'metro-headlight-beam';
  }

  get model(): MetroModelId { return this.selectedModel; }
  get cabProfile() { return METRO_CABS[this.train.freight ? DEFAULT_METRO_MODEL : this.model]; }
  get kind(): RailKind { return this.train.freight ? 'freight' : 'metro'; }
  get freight(): RailFreight { return this.freightSetup; }
  get hasDetailedModel(): boolean { return this.kit !== undefined; }
  get modelLoading(): boolean { return this.modelRequest !== undefined; }
  get opposingTrain(): MetroPhysics | undefined { return this.npc?.train; }

  updateRoadClearance(corridor: RoadCorridor): void {
    this.roadCorridor = corridor;
    if (this.line.geometry.structure === 'viaduct' || this.line.geometry.flyovers) {
      this.root?.traverse(object => {
        if (object.name === 'rail-bridge') updateRailBridgeClearance(object, corridor, this.elevation);
      });
    }
  }

  surface(worldX: number, worldZ: number, ceiling = Infinity): number | undefined {
    const { x, z } = railLocal(worldX, worldZ);
    if (x < this.line.railStart) return;
    const limit = ceiling - this.elevation;
    const pedestrian = this.line.pedestrianSurface(x, z, this.train.length, limit);
    const road = this.line.roadSurface(x, z), roof = this.line.roofSurface(x, z);
    const relative = Math.max(pedestrian ?? -Infinity, road !== undefined && road <= limit ? road : -Infinity, roof !== undefined && roof <= limit ? roof : -Infinity);
    if (relative !== -Infinity) return this.elevation + relative;
  }

  entrance(station: MetroStation) {
    const access = this.line.stationAccess(station);
    return railPose({ x: station.x, y: this.elevation + access.startY, z: access.startZ, heading: Math.PI });
  }

  platform(station: MetroStation, lane = 0) {
    const platform = this.line.platform(station, lane);
    let heading = lane > 0 ? Math.PI : 0;
    if (lane === 0 && this.line.inTunnel(station.x)) {
      const { end } = this.line.stationRamp(station);
      heading = Math.PI / 2 + Math.atan2(this.line.platform(station, lane, end).z - platform.z, end - station.x);
    }
    return railPose({ x: station.x, y: this.elevation + platform.y, z: platform.z, heading });
  }

  sheltered(worldX: number, y: number, worldZ: number): boolean {
    const { x, z } = railLocal(worldX, worldZ);
    const roof = this.line.roofSurface(x, z);
    return roof !== undefined && y < this.elevation + roof - 1.25 && y >= this.elevation + this.line.railY(x) - 1;
  }

  constrainWalker(body: { x: number; y: number; z: number }, previousX: number): boolean {
    const { x, z } = railLocal(body.x, body.z);
    const ramp = this.line.rampAt(x);
    if (!ramp || Math.abs(z - ramp.z) > ramp.halfWidth + .5) return false;
    const height = body.y - this.elevation, floor = this.line.rampHeight(x);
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
    if (!this.line.geometry.mainOnly) root.add(this.createTrack('yard', 0, this.line.yardStart, this.line.turnout), this.createYard());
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
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    this.selectedModel = model;
    this.train.model = model;
    this.kit = undefined;
    if (!this.root || this.train.freight) return;
    this.buildFormation(this.root);
    this.loadModel(this.root);
  }

  private loadModel(root: Group): void {
    if (typeof document === 'undefined' || this.train.freight) return;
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
    const previous = this.train;
    const changeKind = kind !== this.kind;
    const oldFreight = this.freightSetup;
    this.freightSetup = freight;
    const sameConsist = consist.carLength === previous.consist.carLength && consist.cars === previous.consist.cars && consist.doors === previous.consist.doors;
    const sameFreight = freight.wagons === oldFreight.wagons && freight.wagonLength === oldFreight.wagonLength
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
    this.train.lane = previous.lane;
    this.train.resetAt(previous.x, previous.route);
    this.train.direction = previous.direction;
    this.invalidateStations();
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
    if (this.formation) disposeAircraftObject(this.formation);
    this.kit?.beginFormation();
    this.formation = new Group();
    this.formation.name = 'metro-train-and-platforms';
    this.instruments = typeof document === 'undefined' ? [] : ([createCabDisplay('speed', this.model), createCabDisplay('controls', this.model)]
      .filter((display): display is CabDisplay => display !== undefined));
    const count = this.train.vehicleLengths.length;
    const wagonTemplates = new Map<RailCargo, ReturnType<MetroWorld['createFreightCar']>>();
    this.cars = Array.from({ length: count }, (_, i) => {
      const cargo = this.train.cargos[i];
      if (!cargo) return this.createCar(i, i === 0, i === count - 1);
      const template = wagonTemplates.get(cargo);
      if (template) {
        const root = template.root.clone();
        root.name = `rail-freight-wagon-${i + 1}`;
        return { ...template, root, wheelsets: root.getObjectsByProperty('name', 'rail-wheelset') as Group[] };
      }
      const wagon = this.createFreightCar(i, cargo, false, this.train.freight!);
      wagonTemplates.set(cargo, wagon);
      return wagon;
    }).map(car => ({ ...car, bogies: car.root.getObjectsByProperty('name', 'rail-bogie') }));
    this.couplers = this.createCouplers(count - 1);
    this.formation.add(...this.cars.map(car => car.root), ...this.couplers);
    root.add(this.formation);
  }

  update(origin: { x: number; z: number }, position: { x: number; y: number; z: number }): void {
    const viewer = { ...railLocal(position.x, position.z), y: position.y };
    const { x, y, z } = viewer, { airport } = this.line;
    const near = x >= this.line.railStart - 1500 && Math.abs(y - this.elevation - this.line.datum(x)) < 1750
      && (Math.abs(z - this.line.centerZ(x)) < 1500 || x >= airport.start - 1500 && x <= airport.join + 1500
        && Math.abs(z - this.line.centerZ(x, 'airport')) < 1550);
    if (!this.root && near) this.load();
    if (!this.root) return;
    this.root.visible = near;
    this.root.position.set(RAIL_ORIGIN.x - origin.x, this.elevation, RAIL_ORIGIN.z - origin.z);
    if (!near) return;
    this.stream(viewer.x);
    this.streamAirport(viewer.x, viewer.z);
    for (const section of this.airportTracks.values()) for (const track of section.children) this.updateTrackDetail(track, viewer);
    for (const chunk of this.chunks.values()) for (const track of chunk.children) this.updateTrackDetail(track, viewer);
    if (this.npc && Math.abs(viewer.x - this.npc.train.x) < 2600) {
      const { train } = this.npc;
      const models = (this.npc.root ??= this.createNpcFormation(train, this.npc.lamps)).children;
      setMetroLampDirection(this.npc.lamps, train.direction);
      for (let i = 0; i < models.length; i++) this.placeVehicle(models[i], train, train.carTrack(i));
      this.npc.root.visible = true;
    } else if (this.npc?.root) {
      this.npc.root.visible = false;
    }
    for (const display of this.instruments) updateCabDisplay(display, this.train);
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const offset = this.train.carOffset(i);
      car.root.visible = Math.abs(viewer.x - this.train.x - offset) < 1700;
      if (!car.root.visible) continue;
      const frame = this.train.carFrame(i);
      this.placeVehicle(car.root, this.train, frame.body);
      if (car.wagonLod) {
        const { x, y, z } = car.root.position, [near, far] = car.root.children;
        const distanceSquared = (viewer.x - x) ** 2 + (viewer.y - this.elevation - y) ** 2 + (viewer.z - z) ** 2;
        near.visible = distanceSquared < (near.visible ? 120 : 105) ** 2;
        far.visible = !near.visible;
      }
      if (!car.wagonLod || car.root.children[0].visible) {
        if (!this.train.derailed) {
          this.inverseBody.copy(car.root.quaternion).invert();
          for (const truck of car.bogies) {
            const point = truck.position.z < 0 ? frame.front : frame.rear;
            truck.position.set(point.x, point.y, point.z).sub(car.root.position).applyQuaternion(this.inverseBody);
            truck.rotation.set(point.pitch, -point.heading, 0, 'YXZ');
            truck.quaternion.premultiply(this.inverseBody);
          }
        }
        if (car.wheelsets) for (const wheelset of car.wheelsets) wheelset.rotation.x = -this.train.x / .40;
      }
      if (car.locomotiveLamps) for (const { side, white, red } of car.locomotiveLamps) {
        const outerEnd = side < 0 ? i === this.cars.length - 1 : i === 0;
        white.visible = outerEnd && side === -this.train.direction;
        red.visible = outerEnd && side === this.train.direction;
      }
      for (const { lever, side, door, protection, active } of car.controls) {
        lever.rotation.x = side * this.train.notch * .44 / this.train.maxNotch;
        door.color.setHex(this.train.locked ? 0xf4bd6f : 0x486265);
        protection.color.setHex(this.train.emergency ? 0xff7569 : this.train.protectionBrake ? 0xf4bd6f : 0x543d43);
        active.color.setHex(side === -this.train.direction ? 0x80ecc8 : 0x384e58);
      }
      if (car.details) {
        for (const wheel of car.details.wheelsets) wheel.rotation.x = -this.train.x / .42;
        setMetroLampDirection(car.details.lamps, this.train.direction);
      }
      if (car.doors.bank && car.doors.indicator) {
        car.doors.bank.scale.x = this.train.route === 'airport' || this.train.mainLane === 0 ? 1 : -1;
        const open = this.train.doors && this.train.doorPosition === 1;
        car.doors.indicator.color.setHex(open ? 0x57ffd0 : this.train.locked ? 0xffa529 : 0x33484b);
      }
      if (car.doors.position !== this.train.doorPosition) this.updateDoors(car.doors, this.train.doorPosition);
    }
    for (let i = 0; i < this.couplers.length; i++) {
      const offset = this.train.couplerOffset(i), coupler = this.couplers[i];
      coupler.visible = Math.abs(viewer.x - this.train.x - offset) < 1700;
      if (!coupler.visible) continue;
      const a = this.train.carTrack(i, this.train.vehicleLengths[i] / 2), b = this.train.carTrack(i + 1, -this.train.vehicleLengths[i + 1] / 2);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      this.placeVehicle(coupler, this.train, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2,
        heading: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) });
      coupler.scale.z = Math.hypot(dx, dy, dz) / METRO_COUPLER_GAP;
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
    light.color.setHex(this.model === 'vintage' ? 0xffdbaf : 0xe3f5ff);
    light.position.set(0, 3.045, cab ? -this.train.direction * (half - this.cabProfile.eyeDepth) : 0);
    light.intensity = cab ? 1.25 : 4.1;
    this.cabin.min.set(-1.42, 1.1, -half);
    this.cabin.max.set(1.42, 3.32, half);
    car.root.updateWorldMatrix(true, false);
    return { bounds: this.cabin, matrixWorld: car.root.matrixWorld };
  }

  private cabSheltered(index: number, side: number): boolean {
    const p = this.train.carTrack(index, -side * (this.train.vehicleLengths[index] / 2 - .2));
    const roof = this.line.roofSurface(p.x, p.z);
    return roof !== undefined && p.y + 2.5 < roof - 1.25;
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

  private updateTrackDetail(track: Object3D, viewer: { x: number; z: number }): void {
    if (track.userData.railPoints) {
      const { start, end, lane, route, id } = track.userData.railPoints;
      const train = this.train;
      const occupied = train.lane === lane && (train.route === 'main' || train.route === route)
        && train.x + train.length / 2 + 3 >= start && train.x - train.length / 2 - 3 <= end;
      const diverging = route === 'airport' ? train.route === route && train.lane === id
        : route === 'depot' ? train.mainLane === lane && train.depot?.id === id && (!occupied || train.route === route)
        : occupied ? train.route === route : train.sidingSelected;
      const lever = track.getObjectByName('rail-points-lever');
      if (lever) lever.rotation.z = diverging ? -.45 : .45;
      track.getObjectByName('rail-points-blades')!.position.x = (route === 'siding' && lane === 0 ? -1 : 1) * (diverging ? .082 : -.027);
      const indicator = track.getObjectByName('rail-points-indicator') as Mesh<BoxGeometry, MeshBasicMaterial> | undefined;
      indicator?.material.color.setHex(diverging ? 0xf3c271 : 0x81ddc0);
      return;
    }
    const { railLane, railEnd, railRoute } = track.userData;
    if (typeof railLane !== 'number') return;
    const close = Math.max(track.position.x - viewer.x, viewer.x - railEnd, 0) < 180;
    const across = Math.abs(viewer.z - this.line.centerZ(viewer.x, railRoute, railLane));
    const detailed = close && across < 22;
    for (const name of ['rail-detailed-profile', 'rail-track-fasteners', 'rail-drainage-channels', 'rail-third-rail-insulators']) {
      const mesh = track.getObjectByName(name);
      if (mesh) mesh.visible = detailed;
    }
    const far = track.getObjectByName('rail-distant-profile'), sleepers = track.getObjectByName('rail-track-sleepers');
    if (far) far.visible = !detailed;
    if (sleepers) sleepers.visible = close && across < 85;
  }

  private placeVehicle(object: Object3D, train: MetroPhysics, point: ReturnType<MetroLine['track']>): void {
    object.position.set(point.x, point.y, point.z);
    object.rotation.set(point.pitch, -point.heading, 0, 'YXZ');
    if (train.derailed) {
      object.position.z += train.derailSide * 1.75;
      object.rotation.z = train.derailSide * .23;
    }
  }

  private stream(x: number): void {
    const index = Math.max(0, Math.floor((x - this.line.railStart) / RAIL_CHUNK_METRES));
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
      const start = this.line.railStart + id * RAIL_CHUNK_METRES, end = start + RAIL_CHUNK_METRES;
      for (let lane = 0; lane < this.line.trackCount; lane++) {
        const begin = lane ? Math.max(start, this.line.parallelStart) : start;
        if (begin < end) chunk.add(this.createTrack('main', lane, begin, end));
      }
      for (const station of this.line.stationsIn(start, end - .001)) {
        chunk.add(this.createStation(station));
        if (this.line.isCoveredStation(station.id) && (station.x < this.line.underpass.start || station.x > this.line.underpass.end))
          chunk.add(this.createTunnel(station));
      }
      for (const siding of this.line.passingSidingsIn(start, end)) {
        const [open, close] = this.line.passingTrackExtent(siding);
        const begin = Math.max(start, open), finish = Math.min(end, close);
        if (begin < finish) chunk.add(this.createTrack('main', 1, begin, finish));
      }
      for (const branch of this.line.branchesIn(start, end - .001)) {
        const [open, close] = this.line.branchTrackExtent(branch);
        for (const lane of this.line.trackCount > 1 ? [0, this.line.trackCount - 1] : [0]) {
          const begin = Math.max(start, open), finish = Math.min(end, close);
          if (begin < finish) chunk.add(this.createTrack('siding', lane, begin, finish));
          for (const x of [open, close]) if (x >= start && x < end) chunk.add(createRailTurnout(this.line, x, lane, branch));
        }
      }
      for (const depot of this.line.depotsIn(start, end)) {
        for (let lane = 0; lane < this.line.trackCount; lane++) {
          for (const [open, close] of this.line.depotTracks(depot, lane)) {
            const begin = Math.max(start, open), finish = Math.min(end, close);
            if (begin < finish) chunk.add(this.createTrack('depot', lane, begin, finish));
          }
          for (const x of [depot.start, depot.end]) {
            if (x >= start && x < end) chunk.add(createRailTurnout(this.line, x, lane, depot, 'depot'));
          }
        }
        if (depot.center >= start && depot.center < end) chunk.add(this.createServiceDepot(depot));
      }
      for (const flyover of this.line.flyoversIn(start, end - .001)) chunk.add(createFlyoverTracks(this.line, flyover.x, this.line.datum(flyover.x) + flyover.lowerY));
      const tunnel = airportRailTunnel(this.line, start, end);
      if (tunnel) chunk.add(tunnel);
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
      for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
        const exit = this.line.airportTrackEnd(lane), through = Math.min(end, exit);
        if (start < through) root.add(this.createTrack('airport', lane, start, through));
        if (start <= exit && exit < end) root.add(createRailTurnout(this.line, exit, this.line.airportMainLane(lane),
          { id: lane, start: airport.platformEnd, end: exit }, 'airport'));
      }
      this.airportTracks.set(index, root);
      this.root?.add(root);
    }
    if (Math.abs(x - airport.platformEnd) < 1650 && !this.airportPlatforms) {
      this.airportPlatforms = this.createAirportPlatforms();
      this.root?.add(this.airportPlatforms);
    }
    for (const platform of this.airportPlatforms?.children ?? []) {
      const lane = platform.userData.parkedLane;
      if (typeof lane === 'number') platform.visible = !(this.train.route === 'airport' && lane === this.train.lane);
      const detailLane = platform.userData.detailLane;
      if (typeof detailLane === 'number') platform.visible = Math.abs(x - (airport.platformEnd - 100)) < 350
        && Math.abs(z - (this.line.centerZ(airport.platformEnd, 'airport', detailLane) - 4.45)) < 22;
    }
  }

  private invalidateStations(): void {
    if (this.airportPlatforms) { disposeAircraftObject(this.airportPlatforms); this.airportPlatforms = undefined; }
    for (const chunk of this.chunks.values()) {
      for (const station of chunk.children.filter(node => node.name.startsWith('metro-station-'))) {
        const id = Number(station.name.slice('metro-station-'.length));
        disposeAircraftObject(station);
        chunk.add(this.createStation(this.line.stationAt(id)));
      }
    }
  }

  resetTraffic(): void {
    if (this.npc?.root) disposeAircraftObject(this.npc.root);
    this.npc = undefined;
    this.lastSiding = -1;
  }

  stepTraffic(dt: number): void {
    if (!this.npcTraffic) {
      if (this.npc) this.resetTraffic();
      return;
    }
    const depot = this.train.depot, padding = this.train.length / 2 + 500;
    const crossing = this.train.route === 'airport' && this.train.mainLane === 0
      && this.train.x >= this.line.airport.tunnelStart - padding && this.train.x <= this.line.airportJoin(this.train.lane) + padding;
    if (crossing || depot && this.train.x >= depot.start - padding && this.train.x <= depot.end + padding) {
      if (this.npc) this.resetTraffic();
      return;
    }
    const singleTrack = this.line.trackCount === 1;
    const driverDirection = this.train.direction;
    if (this.npc && (this.npc.siding >= 0
      ? Math.abs(this.train.x - this.line.stationX(this.npc.siding)) > 1700
      : (this.train.x - this.npc.train.x) * this.npc.train.direction < -1400)) {
      if (this.npc.root) disposeAircraftObject(this.npc.root);
      this.npc = undefined;
    }
    if (!this.npc) {
      const lane = singleTrack ? 1 : this.train.mainLane === 0 ? this.line.trackCount - 1 : 0;
      const station = this.line.nextStation(this.train.x + driverDirection * 270, driverDirection, lane)
        ?? this.line.nearestStation(this.train.x);
      if (singleTrack && (this.lastSiding === station.id || !this.line.passingSidingAt(station.id))) return;
      const standby = this.line.geometry.supply === 'none' ? { ...DEFAULT_RAIL_FREIGHT, model: 'delta' as const, wagons: 2 } : undefined;
      const train = new MetroPhysics(this.line, DEFAULT_METRO_CONSIST, standby, DEFAULT_RAIL_TUNING, npcFleet[station.id % npcFleet.length]);
      train.direction = driverDirection > 0 ? -1 : 1;
      train.lane = lane;
      train.resetAt(station.x - train.direction * (singleTrack ? 67 : 370));
      train.speed = singleTrack ? 4.1 : Math.min(13, train.permittedSpeed);
      const driver = new MetroAutopilot(train);
      driver.start(station);
      this.npc = { train, driver, lamps: [], siding: singleTrack ? station.id : -1 };
      if (singleTrack) this.lastSiding = station.id;
    }
    const train = this.npc.train;
    this.npc.driver.step(dt, singleTrack || train.direction < 0 && train.station?.id === 0);
    this.npc.train.step(dt);
  }

  private createNpcFormation(train: MetroPhysics, lamps: MetroLamps[]): Group {
    const root = new Group();
    root.name = 'metro-npc-train';
    const supply = this.line.geometry.supply;
    if (train.freight) {
      const wagon = createWagonModel(train.freight.cargo, train.freight.wagonLength, train.freight.load, false);
      const locomotive = createLocomotiveModel(train.freight.model ?? 'atlas', train.drivingCabLength, supply);
      root.add(wagon, wagon.clone(), locomotive.root);
      for (const { side, white, red } of locomotive.lamps) {
        white.visible = side < 0 && train.direction > 0;
        red.visible = side < 0 && train.direction < 0;
      }
    } else {
      root.add(createStagedMetroCar(train.model, train.consist, 1, false, lamps),
        createStagedMetroCar(train.model, train.consist, 0, supply === 'overhead'),
        createStagedMetroCar(train.model, train.consist, -1, false, lamps));
    }
    this.root?.add(root);
    return root;
  }

  private updateDoors(doors: MetroDoors, position: number): void {
    const travel = doors.halfWidth * (.5 + position);
    for (const { mesh, x, y, width, height, depth } of doors.panels) {
      const matrix = this.panelMatrix.makeScale(width, height, depth);
      for (const [index, center] of doors.centers.entries()) {
        mesh.setMatrixAt(index * 2, matrix.setPosition(x, y, center - travel));
        mesh.setMatrixAt(index * 2 + 1, matrix.setPosition(x, y, center + travel));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    doors.position = position;
  }

  private createCouplers(count: number): Group[] {
    if (count === 0) return [];
    const joint = new Group();
    joint.name = 'metro-coupler';
    const rubber = new MeshStandardMaterial({ color: 0x26323a, roughness: .94 });
    const metal = new MeshStandardMaterial({ color: 0x4d5a5f, metalness: .6, roughness: .53 });
    if (!this.train.freight) {
      this.box(joint, rubber, 0, 3.31, 0, 1.75, .22, METRO_COUPLER_GAP + .12);
      this.box(joint, metal, 0, 1.085, 0, 1.49, .13, METRO_COUPLER_GAP + .12);
      for (const side of [-1, 1]) this.box(joint, rubber, side * .835, 2.27, 0, .19, 2.3, METRO_COUPLER_GAP + .12);
      for (const z of [-.24, 0, .24]) {
        this.box(joint, rubber, 0, 3.44, z, 1.86, .13, .1);
        for (const side of [-1, 1]) this.box(joint, rubber, side * .91, 2.27, z, .08, 2.4, .1);
      }
    }
    if (this.train.freight) {
      this.box(joint, metal, 0, .76, 0, .49, .13, .25);
      for (const side of [-1, 1]) {
        this.box(joint, rubber, side * .41, .48, 0, .065, .065, METRO_COUPLER_GAP + .22);
        for (const end of [-1, 1]) this.box(joint, metal, side * .41, .48, end * METRO_COUPLER_GAP / 2, .10, .10, .10);
      }
    }
    this.box(joint, metal, 0, .64, 0, .38, .24, METRO_COUPLER_GAP + .26);
    batchMeshes(joint);
    return Array.from({ length: count }, (_, index) => index === 0 ? joint : joint.clone());
  }

  private createTrack(route: RailRoute, lane: number, start: number, end: number): Group {
    const root = new Group();
    root.name = route === 'depot' ? 'rail-depot-track' : route === 'siding' ? 'rail-siding-branch' : route === 'airport' ? `airport-rail-${lane + 1}` : route === 'yard' ? 'rail-yard-tracks'
      : lane === 0 ? 'metro-tracks' : this.line.trackCount === 1 ? 'rail-passing-siding' : `metro-parallel-${lane + 1}`;
    root.position.x = start;
    root.userData.railLane = lane; root.userData.railEnd = end; root.userData.railRoute = route;
    const boxes = new BoxGeometry();
    const steel = new MeshStandardMaterial({ color: 0x848f96, metalness: .55, roughness: .38, emissive: 0x1e2c35, emissiveIntensity: .3 });
    const timber = new MeshStandardMaterial({ color: route === 'yard' ? 0x615b51 : route === 'depot' ? 0x928a78 : 0x82908e, roughness: .94 });
    const ballast = new MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const ballastColor = new Color();
    const steps = Math.ceil((end - start) / 5);
    const path = [this.line.track(start, route, lane)];
    const append = (b: ReturnType<MetroLine['track']>) => {
      const a = path[path.length - 1];
      if (b.x - a.x > 1) {
        const x = (a.x + b.x) / 2;
        const dy = this.line.railY(x, route, lane) - (a.y + b.y) / 2;
        const dz = this.line.centerZ(x, route, lane) - (a.z + b.z) / 2;
        if (dy * dy + dz * dz > .007 ** 2) {
          append(this.line.track(x, route, lane));
          append(b);
          return;
        }
      }
      path.push(b);
    };
    for (let i = 1; i <= steps; i++) append(this.line.track(i === steps ? end : start + (end - start) * i / steps, route, lane));
    const spans = path.length - 1;
    const sleepers = Math.ceil((end - start) / (route === 'airport' ? 1 : .76));
    const rails = new InstancedMesh(createRailProfile(), steel, spans * 2);
    rails.name = 'rail-detailed-profile';
    const bed = new InstancedMesh(createBallastProfile(), ballast, spans);
    bed.name = 'rail-ballast-formation';
    const shades = route === 'depot' ? depotBallast : mainBallast;
    const ties = new InstancedMesh(route === 'airport' || route === 'yard' ? boxes : createConcreteSleeper(), timber, sleepers);
    ties.name = 'rail-track-sleepers';
    const clips = new InstancedMesh(boxes, steel, Math.ceil(sleepers / 2) * 4);
    clips.name = 'rail-track-fasteners';
    const drains = new InstancedMesh(boxes, timber, spans * 2);
    drains.name = 'rail-drainage-channels';
    const { separation, supply } = this.line.geometry;
    const bedWidth = route === 'main' ? Math.min(this.line.geometry.bedWidth, separation - .18) : this.line.geometry.bedWidth;
    const conductor = supply === 'none' ? undefined : new InstancedMesh(boxes,
      new MeshStandardMaterial({ color: supply === 'third' ? 0x615747 : 0x485962, roughness: .51, metalness: .35 }), spans);
    if (conductor) conductor.name = supply === 'overhead' ? 'rail-overhead-wire' : 'rail-third-rail';
    const cover = supply === 'third' ? new InstancedMesh(boxes, new MeshStandardMaterial({ color: 0xbd9c55, roughness: .67 }), spans) : undefined;
    if (cover) cover.name = 'rail-third-rail-cover';
    const insulators = cover ? new InstancedMesh(boxes, new MeshStandardMaterial({ color: 0x817169, roughness: .51 }), spans) : undefined;
    if (insulators) insulators.name = 'rail-third-rail-insulators';
    const hardwareSide = route === 'main' && lane > 0 && lane === this.line.trackCount - 1 ? -1 : 1;
    const thirdRailSide = hardwareSide * 1.29;
    const poleCount = Math.floor((end - start) / 47);
    const poles = supply === 'overhead' && poleCount ? new InstancedMesh(boxes, steel, poleCount * 4) : undefined;
    const hangers = poles ? new InstancedMesh(boxes, steel, poleCount * 2) : undefined;
    if (poles && hangers) {
      poles.name = 'rail-catenary-poles'; poles.count = 0;
      hangers.name = 'rail-catenary-hangers'; hangers.count = 0;
    }
    const matrix = new Object3D();
    let cachedTrack: ReturnType<MetroLine['track']> | undefined;
    const pointAt = (x: number) => cachedTrack?.x === x ? cachedTrack : (cachedTrack = this.line.track(x, route, lane));
    const put = (mesh: InstancedMesh, slot: number, x: number, across: number, y: number, w: number, h: number, len: number) => {
      const track = pointAt(x);
      matrix.position.set(track.x - start + across * Math.cos(track.heading), track.y + y, track.z + across * Math.sin(track.heading));
      matrix.rotation.set(track.pitch, -track.heading, 0, 'YXZ');
      matrix.scale.set(w, h, len);
      matrix.updateMatrix();
      mesh.setMatrixAt(slot, matrix.matrix);
    };
    const span = (mesh: InstancedMesh, slot: number, a: ReturnType<MetroLine['track']>, b: ReturnType<MetroLine['track']>,
      across: number, height: number, width: number, thickness: number) => {
      const ax = a.x + across * Math.cos(a.heading), az = a.z + across * Math.sin(a.heading);
      const bx = b.x + across * Math.cos(b.heading), bz = b.z + across * Math.sin(b.heading);
      const dx = bx - ax, dz = bz - az, dy = b.y - a.y;
      matrix.position.set((ax + bx) / 2 - start, (a.y + b.y) / 2 + height, (az + bz) / 2);
      matrix.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), -Math.atan2(dx, -dz), 0, 'YXZ');
      matrix.scale.set(width, thickness, Math.hypot(dx, dz, dy) + .028);
      matrix.updateMatrix();
      mesh.setMatrixAt(slot, matrix.matrix);
    };
    for (let i = 0; i < spans; i++) {
      const left = path[i], right = path[i + 1], x = (left.x + right.x) / 2;
      const length = Math.hypot(right.x - left.x, right.y - left.y, right.z - left.z);
      const bend = Math.abs(right.heading - left.heading);
      put(bed, i, x, 0, -.37 - lane * .002 - (route === 'siding' || route === 'depot' ? .012 : 0),
        bedWidth, .36, length + bend * bedWidth / 2 + .13);
      bed.setColorAt(i, ballastColor.setHex(shades[Math.abs(Math.floor(x / 5)) % shades.length]));
      span(rails, i * 2, left, right, railOffset, 0, 1, 1);
      span(rails, i * 2 + 1, left, right, -railOffset, 0, 1, 1);
      for (const side of [-1, 1]) put(drains, i * 2 + Number(side > 0), x, side * (bedWidth / 2 + .25), -.30, .26, .20, length + .13);
      if (insulators) put(insulators, i, x, thirdRailSide, .014, .20, .19, .25);
      if (cover) span(cover, i, left, right, thirdRailSide, .21, .18, .035);
      if (conductor) {
        if (supply === 'third') span(conductor, i, left, right, thirdRailSide, .16, .06, .07);
        else span(conductor, i, left, right, 0, 4.32, .035, .042);
      }
    }
    for (let i = 0; i < sleepers; i++) {
      const x = start + (i + .5) * (end - start) / sleepers;
      put(ties, i, x, 0, -.22, 2.50, .12, .245);
      if (i % 2 === 0) for (let slot = 0; slot < 4; slot++) {
        const across = (slot < 2 ? -railOffset : railOffset) + (slot % 2 ? .105 : -.105);
        put(clips, i / 2 * 4 + slot, x, across, -.115, .065, .065, .10);
      }
    }
    if (poles && hangers) for (let i = 0; i < poleCount; i++) {
      const x = start + (i + .5) * (end - start) / poleCount;
      const point = pointAt(x), ceiling = TUNNEL_CEILING + this.line.datum(x) - point.y;
      if (this.line.roofSurface(x, point.z) !== undefined) {
        if (ceiling > 4.36) {
          put(hangers, hangers.count++, x, 0, (ceiling + 4.34) / 2, .062, ceiling - 4.34, .062);
          put(hangers, hangers.count++, x, 0, ceiling - .045, .32, .11, .25);
        }
        continue;
      }
      const side = [hardwareSide, -hardwareSide].find(side => {
        const offset = side * CATENARY_MAST_OFFSET;
        return this.line.mastClearsTracks(x + offset * Math.cos(point.heading), point.z + offset * Math.sin(point.heading));
      });
      if (side === undefined) continue;
      const offset = side * CATENARY_MAST_OFFSET;
      put(poles, poles.count++, x, offset, 2.06, .18, 4.76, .20);
      put(poles, poles.count++, x, offset / 2, 4.44, CATENARY_MAST_OFFSET + .22, .12, .14);
      put(poles, poles.count++, x, offset, -.43, .58, .31, .62);
      put(poles, poles.count++, x, offset, .24, .27, .82, .29);
    }
    for (const mesh of [bed, ties, rails, conductor, poles, hangers, clips, drains, cover, insulators]) if (mesh) {
      mesh.receiveShadow = true; mesh.computeBoundingSphere(); root.add(mesh);
    }
    const distant = new InstancedMesh(new BoxGeometry(.07, .16, 1).translate(0, -.08, 0), steel, rails.count);
    distant.name = 'rail-distant-profile';
    distant.instanceMatrix.copy(rails.instanceMatrix);
    distant.receiveShadow = true; distant.visible = false; distant.computeBoundingSphere();
    root.add(distant);
    const bridge = createRailBridge(this.line, route, lane, start, end);
    if (bridge) {
      if (this.roadCorridor) updateRailBridgeClearance(bridge, this.roadCorridor, this.elevation);
      root.add(bridge);
    }
    return root;
  }

  private createAirportPlatforms(): Group {
    const root = new Group(), structures = new Group();
    root.name = 'airport-rail-terminal';
    const { platformStart, platformEnd } = this.line.airport;
    const length = platformEnd - platformStart, middle = (platformStart + platformEnd) / 2;
    root.position.x = middle;
    const concrete = new MeshStandardMaterial({ color: 0xa9aeb1, roughness: .8 });
    const beams = new MeshStandardMaterial({ color: 0x254251, metalness: .25, roughness: .52 });
    const glass = new MeshStandardMaterial({ color: 0x497785, metalness: .32, roughness: .32 });
    const deckLight = new MeshBasicMaterial({ color: 0xe4f4fe });
    const yellow = new MeshBasicMaterial({ color: 0xe9c256 });
    const concourse = new Group(); concourse.name = 'airport-rail-concourse';
    const metro = AIRPORT_METRO_MODELS, freight = Object.keys(FREIGHT_MODELS) as FreightModelId[];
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
    for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
      const center = this.line.centerZ(platformEnd, 'airport', lane), platform = center - 4.45;
      const metroModel = metro[lane], freightModel = freight[lane - metro.length];
      const name = metroModel ? METRO_MODELS[metroModel].name : FREIGHT_MODELS[freightModel].name;
      const number = this.sign(`${String(lane + 1).padStart(2, '0')}  ${name}`, 5.7, .92);
      if (number) { number.rotation.y = Math.PI / 2; number.position.set(length / 2 - 6, 3.64, platform); root.add(number); }
      this.box(structures, concrete, 0, .18, platform, length, .35, 4.75);
      this.box(structures, yellow, 0, .363, platform + 2.18, length, .025, .18);
      this.box(structures, beams, length / 2 - 33, .375, platform, 3.2, .015, 3.1);
      for (const direction of [-1, 1]) this.box(structures, deckLight, length / 2 - 8, .375, platform + direction * .6, 7.5, .02, .06);
      const posts: number[] = [];
      for (let x = -length / 2 + 12; x < length / 2 - 25; x += 25) posts.push(x);
      if (this.stationKit) {
        const fixtures = this.stationKit.build(140, 4.75, false, lane, undefined, posts.map(x => x - length / 2 + 100));
        fixtures.userData.detailLane = lane;
        fixtures.position.set(length / 2 - 100, .365, platform); root.add(fixtures);
      }
      this.box(structures, glass, -14, 5.78, platform, length - 31, .26, 5.16);
      for (const x of posts) {
        this.box(structures, beams, x, 3.04, platform - 1.67, .24, 5.45, .24);
        this.box(structures, deckLight, x, 5.61, platform, 2.4, .06, .24);
        if (!this.stationKit || Math.abs(x + 2.1 - length / 2 + 100) > 72) this.box(structures, beams, x + 2.1, .82, platform - 1.1, 2.2, .13, .66);
      }
      const parked = new Group();
      parked.userData.parkedLane = lane;
      parked.name = `airport-parked-train-${lane + 1}`;
      let front = platformEnd - 26;
      const park = (body: Group, carLength: number) => {
        const point = this.line.track(front - carLength / 2, 'airport', lane);
        body.position.set(point.x - middle, point.y, point.z);
        body.rotation.set(point.pitch, -point.heading, 0, 'YXZ');
        front -= carLength + METRO_COUPLER_GAP;
        parked.add(body);
      };
      if (metroModel) {
        for (const end of [-1, 0, 0, 1] as const) {
          const car = createStagedMetroCar(metroModel, DEFAULT_METRO_CONSIST, end, !end && supply === 'overhead');
          park(car, DEFAULT_METRO_CONSIST.carLength);
        }
      } else {
        const engine = createLocomotiveModel(freightModel, FREIGHT_LOCOMOTIVE_LENGTH, supply);
        for (const { side, red } of engine.lamps) red.visible = side < 0;
        park(engine.root, FREIGHT_LOCOMOTIVE_LENGTH);
        for (const cargo of AIRPORT_FREIGHT_LOADS[lane - metro.length]) {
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
    const length = 144;
    for (const side of [-1, 1]) {
      this.box(shed, cladding, 0, 6.81, side * 2.96, length + 2, .22, 5.86, 38).rotation.x = side * .13;
      this.box(shed, steel, 0, 6.3, side * 5.78, length + 1, .34, .25, 38);
      this.box(shed, concrete, 0, -.17, side * 4.6, length + 24, .32, 2.55, 42);
      this.box(shed, marker, 0, .001, side * 3.48, length + 24, .015, .11, 42);
    }
    this.box(shed, steel, 0, 7.32, 0, length + 2.1, .15, .32, 38);
    for (let x = -length / 2; x <= length / 2; x += 12) {
      for (const side of [-1, 1]) {
        this.box(shed, steel, x, 3.09, side * 5.36, .38, 6.47, .44);
        this.box(shed, concrete, x, -.3 - lift / 2, side * 5.36, 1.3, lift + .6, 1.18);
        this.box(shed, lamps, x, 5.98, side * 3.85, 1.6, .09, .22);
      }
      this.box(shed, steel, x, 6.04, 0, .29, .27, 10.92);
      if (x === length / 2) continue;
      this.box(shed, cladding, x + 6, 1.55, 5.48, 11.65, 3.12, .18);
      this.box(shed, glazing, x + 6, 3.95, 5.48, 11.65, 1.68, .19);
      this.box(shed, cladding, x + 6, 5.5, 5.48, 11.65, 1.42, .18);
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
    const { yardStart, yardSpawn } = this.line, { z } = this.line.track(yardSpawn, 'yard');
    const asphalt = new MeshStandardMaterial({ color: 0x41484a, roughness: 1 });
    const steel = new MeshStandardMaterial({ color: 0x37525b, metalness: .25, roughness: .75 });
    const siding = new MeshStandardMaterial({ color: 0x74868a, roughness: .86 });
    const paint = new MeshBasicMaterial({ color: 0xe6b964 });
    const lighting = new MeshBasicMaterial({ color: 0xe9f3e8 });
    this.box(structure, asphalt, (yardStart + yardSpawn + 59) / 2, .12, z - 11.5, yardSpawn + 39 - yardStart, .20, 13);
    this.box(structure, steel, yardStart + 1.3, .84, z, .36, .92, 3.05);
    this.box(structure, paint, yardStart + 1.52, 1.16, z, .08, .23, 3.08);
    this.box(structure, siding, 562, 6.2, z, 100, .33, 19.2);
    this.box(structure, steel, 562, 3.2, z + 9.2, 100, 5.86, .31);
    this.box(structure, steel, 562, 5.69, z - 9.2, 100, .68, .31);
    for (let x = 514; x <= 610; x += 12) {
      this.box(structure, steel, x, 3.14, z - 9.2, .38, 6.02, .4);
      this.box(structure, lighting, x, 5.99, z - 3.1, 2.4, .08, .23);
    }
    for (let x = 617; x < 668; x += 3) this.box(structure, paint, x, .228, z - 6.6, 1.5, .016, .085);
    for (const x of [624, 655]) {
      this.box(structure, steel, x, 2.6, z - 15, .18, 4.8, .18);
      this.box(structure, lighting, x, 4.99, z - 14.6, .32, .13, .88);
    }
    const board = this.sign('云海车辆段', 5.8, .92);
    if (board) {
      board.rotation.y = Math.PI / 2;
      board.position.set(673, 2.76, z - 11);
      this.box(structure, steel, 672.9, 1.34, z - 11, .15, 2.6, .18);
      root.add(board);
    }
    root.add(batchMeshes(structure));
    return root;
  }

  private createTunnel(station: MetroStation): Group {
    const root = new Group();
    root.name = 'metro-tunnel';
    const concrete = new MeshStandardMaterial({ color: 0x646e75, roughness: .88, emissive: 0x273039, emissiveIntensity: .5 });
    const trackside = new MeshStandardMaterial({ color: 0x526066, roughness: .94, emissive: 0x253337, emissiveIntensity: .36 });
    const conduit = new MeshStandardMaterial({ color: 0x657680, roughness: .81, emissive: 0x3c4c53, emissiveIntensity: .42 });
    const tunnelLight = new MeshStandardMaterial({ color: 0xe4eefe, emissive: 0xc5e5ff, emissiveIntensity: .75 });
    const length = this.line.geometry.tunnelLength, middle = 0, tunnelStart = -length / 2, tunnelEnd = length / 2;
    root.position.x = station.x;
    const { y, z } = this.line.track(station.x);
    const level = this.line.datum(station.x);
    const ceiling = TUNNEL_CEILING + level, wallHeight = TUNNEL_ROOF + level - y + .68;
    const bend = this.line.platformBend(station);
    const segments = bend ? Math.ceil(length / 4) : 1;
    const access = this.line.stationRamp(station);
    const ramp = { ...access, start: access.start - station.x, end: access.end - station.x };
    const north = z - TUNNEL_HALF_WIDTH, south = z + TUNNEL_HALF_WIDTH + this.line.extraWidth;
    const roof = (west: number, east: number, left: number, right: number) =>
      this.box(root, concrete, (west + east) / 2, TUNNEL_ROOF + level - .625, (left + right) / 2, east - west, 1.25, right - left, bend ? Math.ceil((east - west) / 4) : 1);
    roof(tunnelStart, ramp.start, north, south);
    roof(ramp.end, tunnelEnd, north, south);
    roof(ramp.start, ramp.end, north, ramp.z - ramp.halfWidth);
    roof(ramp.start, ramp.end, ramp.z + ramp.halfWidth, south);
    this.box(root, trackside, middle, y - .72, (north + south) / 2, length, .22, south - north - 2, segments);
    for (const [edge, side] of [[north + 1.05, -1], [south - 1.05, 1]] as const) {
      this.box(root, concrete, middle, y - .68 + wallHeight / 2, edge, length, wallHeight, 1.2, segments);
      this.box(root, conduit, middle, y + 1.66, edge - side * .67, length, .16, .17, segments);
      for (let x = tunnelStart + 9; x < tunnelEnd; x += 13) {
        this.box(root, tunnelLight, x, ceiling - .25, (north + south) / 2 + side * (south - north) * .22, 2.75, .085, .24);
      }
    }
    for (const x of [tunnelStart, tunnelEnd]) {
      this.box(root, concrete, x, ceiling + .55, (north + south) / 2, 1.8, 1.1, south - north + .3);
      for (const edge of [north + 1.05, south - 1.05]) this.box(root, concrete, x, y - .68 + wallHeight / 2, edge, 3, wallHeight, 1.5);
    }
    batchMeshes(root);
    if (bend) bendPlatformMeshes(root, bend, dx => this.line.datum(station.x + dx) - level);
    return root;
  }

  private createTrackside(): Group {
    const root = new Group(), fixtures = new Group();
    root.name = 'metro-trackside';
    const steel = new MeshStandardMaterial({ color: 0x52636b, roughness: .72, emissive: 0x26343b, emissiveIntensity: .32 });
    const red = new MeshBasicMaterial({ color: 0xde633d });
    const marker = new MeshBasicMaterial({ color: 0xe9d195 });
    for (let lane = 0; lane < this.line.trackCount; lane++) {
      const x = (lane ? this.line.parallelStart : this.line.railStart) + 1, direction = 1;
      const p = this.line.track(x, 'main', lane);
      this.box(fixtures, red, x, p.y + .93, p.z, .22, .32, 3.12);
      for (const side of [-1, 1]) {
        const lateral = p.z + side * 1.06;
        this.box(fixtures, steel, x + direction * .34, p.y + .36, lateral, 1.45, .21, .33);
        this.box(fixtures, steel, x, p.y + .52, lateral, .22, .94, .24);
        this.box(fixtures, marker, x + direction * .125, p.y + .94, lateral, .04, .14, .28);
      }
    }
    const { tunnelStart, tunnelEnd, yardSpawn, yardSpeed, geometry } = this.line;
    const tunnelSigns = this.line.isCoveredStation(1) ? [[tunnelStart, 1, geometry.tunnelSpeed, 'main'], [tunnelEnd, -1, geometry.tunnelSpeed, 'main'],
      [tunnelEnd + 5, 1, geometry.speed, 'main'], [tunnelStart - 5, -1, geometry.speed, 'main']] as const : [];
    const yardSigns = geometry.mainOnly ? [] : [[yardSpawn + 48, 1, yardSpeed, 'yard']] as const;
    for (const [x, direction, speed, route] of [...tunnelSigns, ...yardSigns]) {
      const p = this.line.track(x, route), z = p.z + direction * 3.65;
      this.box(fixtures, steel, x, p.y + 1.22, z, .14, 2.55, .14);
      const sign = this.sign(speed === 0 ? '∞' : String(speed), .64, .61, '#ead59b', '#14232a');
      if (sign) {
        sign.position.set(x - direction * .09, p.y + 2.43, z);
        sign.rotation.y = -direction * Math.PI / 2;
        root.add(sign);
      }
    }
    for (let x = this.line.start + 44; x < this.line.firstSectionEnd - 20; x += 70) {
      const p = this.line.track(x);
      this.box(fixtures, steel, x, p.y + .17, p.z + 2.8, .56, .56, .45);
      this.box(fixtures, marker, x, p.y + .45, p.z + 2.8, .27, .018, .24);
    }
    root.add(batchMeshes(fixtures));
    return root;
  }

  private createStation(station: MetroStation): Group {
    const root = new Group(), staticParts = new Group();
    root.name = `metro-station-${station.id}`;
    const y = this.line.railY(station.x);
    const x = 0, underground = this.line.inTunnel(station.x);
    root.position.x = station.x;
    const platformLength = this.line.platformLength(station, this.train.length), canopyLength = platformLength - 24;
    const platformWidth = this.line.platformWidth(station), near = this.line.platform(station);
    const bend = this.line.platformBend(station);
    const level = this.line.datum(station.x);
    const rise = (dx: number) => this.line.datum(station.x + dx) - level;
    const platform = new MeshStandardMaterial({ color: 0xa4abaa, roughness: .8, emissive: 0x253137, emissiveIntensity: .42 });
    const canopy = new MeshStandardMaterial({ color: 0x273c47, roughness: .69 });
    const trim = new MeshStandardMaterial({ color: [0x167e85, 0xa76b42, 0x416e9d][station.id % 3], roughness: .55, emissive: 0x103b3d, emissiveIntensity: .28 });
    const roofing = new MeshStandardMaterial({ color: 0x677d84, roughness: .6, metalness: .27 });
    const yellow = new MeshBasicMaterial({ color: 0xd7af42 });
    const asphalt = new MeshStandardMaterial({ color: 0x34434b, roughness: .98 });
    const streetLight = new MeshBasicMaterial({ color: 0xd9ecee });
    const glazing = new MeshStandardMaterial({ color: 0x40758a, metalness: .22, roughness: .26 });
    const sloped = [-1, 1].some(side => Math.abs(this.line.railY(station.x + side * platformLength / 2) - y) > .025);
    const strip = (group: Group, material: Material, center: number, total: number, width: number, height: number, aboveRail: number, cant = 0) => {
      const count = sloped ? Math.ceil(total / 16) : 1, length = total / count;
      for (let i = 0; i < count; i++) {
        const from = -total / 2 + i * length, to = from + length;
        const a = this.line.railY(station.x + from), b = this.line.railY(station.x + to);
        const run = Math.hypot(length, b - a) + .02;
        this.box(group, material, (from + to) / 2, (a + b) / 2 + aboveRail, center, run, height, width, bend ? Math.ceil(run / 4) : 1)
          .rotation.set(cant, 0, Math.atan2(b - a, length), 'ZYX');
      }
    };
    const deck = (group: Group, center: number, side: number) => {
      strip(group, platform, center, platformLength, platformWidth, 1.16, .46);
      strip(group, canopy, center + side * platformWidth / 2, platformLength, .045, .18, .87);
      strip(group, trim, center + side * platformWidth / 2, platformLength, .052, .12, .54);
      strip(group, streetLight, center + side * platformWidth / 2, platformLength, .054, .035, .75);
      strip(group, yellow, center + side * (platformWidth / 2 - .24), platformLength, .22, .015, 1.049);
      for (let along = -platformLength / 2 + 15; along < platformLength / 2 - 8; along += 32) {
        const lift = this.line.bridgeLift(station.x + along);
        if (lift <= 3) continue;
        const trackY = this.line.railY(station.x + along);
        this.box(group, platform, along, trackY - lift / 2, center, 1.3, lift, 1.8);
        this.box(group, platform, along, trackY - .23, center, 2.03, .48, platformWidth);
      }
    };
    const shelter = (group: Group, center: number, trackSide: number) => {
      const outer = center - trackSide * (platformWidth / 2 - .4);
      const panel = (platformWidth + .66) / 2, pitch = Math.atan(.34 / panel);
      for (const side of [-1, 1]) {
        strip(group, roofing, center + side * (panel / 2 + .025), canopyLength, panel, .17, 5.18, side * pitch);
        strip(group, side === trackSide ? trim : canopy, center + side * panel, canopyLength, .14, .24, 4.99);
      }
      strip(group, canopy, center, canopyLength, .19, .12, 5.41);
      for (const along of platformSupports(platformLength)) {
        const trackY = this.line.railY(station.x + along);
        this.box(group, canopy, along, trackY + 2.99, outer, .26, 3.92, .31);
        this.box(group, platform, along, trackY + 1.11, outer, .48, .14, .51);
        this.box(group, canopy, along, trackY + 4.91, center, .21, .20, platformWidth + .35);
        this.box(group, trim, along, trackY + 4.46, outer + trackSide * .5, .16, 1.38, .16).rotation.x = -trackSide * .78;
        if (Math.abs(along - 2.3) > 5.3) this.box(group, glazing, along - 2.3, this.line.railY(station.x + along - 2.3) + 3.28, outer, 4.28, 1.22, .075);
        this.box(group, streetLight, along, trackY + 4.89, center, 3.25, .04, .14);
      }
    };
    const platformCover = (group: Group, center: number, trackSide: number) => {
      if (!underground) {
        shelter(group, center, trackSide);
        return;
      }
      for (let along = -canopyLength / 2 + 7; along < canopyLength / 2 - 5; along += 12) {
        const trackX = station.x + along;
        if (!this.line.inTunnel(trackX - 2.5) || !this.line.inTunnel(trackX + 2.5) ||
          this.line.inRampOpening(trackX - 2.5, center) || this.line.inRampOpening(trackX + 2.5, center)) continue;
        this.box(group, canopy, along, TUNNEL_ROOF + this.line.datum(trackX) - 1.28, center, 4.9, .08, .55);
        this.box(group, streetLight, along, TUNNEL_ROOF + this.line.datum(trackX) - 1.325, center, 4.65, .025, .41);
      }
    };
    const buildPlatform = (parent: Group, center: number, side: number, lane: number) => {
      const structure = new Group();
      deck(structure, center, side);
      platformCover(structure, center, side);
      for (const end of [-1, 1]) {
        const mark = end * this.train.length / 2;
        if (Math.abs(mark) >= platformLength / 2) continue;
        const trackY = this.line.railY(station.x + mark), edge = center + side * (platformWidth / 2 - .39);
        this.box(structure, canopy, mark, trackY + 1.62, edge, .10, 1.16, .11);
        this.box(structure, yellow, mark, trackY + 2.18, edge, .12, .31, .43);
      }
      const board = this.sign(`${station.name} · ${lane + 1}`, 4.5, .82, '#' + trim.color.getHexString());
      if (board) {
        const count = Math.max(1, Math.ceil(canopyLength / 52));
        for (let i = 0; i < count; i++) {
          const along = ((i + .5) / count - .5) * canopyLength;
          if (underground && (!this.line.inTunnel(station.x + along) || lane === 0 && along > 0 && along < 36)) continue;
          const height = this.line.railY(station.x + along) + 3.84, back = center - side * .55;
          const sign = i ? board.clone() : board;
          sign.name = 'metro-platform-sign';
          sign.position.set(along, height, back + side * .083 + (bend?.(along) ?? 0));
          sign.rotation.y = (side > 0 ? 0 : Math.PI) - Math.atan(bend ? bend(along + .5) - bend(along - .5) : 0);
          parent.add(sign);
          this.box(structure, canopy, along, height, back, 4.62, .94, .14);
          this.box(structure, streetLight, along, height - .445, back, 4.5, .026, .16);
          const top = underground ? TUNNEL_CEILING + this.line.datum(station.x + along) : height + 1.15;
          for (const dx of [-1.68, 1.68]) this.box(structure, canopy, along + dx, (height + top) / 2, back, .055, top - height, .055);
        }
      }
      if (this.stationKit) {
        const details = this.stationKit.build(sloped ? Math.min(platformLength, 96) : platformLength, platformWidth,
          underground, station.id, bend && (along => side * bend(along)), sloped ? platformSupports(platformLength) : undefined, bend && rise);
        details.position.set(0, y + 1.041, center);
        details.scale.z = side;
        parent.add(details);
      }
      batchMeshes(structure);
      if (bend) bendPlatformMeshes(structure, bend);
      parent.add(structure);
    };
    buildPlatform(root, near.z, 1, 0);
    if (this.line.platformLanesAt(station.id).length > 1) {
      const lane = this.line.trackCount - 1, far = new Group();
      far.name = `metro-platform-${station.id}-${lane + 1}`;
      far.position.z = this.line.platform(station, lane).z;
      buildPlatform(far, 0, -1, lane);
      root.add(far);
    }
    if (underground) { glazing.dispose(); roofing.dispose(); }
    const access = this.line.stationAccess(station);
    this.walkway(staticParts, platform, x, access.startZ, access.endZ, access.startY, access.endY, access.halfWidth * 2, false);
    if (this.line.isHub(station)) {
      const lobby = Math.max(4.2, Math.min(7, Math.abs(access.endZ - access.startZ) - 1.4));
      this.box(staticParts, trim, 0, y + 5.52, near.z - lobby / 2, 35, .38, lobby + 4.8);
      for (const along of [-16, -7, 7, 16]) {
        this.box(staticParts, canopy, along, y + 3.28, near.z - lobby / 2 - 2.1, .32, 4.42, .32);
        this.box(staticParts, streetLight, along, y + 5.27, near.z - lobby / 2, 5.2, .08, .2);
      }
    }
    if (underground) {
      const stairs = new Group();
      const ramp = this.line.stationRamp(station);
      const { z: center, halfWidth, highY, lowY } = ramp;
      const start = ramp.start - station.x, end = ramp.end - station.x;
      this.walkway(stairs, platform, center, start, end, lowY, highY, halfWidth * 2, true);
      this.box(stairs, asphalt, (start + end) / 2, highY + .009, center - halfWidth - 1.15, end - start + 5, .008, 2.05);
      for (const [label, signX, signY, signZ] of [
        ['地面出口 →', start + 1, lowY, center - 1.98], ['← 地下站台', end + 1, highY, center - 2.9],
      ] as const) {
        this.box(stairs, trim, signX, signY + .86, signZ, .12, 1.72, .12);
        const direction = this.sign(label, 2.2, .47);
        if (direction) { direction.position.set(signX - .075, signY + 1.73 + rise(signX), signZ + (bend?.(signX) ?? 0)); direction.rotation.y = -Math.PI / 2; root.add(direction); }
      }
      for (const side of [-1, 1]) {
        const edge = center + side * (halfWidth - .06);
        this.walkway(stairs, trim, edge, start, end, lowY + .98, highY + .98, .1, true);
        this.box(stairs, trim, (start + end) / 2, highY + .89, edge, end - start, .12, .1);
        for (let along = start + .5; along < end; along += 2.8) {
          this.box(stairs, trim, along, highY + .43, edge, .095, .86, .095);
          this.box(stairs, trim, along, this.line.rampHeight(along + station.x, ramp) + .43, edge, .095, .86, .095);
        }
      }
      batchMeshes(stairs);
      if (bend) bendPlatformMeshes(stairs, bend, rise);
      root.add(stairs);
    }
    const court = this.line.stationForecourt(station), entrance = access.startY - .3;
    this.walkway(staticParts, asphalt, x, court.startZ, court.endZ, court.startY, court.endY, 12, false);
    this.box(staticParts, platform, x, entrance + .33, station.roadEnd - 2, 13, .15, 4);
    for (const side of [-1, 1]) {
      this.walkway(staticParts, platform, side * 5.88, court.startZ, court.endZ, court.startY + .14, court.endY + .14, .24, false);
    }
    for (let roadZ = court.startZ + 3; roadZ < court.endZ - 5; roadZ += 6) {
      const height = court.startY + (court.endY - court.startY) * (roadZ - court.startZ) / (court.endZ - court.startZ);
      this.box(staticParts, yellow, x, height + .018, roadZ, .21, .019, 1.55);
      if (height - level > 3 && Math.round((roadZ - court.startZ - 3) / 6) % 3 === 0) {
        for (const side of [-1, 1]) this.box(staticParts, platform, side * 4.6, (height + level) / 2 - .3, roadZ, .85, height - level + .1, 1.08);
      }
    }
    for (const side of [-1, 1]) this.box(staticParts, canopy, x + side * 4.1, entrance + 1.86, station.roadEnd - 1.55, .22, 3, .22);
    this.box(staticParts, trim, x, entrance + 3.5, station.roadEnd - 1.55, 8.6, .36, .9);
    root.add(batchMeshes(staticParts));
    const stationSign = this.sign(station.name + '站');
    if (stationSign) {
      stationSign.position.set(x, entrance + 3.52, station.roadEnd - 2.012);
      stationSign.rotation.y = Math.PI;
      root.add(stationSign);
    }
    return root;
  }

  private walkway(root: Group, material: MeshStandardMaterial, across: number, from: number, to: number, high: number, low: number, width: number, alongX: boolean): void {
    const run = to - from, drop = low - high, middle = (from + to) / 2;
    const deck = new Mesh(new BoxGeometry(alongX ? Math.hypot(run, drop) : width, .18, alongX ? width : Math.hypot(run, drop)), material);
    deck.position.set(alongX ? middle : across, (high + low) / 2 - .085, alongX ? across : middle);
    deck.rotation.set(alongX ? 0 : -Math.atan2(drop, run), 0, alongX ? Math.atan2(drop, run) : 0);
    root.add(deck);
  }

  private sign(text: string, width = signWidth, height = .86, background = '#194e58', color = '#f4f5ed') {
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = width > 2 ? 384 : 96; canvas.height = width > 2 ? 72 : 96;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = width > 2 ? 'bold 42px sans-serif' : 'bold 65px sans-serif';
    context.fillStyle = color; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
    const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace;
    return new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map }));
  }

  private createCar(index: number, westCab: boolean, eastCab: boolean) {
    if (this.train.freight) return this.createFreightCar(index, this.train.cargos[index], eastCab, this.train.freight);
    const root = new Group(), body = new Group();
    root.name = `metro-car-${index + 1}`;
    const length = this.train.consist.carLength;
    const cabEnds = [-1, 1].filter(side => side < 0 ? eastCab : westCab);
    const { centers, width } = carDoors(this.train.consist, this.model, cabEnds);
    if (this.line.geometry.supply === 'overhead' && (index % 3 === 1 || this.train.consist.cars === 1)) {
      const collector = new Group();
      collector.name = 'metro-roof-pantograph';
      const roofY = !this.kit && this.model === 'express' ? 3.53 : 3.62;
      addRailPantograph(collector, 0, roofY);
      root.add(batchMeshes(collector));
    }
    if (this.kit) {
      const details = this.kit.buildCar(root, length, centers, width, cabEnds, this.train.tuning);
      const controls = cabEnds.map(side => this.createCab(root, body, side * length / 2, side));
      if (controls.length) {
        body.name = 'metro-cab-interior';
        body.scale.x = METRO_CABS[this.model].width;
        root.add(batchMeshes(body));
      }
      this.prepareDoors(details.doors);
      return { root, controls, details, doors: details.doors };
    }
    return this.createFallbackCar(root, body, length, centers, width / 2, westCab, eastCab);
  }

  private createFreightCar(index: number, cargoKind: RailCargo | undefined, drivingCab: boolean, freight: RailFreight) {
    const root = new Group(), controls: CabControls[] = [];
    const length = this.train.vehicleLengths[index];
    const doors: MetroDoors = { panels: [], centers: [], halfWidth: 0, position: 0 };
    if (cargoKind) {
      root.name = `rail-freight-wagon-${index + 1}`;
      const detail = createWagonModel(cargoKind, length, freight.load, true, true);
      const distant = createWagonModel(cargoKind, length, freight.load, false);
      distant.visible = false;
      root.add(detail, distant);
      return { root, controls, doors, wheelsets: detail.getObjectsByProperty('name', 'rail-wheelset') as Group[], wagonLod: true as const };
    }
    root.name = 'rail-freight-locomotive';
    const { root: model, lamps, wheelsets } = createLocomotiveModel(freight.model ?? 'atlas', length,
      this.line.geometry.supply, this.train.tuning, drivingCab, true);
    root.add(model);
    if (drivingCab) {
      const interior = new Group();
      for (const side of [-1, 1]) controls.push(this.createCab(root, interior, side * length / 2, side));
      root.add(batchMeshes(interior));
    }
    return { root, controls, doors, locomotiveLamps: lamps, wheelsets };
  }

  private createFallbackCar(root: Group, body: Group, length: number, centers: number[], halfWidth: number, westCab: boolean, eastCab: boolean) {
    const { bodyColor, color, roofColor, stripeStyle } = this.train.tuning;
    const model = this.model, profile = metroCarProfiles[model];
    const white = new MeshStandardMaterial({ color: bodyColor || profile.body, roughness: .5, metalness: .17 });
    const dark = new MeshStandardMaterial({ color: 0x202d37, roughness: .76 });
    const roofTint = roofColor || METRO_ROOF_COLORS[model];
    const roof = roofTint ? new MeshStandardMaterial({ color: roofTint, roughness: .52, metalness: .22 }) : dark;
    const teal = stripeStyle === 'plain' ? white : new MeshStandardMaterial({ color: color || profile.band, metalness: .18, roughness: .58 });
    const window = new MeshStandardMaterial({ color: 0x233c4e, roughness: .32, metalness: .29, emissive: 0x152839, emissiveIntensity: .55 });
    const lamps: MetroLamps[] = [];
    const controls: CabControls[] = [];
    const lower = model === 'vintage' && !bodyColor ? new MeshStandardMaterial({ color: profile.lower }) : white;
    const first = -length / 2 + (eastCab ? METRO_NOSE_DEPTH[model] : 0);
    const last = length / 2 - (westCab ? METRO_NOSE_DEPTH[model] : 0);
    const middle = (first + last) / 2, span = last - first, top = model === 'express' ? 3.51 : 3.60;
    this.box(body, lower, 0, .98, middle, 2.83, .55, span);
    this.box(body, white, 0, top - .25, middle, 2.83, .35, span);
    this.box(body, roof, 0, top - .095, middle, 2.52, .19, span);
    this.box(body, dark, 0, .67, middle, 2.05, .48, span - .9);
    for (const cabSide of [-1, 1]) {
      const z = cabSide * length / 2;
      const cab = cabSide < 0 ? eastCab : westCab;
      if (cab) {
        const nose = createMetroNose(model, z, cabSide, white, dark, teal, { lower, doubleStripe: stripeStyle === 'double' });
        const desk = new Group(); desk.name = 'metro-cab-interior'; desk.scale.x = this.cabProfile.width;
        controls.push(this.createCab(root, desk, z, cabSide));
        root.add(batchMeshes(desk), nose.root, nose.glazing);
        lamps.push(nose.lamps);
        continue;
      }
      this.box(body, dark, 0, 1.47, z, 2.78, .4, .09);
      this.box(body, dark, 0, 3.08, z, 2.76, .38, .09);
      for (const side of [-1, 1]) {
        this.box(body, dark, side * 1.21, 2.27, z, .33, 1.44, .12);
      }
      this.box(body, dark, 0, 2.23, z + cabSide * .19, 1.19, 1.7, .52);
    }
    const doorParts = [
      { name: 'metro-sliding-doors', x: 1.44, y: 2.22, width: .115, height: 2.05, depth: halfWidth - .008, material: white },
      { name: 'metro-door-windows', x: 1.505, y: 2.64, width: .035, height: .74, depth: halfWidth * .64, material: window },
      { name: 'metro-door-trim', x: 1.51, y: 1.82, width: .03, height: .12, depth: halfWidth - .02, material: teal },
    ];
    const { bank, indicator } = doorBank(root, centers, halfWidth * 2, 3.29);
    const fixedDoors = new Group(), doorGeometry = new BoxGeometry();
    const panels = doorParts.map(({ name, material, x, ...size }) => {
      const mesh = new InstancedMesh(doorGeometry, material, centers.length * 2);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      bank.add(mesh);
      return { mesh, x: -x, ...size };
    });
    const doors: MetroDoors = { bank, indicator, panels, centers, halfWidth, position: 0 };
    this.prepareDoors(doors);
    for (const z of centers) for (const direction of [-1, 1]) {
      const center = z + direction * halfWidth / 2;
      for (const part of doorParts) this.box(fixedDoors, part.material, part.x, part.y, center, part.width, part.height, part.depth);
    }
    bank.add(batchMeshes(fixedDoors));
    for (const side of [-1, 1]) {
      for (let i = 0; i <= centers.length; i++) {
        const start = i === 0 ? first : centers[i - 1] + halfWidth;
        const end = i === centers.length ? last : centers[i] - halfWidth;
        const span = end - start, center = (start + end) / 2;
        this.box(body, white, side * 1.37, 2.36, center, .1, 2.03, span);
        const windows = Math.ceil(span / 2.9);
        for (let j = 0; j < windows; j++) {
          this.box(body, window, side * 1.435, 2.61, start + span / windows * (j + .5), .044, .91, span / windows - .25);
        }
        if (lower !== white) this.box(body, lower, side * 1.42, 1.45, center, .023, .76, span);
        if (stripeStyle !== 'plain') this.box(body, teal, side * 1.438, 1.82, center, .035, .12, span);
        if (stripeStyle === 'double') this.box(body, teal, side * 1.438, 1.64, center, .029, .055, span);
      }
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
    root.add(batchMeshes(body));
    return { root, controls, doors, details: { doors, lamps, wheelsets: [] } };
  }

  private prepareDoors(doors: MetroDoors): void {
    this.updateDoors(doors, 1);
    for (const { mesh } of doors.panels) mesh.computeBoundingSphere();
    this.updateDoors(doors, this.train.doorPosition);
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
    if (this.root) disposeAircraftObject(this.root);
    this.kit = undefined;
    this.root = undefined;
    this.formation = undefined;
    this.chunks.clear();
    this.airportTracks.clear();
    this.airportPlatforms = undefined;
    this.npc = undefined;
    this.cars = [];
    this.couplers = [];
    this.instruments = [];
  }
}

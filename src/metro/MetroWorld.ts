import {
  BoxGeometry, CanvasTexture, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, SRGBColorSpace, type Scene,
} from 'three';
import { disposeAircraftObject } from '../aviation/aircraft-models.js';
import { batchMeshes } from '../aviation/model-utils.js';
import { PLATFORM_OFFSET, PLATFORM_WIDTH, ROAD_EDGE, TUNNEL_HALF_WIDTH, TUNNEL_ROOF, stationPlatformLength, type MetroLine, type MetroStation } from './MetroLine';
import { DEFAULT_METRO_CONSIST, METRO_COUPLER_GAP, carDoors, carOffset, type MetroConsist } from './MetroConfig';
import { MetroPhysics, OPEN_TRACK_KMH, TUNNEL_KMH } from './MetroPhysics';
import { createCabDisplay, updateCabDisplay, type CabDisplay } from './MetroCabDisplay';
import { MetroCarKit, type MetroCarDetails, type MetroDoors } from './MetroCarKit';
import { runtimeLog } from '../debug/RuntimeLog';

const railOffset = .7175;
const signWidth = 5.7;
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
  private formation?: Group;
  private cars: {
    root: Group; controls: CabControls[]; doors: MetroDoors; details?: MetroCarDetails;
  }[] = [];
  private couplers: Group[] = [];
  private instruments: CabDisplay[] = [];
  private readonly panelMatrix = new Matrix4();
  private kit?: MetroCarKit;
  private modelRequest?: AbortController;

  constructor(private readonly scene: Scene, readonly elevation: number, readonly line: MetroLine, consist: MetroConsist = DEFAULT_METRO_CONSIST) {
    this.train = new MetroPhysics(line, consist);
  }

  get hasDetailedModel(): boolean { return this.kit !== undefined; }

  surface(x: number, z: number, ceiling = Infinity): number | undefined {
    if (x < this.line.start || x > this.line.end || z < ROAD_EDGE || z > 210) return;
    const limit = ceiling - this.elevation;
    const pedestrian = this.line.pedestrianSurface(x, z, this.train.length, limit);
    const road = this.line.roadSurface(x, z), roof = this.line.roofSurface(x, z);
    const relative = Math.max(pedestrian ?? -Infinity, road !== undefined && road <= limit ? road : -Infinity, roof !== undefined && roof <= limit ? roof : -Infinity);
    if (relative !== -Infinity) return this.elevation + relative;
  }

  entrance(station: MetroStation) {
    return { x: station.x, y: this.elevation + .3, z: station.roadEnd - 3, heading: Math.PI };
  }

  platform(station: MetroStation) {
    const platform = this.line.platform(station);
    return { x: station.x, y: this.elevation + platform.y, z: platform.z, heading: station.id === 1 ? Math.PI / 2 : 0 };
  }

  sheltered(x: number, y: number, z: number): boolean {
    const roof = this.line.roofSurface(x, z);
    return roof !== undefined && y < this.elevation + roof - 1.25 && y >= this.elevation + this.line.railY(x) - 1;
  }

  constrainWalker(body: { x: number; y: number; z: number }, previousZ: number): boolean {
    const ramp = this.line.ramp;
    if (body.x <= ramp.start || body.x >= ramp.end || Math.abs(body.z - ramp.z) > ramp.halfWidth + .5) return false;
    const height = body.y - this.elevation, floor = this.line.rampHeight(body.x);
    if ((height < floor - .16 || height > floor + 1.12) && (height < ramp.highY - .16 || height > ramp.highY + 1.12)) return false;
    const edge = ramp.z + Math.sign(body.z - ramp.z) * (ramp.halfWidth - .06);
    const before = previousZ - edge, after = body.z - edge, clearance = .33;
    if (before * after > 0 && (Math.abs(after) >= clearance || Math.abs(after) >= Math.abs(before))) return false;
    body.z = edge + (Math.sign(before) || Math.sign(after) || 1) * clearance;
    return true;
  }

  load(): void {
    if (this.root) return;
    const root = new Group();
    this.root = root;
    root.name = 'cloud-metro-line';
    root.add(this.createTrack(), this.createTunnel(), this.createTrackside());
    this.buildFormation(root);
    this.scene.add(root);
    if (typeof document === 'undefined') return;
    const controller = this.modelRequest = new AbortController();
    void MetroCarKit.load(controller.signal).then(kit => {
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
    });
  }

  setConsist(consist: MetroConsist): void {
    const previous = this.train;
    this.train = new MetroPhysics(this.line, consist);
    this.train.resetAt(previous.x);
    this.train.direction = previous.direction;
    if (this.root) this.buildFormation(this.root);
  }

  private buildFormation(root: Group): void {
    if (this.formation) disposeAircraftObject(this.formation);
    this.kit?.beginFormation();
    this.formation = new Group();
    this.formation.name = 'metro-train-and-platforms';
    this.instruments = typeof document === 'undefined' ? [] : ([createCabDisplay('speed'), createCabDisplay('controls')]
      .filter((display): display is CabDisplay => display !== undefined));
    const count = this.train.consist.cars;
    this.cars = Array.from({ length: count }, (_, i) => this.createCar(i, i === 0, i === count - 1));
    this.couplers = this.createCouplers(count - 1);
    this.formation.add(...this.line.stations.map(station => this.createStation(station)), ...this.cars.map(car => car.root), ...this.couplers);
    root.add(this.formation);
  }

  update(origin: { x: number; z: number }, viewer: { x: number; y: number; z: number }): void {
    const near = viewer.x >= this.line.start - 750 && viewer.x <= this.line.end + 1500
      && Math.abs(viewer.z - 173) < 1500 && Math.abs(viewer.y - this.elevation) < 1750;
    if (!this.root && near) this.load();
    if (!this.root) return;
    this.root.visible = near;
    this.root.position.set(-origin.x, this.elevation, -origin.z);
    if (!near) return;
    for (const display of this.instruments) updateCabDisplay(display, this.train);
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i], sample = this.line.track(this.train.x + carOffset(this.train.consist, i));
      car.root.position.set(sample.x, sample.y, sample.z);
      car.root.rotation.set(sample.pitch, -sample.heading, 0, 'YXZ');
      for (const { lever, side, door, protection, active } of car.controls) {
        lever.rotation.x = side * this.train.notch * .11;
        door.color.setHex(this.train.locked ? 0xf4bd6f : 0x486265);
        protection.color.setHex(this.train.emergency ? 0xff7569 : this.train.protectionBrake ? 0xf4bd6f : 0x543d43);
        active.color.setHex(side === -this.train.direction ? 0x80ecc8 : 0x384e58);
      }
      if (car.details) {
        for (const wheel of car.details.wheelsets) wheel.rotation.x = -this.train.x / .42;
        for (const { mesh, side, head, tail } of car.details.lamps) mesh.material = side === -this.train.direction ? head : tail;
      }
      if (car.doors.position !== this.train.doorPosition) this.updateDoors(car.doors, this.train.doorPosition);
    }
    for (let i = 0; i < this.couplers.length; i++) {
      const offset = (carOffset(this.train.consist, i) + carOffset(this.train.consist, i + 1)) / 2;
      const sample = this.line.track(this.train.x + offset);
      this.couplers[i].position.set(sample.x, sample.y, sample.z);
      this.couplers[i].rotation.set(sample.pitch, -sample.heading, 0, 'YXZ');
    }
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
    this.box(joint, rubber, 0, 3.31, 0, 1.75, .22, METRO_COUPLER_GAP + .12);
    this.box(joint, metal, 0, 1.085, 0, 1.49, .13, METRO_COUPLER_GAP + .12);
    for (const side of [-1, 1]) this.box(joint, rubber, side * .835, 2.27, 0, .19, 2.3, METRO_COUPLER_GAP + .12);
    for (const z of [-.24, 0, .24]) {
      this.box(joint, rubber, 0, 3.44, z, 1.86, .13, .1);
      for (const side of [-1, 1]) this.box(joint, rubber, side * .91, 2.27, z, .08, 2.4, .1);
    }
    this.box(joint, metal, 0, .64, 0, .38, .24, METRO_COUPLER_GAP + .26);
    batchMeshes(joint);
    return Array.from({ length: count }, (_, index) => index === 0 ? joint : joint.clone());
  }

  private createTrack(): Group {
    const root = new Group();
    root.name = 'metro-tracks';
    const boxes = new BoxGeometry();
    const steel = new MeshStandardMaterial({ color: 0x848f96, metalness: .55, roughness: .38, emissive: 0x1e2c35, emissiveIntensity: .3 });
    const timber = new MeshStandardMaterial({ color: 0x615b51, roughness: .96 });
    const ballast = new MeshStandardMaterial({ color: 0x6c716e, roughness: 1 });
    const { start, end } = this.line;
    const spans = Math.ceil((end - start) / 5);
    const sleepers = Math.ceil((end - start) / .76);
    const rails = new InstancedMesh(boxes, steel, spans * 2);
    const bed = new InstancedMesh(boxes, ballast, spans);
    const ties = new InstancedMesh(boxes, timber, sleepers);
    const matrix = new Object3D();
    const put = (mesh: InstancedMesh, slot: number, x: number, across: number, y: number, w: number, h: number, len: number) => {
      const track = this.line.track(x);
      matrix.position.set(track.x + across * Math.cos(track.heading), track.y + y, track.z + across * Math.sin(track.heading));
      matrix.rotation.set(track.pitch, -track.heading, 0, 'YXZ');
      matrix.scale.set(w, h, len);
      matrix.updateMatrix();
      mesh.setMatrixAt(slot, matrix.matrix);
    };
    const interval = (end - start) / spans;
    for (let i = 0; i < spans; i++) {
      const x = start + (i + .5) * interval;
      put(bed, i, x, 0, -.37, 3.85, .36, interval + .13);
      put(rails, i * 2, x, railOffset, -.046, .085, .092, interval + .045);
      put(rails, i * 2 + 1, x, -railOffset, -.046, .085, .092, interval + .045);
    }
    for (let i = 0; i < sleepers; i++) put(ties, i, start + (i + .5) * (end - start) / sleepers, 0, -.17, 2.38, .15, .245);
    for (const mesh of [bed, ties, rails]) { mesh.receiveShadow = true; mesh.computeBoundingSphere(); root.add(mesh); }
    return root;
  }

  private createTunnel(): Group {
    const root = new Group();
    root.name = 'metro-tunnel';
    const concrete = new MeshStandardMaterial({ color: 0x646e75, roughness: .88, emissive: 0x273039, emissiveIntensity: .5 });
    const trackside = new MeshStandardMaterial({ color: 0x526066, roughness: .94, emissive: 0x253337, emissiveIntensity: .36 });
    const conduit = new MeshStandardMaterial({ color: 0x657680, roughness: .81, emissive: 0x3c4c53, emissiveIntensity: .42 });
    const tunnelLight = new MeshStandardMaterial({ color: 0xe4eefe, emissive: 0xc5e5ff, emissiveIntensity: .75 });
    const { tunnelStart, tunnelEnd } = this.line;
    const { y, z } = this.line.track(tunnelStart), middle = (tunnelStart + tunnelEnd) * .5, length = tunnelEnd - tunnelStart;
    const ramp = this.line.ramp, north = z - TUNNEL_HALF_WIDTH, south = z + TUNNEL_HALF_WIDTH;
    const roof = (west: number, east: number, left: number, right: number) =>
      this.box(root, concrete, (west + east) / 2, TUNNEL_ROOF - .625, (left + right) / 2, east - west, 1.25, right - left);
    roof(tunnelStart, ramp.start, north, south);
    roof(ramp.end, tunnelEnd, north, south);
    roof(ramp.start, ramp.end, north, ramp.z - ramp.halfWidth);
    roof(ramp.start, ramp.end, ramp.z + ramp.halfWidth, south);
    this.box(root, trackside, middle, y - .72, z, length, .22, 22.6);
    for (const side of [-1, 1]) {
      this.box(root, concrete, middle, y + 3.8, z + side * 11.25, length, 8.2, 1.2);
      this.box(root, conduit, middle, y + 1.66, z + side * 10.58, length, .16, .17);
      for (let x = tunnelStart + 9; x < tunnelEnd; x += 13) {
        this.box(root, tunnelLight, x, y + 6.65, z + side * 3.4, 2.75, .085, .24);
      }
    }
    for (const x of [tunnelStart, tunnelEnd]) {
      this.box(root, concrete, x, y + 7.5, z, 1.8, 1.1, 24.9);
      for (const side of [-1, 1]) this.box(root, concrete, x, y + 3.9, z + side * 11.25, 3, 8.4, 1.5);
    }
    return batchMeshes(root);
  }

  private createTrackside(): Group {
    const root = new Group(), fixtures = new Group();
    root.name = 'metro-trackside';
    const steel = new MeshStandardMaterial({ color: 0x52636b, roughness: .72, emissive: 0x26343b, emissiveIntensity: .32 });
    const red = new MeshBasicMaterial({ color: 0xde633d });
    const marker = new MeshBasicMaterial({ color: 0xe9d195 });
    for (const [x, direction] of [[this.line.start + 1, 1], [this.line.end - 1, -1]] as const) {
      const p = this.line.track(x);
      this.box(fixtures, red, x, p.y + .93, p.z, .22, .32, 3.12);
      for (const side of [-1, 1]) {
        const lateral = p.z + side * 1.06;
        this.box(fixtures, steel, x + direction * .34, p.y + .36, lateral, 1.45, .21, .33);
        this.box(fixtures, steel, x, p.y + .52, lateral, .22, .94, .24);
        this.box(fixtures, marker, x + direction * .125, p.y + .94, lateral, .04, .14, .28);
      }
    }
    const { tunnelStart, tunnelEnd } = this.line;
    for (const [x, direction, speed] of [[tunnelStart, 1, TUNNEL_KMH], [tunnelEnd, -1, TUNNEL_KMH],
      [tunnelEnd + 5, 1, OPEN_TRACK_KMH], [tunnelStart - 5, -1, OPEN_TRACK_KMH]] as const) {
      const p = this.line.track(x), z = p.z + direction * 3.65;
      this.box(fixtures, steel, x, p.y + 1.22, z, .14, 2.55, .14);
      const sign = this.sign(String(speed), .64, .61, '#ead59b', '#14232a');
      if (sign) {
        sign.position.set(x - direction * .09, p.y + 2.43, z);
        sign.rotation.y = -direction * Math.PI / 2;
        root.add(sign);
      }
    }
    for (let x = this.line.start + 44; x < this.line.end - 20; x += 70) {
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
    const { x, y, z } = this.line.track(station.x);
    const platformLength = stationPlatformLength(this.train.length), canopyLength = platformLength - 24;
    const platform = new MeshStandardMaterial({ color: 0xa4abaa, roughness: .8, emissive: 0x253137, emissiveIntensity: .42 });
    const canopy = new MeshStandardMaterial({ color: 0x273c47, roughness: .69 });
    const trim = new MeshStandardMaterial({ color: 0x167e85, roughness: .55, emissive: 0x103b3d, emissiveIntensity: .28 });
    const yellow = new MeshBasicMaterial({ color: 0xd7af42 });
    const asphalt = new MeshStandardMaterial({ color: 0x34434b, roughness: .98 });
    const streetLight = new MeshBasicMaterial({ color: 0xd9ecee });
    this.box(staticParts, platform, x, y + .46, z - PLATFORM_OFFSET, platformLength, 1.16, PLATFORM_WIDTH);
    this.box(staticParts, yellow, x, y + 1.049, z - 1.92, platformLength, .015, .22);
    for (const end of [-1, 1]) {
      const mark = x + end * this.train.length / 2;
      this.box(staticParts, canopy, mark, y + 1.62, z - 2.04, .10, 1.16, .11);
      this.box(staticParts, yellow, mark, y + 2.18, z - 2.04, .12, .31, .43);
    }
    if (!this.line.inTunnel(x)) {
      this.box(staticParts, canopy, x, y + 5.05, z - 4.1, canopyLength, .28, 5.4);
      this.box(staticParts, trim, x, y + 4.85, z - 1.48, canopyLength, .21, .12);
      for (let offset = -canopyLength / 2 + 7; offset < canopyLength / 2 - 3; offset += 16) {
        this.box(staticParts, canopy, x + offset, y + 2.95, z - 6.08, .24, 3.8, .23);
        this.box(staticParts, streetLight, x + offset, y + 4.89, z - 3.8, 2.4, .08, .14);
      }
    }
    const access = this.line.stationAccess(station);
    this.walkway(staticParts, platform, x, access.startZ, access.endZ, access.startY, access.endY, access.halfWidth * 2, false);
    if (this.line.inTunnel(x)) {
      const { start, end, z: center, halfWidth, highY, lowY } = this.line.ramp;
      this.walkway(staticParts, platform, center, start, end, lowY, highY, halfWidth * 2, true);
      this.box(staticParts, asphalt, (start + end) / 2, highY + .009, center - halfWidth - 1.15, end - start + 5, .008, 2.05);
      for (const [label, signX, signY, signZ] of [
        ['地面出口 →', start + 1, lowY, center - 1.98], ['← 地下站台', end + 1, highY, center - 2.9],
      ] as const) {
        this.box(staticParts, trim, signX, signY + .86, signZ, .12, 1.72, .12);
        const direction = this.sign(label, 2.2, .47);
        if (direction) { direction.position.set(signX - .075, signY + 1.73, signZ); direction.rotation.y = -Math.PI / 2; root.add(direction); }
      }
      for (const side of [-1, 1]) {
        const edge = center + side * (halfWidth - .06);
        this.walkway(staticParts, trim, edge, start, end, lowY + .98, highY + .98, .1, true);
        this.box(staticParts, trim, (start + end) / 2, highY + .89, edge, end - start, .12, .1);
        for (let along = start + .5; along < end; along += 2.8) {
          this.box(staticParts, trim, along, highY + .43, edge, .095, .86, .095);
          this.box(staticParts, trim, along, this.line.rampHeight(along) + .43, edge, .095, .86, .095);
        }
      }
    }
    this.box(staticParts, asphalt, x, .25, (ROAD_EDGE + station.roadEnd) / 2, 12, .1, station.roadEnd - ROAD_EDGE + .15);
    this.box(staticParts, platform, x, .33, station.roadEnd - 2, 13, .15, 4);
    for (let roadZ = ROAD_EDGE + 2; roadZ < station.roadEnd - 3; roadZ += 4) {
      this.box(staticParts, streetLight, x, .305, roadZ, .11, .012, 1.65);
    }
    for (const side of [-1, 1]) this.box(staticParts, canopy, x + side * 4.1, 1.86, station.roadEnd - 1.55, .22, 3, .22);
    this.box(staticParts, trim, x, 3.5, station.roadEnd - 1.55, 8.6, .36, .9);
    root.add(batchMeshes(staticParts));
    const stationSign = this.sign(station.name + '站');
    if (stationSign) {
      stationSign.position.set(x, 3.52, station.roadEnd - 2.012);
      stationSign.rotation.y = Math.PI;
      root.add(stationSign);
      const platformSign = new Mesh(new PlaneGeometry(signWidth, 1.12), stationSign.material);
      platformSign.position.set(x + 22, y + 3.55, z - 6.15);
      root.add(platformSign);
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
    const root = new Group(), body = new Group();
    root.name = `metro-car-${index + 1}`;
    const length = this.train.consist.carLength;
    const { centers, width } = carDoors(this.train.consist);
    if (this.kit) {
      const cabEnds = [-1, 1].filter(side => side < 0 ? eastCab : westCab);
      const details = this.kit.buildCar(root, length, centers, width, cabEnds);
      const controls = cabEnds.map(side => this.createCab(root, body, side * length / 2, side));
      if (controls.length) root.add(batchMeshes(body));
      this.prepareDoors(details.doors);
      return { root, controls, details, doors: details.doors };
    }
    return this.createFallbackCar(root, body, length, centers, width / 2, westCab, eastCab);
  }

  private createFallbackCar(root: Group, body: Group, length: number, centers: number[], halfWidth: number, westCab: boolean, eastCab: boolean) {
    const white = new MeshStandardMaterial({ color: 0xc8d5d5, roughness: .5, metalness: .17 });
    const dark = new MeshStandardMaterial({ color: 0x202d37, roughness: .76 });
    const teal = new MeshStandardMaterial({ color: 0x16888a, metalness: .18, roughness: .58 });
    const window = new MeshStandardMaterial({ color: 0x233c4e, roughness: .32, metalness: .29, emissive: 0x152839, emissiveIntensity: .55 });
    const lamps = new MeshBasicMaterial({ color: 0xd4f4ff });
    const controls: CabControls[] = [];
    this.box(body, white, 0, .98, 0, 2.83, .55, length);
    this.box(body, white, 0, 3.49, 0, 2.83, .35, length);
    this.box(body, dark, 0, 3.71, 0, 2.52, .19, length - .45);
    this.box(body, dark, 0, .67, 0, 2.05, .48, length - .9);
    for (const cabSide of [-1, 1]) {
      const z = cabSide * length / 2;
      const cab = cabSide < 0 ? eastCab : westCab;
      this.box(body, dark, 0, 1.47, z, 2.78, .4, .09);
      this.box(body, dark, 0, 3.08, z, 2.76, .38, .09);
      for (const side of [-1, 1]) {
        this.box(body, dark, side * 1.21, 2.27, z, .33, 1.44, .12);
        if (cab) this.box(body, lamps, side * .91, 1.53, z + cabSide * .08, .28, .15, .055);
      }
      if (cab) {
        controls.push(this.createCab(root, body, z, cabSide));
      } else this.box(body, dark, 0, 2.23, z + cabSide * .19, 1.19, 1.7, .52);
    }
    const doorParts = [
      { name: 'metro-sliding-doors', x: 1.44, y: 2.22, width: .115, height: 2.05, depth: halfWidth - .008, material: white },
      { name: 'metro-door-windows', x: 1.505, y: 2.64, width: .035, height: .74, depth: halfWidth * .64, material: window },
      { name: 'metro-door-trim', x: 1.51, y: 1.82, width: .03, height: .12, depth: halfWidth - .02, material: teal },
    ];
    const doorGeometry = new BoxGeometry();
    const panels = doorParts.map(({ name, material, x, ...size }) => {
      const mesh = new InstancedMesh(doorGeometry, material, centers.length * 2);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.receiveShadow = true;
      root.add(mesh);
      return { mesh, x: -x, ...size };
    });
    const doors: MetroDoors = { panels, centers, halfWidth, position: 0 };
    this.prepareDoors(doors);
    for (const z of centers) for (const direction of [-1, 1]) {
      const center = z + direction * halfWidth / 2;
      for (const part of doorParts) this.box(body, part.material, part.x, part.y, center, part.width, part.height, part.depth);
    }
    const bogie = length * .322;
    for (const side of [-1, 1]) {
      for (let i = 0; i <= centers.length; i++) {
        const start = i === 0 ? -length / 2 : centers[i - 1] + halfWidth;
        const end = i === centers.length ? length / 2 : centers[i] - halfWidth;
        const span = end - start, center = (start + end) / 2;
        this.box(body, white, side * 1.37, 2.36, center, .1, 2.03, span);
        const windows = Math.ceil(span / 2.9);
        for (let j = 0; j < windows; j++) {
          this.box(body, window, side * 1.435, 2.61, start + span / windows * (j + .5), .044, .91, span / windows - .25);
        }
        this.box(body, teal, side * 1.438, 1.82, center, .035, .12, span);
      }
      for (const z of [-bogie - .8, -bogie + .8, bogie - .8, bogie + .8]) {
        const wheel = new Mesh(new CylinderGeometry(.37, .37, .165, 12).rotateZ(Math.PI / 2), dark);
        wheel.position.set(side * railOffset, .37, z); body.add(wheel);
      }
    }
    root.add(batchMeshes(body));
    return { root, controls, doors };
  }

  private prepareDoors(doors: MetroDoors): void {
    this.updateDoors(doors, 1);
    for (const { mesh } of doors.panels) mesh.computeBoundingSphere();
    this.updateDoors(doors, this.train.doorPosition);
  }

  private createCab(root: Group, body: Group, front: number, side: number): CabControls {
    const deskZ = front - side * .81;
    const desk = new MeshStandardMaterial({ color: 0x3b515b, roughness: .68, emissive: 0x243b47, emissiveIntensity: .66 });
    const bezel = new MeshStandardMaterial({ color: 0x1f2c34, roughness: .62, emissive: 0x1d2b38, emissiveIntensity: .54 });
    const ribs = new MeshStandardMaterial({ color: 0x5f7881, roughness: .7, emissive: 0x314753, emissiveIntensity: .35 });
    const red = new MeshBasicMaterial({ color: 0xd75046 });
    const door = new MeshBasicMaterial(), active = new MeshBasicMaterial(), protection = new MeshBasicMaterial();
    const seatZ = front - side * 2.32;
    this.box(body, ribs, side * .23, 1.35, seatZ, .29, .38, .3);
    this.box(body, bezel, side * .23, 1.59, seatZ, .53, .16, .53);
    this.box(body, desk, side * .23, 1.97, seatZ - side * .24, .50, .72, .11);
    this.box(body, desk, 0, 1.91, deskZ, 2.63, .32, .77);
    this.box(body, ribs, 0, 2.035, deskZ - side * .385, 2.6, .08, .055);
    this.box(body, bezel, 0, 2.115, deskZ + side * .07, 1.49, .12, .46);
    this.instruments.forEach(({ material }, index) => {
      const screen = new Mesh(new PlaneGeometry(.64, .32), material);
      screen.rotation.set(-Math.PI / 2 + .17, side > 0 ? Math.PI : 0, 0, 'YXZ');
      screen.position.set((index ? -.37 : .37) * side, 2.205, deskZ + side * .07);
      body.add(screen);
    });
    for (const across of [-1, 1]) {
      this.box(body, desk, across * 1.345, 2.13, front - side * .52, .11, .66, 1.18);
      this.box(body, ribs, across * 1.29, 2.5, front - side * .4, .055, .045, .82);
    }
    this.box(body, bezel, 0, 3.24, front - side * .065, 1.92, .12, .11);
    this.box(body, ribs, side * .7, 1.87, front - side * .043, .96, .035, .032);
    const leverSide = side * .96;
    this.box(body, bezel, leverSide, 2.08, deskZ, .43, .075, .48);
    for (let i = 0; i < 6; i++) this.box(body, ribs, leverSide + .13, 2.126, deskZ + (i - 2.5) * .063, .076, .014, .027);
    const lever = new Group();
    lever.name = 'metro-cab-lever';
    lever.position.set(leverSide - .065, 2.111, deskZ - side * .055);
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

  private box(root: Group, material: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z: number,
    width: number, height: number, length: number): void {
    const mesh = new Mesh(new BoxGeometry(width, height, length), material);
    mesh.position.set(x, y, z);
    root.add(mesh);
  }

  dispose(): void {
    this.modelRequest?.abort();
    this.modelRequest = undefined;
    if (this.root) disposeAircraftObject(this.root);
    this.kit = undefined;
    this.root = undefined;
    this.formation = undefined;
    this.cars = [];
    this.couplers = [];
    this.instruments = [];
  }
}

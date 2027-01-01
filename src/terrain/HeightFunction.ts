import { accessRoadProfile } from '../road/RoadProfile';
import { hashSeed } from '../world/WorldSeed';
import { Noise } from './Noise';
import { WaterField } from './WaterField';
import { isExtraterrestrial, absoluteElevation, DEFAULT_OPTIONS, supportsRoadValley, type TerrainKind, type WorldOptions } from '../world/WorldOptions';
import { MountainRanges } from './MountainRanges';
import { TerrainRegions } from './TerrainRegions';
import { MainRoadCourse } from '../road/MainRoadCourse';
import type { RoadCorridor } from '../road/RoadCorridor';
import { RoadGenerator, type RoadTerrain } from '../road/RoadGenerator';
import { planetHeight } from './PlanetTerrain';
import { volcanicRelief } from './Volcanoes';
import { alpineGorge, mountainIncision, mountainShoulder } from './MountainErosion';
import { stratifiedHeight } from './RockStrata';
import { railLocal } from '../metro/RailFrame';
import { MetroLine } from '../metro/MetroLine';
import type { MetroLayout } from '../metro/MetroConfig';
import { createAirportPlacements, airportTerrainHeight, type AirportPlacement } from '../aviation/AirportPlacement';

function terrace(level: number): number {
  const base = Math.floor(level), t = Math.min(1, Math.max(0, (level - base - .24) / .52));
  return base + t * t * (3 - 2 * t);
}

export class HeightFunction {
  readonly noise: Noise;
  readonly ranges: MountainRanges;
  readonly accessRoad;
  readonly airports: readonly AirportPlacement[];
  readonly metroLine: MetroLine;
  readonly mainRoad: RoadGenerator;
  private readonly opening?: { x: number; z: number; y: number; length: number };
  readonly water?: WaterField;
  readonly roadTerrain: RoadTerrain;
  readonly regionSize: number;
  private readonly regions?: TerrainRegions;
  private readonly valleyWidth: number;
  private readonly oceanOffset: number = 0;
  private readonly islandGround?: (x: number, z: number, shore?: number) => number;

  constructor(readonly seed: string, readonly terrain: TerrainKind = 'alpine', roadType: WorldOptions['roadType'] = 'mountain', private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS, metroLayout?: MetroLayout) {
    this.noise = new Noise(hashSeed(seed)); this.ranges = new MountainRanges(seed, (roadType === 'highway' ? 64000 : 32000) / options.mountainDensity);
    this.accessRoad = accessRoadProfile(options);
    this.regionSize = options.regionSize;
    if (terrain === 'mixed') this.regions = new TerrainRegions(seed, this.regionSize);
    const natural = (x: number, z: number) => this.naturalSample(x, z);
    this.roadTerrain = {
      course: options.eastbound && options.routeStyle !== 0 ? new MainRoadCourse(seed, options) : undefined,
      sample: (x, z) => airportTerrainHeight(this.airports, x, z, natural),
      route: z => this.route(z),
    };
    this.valleyWidth = supportsRoadValley(terrain) ? options.valleyWidth : 0;
    const ascending = options.elevationDirection === 'random' ? hashSeed(`${seed}:altitude-start`) % 2 === 0 : options.elevationDirection === 'up';
    const start = absoluteElevation(options) ? (ascending ? options.altitudeMin : options.altitudeMax) - 1 : this.naturalSample(128, 128);
    if (terrain === 'ocean' && options.mountainHeight === 'natural' && absoluteElevation(options))
      this.oceanOffset = start - this.naturalSample(128, 128);
    this.airports = createAirportPlacements(seed, natural, z => this.ranges.sample(z).x, start);
    const water = terrain === 'ocean' ? 'ocean' : options.water;
    this.mainRoad = new RoadGenerator(seed, this.roadTerrain, options);
    const bridge = this.mainRoad.firstBridge;
    if (bridge) this.opening = { ...bridge.position, length: options.landmarkLength };
    if (water !== 'off' && !isExtraterrestrial(terrain)) this.water = new WaterField(this, water, options);
    if (this.water?.kind === 'ocean' && options.mountainHeight === 'range') {
      const field = this.water;
      this.islandGround = (x, z, shore = field.distance(x, z)) => field.bed(shore, this.roadTerrain.sample(x, z));
    }
    this.metroLine = new MetroLine(metroLayout, this.airports[0].elevation, options, hashSeed(`${seed}:rail`) ^ (metroLayout?.spacingSeed ?? 1),
      this.mainRoad, seed, this.islandGround ?? this.roadTerrain.sample);
  }

  route(z: number) {
    if (this.terrain !== 'alpine') return;
    const guide = this.ranges.sample(z);
    if (this.options.mountainHeight === 'range') {
      const derivative = this.options.terrainRelief * (this.options.mountainMax - this.options.mountainMin) / (900 * Math.PI * (1 + ((guide.height * this.options.terrainRelief - 1400) / 900) ** 2));
      return { ...guide, height: this.remapHeight(guide.height), grade: guide.grade * derivative };
    }
    return { ...guide, height: this.remapHeight(guide.height), grade: guide.grade * this.options.terrainRelief };
  }

  railDeckWidth(x: number, z: number) {
    const bridge = this.metroLine.sharedBridge;
    const at = railLocal(x, z);
    if (!bridge || at.x < bridge.start || at.x > bridge.end || Math.abs(bridge.z - at.z) >= .1) return 0;
    const { point, center, width } = this.metroLine.bridgeSection(at.x);
    // The towers straddle the road center, even when a single track has an offset walkway.
    return width + 2 * Math.abs(point.z + center - bridge.z);
  }

  sample(x: number, z: number): number {
    return this.transportHeight(x, z);
  }

  landscapeAt(x: number, z: number): TerrainKind {
    if (!this.regions) return this.terrain;
    let current = this.terrain, max = 0;
    for (const [kind, weight] of this.regions.at(x, z)) {
      if (weight > max) { current = kind; max = weight; }
    }
    return current;
  }

  volcanicWeight(x: number, z: number) {
    return this.regions?.at(x, z).get('volcanic') ?? Number(this.terrain === 'volcanic');
  }

  private transportHeight(x: number, z: number, shore?: number): number {
    if (this.islandGround && this.water) {
      shore ??= this.water.distance(x, z);
      if (shore <= 16) return this.water.bed(shore, 0);
    }
    let ground = this.islandGround?.(x, z, shore) ?? this.roadTerrain.sample(x, z);
    const rail = railLocal(x, z);
    const bridge = this.opening;
    if (bridge) {
      const outside = Math.max(z - bridge.z, bridge.z - bridge.length - z);
      const side = Math.abs(x - bridge.x);
      if (outside < 12100 && side < 2000) {
        const fade = (d: number) => d <= 0 ? 1 : d >= 1 ? 0 : 1 - d * d * (3 - 2 * d);
        const north = bridge.z - bridge.length - z;
        if (north > 900 && this.metroLine.sharedBridge) {
          const road = this.metroLine.guide!.roadAt(rail.x);
          if (road) {
            const line = this.metroLine, id = line.nearestStationId(rail.x);
            const distance = line.isCoveredStation(id) ? Math.min(rail.x - line.stationX(id - 1), line.stationX(id + 1) - rail.x)
              : Math.abs(rail.x - line.stationX(id));
            const width = Math.abs(x - road.x);
            const apron = fade((width - 100) / 540) * fade((north - 11000) / 1100) * (1 - fade((north - 900) / 300));
            const ridge = 410 * (1 - fade((distance - 220) / 450));
            ground += (Math.min(ground, road.y - 6 + ridge + .3 * Math.max(0, width - 80)) - ground) * apron;
          }
        }
        const exit = Math.max(0, north - 700);
        const valley = fade((north - 2400) / 2600) * fade((side - 320) / 680);
        const bed = bridge.y - 7 + exit * Math.min(.055, this.options.maxGrade) + Math.max(0, side - 320) * .23;
        if (north > 0 && this.metroLine.sharedBridge) ground += (Math.min(ground, bed) - ground) * valley * (1 - fade(north / 300));
        const blend = fade((outside - 250) / 580) * fade((side - 60) / 640);
        const channel = bridge.y - this.options.landmarkClearance + Math.max(0, side - 60) * .14 + Math.min(0, outside) * .015;
        ground += (Math.min(ground, channel) - ground) * blend;
      }
    }
    return this.metroLine.terrainHeight(rail.x, rail.z, this.airports[0].elevation, ground);
  }

  surface(x: number, z: number, corridor: RoadCorridor | undefined, shore?: number, ceiling = Infinity, natural?: number): number {
    if (this.water && this.water.kind !== 'ocean') natural ??= this.sample(x, z);
    shore ??= this.water?.distance(x, z, corridor, natural);
    if (this.water && shore !== undefined && shore <= 16) return this.water.bed(shore, 0);
    if (this.islandGround) {
      natural = this.transportHeight(x, z, shore);
      shore = undefined;
    } else natural ??= this.sample(x, z);
    const ground = corridor?.height(x, z, natural, true) ?? natural;
    let surface = this.water && shore !== undefined ? this.water.bed(shore, ground, natural) : ground;
    if (surface > natural) {
      const rail = railLocal(x, z);
      surface = this.metroLine.limitFill(rail.x, rail.z, surface);
    }
    if (!corridor || surface <= ceiling) return surface;
    // The shoreline shapes the visible hillside, never the buried roadbed.
    const bed = corridor.height(x, z, natural);
    return bed < ground && bed <= ceiling ? bed : surface;
  }

  naturalSample(x: number, z: number): number {
    const density = this.options.mountainDensity, sx = 128 + (x - 128) * density, sz = 128 + (z - 128) * density;
    if (this.terrain === 'ocean') return this.oceanOffset + this.remapHeight(64 + this.noise.fractal(sx / 1250, sz / 1250, 3) * 15
      + this.noise.sample(sx / 160, sz / 160) * 2.4);
    if (this.terrain === 'moon' || this.terrain === 'mars')
      return this.remapHeight(planetHeight(this.noise, sx, sz, this.terrain === 'mars'));
    const fields = this.terrainFields(x, z, sx, sz);
    const course = this.roadTerrain.course;
    const lateral = !this.valleyWidth ? 0 : course ? course.valleyDistance(x, z) : Math.abs(x - this.ranges.sample(z).x);
    if (!this.regions) return this.remapHeight(this.regionalHeight(this.terrain, fields, lateral));
    let height = 0;
    for (const [terrain, weight] of this.regions.at(x, z)) height += weight * this.regionalHeight(terrain, fields, lateral);
    return this.remapHeight(height);
  }

  private regionalHeight(terrain: TerrainKind, fields: ReturnType<HeightFunction['terrainFields']>, lateral: number) {
    const { x, z, sx, sz } = fields;
    let height = this.naturalHeight(terrain, fields);
    let cone = terrain === 'volcanic' ? volcanicRelief(this.noise, x, z, this.options.mountainDensity) : 0;
    if (!this.valleyWidth) return height + cone;
    if (cone) {
      const gap = Math.min(this.valleyWidth * .4, 400);
      const fade = Math.max(0, Math.min(1, (lateral - gap) / 320));
      cone *= fade * fade * (3 - 2 * fade);
    }
    // Broad basins open up the valley. The original ridges reappear along its flanks.
    const width = this.valleyWidth * (1 + fields.region * .32 + fields.basin * .25
      + (this.roadTerrain.course || terrain === 'terraces' ? 0 : (fields.wz - sz) / 2300 + fields.basin * .14));
    const t = Math.max(0, (lateral - width) / (this.valleyWidth * .65 + 650));
    if (t < 1) {
      const base = 410 + this.noise.sample(sx / 10500, sz / 10500) * 135;
      const sweeping = this.roadTerrain.course !== undefined || terrain === 'terraces';
      const shoulder = sweeping ? width * .35 : Math.min(terrain === 'forest' ? 460 : 320, width * .35);
      const span = sweeping ? width * .65 : Math.min(600, width * .65);
      const u = Math.max(0, Math.min(1, (lateral - shoulder) / Math.max(350, span)));
      const flank = u * u * (3 - 2 * u);
      let floor = base + fields.region * 32 - fields.basin * 18 + Math.tanh((height - base) / 540) * (24 + flank * 60)
        + fields.medium * .085 + fields.detail * .22;
      if (terrain === 'terraces') {
        const shelf = lateral / Math.max(180, this.valleyWidth * .25) + fields.medium / 260;
        floor = 410 + (floor - 410) * .22 + terrace(shelf) * 9;
        floor += terrace(Math.max(0, (floor - 453) / 12)) * 14;
      }
      if (flank && (terrain === 'forest' || terrain === 'autumn' || terrain === 'meadow')) {
        const hills = terrain === 'forest' ? 170 : terrain === 'autumn' ? 120 : 82;
        const fold = this.noise.sample(fields.wx / 540 + 13, fields.wz / 820 - 23);
        const coast = this.options.water === 'coast' && terrain === 'meadow' ? .18 : 1;
        floor += coast * flank * (hills * (.65 + .52 * fold) + fields.medium * .25);
      }
      if (flank && terrain === 'tundra') {
        const drumlin = this.noise.sample(fields.wx / 275, fields.wz / 880);
        floor += flank * (30 + 93 * drumlin + fields.medium * .18);
      }
      if (flank && terrain === 'dunes') {
        const wind = fields.wx * .024 + fields.wz * .009 + this.noise.sample(fields.wx / 500, fields.wz / 640) * 1.9;
        const crest = Math.sin(wind) + .28 * Math.sin(2 * wind - .4);
        floor += flank * (27 + 6 * fields.region) * crest;
      }
      if (flank && terrain === 'desert') {
        const bedrock = 225 * this.noise.ridged(fields.wx / 480, fields.wz / 800, 2);
        floor += flank * stratifiedHeight(bedrock, 42, .62);
      }
      if (flank && terrain === 'glacial') {
        const ribs = this.noise.ridged(fields.wx / 240 + 15, fields.wz / 720, 2);
        floor += flank * flank * (195 + fields.ranges * .08 + ribs * 95);
      }
      if (flank && (terrain === 'karst' || terrain === 'badlands')) {
        const karst = terrain === 'karst';
        const rock = this.noise.sample((sx + fields.wx) / 530 + 41, (sz + fields.wz) / 590 - 87);
        const v = Math.max(0, Math.min(1, karst ? (.18 - rock) / .91 : (rock + .38) / .83));
        const rise = (karst ? sweeping ? 172 : 260 : 205) * v * v * (3 - 2 * v);
        floor += flank * (karst ? rise : stratifiedHeight(rise, 60, .42));
      }
      height = floor + (height - floor) * t * t * (3 - 2 * t);
    }
    return height + cone;
  }

  private remapHeight(height: number): number {
    height *= this.options.terrainRelief;
    return this.options.mountainHeight === 'natural' ? height : this.options.mountainMin
      + (this.options.mountainMax - this.options.mountainMin) * (0.5 + Math.atan((height - 1400) / 900) / Math.PI);
  }

  private terrainFields(x: number, z: number, sx: number, sz: number) {
    const warpX = this.noise.fractal(sx / 4200, sz / 4200, 2) * 650;
    const warpZ = this.noise.fractal(sx / 4200 + 73, sz / 4200 - 29, 2) * 650;
    const wx = sx + warpX, wz = sz + warpZ;
    const macro = (this.noise.fractal(wx / 6200, wz / 6200, 3) + 1) * 820;
    const ranges = this.noise.ridged(wx / 3400, wz / 4600, 4) * 3100;
    const medium = this.noise.fractal(wx / 380, wz / 380, 3) * 145;
    const detail = this.noise.fractal(x / 90, z / 90, 2) * 18;
    const region = this.noise.fractal(wx / 8700 + 19, wz / 7300 - 37, 2);
    const basin = Math.max(0, this.noise.sample(wx / 2100 + 53, wz / 1700 - 71));
    return { x, z, sx, sz, wx, wz, macro, ranges, medium, detail, region, basin };
  }

  private naturalHeight(terrain: TerrainKind, fields: ReturnType<HeightFunction['terrainFields']>): number {
    const { x, z, sz, wx, wz, macro, ranges, medium, detail, region, basin } = fields;
    if (terrain === 'terraces') {
      const channel = Math.abs(this.noise.sample(wx / 2250, wz / 3800 + 41));
      const shelves = terrace(channel * 6 + medium / 260);
      return 215 + macro * .17 + shelves * (32 + 9 * region) + medium * .05 + detail * .16 - basin * 35;
    }
    if (terrain === 'glacial') {
      const axis = wx + this.noise.fractal(wz / 3600, 65, 2) * 820;
      const side = Math.abs(Math.sin(axis / 1550));
      const wall = Math.min(1, Math.max(0, (side - .18) / .61));
      const cirques = this.noise.ridged(wx / 620, wz / 1050, 2);
      return 255 + macro * .17 + medium * .11 + detail * .25
        + wall * wall * (3 - 2 * wall) * (840 + ranges * .56 + cirques * 510 - basin * 300);
    }
    if (terrain === 'autumn') return 210 + macro * 0.3 + ranges * 0.1
      + this.noise.fractal(wx / 1300 + 17, wz / 1900, 3) * 190 + medium * 0.2 + detail * 0.3 - basin * 85;
    if (terrain === 'volcanic') {
      const t = Math.max(0, Math.min(1, (this.noise.sample(wx / 2100, wz / 2300) + 0.2) / 0.95));
      const lavaRidges = this.noise.ridged(wx / 480, wz / 810, 2);
      return 330 + macro * .16 + t * t * (3 - 2 * t) * 290
        + lavaRidges * (50 + basin * 80) + medium * 0.18 + detail * 0.45;
    }
    if (terrain === 'tundra') {
      const valley = Math.sin(wx / 2400 + this.noise.fractal(wz / 4800, 31, 2) * 1.8);
      const flank = 1 - Math.exp(-valley * valley * 5);
      return 280 + macro * 0.2 + flank * (650 + ranges * 0.38) + medium * 0.13 + detail * 0.25;
    }
    if (terrain === 'meadow') return 230 + macro * 0.22 + ranges * 0.025
      + this.noise.fractal(wx / 950, wz / 1350, 3) * 95 + medium * 0.14 + detail * 0.15;
    if (terrain === 'badlands') {
      const ridge = this.noise.ridged(wx / 1400, wz / 1900, 1);
      const t = Math.max(0, Math.min(1, (ridge - 0.22) / 0.58));
      const towers = t * t * (3 - 2 * t);
      const washes = this.noise.ridged(wx / 180 + 37, wz / 650 - 81, 2);
      const bedrock = 320 + macro * 0.2 + towers * (650 + (region + 1) * 230);
      return stratifiedHeight(bedrock, 72 + (region + 1) * 20, towers * 0.72)
        - washes * basin * 55 + medium * 0.24 + detail * 0.2;
    }
    if (terrain === 'karst') {
      const t = Math.max(0, Math.min(1, (this.noise.sample(wx / 840, wz / 1100) + 0.25) / 0.85));
      const peaks = t * t * (3 - 2 * t);
      const shoulders = this.noise.ridged(wx / 1600 + 81, wz / 1250 - 47, 3);
      return 180 + macro * 0.2 + peaks * (700 + (region + 1) * 200) + shoulders * 95 + medium * 0.12 + detail * 0.25;
    }
    if (terrain === 'forest') return 180 + macro * 0.34 + ranges * (0.2 + (region + 1) * 0.12) + medium * (0.3 + basin) + detail * 0.55
      + (this.noise.ridged(wx / 180, wz / 280, 2) - 0.5) * 26 - basin * basin * 115;
    if (terrain === 'dunes') {
      const u = wx * 0.94 + wz * 0.34, v = -wx * 0.42 + wz * 0.91;
      const dunes = Math.sin(u / 145 + this.noise.sample(wx / 620, wz / 720) * 3) * (0.7 + region * 0.3)
        + Math.sin(v / 230 + this.noise.sample(wx / 1200 + 73, wz / 900) * 2) * (0.3 - region * 0.3);
      const crossed = this.noise.ridged(wx / 450 - 17, wz / 280 + 31, 2);
      return 150 + macro * 0.18 + ranges * 0.06 + (dunes + 1) ** 2 * (15 + (region + 1) * 12) * (1 - basin * 0.55)
        + crossed * 25 + medium * 0.12;
    }
    if (terrain === 'desert') {
      const mesa = this.noise.ridged(wx / 1900, wz / 2400, 2);
      const t = Math.max(0, Math.min(1, (mesa - 0.26 - region * 0.09) / (0.42 + basin * 0.16)));
      const dunes = Math.sin(wx / 115 + this.noise.sample(wx / 700, wz / 700) * 3 + wz / 330) * 22;
      const gullies = this.noise.ridged(wx / 240, wz / 650, 2);
      const bedrock = 220 + macro * 0.24 + t * t * (3 - 2 * t) * (850 + (region + 1) * 240);
      return stratifiedHeight(bedrock, 80 + (region + 1) * 24, t * 0.78)
        + medium * 0.2 + dunes * (1 - t) + detail * 0.15 - gullies * basin * (1 - t) * 70;
    }
    const density = this.options.mountainDensity;
    const alpine = (axis: number, offset?: number) => {
      const guide = this.ranges.sample(axis);
      const lateral = offset ?? Math.abs(x - guide.x);
      const width = (350 + this.noise.sample(sz / 5100, 149) * 180 - guide.level * 150) / density;
      const valleyWidth = this.roadTerrain.course ? width : Math.max(480, width);
      const flank = Math.max(0, Math.min(1, (lateral - valleyWidth) * density / (1250 + region * 350)));
      const relief = flank * flank * (3 - 2 * flank);
      const saddle = Math.min(1, Math.abs(axis - this.ranges.passZ(guide.id)) * density / 1600);
      const ribs = this.noise.ridged(wx / 180, wz / 290, 2);
      const crests = this.noise.ridged(wx / 1250 + 31, wz / 1700 - 53, 2);
      const gorge = alpineGorge(this.noise, wx, sz, guide.level) * (1 - relief * .65) * saddle;
      return guide.height + relief * (180 + ranges * (0.12 + guide.level * (0.65 + region * 0.25)) + macro * 0.12
        + crests ** 3 * (240 + guide.level * 650) + (ribs - 0.45) * (55 + guide.level * 135))
        + mountainShoulder(relief, guide.level, ribs, crests, saddle)
        + medium * (0.1 + saddle * 0.3) + detail * 0.45 - gorge - mountainIncision(this.noise, wx, wz, relief, guide.level);
    };
    const course = this.roadTerrain.course;
    if (!course || x <= 350 || z >= -500 || z <= -12500) return alpine(z);
    const turn = Math.max(0, Math.min(1, (-z - 3200) / 1600, (z + 8600) / 1800));
    const t = Math.min(1, (x - 2000 + 1650 * turn) / 1100, (-500 - z) / 1500, (z + 12500) / 3500);
    if (t <= 0) return alpine(z);
    const width = this.options.roadType === 'highway' ? 1100 : 550;
    const east = alpine(course.eastCoordinate(x), Math.abs(z - course.center(x)) - width);
    if (t >= 1) return east;
    const north = alpine(z);
    return north + (east - north) * t * t * (3 - 2 * t);
  }
}

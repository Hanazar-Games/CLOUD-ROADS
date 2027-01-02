import { accessRoadProfile } from '../road/RoadProfile';
import { TerminalLink } from './TerminalLink';
import { DEFAULT_METRO_CONSIST, consistLength, METRO_GAP_MAX, PLATFORM_TRACK_SPACING, railGradeFromRoad, platformLevelHalf, stationPlatformLength, stationThroat, AIRPORT_METRO_MODELS, AIRPORT_FREIGHT_MODELS, RAIL_GEOMETRY_RANGES, DEFAULT_METRO_LAYOUT, DEFAULT_RAIL_GEOMETRY, type MetroLayout, type RailDeparture, type RailRoute } from './MetroConfig';
import { RAIL_ORIGIN } from './RailFrame';
import { createRng, hashSeed } from '../world/WorldSeed';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { ROAD_START } from '../road/RoadSegment';
import type { RoadGenerator } from '../road/RoadGenerator';
import { MainRoadGuide, RailElevation } from './MainRoadGuide';
import { skylightRise, stationDesign } from './StationDesign';
import { RAMP_EXTENT, RAMP_X, rampSurface } from './StationRamp';
import { DEEP_GARAGE_HALF, parkingFloor, stationPlaza } from './StationPlaza';

const smooth = (t: number) => {
  const n = Math.min(1, Math.max(0, t));
  return n * n * (3 - 2 * n);
};
// A constant slope between symmetric parabolic transitions.
const rampBlend = (t: number, ease = .2): number => {
  if (t <= 0 || t >= 1) return t <= 0 ? 0 : 1;
  if (t < ease) return t * t / (2 * ease * (1 - ease));
  if (t > 1 - ease) return 1 - (1 - t) ** 2 / (2 * ease * (1 - ease));
  return (t - ease / 2) / (1 - ease);
};
// A smooth maximum over a pair of limiting ramps. Its slope stays between the three input slopes.
const smoothMaximum = (depth: number, low: number, high: number) => {
  if (depth >= high) return depth;
  if (depth <= low) return (low + high) / 2;
  return depth + (high - depth) ** 2 / (2 * (high - low));
};
// Count only the length available for changing altitude. Ease to a stop before each platform.
function airportApproach(limit: number, half: number, next: () => number) {
  const gaps: { start: number; end: number; base: number; ease: number }[] = [];
  let start = 0, base = 0;
  while (base < limit) {
    const stop = next();
    const end = Math.min(stop - half, start + limit - base + 72);
    if (end > start) {
      const ease = Math.min(36, (end - start) / 2);
      gaps.push({ start, end, base, ease });
      base += end - start - ease;
    }
    start = Math.max(start, stop + half);
  }
  const end = gaps.at(-1)!.end;
  return { end, distance(x: number) {
    if (x >= end) return x;
    let lo = 0, hi = gaps.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x <= gaps[mid].end) hi = mid;
      else lo = mid + 1;
    }
    const gap = gaps[lo], span = gap.end - gap.start;
    return gap.base + (span - gap.ease) * rampBlend((x - gap.start) / span, gap.ease / span);
  } };
}

const railBlend = (t: number) => {
  const n = Math.min(1, Math.max(0, t));
  return n * n * n * (10 + n * (-15 + 6 * n));
};
const railJoinFraction = (separation: number, clearance = .06): number => {
  let low = 0, high = 1;
  for (let i = 0; i < 13; i++) {
    const middle = (low + high) / 2;
    if (railBlend(middle) * separation < clearance) low = middle;
    else high = middle;
  }
  return high;
};

export interface MountainTunnel { start: number; end: number }

export interface BoreSection {
  north: number; south: number; margin: number; crown: number; arch: number;
}

export function vaultHeight(bore: BoreSection, z: number) {
  const edge = Math.min(z - bore.north, bore.south - z);
  const t = Math.max(0, Math.min(1, 1 - edge / bore.margin));
  return bore.crown - bore.arch * (1 - Math.sqrt(1 - t * t));
}
export const TUNNEL_ROOF = .345;
const TUNNEL_COVER = 5.4;
export const PLATFORM_HEADROOM = 4.05;
const ENTRANCE_HALF_WIDTH = 3;
export const TUNNEL_CEILING = .3 - TUNNEL_COVER - .58;
export const CATENARY_MAST_OFFSET = 2.48;
export const ROAD_EDGE = 138;
export const PLATFORM_HEIGHT = 1.04;
export const PLATFORM_DEPTH = 1.16;
export const PLATFORM_OFFSET = 4.05;
export const PLATFORM_WIDTH = 4.8;
export const stationStreetOffset = (gap: number, start = 30) => start + (58 - start) * smooth((gap - 70) / 156);
const TERRAIN_START_BLEND = 280;
const PLATFORM_CLEARANCE = 340;
const FLYOVER_HALF_SPAN = 34;
export const BRIDGE_SPAN = 48;
export const BRIDGE_DECK_Y = -.53;
export const BRIDGE_MIN_LIFT = 1.2;
const VALLEY_STEP = BRIDGE_SPAN / 2;
const MAX_CROSSING_RATIO = .23;
interface CrossingRamp { start: number; direction: number }
interface RailCrossing { start: number; peak: number; end: number; offset: number; ramp?: CrossingRamp }
const crossingOffset = ({ start, peak, end, offset }: RailCrossing, x: number) =>
  offset * rampBlend(x < peak ? (x - start) / (peak - start) : (end - x) / (end - peak), .5);
export const PARALLEL_TRACK_SPACING = 5.4;
export const PASSING_STRAIGHT_HALF = 106;
export const AIRPORT_PLATFORM_COUNT = AIRPORT_METRO_MODELS.length + AIRPORT_FREIGHT_MODELS.length;
export const AIRPORT_PLATFORM_SPACING = 9;
export const AIRPORT_RAIL_OFFSET = 1770;
export const AIRPORT_RAIL_EDGE = 173 + RAIL_GEOMETRY_RANGES.curve[1] + AIRPORT_RAIL_OFFSET + AIRPORT_PLATFORM_COUNT * AIRPORT_PLATFORM_SPACING + 30;
const ACCESS_CROSSING = RAIL_ORIGIN.z - ROAD_START.z;

export interface MetroStation {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly roadEnd: number;
}

export interface RailDepot { readonly id: number; readonly start: number; readonly end: number; readonly center: number }

export class MetroLine {
  readonly start = 830;
  readonly openStart = -1300;
  readonly link: TerminalLink;
  readonly terminal: MetroStation;
  readonly railStart: number;
  readonly bayLength: number;
  readonly yardStart: number;
  readonly yardSpawn: number;
  readonly yardEnd = 650;
  private readonly yardAccess = 725;
  readonly turnout: number;
  readonly parallelStart: number;
  readonly airport;
  readonly underpass: { start: number; end: number };
  readonly firstSectionEnd: number;
  readonly tunnelStart: number;
  readonly tunnelEnd: number;
  readonly stations: readonly [MetroStation, MetroStation, MetroStation];
  readonly ramp: { start: number; end: number; z: number; halfWidth: number; highY: number; lowY: number };
  private readonly first: number;
  private readonly middle: number;
  private readonly interval: number;
  private readonly throat;
  private readonly leads;
  private readonly airportLeads;
  readonly geometry;
  readonly hallDepth: number;
  readonly throughLanes: number[];
  readonly tunnelDepth: number;
  readonly airportDepth: number;
  private readonly curveOffset: number;
  private readonly initialCurveStart: number;
  private readonly initialCurveEnd: number;
  private readonly airportEntryRun: number;
  private readonly airportRampRun: number;
  private readonly entry?: ReturnType<typeof airportApproach>;
  private readonly exit: ReturnType<typeof airportApproach>;
  readonly airportClimbEnd: number;
  private readonly yardCurveRun: number;
  private readonly yardRiseRun: number;
  private readonly rampGrade: number;
  private readonly tunnelRampRun: number;
  private readonly tunnelApron: number;
  private readonly platformHalf: number;
  private readonly airportFanOffset: number;
  private readonly airportSweepRun: number;
  private readonly airportSlope: number;
  private readonly airportTransition: number;
  private readonly airportTurnoutRun: number;
  private readonly outerThrough = new Set<number>();
  private readonly passingRamp: number;
  private readonly firstDepot: number;
  private readonly depotMargin: number;
  private readonly depotRun: number;
  private readonly depotPadding: number;
  private readonly mainRadius: number;
  readonly guide?: MainRoadGuide;
  readonly sharedBridge?: { start: number; end: number; z: number; gap: number; padding: number; depth: number; exitRun: number };
  private altitude?: RailElevation;
  private readonly roadCrossings = new Map<number, RailCrossing | null>();
  private readonly mountains = new Map<number, MountainTunnel | null>();
  private readonly valley = new Map<number, number>();
  private districtId = -1;
  private populated = false;

  constructor(readonly layout: MetroLayout = DEFAULT_METRO_LAYOUT, private readonly elevation = 0, road: Readonly<WorldOptions> = DEFAULT_OPTIONS,
    readonly bendSeed = layout.spacingSeed ?? 1, mainRoad?: RoadGenerator, private readonly worldSeed = '',
    private readonly naturalHeight?: (x: number, z: number) => number) {
    const configured = layout.track ?? DEFAULT_RAIL_GEOMETRY;
    const throat = this.throat = stationThroat(layout);
    const shortestGap = Math.min(throat.firstGap, throat.secondGap);
    this.leads = Array.from({ length: configured.tracks }, (_, lane) => {
      const through = throat.branches ? throat.branches + Number(lane >= configured.tracks / 2) : lane;
      const rank = Math.abs(through - lane);
      const run = rank ? throat.run * Math.sqrt(rank / throat.branches) : 0;
      const extent = rank ? throat.flat + run * (1 - railJoinFraction(rank * configured.separation)) : Infinity;
      return { through, run, extent };
    });
    this.airportLeads = Array.from({ length: AIRPORT_PLATFORM_COUNT }, (_, lane) => {
      const freight = lane >= AIRPORT_METRO_MODELS.length;
      const through = throat.branches ? AIRPORT_METRO_MODELS.length - (freight ? 0 : 1) : lane;
      const shift = (lane - through) * AIRPORT_PLATFORM_SPACING;
      const run = Math.sqrt(14 * Math.abs(shift) * configured.radius);
      return { through, shift, run, join: throat.branches ? Number(freight) : lane };
    });
    const alongRoad = mainRoad && !mainRoad.course;
    const grade = railGradeFromRoad(road.maxGrade);
    this.bayLength = layout.bayLength ?? consistLength(DEFAULT_METRO_CONSIST);
    this.yardSpawn = this.yardEnd - this.bayLength / 2;
    this.yardStart = this.yardEnd - this.bayLength - 12;
    const levels = layout.platformReserve ?? configured.platformLength;
    const geometry = { ...configured, platformLength: levels };
    this.hallDepth = configured.structure === 'buried' ? 10.2 : 0;
    if (this.hallDepth) geometry.structure = 'underground';
    if (alongRoad && configured.altitudeMode === 'relative' && configured.syncRoadGrade)
      geometry.grade = geometry.downhillGrade = grade;
    const mixedLength = Math.min(geometry.tunnelLength, 2 * (shortestGap - 470));
    const underground = geometry.structure === 'underground';
    this.geometry = { ...geometry, platformLength: configured.platformLength, yardOffset: Math.max(geometry.yardOffset, (geometry.tracks - 1) * geometry.separation + 22),
      tunnelLength: Math.max(underground ? geometry.tunnelLength : mixedLength,
        underground || geometry.structure === 'ground' ? geometry.platformLength : 0),
      curve: alongRoad && !road.routeStyle ? 0 : geometry.curve };
    this.rampGrade = Math.min(geometry.grade, geometry.downhillGrade, 6) / 100;
    const raised = geometry.structure === 'viaduct';
    this.yardCurveRun = Math.max(204, Math.sqrt(12 * this.geometry.yardOffset * geometry.radius));
    // Reserve the waiting hall above the train envelope and leave clearance for the road under the airport.
    this.tunnelDepth = geometry.depth + TUNNEL_COVER + this.hallDepth;
    this.airportDepth = Math.min(13.8 + this.hallDepth, this.tunnelDepth);
    this.platformHalf = platformLevelHalf(geometry.platformLength);
    this.tunnelApron = Math.max(this.geometry.tunnelLength / 2 + 6, this.platformHalf);
    this.tunnelRampRun = this.tunnelDepth * 1.25 / Math.min(.044, this.rampGrade);
    const tunnelStart = ACCESS_CROSSING - 96, lastLane = AIRPORT_PLATFORM_COUNT - 1;
    const descent = Math.max(440, this.airportDepth * 1.875 / this.rampGrade);
    const platformEnd = tunnelStart - descent;
    const outer = (geometry.tracks - 1) * geometry.separation;
    // Allow for rear exits, their sloped banks and one terrain cell before the first airport track.
    const yard = raised && !geometry.mainOnly ? this.geometry.yardOffset : 0;
    this.airportFanOffset = Math.max(48, Math.max(outer, yard) + 42);
    this.airportTurnoutRun = Math.sqrt(12 * (this.airportFanOffset + lastLane * AIRPORT_PLATFORM_SPACING) * geometry.radius);
    const shift = AIRPORT_RAIL_OFFSET - this.airportFanOffset;
    const bedLimit = Math.sqrt((AIRPORT_PLATFORM_SPACING / (geometry.bedWidth + .2)) ** 2 - 1);
    // Share the curvature budget with the road guide, including on wide multi-track approaches.
    const transition = alongRoad || throat.branches ? 2.25 : raised ? 1.6 : 1.5;
    this.airportSlope = Math.min(1.08, bedLimit - (alongRoad ? .4 : 0), Math.sqrt(shift / ((transition + .08) * geometry.radius)));
    this.airportTransition = transition * geometry.radius * this.airportSlope;
    this.airportSweepRun = shift / this.airportSlope + this.airportTransition;
    const firstJoin = Math.max(tunnelStart + 1880, platformEnd + this.airportSweepRun + this.airportTurnoutRun / 2);
    const join = firstJoin + this.airportLeads[lastLane].join * geometry.airportMergeSpacing;
    const stop = platformEnd - 26, platformStart = stop - this.bayLength;
    this.airport = Object.freeze({ start: platformEnd - 2050, freightLane: AIRPORT_METRO_MODELS.length, platformStart, stop, platformEnd,
      approachStart: Math.min(platformEnd - 700, platformStart),
      trenchStart: platformEnd + 22, firstJoin, join, tunnelStart,
      tunnelEnd: Math.max(tunnelStart + 3105, join + 400) });
    const viaductRun = raised ? (this.airportDepth + geometry.bridgeHeight) / this.rampGrade : 0;
    this.airportRampRun = Math.max(345, this.airportDepth * 1.5 / Math.min(.044, this.rampGrade) + 20, viaductRun * 1.5 + 20);
    // Allow the slower yard merge on entry. The cubic climb on exit peaks at 1.5 times its mean grade.
    this.airportEntryRun = Math.max(this.airportRampRun, viaductRun * 1.875 + 20);
    if (geometry.altitudeMode !== 'relative' && geometry.altitudeMode !== 'absolute') {
      this.altitude = new RailElevation(geometry, this.airport.tunnelEnd + this.airportRampRun + 40,
        elevation + .38 + (raised ? geometry.bridgeHeight : 0), this.bendSeed,
        x => this.localRailY(x), x => this.stationX(this.nearestStationId(x)));
    }
    const accessLift = raised ? geometry.bridgeHeight * (1 - this.airportDepthFactor(this.yardAccess)) : 0;
    // Climb beside the station first, so that the converging lead clears street-level crossings.
    this.yardRiseRun = accessLift * 1.875 / this.rampGrade;
    const climb = raised && !geometry.mainOnly ? this.yardRiseRun + 2 * 68 : 0;
    const merge = Math.min(tunnelStart - 1, this.yardAccess + climb + this.yardCurveRun);
    // Finish descending before the yard's 4 m bed and 9 m shoulder reach the outer track.
    const lead = underground && !geometry.mainOnly && outer > 0
      ? Math.ceil(this.yardCurveRun * railJoinFraction(this.geometry.yardOffset, outer + 13)) : 0;
    this.turnout = Math.max(merge, this.yardAccess + (underground ? this.tunnelRampRun + lead : this.yardRiseRun));
    this.first = underground ? Math.max(956, this.turnout + PLATFORM_CLEARANCE) : 956;
    this.trackCount = this.geometry.tracks;
    this.throughLanes = [...new Set(this.leads.map(lead => lead.through))];
    this.platformLanes = this.trackCount >= 6
      ? Array.from({ length: this.trackCount - 2 }, (_, i) => i < this.trackCount / 2 - 1 ? i : i + 2)
      : this.trackCount === 4 && geometry.separation >= PLATFORM_TRACK_SPACING ? [0, 1, 2, 3]
        : this.trackCount > 1 ? [0, this.trackCount - 1] : [0];
    this.parallelStart = this.trackCount > 1 ? this.openStart : this.turnout + 8;
    this.passingRamp = Math.sqrt(6 * geometry.separation * geometry.radius);
    this.interval = throat.firstGap + throat.secondGap;
    // Shift all stations together, keeping the 68 m landings and one terrain cell clear.
    const clearance = 72;
    const earlyMouth = this.baseStationX(1) - this.geometry.tunnelLength / 2 - clearance;
    const wideYard = !geometry.mainOnly && geometry.structure === 'ground' && this.yardOffset(earlyMouth) > outer + 2;
    if (wideYard) this.first = this.turnout + PLATFORM_CLEARANCE;
    const retreat = underground || wideYard ? 0 : clearance;
    const exclusions: { start: number; end: number }[] = [];
    for (const x of [ACCESS_CROSSING, this.airport.tunnelStart, this.airport.tunnelEnd]) {
      const room = clearance + (x === ACCESS_CROSSING ? accessRoadProfile(road).halfWidth : 0);
      const id = this.previousBaseStationId(x + room + retreat);
      if (id < 0 || x !== ACCESS_CROSSING && this.isCoveredStation(id)) continue;
      const offset = x - this.baseStationX(id);
      exclusions.push({ start: offset - room, end: offset + room });
    }
    const offsets = [0, ...exclusions.flatMap(({ start, end }) => [Math.floor(start), Math.ceil(end)])];
    offsets.sort((a, b) => Math.abs(a) - Math.abs(b));
    this.first += offsets.find(d => d >= -retreat && exclusions.every(({ start, end }) => d <= start || d >= end))!;
    // Keep the yard merge between platforms. Leave the outer track free of stops if the portal blocks a later merge.
    if (!geometry.mainOnly && this.trackCount > 1 && !underground) {
      for (let id = 0; this.baseStationX(id) - 330 < this.turnout; id++) {
        const x = this.baseStationX(id);
        const hub = geometry.hubInterval && id % geometry.hubInterval === 0;
        const clearance = outer + PLATFORM_OFFSET + PLATFORM_WIDTH / 2 + 2.25 + (hub ? 3.6 : 0);
        if (this.yardOffset(x - 330) <= outer || this.yardOffset(x + 330) >= clearance) continue;
        const end = Math.ceil(x + 330 + this.yardCurveRun * railJoinFraction(this.geometry.yardOffset, clearance));
        if (end < tunnelStart && !this.isCoveredStation(id)) this.turnout = end;
        else this.outerThrough.add(id);
      }
    }
    this.firstDepot = this.previousBaseStationId(this.airport.tunnelEnd + this.airportRampRun + 40) + geometry.depotInterval + Number(!!throat.branches);
    this.depotMargin = Math.max(PLATFORM_CLEARANCE + 8, throat.branches ? throat.flat + throat.run + 20 : 0, PASSING_STRAIGHT_HALF + this.passingRamp + 24,
      this.geometry.tunnelLength / 2 + Math.max(350, this.tunnelRampRun + 16));
    this.depotRun = Math.ceil(Math.sqrt(6 * this.depotLateralOffset(0) * geometry.radius));
    // Keep station mileages fixed when the active consist changes. Only the occupied siding shrinks.
    this.depotPadding = geometry.mainOnly ? 0 : Math.max(0, Math.ceil(2 * (this.depotMargin + this.depotRun) + 2048 - shortestGap));
    const bridge = mainRoad?.firstBridge;
    if (bridge && geometry.altitudeMode === 'relative' && (!underground || this.hallDepth) && !raised
      && Math.min(geometry.grade, geometry.downhillGrade) >= 3 && Math.abs(bridge.position.y - elevation - 14.38) < .05
      && geometry.radius <= 400) {
      const start = RAIL_ORIGIN.z - bridge.position.z, end = start + road.landmarkLength;
      const approach = Math.max(1450, this.tunnelApron + this.tunnelRampRun + 48);
      const gap = this.previousStationId(Math.max(start - approach, this.airport.tunnelEnd));
      if (start - this.airport.tunnelEnd > Math.max(850, this.airportRampRun + 280) && gap < this.firstDepot
        && (!underground || start - this.stationX(gap) >= this.tunnelApron + this.tunnelRampRun + 48)) {
        const exitRun = 1040 + Math.max(0, geometry.radius - 320) * 4 + Math.max(0, geometry.roadOffset - 80);
        const padding = Math.max(0, Math.ceil(end + Math.max(260 + exitRun + PLATFORM_CLEARANCE, approach) - this.stationX(gap + 1)));
        this.sharedBridge = { start, end, gap, padding, exitRun, z: bridge.position.x - RAIL_ORIGIN.x,
          depth: Math.max(6, road.landmarkClearance - 14) };
      }
    }
    const limit = this.airportRampRun + 40;
    const run = this.tunnelDepth > this.airportDepth
      ? Math.max(limit, this.geometry.tunnelLength + this.reserveRun) : limit;
    let before = this.nearestStationId(tunnelStart), after = this.nearestStationId(this.airport.tunnelEnd);
    this.entry = airportApproach(Math.max(run, this.airportEntryRun + 40), this.platformHalf, () => before < 0 ? Infinity : tunnelStart - this.stationX(before--));
    this.exit = airportApproach(run, this.platformHalf, () => this.stationX(after++) - this.airport.tunnelEnd);
    this.airportClimbEnd = this.airport.tunnelEnd + this.exit.end;
    this.middle = this.stationX(1);
    const last = this.stationX(2);
    const half = this.geometry.tunnelLength / 2;
    const west = this.nearestStationId(this.airport.tunnelStart), east = this.nearestStationId(this.airport.tunnelEnd);
    this.underpass = {
      start: this.isCoveredStation(west) && Math.abs(this.stationX(west) - this.airport.tunnelStart) < half ? this.stationX(west) - half : this.airport.tunnelStart,
      end: this.isCoveredStation(east) && Math.abs(this.stationX(east) - this.airport.tunnelEnd) < half ? this.stationX(east) + half : this.airport.tunnelEnd,
    };
    const guideStart = this.hallDepth ? Math.max(platformEnd, tunnelStart - 1500) : platformEnd;
    if (alongRoad) this.guide = new MainRoadGuide(mainRoad, road, geometry, guideStart, this.sharedBridge ? this.sharedBridge.end + 800 : this.underpass.end,
      this.bendSeed, elevation, x => this.localRailY(x), x => this.stationX(this.nearestStationId(x)), (x, margin) => this.rollingProfile(x, margin), throat.curvature);
    this.mainRadius = this.guide?.radius ?? geometry.radius;
    this.initialCurveStart = this.middle + Math.max(380, this.stationClearance(1));
    this.initialCurveEnd = last - this.stationClearance(2);
    const curveRun = this.initialCurveEnd - this.initialCurveStart;
    this.curveOffset = this.branchBetween(1) || this.initialCurveStart <= this.airport.tunnelEnd && this.initialCurveEnd >= this.airport.tunnelStart
      ? 0 : Math.min(this.geometry.curve, Math.max(0, curveRun) ** 2 / (12 * this.mainRadius));
    this.link = new TerminalLink(this.openStart, this.centerZ(this.openStart), this.railY(this.openStart), this.rampGrade);
    this.terminal = { id: -2, name: '中央航站楼', x: this.link.stop, roadEnd: this.link.z + 5 };
    this.railStart = this.link.end;
    this.stations = [this.createStation(0), this.createStation(1), this.createStation(2)];
    // The fan narrows monotonically. Reserve clearance for the longest platform on the shared map.
    if (this.trackCount > 1) {
      for (const { id, x } of this.stationsIn(this.airport.tunnelStart - 330, join + 330)) {
        for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
          if (x - 330 < this.airportTrackEnd(lane) && this.airportOffset(x - 330, lane) > outer
            && this.airportOffset(x + 330, lane) < outer + PLATFORM_OFFSET + PLATFORM_WIDTH / 2 + 2.25) {
            this.outerThrough.add(id);
            break;
          }
        }
      }
    }
    this.firstSectionEnd = last + 175;
    this.tunnelStart = this.middle - half;
    this.tunnelEnd = this.middle + half;
    this.ramp = this.stationRamp(this.stations[1]);
  }

  readonly trackCount: number;
  get yardSpeed(): number { return this.geometry.yardSpeed; }
  readonly platformLanes: readonly number[];
  platformLanesAt(id: number): readonly number[] {
    return this.trackCount < 6 && this.outerThrough.has(id) ? this.platformLanes.slice(0, -1) : this.platformLanes;
  }
  platformNumber(lane: number) { return this.platformLanes.indexOf(lane) + 1; }
  platformSide(lane: number, id?: number) {
    return lane < this.trackCount / 2 || this.trackCount >= 6 && id !== undefined && this.outerThrough.has(id) ? 1 : -1;
  }
  get extraWidth(): number { return (Math.max(2, this.trackCount) - 1) * this.geometry.separation; }

  throughLane(lane: number) { return this.leads[lane]?.through ?? lane; }

  get stationLead() { return this.throat.branches ? this.throat.flat + this.throat.run : 0; }

  private laneOffset(x: number, lane: number) {
    const lead = this.leads[lane];
    if (!lead?.run) return lane * this.geometry.separation;
    const d = Math.abs(x - this.stationX(this.nearestStationId(x))) - this.throat.flat;
    return (lane + (lead.through - lane) * railBlend(d / lead.run)) * this.geometry.separation;
  }

  trackSpan(x: number) {
    return this.throat.branches ? this.extraWidth - 2 * this.laneOffset(x, 0) : this.extraWidth;
  }

  *mainTracksIn(start: number, end: number) {
    for (const [lane, { extent }] of this.leads.entries()) {
      if (extent === Infinity) {
        yield { lane, start: lane ? this.parallelStart : this.openStart, end: Infinity };
        continue;
      }
      for (const station of this.stationsIn(start - extent, end + extent))
        yield { lane, start: station.x - extent, end: station.x + extent };
    }
  }

  onMainTrack(x: number, lane: number) {
    const extent = this.leads[lane].extent;
    return extent === Infinity || Math.abs(x - this.stationX(this.nearestStationId(x))) < extent;
  }

  stationX(id: number): number {
    const padding = this.sharedBridge && id > this.sharedBridge.gap ? this.sharedBridge.padding : 0;
    return padding + this.baseStationX(id) + this.depotPadding * Math.max(0, Math.ceil((id - this.firstDepot) / this.geometry.depotInterval));
  }

  private baseStationX(id: number): number {
    const { spacing, spacingSeed } = this.layout;
    const { firstGap, secondGap } = this.throat;
    if (spacing === 'random') {
      // Bounded offsets keep every gap in range without accumulating distances from station zero.
      const offset = id ? createRng(Math.imul(id, 0x9e3779b1) ^ (spacingSeed ?? 1))() - .5 : 0;
      return this.first + Math.round((id * this.interval + offset * (secondGap - firstGap)) / 2);
    }
    return this.first + Math.floor(id / 2) * this.interval + (id % 2 ? firstGap : 0);
  }

  stationTrackSpan(x: number) {
    return this.geometry.mainOnly || this.geometry.stationExits < 3 || x - 100 >= this.turnout
      ? this.extraWidth : Math.max(this.extraWidth, this.yardOffset(x - 100));
  }

  private stationFront(x: number) {
    return this.centerZ(x) - (this.inTunnel(x) ? 23.2 : 19);
  }

  private createStation(id: number): MetroStation {
    const x = this.stationX(id);
    const roadEnd = () => this.stationFront(x) - 4;
    return { id, name: `云海${String(id + 1).padStart(3, '0')}`, x, get roadEnd() { return roadEnd(); } };
  }

  stationAt(id: number): MetroStation {
    return this.stations[id] ?? this.createStation(id);
  }

  prepareJump(x: number) {
    const road = this.guide?.jump(x), altitude = this.altitude?.fork();
    return (deadline: number) => {
      if (altitude && !altitude.prepare(x, deadline)) return false;
      if (road && !road(deadline)) return false;
      if (altitude) this.altitude = altitude;
      return true;
    };
  }

  stationByNumber(number: number): MetroStation | undefined {
    if (Number.isSafeInteger(number) && number >= 1 && this.stationX(number + 5) <= Number.MAX_SAFE_INTEGER) {
      return this.stationAt(number - 1);
    }
  }

  private previousStationId(x: number): number {
    const bridge = this.sharedBridge;
    if (bridge && x >= this.baseStationX(bridge.gap)) {
      if (x < this.baseStationX(bridge.gap + 1) + bridge.padding) return bridge.gap;
      x -= bridge.padding;
    }
    if (!this.depotPadding || x < this.baseStationX(this.firstDepot)) return this.previousBaseStationId(x);
    const interval = this.geometry.depotInterval;
    // Anchor each cycle before its first depot, independent of station jitter.
    const firstBlock = this.first + (this.firstDepot - 1) * this.interval / 2;
    const cycle = Math.floor((x - firstBlock) / (interval * this.interval + 2 * this.depotPadding));
    const gap = this.firstDepot + 2 * cycle * interval;
    let padding = 2 * cycle * this.depotPadding;
    for (const id of [gap, gap + interval]) {
      if (x < this.baseStationX(id + 1) + padding + this.depotPadding) return Math.min(id, this.previousBaseStationId(x - padding));
      padding += this.depotPadding;
    }
    return this.previousBaseStationId(x - padding);
  }

  private previousBaseStationId(x: number): number {
    const fromStart = x - this.first, cycle = Math.floor(fromStart / this.interval);
    if (this.layout.spacing === 'random') {
      const id = Math.floor(2 * fromStart / this.interval);
      return x < this.baseStationX(id) ? id - 1 : id + Number(x >= this.baseStationX(id + 1));
    }
    return cycle * 2 + Number(x >= this.baseStationX(cycle * 2 + 1));
  }

  nearestStationId(x: number): number {
    const id = this.previousStationId(x);
    if (id < 0) return 0;
    return x - this.stationX(id) <= this.stationX(id + 1) - x ? id : id + 1;
  }

  nearestStation(x: number): MetroStation { return this.stationAt(this.nearestStationId(x)); }

  nextStation(x: number, direction: 1 | -1, lane = 0): MetroStation | undefined {
    const edge = x + direction * 4;
    if (!lane && direction > 0 && edge < this.terminal.x) return this.terminal;
    let id = this.previousStationId(edge);
    if (direction > 0) id = Math.max(0, id + 1);
    else if (this.stationX(id) >= edge) id--;
    if (this.trackCount < 6 && lane > 0 && lane === this.trackCount - 1) while (this.outerThrough.has(id)) id += direction;
    if (id >= 0) return this.stationAt(id);
    if (!lane && direction < 0 && edge > this.terminal.x) return this.terminal;
  }

  *stationsIn(minX: number, maxX: number): Iterable<MetroStation> {
    for (let id = Math.max(0, this.previousStationId(minX)); this.stationX(id) <= maxX; id++) {
      if (this.stationX(id) >= minX) yield this.stationAt(id);
    }
  }

  hallY(x: number): number {
    const stop = this.stationX(this.nearestStationId(x));
    if (Math.abs(stop - x) <= 39) x = stop;
    return this.inTunnel(x) ? this.stationEntranceY(x) - this.hallDepth : this.railY(x) + 6.85;
  }

  lobbyY(x: number) { return this.hallY(x) + 4.7; }

  private readonly halls = new Map<number, ReturnType<MetroLine['planHall']>>();

  hallPlan(station: MetroStation) {
    let plan = this.halls.get(station.id);
    if (!plan) {
      plan = this.planHall(station);
      if (this.halls.size >= 24) this.halls.delete(this.halls.keys().next().value!);
      this.halls.set(station.id, plan);
    }
    return plan;
  }

  private planHall(station: MetroStation) {
    const x = station.x, lanes = this.platformLanesAt(station.id);
    const center = this.centerZ(x), tunnel = this.inTunnel(x);
    const left = this.stationFront(x);
    const tracks = this.trackCount > 1 || this.passingSidingAt(station.id) ? this.extraWidth : 0;
    // Raised banks need space beyond the landing. Level passages must stay inside a low yard ramp.
    const levelCrossing = tunnel || this.bridgeLift(x) >= 5;
    const reach = levelCrossing ? 68 : 100;
    const farEnd = x + (this.geometry.stationExits === 4 ? reach : 39);
    const clearance = levelCrossing ? 21.5 : 30;
    const yard = !this.geometry.mainOnly && this.geometry.stationExits > 2 && this.yardOffset(farEnd) < tracks + clearance
      ? this.yardOffset(x - reach) : 0;
    const trackSpan = Math.max(tracks, yard);
    const right = tunnel ? center + this.extraWidth + 23.2 : center + trackSpan + 19;
    const platforms = lanes.map(lane => ({ lane, z: this.platform(station, lane).z, halfWidth: this.platformWidth(station, lane) / 2 }));
    const foot = this.rampFoot;
    const openings = platforms.flatMap(({ z }) => [
      { start: -33, end: -foot, z, halfWidth: 1.6 },
      { start: foot, end: 33, z, halfWidth: 1.6 },
    ]);
    const level = this.hallY(x), floor = this.platform(station).y;
    const lobby = this.lobbyY(x), street = this.stationEntranceY(x);
    const exitLow = Math.min(lobby, street), exitHigh = Math.max(lobby, street);
    // An odd number of flights always brings the last landing to the street side.
    const flights = exitLow === exitHigh ? 0 : Math.ceil((exitHigh - exitLow) / 6) | 1;
    const drop = flights ? (lobby - street) / flights : 0;
    const exits = [-1, 1, -1, 1].slice(0, this.geometry.stationExits).map((side, i) => {
      const rng = createRng(this.bendSeed ^ Math.imul(station.id * 4 + i + 1, 0x85ebca6b));
      const inset = 3.2 + (tunnel ? 0 : rng() * 2.4);
      const z = i < 2 ? left + inset : right - inset;
      const crossing = levelCrossing ? 66 : 89 + Math.floor(rng() * 7);
      const bridge = crossing === 66 ? 0 : Math.max(0, this.railY(x + side * crossing) + 8.2 - street);
      return { side, z, crossing, bridge, code: 'ABCD'[i], flights: Array.from({ length: flights }, (_, j) => ({
        from: side * (j % 2 ? 56 : 42), to: side * (j % 2 ? 42 : 56), z: z + (j % 2 ? 1.36 : -1.36),
        top: lobby - j * drop, bottom: j === flights - 1 ? street : lobby - (j + 1) * drop,
      })) };
    });
    const transfers = [-1, 1].map(side => ({ from: side * 10, to: side * 24, z: center + 1.4, halfWidth: 1.85 }));
    const floors = this.hallDepth ? { reception: '1F', lobby: 'B1', waiting: 'B2', platform: 'B5' }
      : { lobby: '2F', waiting: tunnel ? '1F' : 'M', platform: tunnel ? 'B1' : '1F' };
    const platformLifts = platforms.map(({ lane, z }) => {
      const side = this.platformSide(lane, station.id);
      return { x: -1.55, z: z - side * 1.12, side, top: lobby, middle: level, bottom: floor, kind: 'platform' as const, lane, floors };
    });
    const streetLift = { x: 0, z: left - 1.06, side: this.hallDepth ? 1 : -1, top: lobby, bottom: street, kind: 'street' as const, floors };
    const publicArea = stationPlaza(left, right, street, lobby, floor, this.hallDepth ? level : undefined);
    const parkingLifts = [-6, 6].map(x => ({ x, z: left - 1.06, side: -1, kind: 'parking' as const, floors,
      top: publicArea.plaza.y, ticket: lobby, parking: publicArea.parking, middle: publicArea.parking[0].y, bottom: publicArea.parking[1].y }));
    const lifts = [...platformLifts, streetLift, ...parkingLifts];
    const shaft = (lift: typeof lifts[number]) => ({ start: lift.x - 1.1, end: lift.x + 1.1, z: lift.z, halfWidth: 1.04 });
    const shafts = platformLifts.map(shaft);
    const holes = [...openings, ...shafts];
    const upperHoles = [...transfers.map(t => ({ start: Math.min(t.from, t.to), end: Math.max(t.from, t.to),
      z: t.z, halfWidth: t.halfWidth })), ...shafts];
    const path = left - 2, court = this.stationForecourt(station);
    const bollard = { x: 4.65, z: court.startZ + .64, width: .21 };
    const canopyPosts = [3, 9, 15, 21, 27, 33].map(x => ({ x, z: left - .34, width: .29 }));
    const kiosk = { x: 14, z: right - 1.65, w: 6.4, d: 2.8 };
    const restroom = { x: 28.5, z: left + 3.3, w: 18.4, d: 6.1 };
    const benches = [-27, -18, -9, 9, 17, 28.5].map(x => ({ x, z: left + 8.15, w: 5.2, d: .74 }));
    const partitions = [{ x: -33.9, z: left + 2.6, w: 9.4, d: 4.7 },
      { ...restroom, d: 3.4, z: left + 2 }, ...[-1, 1].flatMap(side => [
        { x: restroom.x + side * 9.1, z: restroom.z, w: .2, d: restroom.d },
        { x: restroom.x + side * 7.6, z: left + 6.3, w: 3, d: .15 },
      ]), { x: restroom.x, z: left + 6.3, w: 7.6, d: .15 }];
    const fixtures = [kiosk, ...benches, ...partitions];
    const columns = [];
    if (this.throat.branches) for (const row of [-1, 0, 1]) {
      const z = center + tracks / 2 + row * this.geometry.separation;
      if (platforms.some(p => Math.abs(z - p.z) < p.halfWidth + 1.4)) continue;
      for (const x of [-24, -8, 8, 24]) columns.push({ x, z });
    }
    const planters = this.hallDepth ? [-1, 1].flatMap(side => [-32, -16, 16, 32].map(x =>
      ({ x, z: (left + right) / 2 + side * (right - left) / 4, w: 10, d: 3.2 }))) : [];
    const reception = this.hallDepth ? { x: 0, z: left + 11, w: 7.6, d: 1.68 } : undefined;
    const design = stationDesign(this.bendSeed, station.id);
    const eaves = lobby + (!reception && this.geometry.stationStyle === 'terminal' ? 7.8 : 4.85);
    const roofBase = reception ? street + 5.2 : eaves;
    return { ...publicArea, parkingLifts, left, right, reception, design, eaves, roofBase, planters, trackSpan, floors, kiosk, restroom, benches, partitions, fixtures, columns, platforms, openings, shafts, holes, upperHoles, lifts, platformLifts, streetLift, tunnel,
      securityZ: left + 6.4, gateZ: left + 10, exits, transfers, street, lobby, level, floor, path, exitLow, exitHigh, court, bollard, canopyPosts };
  }

  hallSlabs(station: MetroStation, half: number, left: number, right: number, add: (a: number, b: number, l: number, r: number) => void, upper = false) {
    const plan = this.hallPlan(station);
    const holes = (upper ? plan.upperHoles : plan.holes).filter(h => h.z + h.halfWidth > left && h.z - h.halfWidth < right);
    const cuts = [...new Set([-half, half, ...holes.flatMap(h => [h.start, h.end]).filter(x => Math.abs(x) < half)])].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1], b = cuts[i];
      let edge = left;
      for (const hole of holes) {
        if (a < hole.start || b > hole.end) continue;
        if (hole.z - hole.halfWidth > edge) add(a, b, edge, hole.z - hole.halfWidth);
        edge = Math.max(edge, hole.z + hole.halfWidth);
      }
      if (edge < right) add(a, b, edge, right);
    }
  }

  crossesStationPassage(x: number, halfLength: number) {
    const id = this.nearestStationId(x), dx = x - this.stationX(id);
    if (Math.abs(Math.abs(dx) - 66) > halfLength + 2) return false;
    const far = this.hallPlan(this.stationAt(id)).exits[dx < 0 ? 2 : 3];
    return !!far && far.crossing === 66;
  }

  stationCeiling(x: number, z: number, y: number, trainLength = 0) {
    const id = this.nearestStationId(x), dx = x - this.stationX(id);
    if (Math.abs(dx) > 325) return;
    const station = this.stationAt(id);
    if (Math.abs(dx) <= DEEP_GARAGE_HALF) {
      const plan = this.hallPlan(station);
      const across = z - this.centerZ(x) + this.centerZ(station.x);
      const ramp = rampSurface(plan.ramp, dx, across, y + .5);
      if (ramp !== undefined && ramp < plan.street - 3.8) return ramp + plan.garage.clearance;
      const parking = parkingFloor(plan, dx, across, y);
      if (parking) return parking.y + plan.garage.clearance;
      if (plan.plaza.elevated && across >= plan.plaza.front && across < plan.left && y < plan.plaza.y - .4) return plan.plaza.y - .4;
    }
    if (Math.abs(dx) <= this.platformLength(station, trainLength) / 2) {
      for (const lane of this.platformLanesAt(id)) {
        const platform = this.platform(station, lane, x);
        if (Math.abs(z - platform.z) > this.platformWidth(station, lane) / 2) continue;
        if (y < platform.y - PLATFORM_DEPTH) return platform.y - PLATFORM_DEPTH;
        if (y < platform.y + PLATFORM_HEADROOM && this.inTunnel(station.x) && !this.inRampOpening(x, z))
          return platform.y + PLATFORM_HEADROOM;
        break;
      }
    }
    if (Math.abs(dx) > 64) return;
    const plan = this.hallPlan(station);
    const across = z - this.centerZ(x) + this.centerZ(station.x);
    if (across < plan.left || across > plan.right) return;
    const { lobby, level, street } = plan;
    if (Math.abs(dx) > 39) {
      if (!plan.exits.some(e => e.side * dx > 0 && Math.abs(e.z - across) < 2.8)) return;
      const roof = Math.abs(dx) < 59.1 ? plan.exitHigh + 3.45 : street + 3.55;
      if (y >= plan.exitLow - .2 && y < roof) return roof;
      return;
    }
    if (y < level - .4) {
      if (!plan.holes.some(h => dx > h.start && dx < h.end && Math.abs(across - h.z) < h.halfWidth)) return level - .41;
      return;
    }
    if (y < lobby - .38 && !plan.upperHoles.some(h => dx > h.start && dx < h.end && Math.abs(across - h.z) < h.halfWidth))
      return lobby - .38;
    if (plan.reception && y < street) return y < plan.eaves ? plan.eaves : undefined;
    const roof = plan.roofBase + (this.geometry.stationStyle === 'terminal'
      ? 5.5 * Math.sin(Math.PI * (across - plan.left) / (plan.right - plan.left))
      : skylightRise(plan.design.roof, across - (plan.left + plan.right) / 2));
    if (y < roof) return roof;
  }

  concourseSurface(x: number, z: number, ceiling = Infinity): number | undefined {
    const id = this.nearestStationId(x), dx = x - this.stationX(id), distance = Math.abs(dx);
    if (distance > 97) return;
    const station = this.stationAt(id), plan = this.hallPlan(station);
    const across = z - this.centerZ(x) + this.centerZ(station.x);
    const ramp = rampSurface(plan.ramp, dx, across, ceiling);
    if (ramp !== undefined) return ramp;
    const parking = parkingFloor(plan, dx, across, ceiling);
    if (parking) return parking.y;
    if (distance <= plan.plaza.half && across >= plan.plaza.front && across < plan.left) {
      if (Number.isFinite(ceiling) && ceiling >= plan.plaza.y) return plan.plaza.y + (across > plan.plaza.curb ? .04 : 0);
      if (ceiling >= plan.street) return plan.street + (across > plan.plaza.curb ? .04 : 0);
    }
    if (across < plan.path - 1.65 || across > plan.right) return;
    const { lobby, level, street } = plan;
    if (this.hallDepth && distance <= 68 && across >= plan.left && street + .04 <= ceiling &&
      (distance <= 39 || !plan.exits.some(e => dx * e.side > 0 && Math.abs(across - e.z) < 2.8))) return street + .04;
    if (distance > 64) {
      const front = plan.exits[dx < 0 ? 0 : 1], far = plan.exits[dx < 0 ? 2 : 3];
      const pavement = street + .04;
      if (far && distance <= far.crossing + 2) {
        const run = far.bridge ? Math.min(1, Math.max(0, (distance - 68) / (far.crossing - 70))) : 0;
        const crossing = distance >= far.crossing - 2 && across >= front.z - 1.8 && across <= far.z + 1.8;
        const approach = distance > 68 && Math.min(Math.abs(across - front.z), Math.abs(across - far.z)) <= 1.8;
        const y = pavement + far.bridge * run;
        if ((crossing || approach) && y <= ceiling) return y;
      }
      if (distance > 68) return;
    }
    if (across < plan.left || distance > 64) {
      const landing = distance > 64 && (across <= plan.exits[dx < 0 ? 0 : 1].z + 2.7
        || plan.exits.some(exit => dx * exit.side > 0 && Math.abs(across - exit.z) <= 2.7));
      if (Math.abs(across - plan.path) <= 1.65 || landing) {
        const path = street + .04;
        if (path <= ceiling) return path;
      }
      return;
    }
    if (distance > 39) {
      const exit = plan.exits.find(e => dx * e.side > 0 && Math.abs(across - e.z) <= 2.7);
      if (!exit) return;
      if (!exit.flights.length) return lobby <= ceiling ? lobby : undefined;
      for (const f of exit.flights) {
        const t = (dx - f.from) / (f.to - f.from);
        if (distance > 59 && f !== exit.flights.at(-1)) continue;
        if (t > 0 && t < 1 && Math.abs(across - f.z) > 1.36) continue;
        const y = f.top + (f.bottom - f.top) * Math.max(0, Math.min(1, t));
        if (y <= ceiling) return y;
      }
      return;
    }
    const transfer = plan.transfers.find(t => Math.abs(across - t.z) < t.halfWidth && dx * t.from > 0
      && distance > Math.abs(t.from) && distance < Math.abs(t.to));
    const upper = transfer ? level + (lobby - level) * (dx - transfer.from) / (transfer.to - transfer.from) : lobby;
    if (upper <= ceiling) return upper;
    const opening = plan.openings.find(g => dx > g.start && dx < g.end && Math.abs(across - g.z) < g.halfWidth);
    const y = opening ? plan.floor + (level - plan.floor) * (distance - this.rampFoot) / (33 - this.rampFoot) : level;
    if (y <= ceiling) return y;
  }

  private get rampFoot() { return Math.min(this.trackCount >= 6 ? 11 : 3, (this.layout.platformReserve ?? 72) / 2 - 2.5); }

  stationRamp(station: MetroStation, x = station.x, lane = 0) {
    const platform = this.platform(station, lane, x), side = x < station.x ? -1 : 1;
    return { start: station.x + side * this.rampFoot, end: station.x + side * 33, z: platform.z, halfWidth: 1.6,
      highY: this.hallY(station.x), lowY: platform.y };
  }

  rampAt(x: number, z?: number, station = this.nearestStation(x)) {
    const distance = Math.abs(x - station.x);
    if (distance <= this.rampFoot || distance >= 33) return;
    for (const lane of this.platformLanesAt(station.id)) {
      const ramp = this.stationRamp(station, x, lane);
      if (z === undefined || Math.abs(z - ramp.z) <= ramp.halfWidth + .5) return ramp;
    }
  }

  isCoveredStation(id: number): boolean {
    return id >= 0 && (this.geometry.structure === 'underground' || this.geometry.structure === 'ground' && id % 2 === 1);
  }

  private get mountainTunnels() {
    return this.spansValleys || !!(this.naturalHeight && this.hallDepth && this.throat.branches
      && this.geometry.altitudeMode === 'relative' && !this.geometry.rise && !this.geometry.fall);
  }

  private mountainBetween(id: number) {
    if (!this.mountainTunnels || id < 0 || this.stationX(id) < this.airportClimbEnd || id === this.sharedBridge?.gap) return;
    const cached = this.mountains.get(id);
    if (cached !== undefined) return cached;
    let bore: MountainTunnel | null = null;
    if (!this.depotBetween(id) && !this.branchBetween(id) && !this.flyoverBetween(id) && !this.railCrossing(id)
      && !this.passingSidingAt(id) && !this.passingSidingAt(id + 1)) {
      const margin = this.hallDepth ? this.geometry.tunnelLength / 2
        : Math.max(340, this.platformHalf + 80, this.geometry.tunnelLength / 2 + 180);
      const from = this.stationX(id) + margin, to = this.stationX(id + 1) - margin;
      if (this.hallDepth && to > from) bore = { start: from, end: to };
      let start = from;
      for (let x = from; x <= to; x += 24) {
        const z = this.centerZ(x), y = this.railY(x);
        if (this.naturalY(x, z)! < y + 13 || this.naturalY(x, z + this.trackSpan(x))! < y + 13) {
          if (this.hallDepth) { bore = null; break; }
          start = x + 24;
          continue;
        }
        if (this.hallDepth) continue;
        if (x - start >= 120 && (!bore || x - start > bore.end - bore.start)) bore = { start, end: x };
        if (x - start >= 1440) break;
      }
    }
    if (this.mountains.size >= 256) this.mountains.delete(this.mountains.keys().next().value!);
    this.mountains.set(id, bore);
    return bore;
  }

  linkedBore(id: number) { return !!this.hallDepth && !!this.mountainBetween(id); }

  mountainAt(x: number) {
    if (!this.mountainTunnels || x < this.airportClimbEnd) return;
    const tunnel = this.mountainBetween(this.previousStationId(x));
    if (tunnel && x >= tunnel.start && x <= tunnel.end) return tunnel;
  }

  *mountainsIn(from: number, to: number) {
    if (!this.mountainTunnels || to < this.airportClimbEnd) return;
    for (let id = this.previousStationId(Math.max(from, this.airportClimbEnd)); this.stationX(id) <= to; id++) {
      const tunnel = this.mountainBetween(id);
      if (tunnel && tunnel.end >= from && tunnel.start <= to) yield tunnel;
    }
  }

  tunnelOverlaps(minX: number, maxX: number): boolean {
    if (minX < this.openStart && minX <= this.link.coveredEnd) return true;
    if (maxX >= this.airport.tunnelStart && minX <= this.airport.tunnelEnd) return true;
    const half = this.geometry.tunnelLength / 2;
    if (this.coveredStationInDirection(minX - half, 1) <= maxX + half) return true;
    if (minX === maxX) return !!this.mountainAt(minX);
    return this.mountainTunnels && !this.mountainsIn(minX, maxX).next().done;
  }

  portalDistance(x: number): number {
    if (x < this.openStart) return this.openStart - x;
    const tunnel = this.mountainAt(x);
    if (tunnel) return this.hallDepth ? Infinity : Math.min(x - tunnel.start, tunnel.end - x);
    if (!this.inTunnel(x)) return Math.min(x - this.openStart, this.tunnelApproach(x, 1), this.tunnelApproach(x, -1));
    if (x >= this.underpass.start && x <= this.underpass.end) return Math.min(x - this.underpass.start, this.underpass.end - x);
    const id = this.nearestStationId(x), dx = x - this.stationX(id), half = this.geometry.tunnelLength / 2;
    return Math.min(this.linkedBore(id - 1) ? Infinity : half + dx, this.linkedBore(id) ? Infinity : half - dx);
  }

  tunnelApproach(x: number, direction: 1 | -1): number {
    const half = this.geometry.tunnelLength / 2;
    const center = this.coveredStationInDirection(x + direction * half, direction);
    const repeated = Number.isFinite(center) ? (center - direction * half - x) * direction : Infinity;
    const airport = ((direction > 0 ? this.airport.tunnelStart : this.airport.tunnelEnd) - x) * direction;
    const link = direction < 0 && x >= this.link.coveredEnd ? x - this.link.coveredEnd : Infinity;
    let distance = Math.min(repeated, airport >= 0 ? airport : Infinity, link);
    if (this.spansValleys && x >= this.underpass.end) {
      const gap = this.previousStationId(x);
      for (let i = 0; i < 3; i++) {
        const bore = this.mountainBetween(gap + direction * i);
        if (!bore) continue;
        const ahead = direction > 0 ? bore.start - x : x - bore.end;
        if (ahead >= 0) distance = Math.min(distance, ahead);
      }
    }
    return distance;
  }

  private coveredStationInDirection(x: number, direction: 1 | -1): number {
    if (this.geometry.structure !== 'ground' && this.geometry.structure !== 'underground') return Infinity;
    let id = this.previousStationId(x);
    if (direction > 0) id = Math.max(0, id + Number(this.stationX(id) < x));
    if (this.geometry.structure === 'ground' && id % 2 === 0) id += direction;
    return this.isCoveredStation(id) ? this.stationX(id) : Infinity;
  }

  private bendLimit(toward: boolean, x: number, baseline: number): number {
    if (!toward) return Infinity;
    return this.guide && x > this.guide.start ? this.guide.inwardLimit : Math.max(0, baseline - ROAD_EDGE - 31);
  }

  private stationArc(id: number, delta: number) {
    // Blend a rounded and a flatter apex, keeping zero slope and curvature at both ends.
    const u = Math.cos(Math.PI * delta / (2 * PLATFORM_CLEARANCE)) ** 2;
    const shape = (Math.imul(id ^ this.bendSeed, 0x9e3779b1) >>> 24) / 200;
    return u * u * (1 + shape * (1 - u));
  }

  private stationBend(id: number, center: number): number {
    if (center - PLATFORM_CLEARANCE < this.turnout
      || center + PLATFORM_CLEARANCE > this.airport.approachStart && center - PLATFORM_CLEARANCE < this.airport.tunnelEnd + 400
      || this.isCoveredStation(id) || this.passingSidingAt(id)) return 0;
    const { stationCurve, curve, curveDirection } = this.geometry;
    const seed = this.bendSeed ^ Math.imul(id + 1, 0x85ebca6b);
    const toward = curveDirection === 'toward' || curveDirection === 'alternating' && createRng(seed ^ 0x7f4a7c15)() < .5;
    // Limit car overhang at the platform edge.
    const remaining = 1 / this.geometry.radius - (this.guide?.curvature ?? 0) - this.throat.curvature;
    const cap = PLATFORM_CLEARANCE ** 2 / Math.PI ** 2 * Math.min(1 / 800, 1 / this.mainRadius, remaining);
    const baseline = 173 + (id >= 2 ? this.curveOffset : 0);
    const amplitude = Math.min(curve, cap, this.bendLimit(toward, center, baseline));
    return (toward ? -1 : 1) * amplitude * stationCurve / 100 * (.8 + .2 * createRng(seed)());
  }

  platformBend(station: MetroStation) {
    if (this.throat.branches || this.guide && station.x + PLATFORM_CLEARANCE > this.guide.start) {
      const center = this.centerZ(station.x);
      return (along: number) => this.centerZ(station.x + along) - center;
    }
    const amplitude = this.stationBend(station.id, station.x);
    if (amplitude) return (along: number) => amplitude * (this.stationArc(station.id, along) - 1);
  }

  private intervalBend(id: number, x: number, start: number, end: number, baseline: number): number {
    const { curveBends, curveDirection, curve } = this.geometry;
    const random = createRng(Math.imul(id + 1, 0x27d4eb2d) ^ this.bendSeed);
    const inwardFirst = curveBends === 1 ? random() < .5 : ((id ^ this.bendSeed) & 1) === 0;
    const unit = (end - start) / curveBends;
    for (let i = 0; i < curveBends; i++) {
      const to = i + 1 === curveBends ? end : end - (curveBends - i - 1 + .4 * (random() - .5)) * unit;
      const strength = .72 + random() * .28;
      if (x <= to) {
        const run = to - start;
        const toward = curveDirection === 'toward' || curveDirection === 'alternating' && inwardFirst === (i % 2 === 0);
        const clearance = this.bendLimit(toward, x, baseline);
        const skew = curveDirection === 'alternating' ? (random() - .5) * 1.1 / curveBends : 0;
        const t = (x - start) / run, phase = t + skew * t * (1 - t);
        // Bound both derivatives of the warped phase when budgeting curvature.
        const factor = (1 + Math.abs(skew)) ** 2 + 2 * Math.abs(skew) / Math.PI;
        const amplitude = Math.min(clearance, curve, run ** 2 / (4 * Math.PI ** 2 * this.mainRadius * factor));
        return (toward ? -1 : 1) * amplitude * strength * Math.sin(Math.PI * phase) ** 4;
      }
      start = to;
    }
    return 0;
  }

  private railCrossing(id: number) {
    const cached = this.roadCrossings.get(id);
    if (cached !== undefined) return cached;
    const crossing = this.planRailCrossing(id, this.stationX(id), this.stationX(id + 1)) ?? null;
    if (this.roadCrossings.size >= 256) this.roadCrossings.delete(this.roadCrossings.keys().next().value!);
    this.roadCrossings.set(id, crossing);
    return crossing;
  }

  private planRailCrossing(id: number, from: number, to: number): RailCrossing | undefined {
    const guide = this.guide, g = this.geometry;
    if (!guide || !g.roadCrossings || !g.curve || !g.roadVariation || g.curveDirection !== 'alternating' || g.altitudeMode !== 'relative'
      || g.structure === 'underground' && !this.hallDepth || from < this.airportClimbEnd || id === this.sharedBridge?.gap
      || this.isDepotGap(id) || this.branchBetween(id) || this.flyoverBetween(id) || this.passingSidingAt(id) || this.passingSidingAt(id + 1)) return;
    const above = g.structure === 'viaduct';
    // Keep a street to a neighbouring stop when both adjacent gaps already change sides.
    if (!this.hallDepth && this.isCoveredStation(id + 1) && this.railCrossing(id - 1) && this.railCrossing(id + 1)) return;
    const clearance = this.hallDepth && this.throat.branches ? this.platformHalf : Math.max(72, this.platformHalf + 16);
    const margin = Math.max(clearance, (to - from) * (100 - g.curveCoverage) / 200);
    const start = from + margin, end = to - margin, mid = (start + end) / 2;
    if (end - start < 900) return;
    // Keep the side street open when neither station can reach the road on a direct ramp.
    if (!above && !this.hallDepth && [from, to].every(x => {
      const street = this.datum(x) + .3, road = guide.roadAt(x);
      return road && Math.abs(road.y - this.elevation - street) >
        .145 * (RAIL_ORIGIN.x + guide.lateral(x) - road.x - 35);
    })) return;
    const random = createRng(this.bendSeed ^ Math.imul(id + 7, 0x9e3779b1));
    const shift = Math.min(110, (end - start) * .085) * (2 * random() - 1);
    const reach = 20 + random() * Math.min(g.roadVariation * .5, g.curve);
    const a = this.stationBend(id, from), b = this.stationBend(id + 1, to);
    const at = (x: number) => guide.lateral(x) + this.curveOffset
      + (x - from < PLATFORM_CLEARANCE ? a * this.stationArc(id, x - from) : to - x < PLATFORM_CLEARANCE ? b * this.stationArc(id + 1, x - to) : 0);
    const compact = (end - start) / 30;
    const candidates = [[shift, reach], [-shift, reach], [0, 17], [compact, 17], [-compact, 17], [compact / 2, 14], [-compact / 2, 14], [0, 14]];
    if (this.throat.branches) for (const delta of [0, compact, -compact]) candidates.push([delta, 6 - this.trackSpan(mid + delta) / 2]);
    const find = (ramp?: CrossingRamp) => {
      for (const [delta, width] of candidates) {
        const peak = mid + delta;
        const road = guide.roadAt(peak);
        if (!road) continue;
        const height = this.elevation + this.crossingY(peak, ramp);
        if (above ? height < road.y + 10 : road.y < height + 12) continue;
        const offset = RAIL_ORIGIN.x + at(peak) + this.extraWidth - this.laneOffset(peak, 0) - road.x + width;
        if (offset > (end - start) * MAX_CROSSING_RATIO) continue;
        const crossing = { start, peak, end, offset, ramp };
        if (this.fitsCrossing(guide, crossing, at)) return crossing;
      }
    };
    if (this.hallDepth) return this.trackCount >= 6 && !g.rise && !g.fall ? find({ start: to, direction: 1 }) : find();
    const natural = find();
    if (natural || g.structure !== 'ground' || g.rise || g.fall || !g.roadRelief) return natural;
    const forward = this.isCoveredStation(id), direction = forward ? 1 : -1;
    const covered = forward ? from : to, open = forward ? to : from;
    if (this.mixedRun(forward ? id + 1 : id) < this.tunnelRampRun
      || this.boreDepth(covered) !== this.tunnelDepth || this.boreDepth(open) !== 0) return;
    // Hold the lower level through both crossings, on either side of an underground stop.
    const portal = covered + direction * this.tunnelApron, landing = open - direction * this.platformHalf;
    const startX = Math.min(portal, landing), endX = Math.max(portal, landing);
    const ramp = { start: landing - direction * (this.tunnelRampRun + 8), direction };
    if ((ramp.start - mid) * direction < 110 || (ramp.start - portal) * direction < 0 || !guide.allowsOpenCut(startX, endX)) return;
    let last = this.crossingY(startX, ramp);
    for (let x = startX + 1; x <= endX; x++) {
      const y = this.crossingY(x, ramp);
      if (y - last > g.grade / 100 || last - y > g.downhillGrade / 100) return;
      last = y;
    }
    return find(ramp);
  }

  private crossingY(x: number, ramp?: CrossingRamp) {
    return this.datum(x) + this.localRailY(x, 'main', 0, ramp);
  }

  private fitsCrossing(guide: MainRoadGuide, crossing: RailCrossing, baseline: (x: number) => number) {
    const { start, end } = crossing, step = 4;
    const above = this.geometry.structure === 'viaduct';
    const radius = above ? guide.minimumRadius : this.geometry.radius;
    const at = (x: number) => baseline(x) - crossingOffset(crossing, x);
    // Check curvature after combining the guide, platform approaches and both return arcs.
    let left = at(start - step), center = at(start);
    for (let x = start; x <= end; x += step) {
      const right = at(x + step), slope = (right - left) / (2 * step);
      const curvature = Math.abs(right + left - 2 * center) / (step ** 2 * (1 + slope * slope) ** 1.5);
      if (curvature * radius > .975) return false;
      const inset = this.laneOffset(x, 0);
      if (this.throat.branches && inset < this.throat.branches * this.geometry.separation) {
        for (const lane of this.platformLanes) {
          const a = left + this.laneOffset(x - step, lane), b = center + this.laneOffset(x, lane);
          const c = right + this.laneOffset(x + step, lane);
          if (Math.abs(c + a - 2 * b) * radius > .975 * step ** 2 * (1 + ((c - a) / (2 * step)) ** 2) ** 1.5) return false;
        }
      }
      const west = center + RAIL_ORIGIN.x + inset;
      if (!guide.clearsCrossing(x, west, west + this.extraWidth - 2 * inset, this.crossingY(x, crossing.ramp), above)) return false;
      left = center;
      center = right;
    }
    return true;
  }

  private yardOffset(x: number) {
    return this.geometry.yardOffset * (1 - railBlend((x - (this.turnout - this.yardCurveRun)) / this.yardCurveRun));
  }

  centerZ(x: number, route: RailRoute = 'main', lane = 0): number {
    const yard = route === 'yard' ? this.yardOffset(x) : 0;
    let siding = 1;
    if ((route === 'main' || route === 'siding') && lane > 0 && this.trackCount === 1) {
      const passing = this.passingSidingAt(this.nearestStationId(x));
      siding = passing ? railBlend(Math.min(x - passing.start, passing.end - x) / this.passingRamp) : 0;
    }
    const along = route === 'airport' ? Math.max(x, this.airport.tunnelStart) : x;
    const initial = this.curveOffset ? this.curveOffset * smooth((along - this.initialCurveStart) / (this.initialCurveEnd - this.initialCurveStart)) : 0;
    let sweep = 0;
    if (this.geometry.curve && (x > this.airport.tunnelEnd + 400 || x > this.turnout && x < this.airport.approachStart && route !== 'airport')) {
      const id = this.previousStationId(x);
      const from = this.stationX(id), to = this.stationX(id + 1);
      const crossing = this.railCrossing(id);
      if (x - from < PLATFORM_CLEARANCE || to - x < PLATFORM_CLEARANCE) {
        if (this.geometry.stationCurve) {
          const before = x - from < to - x, center = before ? from : to;
          const station = before ? id : id + 1;
          sweep = this.stationBend(station, center) * this.stationArc(station, x - center);
        }
      } else if (!crossing && x > this.airport.tunnelEnd + 400) {
        const availableStart = Math.max(from + this.stationClearance(id), this.airport.tunnelEnd + 400);
        const availableEnd = to - this.stationClearance(id + 1);
        const margin = (availableEnd - availableStart) * (100 - this.geometry.curveCoverage) / 200;
        const start = availableStart + margin, end = availableEnd - margin;
        if (x > start && x < end && id !== this.sharedBridge?.gap && !this.isDepotGap(id) && !this.branchBetween(id) && !this.flyoverBetween(id)) {
          sweep = this.intervalBend(id, x, start, end, 173 + initial);
        }
      }
      if (crossing) sweep -= crossingOffset(crossing, x);
    }
    const branch = route === 'airport' ? this.airportOffset(x, lane) : this.laneOffset(x, lane) * siding;
    const loopOffset = route === 'siding' ? this.branchOffset(x) : 0;
    const depotOffset = route === 'depot' ? this.depotOffset(x, lane) : 0;
    let center = (this.guide?.lateral(x) ?? 173) + initial + sweep;
    const bridge = this.sharedBridge;
    if (bridge) {
      const outside = Math.max(bridge.start - x, x - bridge.end);
      const run = x < bridge.start ? 1040 : bridge.exitRun;
      if (outside < 260 + run) {
        const midpoint = (this.trackCount - 1) * this.geometry.separation / 2;
        const lower = bridge.z - midpoint - 21 * railBlend(outside / 260);
        center = lower + (center - lower) * rampBlend((outside - 260) / run, .4);
      }
    }
    return center + yard + branch + depotOffset + (lane === 0 ? -loopOffset : loopOffset);
  }

  passingSidingAt(id: number): { id: number; start: number; end: number } | undefined {
    if (this.geometry.mainOnly || this.trackCount !== 1 || id < 0) return;
    const center = this.stationX(id), half = PASSING_STRAIGHT_HALF + this.passingRamp;
    const start = center - half, end = center + half;
    if (start < this.parallelStart || start < this.airport.tunnelEnd + 24 && end > this.airport.tunnelStart - 24) return;
    if (id > 0 && start < (this.stationX(id - 1) + center) / 2 + 12 || end > (center + this.stationX(id + 1)) / 2 - 12) return;
    return { id, start, end };
  }

  *passingSidingsIn(minX: number, maxX: number): Iterable<{ id: number; start: number; end: number }> {
    if (this.geometry.mainOnly || this.trackCount !== 1) return;
    const half = PASSING_STRAIGHT_HALF + this.passingRamp;
    for (const station of this.stationsIn(minX - half, maxX + half)) {
      const siding = this.passingSidingAt(station.id);
      if (siding && siding.end > minX && siding.start < maxX) yield siding;
    }
  }

  passingTrackExtent(siding: { start: number; end: number }): readonly [number, number] {
    const taper = this.passingRamp * railJoinFraction(this.geometry.separation);
    return [siding.start + taper, siding.end - taper];
  }

  private stationClearance(id: number): number {
    if (this.throat.branches) return Math.max(PLATFORM_CLEARANCE, this.throat.flat + this.throat.run + 12);
    return this.passingSidingAt(id) ? Math.max(PLATFORM_CLEARANCE, PASSING_STRAIGHT_HALF + this.passingRamp + 12) : PLATFORM_CLEARANCE;
  }

  private isDepotGap(id: number): boolean {
    return !this.geometry.mainOnly && id >= this.firstDepot && (id - this.firstDepot) % this.geometry.depotInterval === 0;
  }

  private get depotLength() { return this.depotRun * 2 + this.bayLength + 24; }

  private depotBetween(id: number): RailDepot | undefined {
    if (!this.isDepotGap(id)) return;
    const center = (this.stationX(id) + this.stationX(id + 1)) / 2;
    return { id, start: center - this.depotLength / 2, end: center + this.depotLength / 2, center };
  }

  depotAt(x: number): RailDepot | undefined {
    const depot = this.depotBetween(this.previousStationId(x));
    if (depot && x >= depot.start && x <= depot.end) return depot;
  }

  nextDepot(x: number, direction: 1 | -1): RailDepot | undefined {
    if (this.geometry.mainOnly) return;
    const interval = this.geometry.depotInterval;
    const id = this.previousStationId(x), index = (id - this.firstDepot) / interval;
    const gap = this.firstDepot + interval * (direction > 0 ? Math.max(0, Math.ceil(index)) : Math.floor(index));
    const depot = this.depotBetween(gap);
    if (!depot) return;
    if ((direction > 0 ? depot.start - x : x - depot.end) >= 0) return depot;
    return this.depotBetween(gap + direction * interval);
  }

  *depotsIn(minX: number, maxX: number): Iterable<RailDepot> {
    let depot = this.depotAt(minX) ?? this.nextDepot(minX, 1);
    while (depot && depot.start <= maxX) {
      yield depot;
      depot = this.depotBetween(depot.id + this.geometry.depotInterval);
    }
  }

  private depotLateralOffset(lane: number): number {
    return this.geometry.yardOffset + (this.throughLane(this.trackCount - 1) - this.throughLane(lane)) * this.geometry.separation;
  }

  private depotOffset(x: number, lane: number): number {
    const depot = this.depotAt(x);
    return depot ? this.depotLateralOffset(lane) * railBlend(Math.min(x - depot.start, depot.end - x) / this.depotRun) : 0;
  }

  depotTracks(depot: RailDepot, lane: number): readonly (readonly [number, number])[] {
    const taper = railJoinFraction(this.depotLateralOffset(lane)) * this.depotRun;
    const start = depot.start + taper, end = depot.end - taper;
    if (lane === this.trackCount - 1) return [[start, end]];
    const join = this.depotRun * (1 - railJoinFraction((this.throughLane(this.trackCount - 1) - this.throughLane(lane)) * this.geometry.separation));
    return [[start, depot.start + join], [depot.end - join, end]];
  }

  branchBetween(id: number): { id: number; start: number; end: number } | undefined {
    const { sidingInterval, sidingOffset, radius } = this.geometry;
    if (id === this.sharedBridge?.gap || this.geometry.mainOnly || !sidingInterval || id < 0 || id % sidingInterval || this.isDepotGap(id) || this.flyoverBetween(id)) return;
    const start = this.stationX(id) + this.stationClearance(id), end = this.stationX(id + 1) - this.stationClearance(id + 1);
    if (end - start < Math.sqrt(48 * sidingOffset * radius)
      || end >= this.airport.tunnelStart && start <= this.airport.tunnelEnd) return;
    return { id, start, end };
  }

  branchAt(x: number) { const branch = this.branchBetween(this.previousStationId(x)); return branch && x >= branch.start && x <= branch.end ? branch : undefined; }

  branchOffset(x: number): number {
    const branch = this.branchAt(x);
    return branch ? this.geometry.sidingOffset * railBlend(2 * Math.min(x - branch.start, branch.end - x) / (branch.end - branch.start)) : 0;
  }

  branchTrackExtent(branch: { start: number; end: number }): readonly [number, number] {
    const taper = (branch.end - branch.start) / 2 * railJoinFraction(this.geometry.sidingOffset);
    return [branch.start + taper, branch.end - taper];
  }

  *branchesIn(minX: number, maxX: number) {
    for (let id = Math.max(0, this.previousStationId(minX)); this.stationX(id) <= maxX; id++) {
      const branch = this.branchBetween(id);
      if (branch && branch.end >= minX && branch.start <= maxX) yield branch;
    }
  }

  private mixedRun(stop: number): number {
    const center = this.stationX(stop);
    const gap = Math.min(stop ? center - this.stationX(stop - 1) : Infinity, this.stationX(stop + 1) - center);
    return Math.min(this.tunnelRampRun, gap - this.tunnelApron - this.platformHalf);
  }

  private rampClearance(id: number, neighbor: number) {
    const covered = this.isCoveredStation(id);
    if (this.geometry.structure === 'ground') {
      const run = this.mixedRun(covered ? neighbor : id);
      const extra = run < this.tunnelRampRun ? this.tunnelRampRun : 0;
      return (covered ? this.tunnelApron + run : this.platformHalf) + extra;
    }
    return covered ? this.geometry.tunnelLength / 2 + Math.max(345, this.tunnelRampRun + 6) : 0;
  }

  flyoverBetween(id: number): { id: number; start: number; end: number; x: number; lift: number; lowerY: number } | undefined {
    if (id === this.sharedBridge?.gap || !this.geometry.flyovers || id < 0 || id % 4 || this.isDepotGap(id)) return;
    const padding = this.geometry.tunnelLength / 2 + Math.max(345, this.tunnelRampRun + 6);
    const start = this.stationX(id) + Math.max(padding, this.rampClearance(id, id + 1), this.stationClearance(id));
    const end = this.stationX(id + 1) - Math.max(padding, this.rampClearance(id + 1, id), this.stationClearance(id + 1));
    const x = (start + end) / 2;
    const lift = Math.min(this.geometry.bridgeHeight, Math.max(0, (end - start) / 2 - FLYOVER_HALF_SPAN) * this.rampGrade / 1.875);
    if (lift < 9 || start < this.airportClimbEnd) return;
    return { id, start, end, x, lift, lowerY: .38 };
  }

  *flyoversIn(minX: number, maxX: number) {
    if (!this.geometry.flyovers) return;
    for (let id = Math.max(0, this.previousStationId(minX)); this.stationX(id) <= maxX; id++) {
      const flyover = this.flyoverBetween(id);
      if (flyover && flyover.x >= minX && flyover.x <= maxX) yield flyover;
    }
  }

  private rollingProfile(x: number, margin = 0) {
    const { rise, fall, grade, downhillGrade, altitudeMode, altitudeMin, altitudeMax, structure, bridgeHeight } = this.geometry;
    const airportEnd = this.airportClimbEnd;
    if (this.altitude || (altitudeMode === 'relative' && !rise && !fall) || x + margin <= airportEnd) return;
    const id = this.previousStationId(x);
    const start = Math.max(this.stationX(id) + Math.max(this.stationClearance(id), this.rampClearance(id, id + 1)), airportEnd);
    const end = this.stationX(id + 1) - Math.max(this.stationClearance(id + 1), this.rampClearance(id + 1, id));
    if (id === this.sharedBridge?.gap || end <= start || x + margin <= start || x - margin >= end || this.isDepotGap(id) || this.flyoverBetween(id)) return;
    const high = id % 2 === 0;
    const base = this.elevation + .38 + (structure === 'viaduct' ? bridgeHeight : 0);
    const target = altitudeMode === 'absolute' ? (high ? altitudeMax : altitudeMin) - base : high ? rise : -fall;
    const length = end - start;
    const uphill = grade / (grade + downhillGrade);
    const split = start + length * (target >= 0 ? 1 - uphill : uphill);
    const peak = Math.min(Math.abs(target), length / (187.5 * (1 / grade + 1 / downhillGrade)));
    return { start, split, end, peak: Math.sign(target) * peak };
  }

  private rollingElevation(x: number): number {
    const roll = this.rollingProfile(x);
    if (!roll) return 0;
    const { start, split, end, peak } = roll;
    return peak * railBlend(x < split ? (x - start) / (split - start) : (end - x) / (end - split));
  }

  airportMainLane(lane: number): number { return lane < AIRPORT_METRO_MODELS.length ? 0 : this.trackCount - 1; }

  airportJoin(lane: number): number { return this.airport.firstJoin + this.airportLeads[lane].join * this.geometry.airportMergeSpacing; }

  airportLead(lane: number) { return this.airportLeads[lane].through; }

  private airportBend(x: number): number {
    const run = x - this.airport.platformEnd, shift = AIRPORT_RAIL_OFFSET - this.airportFanOffset;
    if (run <= 0) return shift;
    if (run >= this.airportSweepRun) return 0;
    // Ease into a constant turn so the fan can converge while the approach turns.
    const d = Math.min(run, this.airportSweepRun - run), length = this.airportTransition;
    if (!this.throat.branches) {
      const t = d / length;
      const offset = this.airportSlope * (t < 1 ? d * t * t * (1 - t / 2) : d - length / 2);
      return run < this.airportSweepRun / 2 ? shift - offset : offset;
    }
    const ease = Math.min(.09 * length, 32);
    const offset = this.airportSlope * (d >= length ? d - length / 2
      : d < ease ? d ** 3 / (6 * ease * (length - ease))
      : d > length - ease ? d - length / 2 + (length - d) ** 3 / (6 * ease * (length - ease))
      : (d * (d - ease) + ease ** 2 / 3) / (2 * (length - ease)));
    return run < this.airportSweepRun / 2 ? shift - offset : offset;
  }

  private airportOffset(x: number, lane: number): number {
    const bend = this.airportBend(x);
    const target = this.laneOffset(x, this.airportMainLane(lane));
    const { through, shift, run } = this.airportLeads[lane];
    const fan = run ? shift * railBlend(1 - (x - this.airport.platformEnd) / run) : 0;
    const remaining = this.airportFanOffset + through * AIRPORT_PLATFORM_SPACING - target;
    return bend + target + remaining * railBlend((this.airportJoin(lane) - x) / this.airportTurnoutRun) + fan;
  }

  airportTrackEnd(lane: number): number {
    const { run, shift } = this.airportLeads[lane];
    if (run) return this.airport.platformEnd + run * (1 - railJoinFraction(Math.abs(shift)));
    const offset = this.airportFanOffset + lane * AIRPORT_PLATFORM_SPACING - this.airportMainLane(lane) * this.geometry.separation;
    return this.airportJoin(lane) - this.airportTurnoutRun * railJoinFraction(offset);
  }

  mastClearsTracks(x: number, z: number): boolean {
    const clearance = 2.22;
    const clear = (route: RailRoute, lane: number) => {
      const distance = Math.abs(z - this.centerZ(x, route, lane));
      const slope = this.centerZ(x + .5, route, lane) - this.centerZ(x - .5, route, lane);
      return distance >= clearance * Math.hypot(1, slope);
    };
    const passing = this.trackCount === 1 ? this.passingSidingAt(this.nearestStationId(x)) : undefined;
    const mainCount = passing && x >= passing.start && x <= passing.end ? 2 : this.trackCount;
    for (let lane = 0; lane < mainCount; lane++) if (!clear('main', lane)) return false;
    if (this.branchAt(x) && (!clear('siding', 0) || this.trackCount > 1 && !clear('siding', this.trackCount - 1))) return false;
    if (this.depotAt(x)) for (let lane = 0; lane < this.trackCount; lane++) if (!clear('depot', lane)) return false;
    if (!this.geometry.mainOnly && x >= this.yardStart && x <= this.turnout && !clear('yard', 0)) return false;
    if (x >= this.airport.start && x <= this.airport.join) {
      for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) if (x <= this.airportJoin(lane) && !clear('airport', lane)) return false;
    }
    return true;
  }

  datum(x: number): number { return this.altitude?.height(x) ?? this.guide?.height(x) ?? 0; }

  railY(x: number, route: RailRoute = 'main', lane = 0): number {
    if (!lane && x < this.openStart) return this.link.height(x);
    return this.datum(x) + this.localRailY(x, route, lane, this.plannedClimb(x));
  }

  private plannedClimb(x: number) {
    if (!this.guide || !this.geometry.roadCrossings || this.geometry.structure !== 'ground' && !this.hallDepth || x < this.airportClimbEnd) return;
    return this.railCrossing(this.previousStationId(x))?.ramp;
  }

  private localRailY(x: number, route: RailRoute = 'main', lane = 0, ramp?: CrossingRamp): number {
    if (ramp) return .38 - this.tunnelDepth * (1 - rampBlend((x - ramp.start) * ramp.direction / this.tunnelRampRun));
    if (route === 'airport') {
      const { tunnelStart, platformEnd } = this.airport;
      if (x < this.airportJoin(lane)) return .38 - this.airportDepth * railBlend((x - platformEnd) / (tunnelStart - platformEnd));
    }
    let depth = this.boreDepth(x);
    if (route === 'yard' && this.geometry.structure === 'underground')
      depth = Math.min(depth, this.tunnelDepth * rampBlend((x - this.yardAccess) / this.tunnelRampRun));
    return .38 + this.bridgeLift(x, route, lane) + this.rollingElevation(x) - depth;
  }

  private get reserveRun() { return Math.max(300, 3 * (this.tunnelDepth - this.airportDepth) / this.rampGrade); }

  private airportDistance(x: number) {
    if (x < this.airport.tunnelStart) {
      const d = this.airport.tunnelStart - x;
      return this.entry?.distance(d) ?? d;
    }
    const d = Math.max(0, x - this.airport.tunnelEnd);
    return this.exit.distance(d);
  }

  private boreDepth(x: number) {
    if (this.geometry.structure === 'surface' || this.geometry.structure === 'viaduct') return this.airportDepth * this.airportDepthFactor(x);
    let depth = this.stationTunnelDepth(x);
    const distance = this.airportDistance(x);
    const reserve = this.tunnelDepth - this.airportDepth;
    if (reserve > 0) {
      // Hold the shallower crossing through any station shared with the airport tunnel.
      const limit = this.tunnelDepth - 2 * reserve * (1 - smooth((distance - this.geometry.tunnelLength) / this.reserveRun));
      depth = -smoothMaximum(-depth, -this.tunnelDepth, -limit);
    }
    const t = 1 - (distance - 48) / (this.airportRampRun - 20);
    if (t <= 0) return depth;
    if (t >= 1) return this.airportDepth;
    // The two easing curves stay inside the 1.5 × mean slope used to size the ramp.
    const low = this.airportDepth * rampBlend((t - .25) / .75, 1 / 9);
    const high = this.airportDepth * rampBlend(t / .75, 1 / 9);
    return smoothMaximum(depth, low, high);
  }

  private stationTunnelDepth(x: number): number {
    const mixed = this.geometry.structure === 'ground', step = mixed ? 2 : 1;
    const previous = this.previousStationId(x);
    const id = Math.max(-1, mixed && previous % 2 === 0 ? previous - 1 : previous);
    const platform = this.platformHalf;
    const from = id < 0 ? -Infinity : this.stationX(id) + this.tunnelApron;
    const to = this.stationX(id + step) - this.tunnelApron;
    const distance = Math.min(x - from, to - x);
    if (distance <= 0) return this.tunnelDepth;
    const stop = mixed ? this.stationX(id + 1) : undefined;
    const run = stop === undefined ? Math.min((to - from) / 2, this.tunnelRampRun) : this.mixedRun(id + 1);
    // Keep successive underground stops at depth instead of climbing back to the surface between them.
    if (stop === undefined && this.throat.branches && id >= 0 && id !== this.sharedBridge?.gap && !this.isDepotGap(id)) {
      const rise = Math.min(4, run * Math.min(.008, this.rampGrade / 4));
      return this.tunnelDepth - rise * railBlend(distance / run);
    }
    const rise = this.tunnelDepth * (run / this.tunnelRampRun) * Math.min(1, run / 100);
    const depth = this.tunnelDepth - rise * rampBlend(distance / run);
    if (stop === undefined || distance <= run || depth <= 0) return depth;
    // The short approach sets the platform level. Recover open track on its longer side.
    const extra = Math.min(distance - run, Math.abs(x - stop) - platform);
    if (extra <= 0) return depth;
    const span = (x < stop ? stop - from : to - stop) - platform - run;
    const remaining = this.tunnelRampRun * depth / this.tunnelDepth;
    const climb = Math.min(Math.max(100, remaining), span / 2);
    const lift = this.tunnelDepth * (climb / this.tunnelRampRun) * Math.min(1, climb / 100);
    return depth - Math.min(depth, lift) * rampBlend(extra / climb);
  }

  private airportDepthFactor(x: number): number {
    const distance = this.airportDistance(x);
    return smooth(x < this.airport.tunnelStart ? 1 - (distance - 20) / (this.airportEntryRun - 20) : 1 - (distance - 15) / this.airportRampRun);
  }

  bridgeLift(x: number, route: RailRoute = 'main', lane = 0): number {
    const flyover = this.geometry.flyovers ? this.flyoverBetween(this.previousStationId(x)) : undefined;
    const crossing = flyover && x > flyover.start && x < flyover.end
      ? flyover.lift * railBlend(Math.min(x - flyover.start, flyover.end - x) / ((flyover.end - flyover.start) / 2 - FLYOVER_HALF_SPAN)) : 0;
    if (this.geometry.structure !== 'viaduct') return crossing;
    const access = route === 'airport' ? Number(x >= this.airportJoin(lane))
      : route === 'yard' && this.yardRiseRun > 0 ? railBlend((x - this.yardAccess) / this.yardRiseRun) : 1;
    return Math.max(crossing, this.geometry.bridgeHeight * (1 - this.airportDepthFactor(x)) * access);
  }

  naturalY(x: number, z: number): number | undefined {
    if (this.naturalHeight) return this.naturalHeight(RAIL_ORIGIN.x + z, RAIL_ORIGIN.z - x) - this.elevation;
  }

  get spansValleys() { return this.geometry.structure === 'ground' && !!this.naturalHeight; }

  // Lower the earthworks beneath an already graded track. Sample before cutting
  // the rail corridor, so generating terrain or track first yields the same bridge.
  private valleyKnot(x: number): number {
    const cached = this.valley.get(x);
    if (cached !== undefined) return cached;
    const gap = this.previousStationId(x), obstacle = this.depotBetween(gap) ?? this.flyoverBetween(gap);
    const margin = (id: number) => Math.max(PLATFORM_CLEARANCE, this.isCoveredStation(id) ? this.geometry.tunnelLength / 2 + 60 : 0);
    const start = Math.max(this.stationX(gap) + margin(gap), this.underpass.end + 80, obstacle && x >= obstacle.start ? obstacle.end : -Infinity);
    const end = Math.min(this.stationX(gap + 1) - margin(gap + 1), obstacle && x < obstacle.start ? obstacle.start : Infinity);
    const room = Math.min(x - start, end - x) - VALLEY_STEP;
    let drop = 0;
    if (room > 0) {
      const z = this.centerZ(x) + this.trackSpan(x) / 2;
      const depth = this.railY(x) - .65 - this.naturalY(x, z)!;
      const { bridgeThreshold, bridgeTransition } = this.geometry;
      if (depth > bridgeThreshold) {
        // Spread deep banks over the available approach without raising the valley floor at midspan.
        const run = Math.min(bridgeTransition + depth, Math.max(bridgeTransition, (end - start) / 2 - 2 * VALLEY_STEP));
        drop = depth * smooth((depth - bridgeThreshold) / 8) * rampBlend(room / run);
      }
    }
    if (this.valley.size >= 4096) this.valley.delete(this.valley.keys().next().value!);
    this.valley.set(x, drop);
    return drop;
  }

  private valleyDrop(x: number): number {
    const bridge = this.sharedBridge;
    const outside = bridge ? Math.max(bridge.start - x, x - bridge.end) : Infinity;
    if (bridge && outside <= 650) return bridge.depth * smooth((650 - outside) / 420);
    if (!this.spansValleys || x <= this.underpass.end) return 0;
    const left = Math.floor(x / VALLEY_STEP) * VALLEY_STEP;
    const a = this.valleyKnot(left), b = this.valleyKnot(left + VALLEY_STEP);
    return (a + (b - a) * ((x - left) / VALLEY_STEP)) * smooth((outside - 650) / 260);
  }

  bridgeClearance(x: number, route: RailRoute = 'main', lane = 0): number {
    return this.bridgeLift(x, route, lane) + (route === 'main' || route === 'siding' ? this.valleyDrop(x) : 0);
  }

  bridgeSection(x: number, route: RailRoute = 'main', lane = 0) {
    const loop = route === 'main' ? this.branchOffset(x) : 0;
    const left = -loop, right = route !== 'main' ? 0 : this.trackSpan(x) + (this.trackCount > 1 ? loop : 0);
    const point = this.track(x, route, lane);
    // Lanes share X and height. Project only the outer shoulders onto the Z section.
    const shoulders = (this.geometry.bedWidth + 2.4) / Math.sin(point.heading);
    return { point, center: (left + right) / 2, width: right - left + shoulders };
  }

  private deckSurface(x: number, z?: number) {
    if (x < this.openStart || this.bridgeClearance(x) < BRIDGE_MIN_LIFT) return;
    const { point, center, width } = this.bridgeSection(x);
    z ??= point.z + center - width / 2 + .65 / Math.sin(point.heading);
    if (Math.abs(z - point.z - center) > width / 2) return;
    return { z, y: point.y + BRIDGE_DECK_Y };
  }

  stationEntranceY(x: number): number {
    return this.bridgeLift(x) > 0 ? this.railY(x) - this.bridgeLift(x) - .65 : this.datum(x) + .3;
  }

  inTunnel(x: number): boolean { return this.tunnelOverlaps(x, x); }

  crossesBelow({ x, y, z }: { x: number; y: number; z: number }, radius: number): boolean {
    if (x + radius < this.openStart) return false;
    const gap = y - this.elevation - 5;
    const start = Math.max(this.openStart, x - radius), end = x + radius;
    const steps = Math.max(1, Math.ceil((end - start) / 7));
    for (let step = 0; step <= steps; step++) {
      const px = start + (end - start) * step / steps, lateral = Math.sqrt(Math.max(0, radius ** 2 - (px - x) ** 2)) + 4;
      const main = this.centerZ(px), outer = main + this.trackSpan(px), offset = this.branchOffset(px);
      if (z >= main - offset - lateral && z <= outer + offset + lateral && this.railY(px) < gap) return true;
      if (!this.geometry.mainOnly && px >= this.yardStart && px <= this.turnout && Math.abs(z - this.centerZ(px, 'yard')) <= lateral && this.railY(px, 'yard') < gap) return true;
      if (this.depotAt(px) && z >= main - lateral && z <= this.centerZ(px, 'depot', this.trackCount - 1) + lateral && this.railY(px) < gap) return true;
      if (px >= this.airport.start && px <= this.airport.join && z > outer) {
        for (let lane = 0; lane < AIRPORT_PLATFORM_COUNT; lane++) {
          if (px < this.airportJoin(lane) && Math.abs(z - this.centerZ(px, 'airport', lane)) <= lateral && this.railY(px, 'airport', lane) < gap) return true;
        }
      }
    }
    return false;
  }

  grade(x: number, route: RailRoute = 'main', lane = 0): number {
    return (this.railY(x + .5, route, lane) - this.railY(x - .5, route, lane)) / Math.hypot(1, this.centerZ(x + .5, route, lane) - this.centerZ(x - .5, route, lane));
  }

  private readonly cant = new Map<number, number>();

  private cantKnot(index: number, airport: boolean, lane: number) {
    const key = index * 32 + (airport ? lane + 1 : 0);
    const cached = this.cant.get(key);
    if (cached !== undefined) return cached;
    const x = index * 16;
    let room: number;
    if (airport) room = Math.min(x - this.airport.platformEnd - this.airportLeads[0].run, this.airportTrackEnd(this.airportLead(lane)) - x) - 32;
    else if (x < this.openStart) room = Math.abs(x - this.link.stop) - 355;
    else {
      const id = this.nearestStationId(x);
      room = Math.abs(x - this.stationX(id)) - Math.max(350, this.throat.branches ? this.throat.flat + this.throat.run + 24 : 0);
      if (this.branchAt(x) || this.depotAt(x) || x < this.turnout + 45
        || x >= this.airport.firstJoin - 85 && x <= this.airport.join + 60) room = 0;
      if (this.sharedBridge) room = Math.min(room, Math.max(this.sharedBridge.start - x, x - this.sharedBridge.end) - 20);
    }
    const curvature = room > 0 ? this.curvature(x, airport ? 'airport' : 'main', airport ? lane : 0) : 0;
    const angle = curvature ? -.09 * Math.tanh(490 * curvature) * smooth(room / 65) : 0;
    if (this.cant.size >= 4096) this.cant.delete(this.cant.keys().next().value!);
    this.cant.set(key, angle);
    return angle;
  }

  private bank(x: number, route: RailRoute, lane: number) {
    if (route === 'yard' && x < this.turnout || route === 'depot' && this.depotAt(x)
      || route === 'main' && lane > 0 && this.trackCount === 1) return 0;
    // Smooth transitions between signed curvatures without tilting station floors.
    const u = x / 16, i = Math.round(u), t = u - i;
    const airport = route === 'airport' && x < this.airportJoin(lane);
    return this.cantKnot(i - 1, airport, lane) * (.5 - t) ** 2 / 2
      + this.cantKnot(i, airport, lane) * (.75 - t * t)
      + this.cantKnot(i + 1, airport, lane) * (.5 + t) ** 2 / 2;
  }

  track(x: number, route: RailRoute = 'main', lane = 0) {
    const bank = this.bank(x, route, lane);
    if (!lane && x < this.openStart) return { ...this.link.track(x), bank };
    const dz = this.centerZ(x + .5, route, lane) - this.centerZ(x - .5, route, lane);
    const dy = this.railY(x + .5, route, lane) - this.railY(x - .5, route, lane);
    return { s: x, x, bank, y: this.railY(x, route, lane), z: this.centerZ(x, route, lane), heading: Math.atan2(1, -dz), pitch: Math.atan2(dy, Math.hypot(1, dz)) };
  }

  curvature(x: number, route: RailRoute, lane: number): number {
    if (!lane && x < this.openStart) return this.link.curvature(x);
    const step = 2.5, left = this.centerZ(x - step, route, lane), center = this.centerZ(x, route, lane), right = this.centerZ(x + step, route, lane);
    return (right + left - 2 * center) / (step * step * (1 + ((right - left) / (2 * step)) ** 2) ** 1.5);
  }

  mileageFactor(point: { s: number; heading: number; pitch: number }): number {
    return (point.s < this.openStart ? 1 : Math.sin(point.heading)) * Math.cos(point.pitch);
  }

  advance(x: number, distance: number, route: RailRoute, lane: number, sample?: (s: number) => ReturnType<MetroLine['track']>): number {
    const steps = Math.max(1, Math.ceil(Math.abs(distance) / 16)), step = distance / steps;
    for (let index = 0; index < steps; index++) {
      const first = sample ? sample(x + step / 2) : this.track(x + step / 2, route, lane);
      const mid = x + step * this.mileageFactor(first) / 2;
      const middle = sample ? sample(mid) : this.track(mid, route, lane);
      x += step * this.mileageFactor(middle);
    }
    return x;
  }

  departure(place: RailDeparture, station = this.stations[0], direction: 1 | -1 = 1, lane = 0, length = 0) {
    if (place === 'terminal') return { x: this.terminal.x, accessX: this.link.x, y: this.link.y + PLATFORM_HEIGHT,
      z: this.link.z + PLATFORM_OFFSET, route: 'main' as const, heading: Math.PI / 2 - .28, direction: 1 as const };
    if (place === 'yard' && this.geometry.mainOnly) place = 'mainline';
    if (place === 'airportReturn') {
      const x = this.airport.join + length / 2 + 160, track = this.track(x, 'airport', lane);
      return { x, y: track.y - .65, z: track.z - 2.8, route: 'airport' as const, heading: Math.PI, direction: -1 as const, accessX: x };
    }
    if (place === 'airport') {
      const { stop } = this.airport, x = stop - length / 2;
      return { x, y: .35, z: this.centerZ(stop, 'airport', lane) - 4.45, route: 'airport' as const, heading: Math.PI * 1.5, direction, accessX: stop };
    }
    if (place === 'station') {
      const { lobby, left, street, reception } = this.hallPlan(station);
      if (reception) return { x: station.x, y: street + .04, z: left + 1.46, route: 'main' as const, heading: Math.PI, direction, accessX: station.x };
      return { x: station.x, y: lobby, z: left + 3.1, route: 'main' as const, heading: Math.PI, direction, accessX: station.x };
    }
    const x = place === 'yard' ? Math.max(this.yardSpawn, this.yardStart + length / 2 + 3)
      : this.throat.branches ? (station.x + this.stationX(station.id + 1)) / 2
      : station.x + (this.geometry.structure === 'ground' && this.isCoveredStation(station.id) ? this.geometry.tunnelLength / 2 + this.tunnelRampRun + 45 : 166);
    const route = place === 'yard' ? 'yard' as const : 'main' as const;
    const walkway = route === 'main' && this.deckSurface(x);
    if (walkway) return { x, ...walkway, route, heading: Math.PI, direction, accessX: x };
    const track = this.track(x, route, lane);
    return { x, y: place === 'yard' ? this.yardSurface(this.yardSpawn) : track.y - .65,
      z: place === 'yard' ? this.centerZ(this.yardSpawn, route) - 8
        : this.throat.branches ? track.z + (lane < this.trackCount / 2 ? -2.8 : 2.8) : track.z - 8,
      route, heading: Math.PI, direction, accessX: place === 'yard' ? this.yardSpawn : x };
  }

  private hasDistrict(id: number) {
    if (id !== this.districtId) {
      this.districtId = id;
      this.populated = createRng(hashSeed(`${this.worldSeed}:rail-district:${id}`))() < this.geometry.cityDensity / 100;
    }
    return this.populated;
  }

  inDistrict(x: number, z: number, margin = 0): boolean {
    if (!this.geometry.cityDensity || x < this.first - 182 - margin) return false;
    const id = this.nearestStationId(x), center = this.stationX(id);
    if (Math.abs(x - center) > 182 + margin || !this.hasDistrict(id)) return false;
    const side = z - this.centerZ(center) - this.extraWidth;
    return side >= 57 - margin && side <= 286 + margin;
  }

  // A vertex and its normal samples reuse the same three railway cross sections.
  private readonly terrainRows = new Map<number, ReturnType<MetroLine['terrainRow']>>();

  private terrainRow(x: number, main: number) {
    const inset = this.branchOffset(x), depot = this.depotOffset(x, this.trackCount - 1);
    const shoulder = main - Math.max(12, inset + this.geometry.bedWidth / 2 + 1);
    const district = this.nearestStationId(x), stationDistance = Math.abs(x - this.stationX(district));
    const datum = this.datum(x), follow = this.guide ? smooth((x - this.guide.start) / 250) : 0;
    const west = ROAD_EDGE + (main - 35 - ROAD_EDGE) * follow;
    const width = follow ? this.guide!.verge(x, west) : 0;
    const yardZ = !this.geometry.mainOnly && x <= this.turnout ? this.centerZ(x, 'yard') : main;
    const rail = this.localRailY(x, 'main', 0, this.plannedClimb(x));
    const bed = rail - this.bridgeLift(x) - .65, valley = this.valleyDrop(x);
    const crossing = x > this.airportClimbEnd && this.railCrossing(this.previousStationId(x));
    const overpass = crossing ? smooth(Math.min(x - crossing.start, crossing.end - x) / 120) : 0;
    const mountain = this.mountainAt(x);
    const cover = mountain ? smooth(Math.min(x - mountain.start, mountain.end - x) / 72) : 0;
    const terrace = x > this.underpass.end && this.isCoveredStation(district)
      ? smooth((this.geometry.tunnelLength / 2 - stationDistance) / 78) : 0;
    return { main, outer: main + this.trackSpan(x), inset, depot, shoulder, cover, terrace, district, stationDistance, datum, follow, west, width, yardZ, bed, valley, rail, overpass };
  }

  private westOfLine(x: number, z: number) {
    if (!this.guide || x <= this.airport.join) return false;
    if (this.sharedBridge && x <= this.sharedBridge.end + 260 + this.sharedBridge.exitRun) return false;
    // Crossings never use the extended depot or shared-bridge gaps.
    return z < this.guide.westBound(x) - this.geometry.curve - METRO_GAP_MAX * MAX_CROSSING_RATIO;
  }

  limitFill(x: number, z: number, height: number) {
    if (x < this.openStart || this.westOfLine(x, z + 70)) return height;
    const row = this.terrainRows.get(x), main = row?.main ?? this.centerZ(x);
    if (z < main - 70 || z > main + this.extraWidth + 280) return height;
    const inset = row?.inset ?? this.branchOffset(x);
    const outer = row ? row.outer + Math.max(inset, row.depot) : this.outerTrackZ(x, main, inset);
    const distance = Math.max(main - inset - z, z - outer);
    if (distance >= 15) return height;
    const ceiling = this.elevation + (row ? row.datum + row.rail : this.railY(x)) - .6;
    return height - Math.max(0, height - ceiling) * (1 - smooth((distance - 8) / 7));
  }

  terrainHeight(x: number, z: number, elevation: number, ground: number): number {
    if (x < this.openStart - TERRAIN_START_BLEND || this.westOfLine(x, z + 510)) return ground;
    const airport = x >= this.airport.start - 130 && x <= this.airport.join;
    let row = this.terrainRows.get(x);
    const main = row?.main ?? this.centerZ(x);
    if (z < main - 510 || z > (airport ? AIRPORT_RAIL_EDGE + 360 : main + 1100)) return ground;
    if (!row) {
      row = this.terrainRow(x, main);
      if (this.terrainRows.size >= 4) this.terrainRows.delete(this.terrainRows.keys().next().value!);
      this.terrainRows.set(x, row);
    }
    const { outer, inset, depot, shoulder, district, stationDistance, datum, follow, west, width, yardZ, bed, valley } = row;
    const level = elevation + datum, relief = Math.abs(ground - level);
    const town = stationDistance < 340 && this.hasDistrict(district)
      ? 168 * (1 - smooth((stationDistance - 175) / 165)) * (1 - follow * smooth((relief - 85) / 240)) : 0;
    const edge = outer + 12 + Math.max(inset, depot * 1.35, town);
    const blendWidth = 140 + Math.min(680 - 610 * follow, relief);
    const endBlend = 1 - smooth((this.openStart - x) / TERRAIN_START_BLEND);
    const span = Math.min(350, blendWidth);
    const verge = smooth(1 + (z - west) / (span + (width - span) * follow));
    const sideBlend = verge * (1 - smooth((z - edge) / blendWidth));
    // Keep the street terrace above the tunnel floor.
    const fill = row.terrace * smooth((z - outer - 13) / 11);
    const bench = level - valley + bed * (1 - fill) * smooth((z - west - 7) / Math.max(1, shoulder - west - 7));
    const yardWeight = !this.geometry.mainOnly && x <= this.turnout + 230
      ? (1 - smooth(Math.max(this.yardStart - x, x - this.turnout) / 230)) * (1 - smooth((Math.abs(z - yardZ) - 17) / blendWidth)) : 0;
    const weight = Math.max(endBlend * sideBlend, yardWeight * smooth((z - main + 23) / 18));
    let height = ground + (bench - ground) * weight;
    if (row.cover) {
      const outside = Math.max(main - z, z - outer);
      const shoulder = smooth((outside - 16) / 82);
      if (z > main) height += Math.min(ground - height, outside * 1.2) * shoulder * row.cover;
    }
    if (row.overpass) {
      // Preserve valleys and road tunnel cover while clearing the underside of the deck.
      const offset = Math.max(main - z, z - outer);
      const blend = row.overpass * (1 - smooth((offset - 40) / 85));
      const target = this.geometry.structure === 'viaduct' ? Math.min(ground, level + row.rail - 6)
        : Math.min(height, level + row.rail - .65);
      height += (target - height) * blend;
    }
    if (this.geometry.structure === 'underground' && yardWeight > 0) {
      const yardBed = elevation + this.railY(x, 'yard') - .65;
      const separate = smooth((yardZ - main - 6) / 19);
      const shoulder = 1 - smooth((Math.abs(z - yardZ) - 4) / 9);
      height += (yardBed - height) * yardWeight * separate * shoulder;
    }
    if (this.geometry.flyovers) {
      const crossing = this.flyoverBetween(this.previousStationId(x));
      if (crossing && Math.abs(x - crossing.x) < 25 && z >= this.centerZ(crossing.x) - 37 && z <= this.centerZ(crossing.x) + this.trackSpan(crossing.x) + 37) {
        const cut = 1 - smooth((Math.abs(x - crossing.x) - 6) / 19);
        height += (elevation + this.datum(x) + crossing.lowerY - .65 - height) * cut;
      }
    }
    if (x >= this.airport.tunnelStart && x <= this.airport.tunnelEnd && z > main) {
      const { south, inner, outer } = this.airportTunnelSection(x);
      const gap = Math.max(Math.min(z - south, inner - z), z - outer);
      // Keep one 4 m terrain cell diagonal clear of both tunnel walls.
      if (gap > 6) height += (ground - height) * smooth((gap - 6) / blendWidth);
    }
    if (x >= this.airport.start - 130 && x <= this.airport.join && z > main) {
      const left = this.centerZ(x, 'airport'), right = this.centerZ(x, 'airport', AIRPORT_PLATFORM_COUNT - 1);
      // At the steepest skew the trench wall spans 1.8 times its width and a grid cell projects another 10 m.
      const trench = smooth(1 + (8 + Math.min(x - this.airport.trenchStart, this.airport.tunnelStart - x)) / 64);
      const clearance = 1.8 * Math.max(this.geometry.tunnelMargin, this.geometry.bedWidth / 2 + .9) + 10;
      const shoulder = 12 + trench * (clearance - 12);
      const edge = Math.max(left - z - shoulder, z - right - shoulder);
      // Leave a 10 m shoulder on the main line until both track beds meet.
      const inner = Math.max(1, left - shoulder - (Math.max(outer, yardZ) + 10));
      const apron = Math.min(360, 120 + relief * .28, z < left ? inner : Infinity);
      if (edge < apron) {
        const strength = (1 - smooth(edge / apron)) * smooth((x - this.airport.start + 130) / 130);
        height += (elevation + this.railY(x, 'airport') - .65 - height) * strength;
      }
    }
    return this.stationForecourtGround(x, z, elevation, height);
  }

  private stationForecourtGround(x: number, z: number, elevation: number, ground: number): number {
    const id = this.nearestStationId(x), delta = Math.abs(x - this.stationX(id));
    if (delta >= 90) return ground;
    const station = this.stationAt(id);
    const across = z - this.centerZ(x);
    if (across < -24 && across > -100 && Math.abs(x - station.x - RAMP_X) < 44) {
      const { ramp, street } = this.hallPlan(station);
      const edge = Math.hypot(x - station.x - ramp.x, across + this.centerZ(station.x) - ramp.z) - ramp.outer;
      // Lower a full cell around the excavation so the retaining wall meets the hillside.
      ground -= Math.max(0, ground - elevation - street + .3) * (1 - smooth((edge - 6) / 20));
    }
    const width = this.stationTrackSpan(station.x);
    const plan = Math.abs(across) <= width + 32 ? this.hallPlan(station) : undefined;
    const uphill = plan && plan.lobby < plan.street;
    // Keep a full terrain cell beyond each bore wall clear of raised exit pads.
    if (this.inTunnel(x) || uphill && delta < 58) {
      const span = plan?.trackSpan ?? this.extraWidth;
      if (across >= -10.6 && across <= span + 10.6) {
        // Leave room beneath the lining for diagonal terrain facets rising toward the exits.
        const side = Math.max(-across, across - span);
        const recess = plan?.tunnel && side > 3 ? 1.4 * smooth((side - 3) / 3) * smooth((10.6 - side) / 2)
          * smooth((delta - 39) / 5) * smooth((90 - delta) / 8) : 0;
        return Math.min(ground, elevation + this.railY(x) - .65 - recess);
      }
      if (delta <= 44 && across >= -27 && across <= span + 27)
        return Math.min(ground, elevation + (uphill ? plan.level : this.hallY(x)) - .65);
      if (across > 0 && x >= this.airport.trenchStart - 6 && x <= this.underpass.end) {
        const { inner, outer } = this.airportTunnelSection(x);
        if (z >= inner - 6 && z <= outer + 6) return ground;
      }
    }
    if (delta >= 82) return ground;
    if (plan && (delta > 30 || across < -10)) {
      const center = this.centerZ(station.x);
      const near = Math.abs(across - (plan.exits[x < station.x ? 0 : 1].z - center));
      const back = plan.exits[x < station.x ? 2 : 3];
      const far = back ? Math.abs(across - (back.z - center)) : Infinity;
      // Back the outside landing with a full 4 m terrain cell beyond its edge.
      const apron = smooth((delta - 48) / 10);
      // Clear one diagonal terrain cell past the outer edge, without widening the fill on low ground.
      const cutSlope = ground > elevation + plan.street && (plan.tunnel || plan.lobby > plan.street || delta >= 58);
      const width = cutSlope ? 8.5 : 3.8 + (plan.tunnel ? 3.8 : 2.2) * apron;
      const reach = Math.min(near - width, Math.abs(across - (plan.path - center)) - 2.1,
        Math.max(far - width, (cutSlope ? 35 : 39) - delta));
      if (reach < 6) {
        // Rise from below the waiting hall to meet the street beyond the last tread.
        const cut = uphill ? (plan.street - plan.level + .65) * smooth((58 - delta) / 14) : 0;
        const target = elevation + plan.street - cut;
        const clearance = 5.6 - 1.6 * smooth((delta - 54) / 14);
        const outside = Math.max(-across, across - plan.trackSpan);
        // Keep the 4 m terrain cells touching exposed trains below rail level.
        const margin = cutSlope && plan.trackSpan > this.extraWidth ? 4 : 6;
        const wall = plan.tunnel ? cutSlope ? 0 : 1 - (outside - 10.6) / clearance : 1 - (outside - margin) / 1.4;
        ground += (target - ground) * (1 - smooth(Math.max(wall, reach / 6, (delta - 72) / 10)));
      }
    }
    if (delta >= 16) return ground;
    const court = this.stationForecourt(station);
    const reach = Math.max(delta - 7, court.startZ - z, z - station.roadEnd);
    const deck = court.startY + (court.endY - court.startY) * Math.max(0, Math.min(1, (z - court.startZ) / (court.endZ - court.startZ)));
    let height = ground + (elevation + Math.min(this.datum(x), deck - .3) - ground) * (1 - smooth(reach / 9));
    if (delta < 5 && z > station.roadEnd) {
      const access = this.stationAccess(station);
      if (z <= access.endZ + 1) height -= Math.max(0, height - elevation - access.startY + .12)
        * (1 - smooth((delta - access.halfWidth) / 2)) * (1 - smooth(z - access.endZ));
    }
    return height;
  }

  yardSurface(x: number): number { return this.railY(x, 'yard') - .16; }

  roadSurface(x: number, z: number): number | undefined {
    if (!this.geometry.mainOnly && x >= this.yardStart + 10 && x <= this.yardEnd + 24) {
      const offset = this.centerZ(x, 'yard') - z;
      if (offset >= 5 && offset <= 18) return this.yardSurface(x);
    }
    if (x >= this.airport.platformStart && x <= this.airport.platformEnd + 14
      && z >= this.centerZ(this.airport.platformEnd, 'airport') - 8
      && z <= this.centerZ(this.airport.platformEnd, 'airport', AIRPORT_PLATFORM_COUNT - 1) + 4) return .35;
    const station = this.nearestStation(x);
    if (Math.abs(station.x - x) > 6 || z > station.roadEnd) return;
    const court = this.stationForecourt(station);
    if (z >= court.startZ) return court.startY + (court.endY - court.startY) * (z - court.startZ) / (court.endZ - court.startZ);
  }

  airportTunnelSection(x: number) {
    const main = this.centerZ(x), { tunnelMargin, tracks, bedWidth } = this.geometry;
    const margin = Math.max(tunnelMargin, bedWidth / 2 + .9);
    const id = this.nearestStationId(x), station = Math.abs(x - this.stationX(id));
    const width = margin + (PLATFORM_OFFSET + PLATFORM_WIDTH / 2 + 1.8 - margin) * (1 - smooth((station - 331) / 48));
    const north = main - width, south = main + (tracks > 1 ? this.trackSpan(x) : 0) + (tracks > 1 && !this.outerThrough.has(id) ? width : margin);
    const wall = margin * Math.hypot(1, this.centerZ(x + .5, 'airport') - this.centerZ(x - .5, 'airport'));
    const inner = Math.max(south, this.centerZ(x, 'airport', 0) - wall);
    const outer = Math.max(south, this.centerZ(x, 'airport', AIRPORT_PLATFORM_COUNT - 1) + wall);
    const deck = this.geometry.stationExits > 2 && station < 86 && inner < main + this.extraWidth + 44
      ? south + (main + this.extraWidth + 30 - south) * (1 - smooth((station - 70) / 16)) : south;
    return { north, south, inner, outer, deck };
  }

  get linkRadius(): number { return Math.min(4.17, Math.max(this.geometry.tunnelMargin, this.geometry.bedWidth / 2 + .75)); }

  stationBore(station: MetroStation, x: number, trainLength: number): BoreSection {
    const { tunnelMargin, bedWidth } = this.geometry;
    const run = Math.max(52, this.platformLength(station, trainLength) / 2 + 5);
    const taper = smooth((Math.abs(x - station.x) - run) / 46);
    const clearance = Math.max(tunnelMargin, bedWidth / 2 + .98);
    const margin = clearance + (8.15 - clearance) * (1 - taper);
    const north = this.centerZ(x) - margin;
    const south = this.centerZ(x, 'main', Math.max(1, this.trackCount - 1)) + margin;
    const ceiling = this.datum(x) + TUNNEL_CEILING - this.hallDepth;
    const headroom = ceiling - this.railY(x);
    const crown = ceiling - taper * Math.max(0, headroom - 5.65);
    const arch = taper * Math.min(2.12, Math.max(0, headroom - 3.38));
    return { north, south, margin, crown, arch };
  }

  mountainBore(x: number): BoreSection {
    if (this.hallDepth) {
      const station = this.nearestStation(x), section = this.stationBore(station, x, 0);
      const blend = smooth((Math.abs(x - station.x) - this.geometry.tunnelLength / 2) / 46);
      section.crown += blend * Math.max(0, this.railY(x) + 5.65 - section.crown);
      return section;
    }
    const margin = Math.max(this.geometry.tunnelMargin, this.geometry.bedWidth / 2 + 1.1);
    const north = this.centerZ(x) - margin;
    return { north, south: this.centerZ(x, 'main', this.trackCount - 1) + margin,
      margin, crown: this.railY(x) + 5.95, arch: 2.1 };
  }

  railBore(x: number, trainLength = 0): BoreSection | undefined {
    if (x < this.openStart || x >= this.underpass.start && x <= this.underpass.end) return;
    if (this.mountainAt(x)) return this.mountainBore(x);
    const id = this.nearestStationId(x);
    if (!this.isCoveredStation(id) || Math.abs(x - this.stationX(id)) > this.geometry.tunnelLength / 2) return;
    return this.stationBore(this.stationAt(id), x, trainLength);
  }

  boreCeiling(x: number, z: number, trainLength = 0): number | undefined {
    if (x >= this.underpass.start && x <= this.underpass.end)
      return this.roofSurface(x, z) === undefined ? undefined : TUNNEL_CEILING - this.hallDepth;
    const bore = this.railBore(x, trainLength);
    if (bore && z >= bore.north && z <= bore.south && !this.inRampOpening(x, z)) return vaultHeight(bore, z);
  }

  tunnelRoofY(x: number) {
    const roof = TUNNEL_ROOF + this.datum(x);
    const id = this.nearestStationId(x), stop = this.stationX(id), distance = Math.abs(x - stop);
    if (this.hallDepth && distance <= 68.05) return this.stationEntranceY(stop) - .26;
    if (distance > 68 && distance < 104 && stop > this.underpass.end && this.hasDistrict(id)) {
      const cover = Math.min(roof, this.stationEntranceY(stop) - 1.6);
      return cover + (roof - cover) * smooth((distance - 81) / 23);
    }
    return roof;
  }

  roofSurface(x: number, z: number, trainLength = 0): number | undefined {
    if (x >= this.underpass.start && x <= this.underpass.end) {
      const { north, south, inner, outer, deck } = this.airportTunnelSection(x);
      const branch = x >= this.airport.tunnelStart && z >= inner && z <= outer;
      if (z > south && z <= deck) {
        const id = this.nearestStationId(x), at = this.stationX(id), dx = x - at;
        const exit = Math.abs(dx) >= 39 && Math.abs(dx) <= 68.05 && this.hallPlan(this.stationAt(id)).exits[dx < 0 ? 2 : 3];
        if (exit && (!branch || Math.abs(z - this.centerZ(x) + this.centerZ(at) - exit.z) <= 3)) return .3 - this.hallDepth;
        if (!branch) return .3;
      }
      if ((z >= north && z <= south || branch) && !this.inRampOpening(x, z)) return this.tunnelRoofY(x);
      return;
    }
    const bore = this.railBore(x, trainLength);
    if (bore && z >= bore.north - .55 && z <= bore.south + .55 && !this.inRampOpening(x, z))
      return !this.hallDepth && this.mountainAt(x) ? bore.crown + .65 : this.tunnelRoofY(x);
  }

  isHub(station: MetroStation): boolean {
    return this.geometry.hubInterval > 0 && station.id % this.geometry.hubInterval === 0 && !this.inTunnel(station.x);
  }

  platformWidth(station: MetroStation, lane = 0): number {
    return this.isHub(station) && (lane === 0 || lane === this.trackCount - 1 && this.platformSide(lane, station.id) < 0) ? 8.4 : PLATFORM_WIDTH;
  }

  platformLength(_station: MetroStation, trainLength: number): number {
    return this.layout.platformReserve ?? stationPlatformLength(trainLength || this.bayLength, this.geometry.platformLength);
  }

  platform(station: MetroStation, lane = 0, x = station.x) {
    const offset = PLATFORM_OFFSET + (this.platformWidth(station, lane) - PLATFORM_WIDTH) / 2;
    return { y: this.railY(station.x) + PLATFORM_HEIGHT,
      z: this.centerZ(x, 'main', lane) - this.platformSide(lane, station.id) * offset };
  }

  inRampOpening(x: number, z: number): boolean {
    const id = this.nearestStationId(x), dx = x - this.stationX(id);
    if (Math.abs(dx) >= 33 || !this.inTunnel(x)) return false;
    const station = this.stationAt(id), across = z - this.centerZ(x) + this.centerZ(station.x);
    return this.hallPlan(station).holes.some(h => dx > h.start && dx < h.end && Math.abs(across - h.z) < h.halfWidth);
  }

  rampHeight(x: number, { start, end, highY, lowY } = this.rampAt(x) ?? this.ramp): number {
    return lowY + (highY - lowY) * (x - start) / (end - start);
  }

  stationAccess(station: MetroStation) {
    const { left, street } = this.hallPlan(station);
    return { startZ: station.roadEnd, endZ: left, halfWidth: ENTRANCE_HALF_WIDTH, startY: street, endY: street };
  }

  stationForecourt(station: MetroStation) {
    const endZ = station.roadEnd, endY = this.stationEntranceY(station.x);
    const startZ = this.guide && station.x > this.guide.start ? this.centerZ(station.x) - 35 : ROAD_EDGE;
    return { startZ, endZ, startY: endY, endY };
  }

  platformStationAt(x: number, trainLength: number, margin = 0) {
    const id = this.nearestStationId(x), distance = Math.abs(x - this.stationX(id));
    if (distance > 325 + margin + 1e-6) return;
    const station = this.stationAt(id);
    if (distance <= this.platformLength(station, trainLength) / 2 + margin + 1e-6) return station;
  }

  pedestrianSurface(x: number, z: number, trainLength: number, ceiling: number): number | undefined {
    let highest = -Infinity;
    const offer = (y: number) => { if (y <= ceiling && y > highest) highest = y; };
    const deck = this.deckSurface(x, z);
    if (deck) offer(deck.y);
    const station = this.platformStationAt(x, trainLength);
    if (station) {
      for (const lane of this.platformLanesAt(station.id)) {
        const halfWidth = this.platformWidth(station, lane) / 2;
        const platform = this.platform(station, lane, x);
        if (Math.abs(z - platform.z) <= halfWidth) offer(platform.y);
      }
      if (Math.abs(x - station.x) <= ENTRANCE_HALF_WIDTH) {
        const access = this.stationAccess(station);
        if (z >= access.startZ && z <= access.endZ) offer(access.startY);
      }
    }
    return highest === -Infinity ? undefined : highest;
  }

  clearsVegetation(x: number, z: number): boolean {
    if (this.link.nearby(x, z, 14)) return true;
    const main = this.centerZ(x), inset = this.branchOffset(x);
    if (x >= this.openStart - 8 && z > main - 20 - inset && z < this.outerTrackZ(x, main, inset) + 20) return true;
    if (x >= this.airport.start - 8 && x <= this.airport.join && z >= this.centerZ(x, 'airport') - 13
      && z <= this.centerZ(x, 'airport', AIRPORT_PLATFORM_COUNT - 1) + 13) return true;
    if (!this.geometry.mainOnly && x >= this.yardStart - 12 && x <= this.turnout && Math.abs(z - this.centerZ(x, 'yard')) < 29) return true;
    const id = this.nearestStationId(x), distance = Math.abs(x - this.stationX(id));
    if (distance <= 100 && z >= main - 29 && z <= main + this.stationTrackSpan(this.stationX(id)) + 26) return true;
    if (distance <= 84 && z >= main - 43 && z <= main - 20) return true;
    if (distance <= RAMP_EXTENT + 3 && z < main - 43 && z > main - 90) {
      const ramp = this.hallPlan(this.stationAt(id)).ramp;
      if (Math.hypot(x - this.stationX(id) - ramp.x, z - main + this.centerZ(this.stationX(id)) - ramp.z) < ramp.outer + 3) return true;
    }
    if (distance >= 55 && distance <= 85 && this.hasDistrict(id)) {
      const edge = this.centerZ(this.stationX(id)) + this.extraWidth;
      if (z >= edge + 12 && z <= edge + 74) return true;
    }
    return distance <= 12 && z <= main && z >= this.stationForecourt(this.stationAt(id)).startZ - 5;
  }

  overlapsTracks(x: number, z: number, halfLength: number, halfWidth: number, margin = 12, deckY?: number): boolean {
    const width = halfWidth + margin;
    const link = this.link.nearby(x, z, Math.hypot(halfLength, halfWidth) + margin);
    if (link && (deckY === undefined || Math.abs(link.y + this.elevation - deckY) < 10)) return true;
    const start = Math.max(this.openStart, x - halfLength - margin), end = x + halfLength + margin;
    if (start > end) return false;
    const steps = Math.max(1, Math.ceil((end - start) / 12));
    for (let i = 0; i <= steps; i++) {
      const at = start + i * (end - start) / steps, main = this.centerZ(at), inset = this.branchOffset(at);
      if (z + width >= main - inset && z - width <= this.outerTrackZ(at, main, inset)
        && (deckY === undefined || Math.abs(this.railY(at) + this.elevation - deckY) < 10)) return true;
      if (!this.geometry.mainOnly && at >= this.yardStart && at <= this.turnout && Math.abs(z - this.centerZ(at, 'yard')) <= width + 15
        && (deckY === undefined || Math.abs(this.railY(at, 'yard') + this.elevation - deckY) < 10)) return true;
      if (at >= this.airport.start && at <= this.airport.join && z + width >= this.centerZ(at, 'airport')
        && z - width <= this.centerZ(at, 'airport', AIRPORT_PLATFORM_COUNT - 1)
        && (deckY === undefined || Math.abs(this.railY(at, 'airport') + this.elevation - deckY) < 10)) return true;
    }
    return false;
  }

  outerTrackZ(x: number, main = this.centerZ(x), siding = this.branchOffset(x)): number {
    return main + this.trackSpan(x) + Math.max(siding, this.depotOffset(x, this.trackCount - 1));
  }

  hasMeadowVerge(x: number, z: number): boolean {
    if (x < this.openStart) return false;
    const distance = z - this.outerTrackZ(x);
    return distance >= 22 && distance <= 55 && !this.inTunnel(x);
  }
}

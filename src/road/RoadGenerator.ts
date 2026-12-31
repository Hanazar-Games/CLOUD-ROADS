import { HeightFunction } from '../terrain/HeightFunction';
import type { MetroLine } from '../metro/MetroLine';
import { Noise } from '../terrain/Noise';
import { hashSeed } from '../world/WorldSeed';
import { ROAD_START, RoadSegment, type MountainPlan, type RoadControlPoint } from './RoadSegment';
import { absoluteElevation, DEFAULT_OPTIONS, supportsRoadValley, type WorldOptions } from '../world/WorldOptions';
import type { MountainGuide } from '../terrain/MountainRanges';
import { serviceTarget } from '../service/ServiceSchedule';
import { StructurePlanner } from './StructurePlanner';
import { crossroadsEnabled, junctionApproach, junctionInterval, junctionLead, junctionsEnabled, junctionTarget, junctionTail } from './JunctionSchedule';
import { landmarkTarget, planLandmark } from './LandmarkBridge';
import { roadFrame } from './RoadFrame';
import { roadProfile } from './RoadProfile';
import { TURN_Z, type MainRoadCourse } from './MainRoadCourse';

export interface RoadTerrain {
  sample(x: number, z: number): number;
  railDeckWidth?(x: number, z: number): number;
  route?(z: number): MountainGuide | undefined;
  course?: MainRoadCourse;
  metroLine?: MetroLine;
}
const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

export class RoadGenerator {
  readonly start: RoadControlPoint;
  readonly course?: MainRoadCourse;
  private readonly noise: Noise;
  readonly terrain: RoadTerrain;
  private readonly structures: StructurePlanner;
  private readonly main: boolean;
  private readonly halfWidth: number;
  private readonly earlyBridge: boolean;
  private opening?: RoadControlPoint;

  constructor(private readonly seed: string, terrain: RoadTerrain | undefined = undefined, private readonly options: Readonly<WorldOptions> = DEFAULT_OPTIONS, origin?: RoadControlPoint) {
    // Rail earthworks are derived from the main road, never the reverse.
    this.terrain = !origin && terrain instanceof HeightFunction ? terrain.roadTerrain
      : terrain ?? new HeightFunction(seed, options.terrain, options.roadType, options).roadTerrain;
    this.main = !origin && !!(this.terrain.route || this.terrain.course);
    if (this.main) this.course = this.terrain.course;
    this.earlyBridge = this.main && !this.course && options.landmarkBridges && options.maxGrade >= .02
      && options.elevationMode === 'natural' && (!junctionsEnabled(options)
        || options.landmarkFirst + options.landmarkLength + 850 < junctionInterval(options) - junctionLead(options));
    this.noise = new Noise(hashSeed(`${seed}:road`));
    this.structures = new StructurePlanner(this.terrain, options);
    this.halfWidth = roadProfile(options).outerHalfWidth;
    this.start = origin ?? { position: { ...ROAD_START, y: this.terrain.sample(ROAD_START.x, ROAD_START.z) + 1 },
      heading: 0, grade: 0, distance: 0, width: options.roadWidth, bank: 0, nextMountain: 600 };
    if (!origin && absoluteElevation(options)) this.start.position.y = this.initialAscent() ? options.altitudeMin : options.altitudeMax;
  }

  get firstBridge() {
    if (!this.earlyBridge) return;
    if (!this.opening) {
      let p = this.start;
      while (p.distance < this.options.landmarkFirst + 200) {
        const segment = this.next(p);
        if (segment.start.structure?.landmark) { this.opening = segment.start; break; }
        p = segment.end;
      }
    }
    return this.opening;
  }

  private bridgeApproach(start: RoadControlPoint, remaining: number) {
    const steps = Math.round(remaining / 96);
    const target = this.start.position.y + 13.38;
    const delta = this.structures.gradeStep;
    // Reserve the taper to level grade. A highway may need several segments to flatten out.
    const rise = (target - start.position.y) / 96 - start.grade / 2;
    let budget = Math.abs(rise), count = Math.max(1, steps - 7);
    for (let i = 1; count > 1 && budget > count * i * delta; i++, count--) budget -= i * delta;
    const grade = Math.sign(rise) * budget / count;
    const aim = clamp((ROAD_START.x - start.position.x) / 1000, .35);
    const bend = supportsRoadValley(this.options.terrain) ? this.noise.sample(start.distance / 1500, 39) : 0;
    const curve = this.options.routeStyle && steps > 9
      ? aim + .18 * this.noise.sample(start.distance / 850 + bend, 17) + .32 * bend : 0;
    const heading = this.limitHeading(start, start.heading + clamp(curve - start.heading, this.options.roadType === 'highway' ? .05 : .19));
    const goal = steps <= 2 ? 0 : clamp(grade, Math.min(this.options.maxGrade, (steps - 2) * delta));
    return new RoadSegment({ ...start, mountain: undefined }, heading, start.grade + clamp(goal - start.grade, delta));
  }

  next(start: RoadControlPoint): RoadSegment {
    if (this.earlyBridge && start.nextLandmark === undefined) {
      const remaining = this.options.landmarkFirst - start.distance;
      if (remaining < 48 && start.grade === 0 && start.heading === 0) {
        const end = start.distance + this.options.landmarkLength;
        start = { ...start, structure: { kind: 'bridge', landmark: true, start: start.distance, end,
          finish: end + 672, heading: 0, grade: 0, approach: [] }, nextLandmark: landmarkTarget(this.seed, end, this.options) };
      } else if (remaining < 3600 && remaining > -192) return this.bridgeApproach(start, remaining);
      else if (remaining > 0) start = { ...start, nextStructure: this.options.landmarkFirst };
    }
    if (absoluteElevation(this.options)) start = this.elevationTarget(start);
    if (this.course && !start.eastbound && start.position.z <= TURN_Z && (!start.structure || start.distance >= start.structure.finish)) {
      const heading = this.limitHeading(start, start.heading + clamp(Math.PI / 2 - start.heading, .2));
      const turn = new RoadSegment({ ...start, mountain: undefined, junction: undefined }, heading,
        this.nextGrade(start, this.desiredGrade(start, heading)));
      turn.end.eastbound = heading === Math.PI / 2;
      return turn;
    }
    if (start.structure?.landmark && start.distance >= start.structure.finish - 1e-6)
      start = { ...start, structure: undefined, structureStep: undefined };
    const enabled = junctionsEnabled(this.options);
    const junction = enabled && junctionApproach(start.distance, this.options);
    const axis = start.eastbound ? Math.PI / 2 : 0;
    const lead = junctionLead(this.options), interval = junctionInterval(this.options);
    const toStraight = Math.ceil((start.distance + lead) / interval) * interval - lead - start.distance;
    if (this.options.landmarkBridges && !start.structure && (!this.main || !junction && Math.abs(start.heading - axis) < .15)
      && start.distance >= (start.nextLandmark ?? landmarkTarget(this.seed, 0, this.options))) {
      if (this.main && start.heading !== axis) {
        return new RoadSegment({ ...start, mountain: undefined }, this.limitHeading(start, axis), this.nextGrade(start, 0));
      }
      let structure = planLandmark(start, this.terrain, this.options);
      if (this.main && structure && enabled && this.options.roadType === 'highway'
        && structure.finish > start.distance + toStraight - 350) structure = undefined;
      start = { ...start, structure, structureStep: 0,
        nextLandmark: structure ? landmarkTarget(this.seed, structure.end, this.options) : start.distance + 960 };
    }
    if (start.structure?.landmark) {
      const plan = start.structure, step = start.structureStep ?? 0, approaching = step < plan.approach!.length;
      const grade = approaching ? plan.approach![step] : 0;
      const remaining = start.distance < plan.end - 1e-6 ? plan.end - start.distance : plan.finish - start.distance;
      const segment = new RoadSegment({ ...start, mountain: undefined, junction: undefined }, plan.heading, grade,
        approaching ? 96 : remaining / Math.max(1, Math.floor(remaining / 96 + 1e-8)));
      segment.end.structureStep = approaching ? step + 1 : step;
      segment.end.nextMountain = segment.end.nextStructure = plan.finish + 192;
      return segment;
    }
    const radius = this.turnRadius;
    const prepareJunction = this.course && start.eastbound && this.options.elevationMode === 'natural'
      && toStraight < Math.min(1800, interval / 5);
    if (this.main && enabled && !junction && !start.structure
      && (prepareJunction || toStraight < 1.5 * radius * Math.abs(start.heading - axis) + 350)) {
      const { x, y, z } = start.position;
      const crossing = start.eastbound && crossroadsEnabled(this.options) ? this.course : undefined;
      const ahead = Math.max(1000, toStraight + lead + junctionTail(this.options));
      const aim = crossing ? axis + clamp(Math.atan2(crossing.aim(x, ahead) - z, ahead), .42) : axis;
      const heading = this.limitHeading(start, start.heading + clamp(aim - start.heading, .30));
      let grade = 0;
      if (prepareJunction) {
        const ground = (along: number) => this.terrain.sample(x + (toStraight + along) * Math.sin(aim), z - (toStraight + along) * Math.cos(aim));
        if (crossing) grade = (ground(lead) + 1 - y) / Math.max(250, toStraight);
        else {
          const entry = ground(0);
          let deck = entry;
          for (let d = 400; d <= lead + junctionTail(this.options); d += 400) deck = Math.max(deck, ground(d));
          grade = (Math.min(deck, entry + this.options.bridgeHeight) + 2 - y) / Math.max(700, toStraight);
        }
      }
      const step = this.structures.gradeStep;
      return new RoadSegment({ ...start, mountain: undefined, junction: undefined }, heading,
        clamp(start.grade + clamp(grade - start.grade, step), this.options.maxGrade));
    }
    start = { ...start, junction: junction || undefined };
    if (junction) {
      const grade = start.grade - clamp(start.grade, this.structures.gradeStep);
      const segment = new RoadSegment({ ...start, mountain: undefined, structure: undefined }, start.heading, grade);
      segment.end.nextMountain = junctionTarget(start.distance, this.options) + junctionTail(this.options);
      segment.end.nextStructure = segment.end.nextMountain;
      return segment;
    }
    let structure = start.structure;
    if (structure && start.distance >= structure.finish) structure = undefined;
    const clear = !this.course ? !this.main || Math.abs(start.heading) < .36 : (start.eastbound ? Math.abs(start.heading - Math.PI / 2) < .18 : start.position.z > TURN_Z + 1200);
    if (clear && !structure && start.distance >= (start.nextStructure ?? 0) && !this.serviceApproach(start.distance)) {
      structure = this.structures.plan(start);
      if (structure && absoluteElevation(this.options)) {
        const travel = structure.finish - start.distance + 192;
        const a = start.position.y + Math.min(start.grade, structure.grade) * travel;
        const b = start.position.y + Math.max(start.grade, structure.grade) * travel;
        if (a < this.options.altitudeMin + 2 || b > this.options.altitudeMax - 2) structure = undefined;
      }
      if (structure) {
        const service = serviceTarget(this.seed, Math.max(1, Math.round((start.distance + structure.finish) / 30000)), this.options);
        if (structure.finish > service - 1000 && start.distance < service + 800) structure = undefined;
        const junction = junctionTarget(start.distance, this.options);
        if (structure && junctionsEnabled(this.options) && structure.finish > junction - junctionLead(this.options) && start.distance < junction + junctionTail(this.options)) structure = undefined;
      }
      start = { ...start, nextStructure: start.distance + 192 };
    }
    start = { ...start, structure };
    if (structure) {
      const grade = Math.abs(structure.grade - start.grade) <= this.structures.gradeStep ? structure.grade
        : start.grade + Math.sign(structure.grade - start.grade) * this.structures.gradeStep;
      const segment = new RoadSegment({ ...start, mountain: undefined }, structure.heading, clamp(grade, this.gradeLimit(start)));
      segment.end.nextMountain = structure.finish + 192;
      segment.end.nextStructure = structure.finish + 192;
      return segment;
    }
    if (this.options.elevationMode === 'cycles' && this.options.maxGrade > 0) {
      let climb = start.climb ?? { cycle: 0, base: start.position.y, target: start.position.y + this.climbGain(0), ascending: true };
      if ((climb.ascending ? 1 : -1) * (start.position.y - climb.target) >= 0) {
        const cycle = climb.cycle + (climb.ascending ? 0 : 1), ascending = !climb.ascending;
        climb = { cycle, ascending, base: start.position.y, target: start.position.y + (ascending ? 1 : -1) * this.climbGain(cycle) };
      }
      start = { ...start, climb };
    }
    return this.plan(start);
  }

  private climbGain(cycle: number): number {
    return this.options.climbMin + hashSeed(`${this.seed}:climb:${cycle}`) / 4294967296 * (this.options.climbMax - this.options.climbMin);
  }

  private initialAscent(): boolean {
    return this.options.elevationDirection === 'random' ? hashSeed(`${this.seed}:altitude-start`) % 2 === 0 : this.options.elevationDirection === 'up';
  }

  private elevationTarget(start: RoadControlPoint): RoadControlPoint {
    let cycle = start.climb?.cycle ?? 0, ascending = start.climb?.ascending ?? this.initialAscent();
    if (start.climb && (ascending ? 1 : -1) * (start.climb.target - start.position.y) > 1) return start;
    if (start.climb) { cycle++; ascending = !ascending; }
    const { altitudeMin: low, altitudeMax: high } = this.options;
    const variation = this.options.elevationMode === 'random' ? hashSeed(`${this.seed}:altitude:${cycle}`) / 4294967296 * (high - low) * 0.35 : 0;
    return { ...start, climb: { cycle, ascending, base: start.position.y, target: ascending ? high - variation : low + variation } };
  }

  serviceApproach(distance: number): boolean {
    const target = serviceTarget(this.seed, Math.max(1, Math.round(distance / 15000)), this.options);
    return distance >= target - 1000 && distance < target + 800;
  }

  private plan(start: RoadControlPoint): RoadSegment {
    const east = start.eastbound ? this.course : undefined;
    const axis = east ? Math.PI / 2 : this.start.heading;
    if (this.options.routeStyle >= 2 || this.options.maxGrade > 0.06) {
      const target = serviceTarget(this.seed, Math.max(1, Math.round(start.distance / 15000)), this.options);
      if (this.serviceApproach(start.distance)) {
        const heading = this.limitHeading(start, this.options.routeStyle === 0 ? axis : start.heading + clamp(axis - start.heading, Math.PI / 10));
        const blend = Math.max(0, Math.min(1, (Math.abs(start.distance - target) - 160) / 640));
        const grade = this.nextGrade(start, clamp(this.desiredGrade(start, heading), 0.02 + Math.max(0, this.options.maxGrade - 0.02) * blend));
        const segment = new RoadSegment(start, heading, grade);
        segment.end.mountain = undefined; segment.end.nextMountain = target + 800;
        return segment;
      }
    }
    if (this.options.routeStyle === 0) return this.highwaySegment(start, true);
    const guide = axis === 0 ? this.terrain.route?.(start.position.z - 900) : undefined;
    const { x, z } = start.position;
    const offset = east ? east.aim(x, 950) - z : 0;
    const radius = this.turnRadius;
    const drift = 1.5 * radius * (1 - Math.cos(start.heading - axis)) * Math.sign(start.heading - axis);
    const margin = this.options.terrain === 'alpine' && this.options.roadType !== 'highway' ? 650 : 1100;
    if (east && (x < 8600 || Math.abs(offset - drift) > margin || z + drift > -1800)
      || this.main && !east && !(this.options.roadType === 'highway' && this.options.routeStyle === 1) && Math.abs(x + drift - ROAD_START.x) > (this.course ? 1050 : 750)) {
      const desired = east ? offset : ROAD_START.x - x;
      const heading = this.limitHeading(start, start.heading + clamp(axis + clamp(Math.atan2(desired, 1250), .64) - start.heading, .24));
      return new RoadSegment({ ...start, mountain: undefined }, heading, this.nextGrade(start, this.desiredGrade(start, heading)));
    }
    let mountain = start.mountain;
    if (this.options.routeStyle >= 2 && !mountain && start.distance >= (this.options.routeStyle === 5 ? 0 : start.nextMountain)) {
      let side = guide ? guide.x > start.position.x ? 1 : -1 : this.noise.sample(start.distance / 1000, 41) < 0 ? -1 : 1;
      if (start.climb) {
        const costs = [-1, 1].map(direction => {
          const heading = start.heading + direction * Math.PI / 4;
          return Math.abs(this.terrain.sample(start.position.x + Math.sin(heading) * 500,
            start.position.z - Math.cos(heading) * 500) + 1 - start.climb!.target);
        });
        if (Math.abs(costs[0] - costs[1]) > 5) side = costs[0] < costs[1] ? -1 : 1;
      }
      if (east && Math.abs(offset) > 250) side = Math.sign(offset);
      mountain = { stage: 0, side };
    }
    if (mountain) return this.mountainSegment(start, mountain);
    if (this.options.roadType === 'highway') return this.highwaySegment(start);
    const desiredHeading = east ? axis + clamp(Math.atan2(offset, 950) + this.noise.sample(start.distance / 1300, 17) * .16, .85)
      : guide ? clamp(Math.atan2(guide.x - start.position.x, 900) + this.noise.sample(start.distance / 1300, 17) * 0.16, 0.85)
      : this.start.heading + this.noise.fractal(start.distance / 2400, 17, 2) * 1.1;
    let best: RoadSegment | undefined;
    let bestScore = Infinity;
    const gradeLimit = this.options.maxGrade;
    const desiredGrade = this.desiredGrade(start, start.heading);
    for (const turn of [-18, -12, -6, 0, 6, 12, 18]) {
      const heading = start.heading + turn * Math.PI / 180;
      if (Math.abs(heading - axis) > 1) continue;
      const grades = new Set([this.nextGrade(start, this.desiredGrade(start, heading)),
        ...(absoluteElevation(this.options) ? [] : [-1, -0.5, 0, 0.5, 1].map(grade => this.nextGrade(start, grade * gradeLimit)))]);
      const heights: number[] = [];
      for (const grade of grades) {
        const segment = new RoadSegment(start, heading, grade);
        let terrainCost = 0, cliffCost = 0;
        for (const [i, t] of [0.25, 0.5, 0.75, 1].entries()) {
          const point = segment.sample(t);
          const natural = heights[i] ??= this.terrain.sample(point.position.x, point.position.z);
          const gap = point.position.y - natural;
          terrainCost += Math.min(Math.abs(gap - 1), 1000) / 40;
          cliffCost += Math.max(0, gap - 100) / 1500;
        }
        const curvatureCost = (turn / 18) ** 2 * 0.25;
        const slopeCost = (grade / Math.max(gradeLimit, 0.01)) ** 2 * 0.025
          + ((grade - desiredGrade) / Math.max(gradeLimit, 0.01)) ** 2 * 0.12;
        const repetitionCost = (heading - desiredHeading) ** 2 * (east ? 1.5 : .8);
        const routeCost = guide ? Math.abs(segment.end.position.y - guide.height) / 150
          + Math.abs(segment.end.position.x - guide.x) / 1500 : 0;
        const climbCost = start.climb ? Math.min(1, Math.abs(this.terrain.sample(segment.end.position.x, segment.end.position.z) + 1 - start.climb.target) / this.climbGain(start.climb.cycle)) * 0.15 : 0;
        const score = terrainCost * (0.25 + this.options.terrainFollow * 1.5) + cliffCost + this.earthworkCost(segment)
          + curvatureCost + slopeCost + repetitionCost + routeCost * (1 + this.options.terrainFollow * 2) + climbCost;
        if (score < bestScore) { bestScore = score; best = segment; }
      }
    }
    if (!best) throw new Error('No valid road candidate');
    return best;
  }

  private gradeLimit(start: RoadControlPoint): number {
    const max = this.options.maxGrade;
    if (!this.earlyBridge || !start.nextLandmark) return max;
    const distance = start.distance - this.options.landmarkFirst - this.options.landmarkLength;
    return Math.min(max, .042 + Math.max(0, distance - 9100) * .00002);
  }

  private nextGrade(start: RoadControlPoint, target: number): number {
    const limit = this.gradeLimit(start);
    return limit === 0 ? 0 : clamp(start.grade + clamp(target - start.grade, Math.max(0.002, limit / 3)), limit);
  }

  private get turnRadius(): number {
    if (this.options.roadType !== 'highway') return 200;
    return this.main && !this.course && this.options.routeStyle === 1 ? Math.max(1200, this.options.highwayRadius) : this.options.highwayRadius;
  }

  private limitHeading(start: RoadControlPoint, heading: number, length = 96): number {
    // Smooth heading reaches its peak curvature halfway through each segment.
    return this.options.roadType === 'highway'
      ? start.heading + clamp(heading - start.heading, length / (1.5 * this.turnRadius)) : heading;
  }

  private desiredGrade(start: RoadControlPoint, heading: number, length = 96): number {
    if (absoluteElevation(this.options)) return clamp((start.climb!.target - start.position.y) / 1200, this.options.maxGrade);
    const curve = new RoadSegment(start, heading, start.grade, length);
    let numerator = 0, denominator = 0;
    // Fit terrain to the segment's integrated grade, then damp the correction.
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const point = curve.sample(t).position, response = length * (t ** 3 - t ** 4 / 2);
      numerator += response * (this.terrain.sample(point.x, point.z) + 1 - point.y);
      denominator += response * response;
    }
    let grade = start.grade + (0.15 + this.options.terrainFollow * 0.7) * numerator / denominator;
    if (this.course && start.eastbound && this.options.elevationMode === 'natural') {
      const guide = this.terrain.route?.(this.course.eastCoordinate(start.position.x));
      // Carry the valley grade over short ravines instead of diving into the next hillside.
      if (guide) grade = Math.max(grade, guide.grade + (guide.height - start.position.y) / 700);
      else if (this.options.roadType === 'highway' && grade < 0 && this.options.terrainFollow) {
        const { x, y, z } = start.position, ahead = 700;
        const crest = this.terrain.sample(x + ahead * Math.sin(heading), z - ahead * Math.cos(heading));
        grade = Math.max(grade, Math.min(0, (crest - y - 10) / ahead));
      }
    }
    return clamp(grade, this.options.maxGrade);
  }

  private earthworkCost(segment: RoadSegment): number {
    if (this.options.terrainFollow === 0) return 0;
    let cost = 0;
    for (const t of [0.5, 1]) {
      const sample = segment.sample(t), p = sample.position, { right } = roadFrame(sample);
      for (const side of [-1, 1]) {
        const offset = side * this.halfWidth;
        const gap = p.y + right.y * offset - this.terrain.sample(p.x + right.x * offset, p.z + right.z * offset);
        cost += (Math.max(0, gap - this.options.bridgeHeight) / 20 + Math.abs(gap - 1) / 100) / 2;
      }
    }
    return cost * this.options.terrainFollow;
  }

  private highwaySegment(start: RoadControlPoint, straight = false): RoadSegment {
    const { x, z } = start.position;
    const east = start.eastbound ? this.course : undefined;
    const guide = straight || east || this.start.heading !== 0 ? undefined : this.terrain.route?.(z - 700), behind = this.terrain.route?.(z + 700);
    const direction = guide && behind ? Math.atan2(guide.x - behind.x, 1400) : this.noise.fractal(start.distance / 12000, 17, 2) * 0.28;
    const desired = east ? Math.PI / 2 + clamp(Math.atan2(east.aim(x, 1800) - z, 1800), .42)
      : this.start.heading + clamp(guide ? direction * 0.6 + Math.atan2(guide.x - x, 1800) * 0.4
        : this.main ? direction + Math.atan2(ROAD_START.x - x, 2400) : direction, 0.35);
    const heading = this.limitHeading(start, straight ? this.start.heading : start.heading + clamp((desired - start.heading) * 0.16, Math.PI / 60));
    const limit = this.gradeLimit(start);
    const desiredGrade = this.desiredGrade(start, heading, 96 + this.options.terrainFollow * 384);
    const grade = absoluteElevation(this.options) ? this.nextGrade(start, desiredGrade)
      : limit === 0 ? 0 : clamp(start.grade + clamp(desiredGrade - start.grade, 0.002 * Math.max(1, limit / 0.03)), limit);
    return new RoadSegment(start, heading, grade);
  }

  private mountainSegment(start: RoadControlPoint, plan: MountainPlan): RoadSegment {
    const level = this.options.routeStyle;
    const angle = plan.side * (65 + (level - 2) * 3.3) * Math.PI / 180;
    const last = [0, 0, 3, 7, 15, Infinity][level], exiting = plan.stage > last;
    const axis = this.course && start.eastbound ? Math.PI / 2 : this.start.heading;
    const target = axis + (exiting ? 0 : angle * (Math.ceil(plan.stage / 2) % 2 ? -1 : 1));
    const hairpin = !exiting && plan.stage % 2 === 1;
    const variation = hashSeed(`${this.seed}:bend:${start.nextMountain}:${plan.stage}`) / 4294967296;
    const length = hairpin ? Math.round([0, 0, 272, 224, 192, 160][level] * (0.88 + variation * 0.24))
      : plan.stage === 0 || exiting ? 96 : [0, 0, 288, 192, 96, 96][level] * (1 + variation * 0.16);
    const heading = this.limitHeading(start, hairpin ? target : start.heading + clamp(target - start.heading, Math.PI / 10), length);
    let segment = new RoadSegment(start, heading, this.nextGrade(start, this.desiredGrade(start, heading, length)), length, hairpin ? 'hairpin' : 'traverse');
    if (this.options.terrainFollow > 0 && hairpin && !absoluteElevation(this.options)) {
      let score = this.earthworkCost(segment);
      for (const scale of [1.15, 1.3]) {
        const candidate = new RoadSegment(start, heading, this.nextGrade(start, this.desiredGrade(start, heading, length * scale)), length * scale, 'hairpin');
        const cost = this.earthworkCost(candidate) + (scale - 1) * 0.1;
        if (cost < score) { segment = candidate; score = cost; }
      }
    }
    const aligned = Math.abs(target - heading) < 1e-8;
    const stage = !aligned ? plan.stage : plan.stage + (level === 5 && hairpin ? 2 : 1);
    segment.end.mountain = exiting && aligned ? undefined : { ...plan, stage };
    if (!segment.end.mountain) segment.end.nextMountain = segment.end.distance + [0, 0, 2200, 1100, 260, 0][level]
      * (0.85 + (this.noise.sample(start.distance / 600, 83) + 1) * 0.15);
    return segment;
  }
}

import { roadProfile } from '../road/RoadProfile';
import { railLocal } from './RailFrame';
import { ROAD_START, type RoadVector } from '../road/RoadSegment';
import { createRng } from '../world/WorldSeed';
import type { WorldOptions } from '../world/WorldOptions';
import type { MetroLine } from './MetroLine';

export function railRoadAlignment(line: MetroLine, elevation: number, options: Readonly<WorldOptions>, connection?: RoadVector) {
  const { separation, sidingInterval, sidingOffset, bedWidth, roadOffset, radius } = line.geometry;
  const halfWidth = roadProfile(options).outerHalfWidth;
  const verge = Math.max(18 + separation, !line.geometry.mainOnly && sidingInterval ? sidingOffset + bedWidth / 2 + 4.2 : 0);
  const offset = Math.max(roadOffset, halfWidth + verge);
  const startX = connection ? railLocal(connection.x, connection.z).x : line.railStart;
  const startZ = line.centerZ(startX) - offset;
  const minRadius = options.roadType === 'highway' ? Math.max(radius, options.highwayRadius) : radius;
  const level = options.maxGrade === 0;
  const levelY = elevation + .3;
  const railRoadY = (x: number) => elevation + line.roadsideY(x);
  const approach = connection ? Math.max(320, Math.sqrt(6 * minRadius * line.geometry.roadVariation),
    options.maxGrade ? 1.875 * Math.abs(railRoadY(startX) - levelY) / options.maxGrade : 0) : 0;
  const settleX = startX + 24 + approach;
  const blendAt = (x: number) => {
    if (!connection || x >= settleX) return 1;
    const t = Math.max(0, (x - startX - 24) / approach);
    return t ** 3 * (10 + t * (-15 + 6 * t));
  };
  const variation = options.routeStyle === 0 ? 0 : line.geometry.roadVariation;
  // The road uses up to one quarter of the curvature budget to vary its separation.
  const span = Math.max(740, Math.sqrt(24 * minRadius * variation));
  const origin = ROAD_START.x + 1600;
  const knot = (index: number) => index === 0 ? 0
    : createRng(Math.imul(index, 0x6c8e9cf5) ^ (line.layout.spacingSeed ?? 1))() * variation;
  const extra = (x: number) => {
    if (!variation || x <= origin) return 0;
    const u = (x - origin) / span, index = Math.floor(u), t = u - index;
    const a = knot(index);
    return a + (knot(index + 1) - a) * t ** 3 * (10 + t * (-15 + 6 * t));
  };
  const lateralAt = (x: number, railZ = line.centerZ(x)) => {
    const target = railZ - offset - extra(x);
    return connection ? startZ + (target - startZ) * blendAt(x) : target;
  };
  const pointAt = (x: number): RoadVector => {
    const y = level ? levelY : levelY + (railRoadY(x) - levelY) * blendAt(x);
    return { x, y, z: lateralAt(x) };
  };
  return { offset, halfWidth, startX, settleX, level, lateralAt, pointAt };
}

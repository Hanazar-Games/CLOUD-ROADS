import { roadProfile } from '../road/RoadProfile';
import type { RoadVector } from '../road/RoadSegment';
import type { WorldOptions } from '../world/WorldOptions';
import type { MetroLine } from './MetroLine';

export function railRoadAlignment(line: MetroLine, elevation: number, options: Readonly<WorldOptions>, connection?: RoadVector) {
  const { separation, sidingInterval, sidingOffset, bedWidth, roadOffset, radius } = line.geometry;
  const halfWidth = roadProfile(options).outerHalfWidth;
  const verge = Math.max(18 + separation, sidingInterval ? sidingOffset + bedWidth / 2 + 4.2 : 0);
  const offset = Math.max(roadOffset, halfWidth + verge), startX = connection?.x ?? line.railStart;
  const minRadius = options.roadType === 'highway' ? Math.max(radius, options.highwayRadius) : radius;
  const level = options.maxGrade === 0;
  const levelY = connection ? connection.y + .025 : elevation + .3;
  const railRoadY = (x: number) => elevation + line.roadsideY(x);
  const approach = connection ? Math.max(320, Math.sqrt(6 * minRadius * Math.abs(line.centerZ(startX) - offset - connection.z)),
    options.maxGrade ? 1.875 * Math.abs(railRoadY(startX) - levelY) / options.maxGrade : 0) : 0;
  const settleX = startX + 24 + approach;
  const blendAt = (x: number) => {
    if (!connection || x >= settleX) return 1;
    const t = Math.max(0, (x - startX - 24) / approach);
    return t ** 3 * (10 + t * (-15 + 6 * t));
  };
  const lateralAt = (x: number, railZ = line.centerZ(x)) => {
    const target = railZ - offset;
    return connection ? connection.z + (target - connection.z) * blendAt(x) : target;
  };
  const pointAt = (x: number): RoadVector => {
    const y = level ? levelY : levelY + (railRoadY(x) - levelY) * blendAt(x);
    return { x, y, z: lateralAt(x) };
  };
  return { offset, halfWidth, startX, settleX, level, lateralAt, pointAt };
}

import { ROAD_START } from '../road/RoadSegment';

// Local +X is increasing railway mileage. The access road crosses inside the underpass.
export const RAIL_ORIGIN = { x: 1280, z: ROAD_START.z + 3584 };
export const RAIL_ROTATION = Math.PI / 2;

export function railLocal(x: number, z: number) {
  return { x: RAIL_ORIGIN.z - z, z: x - RAIL_ORIGIN.x };
}

export function railWorld(x: number, z: number) {
  return { x: RAIL_ORIGIN.x + z, z: RAIL_ORIGIN.z - x };
}

export function railPose(p: { x: number; y: number; z: number; heading: number }) {
  return { ...railWorld(p.x, p.z), y: p.y, heading: p.heading - RAIL_ROTATION };
}

export function railFootprint(minX: number, maxX: number, minZ: number, maxZ: number) {
  const a = railWorld(maxX, minZ), b = railWorld(minX, maxZ);
  return { minX: a.x, maxX: b.x, minZ: a.z, maxZ: b.z };
}

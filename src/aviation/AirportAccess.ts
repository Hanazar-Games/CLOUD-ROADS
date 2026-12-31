import { ROAD_START } from '../road/RoadSegment';
import { HUB_LAYOUT } from './airport-layout.js';

// Airport-local X. Both ramps reach the portal halfway down the grade.
export const AIRPORT_ACCESS = Object.freeze({
  start: ROAD_START.x - HUB_LAYOUT.worldX, verge: -4452, ramp: -4380, end: -610, z: -100, halfWidth: 10,
  west: -4352, east: -960, portal: 192, descent: 416, clearance: 7.5,
});

export function airportAccessHeight(x: number): number {
  const { start, verge, ramp, west, east, descent } = AIRPORT_ACCESS;
  if (x < verge) return 1 - .03 * (x - start) / (verge - start);
  if (x < ramp) return .3 + .67 * (ramp - x) / (ramp - verge);
  // Pass below the B3 track bed with eased transitions at both ends of the grade.
  const t = Math.max(0, Math.min(1, Math.min(x - west, east - x) / descent));
  const k = Math.min(t, 1 - t), rise = (k < .1 ? 5 * k * k : k - .05) / .9;
  return .3 - 35 * (t < .5 ? rise : 1 - rise);
}

export function overAirportAccess(x: number, z: number, margin = 0): boolean {
  const { west, east, halfWidth } = AIRPORT_ACCESS;
  return Math.abs(z - ROAD_START.z) <= halfWidth + margin && x >= HUB_LAYOUT.worldX + west - margin && x <= HUB_LAYOUT.worldX + east + margin;
}

export function airportUnderpass(x: number, z: number, elevation: number) {
  if (!overAirportAccess(x, z)) return;
  const { west, east, portal, clearance } = AIRPORT_ACCESS;
  x -= HUB_LAYOUT.worldX;
  const floor = elevation + airportAccessHeight(x);
  return { floor, ceiling: x >= west + portal && x <= east - portal ? floor + clearance : Infinity };
}

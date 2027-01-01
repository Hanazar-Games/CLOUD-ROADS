import type { accessRoadProfile } from '../road/RoadProfile';
import { inHall, lift, isMainTerminal, terminalFixtures } from './terminal-hall.js';
import { constrainObstacle } from '../service/ServiceCollision';
import { AIRPORT_ACCESS, airportAccessHeight, overAirportAccess } from './AirportAccess';

export interface AirportGroundSite {
  accessRoad: ReturnType<typeof accessRoadProfile>;
  id: string; worldX: number; worldZ: number; elevation: number;
  runways: readonly { x: number; width: number; start: number; end: number; surfaceHeight: number }[];
  bounds: { x: number; z: number };
  pavements: readonly { x: number; z: number; width: number; depth: number; surfaceHeight: number }[];
  buildings: readonly { x: number; z: number; width: number; depth: number; base: number; height: number }[];
}

export const AIRPORT_STAND = Object.freeze({ x: -265, z: -295 });

export function airportPavementHeight(site: AirportGroundSite, x: number, z: number): number | undefined {
  x -= site.worldX; z -= site.worldZ;
  if (site.id === 'coast' && inHall(x, z)) return site.elevation + lift.floor;
  let surface: number | undefined;
  for (const runway of site.runways) if (Math.abs(x - runway.x) <= runway.width / 2 && z >= runway.end && z <= runway.start) surface = runway.surfaceHeight;
  for (const pad of site.pavements) if (Math.abs(x - pad.x) <= pad.width / 2 && Math.abs(z - pad.z) <= pad.depth / 2)
    surface = Math.max(surface ?? -Infinity, pad.surfaceHeight);
  const access = AIRPORT_ACCESS;
  if (site.id === 'coast' && x >= access.west && x <= access.end && Math.abs(z - access.z) <= site.accessRoad.halfWidth)
    surface = Math.max(surface ?? -Infinity, airportAccessHeight(x));
  return surface === undefined ? undefined : site.elevation + surface;
}

export function airportSpawn(site: AirportGroundSite) {
  return { x: site.worldX + AIRPORT_STAND.x - 45, y: site.elevation + .34, z: site.worldZ + AIRPORT_STAND.z + 95, heading: .44 };
}

export function constrainAirport(site: AirportGroundSite, body: { x: number; z: number }, previousX: number, previousZ: number,
  radius: number, feet: number, height: number): boolean {
  let hit = false;
  if (site.id === 'coast' && overAirportAccess(body.x, body.z, radius + 1 + Math.hypot(body.x - previousX, body.z - previousZ), site.accessRoad.halfWidth)) {
    const { west, east, z, portal, clearance } = AIRPORT_ACCESS;
    const { halfWidth, divided } = site.accessRoad;
    const x = body.x - site.worldX, floor = site.elevation + airportAccessHeight(x);
    const top = x < west + portal || x > east - portal ? site.elevation + 1 : floor + clearance;
    if (feet < top && feet + height > floor) {
      if (divided && feet < floor + 1.4) hit = constrainObstacle(body, previousX, previousZ, radius, {
        x: site.worldX, z: site.worldZ + z, heading: Math.PI / 2, width: 3.6, front: east, rear: west,
      }) || hit;
      for (const side of [-1, 1]) hit = constrainObstacle(body, previousX, previousZ, radius, {
        x: site.worldX, z: site.worldZ + z + side * (halfWidth + .25), heading: Math.PI / 2,
        width: .5, front: east, rear: west,
      }) || hit;
    }
  }
  if (Math.max(body.x, previousX) < site.worldX - site.bounds.x || Math.min(body.x, previousX) > site.worldX + site.bounds.x
    || Math.max(body.z, previousZ) < site.worldZ - site.bounds.z || Math.min(body.z, previousZ) > site.worldZ + site.bounds.z) return hit;
  for (const building of site.buildings) {
    if (feet >= site.elevation + building.height || feet + height <= site.elevation + building.base) continue;
    const hall = site.id === 'coast' && radius < 1 && feet + height < site.elevation + 5 && isMainTerminal(building);
    const collide = (b: Pick<typeof building, 'x' | 'z' | 'width' | 'depth'>) => constrainObstacle(body, previousX, previousZ, radius, {
      x: site.worldX + b.x, z: site.worldZ + b.z, heading: 0, width: b.width, front: b.depth / 2, rear: -b.depth / 2 });
    if (hall) {
      for (const fixture of terminalFixtures) hit = collide(fixture) || hit;
    } else hit = collide(building) || hit;
  }
  return hit;
}

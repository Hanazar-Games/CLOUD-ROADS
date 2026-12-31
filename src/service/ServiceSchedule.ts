import { hashSeed } from '../world/WorldSeed';
import { INTERCHANGE_EXTENT, JUNCTION_INTERVAL, junctionInterval } from '../road/JunctionSchedule';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';

export const SERVICE_SEARCH_RADIUS = 1100;
export const serviceTarget = (seed: string, id: number, options: Readonly<WorldOptions> = DEFAULT_OPTIONS): number => {
  const target = id * 15000 + (hashSeed(`${seed}:services:${id}`) % 3601) - 1800;
  const interval = options.roadType === 'highway' ? junctionInterval(options) : JUNCTION_INTERVAL;
  const junction = Math.round(target / interval) * interval;
  if (options.roadType === 'highway' && !options.oneWay && options.interchanges) {
    const clearance = Math.max(4500, INTERCHANGE_EXTENT + 1600);
    return Math.abs(target - junction) < clearance ? junction + (target < junction ? -clearance : clearance) : target;
  }
  const clearance = 2400;
  return Math.abs(target - junction) < clearance ? junction - clearance - 200 : target;
};

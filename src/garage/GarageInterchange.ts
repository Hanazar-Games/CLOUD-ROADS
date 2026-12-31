import { accessInterchange } from '../road/AccessInterchange';
import type { RoadSample } from '../road/RoadSegment';
import type { Garage } from './Garage';

export function garageInterchange(garage: Garage, center: RoadSample, samples: readonly RoadSample[], halfWidth: number, oneWay = false) {
  const plan = accessInterchange(garage.point(64, -80), center, samples, halfWidth, oneWay ? 'oneWay' : 'garage');
  if (plan.ground) plan.ground = { ...garage.ground, access: plan.ground.access, barriers: plan.ground.barriers, elevated: true };
  return plan;
}

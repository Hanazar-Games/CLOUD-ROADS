export interface MetroLayout { readonly firstGap: number; readonly secondGap: number }
export interface MetroConsist { readonly carLength: number; readonly cars: number; readonly doors: number }
export interface MetroSettings { readonly layout: MetroLayout; readonly consist: MetroConsist }

export const METRO_GAP_MIN = 800;
export const METRO_GAP_MAX = 1680;
export const METRO_MAX_SPAN = 2884;
export const METRO_CAR_MIN = 14;
export const METRO_CAR_MAX = 24;
export const METRO_CAR_COUNT_MAX = 8;
export const METRO_DOOR_MAX = 5;
export const METRO_COUPLER_GAP = .8;

export const DEFAULT_METRO_LAYOUT: MetroLayout = Object.freeze({ firstGap: 1359, secondGap: 1425 });
export const DEFAULT_METRO_CONSIST: MetroConsist = Object.freeze({ carLength: 18.4, cars: 3, doors: 3 });
export const DEFAULT_METRO_SETTINGS: MetroSettings = Object.freeze({ layout: DEFAULT_METRO_LAYOUT, consist: DEFAULT_METRO_CONSIST });

const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function readMetroLayout(value: unknown): MetroLayout | undefined {
  if (!value || typeof value !== 'object') return;
  const { firstGap, secondGap } = value as Partial<MetroLayout>;
  if (integer(firstGap, METRO_GAP_MIN, METRO_GAP_MAX) && integer(secondGap, METRO_GAP_MIN, METRO_GAP_MAX) && firstGap + secondGap <= METRO_MAX_SPAN) {
    return { firstGap, secondGap };
  }
}

export function readMetroConsist(value: unknown): MetroConsist | undefined {
  if (!value || typeof value !== 'object') return;
  const { carLength, cars, doors } = value as Partial<MetroConsist>;
  if (typeof carLength !== 'number' || !integer(cars, 1, METRO_CAR_COUNT_MAX) || !integer(doors, 1, METRO_DOOR_MAX)) return;
  const decimeters = Math.round(carLength * 10);
  if (!integer(decimeters, METRO_CAR_MIN * 10, METRO_CAR_MAX * 10) || Math.abs(carLength * 10 - decimeters) > 1e-7) return;
  return { carLength: decimeters / 10, cars, doors };
}

export const sameMetroLayout = (a: MetroLayout, b: MetroLayout): boolean => a.firstGap === b.firstGap && a.secondGap === b.secondGap;
export const consistLength = ({ carLength, cars }: MetroConsist): number => cars * carLength + (cars - 1) * METRO_COUPLER_GAP;
export const carOffset = ({ carLength, cars }: MetroConsist, index: number): number =>
  (index - (cars - 1) / 2) * (carLength + METRO_COUPLER_GAP);

export function carDoors({ carLength, doors }: MetroConsist) {
  const spacing = (carLength - 3.8) / doors;
  const width = Math.min(1.96, (spacing - .14) / 2);
  const centers = Array.from({ length: doors }, (_, i) => (i - (doors - 1) / 2) * spacing);
  return { centers, width };
}

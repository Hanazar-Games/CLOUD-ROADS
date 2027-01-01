export type TerrainKind = 'ocean' | 'mixed' | 'terraces' | 'glacial' | 'alpine' | 'forest' | 'desert' | 'dunes' | 'meadow' | 'badlands' | 'karst' | 'volcanic' | 'tundra' | 'autumn' | 'moon' | 'mars';
export const ROUTE_LEVELS = [0, 1, 2, 3, 4, 5] as const;
export type RouteStyle = typeof ROUTE_LEVELS[number];
export interface WorldOptions {
  terrain: TerrainKind;
  water: 'off' | 'river' | 'lakes' | 'coast';
  waterLevel: number;
  waterCoverage: number;
  shoreCityDensity: number;
  roadType: 'mountain' | 'avenue' | 'highway';
  roadWidth: number;
  roadLanes: number;
  oneWay: boolean;
  highwayRadius: number;
  routeStyle: RouteStyle;
  eastbound: boolean;
  roadNorth: number;
  roadSwing: number;
  roadPeriod: number;
  regionSize: number;
  valleyWidth: number;
  terrainRelief: number;
  maxGrade: number;
  elevationMode: 'natural' | 'cycles' | 'fixed' | 'random';
  climbMin: number;
  climbMax: number;
  altitudeMin: number;
  altitudeMax: number;
  elevationDirection: 'up' | 'down' | 'random';
  mountainHeight: 'natural' | 'range';
  mountainMin: number;
  mountainMax: number;
  mountainDensity: number;
  vegetationDensity: number;
  terrainFollow: number;
  bridgeHeight: number;
  landmarkBridges: boolean;
  landmarkFirst: number;
  landmarkMin: number;
  landmarkMax: number;
  landmarkLength: number;
  landmarkClearance: number;
  junctions: boolean;
  interchanges: boolean;
  interchangeLayout: 'three' | 'four' | 'mixed';
  interchangeInterval: number;
  rampCount: number;
  rampRadius: number;
  crossroads: boolean;
  crossroadInterval: number;
}

export const DEFAULT_OPTIONS: Readonly<WorldOptions> = { terrain: 'alpine', water: 'river', waterLevel: -4, waterCoverage: 50, shoreCityDensity: 35, roadType: 'mountain', roadWidth: 8, roadLanes: 2, oneWay: false, highwayRadius: 200, routeStyle: 1, maxGrade: 0.06,
  eastbound: false, roadNorth: 3400, roadSwing: 1400, roadPeriod: 6000, regionSize: 5000, valleyWidth: 1200, terrainRelief: 1,
  elevationMode: 'natural', climbMin: 300, climbMax: 900, altitudeMin: 300, altitudeMax: 1500, elevationDirection: 'up',
  mountainHeight: 'natural', mountainMin: 0, mountainMax: 3500, mountainDensity: 1, vegetationDensity: 1,
  terrainFollow: 0.8, bridgeHeight: 120, landmarkBridges: true, landmarkFirst: 5000, landmarkMin: 100000, landmarkMax: 200000, landmarkLength: 1200, landmarkClearance: 60,
  junctions: true, interchanges: true, interchangeLayout: 'four', interchangeInterval: 20000, rampCount: 8, rampRadius: 200,
  crossroads: false, crossroadInterval: 3000 };
export const absoluteElevation = (options: Readonly<WorldOptions>): boolean => options.elevationMode === 'fixed' || options.elevationMode === 'random';
export const WORLD_TRIPS = new Map<string, Partial<WorldOptions>>([
  ['CLOUD-PINES', { terrain: 'forest', water: 'river', waterCoverage: 75, valleyWidth: 1500, vegetationDensity: 1.45, shoreCityDensity: 10, routeStyle: 2 }],
  ['CLOUD-CALDERA', { terrain: 'volcanic', water: 'off', valleyWidth: 700, mountainDensity: 1.2, routeStyle: 3, maxGrade: .12 }],
  ['CLOUD-CANYON', { terrain: 'desert', water: 'river', valleyWidth: 500, routeStyle: 2, maxGrade: .1, shoreCityDensity: 0 }],
  ['CLOUD-DUNES', { terrain: 'dunes', water: 'off', valleyWidth: 300, vegetationDensity: .4, roadType: 'highway', highwayRadius: 700, terrainFollow: .9 }],
  ['CLOUD-LUNA', { terrain: 'moon', water: 'off', shoreCityDensity: 0, roadType: 'avenue', maxGrade: .08 }],
  ['CLOUD-MARS', { terrain: 'mars', water: 'off', shoreCityDensity: 0, maxGrade: .12 }],
  ['CLOUD-STEPPE', { terrain: 'tundra', water: 'lakes', waterCoverage: 85, highwayRadius: 600, roadType: 'highway', terrainRelief: .6, shoreCityDensity: 0 }],
  ['CLOUD-RIVER', { terrain: 'terraces', water: 'river', waterCoverage: 70, roadType: 'avenue', valleyWidth: 1100, vegetationDensity: 1.2 }],
  ['CLOUD-GLACIER', { terrain: 'glacial', water: 'river', waterLevel: -9, waterCoverage: 85, shoreCityDensity: 0, valleyWidth: 500, maxGrade: .1 }],
  ['CLOUD-WILDS', { terrain: 'mixed', water: 'lakes', waterCoverage: 75, shoreCityDensity: 0, regionSize: 2500, valleyWidth: 800, routeStyle: 2 }],
  ['CLOUD-HARBOR', { terrain: 'ocean', waterCoverage: 80, waterLevel: -4, shoreCityDensity: 90, roadType: 'avenue', routeStyle: 0, terrainFollow: 1 }],
  ['CLOUD-OCEAN', { terrain: 'ocean', waterCoverage: 100, shoreCityDensity: 0, roadType: 'highway', routeStyle: 0, terrainFollow: 1 }],
  ['CLOUD-ISLES', { terrain: 'ocean', waterCoverage: 70, waterLevel: -3, shoreCityDensity: 10, roadType: 'avenue', terrainFollow: .95 }],
  ['CLOUD-LAKE', { water: 'lakes', terrain: 'meadow', roadType: 'avenue', terrainRelief: .7, maxGrade: .04 }],
  ['CLOUD-COAST', { water: 'coast', terrain: 'meadow', roadType: 'highway', terrainRelief: .25, terrainFollow: 1, routeStyle: 0, highwayRadius: 800 }],
  ['CLOUD-MOSAIC', { terrain: 'mixed', regionSize: 3500, roadSwing: 1700, maxGrade: .1 }],
  ['CLOUD-RIDGE', { terrain: 'alpine', routeStyle: 3, maxGrade: .15, mountainDensity: 1.25, terrainRelief: 1.2 }],
  ['CLOUD-OASIS', { terrain: 'mixed', roadType: 'highway', highwayRadius: 900, roadPeriod: 9500, terrainRelief: .65 }],
  ['CLOUD-AUTUMN', { terrain: 'autumn', roadType: 'avenue', maxGrade: .04, terrainRelief: .8, roadSwing: 900 }],
  ['CLOUD-KARST', { terrain: 'karst', roadType: 'mountain', routeStyle: 2, roadPeriod: 7500, roadSwing: 1300, valleyWidth: 1700, maxGrade: .09 }],
  ['CLOUD-MESA', { terrain: 'badlands', roadType: 'highway', highwayRadius: 800, roadSwing: 1800, roadPeriod: 9000, terrainRelief: 1.15, valleyWidth: 1400 }],
]);
export const routeNames: Record<RouteStyle, string> = { 0: '全直道 · 零弯道', 1: '1 档 · 舒缓山路', 2: '2 档 · 蜿蜒山路', 3: '3 档 · 盘山折返', 4: '4 档 · 密集发卡弯', 5: '5 档 · 连续发卡弯' };
export const terrainNames: Record<TerrainKind, string> = { ocean: '无尽海洋', mixed: '混合地貌', terraces: '河谷阶地', glacial: '冰川峡谷', alpine: '高山雪岭', forest: '森林山谷', desert: '沙漠峡谷', dunes: '沙丘旷野',
  meadow: '草甸丘陵', badlands: '红岩荒原', karst: '喀斯特峰林', volcanic: '火山高地', tundra: '冰蚀苔原', autumn: '阔叶丘陵', moon: '月球 · 环形山与月海', mars: '火星 · 赤色峡谷' };
export const isAridTerrain = (terrain: TerrainKind): boolean => terrain === 'desert' || terrain === 'dunes' || terrain === 'badlands';
export const baseTemperature = (terrain: TerrainKind): number =>
  isAridTerrain(terrain) ? 32 : terrain === 'tundra' ? 6 : terrain === 'glacial' ? 10 : terrain === 'autumn' ? 15 : 18;
export const isExtraterrestrial = (terrain: TerrainKind): boolean => terrain === 'moon' || terrain === 'mars';
export const supportsRoadValley = (terrain: TerrainKind): boolean =>
  terrain !== 'alpine' && terrain !== 'ocean' && !isExtraterrestrial(terrain);
export const surfaceGravity = (terrain: TerrainKind): number => terrain === 'moon' ? 1.62 : terrain === 'mars' ? 3.71 : 9.81;
export const roadNames = { mountain: '山路', avenue: '景观大道', highway: '高速' };
export const minimumRoadWidth = (type: WorldOptions['roadType'], lanes: number): number => Math.max(5, lanes * (type === 'highway' ? 3 : 2.5));

export function validWorldOptions(value: unknown): value is WorldOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== Object.keys(DEFAULT_OPTIONS).length || Object.keys(DEFAULT_OPTIONS).some(key => !Object.hasOwn(v, key))) return false;
  const ranges = { waterLevel: [-24, -1], waterCoverage: [10, 100], shoreCityDensity: [0, 100], interchangeInterval: [12000, 100000], rampRadius: [180, 420],
    roadWidth: [5, 12], roadLanes: [1, 4], highwayRadius: [50, 2000], maxGrade: [0, 0.4], climbMin: [50, 2000], climbMax: [50, 2000],
    roadNorth: [2400, 6000], roadSwing: [0, 2000], roadPeriod: [3000, 12000], regionSize: [2000, 16000], valleyWidth: [0, 3000], terrainRelief: [.25, 1.75],
    altitudeMin: [0, 6000], altitudeMax: [0, 6000], mountainMin: [0, 6000], mountainMax: [0, 6000], mountainDensity: [0.25, 2], vegetationDensity: [0, 2],
    terrainFollow: [0, 1], bridgeHeight: [20, 1000], landmarkFirst: [5000, 10000], landmarkMin: [50000, 300000], landmarkMax: [50000, 300000], landmarkLength: [800, 2000], landmarkClearance: [20, 300], crossroadInterval: [1000, 30000] };
  for (const [key, [min, max]] of Object.entries(ranges)) if (typeof v[key] !== 'number' || !Number.isFinite(v[key]) || v[key] < min || v[key] > max) return false;
  const steps = { waterLevel: 1, waterCoverage: 5, shoreCityDensity: 5, interchangeInterval: 1000, rampRadius: 10,
    roadWidth: 0.5, roadLanes: 1, highwayRadius: 10, maxGrade: 0.01, climbMin: 50, climbMax: 50, altitudeMin: 1, altitudeMax: 1,
    roadNorth: 200, roadSwing: 100, roadPeriod: 500, regionSize: 500, valleyWidth: 100, terrainRelief: .05,
    mountainMin: 1, mountainMax: 1, mountainDensity: 0.05, vegetationDensity: 0.05,
    terrainFollow: 0.05, bridgeHeight: 10, landmarkFirst: 500, landmarkMin: 10000, landmarkMax: 10000, landmarkLength: 100, landmarkClearance: 10, crossroadInterval: 500 };
  for (const [key, step] of Object.entries(steps)) if (Math.abs((v[key] as number) / step - Math.round((v[key] as number) / step)) > 1e-7) return false;
  const o = value as WorldOptions;
  return Object.hasOwn(terrainNames, o.terrain) && ['off', 'river', 'lakes', 'coast'].includes(o.water) && Object.hasOwn(roadNames, o.roadType)
    && typeof o.eastbound === 'boolean' && typeof o.oneWay === 'boolean' && (o.roadType === 'highway' ? o.roadLanes <= 3 : o.oneWay || o.roadLanes % 2 === 0)
    && o.roadWidth >= minimumRoadWidth(o.roadType, o.roadLanes)
    && ROUTE_LEVELS.includes(o.routeStyle) && ['natural', 'cycles', 'fixed', 'random'].includes(o.elevationMode)
    && ['up', 'down', 'random'].includes(o.elevationDirection) && ['natural', 'range'].includes(o.mountainHeight)
    && o.climbMin <= o.climbMax && o.altitudeMin <= o.altitudeMax && o.mountainMin <= o.mountainMax
    && ['three', 'four', 'mixed'].includes(o.interchangeLayout) && [4, 6, 8].includes(o.rampCount)
    && typeof o.junctions === 'boolean' && typeof o.interchanges === 'boolean' && typeof o.crossroads === 'boolean'
    && typeof o.landmarkBridges === 'boolean' && o.landmarkMin <= o.landmarkMax;
}

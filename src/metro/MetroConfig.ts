export interface MetroLayout {
  readonly firstGap: number; readonly secondGap: number; readonly track?: RailGeometry;
  readonly spacing?: 'alternating' | 'fixed' | 'random'; readonly spacingSeed?: number;
  readonly platformReserve?: number;
  readonly bayLength?: number;
}
export interface MetroConsist { readonly carLength: number; readonly cars: number; readonly doors: number }
export interface MetroSettings {
  readonly layout: MetroLayout;
  readonly consist: MetroConsist;
  readonly model: MetroModelId;
  readonly kind: RailKind;
  readonly freight: RailFreight;
  readonly controls: RailControls;
  readonly npcTraffic: boolean;
  readonly traffic: RailTrafficSettings;
  readonly tuning: RailTuning;
}

export type RailKind = 'metro' | 'freight';
export type RailControls = 'simulation' | 'simple';
export type RailDeparture = 'terminal' | 'station' | 'yard' | 'mainline' | 'airport' | 'airportReturn';
export type RailRoute = 'main' | 'yard' | 'airport' | 'siding' | 'depot';
export type RailSupply = 'overhead' | 'third' | 'none';
export type RailSpeedMode = 'line' | 'model' | 'custom' | 'unrestricted';
export type RailCityStyle = 'mixed' | 'residential' | 'commercial' | 'industrial';
export type RailStripeStyle = 'single' | 'double' | 'plain';
export interface RailAppearance {
  readonly color: string;
  readonly bodyColor?: string;
  readonly roofColor?: string;
  readonly stripeStyle?: RailStripeStyle;
}
export interface RailTuning extends RailAppearance {
  readonly speedMode: RailSpeedMode;
  readonly maxSpeed: number;
  readonly minSpeed: number;
  readonly acceleration: number;
  readonly deceleration: number;
  readonly metroSpeeds: Readonly<Record<MetroModelId, number>>;
  readonly freightSpeed?: number;
  readonly derailment: boolean;
}
export const RAIL_CARGO = {
  containers: '集装箱', ore: '矿石', tank: '罐液', timber: '木材', grain: '谷物', coal: '煤炭',
  steel: '钢卷', vehicles: '汽车', machinery: '机械设备', refrigerated: '冷藏货物',
} as const;
export type RailCargo = keyof typeof RAIL_CARGO;
export const RAIL_CARGO_TYPES = Object.keys(RAIL_CARGO) as RailCargo[];
export const FREIGHT_MODELS = {
  atlas: { name: '磐岳电力', supply: 'electric', color: 0x206670, force: 325, power: 4900, mass: 115 },
  summit: { name: '凌峰电力', supply: 'electric', color: 0x7c4336, force: 400, power: 6100, mass: 129 },
  delta: { name: '远川内燃', supply: 'diesel', color: 0x47734d, force: 305, power: 3500, mass: 112 },
  ridge: { name: '苍岭内燃', supply: 'diesel', color: 0x405c85, force: 365, power: 4300, mass: 132 },
  harbor: { name: '临港内燃', supply: 'diesel', color: 0xaa7435, force: 255, power: 2700, mass: 103 },
  tundra: { name: '雪原重载电力', supply: 'electric', color: 0x234978, force: 475, power: 7200, mass: 141 },
  canyon: { name: '赤峡重载内燃', supply: 'diesel', color: 0x983d29, force: 415, power: 4900, mass: 139 },
} as const;
export type FreightModelId = keyof typeof FREIGHT_MODELS;
export const AIRPORT_FREIGHT_MODELS: readonly FreightModelId[] = ['atlas', 'summit', 'delta', 'ridge', 'harbor'];
export interface RailFreight {
  readonly wagons: number; readonly wagonLength: number; readonly load: number; readonly cargo: RailCargo;
  readonly wagonStyle?: 'standard' | 'reinforced' | 'alternating';
  readonly locomotives?: number; readonly model?: FreightModelId; readonly mix?: Readonly<Record<RailCargo, number>>;
}
export interface RailGeometry {
  readonly radius: number; readonly grade: number; readonly curve: number; readonly tunnelLength: number;
  readonly depth: number; readonly speed: number; readonly tunnelSpeed: number; readonly yardOffset: number;
  readonly tracks: number; readonly separation: number; readonly bedWidth: number; readonly supply: RailSupply;
  readonly structure: 'ground' | 'surface' | 'underground' | 'buried' | 'viaduct'; readonly bridgeHeight: number;
  readonly platformLength: number; readonly stationStyle: 'metro' | 'terminal'; readonly stationExits: number;
  readonly curveDirection: 'alternating' | 'away' | 'toward'; readonly curveCoverage: number;
  readonly curveBends: number; readonly downhillGrade: number; readonly rise: number; readonly fall: number;
  readonly altitudeMode: 'relative' | 'absolute' | 'cycles' | 'fixed' | 'random';
  readonly elevationDirection: 'up' | 'down' | 'random'; readonly climbMin: number; readonly climbMax: number; readonly altitudeMin: number; readonly altitudeMax: number;
  readonly mainOnly: boolean; readonly airportMergeSpacing: number; readonly tunnelMargin: number; readonly tunnelLightSpacing: number;
  readonly airportSpeed: number; readonly yardSpeed: number; readonly turnoutSpeed: number;
  readonly sidingInterval: number; readonly sidingOffset: number;
  readonly depotInterval: number;
  readonly syncRoadGrade: boolean; readonly roadRelief: number; readonly bridgeThreshold: number; readonly bridgeTransition: number;
  readonly roadOffset: number; readonly roadVariation: number; readonly roadCrossings: boolean; readonly stationCurve: number;
  readonly hubInterval: number; readonly flyovers: boolean;
  readonly cityDensity: number; readonly cityStyle: RailCityStyle;
}
export const RAIL_GEOMETRY_RANGES = {
  roadRelief: [0, 150], bridgeThreshold: [2, 40], bridgeTransition: [30, 300],
  radius: [100.1, 1600], grade: [1, 40], downhillGrade: [1, 40], curve: [0, 120], curveBends: [1, 6], curveCoverage: [10, 100], rise: [0, 45], fall: [0, 45],
  altitudeMin: [0, 6000], altitudeMax: [0, 6000], climbMin: [50, 2000], climbMax: [50, 2000],
  airportMergeSpacing: [80, 200], tunnelMargin: [3.6, 7], tunnelLightSpacing: [6, 24],
  tunnelLength: [360, 620], depth: [6, 10], speed: [0, Infinity], tunnelSpeed: [0, Infinity], airportSpeed: [0, Infinity],
  yardSpeed: [0, Infinity], turnoutSpeed: [0, Infinity], yardOffset: [24, 85], tracks: [1, 10], hubInterval: [0, 20],
  separation: [5.4, 10], bedWidth: [3.8, 6.8], bridgeHeight: [6, 80], platformLength: [0, 650], stationExits: [2, 4], cityDensity: [0, 100],
  sidingInterval: [0, 20], sidingOffset: [5.4, 20], depotInterval: [5, 20], roadOffset: [0, 160], roadVariation: [0, 100], stationCurve: [0, 100],
} as const;
export const DEFAULT_RAIL_GEOMETRY: RailGeometry = Object.freeze({
  radius: 320, grade: 6, curve: 22, tunnelLength: 530, depth: 8.4, speed: 130, tunnelSpeed: 60, yardOffset: 32,
  tracks: 2, separation: 5.4, bedWidth: 4, supply: 'overhead',
  syncRoadGrade: true, roadRelief: 100, bridgeThreshold: 6, bridgeTransition: 90,
  structure: 'ground', bridgeHeight: 12, roadOffset: 0, roadVariation: 48, roadCrossings: true, stationCurve: 100,
  platformLength: 0, stationStyle: 'metro', stationExits: 4, curveDirection: 'alternating', curveCoverage: 100,
  curveBends: 1, downhillGrade: 6, rise: 0, fall: 0,
  altitudeMode: 'relative', altitudeMin: 300, altitudeMax: 1500, elevationDirection: 'up', climbMin: 300, climbMax: 900,
  mainOnly: false, airportMergeSpacing: 110, tunnelMargin: 4.2, tunnelLightSpacing: 12,
  airportSpeed: 35, yardSpeed: 25, turnoutSpeed: 55, sidingInterval: 4, sidingOffset: 5.4, depotInterval: 10, hubInterval: 0, flyovers: false,
  cityDensity: 35, cityStyle: 'mixed',
});
export const railGradeFromRoad = (grade: number) => Math.max(1, Math.min(6, Math.round(grade * 100)));
export const railSpeed = (kmh: number): number => kmh === 0 ? Infinity : kmh / 3.6;
export const integerRailGeometry = (key: string): boolean => ['airportMergeSpacing', 'tunnelLightSpacing', 'tracks', 'curveBends', 'curveCoverage', 'hubInterval', 'platformLength', 'stationExits', 'cityDensity', 'sidingInterval', 'depotInterval'].includes(key);
export const DEFAULT_RAIL_FREIGHT: RailFreight = Object.freeze({ wagons: 4, wagonLength: 14, load: 35, cargo: 'containers' });
export const FREIGHT_LOCOMOTIVE_LENGTH = 18;
export const FREIGHT_VEHICLE_MAX = 102;

const vinishSource = 'https://vinish.dev/free-3d-models/subway-trains';
const innersceneSource = 'https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2';
export const METRO_MODELS = {
  standard: { name: '2010 · 云海现代型', year: 2010, maxSpeed: 126, acceleration: 1.38, power: 48, drag: .00038,
    description: '圆润短车头 · 不锈钢车身 · 电子驾驶台', credit: 'Innerscene · CC0', source: 'https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2' },
  vintage: { name: '1990 · 复古红白型', year: 1990, maxSpeed: 110, acceleration: 1.15, power: 39, drag: .00052,
    description: '经典方头 · 铆接车身 · 机械仪表', credit: 'vinish.dev · CC BY 4.0', source: `${vinishSource}#:~:text=Vintage%20Subway%20Car` },
  express: { name: '2030 · 超流线型', year: 2030, maxSpeed: 160, acceleration: 1.60, power: 70, drag: .00024,
    description: '收束长车鼻 · 全景曲面风挡 · 贯穿灯带', credit: 'vinish.dev · CC BY 4.0', source: `${vinishSource}#:~:text=Express%20Metro%20Car` },
  airport: { name: '航港通勤型', year: 2010, maxSpeed: 126, acceleration: 1.38, power: 48, drag: .00038,
    description: '机场通勤 · 大件行李架', credit: 'Innerscene · CC0', source: 'https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2' },
  mountain: { name: '高原观景型', year: 2010, maxSpeed: 126, acceleration: 1.38, power: 48, drag: .00038,
    description: '观景侧窗 · 山地通勤', credit: 'Innerscene · CC0', source: 'https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2' },
  urban: { name: '2018 · 城市快起型', year: 2018, maxSpeed: 105, acceleration: 1.67, power: 45, drag: .00043,
    description: '紫线涂装 · 短车鼻 · 高频站间启停', credit: 'Innerscene · CC0', source: innersceneSource },
  rapid: { name: '2026 · 市域快线型', year: 2026, maxSpeed: 145, acceleration: 1.43, power: 63, drag: .00030,
    description: '琥珀腰线 · 渐缩车头 · 市域长距离运行', credit: 'Innerscene · CC0', source: innersceneSource },
  coastal: { name: '2028 · 海湾流线型', year: 2028, maxSpeed: 140, acceleration: 1.54, power: 61, drag: .00029,
    description: '珠白铜线 · 宽弧形风挡 · 分段式翼形灯组', credit: 'Innerscene · CC0', source: innersceneSource },
  intercity: { name: '2035 · 曙光快线型', year: 2035, maxSpeed: 175, acceleration: 1.55, power: 77, drag: .00022,
    description: '暮紫银顶 · 低矮长车鼻 · 双段贯穿灯', credit: 'Innerscene · CC0', source: innersceneSource },
  steel: { name: '1975 · 银城钢厢型', year: 1975, maxSpeed: 92, acceleration: .99, power: 34, drag: .00059,
    description: '波纹钢板 · 双圆灯 · 贯通暖光车厢', credit: 'Innerscene · CC0', source: innersceneSource },
  jade: { name: '2002 · 青岚通勤型', year: 2002, maxSpeed: 115, acceleration: 1.26, power: 43, drag: .00044,
    description: '墨绿短头 · 分体风挡 · 米色客室', credit: 'Innerscene · CC0', source: innersceneSource },
  vista: { name: '2024 · 晴川观光型', year: 2024, maxSpeed: 136, acceleration: 1.32, power: 56, drag: .00032,
    description: '珊瑚红腰线 · 低窗台 · 全景侧窗', credit: 'Innerscene · CC0', source: innersceneSource },
  maglev: { name: '2040 · 星弧磁悬浮', year: 2040, maxSpeed: 320, acceleration: 1.92, power: 146, drag: .00012,
    description: '悬浮底盘 · 弧形灯翼 · 无轮导向模组', credit: 'Innerscene · CC0', source: innersceneSource },
} as const;
export type MetroModelId = keyof typeof METRO_MODELS;
export const METRO_NOSE_DEPTH = { standard: .88, vintage: .78, express: 2.4, airport: .89, mountain: .72, urban: .63, rapid: 1.56,
  coastal: 1.48, intercity: 2.32, steel: .66, jade: .98, vista: 1.34, maglev: 2.39 } as const satisfies Record<MetroModelId, number>;
export const METRO_ROOF_COLORS: Partial<Record<MetroModelId, number>> = {
  coastal: 0x486168, intercity: 0xc2c8d2, steel: 0x767f83, jade: 0x35594f, vista: 0x354657, maglev: 0x314960,
};
export const RAIL_BOGIE_FRACTION = .31;
export const AIRPORT_METRO_MODELS = ['standard', 'vintage', 'express', 'airport', 'mountain'] as const satisfies readonly MetroModelId[];
const metroPlatforms: Record<MetroModelId, number> = {
  standard: 0, vintage: 1, express: 2, airport: 3, mountain: 4, urban: 0, rapid: 2, intercity: 2, coastal: 3, steel: 1, jade: 0, vista: 4, maglev: 2,
};
export const metroAirportLane = (model: MetroModelId): number => metroPlatforms[model];
export const RAIL_LIVERIES = [
  { name: '晨雾蓝', bodyColor: '#e5edf2', roofColor: '#345474', color: '#2383bf', stripeStyle: 'double' },
  { name: '朱红奶油', bodyColor: '#e5d4ad', roofColor: '#55504d', color: '#ae2923', stripeStyle: 'single' },
  { name: '松林金', bodyColor: '#194f49', roofColor: '#1f3434', color: '#dfb55d', stripeStyle: 'double' },
  { name: '极光紫', bodyColor: '#49426f', roofColor: '#272442', color: '#7af5db', stripeStyle: 'single' },
  { name: '熔岩橙', bodyColor: '#303841', roofColor: '#151f27', color: '#ff712e', stripeStyle: 'double' },
  { name: '樱花粉', bodyColor: '#ffebe8', roofColor: '#795765', color: '#d45071', stripeStyle: 'single' },
  { name: '港湾黄', bodyColor: '#e8af38', roofColor: '#303d50', color: '#254575', stripeStyle: 'double' },
  { name: '冰川银', bodyColor: '#bccbd4', roofColor: '#526673', color: '#2b434e', stripeStyle: 'plain' },
] as const;
export interface RailTrafficSettings {
  readonly count: number;
  readonly density: number;
  readonly stock: 'player' | 'mixed' | MetroModelId | FreightModelId;
  readonly livery: 'player' | 'factory' | 'varied';
}
export const DEFAULT_RAIL_TRAFFIC: RailTrafficSettings = Object.freeze({ count: 4, density: 50, stock: 'player', livery: 'player' });
export const DEFAULT_METRO_MODEL: MetroModelId = 'standard';
export const DEFAULT_RAIL_TUNING: RailTuning = Object.freeze({
  speedMode: 'line', maxSpeed: 130, minSpeed: 0, acceleration: 0, deceleration: 0, freightSpeed: 130, color: '', derailment: false,
  metroSpeeds: Object.freeze(Object.fromEntries(Object.entries(METRO_MODELS).map(([id, model]) => [id, model.maxSpeed])) as Record<MetroModelId, number>),
});

export const METRO_CABS = {
  standard: { deskDepth: .96, eyeDepth: 1.93, eyeHeight: 2.55, width: 1, desk: 0x3b515b, trim: 0x5f7881 },
  vintage: { deskDepth: .90, eyeDepth: 1.87, eyeHeight: 2.46, width: .89, desk: 0x705a43, trim: 0x989078 },
  express: { deskDepth: 1.71, eyeDepth: 2.78, eyeHeight: 2.51, width: .87, desk: 0x243947, trim: 0x73acae },
  airport: { deskDepth: .81, eyeDepth: 1.78, eyeHeight: 2.55, width: .955, desk: 0x345063, trim: 0x748996 },
  mountain: { deskDepth: .90, eyeDepth: 1.88, eyeHeight: 2.54, width: .94, desk: 0x4d5343, trim: 0x8c9381 },
  urban: { deskDepth: .79, eyeDepth: 1.67, eyeHeight: 2.52, width: .96, desk: 0x434052, trim: 0x8a799f },
  rapid: { deskDepth: 1.25, eyeDepth: 2.11, eyeHeight: 2.53, width: .94, desk: 0x303c46, trim: 0xb28b53 },
  coastal: { deskDepth: 1.16, eyeDepth: 1.97, eyeHeight: 2.55, width: .94, desk: 0x354f56, trim: 0x9a7557 },
  intercity: { deskDepth: 1.67, eyeDepth: 2.64, eyeHeight: 2.51, width: .88, desk: 0x393a50, trim: 0x8588a2 },
  steel: { deskDepth: .85, eyeDepth: 1.79, eyeHeight: 2.46, width: .91, desk: 0x4c504a, trim: 0xa69673 },
  jade: { deskDepth: 1, eyeDepth: 1.98, eyeHeight: 2.53, width: .96, desk: 0x34554d, trim: 0x99ae9d },
  vista: { deskDepth: 1.13, eyeDepth: 2.06, eyeHeight: 2.56, width: .92, desk: 0x3b4853, trim: 0xc07a58 },
  maglev: { deskDepth: 1.76, eyeDepth: 2.83, eyeHeight: 2.52, width: .86, desk: 0x192c43, trim: 0x5bccd5 },
} as const;

export function readMetroModel(value: unknown): MetroModelId | undefined {
  if (typeof value === 'string' && Object.hasOwn(METRO_MODELS, value)) return value as MetroModelId;
}

export const METRO_GAP_MIN = 700;
export const METRO_GAP_MAX = 5000;
export const METRO_CAR_MIN = 14;
export const METRO_CAR_MAX = 25;
export const METRO_DOOR_WIDTH = 1.68;
export const METRO_CAR_COUNT_MAX = 25;
export const METRO_DOOR_MAX = 5;
export const METRO_COUPLER_GAP = .8;

export const DEFAULT_METRO_LAYOUT: MetroLayout = Object.freeze({ firstGap: 1359, secondGap: 1425 });
export const PLATFORM_TRACK_SPACING = 9.6;
const stationLayout = Object.freeze({ ...DEFAULT_METRO_LAYOUT, track: Object.freeze({ ...DEFAULT_RAIL_GEOMETRY,
  structure: 'buried' as const, tracks: 6, separation: PLATFORM_TRACK_SPACING, sidingInterval: 0 }) });
export const DEFAULT_METRO_CONSIST: MetroConsist = Object.freeze({ carLength: 18.4, cars: 3, doors: 3 });
export const DEFAULT_METRO_SETTINGS: MetroSettings = Object.freeze({ layout: stationLayout, consist: DEFAULT_METRO_CONSIST,
  model: DEFAULT_METRO_MODEL, kind: 'metro', freight: DEFAULT_RAIL_FREIGHT, controls: 'simulation', npcTraffic: true, traffic: DEFAULT_RAIL_TRAFFIC, tuning: DEFAULT_RAIL_TUNING });

const nonnegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function readRailTraffic(value: unknown): RailTrafficSettings | undefined {
  if (!value || typeof value !== 'object') return;
  const { count, density, stock, livery } = value as Partial<RailTrafficSettings>;
  if (integer(count, 1, 6) && integer(density, 1, 100) && typeof stock === 'string'
    && (stock === 'player' || stock === 'mixed' || Object.hasOwn(METRO_MODELS, stock) || Object.hasOwn(FREIGHT_MODELS, stock))
    && (livery === 'player' || livery === 'factory' || livery === 'varied')) return { count, density, stock, livery };
}

export function readMetroLayout(value: unknown): MetroLayout | undefined {
  if (!value || typeof value !== 'object') return;
  const { firstGap, secondGap, track, spacing, spacingSeed, platformReserve, bayLength } = value as Partial<MetroLayout>;
  const validLength = (n: number, max: number) => Number.isFinite(n) && n >= METRO_CAR_MIN && n <= max && Number.isInteger(n * 10);
  if (platformReserve !== undefined && !validLength(platformReserve, 650)) return;
  if (bayLength !== undefined && !validLength(bayLength, FREIGHT_VEHICLE_MAX * (FREIGHT_LOCOMOTIVE_LENGTH + METRO_COUPLER_GAP) - METRO_COUPLER_GAP)) return;
  if (spacing !== undefined && spacing !== 'alternating' && spacing !== 'fixed' && spacing !== 'random') return;
  if (spacingSeed !== undefined && !integer(spacingSeed, 0, 4294967295)) return;
  if (spacing === 'random' && firstGap! > secondGap!) return;
  if (integer(firstGap, METRO_GAP_MIN, METRO_GAP_MAX) && integer(secondGap, METRO_GAP_MIN, METRO_GAP_MAX)) {
    const layout: MetroLayout = { firstGap, secondGap, ...(spacing === undefined ? {} : { spacing }), ...(spacingSeed === undefined ? {} : { spacingSeed }),
      ...(platformReserve === undefined ? {} : { platformReserve }), ...(bayLength === undefined ? {} : { bayLength }) };
    if (track === undefined) return layout;
    const geometry = readRailGeometry(track);
    if (geometry && (platformReserve === undefined || platformReserve >= geometry.platformLength)) return { ...layout, track: geometry };
  }
}

export function readRailGeometry(value: unknown): RailGeometry | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Partial<RailGeometry>;
  const supply = raw.supply ?? DEFAULT_RAIL_GEOMETRY.supply;
  if (supply !== 'overhead' && supply !== 'third' && supply !== 'none') return;
  const structure = raw.structure ?? DEFAULT_RAIL_GEOMETRY.structure;
  if (!['ground', 'surface', 'underground', 'buried', 'viaduct'].includes(structure)) return;
  const curveDirection = raw.curveDirection ?? DEFAULT_RAIL_GEOMETRY.curveDirection;
  if (curveDirection !== 'alternating' && curveDirection !== 'away' && curveDirection !== 'toward') return;
  const altitudeMode = raw.altitudeMode ?? DEFAULT_RAIL_GEOMETRY.altitudeMode;
  if (!['relative', 'absolute', 'cycles', 'fixed', 'random'].includes(altitudeMode)) return;
  const elevationDirection = raw.elevationDirection ?? DEFAULT_RAIL_GEOMETRY.elevationDirection;
  if (!['up', 'down', 'random'].includes(elevationDirection)) return;
  const stationStyle = raw.stationStyle ?? DEFAULT_RAIL_GEOMETRY.stationStyle;
  if (stationStyle !== 'metro' && stationStyle !== 'terminal') return;
  const cityStyle = raw.cityStyle ?? DEFAULT_RAIL_GEOMETRY.cityStyle;
  if (!['mixed', 'residential', 'commercial', 'industrial'].includes(cityStyle)) return;
  for (const flag of [raw.flyovers, raw.mainOnly, raw.syncRoadGrade, raw.roadCrossings]) if (flag !== undefined && typeof flag !== 'boolean') return;
  const syncRoadGrade = raw.syncRoadGrade ?? (raw.grade === undefined && raw.downhillGrade === undefined);
  const geometry = { ...DEFAULT_RAIL_GEOMETRY, syncRoadGrade, supply, structure, curveDirection, altitudeMode, elevationDirection, cityStyle, stationStyle,
    mainOnly: raw.mainOnly ?? false, flyovers: raw.flyovers ?? false, roadCrossings: raw.roadCrossings ?? DEFAULT_RAIL_GEOMETRY.roadCrossings };
  for (const key of Object.keys(RAIL_GEOMETRY_RANGES) as (keyof typeof RAIL_GEOMETRY_RANGES)[]) {
    const candidate = (value as Partial<RailGeometry>)[key];
    const n = candidate ?? (key === 'downhillGrade' ? raw.grade : undefined) ?? DEFAULT_RAIL_GEOMETRY[key];
    const [min, max] = RAIL_GEOMETRY_RANGES[key];
    if (!Number.isFinite(max)) {
      if (!nonnegative(n)) return;
      geometry[key] = n;
      continue;
    }
    if (integerRailGeometry(key) && !integer(n, min, max)) return;
    if ((key === 'climbMin' || key === 'climbMax') && n % 50 !== 0) return;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max || Math.abs(n * 10 - Math.round(n * 10)) > 1e-7) return;
    geometry[key] = Math.round(n * 10) / 10;
  }
  if (geometry.tracks > 4) {
    if (geometry.tracks % 2) return;
    geometry.separation = Math.max(geometry.separation, PLATFORM_TRACK_SPACING);
  }
  if (geometry.altitudeMin <= geometry.altitudeMax && geometry.climbMin <= geometry.climbMax) return geometry;
}

export function readRailFreight(value: unknown): RailFreight | undefined {
  if (!value || typeof value !== 'object') return;
  const { wagons, wagonLength, load, cargo, locomotives, model, mix, wagonStyle } = value as Partial<RailFreight>;
  if (!integer(wagons, 0, 20) || !integer(wagonLength, 10, 18) || !integer(load, 0, 75)
    || typeof cargo !== 'string' || !Object.hasOwn(RAIL_CARGO, cargo)) return;
  if (wagonStyle !== undefined && wagonStyle !== 'standard' && wagonStyle !== 'reinforced' && wagonStyle !== 'alternating') return;
  if (locomotives !== undefined && !integer(locomotives, 1, 4)) return;
  if (model !== undefined && !Object.hasOwn(FREIGHT_MODELS, model)) return;
  if (mix !== undefined && (!mix || typeof mix !== 'object' || !RAIL_CARGO_TYPES.every(type => integer(mix[type], 0, 20)))) return;
  if ((locomotives ?? 1) + (mix ? RAIL_CARGO_TYPES.reduce((sum, type) => sum + mix[type], 0) : wagons) > FREIGHT_VEHICLE_MAX) return;
  return { wagons, wagonLength, load, cargo, locomotives, model, mix, wagonStyle };
}

export function readRailTuning(value: unknown): RailTuning | undefined {
  if (!value || typeof value !== 'object') return;
  const { speedMode, maxSpeed, minSpeed = 0, acceleration = 0, deceleration = 0, metroSpeeds, color, bodyColor = '', roofColor = '', stripeStyle = 'single',
    freightSpeed = DEFAULT_RAIL_TUNING.freightSpeed!, derailment = DEFAULT_RAIL_TUNING.derailment } = value as Partial<RailTuning>;
  if (!nonnegative(minSpeed) || !nonnegative(acceleration) || !nonnegative(deceleration)) return;
  const validColor = (color: unknown): color is string => typeof color === 'string' && (color === '' || /^#[0-9a-f]{6}$/i.test(color));
  if ((speedMode === 'line' || speedMode === 'model' || speedMode === 'custom' || speedMode === 'unrestricted')
    && typeof derailment === 'boolean' && nonnegative(maxSpeed) && nonnegative(freightSpeed) && metroSpeeds && typeof metroSpeeds === 'object'
    && validColor(color) && validColor(bodyColor) && validColor(roofColor) && ['single', 'double', 'plain'].includes(stripeStyle)) {
    const speeds = { ...DEFAULT_RAIL_TUNING.metroSpeeds };
    for (const id of Object.keys(METRO_MODELS) as MetroModelId[]) {
      if (!Object.hasOwn(metroSpeeds, id)) continue;
      const speed = metroSpeeds[id];
      if (!nonnegative(speed)) return;
      speeds[id] = speed;
    }
    return { speedMode, maxSpeed, minSpeed, acceleration, deceleration, freightSpeed, metroSpeeds: speeds, color, derailment,
      ...(bodyColor ? { bodyColor } : {}), ...(roofColor ? { roofColor } : {}), ...(stripeStyle !== 'single' ? { stripeStyle } : {}) };
  }
}

export const freightModel = (freight: RailFreight) => FREIGHT_MODELS[freight.model ?? 'atlas'];
export function freightForSupply(freight: RailFreight, supply: RailSupply): RailFreight {
  return supply === 'none' && freightModel(freight).supply === 'electric' ? { ...freight, model: 'delta' } : freight;
}
export const freightCount = (freight: RailFreight): number =>
  freight.mix ? RAIL_CARGO_TYPES.reduce((sum, type) => sum + freight.mix![type], 0) : freight.wagons;
export const freightLength = (freight: RailFreight): number => {
  const heads = freight.locomotives ?? 1, wagons = freightCount(freight);
  return heads * FREIGHT_LOCOMOTIVE_LENGTH + wagons * freight.wagonLength + (heads + wagons - 1) * METRO_COUPLER_GAP;
};

export function readMetroConsist(value: unknown): MetroConsist | undefined {
  if (!value || typeof value !== 'object') return;
  const { carLength, cars, doors } = value as Partial<MetroConsist>;
  if (typeof carLength !== 'number' || !integer(cars, 1, METRO_CAR_COUNT_MAX) || !integer(doors, 1, METRO_DOOR_MAX)) return;
  const decimeters = Math.round(carLength * 10);
  if (!integer(decimeters, METRO_CAR_MIN * 10, METRO_CAR_MAX * 10) || Math.abs(carLength * 10 - decimeters) > 1e-7) return;
  return { carLength: decimeters / 10, cars, doors };
}

export const sameMetroLayout = (a: MetroLayout, b: MetroLayout): boolean => a.firstGap === b.firstGap && a.secondGap === b.secondGap
  && a.platformReserve === b.platformReserve && a.bayLength === b.bayLength
  && (a.spacing ?? 'alternating') === (b.spacing ?? 'alternating') && (a.spacingSeed ?? 1) === (b.spacingSeed ?? 1)
  && (Object.keys(DEFAULT_RAIL_GEOMETRY) as (keyof RailGeometry)[]).every(key => (a.track?.[key] ?? DEFAULT_RAIL_GEOMETRY[key]) === (b.track?.[key] ?? DEFAULT_RAIL_GEOMETRY[key]));
export const consistLength = ({ carLength, cars }: MetroConsist): number => cars * carLength + (cars - 1) * METRO_COUPLER_GAP;
// Keep the last 5 m rail segment and both pitch samples inside the level section.
export const platformLevelHalf = (length: number) => Math.max(52, length / 2 + 5.5);
export const stationPlatformLength = (trainLength: number, requestedLength = 0): number =>
  Math.min(650, Math.max(requestedLength, Math.round(trainLength * 10) / 10));

export function stationThroat(layout: MetroLayout) {
  const track = layout.track ?? DEFAULT_RAIL_GEOMETRY;
  const branches = track.tracks >= 6 ? track.tracks / 2 - 1 : 0;
  const length = layout.platformReserve ?? track.platformLength;
  const flat = Math.max(70, length / 2 + 12);
  // The quintic's second derivative peaks below 6. Reserve a third of the curvature for the main line.
  const sweep = 6 * branches * track.separation;
  const minimum = Math.sqrt(1.5 * sweep * track.radius);
  const minGap = branches ? Math.ceil(2 * (flat + minimum + 40)) : 0;
  const firstGap = Math.max(layout.firstGap, minGap);
  const secondGap = layout.spacing === 'fixed' ? firstGap : Math.max(layout.secondGap, minGap);
  const target = track.structure === 'buried' ? 1.9 : 2.15;
  const run = Math.min(Math.min(firstGap, secondGap) / 2 - flat - 40, target * Math.sqrt(sweep * track.radius));
  return { flat, branches, firstGap, secondGap, run, curvature: branches ? sweep / run ** 2 : 0 };
}

export function serviceLayout({ layout, consist, freight, kind }: MetroSettings): MetroLayout {
  if (layout.platformReserve !== undefined && layout.bayLength !== undefined) return layout;
  const length = kind === 'freight' ? freightLength(freight) : consistLength(consist);
  return { ...layout, bayLength: Math.round(length * 10) / 10,
    platformReserve: layout.platformReserve ?? stationPlatformLength(length, layout.track?.platformLength) };
}

export const carOffset = ({ carLength, cars }: MetroConsist, index: number): number =>
  (index - (cars - 1) / 2) * (carLength + METRO_COUPLER_GAP);

export const cabPartitionDepth = (model: MetroModelId) => METRO_CABS[model].deskDepth + 2.02;

export const inwardDoors = (centers: readonly number[]) =>
  centers.length > 1 && centers[1] - centers[0] < 2 * METRO_DOOR_WIDTH + .05;

export function carDoors({ carLength, doors }: MetroConsist, model: MetroModelId = DEFAULT_METRO_MODEL, cabEnds: readonly number[] = []) {
  const clearance = cabPartitionDepth(model) + .08;
  const start = cabEnds.includes(-1) ? clearance : .9, end = cabEnds.includes(1) ? clearance : .9;
  // Reserve a shared doorpost in short, double-cab cars.
  const width = Math.min(METRO_DOOR_WIDTH, (carLength - start - end - .07 * (doors - 1)) / doors);
  const spacing = doors === 1 ? 0 : Math.min((carLength + METRO_COUPLER_GAP) / doors,
    (carLength - start - end - width) / (doors - 1));
  const margin = (carLength - width - (doors - 1) * spacing) / 2;
  const center = Math.max(start - margin, Math.min(0, margin - end));
  const centers = Array.from({ length: doors }, (_, i) => center + (i - (doors - 1) / 2) * spacing);
  return { centers, width };
}

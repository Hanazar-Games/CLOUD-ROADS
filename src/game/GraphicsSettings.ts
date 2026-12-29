export const graphicsPresets = {
  minimal: { scale: 0.35, shadows: 0, samples: 1, radius: 3, clouds: false, detail: 0, cloudSteps: 12, lod: 0.5, trees: 0, plantShadows: 0, budget: 1, vehicles: 0, foliage: 0, ground: 0, flowers: 0, rocks: 0, details: 0 },
  economy: { scale: 0.65, shadows: 0, samples: 0, radius: 6, clouds: false, detail: 0, cloudSteps: 12, lod: 0.5, trees: 0.25, plantShadows: 0, budget: 2, vehicles: 120, foliage: 60, ground: 35, flowers: 25, rocks: 60, details: 50 },
  balanced: { scale: 1, shadows: 2048, samples: 2, radius: 8, clouds: true, detail: 1, cloudSteps: 20, lod: 1, trees: 1, plantShadows: 1, budget: 4, vehicles: 240, foliage: 100, ground: 100, flowers: 100, rocks: 100, details: 100 },
  quality: { scale: 1, shadows: 2048, samples: 4, radius: 12, clouds: true, detail: 2, cloudSteps: 28, lod: 1.5, trees: 1, plantShadows: 2, budget: 8, vehicles: 480, foliage: 100, ground: 100, flowers: 100, rocks: 100, details: 150 },
} as const;

const tuningDefaults = {
  'adaptive-target': 0, 'adaptive-floor': 70, 'film-temperature': 100, 'film-saturation': 100, 'film-contrast': 100,
  'vignette': 0, 'film-grain': 0,
};

export const visualPresets = {
  minimal: {
    ...tuningDefaults,
    'surface-detail': 0, 'environment-reflections': 0, 'shadow-softness': 0, 'ambient-occlusion': 0, 'contact-shadows': 0, 'water-reflections': 0, 'reflection-interval': 6,
    'color-grade': 0, 'grade-strength': 100, 'film-exposure': 110, 'bloom': 0, 'sun-shafts': 0, 'motion-blur': 0,
    'weather-particles': 35, 'air-particles': 0,
  },
  economy: {
    ...tuningDefaults,
    'surface-detail': 0, 'environment-reflections': 0, 'shadow-softness': 8, 'ambient-occlusion': 0, 'contact-shadows': 0, 'water-reflections': 0, 'reflection-interval': 4,
    'color-grade': 0, 'grade-strength': 100, 'film-exposure': 110, 'bloom': 0, 'sun-shafts': 0, 'motion-blur': 0,
    'weather-particles': 60, 'air-particles': 0,
  },
  balanced: {
    ...tuningDefaults,
    'surface-detail': 100, 'environment-reflections': 65, 'shadow-softness': 12, 'ambient-occlusion': 35, 'contact-shadows': 0, 'water-reflections': 0, 'reflection-interval': 3,
    'color-grade': 0, 'grade-strength': 100, 'film-exposure': 110, 'bloom': 20, 'sun-shafts': 30, 'motion-blur': 0,
    'weather-particles': 100, 'air-particles': 45,
  },
  quality: {
    ...tuningDefaults,
    'surface-detail': 120, 'environment-reflections': 90, 'shadow-softness': 18, 'ambient-occlusion': 65, 'contact-shadows': 50, 'water-reflections': 1, 'reflection-interval': 2,
    'color-grade': 1, 'grade-strength': 65, 'film-exposure': 110, 'bloom': 45, 'sun-shafts': 65, 'motion-blur': 0,
    'weather-particles': 100, 'air-particles': 85,
  },
} satisfies Record<keyof typeof graphicsPresets, Record<string, number>>;
export type VisualSettings = typeof visualPresets.balanced;
export const visualControls = Object.keys(visualPresets.balanced) as (keyof VisualSettings)[];

const steps: Record<string, readonly number[]> = {
  'adaptive-target': [0, 30, 45, 60],
  'road-filtering': [1, 2, 4, 8, 16],
  'shadow-quality': [0, 1024, 2048, 4096], 'antialiasing': [0, 1, 2, 4],
  'view-distance': [3, 4, 6, 8, 12, 16], 'frame-limit': [30, 60, 90, 120, 144, 165, 240, 0],
};
export const graphicsControls = ['render-scale', 'shadow-quality', 'antialiasing', 'view-distance', 'map-detail', 'cloud-quality',
  'vegetation-lod', 'distant-trees', 'vegetation-shadows', 'vegetation-budget', 'train-detail', 'vehicle-detail-distance',
  'tree-density', 'ground-density', 'flower-density', 'rock-density', 'detail-distance', 'parked-detail-limit', 'garage-cache',
  'road-texture', 'road-relief', 'road-filtering', 'model-load-budget', 'model-preload-distance', 'terrain-upload-budget', 'terrain-upload-limit', 'terrain-preload', ...visualControls] as const;
const ratios = ['render-scale', 'vegetation-lod', 'distant-trees'];
export function graphicsValue(id: string, position: number): number { return steps[id]?.[position] ?? (ratios.includes(id) ? position / 100 : position); }
export function graphicsPosition(id: string, value: number): number { return steps[id] ? steps[id].indexOf(value) : ratios.includes(id) ? Math.round(value * 100) : value; }
export function graphicsLabel(id: string, position: number): string {
  const value = graphicsValue(id, position);
  if (id === 'adaptive-target') return value ? `${value} FPS` : '关闭';
  if (id === 'color-grade') return ['自然原色', '青橙电影', '暖调胶片', '冷调银蓝', '黑白纪实'][position];
  if (id === 'shadow-softness') return `${(value / 10).toFixed(1)}×`;
  if (id === 'water-reflections') return ['关闭', '384 px', '768 px'][position];
  if (id === 'reflection-interval') return `${value} 帧`;
  if (id === 'frame-limit') return value ? `${value} FPS` : '不限帧率';
  if (id === 'view-distance') return `约 ${(value * 256 / 1000).toFixed(1)} km`;
  if (id === 'shadow-quality') return value ? String(value) : '关闭';
  if (id === 'antialiasing') return ['关闭', '轻量 FXAA', '2× + FXAA', '4× + FXAA'][position];
  if (id === 'map-detail') return ['轻量', '标准', '丰富'][position];
  if (id === 'road-texture') return ['256 · 轻量', '2048 · 高清'][position];
  if (id === 'road-relief') return ['关闭', '近处凹凸', '延伸凹凸'][position];
  if (id === 'road-filtering') return `${value}×`;
  if (id === 'model-load-budget' || id === 'terrain-upload-budget') return `${value} ms / 帧`;
  if (id === 'model-preload-distance') return value ? `提前 ${value} m` : '仅当前距离';
  if (id === 'terrain-preload') return value ? `提前 ${value * 256} m` : '关闭';
  if (id === 'terrain-upload-limit') return `${value} 块 / 帧`;
  if (id === 'vegetation-shadows') return ['关闭', '精细近景', '近景与中景'][position];
  if (id === 'vegetation-budget') return `${value} 块 / 帧`;
  if (id === 'train-detail') return value ? '高模' : '低模';
  if (id === 'vehicle-detail-distance') return `${value} m`;
  if (id === 'parked-detail-limit') return `${value} 辆`;
  if (id === 'garage-cache') return `${value} 层`;
  if (id === 'cloud-quality') return `${value} · ${value < 18 ? '轻量' : value < 24 ? '均衡' : '精细'}`;
  return `${Math.round(value * (ratios.includes(id) ? 100 : 1))}%`;
}

export function renderPixelRatio(width: number, height: number, dpr: number, scale: number, limit: number): number {
  // Two percentage sliders multiply before Three floors the drawing buffer dimensions.
  return Math.min(Math.min(dpr, 1.5) * Math.round(scale * 10000) / 10000, limit / Math.max(1, width, height));
}

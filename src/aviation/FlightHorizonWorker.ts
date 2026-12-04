import { HeightFunction } from '../terrain/HeightFunction';
import { buildFlightHorizon } from './FlightHorizonData';
import type { MetroLayout } from '../metro/MetroConfig';
import type { WorldOptions } from '../world/WorldOptions';

export interface HorizonRequest {
  id: number;
  seed: string;
  options: Readonly<WorldOptions>;
  metroLayout: MetroLayout;
  x: number;
  z: number;
  inner: number;
  far: number;
}
let height: HeightFunction, key: string;
self.onmessage = ({ data }: MessageEvent<HorizonRequest>) => {
  try {
    const { seed, options, metroLayout } = data;
    const next = JSON.stringify([seed, options, metroLayout]);
    if (next !== key) { height = new HeightFunction(seed, options.terrain, options.roadType, options, metroLayout); key = next; }
    const result = buildFlightHorizon(height, data.options.terrain, data.x, data.z, data.inner, data.far);
    self.postMessage({ ...data, result }, { transfer: [result.positions.buffer, result.normals.buffer, result.colors.buffer, result.indices.buffer] });
  } catch (error) { self.postMessage({ ...data, error: String(error) }); }
};

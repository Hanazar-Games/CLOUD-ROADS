import { Color, MeshStandardMaterial, PerspectiveCamera, ShaderLib } from 'three';
import { expect, it, vi } from 'vitest';
import { TunnelLightStrip } from '../src/tunnel/TunnelLightStrip';
import { portalLamps, railTunnelLighting, stationLamps } from '../src/metro/RailTunnelLighting';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { SunSystem } from '../src/atmosphere/SunSystem';
import { weatherProfiles } from '../src/atmosphere/WeatherSystem';

it('shares a filtered light strip across materials and releases it with the section', () => {
  const strip = new TunnelLightStrip(-17, 200);
  strip.lamp(24);
  const a = new MeshStandardMaterial(), b = new MeshStandardMaterial();
  strip.bind([a, b], 0);
  expect(strip.texture.generateMipmaps).toBe(true);
  const dispose = vi.spyOn(strip.texture, 'dispose');
  for (const material of [a, b]) {
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof a.onBeforeCompile>[0];
    material.onBeforeCompile(shader, null!);
    expect(shader.uniforms.tunnelStrip.value).toBe(strip.texture);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance +=');
    material.dispose();
  }
  expect(dispose).toHaveBeenCalledTimes(1);
});

it('keeps indoor lamps independent of daylight and outdoor spill continuous across sections', () => {
  const tint = new Color(0);
  const a = new TunnelLightStrip(0, 100, tint), b = new TunnelLightStrip(100, 200, tint);
  for (const strip of [a, b]) {
    strip.lamp(78);
    strip.waysideLamp(105);
  }
  const sample = (strip: TunnelLightStrip, x: number, channel: number) => strip.texture.image.data![4 * (x - strip.start) + channel];
  expect(sample(a, 78, 0)).toBe(255);
  expect(sample(a, 78, 2)).toBe(0);
  expect(sample(b, 105, 0)).toBe(0);
  expect(sample(b, 105, 2)).toBe(255);
  expect(sample(a, 100, 2)).toBeGreaterThan(0);
  expect(sample(a, 100, 2)).toBe(sample(b, 100, 2));
});

it.each([6, 13, 24])('keeps %i metre rail lights aligned across airport sections and out of the open air', spacing => {
  const line = new MetroLine({ firstGap: 1359, secondGap: 1425, track: readRailGeometry({ tunnelLightSpacing: spacing, structure: 'underground' }) });
  const lamp = Math.ceil((line.underpass.start + 270) / spacing) * spacing;
  const cut = lamp - 1.25;
  const left = railTunnelLighting(line, cut - 120, cut, true)!;
  const right = railTunnelLighting(line, cut, cut + 120, true)!;
  const strength = (strip: TunnelLightStrip, x: number) => strip.texture.image.data![2 * (x - strip.start)];
  for (const x of [lamp - 2, lamp - 1]) expect(strength(left, x)).toBe(strength(right, x));
  expect(strength(right, lamp)).toBeGreaterThan(strength(right, lamp + Math.floor(spacing / 2)));
  expect(railTunnelLighting(line, line.airport.platformEnd, line.airport.tunnelStart - 1, true)).toBeUndefined();
  const stop = line.nearestStation((line.underpass.start + line.underpass.end) / 2);
  const stationLight = railTunnelLighting(line, stop.x - 100, stop.x + 100)!;
  expect(strength(stationLight, Math.round(stop.x))).toBeGreaterThan(240);
  const x = line.stationAt(1).x, half = line.geometry.tunnelLength / 2;
  const bore = railTunnelLighting(line, x - half - 60, x + half + 60)!;
  expect(strength(bore, Math.round(x - half + 9))).toBeGreaterThan(180);
  expect(strength(bore, Math.round(x - half - 20))).toBe(0);
  expect(strength(bore, Math.round(x))).toBeGreaterThan(100);
});

it('keeps running lights inside the bore and clear of the paired portal fixtures', () => {
  for (const tunnelLength of [360, 419, 530, 620]) for (let tunnelLightSpacing = 6; tunnelLightSpacing <= 24; tunnelLightSpacing++) {
    const line = new MetroLine({ firstGap: 1400, secondGap: 1400,
      track: readRailGeometry({ tunnelLength, tunnelLightSpacing, structure: 'underground' }) });
    const half = tunnelLength / 2, lamps = [...stationLamps(line)];
    expect(lamps.length).toBeGreaterThan(6);
    for (const dx of lamps) {
      const distance = half - Math.abs(dx);
      expect(distance).toBeGreaterThan(1.375);
      expect(Math.min(...portalLamps.map(offset => Math.abs(offset - distance)))).toBeGreaterThan(1.375 + .8);
    }
  }
});

it('eases mist into the existing depth pass only for tunnel interiors', () => {
  const clouds = new CloudSystem('bore', new SunSystem()), camera = new PerspectiveCamera();
  const update = (dt: number, tunnel: number) => {
    clouds.update(dt, camera, { x: 0, z: 0 }, weatherProfiles.storm, 1, 2048, undefined, tunnel);
    return clouds.material.uniforms.tunnelMist.value;
  };
  expect(update(.2, 0)).toBe(0);
  const first = update(.016, 1);
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(.5);
  expect(update(0, 1)).toBe(first);
  expect(update(1, 1)).toBeCloseTo(1, 2);
  expect(clouds.material.uniforms.mistStrength.value).toBe(0);
  expect(update(1, 0)).toBeCloseTo(0, 2);
  clouds.dispose();
});

import { Color, DataTexture, Mesh, MeshStandardMaterial, PerspectiveCamera, RGBAFormat, Scene, ShaderLib, type Object3D } from 'three';
import { expect, it, vi } from 'vitest';
import { TunnelLightStrip } from '../src/tunnel/TunnelLightStrip';
import { portalLamps, railTunnelLighting, stationLamps } from '../src/metro/RailTunnelLighting';
import { readRailGeometry } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose } from '../src/metro/RailFrame';
import { disposeSurfaceDetail, setSurfaceDetail } from '../src/render/SurfaceDetail';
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

it.each([
  ['rail-siding-branch', 842, 4, 41],
  ['rail-depot-track', 870, 1, undefined],
] as const)('%s reuses main-line programs with one unlit texture per section', (name, gap, tracks, branchId) => {
  const track = readRailGeometry({ structure: 'surface', radius: 100.1, tracks, sidingInterval: 1, depotInterval: 5,
    yardOffset: 24, tunnelLength: 620, tunnelLightSpacing: 6 });
  const line = new MetroLine({ firstGap: gap, secondGap: gap, spacing: 'fixed', track });
  const id = branchId ?? Math.floor((line.nextDepot(0, 1)!.center - line.openStart) / 768);
  const scene = new Scene(), world = new MetroWorld(scene, 0, line);
  const shader = (group: Object3D, part: string) => {
    const material = (group.getObjectByName(part) as Mesh).material as MeshStandardMaterial;
    const program = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
    material.onBeforeCompile(program, null!);
    return { key: material.customProgramCacheKey(), ...program };
  };
  try {
    setSurfaceDetail(0);
    world.update({ x: 0, z: 0 }, railPose(line.track(line.openStart + (id + .5) * 768)));
    const section = scene.getObjectByName('metro-section-' + id)!;
    const main = section.getObjectByName('metro-tracks')!, branches = section.children.filter(node => node.name === name);
    expect(branches.length).toBeGreaterThan(0);
    const strips = new Set<DataTexture>();
    for (const part of ['rail-ballast-formation', 'rail-track-sleepers', 'rail-detailed-profile', 'rail-distant-profile']) {
      const base = shader(main, part);
      for (const branch of branches) {
        const side = shader(branch, part);
        expect(side.key).toBe(base.key);
        expect(side.vertexShader).toBe(base.vertexShader);
        expect(side.fragmentShader).toBe(base.fragmentShader);
        expect(side.uniforms.tunnelStrip.value).not.toBe(base.uniforms.tunnelStrip.value);
        strips.add(side.uniforms.tunnelStrip.value);
      }
    }
    expect(strips.size).toBe(1);
    const [strip] = strips, release = vi.spyOn(strip, 'dispose');
    expect(strip.format).toBe(RGBAFormat);
    expect(strip.image.width).toBe(5);
    const { uniforms } = shader(branches[0], 'rail-track-sleepers');
    for (const night of [0, 1]) {
      setSurfaceDetail(night);
      world.updateWeather(0, 0, night, 1000, false);
      expect(uniforms.surfaceDetail.value).toBe(night);
      expect(uniforms.waysideTint.value.r).toBe(.74 * night);
      expect(strip.image.data!.every(value => value === 0)).toBe(true);
    }
    expect(release).not.toHaveBeenCalled();
    world.update({ x: 0, z: 0 }, railPose(line.track(line.stationX(0))));
    expect(section.parent).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  } finally {
    world.dispose();
    disposeSurfaceDetail();
  }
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

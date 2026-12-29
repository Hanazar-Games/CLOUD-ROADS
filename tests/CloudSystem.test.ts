import { PerspectiveCamera } from 'three';
import { expect, it, vi } from 'vitest';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { SunSystem } from '../src/atmosphere/SunSystem';
import { weatherProfiles } from '../src/atmosphere/WeatherSystem';

it('covers the entire cloud interval at the highest flight sample count', () => {
  const clouds = new CloudSystem('flight', new SunSystem());
  const shader = clouds.material.fragmentShader;
  const limit = Number(shader.match(/for \(int i = 0; i < (\d+); i\+\+\) \{\s+if \(float\(i\) >= cloudSteps/)?.[1]);
  expect(limit).toBeGreaterThanOrEqual(32);
  clouds.dispose();
});

it('advects clouds faster in a storm while keeping a paused weather scene stationary', () => {
  const camera = new PerspectiveCamera(), calm = new CloudSystem('wind', new SunSystem()), storm = new CloudSystem('wind', new SunSystem());
  calm.update(0.1, camera, { x: 0, z: 0 }, weatherProfiles.clear);
  storm.update(0.1, camera, { x: 0, z: 0 }, weatherProfiles.storm);
  expect(storm.material.uniforms.phase.value.x).toBeGreaterThan(calm.material.uniforms.phase.value.x * 2);
  const phase = storm.material.uniforms.phase.value.clone();
  storm.update(0, camera, { x: 0, z: 0 }, weatherProfiles.storm);
  expect(storm.material.uniforms.phase.value).toEqual(phase);
  calm.dispose(); storm.dispose();
});

it('fades projected cloud shade with sunlight and removes it at night and in shelter', () => {
  const sun = new SunSystem(), camera = new PerspectiveCamera(), clouds = new CloudSystem('shade', sun);
  const strength = clouds.material.uniforms.cloudShade, origin = { x: 0, z: 0 };
  sun.setTime(0);
  clouds.update(0, camera, origin);
  const clear = strength.value;
  expect(clear).toBeGreaterThan(0);
  clouds.update(0, camera, origin, weatherProfiles.storm);
  expect(strength.value).toBeLessThan(clear);
  clouds.update(0, camera, origin, weatherProfiles.clear, 1);
  expect(strength.value).toBe(0);
  sun.setTime(1.5);
  clouds.update(0, camera, origin);
  expect(strength.value).toBe(0);
  sun.setTime(0);
  clouds.enabled = false;
  clouds.update(0, camera, origin);
  expect(strength.value).toBe(0);
  clouds.dispose();
});

it('keeps cloud phase and fog unchanged when the render origin moves', () => {
  const clouds = new CloudSystem('CLOUD-ROAD-001', new SunSystem()), camera = new PerspectiveCamera();
  camera.position.set(10128, 2050, -20000);
  clouds.update(0, camera, { x: 0, z: 0 });
  const sample = { ...clouds.sample }, phase = clouds.material.uniforms.phase.value.clone();
  camera.position.x -= 10240;
  camera.position.z += 19968;
  clouds.update(0, camera, { x: 10240, z: -19968 });
  expect(clouds.sample).toEqual(sample);
  expect(clouds.material.uniforms.phase.value).toEqual(phase);
  expect(clouds.fog.far).toBeCloseTo(sample.fogFar);
  clouds.dispose();
});

it('freezes drift at zero delta, resets a seed and restores clear air when disabled', () => {
  const clouds = new CloudSystem('CLOUD-ROAD-001', new SunSystem()), camera = new PerspectiveCamera();
  camera.position.set(100, 2050, 200);
  clouds.update(0, camera, { x: 0, z: 0 });
  const sample = { ...clouds.sample }, phase = clouds.material.uniforms.phase.value.clone();
  clouds.update(1, camera, { x: 0, z: 0 });
  expect(clouds.material.uniforms.phase.value).not.toEqual(phase);
  const moved = clouds.material.uniforms.phase.value.clone();
  clouds.update(0, camera, { x: 0, z: 0 });
  expect(clouds.material.uniforms.phase.value).toEqual(moved);
  clouds.enabled = false;
  clouds.update(0, camera, { x: 0, z: 0 });
  expect([clouds.fog.near, clouds.fog.far]).toEqual([1000, 1950]);
  const texture = clouds.texture;
  clouds.setSeed('OTHER');
  clouds.setSeed('CLOUD-ROAD-001');
  expect(clouds.enabled).toBe(false);
  expect(clouds.texture).toBe(texture);
  clouds.enabled = true;
  clouds.update(0, camera, { x: 0, z: 0 });
  expect(clouds.sample).toEqual(sample);
  expect(clouds.material.uniforms.phase.value).toEqual(phase);
  clouds.dispose();
});

it('releases old context resources without losing the cloud field or resolution', () => {
  const clouds = new CloudSystem('restore', new SunSystem());
  clouds.resize(640, 360);
  const target = vi.spyOn(clouds.target, 'dispose'), texture = vi.spyOn(clouds.texture, 'dispose');
  const bloom = vi.spyOn(clouds.effects, 'disposeBloom');
  const data = clouds.texture.image.data;
  clouds.releaseTargets();
  for (const dispose of [target, texture, bloom]) expect(dispose).toHaveBeenCalledOnce();
  expect(clouds.texture.image.data).toBe(data);
  expect(clouds.material.uniforms.sceneDepth.value).toBe(clouds.target.depthTexture);
  expect([clouds.target.width, clouds.target.height]).toEqual([640, 360]);
  clouds.dispose();
});

it('resizes the reusable render target and releases every GPU resource', () => {
  const clouds = new CloudSystem('CLOUD-ROAD-001', new SunSystem());
  const target = clouds.target, texture = clouds.texture, material = clouds.material;
  clouds.resize(1920, 1080);
  expect([target.width, target.height]).toEqual([1920, 1080]);
  const resizeDisposal = vi.fn();
  target.addEventListener('dispose', resizeDisposal);
  clouds.resize(1920, 1080);
  expect(resizeDisposal).not.toHaveBeenCalled();
  clouds.resize(1100, 720);
  expect(clouds.target).toBe(target);
  expect([target.width, target.height]).toEqual([1100, 720]);
  const released = [target, texture, material, clouds.quad.geometry].map((resource) => {
    const dispose = vi.fn();
    resource.addEventListener('dispose', dispose);
    return dispose;
  });
  clouds.dispose();
  for (const dispose of released) expect(dispose).toHaveBeenCalledOnce();
});

it('lights low mist near water at dawn and clears it at noon, at altitude and in tunnels', () => {
  const camera = new PerspectiveCamera(), sun = new SunSystem(), clouds = new CloudSystem('coast', sun);
  const origin = { x: 0, z: 0 };
  camera.position.y = 305;
  const mist = (shelter = 0, level?: number) => {
    clouds.update(0, camera, origin, weatherProfiles.clear, shelter, 2048, level);
    return clouds.material.uniforms.shoreMist.value.y;
  };
  sun.setTime(-.9);
  expect(mist(0, 300)).toBeGreaterThan(0);
  expect(mist(1, 300)).toBe(0);
  expect(mist()).toBe(0);
  camera.position.y = 900;
  expect(mist(0, 300)).toBe(0);
  camera.position.y = 305;
  sun.setTime(0);
  expect(mist(0, 300)).toBe(0);
  clouds.dispose();
});

it('anchors drifting mist to world coordinates and removes local layers in shelter', () => {
  const clouds = new CloudSystem('mist', new SunSystem()), camera = new PerspectiveCamera();
  camera.position.set(4000, 650, -7000);
  clouds.update(0.1, camera, { x: 0, z: 0 }, weatherProfiles.denseFog);
  const phase = clouds.material.uniforms.mistPhase.value.clone();
  clouds.update(0, camera, { x: 0, z: 0 }, weatherProfiles.denseFog);
  expect(clouds.material.uniforms.mistPhase.value).toEqual(phase);
  camera.position.x -= 4096; camera.position.z += 7168;
  clouds.update(0, camera, { x: 4096, z: -7168 }, weatherProfiles.denseFog);
  expect(clouds.material.uniforms.mistPhase.value).toEqual(phase);
  expect(clouds.material.uniforms.mistStrength.value).toBeGreaterThan(0);
  clouds.update(0, camera, { x: 4096, z: -7168 }, weatherProfiles.denseFog, 1);
  expect(clouds.material.uniforms.mistStrength.value).toBe(0);
  clouds.dispose();
});

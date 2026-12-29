import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { SunSystem } from '../src/atmosphere/SunSystem';
import { weatherProfiles } from '../src/atmosphere/WeatherSystem';
import { graphicsControls, graphicsLabel, visualControls, visualPresets } from '../src/game/GraphicsSettings';

it('gives each visual control a legal default, a label and four complete presets', () => {
  const html = readFileSync('index.html', 'utf8');
  expect(visualControls).toHaveLength(22);
  for (const preset of Object.values(visualPresets)) {
    expect(preset['adaptive-target']).toBe(0);
    expect(preset['film-grain']).toBe(0);
  }
  expect(graphicsLabel('adaptive-target', 3)).toBe('60 FPS');
  expect(graphicsLabel('adaptive-target', 0)).toBe('关闭');
  for (const id of visualControls) {
    expect(graphicsControls.filter(key => key === id)).toHaveLength(1);
    const tag = html.match(new RegExp('<input id="' + id + '"[^>]+>'))![0];
    const attr = (name: string) => Number(tag.match(new RegExp(name + '="(\\d+)"'))![1]);
    expect(attr('value')).toBe(visualPresets.balanced[id]);
    for (const preset of Object.values(visualPresets)) {
      expect(preset[id]).toBeGreaterThanOrEqual(attr('min'));
      expect(preset[id]).toBeLessThanOrEqual(attr('max'));
      expect((preset[id] - attr('min')) % attr('step')).toBe(0);
      expect(graphicsLabel(id, preset[id])).toBeTruthy();
    }
  }
  expect(visualPresets.balanced['water-reflections']).toBe(0);
  expect(visualPresets.quality['water-reflections']).toBeGreaterThan(0);
  expect(visualPresets.quality['motion-blur']).toBe(0);
  expect(graphicsLabel('reflection-interval', 3)).toContain('3');
  expect(graphicsLabel('color-grade', 4)).toContain('黑白');
});

it('keeps film controls independent of the selected look and freezes grain during pause', () => {
  const clouds = new CloudSystem('film', new SunSystem()), camera = new PerspectiveCamera();
  const u = clouds.material.uniforms;
  clouds.effects.configure({ ...visualPresets.balanced, 'film-temperature': 140, 'film-saturation': 75,
    'film-contrast': 110, 'vignette': 50, 'film-grain': 30 });
  expect(u.filmColor.value.toArray()).toEqual([.4, .75, 1.1]);
  expect(u.filmLens.value.toArray().slice(0, 2)).toEqual([.5, .3]);
  const start = u.filmLens.value.z;
  clouds.update(1 / 30, camera, { x: 0, z: 0 });
  const next = u.filmLens.value.z;
  expect(next).not.toBe(start);
  clouds.update(0, camera, { x: 0, z: 0 });
  expect(u.filmLens.value.z).toBe(next);
  clouds.effects.configure(visualPresets.minimal);
  expect(u.filmColor.value.toArray()).toEqual([0, 1, 1]);
  expect(u.filmLens.value.toArray().slice(0, 2)).toEqual([0, 0]);
  clouds.dispose();
});

it('reprojects camera motion across a shifted world origin and rejects cuts, pauses and view changes', () => {
  const clouds = new CloudSystem('motion', new SunSystem()), camera = new PerspectiveCamera(65, 1, .2, 7000);
  const u = clouds.material.uniforms, origin = { x: 0, z: 0 };
  clouds.effects.configure({ ...visualPresets.quality, 'motion-blur': 80 });
  const update = (dt = 1 / 60) => clouds.update(dt, camera, origin);
  camera.position.x = 4095;
  update();
  expect(u.shutter.value).toBe(0);
  camera.position.x = 0; origin.x = 4096;
  update();
  expect(u.shutter.value).toBeGreaterThan(0);
  const reprojected = new Vector3(0, 0, -10).applyMatrix4(u.previousClip.value);
  expect(reprojected.x).toBeCloseTo(camera.projectionMatrix.elements[0] / 10);
  camera.position.y += 300; update(); expect(u.shutter.value).toBe(0);
  camera.rotation.y += 1; update(); expect(u.shutter.value).toBe(0);
  update(0); expect(u.shutter.value).toBe(0);
  camera.position.z++; update(); expect(u.shutter.value).toBe(0);
  camera.position.z++; update(); expect(u.shutter.value).toBeGreaterThan(0);
  camera.fov += .12; camera.updateProjectionMatrix(); camera.position.z++; update();
  expect(u.shutter.value).toBeGreaterThan(0);
  camera.fov += 20; camera.updateProjectionMatrix(); update();
  expect(u.shutter.value).toBe(0);
  clouds.resize(200, 200); update(); expect(u.shutter.value).toBe(0);
  clouds.setSeed('cut'); update(); expect(u.shutter.value).toBe(0);
  clouds.dispose();
});

it('gates shafts and contact shadows on light, shelter and view, while keeping independent film controls', () => {
  const sun = new SunSystem(), clouds = new CloudSystem('sun', sun), camera = new PerspectiveCamera(65, 1, .2, 7000);
  const u = clouds.material.uniforms, origin = { x: 0, z: 0 };
  clouds.effects.configure({ ...visualPresets.quality, 'color-grade': 3, 'grade-strength': 55 });
  const update = (shelter = 0) => clouds.update(.016, camera, origin, weatherProfiles.clear, shelter);
  camera.lookAt(sun.direction); update();
  expect(u.shaftLight.value).toBeGreaterThan(0);
  expect(u.contactLight.value).toBeGreaterThan(0);
  expect(u.sunUV.value.x).toBeCloseTo(.5);
  clouds.update(.016, camera, origin, weatherProfiles.clear, 0, 2048, undefined, 0, true);
  expect(u.shaftLight.value).toBe(0);
  expect(u.contactLight.value).toBe(0);
  sun.setTime(.95); camera.lookAt(sun.direction); update();
  expect(u.shaftLight.value).toBe(0);
  sun.setTime(0); camera.lookAt(sun.direction); update();
  expect(u.shaftLight.value).toBeGreaterThan(0);
  camera.rotation.y += Math.PI; update(); expect(u.shaftLight.value).toBe(0);
  update(1); expect(u.contactLight.value).toBe(0);
  expect(u.grade.value.toArray()).toEqual([3, .55]);
  sun.setTime(1.5); update(); expect(u.contactLight.value).toBe(0);
  clouds.effects.configure(visualPresets.minimal);
  expect(u.occlusion.value).toBe(0);
  expect(u.glow.value).toBe(0);
  clouds.dispose();
});

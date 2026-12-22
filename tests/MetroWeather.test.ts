import { railPose } from '../src/metro/RailFrame';
import { readFile } from 'node:fs/promises';
import { Group, Mesh, Raycaster, Scene, SpotLight, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { carDoors, METRO_MODELS, type MetroModelId } from '../src/metro/MetroConfig';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { InteriorVolume } from '../src/render/InteriorVolume';

const load = async (name: string) => Uint8Array.from(await readFile(new URL(`../assets/metro/${name}.glb`, import.meta.url))).buffer;

test.each(Object.keys(METRO_MODELS) as MetroModelId[])('%s clears rain on the moving glass and parks its blades after shelter', async model => {
  const fleet = model === 'vintage' || model === 'express' ? await load(`${model}-cab`) : undefined;
  const kit = await MetroCarKit.parse(await load('metro-car-kit'), model, fleet);
  const root = new Group(), { centers, width } = carDoors({ cars: 1, carLength: 14, doors: 5 }, model, [-1, 1]);
  const { lamps } = kit.buildCar(root, 14, centers, width, [-1, 1]);
  for (const { windshield, side } of lamps) {
    expect(windshield).toBeDefined();
    const glass = windshield!;
    const blade = glass.blades.geometry.getAttribute('position'), parked = blade.array.slice();
    expect(glass.film.visible).toBe(false);
    const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -side), 0, .05);
    const bladesOnGlass = () => {
      for (let i = 0; i < blade.count; i++) {
        if (i % (blade.count / 2) >= blade.count / 4) continue; // Exclude the raised arms.
        ray.ray.origin.fromBufferAttribute(blade, i);
        if (!ray.intersectObject(glass.film).length) return false;
      }
      return true;
    };
    expect(bladesOnGlass()).toBe(true);
    for (let i = 0; i < 20; i++) {
      glass.update(1 / 54, 1, 25, true);
      expect(bladesOnGlass()).toBe(true);
    }
    for (let i = 0; i < 41; i++) glass.update(.05, 1, 25, true);
    expect(glass.film.visible).toBe(true);
    expect(glass.rain.sweptCoverage).toBeLessThan(glass.rain.coverage);
    expect(blade.array).not.toEqual(parked);
    for (let i = 0; i < blade.count; i++) {
      expect(blade.getZ(i) * side).toBeGreaterThan(4.55);
      expect(blade.getZ(i) * side).toBeLessThan(7.1);
      expect(blade.getY(i)).toBeLessThan(3.12);
    }
    const wet = glass.rain.data.slice(), raised = blade.array.slice();
    glass.update(0, 0, 0, false);
    expect(glass.rain.data).toEqual(wet);
    expect(blade.array).toEqual(raised);
    for (let i = 0; i < 260; i++) glass.update(.1, 0, 15, false);
    expect(glass.film.visible).toBe(false);
    expect(blade.array).toEqual(parked);
  }
  disposeAircraftObject(root);
});

test('rain stays outside the actual car and the beam follows the cab through reversals, fog and tunnels', () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 200, line);
  const origin = { x: 128, z: 96 }, { train } = world;
  const move = (x: number) => {
    train.resetAt(x);
    const p = line.track(x);
    world.update(origin, { ...railPose(p), y: p.y + 202 });
  };
  move(line.tunnelEnd + 320);
  const volume = new InteriorVolume(), cab = world.carInterior(train.drivingCabIndex)!;
  volume.update(cab, new Vector3(0, 2.5, -6).applyMatrix4(cab.matrixWorld));
  expect(volume.uniforms.interiorActive.value).toBe(true);
  volume.update(cab, new Vector3(4, 2.5, -6).applyMatrix4(cab.matrixWorld));
  expect(volume.uniforms.interiorActive.value).toBe(false);
  world.updateWeather(.1, 1, 1, 1800);
  const light = scene.getObjectByName('metro-headlight-beam') as SpotLight;
  expect(light.intensity).toBeGreaterThan(0);
  expect(light.parent?.name).toBe('metro-car-3');
  expect(light.position.z).toBeLessThan(-9);
  const distance = light.distance;
  train.direction = -1;
  world.updateWeather(.1, 1, 0, 60);
  expect(light.parent?.name).toBe('metro-car-1');
  expect(light.target.position.z).toBeGreaterThan(light.position.z);
  expect(light.distance).toBeLessThan(distance);
  expect(light.intensity).toBeGreaterThan(0);
  world.updateWeather(.1, 0, 0, 1800);
  expect(light.intensity).toBe(0);
  move(line.tunnelStart + 150);
  for (let i = 0; i < 260; i++) world.updateWeather(.1, 1, 0, 1800);
  expect(light.intensity).toBeGreaterThan(0);
  const films = scene.getObjectByName('metro-train-and-platforms')!.getObjectsByProperty('name', 'metro-windscreen-water');
  expect(films).toHaveLength(2);
  expect(films.every(f => f instanceof Mesh && !f.visible)).toBe(true);
  move(line.tunnelEnd);
  for (let i = 0; i < 15; i++) world.updateWeather(.1, 1, 0, 1800);
  expect(films.map(f => f.visible)).toEqual([false, true]);
  world.updateWeather(.1, 1, 1, 1800, false);
  expect(light.visible).toBe(false);
  world.dispose();
  expect(scene.getObjectByName(light.name)).toBeUndefined();
});

import { readFile } from 'node:fs/promises';
import { DataTexture, Group, Mesh, MeshStandardMaterial, RepeatWrapping, Scene, ShaderLib, Vector2 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { disposeAircraftObject } from '../src/aviation/aircraft-models.js';
import { MetroCarKit } from '../src/metro/MetroCarKit';
import { MetroLine } from '../src/metro/MetroLine';
import { MetroWorld } from '../src/metro/MetroWorld';
import { railPose } from '../src/metro/RailFrame';
import { createWagonModel } from '../src/metro/RailVehicleModel';
import { detailSurface, disposeSurfaceDetail, setSurfaceDetail } from '../src/render/SurfaceDetail';
import { seasonMaterial } from '../src/season/SeasonMaterial';
import { SeasonState } from '../src/season/SeasonState';
import { createTerrainMaterial } from '../src/terrain/TerrainMaterial';
import { VehicleMesh } from '../src/vehicle/VehicleMesh';

function compile(material: MeshStandardMaterial) {
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, null!);
  return shader;
}

afterEach(disposeSurfaceDetail);

it('details only the local road vehicle, using the sky coat only when environment lighting is unavailable', () => {
  const car = new VehicleMesh(new Scene()), template = new VehicleMesh(new Scene(), undefined, false);
  const paint = car['paint'], metal = car['materials'].find(m => m.metalness === .7)!;
  const shader = compile(paint), trim = compile(metal);
  expect(shader.uniforms.surfaceTile?.value).toBeInstanceOf(DataTexture);
  expect(shader.uniforms.surfaceTile).toBe(trim.uniforms.surfaceTile);
  expect(shader.uniforms.surfaceFinish.value).not.toBe(trim.uniforms.surfaceFinish.value);
  expect(shader.fragmentShader).toContain('#if NUM_HEMI_LIGHTS > 0 && !defined(USE_ENVMAP)');
  expect(shader.fragmentShader).toContain('reflectedLight.indirectSpecular += coat');
  expect(trim.fragmentShader).not.toContain('+= coat');
  expect(paint.customProgramCacheKey()).not.toBe(metal.customProgramCacheKey());
  expect(compile(template['paint']).uniforms.surfaceTile).toBeUndefined();
  expect(compile(car['lamp']).uniforms.surfaceTile).toBeUndefined();
  setSurfaceDetail(0);
  expect(shader.uniforms.surfaceDetail.value).toBe(0);
  car.dispose();
  template.dispose();
});

it('shares a deterministic, mipmapped normal and roughness tile, even when detail starts disabled', () => {
  setSurfaceDetail(0);
  const a = new MeshStandardMaterial(), b = new MeshStandardMaterial();
  detailSurface(a, 'paint');
  detailSurface(b, 'steel');
  const shader = compile(a);
  expect(shader.uniforms.surfaceTile.value).toBeNull();
  setSurfaceDetail(2);
  expect(shader.uniforms.surfaceDetail.value).toBe(1.5);
  const tile = shader.uniforms.surfaceTile.value as DataTexture;
  expect(compile(b).uniforms.surfaceTile.value).toBe(tile);
  expect(tile.wrapS).toBe(RepeatWrapping);
  expect(tile.wrapT).toBe(RepeatWrapping);
  expect(tile.generateMipmaps).toBe(true);
  for (let channel = 0; channel < 4; channel++) {
    const values = tile.image.data!.filter((_, i) => i % 4 === channel);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(80);
  }
  const dispose = vi.spyOn(tile, 'dispose');
  a.dispose();
  b.dispose();
  expect(dispose).not.toHaveBeenCalled();
  disposeSurfaceDetail();
  expect(dispose).toHaveBeenCalledTimes(1);
  const c = new MeshStandardMaterial();
  detailSurface(c, 'steel');
  const rebuilt = compile(c).uniforms.surfaceTile.value as DataTexture;
  expect(rebuilt).not.toBe(tile);
  expect(rebuilt.image.data!.every((value, i) => value === tile.image.data![i])).toBe(true);
  c.dispose();
});

it('keeps track details under tunnel lighting and painted door panels attached to each moving instance', async () => {
  const scene = new Scene(), line = new MetroLine(), world = new MetroWorld(scene, 0, line, { cars: 1, carLength: 20, doors: 2 });
  world.update({ x: 0, z: 0 }, railPose(line.track(line.airport.tunnelStart + 80, 'airport', 0)));
  const samples = ['rail-ballast-formation', 'rail-track-sleepers', 'rail-detailed-profile'].map(name => {
    const mesh = (scene.getObjectsByProperty('name', name) as Mesh[]).find(m => m.material instanceof MeshStandardMaterial
      && m.material.customProgramCacheKey().includes('strip'))!;
    const shader = compile(mesh.material as MeshStandardMaterial);
    expect(shader.uniforms.tunnelStrip.value).toBeInstanceOf(DataTexture);
    expect(shader.fragmentShader).toContain('roughnessFactor = clamp(');
    expect(shader.uniforms.surfaceTile.value).toBeInstanceOf(DataTexture);
    return shader.uniforms.surfaceFinish.value;
  });
  expect(new Set(samples).size).toBe(3);
  world.dispose();
  const data = await readFile(new URL('../assets/metro/metro-car-kit.glb', import.meta.url));
  const kit = await MetroCarKit.parse(Uint8Array.from(data).buffer);
  const car = new Group();
  kit.buildCar(car, 20, [-5, 5], 1.4, [-1]);
  const door = car.getObjectByName('metro-sliding-doors') as Mesh;
  const shader = compile(door.material as MeshStandardMaterial);
  expect(shader.vertexShader).toContain('length(instanceMatrix[2].xyz)');
  expect(shader.fragmentShader).toContain('texture2D(surfaceTile');
  const wagon = createWagonModel('tank', 15, 80);
  expect(wagon.children.some(mesh => mesh instanceof Mesh && mesh.material instanceof MeshStandardMaterial
    && compile(mesh.material).uniforms.surfaceTile?.value === shader.uniforms.surfaceTile.value)).toBe(true);
  disposeAircraftObject(car);
  disposeAircraftObject(wagon);
});

it('keeps snow and origin rebasing on top of terrain roughness and normal detail', () => {
  const origin = new Vector2(157, 213), material = createTerrainMaterial(origin);
  const season = new SeasonState('alpine');
  seasonMaterial(material, season, 'terrain');
  const shader = compile(material);
  expect(shader.uniforms.terrainOrigin.value).toBe(origin);
  expect(shader.uniforms.seasonPhase).toBe(season.phase);
  expect(shader.fragmentShader).toContain('roughnessFactor -=');
  expect(shader.fragmentShader).toContain('roughnessFactor = mix');
  setSurfaceDetail(0);
  expect(shader.uniforms.surfaceDetail.value).toBe(0);
  material.dispose();
});

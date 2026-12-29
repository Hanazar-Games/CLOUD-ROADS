import { afterEach, expect, it, vi } from 'vitest';
import { MeshStandardMaterial, RepeatWrapping, ShaderLib, SRGBColorSpace, Texture, TextureLoader, Vector2 } from 'three';
import { SunSystem } from '../src/atmosphere/SunSystem';
import { createPavementMaterial } from '../src/road/PavementMaterial';
import { PavementTextures } from '../src/road/PavementTextures';
import { createRoadMaterial } from '../src/road/RoadMaterial';
import { seasonMaterial } from '../src/season/SeasonMaterial';
import { SeasonState } from '../src/season/SeasonState';

afterEach(() => vi.restoreAllMocks());

it.each(['road', 'pavement'] as const)('pools rain on exposed %s only after snow masking, without extra texture reads', surface => {
  const textures = new PavementTextures();
  const road = surface === 'road';
  const material = road ? createRoadMaterial(undefined, undefined, undefined, undefined, textures)
    : createPavementMaterial(new Vector2(), textures);
  seasonMaterial(material, new SeasonState('alpine'), surface);
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, null!);
  const source = shader.fragmentShader;
  expect(shader.uniforms.pavementWetness).toBe(textures.uniforms.pavementWetness);
  expect(source.match(/texture2D\(pavement/g)).toHaveLength(road ? 2 : 1);
  expect(source).toContain(road ? 'vec2 runoffUV = vRoadUv' : 'vec2 runoffUV = vPavementUv');
  if (road) expect(source).toMatch(/float retention = .*shoulder.*markingReflectance.*wheelTrack/);
  else expect(shader.vertexShader).not.toContain('attribute float seasonExposure');
  expect(source).toMatch(/surfaceWet \*= 1.0 - seasonalSnow.*?if \(pavementDetail > 0.5\).*?if \(surfaceWet > .*?puddle =/s);
  expect(source).toMatch(/roughnessFactor = mix\(roughnessFactor, .*puddle\)/);
  material.dispose();
});

it('updates the shared wet surface lighting without replacing uniforms or changing the sky', () => {
  const textures = new PavementTextures(), sun = new SunSystem();
  const horizon = textures.uniforms.pavementHorizon.value, original = sun.horizon.clone();
  textures.updateWeather(0.65, sun, 0);
  expect(textures.uniforms.pavementWetness.value).toBe(0.65);
  expect(horizon).toEqual(original);
  textures.updateWeather(1, sun, 1);
  expect(horizon).not.toEqual(original);
  expect(sun.horizon).toEqual(original);
  sun.setTime(1.5);
  textures.updateWeather(0, sun, 0);
  expect(textures.uniforms.pavementHorizon.value).toBe(horizon);
  expect(horizon).toEqual(sun.horizon);
  expect(textures.uniforms.pavementWetness.value).toBe(0);
});

it('adjusts relief and filtering independently without reloading texture resolution', () => {
  const pending: (() => void)[] = [];
  const load = vi.spyOn(TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    const map = new Texture<HTMLImageElement>(); pending.push(() => onLoad?.(map)); return map;
  });
  const textures = new PavementTextures(), material = new MeshStandardMaterial(); textures.attach(material);
  textures.configure(1, 8, 0, 1); pending.forEach(done => done());
  const map = textures.uniforms.pavementAsphalt.value;
  expect(textures.uniforms.pavementDetail.value).toBe(0); expect(map.anisotropy).toBe(1);
  textures.configure(1, 8, 2, 16);
  expect(textures.uniforms.pavementDetail.value).toBe(2); expect(map.anisotropy).toBe(8);
  expect(textures.uniforms.pavementAsphalt.value).toBe(map); expect(load).toHaveBeenCalledTimes(2);
  material.dispose();
});

it('shares maps, switches detail without recompiling and frees high resolution maps on downgrade', () => {
  const requests: { url: string; texture: Texture; complete: () => void }[] = [];
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation((url, onLoad) => {
    const texture = new Texture<HTMLImageElement>(); requests.push({ url, texture, complete: () => onLoad?.(texture) }); return texture;
  });
  const textures = new PavementTextures(), a = new MeshStandardMaterial(), b = new MeshStandardMaterial();
  textures.attach(a); textures.attach(b);
  textures.configure(2, 4);
  expect(requests).toHaveLength(2);
  requests.forEach(r => r.complete());
  const map = textures.uniforms.pavementAsphalt.value, dispose = vi.spyOn(map, 'dispose');
  expect(map).toBe(requests[0].texture); expect(map.anisotropy).toBe(4);
  expect(map.wrapS).toBe(RepeatWrapping); expect(map.colorSpace).toBe(SRGBColorSpace);
  textures.configure(1, 4); expect(requests).toHaveLength(2);
  textures.configure(0, 4); expect(requests).toHaveLength(4);
  requests.slice(2).forEach(r => r.complete());
  expect(dispose).toHaveBeenCalledOnce(); expect(a.version).toBe(0); expect(b.version).toBe(0);
  expect(requests[2].url).toContain('256');
  const lowDispose = vi.spyOn(textures.uniforms.pavementAsphalt.value, 'dispose');
  a.dispose(); expect(lowDispose).not.toHaveBeenCalled(); b.dispose(); expect(lowDispose).toHaveBeenCalledOnce();
});

it('does not resurrect textures after a world is disposed during loading', () => {
  const pending: (() => void)[] = [], maps: Texture[] = [];
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    const map = new Texture<HTMLImageElement>(); maps.push(map); pending.push(() => onLoad?.(map)); return map;
  });
  const textures = new PavementTextures(), material = new MeshStandardMaterial(); textures.attach(material);
  textures.configure(2, 8);
  const dispose = maps.map(map => vi.spyOn(map, 'dispose'));
  material.dispose(); pending.forEach(done => done());
  expect(maps).not.toContain(textures.uniforms.pavementAsphalt.value);
  dispose.forEach(spy => expect(spy).toHaveBeenCalledOnce());
});

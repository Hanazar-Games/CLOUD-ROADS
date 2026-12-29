import { BoxGeometry, Color, DirectionalLight, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CloudSystem } from '../src/atmosphere/CloudSystem';
import { SunSystem } from '../src/atmosphere/SunSystem';
import { PlanarReflection } from '../src/terrain/PlanarReflection';
import { VegetationMesh } from '../src/vegetation/VegetationMesh';
import { WaterMaterial } from '../src/terrain/WaterMaterial';

function setup() {
  const scene = new Scene(), camera = new PerspectiveCamera(65, 16 / 9, .1, 2000);
  scene.background = new Color(0x7799aa);
  camera.position.set(6, 9, 0);
  camera.lookAt(0, 3, -22);
  camera.updateMatrixWorld();
  const water = new WaterMaterial(), reflection = new PlanarReflection();
  const origin = { x: 0, z: 0 }, previous = new WebGLRenderTarget(1, 1);
  let current = previous, alpha = 1;
  const color = new Color(0x445566);
  const renderer = {
    xr: { enabled: true }, shadowMap: { enabled: true, autoUpdate: true, needsUpdate: true }, autoClear: false,
    getRenderTarget: () => current, setRenderTarget: (target: WebGLRenderTarget) => { current = target; },
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getClearAlpha: () => alpha, getClearColor: (out: Color) => out.copy(color),
    setClearColor: (input: Color | number, a: number) => { color.set(input); alpha = a; },
    render: vi.fn<(scene: Scene, camera: PerspectiveCamera) => void>(),
  };
  const frame = (visible = true, disabled = false, level: number | undefined = 3) => {
    if (visible) water.drawn = true;
    reflection.render(renderer as unknown as WebGLRenderer, scene, camera, water, level, origin, disabled);
  };
  return { scene, camera, reflection, renderer, frame, origin, water, previous, color };
}

describe('planar water reflection', () => {
  it('skips the mirror if all submitted water tiles are beyond the ripple or fog cutoff', () => {
    const { frame, renderer, reflection, water, camera, scene } = setup();
    reflection.configure(1, 1);
    const tile = new Mesh(new BoxGeometry(200, 1, 200), water);
    tile.geometry.computeBoundingSphere();
    function submit(z: number) {
      tile.position.set(0, 3, z);
      tile.updateMatrixWorld();
      water.onBeforeRender(renderer as unknown as WebGLRenderer, scene, camera, tile.geometry, tile);
    }
    submit(-1200);
    frame(false);
    expect(renderer.render).not.toHaveBeenCalled();
    water.uniforms.planarFog.value.y = 300;
    submit(-520);
    frame(false);
    expect(renderer.render).not.toHaveBeenCalled();
    submit(-345);
    submit(-1200);
    frame(false);
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it('excludes fog-hidden geometry without hiding nearby instances or altering the main pass on failure', () => {
    const { frame, renderer, reflection, water, scene } = setup();
    reflection.configure(1, 1);
    water.uniforms.planarFog.value.y = 420;
    const far = new Mesh(new BoxGeometry(20, 10, 10));
    far.geometry.computeBoundingSphere();
    far.position.z = -600;
    const instanced = new InstancedMesh(far.geometry, far.material, 1);
    instanced.position.z = -620;
    instanced.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 460));
    instanced.computeBoundingSphere();
    const boundary = new Mesh(far.geometry, far.material);
    boundary.position.z = -480;
    boundary.scale.setScalar(10);
    const nearChild = new Mesh(far.geometry, far.material);
    nearChild.position.z = 570;
    far.add(nearChild);
    scene.add(far, instanced, boundary);
    renderer.render.mockImplementation((_scene, mirror) => {
      expect(far.layers.test(mirror.layers)).toBe(false);
      expect(far.visible && nearChild.layers.test(mirror.layers)).toBe(true);
      expect(instanced.layers.test(mirror.layers)).toBe(true);
      expect(boundary.layers.test(mirror.layers)).toBe(true);
      throw new Error('test culling');
    });
    expect(frame).toThrow('test culling');
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    expect(far.layers.mask).toBe(1);
    expect(far.visible).toBe(true);
  });

  it('skips subpixel ground cover only in the mirror and scales the threshold with resolution', () => {
    const { frame, renderer, reflection, scene } = setup();
    const vegetation = new VegetationMesh(scene);
    vegetation.setChunk('0,0', 0, 0, new Float32Array([6, 6, 10, 1, 0, 8, 1, 6, 6, 11, 1, 0, 0, 1]));
    vegetation.update(0, 0);
    const flowers = scene.getObjectByName('vegetation-flowers')!;
    const pine = scene.getObjectByName('vegetation-pine')!;
    const reflected: boolean[] = [];
    renderer.render.mockImplementation((_scene, mirror) => {
      expect(pine.layers.test(mirror.layers)).toBe(true);
      reflected.push(flowers.layers.test(mirror.layers));
    });
    reflection.configure(1, 1);
    flowers.position.z = pine.position.z = -50;
    frame();
    flowers.position.z = pine.position.z = -150;
    frame();
    reflection.configure(2, 1);
    frame();
    expect(reflected).toEqual([true, false, true]);
    expect(flowers.layers.mask).toBe(1);
    vegetation.dispose();
  });

  it('drops cached reflections when dense fog hides the entire plane', () => {
    const { frame, renderer, reflection, water } = setup();
    reflection.configure(1, 5);
    frame();
    water.uniforms.planarFog.value.set(.5, 5, 0);
    frame();
    expect(water.uniforms.planarStrength.value).toBe(0);
    water.uniforms.planarFog.value.set(100, 550, 0);
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(2);
  });

  it('only captures visible above-water views and drops the stale image when hidden', () => {
    const { frame, renderer, reflection, water, camera } = setup();
    frame();
    reflection.configure(1, 3);
    frame(false);
    frame(true, true);
    camera.position.y = 2;
    frame();
    camera.position.y = 800;
    frame();
    camera.position.y = 9;
    camera.lookAt(0, 100, -1);
    frame();
    expect(renderer.render).not.toHaveBeenCalled();
    camera.lookAt(0, 3, -22);
    frame();
    expect(water.uniforms.planarColor.value).toBeTruthy();
    frame(false);
    expect(water.uniforms.planarColor.value).toBeNull();
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it('projects a mirrored camera, clipping at the shoreline while keeping the main camera intact', () => {
    const { camera, water, renderer, frame, reflection } = setup();
    const projection = camera.projectionMatrix.clone();
    reflection.configure(1, 3);
    frame();
    const mirror = renderer.render.mock.calls[0][1];
    expect(mirror.position.toArray()).toEqual([6, -3, 0]);
    const shore = new Vector3(1, 3, -20);
    const uv = shore.clone().applyMatrix4(water.uniforms.planarMatrix.value);
    expect(uv.x).toBeCloseTo(shore.clone().project(mirror).x);
    expect(uv.y).toBeCloseTo(shore.clone().project(mirror).y);
    expect(shore.clone().project(mirror).z).toBeCloseTo(-1);
    expect(new Vector3(1, 2, -20).project(mirror).z).toBeLessThan(-1);
    expect(new Vector3(1, 4, -20).project(mirror).z).toBeGreaterThan(-1);
    expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(camera.position.y).toBe(9);
  });

  it('keeps the entire frame inside the undistorted region even with a rolled camera', () => {
    const { camera, water, frame, reflection } = setup();
    reflection.configure(2, 1);
    camera.rotateZ(.15);
    camera.updateMatrixWorld();
    frame();
    for (const x of [-1, 1]) {
      const direction = new Vector3(x, -1, .5).unproject(camera).sub(camera.position);
      const shore = direction.multiplyScalar((3 - camera.position.y) / direction.y).add(camera.position);
      const ndc = shore.applyMatrix4(water.uniforms.planarMatrix.value);
      expect(Math.abs(ndc.x)).toBeLessThan(.91);
      expect(Math.abs(ndc.y)).toBeLessThan(.91);
      expect(ndc.z).toBeCloseTo(-1);
    }
  });

  it('reconstructs reflected object distance through the oblique projection and tracks weather visibility', () => {
    const { camera, water, renderer, frame, reflection } = setup();
    const sun = new SunSystem(), clouds = new CloudSystem('shore', sun);
    clouds.update(.1, camera, { x: 0, z: 0 }, undefined, 0, 960, 3);
    water.update(.1, sun, 0, 0, 0, 0, clouds, 'coast');
    reflection.configure(1, 2);
    frame();
    const mirror = renderer.render.mock.calls[0][1], u = water.uniforms;
    expect(u.planarDepth.value).toBe(u.planarColor.value.renderTarget.depthTexture);
    expect(u.planarDepth.value.isDepthTexture).toBe(true);
    expect(u.planarFog.value.toArray()).toEqual([clouds.fog.near, clouds.fog.far, clouds.material.uniforms.shoreMist.value.y]);
    for (const p of [new Vector3(3, 10, -27), new Vector3(52, 225, -1250)]) {
      const ndc = p.clone().applyMatrix4(u.planarMatrix.value);
      expect(ndc.applyMatrix4(u.planarInverse.value).length()).toBeCloseTo(p.distanceTo(mirror.position), 5);
    }
    reflection.dispose();
    expect(u.planarDepth.value).toBeNull();
    clouds.dispose();
  });

  it('lets the main pass allocate a missing sun shadow map before sampling it', () => {
    const { frame, renderer, reflection, scene } = setup();
    reflection.configure(1, 1);
    const light = new DirectionalLight();
    light.castShadow = true;
    scene.add(light);
    frame();
    expect(renderer.render).not.toHaveBeenCalled();
    light.shadow.map = new WebGLRenderTarget(1, 1);
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
  });

  it('throttles and releases the target, refreshing on rebase and resize', () => {
    const { frame, renderer, origin, reflection, water, camera } = setup();
    reflection.configure(1, 3);
    frame(); frame(); frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(water.uniforms.planarColor.value.image).toMatchObject({ width: 384, height: 216 });
    frame();
    origin.x = 4096;
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(3);
    camera.aspect = 9 / 16;
    camera.updateProjectionMatrix();
    frame();
    expect(water.uniforms.planarColor.value.image).toMatchObject({ width: 216, height: 384 });
    reflection.configure(2, 1);
    frame();
    expect(water.uniforms.planarColor.value.image).toMatchObject({ width: 432, height: 768 });
    const disposed = vi.fn();
    water.uniforms.planarColor.value.renderTarget.addEventListener('dispose', disposed);
    reflection.configure(0, 1);
    reflection.dispose();
    expect(water.uniforms.planarColor.value).toBeNull();
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('refreshes immediately on camera cuts or zoom, while reusing small movements', () => {
    const { frame, renderer, reflection, camera } = setup();
    reflection.configure(1, 6);
    frame();
    camera.position.x += .4;
    camera.rotateY(.01);
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    camera.rotateY(.45);
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    camera.position.z -= 65;
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(3);
    camera.fov += 25;
    camera.updateProjectionMatrix();
    frame();
    expect(renderer.render).toHaveBeenCalledTimes(4);
  });

  it('disables feedback and duplicate shadow passes, restoring all state even after a failed draw', () => {
    const { frame, renderer, scene, previous, reflection, water, color } = setup();
    const background = scene.background;
    reflection.configure(2, 1);
    renderer.render.mockImplementation(() => {
      expect(water.visible).toBe(false);
      expect(scene.background).toBeNull();
      expect(renderer.getClearAlpha()).toBe(0);
      expect(renderer.getRenderTarget()).not.toBe(previous);
      expect(renderer.shadowMap).toEqual({ enabled: true, autoUpdate: false, needsUpdate: false });
      throw new Error('test draw');
    });
    expect(frame).toThrow('test draw');
    expect(scene.background).toBe(background);
    expect(renderer.getClearAlpha()).toBe(1);
    expect(color.getHex()).toBe(0x445566);
    expect(renderer.getRenderTarget()).toBe(previous);
    expect(renderer.xr.enabled).toBe(true);
    expect(renderer.autoClear).toBe(false);
    expect(renderer.shadowMap).toEqual({ enabled: true, autoUpdate: true, needsUpdate: true });
    expect(water.visible).toBe(true);
    expect(water.uniforms.planarColor.value).toBeNull();
  });
});

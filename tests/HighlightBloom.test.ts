import { DepthTexture, HalfFloatType, UnsignedByteType, WebGLRenderTarget, type Mesh, type ShaderMaterial, type WebGLRenderer } from 'three';
import { expect, it, vi } from 'vitest';
import { HighlightBloom } from '../src/atmosphere/HighlightBloom';
import { CloudMaterial } from '../src/atmosphere/CloudMaterial';
import { SunSystem } from '../src/atmosphere/SunSystem';

function setup(hdr: boolean) {
  const bloom = new HighlightBloom(), source = new WebGLRenderTarget(1280, 720, {
    type: hdr ? HalfFloatType : UnsignedByteType, depthTexture: new DepthTexture(1280, 720),
  });
  let current = source;
  const targets: WebGLRenderTarget[] = [];
  const renderer = {
    getRenderTarget: () => current, setRenderTarget: (target: WebGLRenderTarget) => { current = target; },
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    render: vi.fn((mesh: Mesh) => {
      const { uniforms } = mesh.material as ShaderMaterial;
      expect(uniforms.image.value).not.toBe(current.texture);
      if (!targets.length) {
        expect(uniforms.image.value).toBe(source.texture);
        expect(uniforms.sceneDepth.value).toBe(source.depthTexture);
        expect(uniforms.ldr.value).toBe(!hdr);
      }
      targets.push(current);
    }),
  };
  const clouds = new CloudMaterial(new SunSystem());
  const frame = () => bloom.render(renderer as unknown as WebGLRenderer, source, clouds);
  return { bloom, source, renderer, targets, frame, clouds };
}

it('attenuates highlights at their source using the live scene fog and cabin before diffusion', () => {
  const { bloom, source, renderer, frame, clouds } = setup(true);
  frame();
  const pass = renderer.render.mock.calls[0][0].material as ShaderMaterial;
  for (const key of ['fogRange', 'nearFar', 'inverseProjection', 'cameraWorld', 'planet', 'interiorActive', 'weatherCover']) {
    expect(pass.uniforms[key]).toBe(clouds.uniforms[key]);
  }
  const extract = pass.fragmentShader.split('vec3 highlight(vec2 uv)')[1].split('void main()')[0];
  expect(extract).toContain('indoorDistance(');
  expect(extract).toContain('fogAmount(');
  expect(extract).toContain('depth >= 1.');
  bloom.dispose(); source.dispose(); clouds.dispose();
});

it.each([true, false])('diffuses highlights in reusable, depthless quarter-size targets (HDR %s)', hdr => {
  const { bloom, source, renderer, targets, frame } = setup(hdr);
  const first = frame();
  expect(renderer.getRenderTarget()).toBe(source);
  expect(targets).toHaveLength(3);
  expect(targets[2]).toBe(targets[0]);
  expect(targets[1]).not.toBe(targets[0]);
  expect(first).toBe(targets[2].texture);
  for (const target of targets) {
    expect([target.width, target.height, target.samples, target.depthBuffer]).toEqual([320, 180, 0, false]);
    expect(target.texture.type).toBe(source.texture.type);
  }
  const release = vi.fn();
  for (const target of new Set(targets)) target.addEventListener('dispose', release);
  expect(frame()).toBe(first);
  expect(release).not.toHaveBeenCalled();
  bloom.dispose(); bloom.dispose();
  expect(release).toHaveBeenCalledTimes(2);
  source.setSize(1, 1);
  expect(frame().image).toMatchObject({ width: 1, height: 1 });
  bloom.dispose(); source.dispose();
});

it('restores the original target when a draw fails', () => {
  const { bloom, source, renderer, frame } = setup(true);
  renderer.render.mockImplementationOnce(() => { throw new Error('test draw'); });
  expect(frame).toThrow('test draw');
  expect(renderer.getRenderTarget()).toBe(source);
  bloom.dispose(); source.dispose();
});

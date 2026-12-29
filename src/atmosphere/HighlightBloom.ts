import { ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { interiorShader } from '../render/InteriorVolume';
import type { CloudMaterial } from './CloudMaterial';

function createPass(source: WebGLRenderTarget, clouds: CloudMaterial) {
  const options = { depthBuffer: false, type: source.texture.type };
  const a = new WebGLRenderTarget(1, 1, options), b = new WebGLRenderTarget(1, 1, options);
  const material = new ShaderMaterial({
    name: 'HighlightBloom', toneMapped: false, depthTest: false, depthWrite: false,
    uniforms: {
      ...clouds.uniforms,
      image: { value: null }, sceneDepth: { value: null }, ldr: { value: options.type === UnsignedByteType },
      offsetUV: { value: new Vector2() }, extract: { value: true },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: /* glsl */`
      #include <packing>
      uniform sampler2D image, sceneDepth, cloudField;
      uniform vec2 offsetUV, nearFar, fogRange, mistPhase;
      uniform mat4 inverseProjection, cameraWorld;
      uniform float mistStrength, planet, weatherCover;
      uniform bool extract, ldr;
      varying vec2 vUv;
      ${interiorShader}
      ${clouds.fogShader}

      vec3 highlight(vec2 uv) {
        vec4 color = texture2D(image, uv);
        float depth = texture2D(sceneDepth, uv).r;
        float peak = max(max(color.r, color.g), color.b);
        float threshold = ldr ? .9 : 1.15;
        float knee = ldr ? .1 : .35;
        if (depth >= 1. || peak <= threshold - knee) return vec3(0.);
        vec4 view = inverseProjection * vec4(uv * 2. - 1., 1., 1.);
        vec3 direction = normalize(view.xyz / view.w);
        float reach = perspectiveDepthToViewZ(depth, nearFar.x, nearFar.y) / direction.z;
        if (reach > fogRange.x && planet != 1.) {
          vec3 ray = mat3(cameraWorld) * direction;
          float indoor = indoorDistance(cameraWorld[3].xyz, ray);
          float visibility = 1. - fogAmount(max(0., reach - indoor), ray, mistLayer(reach, ray));
          color.rgb *= visibility;
          peak *= visibility;
        }
        float excess = peak - threshold;
        float soft = clamp(excess + knee, 0., 2. * knee);
        float energy = max(excess, soft * soft / (4. * knee));
        return color.rgb * color.a * min(energy * (ldr ? 3. : 1.), 8.) / max(peak, .001);
      }

      void main() {
        vec2 d = offsetUV;
        vec3 result;
        if (extract) {
          vec2 crossUV = vec2(d.x, -d.y);
          result = (highlight(vUv + d) + highlight(vUv - d)
            + highlight(vUv + crossUV) + highlight(vUv - crossUV)) * .25;
        } else {
          result = texture2D(image, vUv).rgb * .227027;
          result += (texture2D(image, vUv + d * 1.384615).rgb + texture2D(image, vUv - d * 1.384615).rgb) * .316216;
          result += (texture2D(image, vUv + d * 3.230769).rgb + texture2D(image, vUv - d * 3.230769).rgb) * .070270;
        }
        gl_FragColor = vec4(result, 1.);
      }
    `,
  });
  return { a, b, material, quad: new FullScreenQuad(material) };
}

export class HighlightBloom {
  private pass?: ReturnType<typeof createPass>;

  render(renderer: WebGLRenderer, source: WebGLRenderTarget, clouds: CloudMaterial): Texture {
    const { a, b, material, quad } = this.pass ??= createPass(source, clouds);
    const width = Math.max(1, Math.ceil(source.width / 4)), height = Math.max(1, Math.ceil(source.height / 4));
    a.setSize(width, height); b.setSize(width, height);
    const u = material.uniforms;
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      u.extract.value = true; u.image.value = source.texture; u.sceneDepth.value = source.depthTexture;
      u.offsetUV.value.set(.25 / width, .25 / height);
      renderer.setRenderTarget(a); quad.render(renderer);
      u.extract.value = false; u.image.value = a.texture;
      u.offsetUV.value.set(1 / width, 0);
      renderer.setRenderTarget(b); quad.render(renderer);
      u.image.value = b.texture;
      u.offsetUV.value.set(0, 1 / height);
      renderer.setRenderTarget(a); quad.render(renderer);
      return a.texture;
    } finally { renderer.setRenderTarget(previous, face, mip); }
  }

  dispose(): void {
    if (!this.pass) return;
    const { a, b, material, quad } = this.pass;
    a.dispose(); b.dispose(); material.dispose(); quad.dispose();
    this.pass = undefined;
  }
}

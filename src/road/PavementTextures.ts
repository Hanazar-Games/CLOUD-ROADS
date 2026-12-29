import type { SunSystem } from '../atmosphere/SunSystem';
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, TextureLoader, type MeshStandardMaterial, type Texture } from 'three';

const urls = {
  low: [new URL('./textures/asphalt-256.webp', import.meta.url).href, new URL('./textures/concrete-256.webp', import.meta.url).href],
  high: [new URL('./textures/asphalt-2048.webp', import.meta.url).href, new URL('./textures/concrete-2048.webp', import.meta.url).href],
};
const placeholder = (value: number) => {
  const texture = new DataTexture(new Uint8Array([value, value, value, 128]), 1, 1);
  texture.colorSpace = SRGBColorSpace; texture.needsUpdate = true; return texture;
};

export class PavementTextures {
  readonly uniforms = {
    pavementAsphalt: { value: placeholder(79) as Texture }, pavementConcrete: { value: placeholder(137) as Texture },
    pavementDetail: { value: 0 }, pavementWetness: { value: 0 },
    pavementHorizon: { value: new Color() }, pavementZenith: { value: new Color() },
  };
  private users = 0;
  private quality = '';
  private pending: Texture[] = [];
  private generation = 0;
  private anisotropy = 1;

  updateWeather(wetness: number, sun: SunSystem, cover: number): void {
    this.uniforms.pavementWetness.value = wetness;
    this.uniforms.pavementHorizon.value.copy(sun.horizon).lerp(sun.haze, cover).multiplyScalar(1 - cover * 0.32);
    this.uniforms.pavementZenith.value.copy(sun.zenith).lerp(sun.ambient, cover).multiplyScalar(1 - cover * 0.48);
  }

  attach(material: MeshStandardMaterial): void {
    this.users++;
    const release = () => {
      material.removeEventListener('dispose', release);
      if (--this.users) return;
      this.generation++; this.quality = '';
      for (const texture of [...this.pending, this.uniforms.pavementAsphalt.value, this.uniforms.pavementConcrete.value]) texture.dispose();
      this.pending = [];
    };
    material.addEventListener('dispose', release);
  }

  configure(detail: number, maxAnisotropy: number, relief = detail, filtering = detail > 0 ? 8 : 2): void {
    this.uniforms.pavementDetail.value = Math.max(0, Math.min(2, Number.isFinite(relief) ? relief : 0));
    this.anisotropy = Math.max(1, Math.min(Number.isFinite(filtering) ? filtering : 1, maxAnisotropy));
    for (const texture of [...this.pending, this.uniforms.pavementAsphalt.value, this.uniforms.pavementConcrete.value]) {
      if (texture.anisotropy !== this.anisotropy) { texture.anisotropy = this.anisotropy; texture.needsUpdate = true; }
    }
    const quality = detail > 0 ? 'high' : 'low';
    if (quality === this.quality) return;
    this.quality = quality;
    const generation = ++this.generation;
    for (const texture of this.pending) texture.dispose();
    this.pending = [];
    let ready = 0;
    const complete = () => {
      if (generation !== this.generation || ++ready !== 2) return;
      this.uniforms.pavementAsphalt.value.dispose(); this.uniforms.pavementConcrete.value.dispose();
      [this.uniforms.pavementAsphalt.value, this.uniforms.pavementConcrete.value] = this.pending;
      this.pending = [];
    };
    const failed = () => {
      if (generation !== this.generation) return;
      this.generation++; this.quality = '';
      for (const texture of this.pending) texture.dispose();
      this.pending = [];
    };
    this.pending = urls[quality].map(url => {
      const texture = new TextureLoader().load(url, complete, undefined, failed);
      texture.colorSpace = SRGBColorSpace; texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter;
      texture.anisotropy = this.anisotropy; texture.generateMipmaps = true;
      return texture;
    });
  }
}

export const pavementPars = `
  #define WET_PAVEMENT
  uniform sampler2D pavementAsphalt;
  uniform sampler2D pavementConcrete;
  uniform float pavementDetail, pavementWetness;
  uniform vec3 pavementHorizon, pavementZenith;
  float pavementRelief(vec4 texel, vec2 uv) {
    return (texel.a - 0.5) * 0.004 * (1.0 - smoothstep(0.008, mix(0.035, 0.09, step(1.5, pavementDetail)), length(fwidth(uv))));
  }
  // Both the road distance cycle and the access pavement origin wrap at multiples of 40 m.
  float pavementNoise(vec2 uv, vec2 cells) {
    vec2 grid = uv * (cells / 40.0);
    vec2 f = fract(grid);
    f = f * f * (3.0 - 2.0 * f);
    vec4 corners = mod(floor(grid).xyxy + vec4(0., 0., 1., 1.), cells.xyxy);
    vec4 h = fract(corners.xzxz * .1031 + corners.yyww * .11369);
    h = fract(h * (h + 33.33) * (h + h));
    return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
  }
`;

export const pavementNormal = `
  #include <normal_fragment_maps>
  float puddle = 0.0;
  if (pavementDetail > 0.5) {
    float footprint = length(fwidth(runoffUV));
    if (surfaceWet > .35 && footprint < .55) {
      float level = smoothstep(.989, .999, dot(normal, viewMatrix[1].xyz));
      float basin = mix(pavementNoise(runoffUV, vec2(37., 19.)), pavementNoise(runoffUV, vec2(113., 71.)), .36);
      if (pavementDetail > 1.5 && footprint < .12) {
        float ripple = pavementNoise(runoffUV, vec2(283., 223.)) - .5;
        basin += .16 * ripple * (1.0 - smoothstep(.035, .12, footprint));
      }
      basin += .22 * (.5 - surfaceTexel.a);
      puddle = retention * level * (1.0 - smoothstep(.12, .55, footprint))
        * smoothstep(.35, .78, surfaceWet) * smoothstep(.83, .98, basin + .4 * surfaceWet);
    }
    roughnessFactor = mix(roughnessFactor, .25, puddle);
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    vec3 rx = cross(py, normal), ry = cross(normal, px);
    float det = dot(px, rx);
    vec3 reliefNormal = abs(det) * normal - sign(det) * (1.0 - .94 * puddle) * (dFdx(surfaceRelief) * rx + dFdy(surfaceRelief) * ry);
    if (dot(reliefNormal, reliefNormal) > 1e-12) normal = normalize(reliefNormal);
  }
  if (surfaceWet > 0.0) {
    float incidence = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float grazing = 1.0 - incidence;
    vec3 reflectedSky = mix(pavementHorizon, pavementZenith, smoothstep(0.0, 0.65, incidence));
    float film = pavementDetail > 0.5 ? .74 + .78 * puddle : 1.0;
    totalEmissiveRadiance += reflectedSky * surfaceWet * film * (0.014 + 0.23 * grazing * grazing * grazing * grazing);
  }
`;

export const pavementRoughness = `
  #include <roughnessmap_fragment>
  surfaceWet *= clamp(1.15 - surfaceTexel.a * 0.46, 0.0, 1.0);
  diffuseColor.rgb *= 1.0 - 0.26 * surfaceWet;
  float wetGloss = pavementDetail > 0.5 ? .47 : .63;
  roughnessFactor = clamp((roughnessFactor - wetGloss * surfaceWet) * mix(0.91, 1.04, surfaceTexel.a), 0.16, 1.0);
`;

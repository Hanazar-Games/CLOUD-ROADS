import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector4, type MeshStandardMaterial } from 'three';
import { createRng } from '../world/WorldSeed';

export const surfaceDetail = { value: 1 };
const tile = { value: null as DataTexture | null };
let requested = false;

// Each tile packs normal XY, roughness and stone height into one mipmapped lookup.
function makeTile(): DataTexture {
  const rng = createRng(0xc14d), size = 128, cells = 21;
  const sites = Array.from({ length: cells * cells }, () => ({ x: rng(), y: rng(), shade: rng() }));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x * cells / size, v = y * cells / size;
    let first = Infinity, second = Infinity, shade = 0;
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
      const site = sites[((j + cells) % cells) * cells + (i + cells) % cells];
      const d = (u - i - site.x) ** 2 + (v - j - site.y) ** 2;
      if (d < first) { second = first; first = d; shade = site.shade; }
      else second = Math.min(second, d);
    }
    const k = 4 * (y * size + x), grain = rng();
    const bevel = .28 + .72 * Math.min(1, (second - first) * 5.5);
    data[k + 2] = 255 * (.85 * grain + .15 * (1 - shade));
    data[k + 3] = 255 * (.16 * grain + (.28 + .56 * shade) * bevel * (1 - .34 * first));
  }
  const height = (x: number, y: number) => data[4 * (((y + size) % size) * size + (x + size) % size) + 3];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = 4 * (y * size + x);
    data[k] = Math.round((255 + height(x - 1, y) - height(x + 1, y)) / 2);
    data[k + 1] = Math.round((255 + height(x, y - 1) - height(x, y + 1)) / 2);
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function setSurfaceDetail(strength: number): void {
  surfaceDetail.value = Number.isFinite(strength) ? Math.min(1.5, Math.max(0, strength)) : 0;
  if (requested && surfaceDetail.value) tile.value ??= makeTile();
}

export function disposeSurfaceDetail(): void {
  tile.value?.dispose();
  tile.value = null;
  requested = false;
  surfaceDetail.value = 1;
}

// Tiling across and along the part, normal strength, colour contrast.
const finishes = {
  ballast: new Vector4(1, 1, 1.18, 1),
  concrete: new Vector4(2, 2, .18, .24),
  steel: new Vector4(5, .45, .16, .08),
  paint: new Vector4(2.5, 1.8, .055, .025),
};

export function detailSurface(material: MeshStandardMaterial, kind: keyof typeof finishes, section?: number): void {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    requested = true;
    if (surfaceDetail.value) tile.value ??= makeTile();
    shader.uniforms.surfaceDetail = surfaceDetail;
    shader.uniforms.surfaceTile = tile;
    shader.uniforms.surfaceFinish = { value: finishes[kind] };
    shader.uniforms.sectionOrigin = { value: (section ?? 0) % 1 };
    shader.vertexShader = `uniform float sectionOrigin; uniform vec4 surfaceFinish; varying vec2 vSurfaceUv;
      ${shader.vertexShader}`.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 localSurface = position;
      #ifdef USE_INSTANCING
        ${section === undefined
          ? 'localSurface *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));'
          : 'localSurface = (instanceMatrix * vec4(position, 1.)).xyz; localSurface.x += sectionOrigin;'}
      #endif
      vSurfaceUv = (localSurface.xz + localSurface.y * vec2(.81, .54)) * surfaceFinish.xy;
    `);
    shader.fragmentShader = `uniform float surfaceDetail; uniform sampler2D surfaceTile;
      uniform vec4 surfaceFinish; varying vec2 vSurfaceUv;
      ${shader.fragmentShader}`.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      if (surfaceDetail > 0.) {
        vec4 micro = texture2D(surfaceTile, vSurfaceUv);
        float amount = surfaceDetail * (1. - smoothstep(25., 85., vViewPosition.z));
        float tone = mix(micro.b, micro.a, surfaceFinish.w);
        diffuseColor.rgb *= 1. + (tone - .5) * surfaceFinish.w * amount;
        roughnessFactor = clamp(roughnessFactor + (micro.b - .5) * .32 * amount, .12, 1.);
        vec3 a = cross(dFdy(-vViewPosition), normal), b = cross(normal, dFdx(-vViewPosition));
        vec2 du = dFdx(vSurfaceUv), dv = dFdy(vSurfaceUv);
        vec3 t = a * du.x + b * dv.x, s = a * du.y + b * dv.y;
        float scale = inversesqrt(max(1e-20, max(dot(t,t), dot(s,s))));
        vec2 slope = (micro.rg * 2. - 1.) * surfaceFinish.z * amount;
        normal = normalize(normal + scale * (t * slope.x + s * slope.y));
      }
    `);
  };
  material.customProgramCacheKey = () => key + (section === undefined ? ':part-detail' : ':track-detail');
}

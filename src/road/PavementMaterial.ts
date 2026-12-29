import { MeshStandardMaterial, type Vector2 } from 'three';
import { PavementTextures, pavementNormal, pavementPars, pavementRoughness } from './PavementTextures';

export function createPavementMaterial(origin: Vector2, textures = new PavementTextures()): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  textures.attach(material);
  material.onBeforeCompile = shader => {
    const masked = material.defines?.PAVEMENT_EXPOSURE;
    Object.assign(shader.uniforms, textures.uniforms, { pavementOrigin: { value: origin } });
    shader.vertexShader = `uniform vec2 pavementOrigin; varying vec2 vPavementUv;
      ${masked ? 'attribute float seasonExposure; varying float vSeasonExposure;' : ''}
      ${shader.vertexShader}`.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vPavementUv = position.xz + pavementOrigin;
      ${masked ? 'vSeasonExposure = seasonExposure;' : ''}
    `);
    shader.fragmentShader = `varying vec2 vPavementUv;
      ${masked ? 'varying float vSeasonExposure;' : ''}
      ${pavementPars}\n${shader.fragmentShader}`.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec4 surfaceTexel = texture2D(pavementAsphalt, vPavementUv * 0.5);
      diffuseColor.rgb = surfaceTexel.rgb;
      float surfaceWet = pavementWetness;
      ${masked ? 'surfaceWet *= vSeasonExposure;' : ''}
      float surfaceRelief = pavementRelief(surfaceTexel, vPavementUv);
      vec2 runoffUV = vPavementUv;
      float retention = 1.0;
    `).replace('#include <roughnessmap_fragment>', pavementRoughness).replace('#include <normal_fragment_maps>', pavementNormal);
  };
  material.customProgramCacheKey = () => 'cloud-roads-pavement';
  return material;
}

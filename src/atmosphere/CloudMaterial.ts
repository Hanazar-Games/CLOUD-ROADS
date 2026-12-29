import { Matrix4, ShaderMaterial, Vector2 } from 'three';
import { CLOUD_BASE, CLOUD_RELIEF, CLOUD_TILE, CLOUD_TOP } from './CloudField';
import type { SunSystem } from './SunSystem';
import { visualShader } from './VisualShader';
import { VisualEffects } from './VisualEffects';
import { skyShader } from './SkyShader';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { InteriorVolume, interiorShader } from '../render/InteriorVolume';

const fxaa = FXAAShader.fragmentShader.slice(FXAAShader.fragmentShader.indexOf('#define EDGE_STEP_COUNT'), FXAAShader.fragmentShader.lastIndexOf('void main()'));

const fogShader = /* glsl */`
  const float cloudTile = ${CLOUD_TILE.toFixed(1)};
  vec3 fieldAt(vec2 point) { return texture2D(cloudField, point / cloudTile).rgb; }

  float mistLayer(float distance, vec3 ray) {
    if (mistStrength < 0.001) return 1.0;
    float reach = min(distance, min(fogRange.y, 1200.0));
    vec3 a = fieldAt((mistPhase + ray.xz * reach * 0.25) * 8.0);
    vec3 b = fieldAt((mistPhase + ray.xz * reach * 0.75) * 16.0);
    float eddies = clamp((a.r + b.b - 1.0) * 2.0, -1.0, 1.0);
    float layer = clamp(exp(-max(0.0, ray.y) * reach * 0.003), 0.45, 1.0);
    return mix(1.0, layer * (1.0 + eddies * 0.16), mistStrength);
  }

  float fogAmount(float distance, vec3 ray, float mist) {
    if (planet == 1.0) return 0.0;
    float linearFog = smoothstep(fogRange.x, fogRange.y, distance);
    float extinction = 1.0 - exp(-3.912 * max(0.0, distance - fogRange.x) / max(0.5, fogRange.y - fogRange.x));
    float base = mix(linearFog, extinction, 1.0 - smoothstep(0.5, 2.0, fogRange.x));
    float falloff = clamp(ray.y * min(distance, fogRange.y) * 0.003, -1.2, 1.2);
    float layer = abs(falloff) < 0.01 ? 1.0 : (1.0 - exp(-falloff)) / falloff;
    return 1.0 - pow(max(0.0, 1.0 - base), mix(1.0, layer, weatherCover) * mist);
  }
`;

export class CloudMaterial extends ShaderMaterial {
  readonly fogShader = fogShader;

  constructor(sun: SunSystem, interior = new InteriorVolume(), effects = new VisualEffects()) {
    super({
      name: 'CloudSea', depthTest: false, depthWrite: false,
      uniforms: {
        ...interior.uniforms, ...effects.uniforms,
        sceneColor: { value: null }, sceneDepth: { value: null }, cloudField: { value: null },
        inverseProjection: { value: new Matrix4() }, cameraWorld: { value: new Matrix4() },
        phase: { value: new Vector2() }, altitude: { value: 0 },
        mistPhase: { value: new Vector2() }, mistStrength: { value: 0 }, tunnelMist: { value: 0 }, shoreMist: { value: new Vector2() },
        nearFar: { value: new Vector2(0.5, 7000) }, fogRange: { value: new Vector2(1000, 1950) },
        planet: { value: 0 }, cloudsEnabled: { value: true }, immersion: { value: 0 },
        antialias: { value: true }, pixelSize: { value: new Vector2(1, 1) }, cloudSteps: { value: 20 },
        cloudShade: { value: 0 }, weatherCover: { value: 0 }, nightAmount: { value: 0 },
        sunDirection: { value: sun.direction }, sunColor: { value: sun.sunColor }, solar: { value: sun.light },
        zenithColor: { value: sun.zenith }, horizonColor: { value: sun.horizon },
        hazeColor: { value: sun.haze }, ambientColor: { value: sun.ambient },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        #include <packing>
        varying vec2 vUv;
        uniform sampler2D sceneColor, sceneDepth, cloudField;
        uniform mat4 inverseProjection, cameraWorld;
        uniform vec2 phase, nearFar, fogRange;
        uniform float altitude;
        uniform vec2 mistPhase, shoreMist;
        uniform float mistStrength, tunnelMist;
        uniform bool cloudsEnabled;
        uniform bool antialias;
        uniform vec2 pixelSize;
        uniform float cloudSteps, cloudShade;
        ${fxaa}
        ${skyShader}
        ${interiorShader}
        const float cloudBase = ${CLOUD_BASE.toFixed(1)};
        const float cloudTop = ${CLOUD_TOP.toFixed(1)};
        const float cloudRelief = ${CLOUD_RELIEF.toFixed(1)};

        ${fogShader}

        float densityAt(vec2 point, float height) {
          vec3 field = fieldAt(point);
          float top = cloudTop + (field.g - 0.5) * cloudRelief + (field.b - 0.5) * 48.0;
          float banks = smoothstep(mix(0.46, 0.2, weatherCover), mix(0.64, 0.4, weatherCover), field.r * 0.65 + field.g * 0.35);
          return smoothstep(cloudBase, cloudBase + 100.0, height)
            * (1.0 - smoothstep(top - 90.0, top, height)) * banks;
        }

        ${visualShader}

        void main() {
          vec3 scene = antialias ? ApplyFXAA(sceneColor, pixelSize, vUv).rgb : texture2D(sceneColor, vUv).rgb;
          vec4 view = inverseProjection * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 direction = normalize(view.xyz / view.w);
          vec3 ray = mat3(cameraWorld) * direction;
          float depth = texture2D(sceneDepth, vUv).x;
          float distanceToScene = depth < 1.0
            ? -perspectiveDepthToViewZ(depth, nearFar.x, nearFar.y) / -direction.z : 1e8;
          vec3 point = direction * min(distanceToScene, nearFar.y * 2.);
          float indoor = indoorDistance(cameraWorld[3].xyz, ray);
          scene = cameraBlur(scene, point, interiorActive ? -(indoor + .12) * direction.z : 0.);
          scene *= localShadow(point);
          vec3 gradient = skyGradient(ray);
          vec3 haze = mix(gradient, ambientColor * 0.7 + sunColor * 0.14, immersion);
          float mist = mistLayer(distanceToScene, ray);
          if (cloudsEnabled && cloudShade > 0.0 && distanceToScene < fogRange.y && distanceToScene > indoor + 3.0) {
            float height = altitude + ray.y * distanceToScene;
            if (height < cloudBase) {
              float layer = cloudBase + 150.0;
              vec2 projected = phase + ray.xz * distanceToScene + sunDirection.xz * ((layer - height) / sunDirection.y);
              float shade = cloudShade * densityAt(projected, layer) * smoothstep(3.0, 12.0, distanceToScene - indoor);
              scene *= 1.0 - vec3(1.0, 0.91, 0.76) * shade * smoothstep(0.0, 100.0, cloudBase - height);
            }
          }
          scene = depth >= 1.0 ? mix(skyColor(ray, gradient, haze), haze, 1.0 - smoothstep(0.5, 2.0, fogRange.x))
            : mix(scene, haze, fogAmount(max(0.0, distanceToScene - indoor), ray, mist));
          if (tunnelMist > .001 && depth < 1.0) {
            float veil = tunnelMist * smoothstep(25.0, 320.0, distanceToScene - indoor);
            scene = mix(scene, vec3(.12, .15, .18), .26 * veil);
          }
          if (shoreMist.y > .001 && distanceToScene > indoor + 12.0) {
            float reach = min(distanceToScene, min(fogRange.y, 850.0));
            float level = shoreMist.x + 5.0 - altitude;
            float span = ray.y * reach;
            float t = reach * clamp((level * span + 32.) / (span * span + 64.), 0., 1.);
            vec3 bank = fieldAt((mistPhase + ray.xz * t) * 8.0);
            float height = 8.0 + bank.b * 13.0;
            float band = 1.0 - smoothstep(1., height, abs(level - t * ray.y));
            float path = min(reach, height / max(.01, abs(ray.y)));
            float vapor = shoreMist.y * band * smoothstep(12., 270., path - indoor) * (.25 + bank.r);
            float rim = pow(max(dot(ray, sunDirection), 0.), 8.) * (1.0 - weatherCover);
            scene = mix(scene, haze + sunColor * solar.x * rim * .12, vapor);
          }
          vec4 clouds = vec4(0.0);
          if (cloudsEnabled && immersion < 0.995) {
            float start = 0.0, end = min(distanceToScene, mix(6500.0, min(6500.0, fogRange.y), weatherCover));
            if (abs(ray.y) > 0.0001) {
              float baseHit = (cloudBase - altitude) / ray.y;
              float topHit = (cloudTop + cloudRelief * 0.5 + 24.0 - altitude) / ray.y;
              start = max(0.0, min(baseHit, topHit));
              end = min(end, max(baseHit, topHit));
            } else if (altitude < cloudBase || altitude > cloudTop + cloudRelief * 0.5 + 24.0) end = 0.0;
            start = max(start, indoor);
            float stepSize = max(0.0, end - start) / cloudSteps;
            float silver = pow(max(dot(ray, sunDirection), 0.0), 12.0);
            for (int i = 0; i < 32; i++) {
              if (float(i) >= cloudSteps || stepSize <= 0.0 || clouds.a > 0.995) break;
              float t = start + (float(i) + 0.5) * stepSize;
              float height = altitude + ray.y * t;
              vec2 point = phase + ray.xz * t;
              float density = densityAt(point, height);
              if (density < 0.001) continue;
              float opacity = (1.0 - exp(-density * stepSize * 0.009))
                * smoothstep(0.0, 35.0, t)
                * (1.0 - smoothstep(4000.0, 6500.0, t));
              float layer = clamp((height - cloudBase) / (cloudTop - cloudBase), 0.0, 1.0);
              vec3 color = ambientColor * mix(0.24, 0.46, layer);
              if (solar.x > 0.0) {
                float shadow = densityAt(point + sunDirection.xz * 60.0, height + sunDirection.y * 60.0)
                  + densityAt(point + sunDirection.xz * 180.0, height + sunDirection.y * 180.0) * 1.4;
                float light = exp(-shadow * 1.65);
                color += sunColor * (light * 0.8 + silver * (1.0 - density * 0.6) * 0.22) * solar.x * (1.0 - weatherCover * 0.75);
              }
              float air = fogAmount(max(0.0, t - indoor), ray, mist);
              color = mix(color, haze, max(air, immersion));
              clouds.rgb += (1.0 - clouds.a) * opacity * color;
              clouds.a += (1.0 - clouds.a) * opacity;
            }
          }
          vec3 shafts = lightShafts(ray, distanceToScene, indoor) * (1. - clouds.a * .94);
          gl_FragColor = vec4(clouds.rgb + scene * (1.0 - clouds.a) + shafts, 1.0);
          if (glow > 0.) gl_FragColor.rgb += glow * (1. - clouds.a) * texture2D(bloomMap, vUv).rgb;
          #include <tonemapping_fragment>
          gl_FragColor.rgb = filmGrade(gl_FragColor.rgb, vUv);
          #include <colorspace_fragment>
        }
      `,
    });
  }
}

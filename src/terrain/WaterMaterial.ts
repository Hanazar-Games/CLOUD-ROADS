import { Color, ShaderMaterial, Vector2, Vector3 } from 'three';
import { CLOUD_BASE, CLOUD_TILE } from '../atmosphere/CloudField';
import type { WaterField } from './WaterField';
import type { CloudSystem } from '../atmosphere/CloudSystem';
import type { SunSystem } from '../atmosphere/SunSystem';

export class WaterMaterial extends ShaderMaterial {
  constructor() {
    super({
      name: 'ShoreWater',
      uniforms: {
        field: { value: null }, cloudPhase: { value: new Vector2() }, cloudCover: { value: -1 },
        origin: { value: new Vector2() }, time: { value: 0 }, rain: { value: 0 }, swell: { value: 0 }, river: { value: 0 },
        sky: { value: new Color() }, horizon: { value: new Color() }, sunlight: { value: new Color() },
        sunDirection: { value: new Vector3() }, daylight: { value: 1 },
      },
      vertexShader: /* glsl */`
        uniform vec2 origin;
        uniform float time, swell;
        varying vec2 swellSlope;
        varying vec2 point;
        varying float depth;
        varying vec3 eye;
        void main() {
          depth = position.y;
          vec4 p = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
          point = p.xz + origin;
          vec2 k = point * (6.2831853 / 4096.);
          vec3 phase = vec3(dot(k, vec2(47., 12.)), dot(k, vec2(78., -39.)), dot(k, vec2(83., 71.)))
            - time * vec3(.85, 1.15, 1.28);
          float strength = swell * smoothstep(.35, 4., depth) * (1. - smoothstep(340., 720., length(cameraPosition.xz - p.xz)));
          vec3 amplitude = strength * vec3(.52, .29, .19);
          float swash = swell * (1. - smoothstep(.0, 1.6, abs(depth)))
            * (.11 * sin(phase.x) + .06 * sin(phase.z));
          p.y += dot(amplitude, sin(phase)) + swash;
          depth += swash;
          vec3 gradient = amplitude * cos(phase) * (-6.2831853 / 4096.);
          swellSlope = vec2(dot(gradient, vec3(47., 78., 83.)), dot(gradient, vec3(12., -39., 71.)));
          eye = cameraPosition - p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D field;
        uniform vec2 cloudPhase;
        uniform float cloudCover;
        uniform float time, rain, daylight, swell, river;
        varying vec2 swellSlope;
        uniform vec3 sky, horizon, sunlight, sunDirection;
        varying vec2 point;
        varying float depth;
        varying vec3 eye;
        void main() {
          float footprint = length(fwidth(point));
          if (depth <= 0.0) discard;
          vec3 view = normalize(eye);
          vec2 uv = (point + vec2(0., river * time * .86)) / 4096.;
          vec2 drift = time * mix(vec2(.0027, .0011), vec2(.00035, -.00072), river);
          vec3 current = texture2D(field, uv * 5. - drift).rgb - .5;
          vec3 wind = texture2D(field, uv * vec2(31., 13.) + current.rb * .14 - drift * 3.).rgb - .5;
          vec3 ripple = texture2D(field, uv * vec2(149., 59.) + wind.br * .21 + drift.yx * 5.).rgb - .5;
          vec2 fine = texture2D(field, uv * vec2(603., 281.) + ripple.br * .12 - drift * 14.).rb - .5;
          vec2 capillary = texture2D(field, mat2(1791., 543., -273., 857.) * uv + fine * .16 + drift * 38.).rb - .5;
          vec2 slope = current.rb * .04 + wind.br * .13 * (1. - smoothstep(2., 12., footprint))
            + ripple.rb * .21 * (1. - smoothstep(.35, 2., footprint))
            + fine * (.16 + rain * .23) * (1. - smoothstep(.09, .55, footprint))
            + capillary * (.15 + rain * .12) * (1. - smoothstep(.025, .18, footprint));
          slope = swellSlope + slope * (.56 + .56 * swell);
          vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
          vec3 reflection = reflect(-view, n);
          float fresnel = .043 + .91 * pow(1. - clamp(dot(view, n), 0., 1.), 4.65);
          vec3 shallow = mix(vec3(.105, .45, .365), vec3(.13, .36, .28), river);
          vec3 deep = mix(vec3(.009, .096, .14), vec3(.014, .115, .108), river);
          vec3 sand = mix(vec3(.48, .47, .29), vec3(.32, .31, .19), river);
          vec3 water = mix(sand, shallow, smoothstep(0., 1.9, depth));
          water = mix(water, deep, smoothstep(.5, 12., depth + current.b * 2.)) * daylight * (1. + .27 * current.r);
          float shafts = 1. - smoothstep(.0, .08, abs(ripple.g - wind.b * .45 + .15));
          water += sunlight * shafts * .045 * (1. - smoothstep(.8, 3.2, depth)) * (1. - smoothstep(.05, .45, footprint));
          vec3 reflected = mix(horizon, sky, smoothstep(0.0, 0.7, reflection.y));
          if (cloudCover >= 0. && view.y > .15) {
            float height = ${CLOUD_BASE.toFixed(1)} + 150. - (cameraPosition.y - eye.y);
            vec3 reflectedSky = mix(vec3(-view.x, view.y, -view.z), reflection, .28);
            vec2 hit = cloudPhase - eye.xz + reflectedSky.xz * (height / max(.15, reflectedSky.y));
            vec2 noise = texture2D(field, hit / ${CLOUD_TILE.toFixed(1)}).rg;
            float coverage = .62 * smoothstep(.39, .7, dot(noise, vec2(.65, .35)) + cloudCover * .25);
            vec3 lit = horizon * .6 + sunlight * .17;
            reflected = mix(reflected, lit, coverage * smoothstep(.15, .48, view.y) * smoothstep(0., 180., height));
          }
          vec3 color = mix(water, reflected, fresnel);
          float glint = max(dot(reflection, sunDirection), 0.0);
          color += sunlight * (.05 * pow(glint, 60.) + 2.4 * pow(glint, 1100.));
          float wash = depth + wind.r * .38 + ripple.b * .22 + sin(time * 1.35 + current.b * 7.) * .11;
          float crest = fract(wash * .85 + time * .19 + current.r * .43);
          float breaker = smoothstep(.56, .95, crest) * (1. - smoothstep(.95, 1., crest)) * (1. - smoothstep(.4, 2.2, depth));
          float lace = clamp(.6 + ripple.r * 1.4 + fine.r * 1.15 + capillary.y * .55, .0, 1.);
          float foam = (1. - smoothstep(.04, .32, wash)) + breaker * .92;
          foam += smoothstep(.11, .24, length(swellSlope + wind.rb * .16)) * smoothstep(.68, .95, ripple.r + .5);
          color = mix(vec3(.28,.22,.13) * daylight, color, smoothstep(0., .14, depth));
          color = mix(color, vec3(.79, .91, .94) * daylight, clamp(foam * lace * min(1., 1.8 * swell), 0., 1.));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  update(dt: number, sun: SunSystem, cover: number, rain: number, originX: number, originZ: number, clouds: CloudSystem, kind: WaterField['kind']): void {
    const u = this.uniforms;
    u.field.value = clouds.texture;
    u.cloudPhase.value.copy(clouds.material.uniforms.phase.value);
    u.cloudCover.value = clouds.material.uniforms.cloudsEnabled.value ? cover : -1;
    u.time.value += dt;
    u.origin.value.set(originX % 4096, originZ % 4096);
    u.rain.value = rain;
    u.river.value = Number(kind === 'river');
    u.swell.value = (kind === 'ocean' ? .76 : kind === 'coast' ? .5 : kind === 'river' ? .16 : .1) * (1 + .65 * rain + .2 * cover);
    u.sky.value.copy(sun.zenith).lerp(sun.ambient, cover).multiplyScalar(1 - cover * .5);
    u.horizon.value.copy(sun.horizon).lerp(sun.haze, cover).multiplyScalar(.9 - cover * .3);
    u.sunDirection.value.copy(sun.direction);
    u.sunlight.value.copy(sun.sunColor).multiplyScalar(sun.light.x * (1 - cover));
    u.daylight.value = (.04 + .66 * (1 - sun.night) + sun.light.x * .1) * (1 - cover * .46);
  }
}

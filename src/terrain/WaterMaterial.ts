import { Color, ShaderMaterial, Vector2, Vector3 } from 'three';
import { CLOUD_BASE, CLOUD_TILE } from '../atmosphere/CloudField';
import type { CloudSystem } from '../atmosphere/CloudSystem';
import type { SunSystem } from '../atmosphere/SunSystem';

export class WaterMaterial extends ShaderMaterial {
  constructor() {
    super({
      name: 'ShoreWater',
      uniforms: {
        field: { value: null }, cloudPhase: { value: new Vector2() }, cloudCover: { value: -1 },
        origin: { value: new Vector2() }, time: { value: 0 }, rain: { value: 0 },
        sky: { value: new Color() }, horizon: { value: new Color() }, sunlight: { value: new Color() },
        sunDirection: { value: new Vector3() }, daylight: { value: 1 },
      },
      vertexShader: /* glsl */`
        uniform vec2 origin;
        varying vec2 point;
        varying float depth;
        varying vec3 eye;
        void main() {
          depth = position.y;
          vec4 p = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
          point = p.xz + origin;
          eye = cameraPosition - p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D field;
        uniform vec2 cloudPhase;
        uniform float cloudCover;
        uniform float time, rain, daylight;
        uniform vec3 sky, horizon, sunlight, sunDirection;
        varying vec2 point;
        varying float depth;
        varying vec3 eye;
        void main() {
          float footprint = length(fwidth(point));
          if (depth <= 0.0) discard;
          vec3 view = normalize(eye);
          vec2 uv = point / 4096.;
          vec2 drift = time * vec2(.0027, .0011);
          vec3 swell = texture2D(field, uv * 5. - drift).rgb - .5;
          vec3 wind = texture2D(field, uv * vec2(31., 13.) + swell.rb * .14 - drift * 3.).rgb - .5;
          vec3 ripple = texture2D(field, uv * vec2(149., 59.) + wind.br * .21 + drift.yx * 5.).rgb - .5;
          vec2 fine = texture2D(field, uv * vec2(463., 263.) + ripple.br * .17 - drift * 14.).rb - .5;
          vec2 slope = swell.rb * .04 + wind.br * .13 * (1. - smoothstep(2., 12., footprint))
            + ripple.rb * .21 * (1. - smoothstep(.35, 2., footprint))
            + fine * (.16 + rain * .3) * (1. - smoothstep(.09, .55, footprint));
          vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
          vec3 reflection = reflect(-view, n);
          float fresnel = 0.08 + 0.85 * pow(1.0 - clamp(dot(view, n), 0.0, 1.0), 4.0);
          vec3 shallow = vec3(.105, .45, .365);
          vec3 deep = vec3(.009, .096, .14);
          vec3 water = mix(shallow, deep, smoothstep(0., 11., depth + swell.b * 2.)) * daylight * (1. + .27 * swell.r);
          vec3 reflected = mix(horizon, sky, smoothstep(0.0, 0.7, reflection.y));
          if (cloudCover >= 0. && reflection.y > .08) {
            float height = ${CLOUD_BASE.toFixed(1)} + 150. - (cameraPosition.y - eye.y);
            vec2 hit = cloudPhase - eye.xz + reflection.xz * (height / reflection.y);
            vec2 noise = texture2D(field, hit / ${CLOUD_TILE.toFixed(1)}).rg;
            float coverage = smoothstep(.46, .64, dot(noise, vec2(.65, .35)) + cloudCover * .25);
            vec3 lit = horizon * .6 + sunlight * .17;
            reflected = mix(reflected, lit, coverage * smoothstep(.08, .33, reflection.y) * smoothstep(0., 180., height));
          }
          vec3 color = mix(water, reflected, fresnel);
          float glint = max(dot(reflection, sunDirection), 0.0);
          color += sunlight * (.075 * pow(glint, 55.) + 1.9 * pow(glint, 670.));
          float wash = depth + wind.r * .55 + ripple.b * .32 + sin(time * 1.8 + swell.b * 7.) * .12;
          float foam = (1.0 - smoothstep(.06, .4, wash)) + .32 * (1.0 - smoothstep(.01, .14, abs(wash - .6)));
          color = mix(color, vec3(.76, .9, .91) * daylight, foam * (.53 + .65 * ripple.r));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  update(dt: number, sun: SunSystem, cover: number, rain: number, originX: number, originZ: number, clouds: CloudSystem): void {
    const u = this.uniforms;
    u.field.value = clouds.texture;
    u.cloudPhase.value.copy(clouds.material.uniforms.phase.value);
    u.cloudCover.value = clouds.material.uniforms.cloudsEnabled.value ? cover : -1;
    u.time.value += dt;
    u.origin.value.set(originX % 4096, originZ % 4096);
    u.rain.value = rain;
    u.sky.value.copy(sun.zenith).lerp(sun.ambient, cover).multiplyScalar(1 - cover * .5);
    u.horizon.value.copy(sun.horizon).lerp(sun.haze, cover).multiplyScalar(.9 - cover * .3);
    u.sunDirection.value.copy(sun.direction);
    u.sunlight.value.copy(sun.sunColor).multiplyScalar(sun.light.x * (1 - cover));
    u.daylight.value = (.04 + .66 * (1 - sun.night) + sun.light.x * .1) * (1 - cover * .46);
  }
}

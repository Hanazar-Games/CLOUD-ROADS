import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial } from 'three';

export class FlowerInsects extends Points<BufferGeometry, ShaderMaterial> {
  constructor() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(160 * 3), 3).setUsage(DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    super(geometry, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, dusk: { value: 0 }, exposure: { value: 1 } },
      vertexShader: /* glsl */`
        uniform float time, dusk;
        varying float phase, visibility;
        void main() {
          phase = fract(dot(position.xz, vec2(35., 65.) / 256.)) * 6.283185;
          float t = time * (.85 + .09 * phase) + phase;
          vec3 p = position + vec3(.63 * cos(t), 1.16 + .28 * sin(t * 2.4) + .12 * cos(t * 3.1), .52 * sin(t * 1.6));
          vec4 view = modelViewMatrix * vec4(p, 1.);
          float dist = length(view.xyz);
          visibility = smoothstep(.5, 1.4, dist) * (1. - smoothstep(20., 40., dist));
          gl_PointSize = clamp((138. + 132. * dusk) / max(2., dist), 2., 44.);
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float time, dusk, exposure;
        varying float phase, visibility;
        void main() {
          vec2 p = gl_PointCoord * 2. - 1.;
          float beat = .18 + .74 * abs(sin(time * 27. + phase * 5.));
          float wings = 1. - smoothstep(.73, 1., length(vec2((abs(p.x) - beat * .46) / (beat * .49), (p.y + abs(p.x) * .32) * 2.9)));
          float body = 1. - smoothstep(.7, 1., length(p * vec2(9., 2.35)));
          vec3 tint = mix(vec3(.58, 1.15, 1.7), vec3(1.65, .86, .16), step(3.14, phase));
          float pulse = .5 + .5 * sin(time * 3.3 + phase * 4.);
          float glow = exp(-dot(p, p) * 5.) * (.25 + .75 * pulse);
          vec3 color = mix(tint * (1. - body * .95), vec3(1.7, 2., .46) * (1. + glow * 2.), dusk);
          gl_FragColor = vec4(color, mix(max(wings, body), glow, dusk) * exposure * visibility);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }));
    this.name = 'flower-insects';
    this.visible = false;
    this.frustumCulled = false;
  }

  dispose(): void { this.removeFromParent(); this.geometry.dispose(); this.material.dispose(); }
}

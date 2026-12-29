import { Color, CubeUVReflectionMapping, DataTexture, LinearFilter } from 'three';
import type { SunSystem } from './SunSystem';

// Three's minimum CubeUV layout is seven 16 px roughness tiles, with a one-pixel gutter per face.
const side = 16, stride = side * 3, width = stride * 7;
const layers = Array.from({ length: 7 }, (_, i) => {
  const blur = i / 6, gain = 255 * (1 - .45 * blur);
  return { detail: gain * (1 - .7 * blur), diffuse: gain * .7 * blur, blur };
});

export class SkyReflection {
  private readonly data = new Uint8Array(width * side * 4 * 4);
  readonly texture = new DataTexture(this.data, width, side * 4);
  private time = NaN;
  private light = NaN;
  private readonly facing = new Float32Array(6);
  private readonly sky = new Color();
  private readonly rim = new Color();
  private readonly earth = new Color();
  private readonly average = new Color();
  private readonly color = new Color();

  constructor() {
    this.texture.name = 'Sky reflection';
    this.texture.mapping = CubeUVReflectionMapping;
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
  }

  update(sun: SunSystem, ground: Color, sunlight: number): void {
    const light = Math.min(1, Math.max(0, sunlight));
    if (Math.abs(sun.time - this.time) < .001 && Math.abs(light - this.light) < .005) return;
    this.time = sun.time;
    this.light = light;
    const { sky, rim, earth, average, color, facing, data } = this;
    sky.copy(sun.zenith).lerp(sun.haze, (1 - light) * .68);
    rim.copy(sun.horizon).lerp(sun.haze, 1 - light);
    earth.copy(ground).multiplyScalar(1 - sun.night * .8);
    average.copy(sky).lerp(earth, .5);
    const scatter = light * light * (1 - sun.night) * Math.max(0, Math.min(1, (sun.elevation + 10) / 12));
    const { x: sx, y: sy, z: sz } = sun.direction;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const u = (2 * x + 1 - side) / (side - 2), v = (2 * y + 1 - side) / (side - 2);
      const pole = 1 / Math.sqrt(1 + u * u + v * v);
      // Inverse CubeUV face orientations (+X,+Y,+Z,-X,-Y,-Z).
      facing[0] = sx + sy * v + sz * u; facing[3] = -sx + sy * v - sz * u;
      facing[1] = -sx * u + sy - sz * v; facing[4] = -sx * u - sy + sz * v;
      facing[2] = -sx * u + sy * v + sz; facing[5] = sx * u + sy * v - sz;
      for (let face = 0; face < 6; face++) {
        const height = face === 1 ? pole : face === 4 ? -pole : v * pole;
        const cosine = facing[face] * pole;
        const slope = Math.min(1, Math.abs(height) * (height > 0 ? 1.65 : 7));
        color.copy(rim).lerp(height > 0 ? sky : earth, slope);
        color.lerp(sky, .21 * (1 - cosine) * (1 - slope) * scatter);
        const lobe = cosine > 0 ? cosine * cosine : 0;
        const glow = .42 * lobe * scatter * (height < 0 ? 1 - slope : 1);
        let i = ((y + (face >= 3 ? side : 0)) * width + (face % 3) * side + x) * 4;
        for (let tile = 0; tile < 7; tile++, i += 4 * stride) {
          const { detail, diffuse, blur } = layers[tile];
          const warm = glow * (lobe + (1 - lobe) * blur) * detail;
          data[i] = color.r * (detail - warm) + sun.sunColor.r * warm + average.r * diffuse;
          data[i + 1] = color.g * (detail - warm) + sun.sunColor.g * warm + average.g * diffuse;
          data[i + 2] = color.b * (detail - warm) + sun.sunColor.b * warm + average.b * diffuse;
          data[i + 3] = 255;
        }
      }
    }
    this.texture.needsUpdate = true;
  }
}

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RGFormat, Vector2, Vector3, type Color, type MeshStandardMaterial } from 'three';

// One texel per metre. RG stores tunnel spill and ceiling wash, optional BA stores outdoor light.
export class TunnelLightStrip {
  readonly start: number;
  readonly texture: DataTexture;
  private users = 0;
  private readonly data: Uint8Array;

  constructor(start: number, end: number, private readonly waysideTint?: Color) {
    this.start = Math.floor(start) - 2;
    const width = Math.ceil(end) - this.start + 3;
    this.data = new Uint8Array(width * (waysideTint ? 4 : 2));
    this.texture = new DataTexture(this.data, width, 1, waysideTint ? RGBAFormat : RGFormat);
    this.texture.generateMipmaps = true;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  waysideLamp(x: number): void {
    if (this.waysideTint) this.paint(x, -Infinity, Infinity, 2);
  }

  lamp(x: number, from = -Infinity, to = Infinity): void {
    this.paint(x, from, to, 0);
  }

  private paint(x: number, from: number, to: number, channel: number): void {
    const stride = this.waysideTint ? 4 : 2;
    const low = Math.max(this.start, Math.ceil(Math.max(from, x - 16)));
    const high = Math.min(this.start + this.data.length / stride - 1, Math.min(to, x + 16));
    for (let d = low; d <= high; d++) {
      const i = (d - this.start) * stride + channel, r2 = (d - x) ** 2;
      const falloff = Math.max(0, 1 - r2 / 256);
      this.data[i] = Math.max(this.data[i], Math.round(255 * falloff / (1 + r2 * .045)));
      this.data[i + 1] = Math.max(this.data[i + 1], Math.round(255 * falloff / (1 + r2 * .42)));
    }
  }

  bind(materials: MeshStandardMaterial[], origin: number, warm = false, curved = false): void {
    const grid = new Vector2(origin - this.start + .5, 1 / this.texture.image.width);
    const tint = warm ? new Vector3(1, .81, .59) : new Vector3(.65, .84, 1);
    for (const material of materials) {
      this.users++;
      const release = () => {
        material.removeEventListener('dispose', release);
        if (!--this.users) this.texture.dispose();
      };
      material.addEventListener('dispose', release);
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        shader.uniforms.tunnelStrip = { value: this.texture };
        shader.uniforms.stripGrid = { value: grid };
        shader.uniforms.stripTint = { value: tint };
        if (this.waysideTint) shader.uniforms.waysideTint = { value: this.waysideTint };
        shader.vertexShader = `uniform vec2 stripGrid; varying vec2 vStrip;
          ${curved ? 'attribute float stripMeter;' : ''}
          ${shader.vertexShader}`.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          float along = position.x;
          #ifdef USE_INSTANCING
            along = ${curved ? 'stripMeter - position.z * length(instanceMatrix[2].xyz)' : '(instanceMatrix * vec4(position, 1.0)).x'};
          #endif
          float facing = normal.y;
          #ifdef USE_INSTANCING
            facing = dot(normal, vec3(normalize(instanceMatrix[0].xyz).y, normalize(instanceMatrix[1].xyz).y, normalize(instanceMatrix[2].xyz).y));
          #endif
          vStrip = vec2((along + stripGrid.x) * stripGrid.y, facing);
        `);
        shader.fragmentShader = `uniform sampler2D tunnelStrip; uniform vec3 stripTint; varying vec2 vStrip;
          ${this.waysideTint ? 'uniform vec3 waysideTint;' : ''}
          ${shader.fragmentShader}`.replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          vec4 lightStrip = texture2D(tunnelStrip, vec2(vStrip.x, .5));
          float crown = max(0., -vStrip.y), floorLight = max(0., vStrip.y);
          float wash = lightStrip.r * (.6 + .27 * floorLight) + lightStrip.g * (.74 * crown + .14 * floorLight);
          totalEmissiveRadiance += diffuseColor.rgb * stripTint * wash;
          ${this.waysideTint ? 'totalEmissiveRadiance += diffuseColor.rgb * waysideTint * (lightStrip.b * (.32 + .55 * floorLight) + lightStrip.a * .13 * floorLight);' : ''}
        `);
      };
      material.customProgramCacheKey = () => key + (curved ? ':curved-strip' : ':tunnel-strip') + (this.waysideTint ? ':wayside' : '');
    }
  }
}

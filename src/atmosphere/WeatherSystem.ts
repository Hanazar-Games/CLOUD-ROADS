import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Points, PointsMaterial, Vector2, type DepthTexture, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { filmUniforms } from './VisualEffects';
import { filmShader } from './VisualShader';
import { createRng } from '../world/WorldSeed';
import type { SeasonState } from '../season/SeasonState';
import type { SunSystem } from './SunSystem';
import { InteriorVolume, interiorShader } from '../render/InteriorVolume';

export type WeatherKind = 'clear' | 'overcast' | 'drizzle' | 'rain' | 'storm' | 'fog' | 'denseFog';
export interface WeatherProfile { cover: number; rain: number; near: number; far: number; sunlight: number; wind: number }
export const weatherNames: Record<WeatherKind, string> = { clear: '晴天', overcast: '多云', drizzle: '小雨', rain: '雨天', storm: '风雨', fog: '浓雾', denseFog: '大雾 · 自定义能见度' };
export const weatherProfiles: Record<WeatherKind, Readonly<WeatherProfile>> = {
  clear: { cover: 0, rain: 0, near: 1000, far: 1950, sunlight: 1, wind: 1 },
  overcast: { cover: 0.78, rain: 0, near: 650, far: 1750, sunlight: 0.35, wind: 2 },
  drizzle: { cover: 0.72, rain: 0.3, near: 260, far: 1250, sunlight: 0.3, wind: 2 },
  rain: { cover: 0.95, rain: 0.75, near: 180, far: 1050, sunlight: 0.18, wind: 4 },
  storm: { cover: 1, rain: 1, near: 85, far: 650, sunlight: 0.1, wind: 8 },
  fog: { cover: 0.65, rain: 0, near: 35, far: 420, sunlight: 0.3, wind: 1 },
  denseFog: { cover: 0.9, rain: 0, near: 0.5, far: 100, sunlight: 0.2, wind: 0.3 },
};

export class WeatherSystem {
  readonly rain: LineSegments<BufferGeometry, LineBasicMaterial>;
  readonly snow: Points<BufferGeometry, PointsMaterial>;
  readonly dust: Points<BufferGeometry, PointsMaterial>;
  private particleDensity = 1;
  private dustDensity = .45;
  private season?: SeasonState;
  private frozenFraction = 0;
  private readonly time = { value: 0 };
  private readonly depth = { value: null as DepthTexture | null };
  private readonly resolution = { value: new Vector2() };
  private readonly anchor = { value: new Vector2() };
  private readonly altitude = { value: 0 };
  private readonly drift = { value: new Vector2() };
  private readonly wind = { value: 1 };
  private readonly visibilityRange = { value: 1950 };
  private readonly current: WeatherProfile = { ...weatherProfiles.clear };
  private density = 1;
  private visibility = 100;
  wetness = 0;
  kind: WeatherKind = 'clear';

  constructor(private readonly scene: Scene, interior = new InteriorVolume(), private readonly sun?: SunSystem, film = filmUniforms()) {
    const rng = createRng(0x72a19), positions = new Float32Array(1400 * 6), phases = new Float32Array(2800), seeds = new Float32Array(5600);
    for (let i = 0; i < positions.length; i += 6) {
      const x = rng() * 100 - 50, y = rng() * 70 - 25, z = rng() * 100 - 50;
      const length = 0.8 + rng() * 1.2;
      positions.set([x, y, z, x - 0.1 * length, y + length, z + 0.04 * length], i);
      phases[i / 3] = phases[i / 3 + 1] = y + 25;
      seeds.set([x, z, x, z], i / 3 * 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('rainPhase', new BufferAttribute(phases, 1));
    geometry.setAttribute('rainSeed', new BufferAttribute(seeds, 2));
    const material = new LineBasicMaterial({ color: 0xb4c8d8, transparent: true, opacity: 0.42, depthWrite: false, depthTest: false });
    const snowGeometry = new BufferGeometry();
    snowGeometry.setAttribute('position', new BufferAttribute(positions.filter((_, i) => i % 6 < 3), 3));
    snowGeometry.setAttribute('rainPhase', new BufferAttribute(phases.filter((_, i) => i % 2 === 0), 1));
    snowGeometry.setAttribute('rainSeed', new BufferAttribute(seeds.filter((_, i) => i % 4 < 2), 2));
    const snowMaterial = new PointsMaterial({ color: 0xe5edf5, size: 0.2, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false });
    const dustGeometry = new BufferGeometry();
    for (const key of ['position', 'rainPhase', 'rainSeed']) dustGeometry.setAttribute(key, snowGeometry.getAttribute(key));
    const dustMaterial = new PointsMaterial({ color: 0xffe6ae, size: .045, transparent: true, depthWrite: false, depthTest: false });
    for (const [particleMaterial, kind] of [[material, 'rain'], [snowMaterial, 'snow'], [dustMaterial, 'dust']] as const) {
      particleMaterial.customProgramCacheKey = () => 'weather-' + kind;
      particleMaterial.onBeforeCompile = shader => {
        const snow = kind === 'snow', dust = kind === 'dust';
        Object.assign(shader.uniforms, interior.uniforms, film);
        shader.uniforms.rainTime = this.time;
        shader.uniforms.rainDepth = this.depth;
        shader.uniforms.rainResolution = this.resolution;
        shader.uniforms.rainAnchor = this.anchor; shader.uniforms.rainAltitude = this.altitude;
        shader.uniforms.rainDrift = this.drift; shader.uniforms.rainWind = this.wind;
        shader.uniforms.rainVisibility = this.visibilityRange;
        const motion = dust ? `
          transformed.xz = mod(rainSeed + rainDrift - rainAnchor + 12.5, 25.0) - 12.5;
          transformed.y = mod(rainPhase - rainAltitude + 7.0, 14.0) - 7.0;
          transformed += vec3(sin(rainPhase + rainTime * .62831853), cos(rainSeed.x + rainTime * .44879895), sin(rainSeed.y + rainTime * .8975979)) * .26;
        ` : `
          transformed.y += mod(rainPhase - rainTime * ${snow ? '3.0' : '23.0'} - rainAltitude, 70.0) - rainPhase;
          transformed.xz += mod(rainSeed + rainDrift - rainAnchor + 50.0, 100.0) - 50.0 - rainSeed;
          ${snow ? 'transformed.xz += vec2(sin(rainTime * 0.62831853 + rainPhase), cos(rainTime * 0.44879895 + rainSeed.x)) * 0.6;' : 'transformed.x -= (position.y - rainPhase + 25.0) * rainWind / 23.0;'}
        `;
        shader.vertexShader = `uniform float rainTime, rainAltitude, rainWind;\nuniform vec2 rainAnchor, rainDrift;\nattribute float rainPhase;\nattribute vec2 rainSeed;\nvarying float rainDistance;\nvarying vec3 rainWorld;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + motion)
          .replace('#include <project_vertex>', '#include <project_vertex>\nrainDistance = length(mvPosition.xyz);\nrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = `${filmShader}\n${interiorShader}\nuniform sampler2D rainDepth;\nuniform vec2 rainResolution;\nuniform float rainVisibility;\nvarying float rainDistance;\nvarying vec3 rainWorld;\n${shader.fragmentShader}`
          .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = filmGrade(gl_FragColor.rgb, gl_FragCoord.xy / rainResolution);\n#include <colorspace_fragment>')
          .replace('#include <color_fragment>', `
            if (gl_FragCoord.z > texture2D(rainDepth, gl_FragCoord.xy / rainResolution).r) discard;
            if (rainDistance < indoorDistance(cameraPosition, normalize(rainWorld - cameraPosition))) discard;
            #include <color_fragment>
            diffuseColor.a *= ${dust ? 'smoothstep(.9, 2.8, rainDistance) * (1.0 - smoothstep(5., 10., rainDistance)) * (1.0 - smoothstep(5., 6.7, abs(rainWorld.y - cameraPosition.y)))' : 'smoothstep(1.5, 5.0, rainDistance) * (1.0 - smoothstep(35.0, 65.0, rainDistance))'};
            diffuseColor.a *= exp(-3.912 * rainDistance / max(2.0, rainVisibility));
            ${snow || dust ? 'diffuseColor.a *= 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));' : ''}
          `);
      };
    }
    this.rain = new LineSegments(geometry, material);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.snow = new Points(snowGeometry, snowMaterial);
    this.snow.frustumCulled = false; this.snow.visible = false;
    this.dust = new Points(dustGeometry, dustMaterial);
    this.dust.frustumCulled = false; this.dust.visible = false;
    scene.add(this.rain, this.snow, this.dust);
  }

  configureParticles(density: number, dust: number): void {
    this.particleDensity = Math.max(0, Math.min(1, density));
    this.dustDensity = Math.max(0, Math.min(1, dust));
  }

  render(renderer: WebGLRenderer, camera: PerspectiveCamera, depth: DepthTexture): void {
    if (!this.rain.visible && !this.snow.visible && !this.dust.visible) return;
    this.depth.value = depth;
    renderer.getDrawingBufferSize(this.resolution.value);
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.render(this.scene, camera); }
    finally { renderer.autoClear = clear; }
  }

  get profile(): Readonly<WeatherProfile> { return this.current; }
  get fogLightsNeeded(): boolean {
    return !this.season?.extraterrestrial && (this.kind === 'fog' || this.kind === 'denseFog' || this.current.far < 500);
  }
  get liquidRain(): number { return this.profile.rain * (1 - this.frozenFraction); }
  get snowfall(): number { return this.profile.rain * this.frozenFraction; }
  setSeason(season: SeasonState): void {
    this.season = season; this.transition(1);
    if (season.extraterrestrial) { this.wetness = this.frozenFraction = 0; this.rain.visible = this.snow.visible = this.dust.visible = false; }
  }
  get phase(): number { return this.time.value; }
  setKind(kind: WeatherKind, immediate = false): void { this.kind = kind; if (immediate) this.transition(1); }
  setFogDensity(density: number, immediate = false): void {
    if (!Number.isFinite(density)) return;
    this.density = Math.max(0.5, Math.min(2, density)); if (immediate) this.transition(1);
  }

  setVisibility(metres: number, immediate = false): void {
    if (!Number.isFinite(metres)) return;
    this.visibility = Math.max(2, Math.min(1000, metres)); if (immediate) this.transition(1);
  }

  private transition(blend: number): void {
    const target = this.season?.terrain === 'moon' ? { cover: 0, rain: 0, near: 1e8, far: 2e8, sunlight: 1, wind: 0 }
      : this.season?.terrain === 'mars' ? { cover: 0, rain: 0, near: 1200, far: 3200, sunlight: 0.8, wind: 0.3 }
        : this.kind === 'denseFog' ? { ...weatherProfiles.denseFog, far: this.visibility } : weatherProfiles[this.kind];
    for (const key of Object.keys(target) as (keyof WeatherProfile)[]) {
      const value = target[key] / ((key === 'near' || key === 'far') && (this.kind !== 'denseFog' || this.season?.extraterrestrial) ? this.density : 1);
      this.current[key] += (value - this.current[key]) * blend;
    }
  }

  update(dt: number, camera: PerspectiveCamera, shelter: number, origin = { x: 0, z: 0 }): void {
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
    this.transition(1 - Math.exp(-1.6 * dt));
    this.frozenFraction = this.season ? Math.max(0, Math.min(1, (2 - this.season.temperature(camera.position.y)) / 3)) : 0;
    const targetWetness = Math.min(1, this.liquidRain * 1.4);
    this.wetness += (targetWetness - this.wetness) * (1 - Math.exp(-dt / (targetWetness > this.wetness ? 3 : 45)));
    this.time.value = (this.time.value + dt) % 700;
    this.drift.value.x = (this.drift.value.x + dt * this.profile.wind) % 100;
    this.drift.value.y = (this.drift.value.y + dt * this.profile.wind * 0.3) % 100;
    this.wind.value = this.profile.wind;
    this.visibilityRange.value = this.profile.far;
    this.anchor.value.set((camera.position.x + origin.x) % 100, (camera.position.z + origin.z) % 100);
    this.altitude.value = camera.position.y % 70;
    this.rain.position.copy(camera.position);
    this.rain.material.opacity = (0.16 + 0.25 * this.liquidRain) * (1 - shelter);
    const drops = Math.floor(1400 * this.particleDensity * this.liquidRain);
    this.rain.geometry.setDrawRange(0, drops * 2);
    this.rain.visible = drops > 0 && this.liquidRain > 0.015 && shelter < 0.99;
    this.snow.position.copy(camera.position);
    this.snow.material.opacity = 0.85 * (1 - shelter);
    const flakes = Math.floor(1400 * this.particleDensity * this.snowfall);
    this.snow.geometry.setDrawRange(0, flakes);
    this.snow.visible = flakes > 0 && this.snowfall > 0.015 && shelter < 0.99;
    const height = Math.min(1, Math.max(0, (2400 - camera.position.y) / 1000));
    const daylight = this.sun ? Math.min(1, this.sun.light.x) : 1;
    const opacity = .34 * height * daylight * this.profile.sunlight * (1 - shelter) * Math.max(0, 1 - this.profile.rain * 5);
    const grains = Math.floor(420 * this.dustDensity);
    this.dust.visible = grains > 0 && opacity > .01 && !this.season?.extraterrestrial && this.season?.kind !== 'winter';
    if (this.dust.visible) {
      this.dust.position.copy(camera.position);
      this.dust.geometry.setDrawRange(0, grains);
      this.dust.material.opacity = opacity;
      if (this.sun) this.dust.material.color.copy(this.sun.sunColor);
    }
  }

  dispose(): void {
    for (const particles of [this.rain, this.snow, this.dust]) { particles.removeFromParent(); particles.geometry.dispose(); particles.material.dispose(); }
  }
}

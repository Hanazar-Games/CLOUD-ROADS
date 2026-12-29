import { DirectionalLight, HemisphereLight, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { SunSystem } from './SunSystem';
import { SkyReflection } from './SkyReflection';
import type { SeasonState } from '../season/SeasonState';

const SHADOW_RADIUS = 1800, GROUND_RADIUS = 320;
const up = new Vector3(0, 1, 0);

export class SkySystem {
  roadLight = 0;
  readonly sun = new SunSystem();
  readonly light = new DirectionalLight();
  private readonly ambient = new HemisphereLight(0xffffff, 0x514753, 1.45);
  private readonly focus = new Vector3();
  private readonly right = new Vector3();
  private readonly vertical = new Vector3();
  private reflection?: SkyReflection;
  private reflectionStrength = .65;

  constructor(private readonly scene: Scene) {
    this.light.castShadow = true;
    this.light.shadow.radius = 1.2;
    this.light.shadow.mapSize.set(2048, 2048);
    const camera = this.light.shadow.camera;
    camera.left = camera.bottom = -SHADOW_RADIUS;
    camera.right = camera.top = SHADOW_RADIUS;
    camera.near = 1;
    camera.far = 10000;
    camera.updateProjectionMatrix();
    scene.add(this.light, this.light.target, this.ambient);
  }

  configureLighting(reflections: number, softness: number): void {
    this.reflectionStrength = Math.max(0, Math.min(1.5, reflections));
    this.light.shadow.radius = Math.max(0, Math.min(3, softness));
  }

  setShadowSize(size: number): void {
    this.light.castShadow = size > 0;
    const { mapSize } = this.light.shadow;
    if (size === mapSize.x) return;
    this.releaseShadow();
    if (size > 0) mapSize.set(size, size);
  }

  releaseTargets(): void {
    this.releaseShadow();
    this.releaseReflection();
  }

  private releaseShadow(): void {
    const { shadow } = this.light;
    shadow.dispose();
    shadow.map = shadow.mapPass = null;
  }

  private releaseReflection(): void {
    if (!this.reflection) return;
    this.scene.environment = null;
    this.scene.environmentIntensity = 0;
    this.reflection.texture.dispose();
    this.reflection = undefined;
  }

  update(camera: PerspectiveCamera, origin: { x: number; z: number }, sunlight = 1, shelter = 0, season?: SeasonState, groundView = false): void {
    this.light.color.copy(this.sun.sunColor);
    this.light.intensity = this.sun.light.x * sunlight * (1 - shelter);
    const twilight = Math.max(0, Math.min(1, (5 - this.sun.elevation) / 10));
    this.roadLight = Math.max(twilight * twilight * (3 - 2 * twilight), Math.max(0, 0.45 - sunlight));
    this.ambient.color.copy(this.sun.ambient);
    this.ambient.groundColor.setHex(0x514753);
    if (!this.sun.extraterrestrial) {
      this.ambient.groundColor.lerp(this.sun.haze, 0.12 * sunlight).lerp(this.sun.ambient, this.sun.night * 0.65);
      this.ambient.color.lerp(this.sun.haze, (1 - sunlight) * (1 - this.sun.night) * 0.22);
    }
    if (!this.sun.extraterrestrial && season?.kind === 'winter') { this.light.color.r *= 0.94; this.ambient.color.b *= 1.12; }
    if (!this.sun.extraterrestrial && season?.kind === 'autumn') { this.light.color.b *= 0.93; this.ambient.color.r *= 1.05; }
    const nightFill = this.sun.extraterrestrial ? 0.5 : 1.9;
    this.ambient.intensity = ((2.4 - Math.max(0, this.sun.time) * 0.6) * (1 - this.sun.night) + nightFill * this.sun.night) * (1 - shelter * 0.72);
    this.ambient.intensity *= this.sun.terrain === 'moon' ? 0.22 : this.sun.terrain === 'mars' ? 0.65 : 1;
    if (this.reflectionStrength > 0 && !this.sun.extraterrestrial) {
      this.reflection ??= new SkyReflection();
      if (shelter < 1) this.reflection.update(this.sun, this.ambient.groundColor, sunlight);
      this.scene.environment = this.reflection.texture;
      this.scene.environmentIntensity = this.reflectionStrength * (.45 + .55 * sunlight) * (1 - shelter);
      this.ambient.intensity *= 1 - .18 * this.scene.environmentIntensity;
    } else this.releaseReflection();
    const shadow = this.light.shadow, radius = groundView ? GROUND_RADIUS : SHADOW_RADIUS;
    shadow.autoUpdate = this.light.intensity > 0 || !shadow.map;
    if (shadow.camera.right !== radius) {
      shadow.camera.left = shadow.camera.bottom = -radius;
      shadow.camera.right = shadow.camera.top = radius;
      shadow.camera.updateProjectionMatrix();
    }
    this.focus.set(camera.position.x + origin.x, camera.position.y - (groundView ? 0 : 250), camera.position.z + origin.z);
    this.right.crossVectors(this.sun.direction, up).normalize();
    this.vertical.crossVectors(this.right, this.sun.direction).normalize();
    const texel = radius * 2 / shadow.mapSize.x;
    shadow.normalBias = groundView ? texel * 0.55 : 1.8;
    shadow.bias = groundView ? -texel * 0.000016 : -0.00005;
    // Snap in logical light space so small moves and origin rebases share the same shadow grid.
    for (const axis of [this.right, this.vertical]) {
      const coordinate = this.focus.dot(axis);
      this.focus.addScaledVector(axis, Math.round(coordinate / texel) * texel - coordinate);
    }
    this.focus.x -= origin.x;
    this.focus.z -= origin.z;
    this.light.target.position.copy(this.focus);
    this.light.position.copy(this.focus).addScaledVector(this.sun.direction, 5000);
  }

  dispose(): void {
    this.releaseReflection();
    this.light.removeFromParent();
    this.light.target.removeFromParent();
    this.ambient.removeFromParent();
    this.light.dispose();
  }
}

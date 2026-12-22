import { DirectionalLight, HemisphereLight, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { SunSystem } from './SunSystem';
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

  constructor(scene: Scene) {
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    const camera = this.light.shadow.camera;
    camera.left = camera.bottom = -SHADOW_RADIUS;
    camera.right = camera.top = SHADOW_RADIUS;
    camera.near = 1;
    camera.far = 10000;
    camera.updateProjectionMatrix();
    scene.add(this.light, this.light.target, this.ambient);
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
    shadow.radius = groundView ? 0.65 : 1;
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
    this.light.removeFromParent();
    this.light.target.removeFromParent();
    this.ambient.removeFromParent();
    this.light.dispose();
  }
}

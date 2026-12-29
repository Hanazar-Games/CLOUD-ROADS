import { Matrix4, Quaternion, Vector2, Vector3, type PerspectiveCamera, type Texture } from 'three';
import type { VisualSettings } from '../game/GraphicsSettings';
import type { SunSystem } from './SunSystem';
import { HighlightBloom } from './HighlightBloom';

export function filmUniforms() {
  return {
    grade: { value: new Vector2() }, filmColor: { value: new Vector3(0, 1, 1) }, filmLens: { value: new Vector3() },
  };
}

export class VisualEffects {
  readonly film = filmUniforms();
  readonly uniforms = {
    occlusion: { value: 0 }, contactLight: { value: 0 }, sunView: { value: new Vector3() },
    shaftLight: { value: 0 }, sunUV: { value: new Vector2() }, glow: { value: 0 },
    bloomMap: { value: null as Texture | null }, ...this.film,
    previousClip: { value: new Matrix4() }, shutter: { value: 0 },
  };
  readonly bloom = new HighlightBloom();
  private readonly previousPosition = new Vector3();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly inverse = new Matrix4();
  private readonly projection = new Matrix4();
  private valid = false;
  private grainTime = 0;
  private blur = 0;
  private contacts = 0;
  private shafts = 0;

  configure(settings: VisualSettings): void {
    const u = this.uniforms;
    this.contacts = settings['contact-shadows'] / 100;
    this.shafts = settings['sun-shafts'] / 100;
    this.blur = settings['motion-blur'] / 100;
    u.occlusion.value = settings['ambient-occlusion'] / 100;
    u.glow.value = settings.bloom / 100;
    if (!u.glow.value && u.bloomMap.value) this.disposeBloom();
    u.grade.value.set(settings['color-grade'], settings['grade-strength'] / 100);
    u.filmColor.value.set((settings['film-temperature'] - 100) / 100, settings['film-saturation'] / 100, settings['film-contrast'] / 100);
    u.filmLens.value.x = settings.vignette / 100;
    u.filmLens.value.y = settings['film-grain'] / 100;
    this.reset();
  }

  disposeBloom(): void {
    this.uniforms.bloomMap.value = null;
    this.bloom.dispose();
  }

  reset(): void {
    this.valid = false;
    this.uniforms.shutter.value = 0;
  }

  update(dt: number, camera: PerspectiveCamera, origin: { x: number; z: number }, sun: SunSystem,
    sunlight: number, shelter: number, overview: boolean): void {
    const u = this.uniforms, light = overview || sun.direction.y <= 0 ? 0 : Math.min(1, sun.light.x) * sunlight * (1 - shelter);
    if (u.filmLens.value.y && dt > 0) {
      this.grainTime = (this.grainTime + dt * 30) % 1024;
      u.filmLens.value.z = Math.floor(this.grainTime);
    }
    u.contactLight.value = this.contacts * light;
    u.shaftLight.value = 0;
    const dir = u.sunView.value.copy(sun.direction).transformDirection(camera.matrixWorldInverse);
    if (this.shafts && light && !sun.extraterrestrial && dir.z < -.05) {
      const p = camera.projectionMatrix.elements;
      const x = dir.x * p[0] / -dir.z, y = dir.y * p[5] / -dir.z;
      u.sunUV.value.set(x * .5 + .5, y * .5 + .5);
      u.shaftLight.value = this.shafts * light * Math.min(1, Math.max(0, (1.24 - Math.max(Math.abs(x), Math.abs(y))) * 4));
    }
    if (!this.blur || dt <= 0 || dt > .12 || overview) { this.reset(); return; }
    const position = this.position.setFromMatrixPosition(camera.matrixWorld);
    position.x += origin.x; position.z += origin.z;
    const distance = this.previousPosition.distanceTo(position);
    const alignment = Math.abs(this.rotation.dot(camera.quaternion));
    u.shutter.value = 0;
    const previous = this.projection.elements, current = camera.projectionMatrix.elements;
    const zoom = Math.max(Math.abs(current[0] / previous[0] - 1), Math.abs(current[5] / previous[5] - 1));
    if (this.valid && zoom < .04 && distance < 1 + 400 * dt && alignment > .98
        && (distance > .0001 || alignment < .999999999 || zoom > .0001)) {
      // Work only with the camera delta to preserve precision far from the starting airport.
      this.inverse.makeRotationFromQuaternion(this.rotation).transpose();
      const delta = position.sub(this.previousPosition).applyMatrix4(this.inverse);
      u.previousClip.value.copy(camera.matrixWorld).setPosition(0, 0, 0).premultiply(this.inverse)
        .setPosition(delta).premultiply(this.projection);
      u.shutter.value = this.blur * Math.min(1.5, 1 / (60 * dt));
    }
    this.previousPosition.setFromMatrixPosition(camera.matrixWorld);
    this.previousPosition.x += origin.x; this.previousPosition.z += origin.z;
    this.rotation.copy(camera.quaternion);
    this.projection.copy(camera.projectionMatrix);
    this.valid = true;
  }
}

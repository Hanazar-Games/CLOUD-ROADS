import { Spherical, Vector3, type PerspectiveCamera } from 'three';

export function sideView(halfLength: number, direction: number, tunnel: boolean, pastPlatform = Infinity) {
  const t = Math.max(0, Math.min(1, pastPlatform / 120));
  const blend = t * t * (3 - 2 * t);
  const along = Math.min(halfLength * .55, 23);
  const distance = tunnel ? 9.3 : 22 + Math.min(17, halfLength * .23);
  return {
    eye: direction * ((halfLength + 4.5) * (1 - blend) + along * blend),
    focus: direction * ((halfLength - 2) * (1 - blend) + along * blend),
    lateral: 4.6 + (distance - 4.6) * blend,
    height: 2.45 + 6.55 * blend,
  };
}

export class MetroCameraControls {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  private readonly offset = new Vector3();
  private readonly spherical = new Spherical();

  rotate(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const yaw = this.yaw - dx * .004;
    this.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - dy * .004));
  }

  zoomBy(delta: number): void {
    if (!Number.isFinite(delta)) return;
    this.zoom = Math.max(.35, Math.min(3, this.zoom * Math.exp(Math.max(-5, Math.min(5, delta * .001)))));
  }

  reset(): void { this.yaw = this.pitch = 0; this.zoom = 1; }

  orbit(camera: PerspectiveCamera, target: Vector3): void {
    this.spherical.setFromVector3(this.offset.copy(camera.position).sub(target));
    this.spherical.theta += this.yaw;
    this.spherical.phi = Math.max(.08, Math.min(Math.PI - .08, this.spherical.phi - this.pitch));
    this.spherical.radius *= this.zoom;
    camera.position.copy(target).add(this.offset.setFromSpherical(this.spherical));
    camera.lookAt(target);
  }
}

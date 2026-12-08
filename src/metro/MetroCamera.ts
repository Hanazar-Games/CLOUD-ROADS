import { Spherical, Vector3, type PerspectiveCamera } from 'three';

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

import { Spherical, Vector3, type PerspectiveCamera } from 'three';
import type { MetroLine } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

export function exteriorBlend(line: MetroLine, x: number, length: number, airport: boolean) {
  let gap: number;
  if (airport && x < line.airport.tunnelStart) {
    gap = Math.min(x - line.airport.platformEnd - 30, line.airport.tunnelStart - x);
  } else {
    if (x <= line.openStart || line.inTunnel(x)) return 0;
    gap = line.portalDistance(x);
    const station = line.platformStationAt(x, length, 160);
    if (station) gap = Math.min(gap, Math.abs(x - station.x) - Math.max(72, line.platformLength(station, length) / 2));
  }
  const t = Math.max(0, Math.min(1, gap / 120));
  return t * t * (3 - 2 * t);
}

export function sideView(halfLength: number, direction: number, blend: number) {
  const along = Math.max(halfLength * .55, halfLength - 23);
  return {
    eye: direction * ((halfLength + 4.5) * (1 - blend) + along * blend),
    focus: direction * ((halfLength - 2) * (1 - blend) + along * blend),
    lateral: 2.2 + (19.8 + Math.min(17, halfLength * .23)) * blend,
    height: 2.65 + 6.35 * blend,
  };
}

export function exteriorView(train: MetroPhysics, view: 'side' | 'follow' | 'front' | 'top') {
  const { direction, line } = train, half = train.length / 2;
  const front = view === 'front', inward = train.mainLane > 0 ? -1 : 1;
  const end = direction * (front ? half + 14 : view === 'follow' ? -half - 13 : half);
  const anchor = train.trackAtOffset(end);
  const blend = exteriorBlend(line, anchor.s, train.length, train.route === 'airport');
  if (view === 'side') {
    const side = sideView(half, direction, blend);
    return { eye: train.trackAtOffset(side.eye), focus: train.trackAtOffset(side.focus), lateral: inward * side.lateral, height: side.height };
  }
  if (view === 'top') {
    const aim = direction * Math.max(0, half - 32 * blend);
    return { eye: train.trackAtOffset(aim - direction * 1.65), focus: train.trackAtOffset(aim),
      lateral: inward * (.84 - .69 * blend), height: 5.1 + 17.9 * blend };
  }
  const focus = train.trackAtOffset(end - Math.sign(end) * Math.min(Math.abs(end), 18));
  return { eye: anchor, focus, lateral: inward * (1.8 + (front ? 2.5 : 4.6) * blend), height: 3.95 + 2.15 * blend };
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

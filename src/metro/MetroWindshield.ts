import {
  BufferGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Vector3,
} from 'three';
import { windshieldWater } from '../vehicle/Windshield';
import { WindshieldRain } from '../vehicle/WindshieldRain';

const segments = 12, strips = 4;

type Surface = (x: number, y: number, lift: number, out: Vector3) => Vector3;

export class MetroWindshield {
  readonly rain: WindshieldRain;
  readonly film;
  readonly blades;
  private readonly texture;
  private readonly layout;
  private readonly pivotY;
  private readonly position = new Vector3();
  private phase = 0;
  private idle = 0;
  private sweep = 0;

  constructor(root: Group, glass: BufferGeometry, private readonly surface: Surface, vintage = false) {
    const width = 2.9, height = vintage ? .81 : 1.08, base = vintage ? 1.87 : 2;
    const pivot = vintage ? 1.10 : .97;
    this.pivotY = base + .065;
    this.layout = { radius: vintage ? .603 : .912, pivots: [-pivot, pivot], opposed: true,
      y: .065 - height / 2, start: .16, arc: 1.375, bladeStart: .14, bladeEnd: 1 };
    this.rain = new WindshieldRain(width, height, this.layout);
    const { material, texture } = windshieldWater(this.rain);
    this.texture = texture;
    const points = glass.getAttribute('position'), uv = new Float32BufferAttribute(new Float32Array(points.count * 2), 2);
    for (let i = 0; i < points.count; i++) uv.setXY(i, points.getX(i) / width + .5, (points.getY(i) - base) / height);
    glass.setAttribute('uv', uv);
    this.film = new Mesh(glass, material);
    this.film.name = 'metro-windscreen-water';
    this.film.renderOrder = 2;
    this.film.visible = false;
    const group = new Group();
    group.name = 'metro-windscreen-wipers';
    const geometry = new BufferGeometry(), indices: number[] = [];
    for (let strip = 0; strip < strips; strip++) for (let i = 0; i < segments; i++) {
      const a = 2 * (strip * (segments + 1) + i);
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(indices);
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(strips * (segments + 1) * 6), 3).setUsage(DynamicDrawUsage));
    this.blades = new Mesh(geometry, new MeshStandardMaterial({ color: 0x18242a, side: DoubleSide, metalness: .36 }));
    this.pose(0);
    group.add(this.blades);
    root.add(group, this.film);
  }

  private pose(sweep: number): void {
    const { start, arc, pivots, radius, bladeStart } = this.layout;
    const angle = start + arc * sweep, c = Math.cos(angle), s = Math.sin(angle);
    const geometry = this.blades.geometry, points = geometry.getAttribute('position');
    const p = this.position;
    let vertex = 0;
    for (const pivot of pivots) for (let arm = 0; arm < 2; arm++) {
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const r = radius * (arm ? t * .59 : bladeStart + t * (1 - bladeStart));
        const lift = arm ? .042 + .018 * Math.sin(t * Math.PI) : .015;
        for (let edge = -1; edge <= 1; edge += 2) {
          const w = edge * (arm ? .011 : .015) + (arm ? .064 * Math.sin(t * Math.PI) : 0);
          const x = pivot - Math.sign(pivot) * (r * c - w * s);
          this.surface(x, this.pivotY + r * s + w * c, lift, p);
          points.setXYZ(vertex++, p.x, p.y, p.z);
        }
      }
    }
    points.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    if (geometry.boundingBox) geometry.computeBoundingBox();
  }

  update(dt: number, rain: number, speed: number, active: boolean): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, .1);
    const wiping = active && rain > .03;
    if (!wiping) this.idle = 0;
    this.idle = Math.max(0, this.idle - dt);
    let from = this.sweep, to = this.sweep;
    if (this.phase || (wiping && !this.idle)) {
      const next = this.phase + dt * (.8 + rain * .55);
      if (this.phase < .5 && next >= .5) to = 1;
      this.phase = next >= 1 ? 0 : next;
      if (!this.phase && wiping && rain < .45) this.idle = 1.6;
      this.sweep = .5 - .5 * Math.cos(this.phase * 2 * Math.PI);
      from = Math.min(from, this.sweep);
      to = Math.max(to, this.sweep);
      this.pose(this.sweep);
    }
    if (!this.rain.update(dt, rain, from, to, speed)) return;
    this.texture.needsUpdate = true;
    this.film.material.uniforms.time.value = this.rain.time;
    this.film.visible = this.rain.coverage > .002;
  }
}

export function vintageWindshield(root: Group, glass: BufferGeometry, end: number, side: number): MetroWindshield {
  return new MetroWindshield(root, glass, (x, y, lift, out) => out.set(x, y, end - side * (.08 - lift)), true);
}

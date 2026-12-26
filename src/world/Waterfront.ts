import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, type Object3D } from 'three';
import type { WaterfrontPlot } from '../terrain/WaterfrontPlots';
import { CHUNK_SIZE } from './ChunkPlanner';

export class Waterfront {
  private readonly box = new BoxGeometry();
  private readonly material = new MeshStandardMaterial({ roughness: .58 });
  private readonly tiles = new Map<string, { mesh: InstancedMesh; plots: WaterfrontPlot[] }>();
  readonly lights = { value: 0 };
  count = 0;

  constructor() {
    this.material.onBeforeCompile = shader => {
      shader.uniforms.cityLights = this.lights;
      const varying = 'varying vec3 facade; varying float building; varying float blockSeed;\n';
      shader.vertexShader = varying + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 size = vec3(instanceMatrix[0].x, instanceMatrix[1].y, instanceMatrix[2].z);
        bool front = abs(normal.z) > .5;
        blockSeed = dot(instanceMatrix[3].xz, vec2(.41,.13)) + normal.x + normal.z * 2.;
        facade = vec3((front ? position.x : position.z) * (front ? size.x : size.z), (position.y + .5) * size.y, size.y);
        building = abs(normal.y) < .1 && min(size.x, size.z) > 9. && size.y > 6.5 ? 1. : 0.;
      `);
      shader.fragmentShader = varying + 'uniform float cityLights;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float curtain = step(35., facade.z);
        float seed = floor(blockSeed * 8.) * .125;
        vec2 pane = facade.xy / vec2(mix(2.45 + fract(seed), 1.7, curtain), 3.4);
        vec2 aa = clamp(fwidth(pane), .012, .46);
        vec2 frame = mix(vec2(.36, .32), vec2(.475, .44), curtain);
        vec2 edge = 1. - smoothstep(frame - aa, frame + aa, abs(fract(pane) - .5));
        float glass = edge.x * edge.y * building;
        float room = fract(sin(dot(floor(pane), vec2(17.37, 93.1)) + seed) * 2473.6);
        float lit = smoothstep(.58, .78, room) * cityLights;
        float reflection = smoothstep(.0, 1., facade.y / max(.1, facade.z));
        vec3 tint = mix(vec3(.024,.057,.091), vec3(.23,.44,.53), reflection) * (.74 + room * .37);
        diffuseColor.rgb = mix(diffuseColor.rgb, tint, glass);
      `).replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += glass * lit * mix(vec3(.29,.46,.58), vec3(1.,.56,.21), fract(room * 8.));
      `);
    };
  }

  set(key: string, cx: number, cz: number, plots: WaterfrontPlot[], parent: Object3D): void {
    this.remove(key);
    const mesh = new InstancedMesh(this.box, this.material, plots.length * 22);
    mesh.name = 'waterfront-block';
    mesh.count = 0;
    mesh.castShadow = mesh.receiveShadow = true;
    const matrix = new Matrix4(), color = new Color();
    for (const b of plots) {
      const { width: w, length: l, height: h, grade, style } = b;
      const put = (width: number, height: number, length: number, y: number, tint: number, x = 0, z = 0) => {
        matrix.makeScale(width, height, length);
        matrix.setPosition(b.x - cx * CHUNK_SIZE + x, grade + y + height / 2, b.z - cz * CHUNK_SIZE + z);
        mesh.setColorAt(mesh.count, color.setHex(tint));
        mesh.setMatrixAt(mesh.count++, matrix);
      };
      put(w + 5, grade - b.base, l + 5, b.base - grade, 0x9e9a8e);
      const tower = style === 'tower', body = tower ? Math.floor(h / 4.5) * 3.4 : h;
      put(w, body, l, 0, b.color);
      put(w + 1.1, .48, l + 1.1, body, tower ? 0x526773 : 0xb2b3ab);
      put(w * .42, .35, 3.1, 3.3, 0xf2dfbb, 0, l / 2 + 1.2);
      put(w * .32, 3.3, .25, 0, 0x2a4451, 0, l / 2);
      for (const side of [-1, 1]) put(.32, 3.3, .32, 0, 0xbec7c7, side * w * .18, l / 2 + 2.05);
      put(.1, 3.3, .16, 0, 0x9eaeb3, 0, l / 2 + .15);
      if (tower) {
        put(w * .76, h - body, l * .78, body, 0x91b8c8);
        put(w * .79, .8, l * .81, h, 0xe6e7dc);
        put(.32, 4.3, .32, h + 2.85, 0x51616b);
        for (const side of [-1, 1]) {
          put(w * .79, .64, .2, h + .8, 0x879aa3, 0, side * (l * .405 - .1));
          put(.2, .64, l * .81 - .4, h + .8, 0x879aa3, side * (w * .395 - .1));
          for (const edge of [-1, 1]) put(1.15, body + .6, 1.15, 0, 0x405565, side * (w / 2 - .38), edge * (l / 2 - .38));
          put(w + 1.2, .55, l + 1.2, Math.round(body / 6.8) * 3.4 + side * 3.4, 0xc7c5b8);
        }
      } else if (style === 'hotel') {
        for (const side of [-1, 1]) put(1.2, h, l + .8, 0, 0xece1c6, side * w * .4);
        for (let floor = 3.4; floor < h - .1; floor += 3.4) put(w * .78, .28, l + 2.6, floor, 0xe8e1cd);
        put(w * .42, 1.5, l * .44, h + .45, 0x537082);
      } else {
        put(w + 2.2, .42, l + 2.2, 3.4, 0xf1e5c8);
        put(w + 2.6, .45, l + 2.6, h + .1, b.color === 0xe2ceac || b.color === 0xe7dfc9 ? 0xab6242 : 0x56868c);
        put(w * .43, .25, l * .75, h + .55, 0x476471, -w * .21);
      }
      const roof = tower ? .8 : style === 'villa' ? .55 : .48;
      put(w * .21, 2.85 - roof, l * .26, h + roof, 0x899394, tower ? 0 : w * .34);
    }
    mesh.computeBoundingSphere();
    parent.add(mesh);
    this.tiles.set(key, { mesh, plots });
    this.count += plots.length;
  }

  roofHeight(x: number, z: number, halfX: number, halfZ: number): number {
    let top = -Infinity;
    if (!this.count) return top;
    for (let cx = Math.floor((x - halfX) / CHUNK_SIZE); cx <= Math.floor((x + halfX) / CHUNK_SIZE); cx++) {
      for (let cz = Math.floor((z - halfZ) / CHUNK_SIZE); cz <= Math.floor((z + halfZ) / CHUNK_SIZE); cz++) {
        const mesh = this.tiles.get(`${cx},${cz}`)?.mesh;
        if (!mesh) continue;
        // Each instance is an axis-aligned box in tile coordinates, including roof fixtures.
        const m = mesh.instanceMatrix.array, px = x - cx * CHUNK_SIZE, pz = z - cz * CHUNK_SIZE;
        for (let i = 0; i < mesh.count * 16; i += 16) {
          if (Math.abs(px - m[i + 12]) < halfX + m[i] / 2 && Math.abs(pz - m[i + 14]) < halfZ + m[i + 10] / 2)
            top = Math.max(top, m[i + 13] + m[i + 5] / 2);
        }
      }
    }
    return top;
  }

  constrain(p: { x: number; y: number; z: number }, px: number, pz: number, radius: number): boolean {
    if (!this.count) return false;
    const tile = this.tiles.get(`${Math.floor(p.x / CHUNK_SIZE)},${Math.floor(p.z / CHUNK_SIZE)}`);
    if (!tile) return false;
    for (const b of tile.plots) {
      if (p.y < b.base || p.y > b.grade + b.height + 3) continue;
      if (p.y >= b.grade && p.y < b.grade + 3.3) {
        const x = b.x + (p.x < b.x ? -1 : 1) * b.width * .18, z = b.z + b.length / 2 + 2.05;
        const reach = radius + .16;
        if (Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach) {
          if (Math.abs(px - x) > Math.abs(pz - z)) p.x = x + (px < x ? -reach : reach);
          else p.z = z + (pz < z ? -reach : reach);
          return true;
        }
      }
      const reach = radius + (p.y < b.grade ? 2.5 : 0);
      const dx = b.width / 2 + reach, dz = b.length / 2 + reach;
      const overlapX = dx - Math.abs(p.x - b.x), overlapZ = dz - Math.abs(p.z - b.z);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      if (Math.abs(px - b.x) >= dx || Math.abs(pz - b.z) < dz && overlapX < overlapZ) p.x = b.x + (px < b.x ? -dx : dx);
      else p.z = b.z + (pz < b.z ? -dz : dz);
      return true;
    }
    return false;
  }

  remove(key: string): void {
    const tile = this.tiles.get(key);
    if (!tile) return;
    tile.mesh.removeFromParent(); tile.mesh.dispose();
    this.count -= tile.plots.length;
    this.tiles.delete(key);
  }

  dispose(): void {
    for (const key of this.tiles.keys()) this.remove(key);
    this.box.dispose(); this.material.dispose();
  }
}

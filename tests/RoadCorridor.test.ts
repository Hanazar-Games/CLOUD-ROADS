import { describe, expect, it } from 'vitest';
import { RoadCorridor } from '../src/road/RoadCorridor';
import { RoadSpine } from '../src/road/RoadSpine';
import { TerrainGenerator } from '../src/terrain/TerrainGenerator';
import { TerrainChunk } from '../src/terrain/TerrainChunk';
import { RoadMesh } from '../src/road/RoadMesh';
import { roadFrame } from '../src/road/RoadFrame';
import { MeshStandardMaterial, Raycaster, Scene, Vector3 } from 'three';
import { DEFAULT_OPTIONS, type WorldOptions } from '../src/world/WorldOptions';
import { HeightFunction } from '../src/terrain/HeightFunction';
import { roadProfile } from '../src/road/RoadProfile';
import { BridgeDetector } from '../src/bridge/BridgeDetector';

describe('RoadCorridor', () => {
  it('invalidates an equal-distance terrain tie when road order changes', () => {
    const edge = (y: number) => {
      const a = { x: 128, y, z: 0, nx: 0, ny: 1, nz: 0, ground: 1 };
      return { a, b: { ...a, z: 256 } };
    };
    const roads = [edge(40), edge(52)];
    const first = new RoadCorridor(roads), second = new RoadCorridor([...roads].reverse());
    expect(first.height(128, 128, 75)).not.toBe(second.height(128, 128, 75));
    expect(first.signature(0, 0)).not.toBe(second.signature(0, 0));
    expect(first.signature(0, 0)).toBe(new RoadCorridor(structuredClone(roads)).signature(0, 0));
  });

  it('limits road fill to five metres and preserves mountains beyond local earthworks', () => {
    const corridor = new RoadCorridor([{
      a: { x: 0, y: 200, z: 300, nx: 0, ny: 1, nz: 0, ground: 1 },
      b: { x: 0, y: 200, z: -300, nx: 0, ny: 1, nz: 0, ground: 1 },
    }]);
    for (const x of [0, 8, 16, 24, 40]) expect(corridor.height(x, 0, 20) - 20).toBeLessThanOrEqual(5);
    for (const x of [-65, 65, 120]) for (const natural of [20, 500]) expect(corridor.height(x, 0, natural)).toBe(natural);
  });

  it('cuts and fills a banked roadbed, blends slopes and preserves distant terrain', () => {
    const corridor = new RoadCorridor([{
      a: { x: 0, y: 200, z: 300, nx: -0.02, ny: 1, nz: 0, ground: 1 },
      b: { x: 0, y: 200, z: -300, nx: -0.02, ny: 1, nz: 0, ground: 1 },
    }]);
    for (const natural of [196, 500]) {
      expect(corridor.height(0, 0, natural)).toBeCloseTo(199.92, 5);
      expect(corridor.height(5, 0, natural)).toBeCloseTo(200.02, 5);
      expect(corridor.height(300, 0, natural)).toBe(natural);
      const transition = corridor.height(25, 0, natural);
      expect(transition).toBeGreaterThan(Math.min(200, natural));
      expect(transition).toBeLessThan(Math.max(202, natural));
    }
  });

  it('has identical coupled chunk boundaries and local subsets independent of load order', () => {
    const spine = new RoadSpine('CLOUD-ROAD-001');
    while (!spine.update(-400, 8)) { /* Load the corridor. */ }
    const corridor = RoadCorridor.fromSamples(spine.samples);
    const terrain = new TerrainGenerator('CLOUD-ROAD-001');
    const a = terrain.generate(0, -1, 64, corridor.forChunk(0, -1));
    const b = terrain.generate(0, 0, 64, corridor.forChunk(0, 0));
    for (let col = 0; col <= 64; col++) {
      const ai = (64 * 65 + col) * 3, bi = col * 3;
      expect(a.positions[ai + 1]).toBe(b.positions[bi + 1]);
      expect(a.normals.slice(ai, ai + 3)).toEqual(b.normals.slice(bi, bi + 3));
    }
    const copied = structuredClone(corridor.forChunk(0, -1));
    expect(terrain.generate(0, -1, 64, copied).positions).toEqual(a.positions);
    expect(corridor.needsDetail(0, -1)).toBe(true);
    expect(corridor.needsDetail(1000, 1000)).toBe(false);
    expect(corridor.forChunk(1000, 1000)).toEqual([]);
  });

  it.each<[string, Readonly<WorldOptions>]>([
    ['CLOUD-ROAD-001', DEFAULT_OPTIONS], ['ROAD-TEST-002', DEFAULT_OPTIONS],
    ['NARROW', { ...DEFAULT_OPTIONS, roadWidth: 6 }], ['WIDE', { ...DEFAULT_OPTIONS, roadWidth: 10 }],
    ['HIGHWAY', { ...DEFAULT_OPTIONS, terrain: 'forest', roadType: 'highway', roadWidth: 10 }],
    ['DESERT', { ...DEFAULT_OPTIONS, terrain: 'desert', roadType: 'highway', roadWidth: 6 }],
  ])('supports the actual road triangles and shoulders for %s', (seed, options) => {
    const height = new HeightFunction(seed, options.terrain, options.roadType, options), spine = new RoadSpine(seed, height.roadTerrain, options);
    while (!spine.update(-800, 8)) { /* Load enough road to test both sides of chunk seams. */ }
    const bridges = new BridgeDetector(height, options).detect(spine.samples);
    const corridor = RoadCorridor.fromSamples(spine.samples, bridges, options);
    const generator = new TerrainGenerator(seed, options);
    const road = new RoadMesh(new Scene(), options);
    road.update(spine, 0, 0, true);
    road.mesh.updateMatrixWorld(true);
    const material = new MeshStandardMaterial();
    const chunks = new Map<string, TerrainChunk>();
    const ray = new Raycaster();
    for (let i = 13; i < spine.samples.length - 1; i += 13) {
      const sample = spine.samples[i], { right } = roadFrame(sample);
      const profile = roadProfile(options);
      for (const offset of profile.centers.flatMap(center => [center - profile.halfWidth + 0.2, center, center + profile.halfWidth - 0.2])) {
        const x = sample.position.x + right.x * offset, z = sample.position.z + right.z * offset;
        const cx = Math.floor(x / 256), cz = Math.floor(z / 256), key = `${cx},${cz}`;
        let chunk = chunks.get(key);
        if (!chunk) {
          chunk = new TerrainChunk(64, material);
          chunk.apply({ key, x: cx, z: cz, cells: 64 }, generator.generate(cx, cz, 64, corridor.forChunk(cx, cz)), 0, 0);
          chunk.mesh.updateMatrixWorld(true);
          chunks.set(key, chunk);
        }
        ray.set(new Vector3(x, sample.position.y + 10, z), new Vector3(0, -1, 0));
        const groundHit = ray.intersectObject(chunk.mesh)[0], roadHit = ray.intersectObject(road.mesh)[0];
        expect(groundHit).toBeDefined();
        expect(roadHit).toBeDefined();
        const gap = roadHit.point.y - groundHit.point.y;
        expect(gap).toBeGreaterThan(0.01);
        if (!bridges.some(span => sample.distance >= span.start.distance - 8 && sample.distance <= span.end.distance + 8)) expect(gap).toBeLessThan(0.2);
      }
    }
    for (const chunk of chunks.values()) chunk.dispose();
    road.dispose();
    material.dispose();
  }, 30_000);
});

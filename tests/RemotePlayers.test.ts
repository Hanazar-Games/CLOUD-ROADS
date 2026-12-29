import { Euler, Mesh, Quaternion, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { VehiclePhysics } from '../src/vehicle/VehiclePhysics';
import { RemotePlayers } from '../src/multiplayer/RemotePlayers';
import type { PlayerPose } from '../src/multiplayer/protocol';

it('renders a player using absolute coordinates after either client rebases and removes its model on departure', () => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ roundRect() {}, fill() {}, fillText() {} }) }),
  });
  const scene = new Scene(), remote = new RemotePlayers(scene);
  try {
    const pose: PlayerPose = { kind: 'foot', model: '', x: 22050, y: 800, z: -75010, heading: .5, pitch: 0, roll: 0 };
    remote.receive([{ id: 'friend', number: 2, pose }]);
    remote.update(0, { x: 22000, z: -75000 }, new Vector3(45, 803, -12));
    const model = scene.getObjectByName('remote-player-2');
    expect(model?.visible).toBe(true);
    expect(model?.position.toArray()).toEqual([50, 800, -10]);
    remote.update(1 / 60, { x: 22500, z: -75500 }, new Vector3(-455, 803, 488));
    expect(model?.position.toArray()).toEqual([-450, 800, 490]);
    remote.receive([{ id: 'friend', number: 2, pose: { ...pose, x: 22056 } }]);
    remote.update(1 / 60, { x: 22500, z: -75500 }, new Vector3(-455, 803, 488));
    expect(model?.position.x).toBeGreaterThan(-450);
    expect(model?.position.x).toBeLessThan(-444);
    remote.receive([]);
    expect(scene.getObjectByName('remote-player-2')).toBeUndefined();
  } finally {
    remote.dispose();
    vi.unstubAllGlobals();
  }
});

it('keeps remote trailers attached on curves and grades and releases every mesh after a vehicle switch', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ roundRect() {}, fill() {}, fillText() {} }) }) });
  const scene = new Scene(), remote = new RemotePlayers(scene);
  try {
    const car = new VehiclePhysics('roadTrain');
    const pose: PlayerPose = {
      kind: 'car', model: car.kind, x: 11000, y: 5, z: 22500, heading: -.7, pitch: .15, roll: .06,
      trailers: [-.5, 0, .3].map(heading => ({ heading, pitch: -.05, roll: .13 })),
    };
    const origin = { x: 10990, z: 22450 };
    const show = (next: PlayerPose, dt = 0) => {
      remote.receive([{ id: 'guest', number: 2, pose: next }]);
      remote.update(dt, origin, new Vector3());
      const parts: Mesh[] = [];
      scene.getObjectByName('remote-player-2')!.traverse(child => { if (child instanceof Mesh) parts.push(child); });
      return parts;
    };
    const check = (snapshot: PlayerPose) => {
      const parts = show(snapshot);
      expect(parts).toHaveLength(4);
      const { x, y, z, heading, pitch, roll } = snapshot;
      Object.assign(car, { x, y, z, heading, pitch, roll });
      car.trailers.forEach((trailer, i) => {
        Object.assign(trailer, car.hitch(i), snapshot.trailers![i]);
        const point = new Vector3(trailer.x - origin.x, trailer.y, trailer.z - origin.z);
        expect(parts[i + 1].getWorldPosition(new Vector3()).distanceTo(point)).toBeLessThan(1e-8);
        const rotation = new Quaternion().setFromEuler(new Euler(trailer.pitch, -trailer.heading, trailer.roll, 'YXZ'));
        expect(parts[i + 1].getWorldQuaternion(new Quaternion()).angleTo(rotation)).toBeLessThan(1e-6);
      });
      return parts;
    };
    const parts = check(pose);
    origin.x += 16;
    check(pose);
    const turning = { ...pose, x: pose.x + 8, heading: -.45, trailers: pose.trailers!.map(t => ({ ...t, heading: t.heading + .12, pitch: .02 })) };
    const previous = parts.slice(1).map(part => part.getWorldQuaternion(new Quaternion()));
    show(turning, 1 / 60);
    turning.trailers.forEach((trailer, index) => {
      const current = parts[index + 1], parent = parts[index];
      const hitch = parent.localToWorld(new Vector3(0, 0, -car.profile.trailers![index].hitchAlong));
      expect(current.getWorldPosition(new Vector3()).distanceTo(hitch)).toBeLessThan(1e-8);
      const target = new Quaternion().setFromEuler(new Euler(trailer.pitch, -trailer.heading, trailer.roll, 'YXZ'));
      const delta = current.getWorldQuaternion(new Quaternion()).angleTo(target);
      expect(delta).toBeGreaterThan(.001);
      expect(delta).toBeLessThan(previous[index].angleTo(target));
    });
    show(turning, 2);
    check(turning);
    check({ ...pose, x: 12000, heading: 1.3, trailers: pose.trailers!.map(t => ({ ...t, heading: t.heading + 1 })) });
    const dispose = parts.map(p => vi.spyOn(p.geometry, 'dispose'));
    const [sedan] = show({ ...pose, model: 'sedan', trailers: undefined });
    for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
    const release = vi.spyOn(sedan.geometry, 'dispose');
    remote.receive([]);
    expect(release).toHaveBeenCalledOnce();
  } finally {
    remote.dispose();
    vi.unstubAllGlobals();
  }
});

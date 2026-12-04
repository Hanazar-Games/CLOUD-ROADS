import { Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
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

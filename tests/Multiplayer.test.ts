import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { expect, it, vi } from 'vitest';
import { DEFAULT_OPTIONS } from '../src/world/WorldOptions';
import { DEFAULT_RAIL_GEOMETRY } from '../src/metro/MetroConfig';
import { ROOM_CODE, readPlayerPose, type PlayerPose, type RoomMessage } from '../src/multiplayer/protocol';
import { attachRoomRelay } from '../tools/multiplayer/relay';
import { vehicleProfiles, type VehicleProfile } from '../src/vehicle/VehicleConfig';

it('matches every playable vehicle to the correct number of trailer orientations', () => {
  const attitude = { heading: .5, pitch: .1, roll: -.2 };
  const pose = { kind: 'car', x: 8, y: 1, z: 42, ...attitude };
  for (const [model, profile] of Object.entries<VehicleProfile>(vehicleProfiles)) {
    const snapshot = { ...pose, model, trailers: profile.trailers?.map(() => attitude) };
    expect(readPlayerPose(snapshot), model).toEqual(snapshot);
  }
  expect(readPlayerPose({ ...pose, model: 'roadTrain' })).toBeUndefined();
  expect(readPlayerPose({ ...pose, model: 'semi20', trailers: [attitude, attitude] })).toBeUndefined();
  expect(readPlayerPose({ ...pose, model: 'semi20', trailers: [{ ...attitude, roll: Infinity }] })).toBeUndefined();
  expect(readPlayerPose({ ...pose, model: 'semi20', trailers: [null] })).toBeUndefined();
  expect(readPlayerPose({ ...pose, model: 'constructor' })).toBeUndefined();
  expect(readPlayerPose({ ...pose, kind: 'plane', model: 'j20', trailers: [attitude] })).toBeUndefined();
});

it('shares the host map and poses within one room and removes departing players', async () => {
  const server = createServer();
  const stop = attachRoomRelay(server, '/multiplayer');
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const origin = `http://127.0.0.1:${address.port}`;
  const url = origin.replace('http:', 'ws:') + '/multiplayer';
  const connect = async () => {
    const socket = new WebSocket(url, { origin });
    const messages: RoomMessage[] = [];
    socket.on('message', raw => { messages.push(JSON.parse(raw.toString())); });
    await once(socket, 'open');
    return {
      socket,
      send(message: object) { socket.send(JSON.stringify(message)); },
      welcome: () => vi.waitFor(() => {
        const welcome = messages.find(message => message.type === 'welcome');
        if (!welcome) throw new Error('Waiting for welcome');
        return welcome;
      }),
      players: () => messages.filter(message => message.type === 'players').at(-1)?.players,
      errors: () => messages.filter(message => message.type === 'error').map(message => message.reason),
    };
  };

  try {
    const [host, friend, spectator] = await Promise.all([connect(), connect(), connect()]);
    const world = { seed: 'ROOM-FOREST', options: { ...DEFAULT_OPTIONS, terrain: 'forest', routeStyle: 3 },
      metroLayout: { firstGap: 800, secondGap: 1600, spacing: 'random', spacingSeed: 73,
        track: { ...DEFAULT_RAIL_GEOMETRY, radius: 700, yardOffset: 77 } } };
    host.send({ type: 'create', world });
    const owner = await host.welcome();
    expect(owner.code).toMatch(ROOM_CODE);
    friend.send({ type: 'join', code: owner.code });
    const guest = await friend.welcome();
    expect(guest.world).toEqual(world);
    expect(guest.id).not.toEqual(owner.id);
    spectator.send({ type: 'create', world: { ...world, seed: 'SEPARATE' } });
    expect((await spectator.welcome()).code).not.toEqual(owner.code);

    const pose: PlayerPose = { kind: 'plane', model: 'j20', x: 98321, y: 800, z: -400023, heading: 1, pitch: .1, roll: 2, gear: .7 };
    friend.send({ type: 'pose', id: owner.id, pose });
    await vi.waitFor(() => {
      expect(host.players()).toEqual([
        { id: owner.id, number: 1, pose: null },
        { id: guest.id, number: 2, pose },
      ]);
    });
    expect(spectator.players()).toHaveLength(1);
    expect(spectator.players()?.[0].pose).toBeNull();

    friend.send({ type: 'pose', pose: { ...pose, x: 1e20 } });
    const walking: PlayerPose = { kind: 'foot', model: '', x: pose.x, y: 500, z: pose.z, heading: 0, pitch: 0, roll: 0 };
    host.send({ type: 'pose', pose: walking });
    await vi.waitFor(() => {
      expect(host.players()?.[0].pose).toEqual(walking);
      expect(host.players()?.[1].pose).toEqual(pose);
    });
    const train: PlayerPose = { ...walking, kind: 'car', model: 'roadTrain',
      trailers: [.1, .2, .3].map(heading => ({ heading, pitch: -.02, roll: .04 })) };
    friend.send({ type: 'pose', pose: train });
    await vi.waitFor(() => expect(host.players()?.[1].pose).toEqual(train));
    friend.socket.close();
    await vi.waitFor(() => expect(host.players()).toHaveLength(1));
    host.socket.close();
    await once(host.socket, 'close');
    const late = await connect();
    late.send({ type: 'join', code: owner.code });
    await vi.waitFor(() => expect(late.errors()).toContain('missing'));
  } finally {
    stop();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

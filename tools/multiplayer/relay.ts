import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Http2SecureServer } from 'node:http2';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { ROOM_CODE, ROOM_LIMIT, SNAPSHOT_MS, readPlayerPose, readRoomWorld, type RoomMessage, type RoomPlayer, type RoomWorld } from '../../src/multiplayer/protocol.ts';

interface Room {
  code: string;
  world: RoomWorld;
  players: Map<WebSocket, RoomPlayer>;
  dirty: boolean;
}

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function attachRoomRelay(server: Server | Http2SecureServer, path: string): () => void {
  const relay = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const rooms = new Map<string, Room>();

  function send(socket: WebSocket, message: RoomMessage): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 65536) { socket.terminate(); return; }
    socket.send(JSON.stringify(message));
  }

  function broadcast(room: Room): void {
    room.dirty = false;
    const message: RoomMessage = { type: 'players', players: [...room.players.values()] };
    for (const socket of room.players.keys()) send(socket, message);
  }

  const live = new Set<WebSocket>();
  const publish = setInterval(() => {
    for (const room of rooms.values()) if (room.dirty) broadcast(room);
  }, SNAPSHOT_MS).unref();
  const heartbeat = setInterval(() => {
    for (const socket of relay.clients) {
      if (!live.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, 20000).unref();

  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (request.url?.split('?')[0] !== path) return;
    let sameOrigin = false;
    try { sameOrigin = new URL(request.headers.origin ?? '').host === request.headers.host; }
    catch { /* The browser must supply a same-origin Origin header. */ }
    if (!sameOrigin || relay.clients.size >= 256) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    relay.handleUpgrade(request, socket, head, client => relay.emit('connection', client, request));
  };
  server.on('upgrade', upgrade);

  relay.on('connection', socket => {
    live.add(socket);
    socket.on('pong', () => live.add(socket));
    socket.on('error', () => socket.terminate());
    let room: Room | undefined, player: RoomPlayer | undefined;
    let lastPose = -Infinity, windowStart = performance.now(), messages = 0;
    const deadline = setTimeout(() => socket.close(1008, 'Join timeout'), 10000).unref();
    socket.on('message', (data, binary) => {
      const now = performance.now();
      if (now - windowStart >= 1000) { messages = 0; windowStart = now; }
      if (binary || ++messages > 48) { socket.close(1008, 'Invalid traffic'); return; }
      let message: Record<string, unknown>;
      try { message = JSON.parse(data.toString()); }
      catch { socket.close(1007, 'Invalid JSON'); return; }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        socket.close(1007, 'Invalid message'); return;
      }

      if (room && player) {
        if (message.type !== 'pose' || now - lastPose < 50) return;
        const pose = message.pose === null ? null : readPlayerPose(message.pose);
        if (pose === undefined) return;
        lastPose = now;
        player.pose = pose;
        room.dirty = true;
        return;
      }

      if (message.type === 'create') {
        const world = readRoomWorld(message.world);
        if (!world) { send(socket, { type: 'error', reason: 'invalid' }); return; }
        if (rooms.size >= 128) { send(socket, { type: 'error', reason: 'busy' }); return; }
        let code: string;
        do { code = Array.from(randomBytes(8), byte => alphabet[byte & 31]).join(''); } while (rooms.has(code));
        room = { code, world, players: new Map(), dirty: false };
        rooms.set(code, room);
      } else if (message.type === 'join' && typeof message.code === 'string' && ROOM_CODE.test(message.code)) {
        const target = rooms.get(message.code);
        if (!target) { send(socket, { type: 'error', reason: 'missing' }); return; }
        if (target.players.size >= ROOM_LIMIT) { send(socket, { type: 'error', reason: 'full' }); return; }
        room = target;
      } else {
        send(socket, { type: 'error', reason: 'invalid' }); return;
      }

      const usedNumbers = new Set([...room.players.values()].map(player => player.number));
      let number = 1;
      while (usedNumbers.has(number)) number++;
      player = { id: randomUUID(), number, pose: null };
      room.players.set(socket, player);
      clearTimeout(deadline);
      send(socket, { type: 'welcome', id: player.id, code: room.code, world: room.world });
      broadcast(room);
    });
    socket.on('close', () => {
      live.delete(socket);
      clearTimeout(deadline);
      if (!room) return;
      room.players.delete(socket);
      if (!room.players.size) rooms.delete(room.code);
      else broadcast(room);
    });
  });

  const dispose = () => {
    clearInterval(publish); clearInterval(heartbeat);
    server.off('upgrade', upgrade);
    server.off('close', dispose);
    for (const socket of relay.clients) socket.terminate();
    relay.close();
  };
  server.once('close', dispose);
  return dispose;
}

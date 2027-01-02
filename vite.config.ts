import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { attachRoomRelay } from './tools/multiplayer/relay.ts';
import { ROOM_PATH } from './src/multiplayer/protocol.ts';

function multiplayerRooms(): Plugin {
  const path = (base: string) => `${base === './' ? '/' : base}${ROOM_PATH}`;
  return {
    name: 'cloud-roads-rooms',
    configureServer(server) {
      if (server.httpServer) attachRoomRelay(server.httpServer, path(server.config.base));
    },
    configurePreviewServer(server) {
      attachRoomRelay(server.httpServer, path(server.config.base));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [multiplayerRooms()],
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: process.env.CI ? 15_000 : 5_000,
  },
});

import type { Scene, Vector3 } from 'three';
import { element } from '../debug/DebugUI';
import { RemotePlayers } from './RemotePlayers';
import {
  ROOM_CODE, ROOM_LIMIT, ROOM_PATH, SNAPSHOT_MS, readPlayerPose, readRoomWorld,
  type PlayerPose, type RoomMessage, type RoomPlayer, type RoomRequest, type RoomWorld,
} from './protocol';

const errors = {
  invalid: '房间资料无效，请核对房间码或地图设置。',
  missing: '房间不存在或已关闭，请向对方索取新的房间码。',
  full: '房间已满，可请房主新建一个房间。',
  busy: '联机服务器已满，请稍后再试。',
};
const travel = { foot: '徒步探索', car: '驾车', plane: '飞行' };

export class Multiplayer {
  private readonly dialog = element<HTMLDialogElement>('multiplayer-dialog');
  private readonly button = element<HTMLButtonElement>('multiplayer-toggle');
  private readonly status = element('multiplayer-status');
  private readonly code = element<HTMLInputElement>('multiplayer-code');
  private readonly invite = element<HTMLInputElement>('multiplayer-invite');
  private readonly lobby = element('multiplayer-lobby');
  private readonly connected = element('multiplayer-connected');
  private readonly roster = element('multiplayer-players');
  private readonly controller = new AbortController();
  private readonly remote: RemotePlayers;
  private socket?: WebSocket;
  private id?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private snapshotTime = 0;
  private lastSent = '';
  private renderedRoster = '';
  world?: RoomWorld;

  constructor(scene: Scene, host: { getWorld(): RoomWorld; useWorld(world: RoomWorld): boolean; prepareDialog(): void; focusGame(): void }) {
    this.remote = new RemotePlayers(scene);
    const options = { signal: this.controller.signal };
    const show = () => {
      if (this.dialog.open || this.button.disabled) return;
      host.prepareDialog();
      this.dialog.showModal();
    };
    this.button.addEventListener('click', show, options);
    this.dialog.addEventListener('close', host.focusGame, options);
    element('multiplayer-create').addEventListener('click', () => this.connect({ type: 'create', world: host.getWorld() }, host.useWorld), options);
    element('multiplayer-join').addEventListener('submit', event => {
      event.preventDefault();
      const code = this.code.value.trim().toUpperCase();
      if (!ROOM_CODE.test(code)) { this.status.textContent = '请输入 8 位房间码。'; this.code.focus(); return; }
      this.connect({ type: 'join', code }, host.useWorld);
    }, options);
    element('multiplayer-leave').addEventListener('click', () => {
      this.disconnect('已退出房间。');
      element('multiplayer-create').focus();
    }, options);
    element('multiplayer-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.invite.value);
        if (this.world) this.status.textContent = '邀请链接已复制。';
      } catch {
        this.invite.select();
        if (this.world) this.status.textContent = '邀请链接已选中，可以手动复制。';
      }
    }, options);
    const invited = new URL(location.href).searchParams.get('room')?.trim().toUpperCase();
    if (invited && ROOM_CODE.test(invited)) {
      this.code.value = invited;
      queueMicrotask(() => { if (!this.controller.signal.aborted) show(); });
    }
  }

  get open(): boolean { return this.dialog.open; }

  private connect(request: RoomRequest, acceptWorld: (world: RoomWorld) => boolean): void {
    if (this.socket) return;
    const url = new URL(ROOM_PATH, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const unavailable = '无法连接联机服务器，请确认打开的是提供房间服务的地址。';
    let socket: WebSocket;
    try { socket = new WebSocket(url); }
    catch { this.disconnect(unavailable); return; }
    this.socket = socket;
    this.setPending(true);
    this.status.textContent = '正在连接房间…';
    this.timer = setTimeout(() => {
      if (this.socket === socket) this.disconnect(unavailable);
    }, 8000);
    socket.addEventListener('open', () => {
      if (this.socket === socket) socket.send(JSON.stringify(request));
    });
    socket.addEventListener('message', event => {
      if (this.socket !== socket) return;
      let message: RoomMessage;
      try { message = JSON.parse(event.data); }
      catch { return; }
      if (message?.type === 'welcome' && !this.id) {
        const world = readRoomWorld(message.world);
        if (!world || !ROOM_CODE.test(message.code) || typeof message.id !== 'string' || !acceptWorld(world)) {
          this.disconnect('无法加载房间地图，请重试。');
          return;
        }
        clearTimeout(this.timer);
        this.setPending(false);
        this.id = message.id;
        this.world = world;
        this.status.textContent = '';
        this.code.value = message.code;
        element('multiplayer-room-code').textContent = message.code;
        element('multiplayer-world').textContent = world.seed;
        const share = new URL(location.href);
        share.searchParams.delete('seed');
        share.searchParams.set('room', message.code);
        this.invite.value = share.href;
        this.lobby.hidden = true; this.connected.hidden = false;
        if (this.dialog.open) element('multiplayer-copy').focus();
      } else if (message?.type === 'players' && this.id && Array.isArray(message.players) && message.players.length <= ROOM_LIMIT) {
        const players = message.players.filter(p => p && typeof p.id === 'string' && Number.isInteger(p.number) && p.number >= 1 && p.number <= ROOM_LIMIT)
          .map(p => ({ ...p, pose: readPlayerPose(p.pose) ?? null }));
        this.remote.receive(players.filter(player => player.id !== this.id));
        this.syncRoster(players);
      } else if (message?.type === 'error' && Object.hasOwn(errors, message.reason)) {
        this.disconnect(errors[message.reason]);
      }
    });
    socket.addEventListener('close', () => {
      if (this.socket === socket) this.disconnect(this.id ? '房间连接已断开，可使用原房间码重新加入。' : unavailable);
    });
  }

  private syncRoster(players: RoomPlayer[]): void {
    const key = players.map(player => `${player.id}:${player.pose?.kind ?? ''}`).join('|');
    if (key === this.renderedRoster) return;
    this.renderedRoster = key;
    this.button.textContent = `联机 · ${players.length}`;
    element('multiplayer-count').textContent = `${players.length} / ${ROOM_LIMIT}`;
    this.roster.replaceChildren(...players.map(player => {
      const item = document.createElement('li');
      item.textContent = `玩家 ${player.number}${player.id === this.id ? '（你）' : ''} · ${player.pose ? travel[player.pose.kind] : '准备中'}`;
      return item;
    }));
  }

  private setPending(active: boolean): void {
    for (const id of ['multiplayer-create', 'multiplayer-submit', 'multiplayer-code']) {
      element<HTMLButtonElement | HTMLInputElement>(id).disabled = active;
    }
  }

  update(dt: number, origin: { x: number; z: number }, camera: Vector3, pose: PlayerPose | null): void {
    const socket = this.socket;
    if (!this.id || socket?.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now >= this.snapshotTime && socket.bufferedAmount < 8192) {
      this.snapshotTime = now + SNAPSHOT_MS;
      const message = JSON.stringify({ type: 'pose', pose });
      if (message !== this.lastSent) { this.lastSent = message; socket.send(message); }
    }
    this.remote.update(dt, origin, camera);
  }

  private disconnect(message: string): void {
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    clearTimeout(this.timer);
    this.world = undefined;
    this.id = undefined;
    this.snapshotTime = 0;
    this.lastSent = '';
    this.renderedRoster = '';
    this.remote.receive([]);
    this.roster.replaceChildren();
    this.button.textContent = '联机';
    this.setPending(false);
    this.lobby.hidden = false; this.connected.hidden = true;
    this.status.textContent = message;
  }

  screenAvailable(available: boolean): void {
    this.button.disabled = !available;
    if (!available && this.dialog.open) this.dialog.close();
  }

  dispose(): void {
    this.controller.abort();
    this.dialog.close();
    this.disconnect('');
    this.remote.dispose();
  }
}

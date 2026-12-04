import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, Color, Group, Mesh, MeshStandardMaterial, Quaternion, Euler,
  Sprite, SpriteMaterial, Vector3, type Scene,
} from 'three';
import { AIRCRAFT } from '../aviation/aircraft-flight.js';
import { disposeAircraftObject, loadAircraftModel, updateAircraftGearModel } from '../aviation/aircraft-models.js';
import { vehicleProfiles, type VehicleKind } from '../vehicle/VehicleConfig';
import { vehicleProxy } from '../vehicle/VehicleProxy';
import type { PlayerPose, RoomPlayer } from './protocol';

const colors = [0x69e5da, 0xf4cb77, 0x93b9ff, 0xf39ea7, 0xb3d788, 0xc1abf8, 0xf5a67f, 0x83d6f7];
const attitude = new Euler(0, 0, 0, 'YXZ');
const targetRotation = new Quaternion();
const targetPosition = new Vector3();

interface Peer {
  root: Group;
  label: Sprite;
  labelHeight: number;
  setGear?: (position: number) => void;
  pose: PlayerPose;
  position: Vector3;
  release: () => void;
}

export class RemotePlayers {
  private readonly peers = new Map<string, Peer>();
  private readonly root = new Group();
  private players: RoomPlayer[] = [];

  constructor(scene: Scene) {
    this.root.name = 'multiplayer-players';
    scene.add(this.root);
  }

  receive(players: RoomPlayer[]): void {
    this.players = players;
    for (const [id, peer] of this.peers) {
      const player = players.find(player => player.id === id);
      if (!player?.pose || player.pose.kind !== peer.pose.kind || player.pose.model !== peer.pose.model) {
        peer.release();
        this.peers.delete(id);
      } else {
        peer.pose = player.pose;
      }
    }
  }

  update(dt: number, origin: { x: number; z: number }, camera: Vector3): void {
    const blend = -Math.expm1(-dt * 15);
    for (const { id, number, pose } of this.players) {
      if (!pose) continue;
      const distance = Math.hypot(pose.x - origin.x - camera.x, pose.y - camera.y, pose.z - origin.z - camera.z);
      const drawDistance = pose.kind === 'plane' ? 18000 : 2500;
      let peer = this.peers.get(id);
      if (!peer && distance <= drawDistance) {
        peer = this.create(pose, number);
        this.peers.set(id, peer);
      }
      if (!peer) continue;
      targetPosition.set(pose.x, pose.y, pose.z);
      targetRotation.setFromEuler(attitude.set(pose.pitch, -pose.heading, pose.kind === 'plane' ? -pose.roll : pose.roll));
      if (peer.position.distanceToSquared(targetPosition) > 130 ** 2) {
        peer.position.copy(targetPosition);
        peer.root.quaternion.copy(targetRotation);
      } else {
        peer.position.lerp(targetPosition, blend);
        peer.root.quaternion.slerp(targetRotation, blend);
      }
      peer.setGear?.(pose.gear ?? 0);
      peer.root.position.set(peer.position.x - origin.x, peer.position.y, peer.position.z - origin.z);
      peer.root.visible = distance <= drawDistance && peer.root.position.distanceToSquared(camera) > 1.1 ** 2;
      peer.label.visible = peer.root.visible;
      peer.label.position.copy(peer.root.position);
      peer.label.position.y += peer.labelHeight;
    }
  }

  private create(pose: PlayerPose, number: number): Peer {
    const root = new Group(), body = new Group();
    root.name = `remote-player-${number}`;
    root.add(body);
    const color = colors[(number - 1) % colors.length];
    const controller = new AbortController();
    const material = new MeshStandardMaterial({ color, roughness: .78 });
    let labelHeight = 2.2, releaseModel = () => {};
    const primitives: Mesh[] = [];
    const add = (geometry: BoxGeometry | CapsuleGeometry, x: number, y: number, z: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      body.add(mesh);
      primitives.push(mesh);
    };

    if (pose.kind === 'car' && Object.hasOwn(vehicleProfiles, pose.model)) {
      const kind = pose.model as VehicleKind, profile = vehicleProfiles[kind];
      const [chassis, ...trailers] = vehicleProxy(kind);
      trailers.forEach(geometry => geometry.dispose());
      const colors = chassis.getAttribute('color'), paint = chassis.getAttribute('paintMask'), tint = new Color(profile.paint);
      for (let i = 0; i < colors.count; i++) if (paint.getX(i)) colors.setXYZ(i, tint.r, tint.g, tint.b);
      material.color.set(0xffffff);
      material.vertexColors = true;
      body.add(new Mesh(chassis, material));
      releaseModel = () => chassis.dispose();
      labelHeight = profile.height + .35;
    } else if (pose.kind === 'plane') {
      labelHeight = 5;
      add(new BoxGeometry(1.4, 1.1, 7.5), 0, 0, 0);
      add(new BoxGeometry(8, .2, 1.4), 0, -.2, .6);
      add(new BoxGeometry(.2, 1.35, 1.25), 0, .5, 2.9);
      const aircraft = AIRCRAFT.find(aircraft => aircraft.id === pose.model);
      if (aircraft) void loadAircraftModel(aircraft, controller.signal).then(model => {
        if (controller.signal.aborted) { disposeAircraftObject(model); return; }
        for (const mesh of primitives) mesh.removeFromParent();
        let extension = -1;
        peer.setGear = position => {
          if (extension !== position) { updateAircraftGearModel(model, position); extension = position; }
        };
        body.add(model);
        releaseModel = () => disposeAircraftObject(model);
      }).catch(() => { /* Keep the proxy visible while the airframe is unavailable. */ });
    } else {
      add(new CapsuleGeometry(.27, 1.14, 4, 8), 0, .84, 0);
    }

    const canvas = document.createElement('canvas');
    canvas.width = 192; canvas.height = 56;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#102835';
    context.roundRect(0, 0, canvas.width, canvas.height, 16);
    context.fill();
    context.font = 'bold 29px system-ui';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = new Color(color).getStyle();
    context.fillText(`玩家 ${number}`, canvas.width / 2, canvas.height / 2);
    const texture = new CanvasTexture(canvas);
    const label = new Sprite(new SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false }));
    // Keep the label above the player while the vehicle banks or rolls.
    label.scale.set(pose.kind === 'plane' ? 7.2 : 2.4, pose.kind === 'plane' ? 2.1 : .7, 1);
    const container = new Group();
    container.add(root, label);
    this.root.add(container);
    const position = new Vector3(pose.x, pose.y, pose.z);
    root.quaternion.setFromEuler(attitude.set(pose.pitch, -pose.heading, pose.kind === 'plane' ? -pose.roll : pose.roll));
    const peer: Peer = {
      root, label, labelHeight, position, pose,
      release() {
        controller.abort();
        releaseModel();
        for (const mesh of primitives) mesh.geometry.dispose();
        material.dispose(); label.material.dispose(); texture.dispose();
        container.removeFromParent();
      },
    };
    return peer;
  }

  dispose(): void {
    this.receive([]);
    this.root.removeFromParent();
  }
}

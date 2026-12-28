import { Raycaster, Vector3, type PerspectiveCamera } from 'three';
import { railPose } from '../metro/RailFrame';
import { CHUNK_SIZE } from '../world/ChunkPlanner';
import type { World } from '../world/World';
import type { WorldView } from '../world/WorldLink';
import { version } from '../../package.json';

type Point = { x: number; y: number; z: number };
const xyz = (p: Point) => [p.x, p.y, p.z].map(n => n.toFixed(2)).join(' / ');

export function cameraView({ origin }: World, camera: PerspectiveCamera, direction = camera.getWorldDirection(new Vector3())): WorldView {
  const { x, y, z } = camera.position;
  return { x: x + origin.x, y, z: z + origin.z, heading: Math.atan2(direction.x, -direction.z),
    pitch: Math.atan2(direction.y, Math.hypot(direction.x, direction.z)), fov: camera.fov };
}

export function worldLocation(world: World, camera: PerspectiveCamera, mode: string, player?: Point) {
  const { origin, height, options, chunks, roadSample, metro } = world;
  const absolute = (p: Point) => ({ x: p.x + origin.x, y: p.y, z: p.z + origin.z });
  const direction = camera.getWorldDirection(new Vector3()), view = cameraView(world, camera, direction);
  const yaw = (view.heading * 180 / Math.PI + 360) % 360;
  const pitch = view.pitch * 180 / Math.PI;
  const hit = chunks.terrainHit(new Raycaster(camera.position, direction, camera.near, camera.far));
  const focus = hit && absolute(hit.point);
  const { x, z } = focus ?? view;
  const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
  const ground = world.sampleGround(x, z), water = height.water;
  const lines = [
    `CLOUD ROADS v${version} · ${mode}`,
    `Seed  ${world.seed}`,
    `XYZ   ${xyz(view)}`,
    `View  ${yaw.toFixed(1)}° / ${pitch.toFixed(1)}° · FOV ${camera.fov.toFixed(0)}°`,
    `Terrain XYZ  ${focus ? xyz(focus) : '—'}`,
    hit ? `Grid ${CHUNK_SIZE / hit.cells} m · Range ${hit.distance.toFixed(1)} m` : 'Grid —',
    `Chunk ${cx}, ${cz} · XZ ${(x - cx * CHUNK_SIZE).toFixed(1)} / ${(z - cz * CHUNK_SIZE).toFixed(1)}`,
    `${options.terrain} · ${height.naturalSample(x, z).toFixed(1)} → ${ground.height.toFixed(1)} m · ${(Math.acos(ground.normalY) * 180 / Math.PI).toFixed(1)}°`,
    `Water ${water ? `${water.kind} ${water.level.toFixed(1)} m · ${options.waterCoverage}%${ground.water ? ' · wet' : ''}` : 'off'}`,
  ];
  if (focus && water && ground.water) lines.push(`Water depth ${Math.max(0, water.level - focus.y).toFixed(2)} m`);
  if (player) lines.push(`Player XYZ  ${xyz(player)}`);
  if (roadSample && world.roadReady) lines.push(`Road  ${world.network.active.id} · ${roadSample.distance.toFixed(1)} m · ${(roadSample.grade * 100).toFixed(1)}%`);
  if (mode === 'rail') {
    const { train, line, elevation } = metro;
    const point = railPose(line.track(train.x, train.route, train.lane));
    lines.push(`Rail  ${train.route} #${train.lane + 1} · ${train.x.toFixed(1)} m · ${(train.speed * 3.6).toFixed(1)} km/h`,
      `Train ${train.freight?.model ?? metro.model} · ${xyz({ ...point, y: point.y + elevation })}`);
  }
  return lines.join('\n');
}

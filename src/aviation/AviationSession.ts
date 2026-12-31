import { Vector2, type Material, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import type { VisualEffects } from '../atmosphere/VisualEffects';
import { filmShader } from '../atmosphere/VisualShader';
import type { World } from '../world/World';
import type { AudioSystem } from '../audio/AudioSystem';
import type { createAircraftFlight } from './aircraft-flight.js';
import { mountAviation } from './aviation.js';
import { AudioEngine } from './audio.js';
import { FlightHorizon } from './FlightHorizon';
import { airportHeight, navigateAirport } from './airport.js';
import type { Multiplayer } from '../multiplayer/Multiplayer';
import { wrapAngle } from '../multiplayer/protocol';

type Flight = ReturnType<typeof createAircraftFlight>;
interface Environment { viewDistance: number; detailDistance: number; groundDetail: string; cloudSteps: number }
interface AviationHost {
  scene: Scene; camera: PerspectiveCamera; renderer: WebGLRenderer; world: World; audio: AudioSystem;
  film: VisualEffects['film'];
  resize(width: number, height: number): void;
  render(dt: number, running: boolean, distance: number, overview: boolean, cloudSteps: number, highAltitude: boolean): void;
  onExit(): void;
  multiplayer?: Pick<Multiplayer, 'world' | 'update'>;
  departure?: { aircraft: string; airport: string; apron: boolean };
}

export function createAviationSession(host: AviationHost) {
  const { world, audio } = host, horizon = new FlightHorizon(host.scene, world);
  const sound = new AudioEngine(); sound.enabled = audio.enabled; sound.masterVolume = audio.masterVolume;
  const music = audio.musicMixed ? audio.musicVolume : 0;
  sound.setVolume('music', music); sound.setVolume('sfx', audio.sfxVolume);
  const saved = { radius: world.chunks.viewRadius, detail: world.detailDistance };
  let distance = 30000, cloudSteps = 12, highDetail = false, disposed = false, worldTime = .1;
  let highAltitude = false, groundRadius = 4;
  const unlock = () => {
    sound.setBackground(document.hidden || !document.hasFocus());
    if (sound.enabled && !sound.background) void sound.unlock();
  };
  const resolution = { value: new Vector2() };
  const session = mountAviation({
    audio: sound, unlockAudio: unlock, onToggleAudio: () => { sound.toggle(); unlock(); },
    host: {
      ...host,
      prepareCockpit(root: Object3D) {
        const materials = new Set<Material>();
        root.traverse(object => {
          if ('material' in object) {
            const material = object.material as Material | Material[];
            if (Array.isArray(material)) material.forEach(m => materials.add(m));
            else materials.add(material);
          }
        });
        for (const material of materials) {
          material.onBeforeCompile = shader => {
            Object.assign(shader.uniforms, host.film, { cockpitResolution: resolution });
            shader.fragmentShader = `${filmShader}\nuniform vec2 cockpitResolution;\n${shader.fragmentShader}`
              .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = filmGrade(gl_FragColor.rgb, gl_FragCoord.xy / cockpitResolution);\n#include <colorspace_fragment>');
          };
        }
      },
      configureEnvironment(settings: Environment) {
        distance = settings.viewDistance;
        cloudSteps = settings.cloudSteps;
        highDetail = settings.groundDetail === 'high';
        groundRadius = highDetail ? 8 : settings.groundDetail === 'balanced' ? 6 : 4;
        world.chunks.setViewRadius(highAltitude ? 3 : groundRadius);
        world.detailDistance = settings.detailDistance / 4500;
      },
      preflightStatus(flight: Flight) {
        const x = flight.airport.worldX + flight.x, z = flight.airport.worldZ + flight.z;
        const terrain = world.chunks.readyAt(x, z), distant = horizon.readyAt(x, z, distance);
        return { ...terrain, ready: terrain.ready && distant, distant, error: terrain.error || horizon.error };
      },
      updateWorld(flight: Flight, dt: number) {
        navigateAirport(flight, world.airports.sites);
        const x = flight.airport.worldX + flight.x, z = flight.airport.worldZ + flight.z;
        const clearance = flight.y - airportHeight(flight.x, flight.z, flight.airport);
        const speed = Math.sqrt(Math.max(0, flight.speed ** 2 - flight.verticalSpeed ** 2));
        highAltitude = !flight.onGround && clearance > (highAltitude ? 1250 : 1700);
        world.chunks.setViewRadius(highAltitude ? 3 : groundRadius);
        world.chunks.setFlightStreaming(clearance, speed, highDetail || flight.onGround, flight.trackTurnRate);
        worldTime += dt;
        const streamOnly = worldTime < .1;
        if (!streamOnly) worldTime = 0;
        world.update(host.camera, false, flight.trackHeading, { x, y: flight.y, z }, streamOnly, speed, highAltitude);
        // The smaller cruise tile radius still needs to overlap the center of the distant terrain.
        const lead = flight.status === 'running' ? Math.min(speed * .55, highAltitude ? 128 : 384) : 0;
        horizon.update(x + Math.sin(flight.trackHeading) * lead, z - Math.cos(flight.trackHeading) * lead, distance);
      },
      pumpTerrain() { world.chunks.pump(); },
      renderWorld(dt: number, flight: Flight, cameraMode: number) {
        for (const airport of world.airports.roots) airport.visible = !highAltitude || cameraMode === 8;
        if (host.multiplayer?.world) host.multiplayer.update(dt, world.origin, host.camera.position, flight.status === 'ready' ? null : {
          kind: 'plane', model: flight.aircraft.id, x: flight.airport.worldX + flight.x, y: flight.y, z: flight.airport.worldZ + flight.z,
          heading: wrapAngle(flight.heading), pitch: wrapAngle(flight.pitch), roll: wrapAngle(flight.roll), gear: flight.gearPosition,
        });
        if (cameraMode === 2) host.renderer.getDrawingBufferSize(resolution.value);
        host.render(dt, flight.status === 'running', distance, cameraMode === 8, cloudSteps, highAltitude);
        horizon.confirmRendered();
      },
    },
    onExit() {
      if (disposed) return;
      disposed = true;
      audio.masterVolume = sound.masterVolume; audio.sfxVolume = sound.volumes.sfx;
      if (sound.volumes.music !== music) audio.musicVolume = sound.volumes.music;
      if (audio.enabled !== sound.enabled) audio.toggle();
      sound.dispose(); horizon.dispose();
      for (const airport of world.airports.roots) airport.visible = true;
      world.chunks.setFlightStreaming();
      world.chunks.setViewRadius(saved.radius); world.detailDistance = saved.detail;
      host.onExit();
    },
  });
  return {
    update(dt: number) { sound.setBackground(document.hidden || !document.hasFocus()); session.update(dt); },
    dispose: session.dispose,
  };
}

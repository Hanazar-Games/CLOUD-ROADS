import { InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, type Color, type Group } from 'three';
import { TunnelLightStrip } from '../tunnel/TunnelLightStrip';
import type { MetroLine } from './MetroLine';

export function* terminalLamps(line: MetroLine, start: number, end: number) {
  const spacing = line.geometry.tunnelLightSpacing;
  for (let s = Math.ceil(start / spacing) * spacing; s < end; s += spacing) yield s;
}

export function lightTerminalTube(line: MetroLine, tube: Group, start: number, end: number) {
  const materials = new Set<MeshStandardMaterial>();
  const strip = new TunnelLightStrip(0, end - start);
  for (const s of terminalLamps(line, start - 16, end + 16)) strip.lamp(s - start);
  tube.traverse(mesh => {
    if (!(mesh instanceof InstancedMesh) || !(mesh.material instanceof MeshStandardMaterial)) return;
    if (mesh.geometry.hasAttribute('stripMeter')) mesh.geometry = mesh.geometry.clone();
    const along = new Float32Array(mesh.count), m = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      const x = m[16 * i + 12] + mesh.parent!.position.x;
      along[i] = line.link.mileage(x, m[16 * i + 14]) - start;
    }
    mesh.geometry.setAttribute('stripMeter', new InstancedBufferAttribute(along, 1));
    materials.add(mesh.material);
  });
  strip.bind([...materials], 0, true, true);
}

export const platformLights = [-30, -22, -14, -6, 0, 6, 14, 22, 30];
export const RUNNING_LAMP_LENGTH = 2.75, PORTAL_LAMP_LENGTH = 1.6;
export const portalLamps = [2.4, 6.4, 12.4, 20.4];

export function* stationLamps(line: MetroLine) {
  const half = line.geometry.tunnelLength / 2;
  const gap = (RUNNING_LAMP_LENGTH + PORTAL_LAMP_LENGTH) / 2;
  for (let x = -half + 9; x < half - RUNNING_LAMP_LENGTH / 2; x += line.geometry.tunnelLightSpacing) {
    const end = half - Math.abs(x);
    if (Math.abs(x) >= 36 && portalLamps.every(d => Math.abs(end - d) > gap)) yield x;
  }
}

export function railTunnelLighting(line: MetroLine, start: number, end: number, airport = false, waysideTint?: Color) {
  const half = line.geometry.tunnelLength / 2, spacing = line.geometry.tunnelLightSpacing;
  const from = airport ? line.airport.tunnelStart : line.underpass.start, to = line.underpass.end;
  let strip = waysideTint && new TunnelLightStrip(start, end, waysideTint);
  if (end > from && start < to) {
    strip ??= new TunnelLightStrip(start, end);
    // Keep spill from fixtures in the neighbouring streamed section.
    for (let d = Math.ceil(Math.max(from, start - 18) / spacing) * spacing; d < Math.min(to, end + 18); d += spacing)
      strip.lamp(d, from, to);
  }
  if (!airport) for (const tunnel of line.mountainsIn(start - 18, end + 18)) {
    strip ??= new TunnelLightStrip(start, end);
    for (const x of terminalLamps(line, Math.max(start - 18, tunnel.start), Math.min(end + 18, tunnel.end))) strip.lamp(x, tunnel.start, tunnel.end);
  }
  if (!airport) for (const { id, x } of line.stationsIn(start - half, end + half)) {
    if (x >= from && x <= to) {
      if (strip) for (const d of platformLights) strip.lamp(x + d, from, to);
      continue;
    }
    if (!line.isCoveredStation(id)) continue;
    strip ??= new TunnelLightStrip(start, end);
    for (const d of platformLights) strip.lamp(x + d, x - half, x + half);
    for (const d of stationLamps(line)) strip.lamp(x + d, x - half, x + half);
    for (const d of portalLamps) {
      strip.lamp(x - half + d, x - half, x + half);
      strip.lamp(x + half - d, x - half, x + half);
    }
  }
  return strip;
}

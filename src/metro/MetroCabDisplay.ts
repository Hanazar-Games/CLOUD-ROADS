import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from 'three';
import type { MetroPhysics } from './MetroPhysics';
import type { MetroAutopilot } from './MetroAutopilot';
import { DEFAULT_METRO_MODEL, railSpeed, type MetroModelId } from './MetroConfig';

const width = 384, height = 192;
const ink = '#c8e8ec', dim = '#85aeba', green = '#8cf3d2', amber = '#f5c781';
type DisplayKind = 'speed' | 'controls';

export function createCabDisplay(kind: DisplayKind, style: MetroModelId = DEFAULT_METRO_MODEL) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { kind, style, context, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }), key: '' };
}

export type CabDisplay = NonNullable<ReturnType<typeof createCabDisplay>>;

function background(ctx: CanvasRenderingContext2D, title: string): void {
  ctx.fillStyle = '#0b1d2a';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#193341';
  ctx.fillRect(0, 0, width, 36);
  label(ctx, title, 16, 26, 21, ink);
}

function label(ctx: CanvasRenderingContext2D, value: string | number, x: number, y: number, size: number, color: string, bold = false): void {
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  ctx.font = `${bold ? 'bold ' : ''}${size}px system-ui, sans-serif`;
  ctx.fillText(String(value), x, y);
}

const speedLabels = { speed: '正线限速', tunnelSpeed: '隧道限速', yardSpeed: '车辆段限速', airportSpeed: '机场支线限速', turnoutSpeed: '道岔侧线限速' };

export function railReadout(train: MetroPhysics) {
  const kmh = (value: number) => value < 1 ? Number((value * 3.6).toPrecision(3)) : Math.round(value * 3.6);
  const source = train.speedSource;
  return { speed: kmh(train.speed), limit: kmh(railSpeed(train.line.geometry[source])), permitted: kmh(train.permittedSpeed), source: speedLabels[source] };
}

export function updateCabDisplay(display: CabDisplay, train: MetroPhysics, driver?: MetroAutopilot): void {
  const ctx = display.context;
  if (display.kind === 'speed') {
    const { speed, limit, permitted, source } = railReadout(train);
    const gaugeMax = Math.max(160, Math.ceil(Math.max(speed, Number.isFinite(permitted) ? permitted : 0) / 40) * 40);
    const key = `${speed}/${limit}/${permitted}/${source}`;
    if (display.key === key) return;
    display.key = key;
    background(ctx, display.style === 'steel' ? 'MECHANICAL · 1975' : display.style === 'vintage' ? 'MECHANICAL · 1990' : display.style === 'express' ? 'TCMS · 2030' : '速度监督');
    if (display.style === 'vintage' || display.style === 'steel') {
      ctx.lineWidth = 3; ctx.strokeStyle = '#c6b88e';
      ctx.beginPath(); ctx.arc(100, 111, 63, 0, Math.PI * 2); ctx.stroke();
      for (let tick = 0; tick <= 8; tick++) {
        const angle = Math.PI * (.78 + tick * 1.44 / 8);
        ctx.beginPath(); ctx.moveTo(100 + Math.cos(angle) * 49, 111 + Math.sin(angle) * 49);
        ctx.lineTo(100 + Math.cos(angle) * 58, 111 + Math.sin(angle) * 58); ctx.stroke();
        label(ctx, tick * gaugeMax / 8, 92 + Math.cos(angle) * 38, 116 + Math.sin(angle) * 38, 12, '#e6dbb6');
      }
      const angle = Math.PI * (.78 + 1.44 * Math.min(speed, gaugeMax) / gaugeMax);
      ctx.lineWidth = 3; ctx.strokeStyle = '#f2ae7d';
      ctx.beginPath(); ctx.moveTo(100, 111); ctx.lineTo(100 + Math.cos(angle) * 49, 111 + Math.sin(angle) * 49); ctx.stroke();
      label(ctx, 'km/h', 81, 154, 14, '#e6dbb6');
      label(ctx, '允许速度', 188, 78, 22, dim);
      label(ctx, Number.isFinite(permitted) ? permitted : '∞', 188, 122, 38, amber, true);
      label(ctx, `${speed} km/h`, 188, 161, 22, ink);
      display.texture.needsUpdate = true;
      return;
    }
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#305362';
    ctx.beginPath();
    ctx.arc(100, 111, 56, Math.PI * .78, Math.PI * 2.22);
    ctx.stroke();
    ctx.strokeStyle = speed > permitted + 1 ? '#fc897b' : green;
    if (speed > 0) {
      ctx.beginPath();
      ctx.arc(100, 111, 56, Math.PI * .78, Math.PI * (.78 + 1.44 * Math.min(gaugeMax, speed) / gaugeMax));
      ctx.stroke();
    }
    ctx.strokeStyle = amber;
    const angle = Math.PI * (.78 + 1.44 * Math.min(limit, gaugeMax) / gaugeMax);
    ctx.beginPath();
    ctx.moveTo(100 + Math.cos(angle) * 48, 111 + Math.sin(angle) * 48);
    ctx.lineTo(100 + Math.cos(angle) * 66, 111 + Math.sin(angle) * 66);
    ctx.stroke();
    label(ctx, speed, speed < 10 ? 87 : 73, 121, 42, ink, true);
    label(ctx, 'km/h', 77, 145, 20, dim);
    label(ctx, source, 186, 80, Math.min(22, 96 / source.length), dim);
    label(ctx, Number.isFinite(limit) ? limit : '∞', 290, 87, 34, ink, true);
    label(ctx, '允许速度', 186, 139, 22, dim);
    label(ctx, Number.isFinite(permitted) ? permitted : '∞', 290, 146, 34, amber, true);
  } else {
    const notch = train.notch < 0 ? `制动 B${-train.notch}` : train.notch > 0 ? `牵引 P${train.notch}` : '滑行 N';
    const status = train.emergency ? '紧急制动' : train.locked ? '车门联锁' : train.protectionBrake ? '限速制动' : '联锁正常';
    const here = train.station;
    const station = here ?? (driver ? driver.nextStop : train.destination ?? train.nextStation);
    const platform = station && station.id >= 0 ? train.line.platformNumber(train.stationLane(station)) : 0;
    const distance = here ? '已停靠' : `${Math.round(station ? Math.abs(station.x - train.x) : train.endDistance)} m`;
    const grade = `${(train.grade * 100).toFixed(1)}%`;
    const air = `${Math.round(train.pipePressure)} kPa`;
    const key = `${notch}/${status}/${station?.id}/${platform}/${distance}/${grade}/${air}`;
    if (display.key === key) return;
    display.key = key;
    background(ctx, '列车状态');
    if (platform) label(ctx, `${platform} 号站台`, 118, 26, 20, green, true);
    label(ctx, notch, 17, 83, 28, green, true);
    label(ctx, status, 207, 83, 26, train.locked || train.protectionBrake || train.emergency ? amber : dim, true);
    label(ctx, station?.name ?? (train.stoppingLane ? '线路终点' : '直通线'), 17, 133, 25, ink, true);
    label(ctx, distance, 207, 133, 25, ink, true);
    label(ctx, '当前坡度', 17, 171, 20, dim);
    label(ctx, grade, 112, 171, 20, dim);
    label(ctx, air, 207, 171, 20, train.airNotch > 0 ? amber : dim);
  }
  display.texture.needsUpdate = true;
}

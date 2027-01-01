import { createRng } from '../world/WorldSeed';
import { DEFAULT_METRO_CONSIST, DEFAULT_RAIL_TUNING, FREIGHT_MODELS, METRO_MODELS, RAIL_LIVERIES, freightForSupply, railSpeed, readMetroModel,
  type FreightModelId, type MetroModelId, type RailFreight, type RailTrafficSettings } from './MetroConfig';
import { MetroAutopilot } from './MetroAutopilot';
import { PASSING_STRAIGHT_HALF, type MetroStation } from './MetroLine';
import { MetroPhysics } from './MetroPhysics';

const metro = Object.keys(METRO_MODELS) as MetroModelId[];
const engines = Object.keys(FREIGHT_MODELS) as FreightModelId[];
const diesel = engines.filter(id => FREIGHT_MODELS[id].supply === 'diesel');

const RETIRE_DISTANCE = 1400, RESERVE = 35;
type Departure = { lane: number; direction: 1 | -1; arrival: number; departure: number | undefined };

function forecast(train: MetroPhysics, driver: MetroAutopilot, station: MetroStation, earliest: number) {
  const { lane, direction, line } = train;
  if (train.freight || driver.skippedStation?.id === station.id) return;
  const remaining = driver.departureSeconds;
  if (train.station?.id === station.id && remaining !== undefined)
    return { lane, direction, arrival: 0, departure: remaining };
  let stop = remaining === undefined ? driver.scheduledStop : driver.nextStop;
  if (!stop || (station.x - stop.x) * direction < 0) return;
  const { profile } = driver;
  const acceleration = METRO_MODELS[train.model].acceleration * DEFAULT_METRO_CONSIST.carLength / train.consist.carLength * profile.effort;
  const brake = driver.serviceBraking;
  const dwell = profile.dwell + train.doorSeconds(true);
  const cruise = Math.min(train.modelSpeed, railSpeed(line.geometry.speed)) * profile.cruise;
  const tunnel = railSpeed(line.geometry.tunnelSpeed) * profile.cruise, half = train.length / 2;
  let arrival = remaining ?? 0, speed = train.speed, x = train.x;
  while (stop && (station.x - stop.x) * direction >= 0) {
    const distance = Math.max(.1, (stop.x - x) * direction);
    const steps = Math.max(2, Math.ceil(distance / 64)), dx = distance / steps;
    // Work back from the stop so the train has time to brake before curves and portals.
    const limits = new Float64Array(steps + 1);
    for (let i = steps - 1; i > 0; i--) {
      const at = x + direction * i * dx;
      const curve = Math.abs(line.curvature(at + direction * half, train.route, lane));
      limits[i] = Math.min(cruise, Math.sqrt(1.91 / curve) * profile.cruise,
        Math.sqrt(limits[i + 1] ** 2 + 2 * brake * dx), driver.approachSpeed((steps - i) * dx, brake));
      if (line.tunnelOverlaps(at - half, at + half)) limits[i] = Math.min(limits[i], tunnel);
    }
    for (let i = 1; i <= steps; i++) {
      const next = Math.min(limits[i], Math.sqrt(speed ** 2 + 2 * acceleration * dx));
      arrival += 2 * dx / (speed + next);
      speed = next;
    }
    if (stop.id === station.id) {
      arrival = Math.max(earliest, arrival);
      return { lane, direction, arrival, departure: arrival + dwell };
    }
    arrival += dwell;
    x = stop.x;
    stop = line.nextStation(x, direction, lane);
  }
}

function driverProfile(seed: number, serial: number) {
  const random = createRng(seed ^ Math.imul(serial + 1, 0x9e3779b1));
  const pace = random(), style = pace < .33 ? '稳健' : pace < .7 ? '均衡' : '轻快';
  return { style, cruise: .72 + .28 * pace, dwell: 4 + random() * 3 + (1 - pace) * 3,
    effort: .63 + .37 * pace, braking: .8 + .2 * pace };
}

export class RailTraffic {
  readonly services: { train: MetroPhysics; driver: MetroAutopilot }[] = [];
  private serial = 0;
  private retry = 0;
  private focus = 0;

  reset(): void {
    this.services.length = this.serial = this.retry = 0;
  }

  departures(station: MetroStation): Departure[] {
    const rows: Departure[] = [];
    let clearAt = 0;
    for (const [i, { train, driver }] of this.services.entries()) {
      if (station.id < 0 || !train.line.platformLanesAt(station.id).includes(train.lane)
        || (station.x - this.focus) * train.direction > RETIRE_DISTANCE + train.length / 2) continue;
      const behind = this.services[i + 1]?.train;
      const clearance = (station.x - train.x) * train.direction + (train.length + (behind?.length ?? 0)) / 2 + RESERVE;
      if (clearance <= 0) continue;
      if (!driver.active || !train.powered || train.emergency || train.derailed || !train.hasSupply) break;
      const row = forecast(train, driver, station, clearAt);
      if (!row) {
        // A non-passenger service still occupies the track ahead of the next train.
        const cap = Math.min(train.modelSpeed, railSpeed(train.line.geometry.speed)) * driver.profile.cruise;
        clearAt = Math.max(clearAt, clearance / (cap - Math.min(.55, cap * .1)));
        continue;
      }
      clearAt = row.departure + Math.sqrt(2 * (train.length + RESERVE) / driver.serviceBraking);
      const terminal = station.id === 0 && train.direction < 0 && train.lane > 0;
      rows.push(terminal ? { ...row, departure: undefined } : row);
    }
    return rows.sort((a, b) => a.arrival - b.arrival);
  }

  private createTrain(player: MetroPhysics, freight: RailFreight, settings: RailTrafficSettings): MetroPhysics {
    const { line, consist, tuning } = player, supply = line.geometry.supply;
    const models = supply === 'none' ? diesel : this.serial % 3 === 1 ? engines : metro;
    const stock = settings.stock === 'mixed' ? models[this.serial % models.length] : settings.stock;
    const model = stock === 'player' ? player.freight ? undefined : player.model : readMetroModel(stock);
    if (stock === 'player' && player.freight) freight = player.freight;
    const cargo = model && supply !== 'none' ? undefined : freightForSupply({
      ...freight, model: Object.hasOwn(FREIGHT_MODELS, stock) ? stock as FreightModelId : freight.model,
    }, supply);
    const { bodyColor, roofColor, color, stripeStyle } = tuning;
    const paint = settings.livery === 'player' ? { bodyColor, roofColor, color, stripeStyle }
      : settings.livery === 'varied' ? RAIL_LIVERIES[this.serial % RAIL_LIVERIES.length] : {};
    const train = new MetroPhysics(line, consist, cargo, { ...DEFAULT_RAIL_TUNING, ...paint,
      metroSpeeds: tuning.metroSpeeds, freightSpeed: tuning.freightSpeed }, model, !!cargo && player.direction > 0);
    train.direction = player.direction > 0 ? -1 : 1;
    train.lane = line.trackCount === 1 ? 1 : line.throughLane(player.mainLane) === line.throughLane(0) ? line.trackCount - 1 : 0;
    return train;
  }

  step(player: MetroPhysics, freight: RailFreight, settings: RailTrafficSettings, dt: number, bridgeCenter?: number): void {
    const { line, direction, depot } = player, x = bridgeCenter ?? player.x, padding = player.length / 2 + 500;
    const single = line.trackCount === 1;
    const crossing = bridgeCenter === undefined && player.route === 'airport' && player.mainLane === 0
      && x >= line.airport.tunnelStart - padding && x <= line.airportJoin(player.lane) + padding;
    if (x < line.openStart + padding || crossing || depot && x >= depot.start - padding && x <= depot.end + padding || single && line.geometry.mainOnly) {
      this.reset();
      return;
    }
    const queue = this.services;
    if (queue.length && (queue[0].train.direction === direction
      || line.throughLane(queue[0].train.lane) === line.throughLane(player.mainLane))) this.reset();
    this.focus = x;
    while (queue.length && ((x - queue[0].train.x) * direction > RETIRE_DISTANCE + queue[0].train.length / 2
      || !single && queue[0].train.endDistance < 25)) queue.shift();
    this.retry -= dt;
    const spacing = 300 + (100 - settings.density) * 18;
    while (queue.length < settings.count && this.retry <= 0) {
      const train = this.createTrain(player, freight, settings), profile = driverProfile(line.bendSeed, this.serial);
      const last = queue.at(-1)?.train;
      const previousEnd = last ? (last.x - x) * direction + last.length / 2 : 0;
      const gap = last ? spacing * (1 + .2 * createRng(line.bendSeed ^ Math.imul(this.serial, 0x85ebca6b))()) : spacing;
      const position = bridgeCenter !== undefined && !this.serial ? bridgeCenter
        : x + direction * (Math.max(170, previousEnd) + gap + train.length / 2);
      if (single) {
        const station = line.nextStation(last ? position : x + direction * 270, direction, train.lane);
        const approach = Math.min(67, PASSING_STRAIGHT_HALF - train.length / 2 - 5);
        if (!station || !line.passingSidingAt(station.id) || approach < 0) { this.retry = 1; break; }
        train.resetAt(approach <= 5 ? station.x : station.x + direction * approach);
        train.speed = approach <= 5 ? 0 : Math.min(4.1, approach / 5, train.permittedSpeed);
      } else {
        if (position < Math.max(train.minX, line.openStart + train.length / 2)) { this.retry = 1; break; }
        train.resetAt(position);
        const distance = Math.abs((train.nextStation?.x ?? train.minX) - position);
        train.speed = Math.min(15 * profile.cruise, Math.sqrt(Math.max(0, distance - 5) * .8), train.permittedSpeed * profile.cruise);
      }
      const driver = new MetroAutopilot(train, profile, true);
      driver.start();
      queue.push({ train, driver });
      this.serial++;
    }
    for (let i = 0; i < queue.length; i++) {
      const { train, driver } = queue[i], ahead = queue[i - 1]?.train;
      driver.step(dt, single);
      if (ahead) {
        const clearance = (ahead.x - train.x) * train.direction - (ahead.length + train.length) / 2;
        const reserve = clearance - RESERVE - train.stoppingDistance - train.speed * 1.5;
        if (reserve < 0) train.setNotch(-3);
        else if (train.speed > ahead.speed && reserve < train.speed * 3 && train.notch > 0) train.setNotch(0);
      }
      train.step(dt);
      if (ahead) {
        const limit = ahead.x - train.direction * ((ahead.length + train.length) / 2 + 15);
        if ((train.x - limit) * train.direction > 0) {
          train.x = limit;
          train.speed = Math.min(train.speed, ahead.speed);
        }
      }
    }
  }
}

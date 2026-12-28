import { createRng } from '../world/WorldSeed';
import { DEFAULT_RAIL_TUNING, FREIGHT_MODELS, METRO_MODELS, RAIL_LIVERIES, freightForSupply, readMetroModel,
  type FreightModelId, type MetroModelId, type RailFreight, type RailTrafficSettings } from './MetroConfig';
import { MetroAutopilot } from './MetroAutopilot';
import { PASSING_STRAIGHT_HALF } from './MetroLine';
import { MetroPhysics } from './MetroPhysics';

const metro = Object.keys(METRO_MODELS) as MetroModelId[];
const engines = Object.keys(FREIGHT_MODELS) as FreightModelId[];
const diesel = engines.filter(id => FREIGHT_MODELS[id].supply === 'diesel');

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

  reset(): void {
    this.services.length = this.serial = this.retry = 0;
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
    train.lane = line.trackCount === 1 ? 1 : player.mainLane === 0 ? line.trackCount - 1 : 0;
    return train;
  }

  step(player: MetroPhysics, freight: RailFreight, settings: RailTrafficSettings, dt: number): void {
    const { line, direction, depot, x } = player, padding = player.length / 2 + 500;
    const single = line.trackCount === 1;
    const crossing = player.route === 'airport' && player.mainLane === 0
      && x >= line.airport.tunnelStart - padding && x <= line.airportJoin(player.lane) + padding;
    if (x < line.openStart + padding || crossing || depot && x >= depot.start - padding && x <= depot.end + padding || single && line.geometry.mainOnly) {
      this.reset();
      return;
    }
    const queue = this.services;
    if (queue.length && (queue[0].train.direction === direction || queue[0].train.lane === player.mainLane)) this.reset();
    while (queue.length && (x - queue[0].train.x) * direction > 1400 + queue[0].train.length / 2) queue.shift();
    this.retry -= dt;
    const spacing = 300 + (100 - settings.density) * 18;
    while (queue.length < settings.count && this.retry <= 0) {
      const train = this.createTrain(player, freight, settings), profile = driverProfile(line.bendSeed, this.serial);
      const last = queue.at(-1)?.train;
      const previousEnd = last ? (last.x - x) * direction + last.length / 2 : 0;
      const gap = last ? spacing * (1 + .2 * createRng(line.bendSeed ^ Math.imul(this.serial, 0x85ebca6b))()) : spacing;
      const position = x + direction * (Math.max(170, previousEnd) + gap + train.length / 2);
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
      const driver = new MetroAutopilot(train, profile);
      driver.start();
      queue.push({ train, driver });
      this.serial++;
    }
    for (let i = 0; i < queue.length; i++) {
      const { train, driver } = queue[i], ahead = queue[i - 1]?.train;
      driver.step(dt, single || train.direction < 0 && train.station?.id === 0);
      if (ahead) {
        const clearance = (ahead.x - train.x) * train.direction - (ahead.length + train.length) / 2;
        const reserve = clearance - 35 - train.stoppingDistance - train.speed * 1.5;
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

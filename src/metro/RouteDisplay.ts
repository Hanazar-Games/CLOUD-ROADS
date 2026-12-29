import type { MetroAutopilot } from './MetroAutopilot';
import type { MetroStation } from './MetroLine';
import type { MetroPhysics } from './MetroPhysics';

function routeWindow(train: MetroPhysics, center: number, next?: MetroStation, via?: MetroStation) {
  const { line, mainLane: lane } = train;
  let first: MetroStation, middle: MetroStation;
  if (center === -1) {
    first = train.airportStop;
    middle = line.nextStation(train.mainEntryX, 1, lane)!;
  } else if (center === -2) {
    first = line.terminal;
    middle = line.stationAt(0);
  } else {
    const stop = lane && line.trackCount > 1 && train.stoppingLane && !line.platformLanesAt(center).includes(lane)
      ? line.nextStation(line.stationX(center), 1, lane)! : line.stationAt(center);
    const before = stop.id > 0 ? line.nextStation(stop.x, -1, lane) : undefined;
    first = before ?? stop;
    middle = before ? stop : line.nextStation(stop.x, 1, lane)!;
  }
  const last = line.nextStation(middle.x, 1, lane)!;
  // Keep the first bypassed platform and the actual service stop in the three available slots.
  if (next && next.x > last.x) return via?.id === middle.id ? [first, middle, next] : [middle, last, next];
  if (next && next.x < first.x) return via?.id === middle.id ? [next, middle, last] : [next, first, middle];
  return [first, middle, last];
}

export class RouteDisplay {
  private center?: number;
  private lane?: number;
  private via?: number;
  next?: MetroStation;
  station?: MetroStation;
  skip?: MetroStation;
  active?: number;
  stops: MetroStation[] = [];
  readonly bypass = [false, false, false];
  inAirport = false;
  atTerminal = false;
  onLink = false;

  update(train: MetroPhysics, driver?: MetroAutopilot) {
    const { line, x, direction } = train;
    const next = driver ? driver.nextStop : train.stoppingLane ? train.nextStation : undefined;
    this.station = train.station;
    this.skip = driver?.skippedStation;
    this.inAirport = train.route === 'airport' && x < train.mainEntryX;
    this.atTerminal = this.inAirport && (train.airportPlatform || !next);
    this.onLink = train.route === 'main' && !train.lane && x < line.stationX(0) + (direction < 0 ? 5 : 0);
    // Airport-bound trains select the branch while still sharing the main line.
    const approaching = train.route === 'airport' && !this.inAirport && direction < 0 && next?.id === -1;
    const via = approaching ? line.nextStation(x, -1, train.mainLane) : this.skip ?? (train.destination ? train.nextStation : undefined);
    const airport = this.inAirport || approaching && (!via || via.x < train.mainEntryX);
    const center = airport ? -1 : this.onLink ? -2 : line.nearestStationId(x);
    if (this.center !== center || this.lane !== train.lane || this.next?.id !== next?.id || this.via !== via?.id) {
      this.center = center;
      this.lane = train.lane;
      this.via = via?.id;
      const stops = routeWindow(train, center, next, via);
      if (stops.some((stop, i) => stop.id !== this.stops[i]?.id)) this.stops = stops;
    }
    this.next = next;
    this.active = this.atTerminal ? -1 : (this.station ?? next)?.id;
    for (let i = 0; i < this.stops.length; i++) {
      const stop = this.stops[i];
      this.bypass[i] = stop.id === this.skip?.id || !!train.destination && !!next && stop.id >= 0
        && (stop.x - x) * direction > 4 && (next.x - stop.x) * direction > 0;
    }
    return this;
  }
}

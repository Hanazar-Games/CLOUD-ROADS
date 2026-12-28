import type { TunnelSpan } from './TunnelDetector';

// Whole phases are fixture rows. Measure between actual road samples so slopes
// and the denser portal rows stay aligned with the pavement and vault.
export function tunnelLighting(span: TunnelSpan) {
  const entrance = span.entrance ?? (span.openStart ? -Infinity : span.start.distance);
  const exit = span.exit ?? (span.openEnd ? Infinity : span.end.distance);
  const lamps: number[] = [];
  for (const [i, sample] of span.samples.entries()) {
    const d = sample.distance, depth = Math.min(d - entrance, exit - d);
    const spacing = depth < 160 ? 8 : depth < 320 ? 16 : 24;
    if (Math.floor(d / spacing) !== Math.floor((span.samples[i - 1]?.distance ?? d - 2) / spacing)) lamps.push(d);
  }
  let next = 0;
  return (distance: number) => {
    while (next < lamps.length && lamps[next] < distance) next++;
    if (lamps[next] === distance) return next;
    if (!next) return -.5;
    if (next === lamps.length) return next - .5;
    return next - 1 + (distance - lamps[next - 1]) / (lamps[next] - lamps[next - 1]);
  };
}

export function tunnelSignalSamples(span: TunnelSpan) {
  return span.samples.filter((sample, i) => i > 0 &&
    (Math.floor(sample.distance / 192) !== Math.floor(span.samples[i - 1].distance / 192)
      || !span.openStart && i === 2 || !span.openEnd && i === span.samples.length - 3));
}

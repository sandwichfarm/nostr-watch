// Pure logic: RTT samples → histogram bins and a cumulative curve.

import type { Observation } from '../../kit/nip66.ts';

export type Metric = 'open' | 'read' | 'write';
export const METRICS: Metric[] = ['open', 'read', 'write'];

/** RTT samples (ms) of one metric; nulls, zero and negative values dropped. */
export function samples(observations: Iterable<Observation>, metric: Metric, keep: (o: Observation) => boolean = () => true): number[] {
  const out: number[] = [];
  for (const o of observations) {
    const v = o.rtt[metric];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && keep(o)) out.push(v);
  }
  return out;
}

/** A bin width that gives about `target` bins up to `max`: 10, 20, 25, 50, 100, 200, 250, 500, 1000 … */
export function binWidth(max: number, target = 20): number {
  const raw = Math.max(1, max / target);
  const steps = [1, 2, 2.5, 5, 10];
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const s of steps) if (s * mag >= raw) return Math.max(10, s * mag);
  return 10 * mag;
}

/** The x range: up to the 95th percentile of all samples, so a few timeouts don't flatten the chart. */
export function rangeOf(all: number[]): number {
  if (!all.length) return 1000;
  const sorted = [...all].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(0.95 * (sorted.length - 1)))];
}

export interface Bins {
  width: number;
  /** Lower edge of each bin (ms); the last bin also holds everything above it. */
  edges: number[];
}

export function bins(all: number[], target = 20): Bins {
  const top = rangeOf(all);
  const width = binWidth(top, target);
  const n = Math.max(1, Math.ceil((top + 1) / width));
  return { width, edges: Array.from({ length: n }, (_, i) => i * width) };
}

/** Counts per bin; values past the last edge land in the last bin. */
export function histogram(values: number[], b: Bins): number[] {
  const counts = b.edges.map(() => 0);
  for (const v of values) counts[Math.min(counts.length - 1, Math.floor(v / b.width))]++;
  return counts;
}

/** Cumulative share (0–1) at the upper edge of each bin. */
export function cdf(counts: number[]): number[] {
  const total = counts.reduce((a, c) => a + c, 0);
  let run = 0;
  return counts.map((c) => (total ? (run += c) / total : 0));
}

/** The bin's range as ms bounds, `[min, max)`; the last bin is open-ended (max null). */
export function binRange(b: Bins, i: number): [number, number | null] {
  return [b.edges[i], i === b.edges.length - 1 ? null : b.edges[i] + b.width];
}

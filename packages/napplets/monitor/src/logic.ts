// Pure helpers for the monitor profile (unit-tested in test/logic.test.ts).

import type { Monitor, Observation } from '../../kit/nip66.ts';

export const HEX64 = /^[0-9a-f]{64}$/;

/** A pubkey param: 64 hex characters, lowercased; anything else is null. */
export function parsePubkey(value: string | undefined | null): string | null {
  const v = (value ?? '').trim().toLowerCase();
  return HEX64.test(v) ? v : null;
}

/** Seconds as a compact duration: 45s, 30m, 4h, 2d, 1h30m. */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 172800) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return m ? `${h}h${m}m` : `${h}h`;
  }
  return `${Math.round(seconds / 86400)}d`;
}

/** Open-RTT histogram: `bins` bins of `width` ms, the last one open-ended. */
export function rttBins(values: (number | null)[], bins = 16, width = 125): number[] {
  const out = Array<number>(bins).fill(0);
  for (const v of values) if (v != null && v >= 0) out[Math.min(bins - 1, Math.floor(v / width))]++;
  return out;
}

/** The latest report per relay, newest first. */
export function latestPerRelay(observations: Observation[]): Observation[] {
  const by = new Map<string, Observation>();
  for (const o of observations) {
    const prev = by.get(o.url);
    if (!prev || o.seen > prev.seen) by.set(o.url, o);
  }
  return [...by.values()].sort((a, b) => b.seen - a.seen);
}

/** Newest timestamp, or null. */
export function lastSeen(times: number[]): number | null {
  return times.length ? Math.max(...times) : null;
}

/** "Seoul KR" from a monitor's location tags. */
export function place(monitor: Pick<Monitor, 'city' | 'country'>): string {
  return [monitor.city, monitor.country].filter(Boolean).join(' ');
}

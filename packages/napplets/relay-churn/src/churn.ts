// Pure logic for relay-churn: which network a relay is on, deltas binned per
// hour, and RTT shifts between consecutive deltas of the same relay.

import type { Delta } from '../../kit/nip66.ts';

export type Window = '6h' | '36h' | '7d';
export type Mode = 'updown' | 'rtt';

export const HOURS: Record<Window, number> = { '6h': 6, '36h': 36, '7d': 168 };

/** A relay shifts when its open RTT moves by at least this share of the earlier value. */
export const SHIFT = 0.25;

/** 1066 carries no `n` tag, so the network comes from the URL. */
export function networkOf(url: string): string {
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {
    /* keep the raw text */
  }
  if (host.endsWith('.onion')) return 'tor';
  if (host.endsWith('.i2p')) return 'i2p';
  return 'clearnet';
}

export interface Change {
  delta: Delta;
  /** The previous open RTT of the same relay (from any monitor), when known. */
  before: number | null;
  /** True when the RTT moved by at least SHIFT against `before`. */
  shift: boolean;
}

/** Each delta with the relay's previous RTT, oldest first in, newest first out. */
export function changes(deltas: Delta[]): Change[] {
  const sorted = [...deltas].sort((a, b) => a.seen - b.seen);
  const last = new Map<string, number | null>();
  const out: Change[] = [];
  for (const delta of sorted) {
    const before = last.has(delta.url) ? last.get(delta.url)! : null;
    const shift = before !== null && delta.open !== null && before > 0 && Math.abs(delta.open - before) / before >= SHIFT;
    out.push({ delta, before, shift });
    last.set(delta.url, delta.open);
  }
  return out.reverse();
}

export interface Bin {
  /** Hours before `now` the bin starts (e.g. 36 for the oldest bin of 36h). */
  hoursAgo: number;
  up: number;
  down: number;
  shift: number;
}

/** One bin per hour over the last `hours`, oldest first. Changes outside the window are dropped. */
export function bins(list: Change[], hours: number, now: number): Bin[] {
  const out: Bin[] = Array.from({ length: hours }, (_, i) => ({ hoursAgo: hours - i, up: 0, down: 0, shift: 0 }));
  for (const c of list) {
    const age = now - c.delta.seen;
    if (age < 0 || age >= hours * 3600) continue;
    const bin = out[hours - 1 - Math.floor(age / 3600)];
    if (c.delta.up) bin.up++;
    else bin.down++;
    if (c.shift) bin.shift++;
  }
  return out;
}

/** The feed text for a change's RTT column. */
export function rttText(c: Change): string {
  if (!c.delta.up) return 'unreachable';
  if (c.shift && c.before !== null) {
    const d = Math.round(((c.delta.open! - c.before) / c.before) * 100);
    return `${c.before}→${c.delta.open}ms ${d > 0 ? '+' : ''}${d}%`;
  }
  return `${c.delta.open}ms`;
}

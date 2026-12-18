// Which monitors are still running. A monitor is active when its newest event
// of any kind (10166 announcement, 30166 report, 1066 delta) is within twice
// its announced frequency of now (an hour when it announces none). Twice, not
// once: a monitor that publishes every hour is not dead at 61 minutes; the
// slack covers jitter in its schedule, relay latency and clock skew.
//
// The napplet passes what it already loaded (its observations or deltas);
// only monitors still not active after that are asked about, each with a
// one-event query bounded by its own window, so the cost is small.

import { loadLatest } from './data.ts';
import type { Monitor } from './nip66.ts';

export const DEFAULT_FREQUENCY = 3600;
/** The jitter slack: a monitor may be this many frequencies late and still count. */
export const SLACK = 2;

export interface Seen {
  monitor: string;
  seen: number;
}

/** The window (seconds) a monitor has to publish something. */
export function windowOf(monitor: Pick<Monitor, 'frequency'>): number {
  return (monitor.frequency && monitor.frequency > 0 ? monitor.frequency : DEFAULT_FREQUENCY) * SLACK;
}

/** Whether `newest` (a created_at, or null) is recent enough for this monitor. */
export function isActive(monitor: Pick<Monitor, 'frequency'>, newest: number | null, now = Math.floor(Date.now() / 1000)): boolean {
  return newest !== null && now - newest <= windowOf(monitor);
}

/** Newest event time per monitor: its announcement and every `seen` given. */
export function newestBy(monitors: Pick<Monitor, 'pubkey' | 'seen'>[], seen: Iterable<Seen> = []): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of monitors) out.set(m.pubkey, Math.max(out.get(m.pubkey) ?? 0, m.seen));
  for (const s of seen) if (out.has(s.monitor) && (out.get(s.monitor) ?? 0) < s.seen) out.set(s.monitor, s.seen);
  return out;
}

/** The active monitors' pubkeys, from what is known. */
export function activeOf(monitors: Pick<Monitor, 'pubkey' | 'seen' | 'frequency'>[], seen: Iterable<Seen> = [], now = Math.floor(Date.now() / 1000)): Set<string> {
  const newest = newestBy(monitors, seen);
  return new Set(monitors.filter((m) => isActive(m, newest.get(m.pubkey) ?? null, now)).map((m) => m.pubkey));
}

/**
 * The active monitors: decided from `seen` where it can be, and by asking the
 * shell for the latest 30166/1066 of each monitor that is still undecided.
 * A monitor whose query fails counts as inactive.
 */
export async function loadActivity(monitors: Monitor[], seen: Iterable<Seen> = [], now = Math.floor(Date.now() / 1000)): Promise<Set<string>> {
  const known = [...seen];
  const active = activeOf(monitors, known, now);
  const undecided = monitors.filter((m) => !active.has(m.pubkey));
  const found = await Promise.all(undecided.map((m) => loadLatest(m.pubkey, now - windowOf(m)).catch(() => null)));
  undecided.forEach((m, i) => {
    if (isActive(m, found[i], now)) active.add(m.pubkey);
  });
  return active;
}

/**
 * The time to judge activity at. Normally now; but when nothing loaded is
 * recent enough for any monitor to count (the shell serves a snapshot that is
 * hours old, or has no live feed), the newest event loaded: the map then
 * shows the network as of that snapshot rather than as empty.
 */
export function referenceTime(monitors: Pick<Monitor, 'pubkey' | 'seen' | 'frequency'>[], seen: Iterable<Seen> = [], now = Math.floor(Date.now() / 1000)): number {
  const known = [...seen];
  if (!monitors.length || activeOf(monitors, known, now).size) return now;
  const newest = Math.max(0, ...newestBy(monitors, known).values());
  return newest > 0 && newest < now ? newest : now;
}

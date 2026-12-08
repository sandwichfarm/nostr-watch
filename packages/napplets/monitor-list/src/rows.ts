// One row per monitor: its announcement (10166) joined with what it reports
// (30166): how many relays, when it last reported, and whether that is on
// schedule (within twice its announced frequency).

import { isFresh, type Monitor, type Observation } from '../../kit/nip66.ts';

export interface Row {
  monitor: Monitor;
  /** Networks it announces; none announced means clearnet. */
  networks: string[];
  /** Distinct relays it reported (on the chosen network). */
  relays: number;
  /** Its newest 30166, or null when it reported none. */
  lastReport: number | null;
  /** Newest of its last report and its announcement. */
  seen: number;
  fresh: boolean;
  geo: boolean;
}

export function networksOf(monitor: Pick<Monitor, 'networks'>): string[] {
  return monitor.networks.length ? monitor.networks : ['clearnet'];
}

export function buildRows(monitors: Monitor[], observations: Observation[], network = '', now = Math.floor(Date.now() / 1000)): Row[] {
  const relays = new Map<string, Set<string>>();
  const last = new Map<string, number>();
  for (const o of observations) {
    if (network && o.network !== network) continue;
    (relays.get(o.monitor) ?? relays.set(o.monitor, new Set()).get(o.monitor)!).add(o.url);
  }
  // Freshness is about the monitor, not the network: any report counts.
  for (const o of observations) if ((last.get(o.monitor) ?? 0) < o.seen) last.set(o.monitor, o.seen);
  return monitors
    .filter((m) => !network || networksOf(m).includes(network) || relays.has(m.pubkey))
    .map((monitor) => {
      const lastReport = last.get(monitor.pubkey) ?? null;
      return {
        monitor,
        networks: networksOf(monitor),
        relays: relays.get(monitor.pubkey)?.size ?? 0,
        lastReport,
        seen: Math.max(lastReport ?? 0, monitor.seen),
        fresh: isFresh(monitor, lastReport, now),
        geo: !!monitor.geohash,
      };
    });
}

/** `3600` → `1h`, `900` → `15m`, `86400` → `24h`, null → `—`. */
export function frequency(seconds: number | null): string {
  if (!seconds) return '—';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round((seconds / 3600) * 10) / 10}h`;
}

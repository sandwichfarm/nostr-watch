// The numbers on the tiles and the report-rate series. Pure: tested in node.

import { top } from '../../kit/aggregate.ts';
import { median, softwareName, type Monitor, type Relay } from '../../kit/nip66.ts';

export interface Pulse {
  relays: number;
  /** Relays per network, most first. */
  byNetwork: [string, number][];
  online: number;
  monitors: number;
  geoMonitors: number;
  open: number | null;
  read: number | null;
  /** Relays whose monitors saw a NIP-11 document (software or info). */
  nip11: number;
  software: number;
  topHost: { key: string; share: number } | null;
}

/** Relays on `network` ('' = every network). */
export function onNetwork(relays: Relay[], network: string): Relay[] {
  return network ? relays.filter((r) => r.network === network) : relays;
}

/** Monitors that check `network` ('' = every monitor). A monitor with no `n` tags counts for clearnet. */
export function monitorsOn(monitors: Monitor[], network: string): Monitor[] {
  if (!network) return monitors;
  return monitors.filter((m) => (m.networks.length ? m.networks.includes(network) : network === 'clearnet'));
}

export function pulse(relays: Relay[], monitors: Monitor[]): Pulse {
  const nets = new Map<string, number>();
  for (const r of relays) nets.set(r.network, (nets.get(r.network) ?? 0) + 1);
  const served = relays.filter((r) => r.observations.some((o) => o.software !== null || (o.info !== null && Object.values(o.info).some((v) => v !== undefined))));
  const software = new Set(relays.map((r) => softwareName(r.latest.software ?? r.latest.info?.software ?? null)).filter((s): s is string => !!s));
  return {
    relays: relays.length,
    byNetwork: [...nets.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    online: relays.filter((r) => r.open !== null).length,
    monitors: monitors.length,
    geoMonitors: monitors.filter((m) => m.geohash).length,
    open: median(relays.map((r) => r.open)),
    read: median(relays.map((r) => r.read)),
    nip11: served.length,
    software: software.size,
    topHost: top(relays, (r) => r.latest.isp),
  };
}

/**
 * Reports per minute, oldest first: `count` one-minute buckets, the last one
 * the minute holding `now` (seconds). Times outside the window are dropped.
 */
export function perMinute(times: Iterable<number>, now: number, count = 48): number[] {
  const last = Math.floor(now / 60);
  const buckets = new Array<number>(count).fill(0);
  for (const t of times) {
    const i = count - 1 - (last - Math.floor(t / 60));
    if (i >= 0 && i < count) buckets[i]++;
  }
  return buckets;
}

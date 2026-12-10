// Pure helpers: group reports by monitor, pick the default monitor, keep what can land.

import type { Observation } from '../../kit/nip66.ts';

/** Each monitor's latest report per relay, newest first. */
export function reportsBy(observations: Iterable<Observation>): Map<string, Observation[]> {
  const latest = new Map<string, Map<string, Observation>>();
  for (const o of observations) {
    const byUrl = latest.get(o.monitor) ?? new Map<string, Observation>();
    const prev = byUrl.get(o.url);
    if (!prev || o.seen > prev.seen) byUrl.set(o.url, o);
    latest.set(o.monitor, byUrl);
  }
  const out = new Map<string, Observation[]>();
  for (const [monitor, byUrl] of latest) out.set(monitor, [...byUrl.values()].sort((a, b) => b.seen - a.seen || a.url.localeCompare(b.url)));
  return out;
}

/** The candidate with the most reports (ties: the first in order); '' when there are none. */
export function pickDefault(candidates: string[], reports: Map<string, Observation[]>): string {
  let best = '';
  let most = -1;
  for (const pubkey of candidates) {
    const n = reports.get(pubkey)?.length ?? 0;
    if (n > most) [best, most] = [pubkey, n];
  }
  return best;
}

/** Reports that have a place to land (the monitor gave the relay a geohash). */
export function placed(reports: Observation[]): Observation[] {
  return reports.filter((o) => !!o.geohash);
}

/** How long a fibre ping takes, out and back: the report's open RTT in ms, or `fallback` when it has none. */
export function pingMs(report: Observation, fallback: number): number {
  const rtt = report.rtt?.open;
  return typeof rtt === 'number' && Number.isFinite(rtt) && rtt > 0 ? rtt : fallback;
}

// The pure part of `relay`: which relays can be picked, one relay's RTT per
// monitor (coloured by the monitor's region), and its RTT series.

import { decodeGeohash, regionOf, type Region } from '../../kit/geo.ts';
import { normalizeUrl, type Delta, type Monitor, type Relay } from '../../kit/nip66.ts';

/** Region colours are CSS variables (styles.css) so the light scheme can darken them. */
export const REGION_COLORS: Record<Region, string> = {
  NA: 'var(--r-na)',
  SA: 'var(--r-sa)',
  EU: 'var(--r-eu)',
  AF: 'var(--r-af)',
  AS: 'var(--r-as)',
  OC: 'var(--r-oc)',
};
export const UNKNOWN_COLOR = 'var(--muted)';

/** Relays to offer in the picker: most-watched first, then by url. */
export function pickable(relays: Relay[]): Relay[] {
  return [...relays].sort((a, b) => b.observations.length - a.observations.length || a.url.localeCompare(b.url));
}

/** What the user typed, as a relay url (`relay.example` → `wss://relay.example`), or null. */
export function asRelayUrl(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const withScheme = /^wss?:\/\//i.test(t) ? t : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(\/.*)?$/i.test(t) ? `wss://${t}` : null;
  return withScheme ? normalizeUrl(withScheme) : null;
}

export interface MonitorRtt {
  monitor: string;
  region: Region | null;
  open: number | null;
  seen: number;
}

/** The relay's latest open RTT from each monitor, slowest first; monitors without a measure last. */
export function rttPerMonitor(relay: Relay, monitors: Monitor[]): MonitorRtt[] {
  const byKey = new Map(monitors.map((m) => [m.pubkey, m]));
  return relay.observations
    .map((o) => {
      const where = decodeGeohash(byKey.get(o.monitor)?.geohash);
      return { monitor: o.monitor, region: where ? regionOf(where) : null, open: o.rtt.open, seen: o.seen };
    })
    .sort((a, b) => (b.open ?? -1) - (a.open ?? -1) || a.monitor.localeCompare(b.monitor));
}

export interface Series {
  values: number[];
  from: number | null;
  to: number | null;
  /** Where the points came from. */
  source: 'deltas' | 'observations' | 'none';
}

/** Open RTT over time: the relay's 1066 deltas when there are two or more, else its 30166 observations. */
export function rttSeries(url: string, deltas: Delta[], relay: Relay | null): Series {
  const points = deltas.filter((d) => d.url === url && d.open !== null).map((d) => ({ t: d.seen, v: d.open! }));
  let source: Series['source'] = 'deltas';
  if (points.length < 2 && relay) {
    points.splice(0, points.length, ...relay.observations.filter((o) => o.rtt.open !== null).map((o) => ({ t: o.seen, v: o.rtt.open! })));
    source = 'observations';
  }
  if (points.length < 2) return { values: [], from: null, to: null, source: 'none' };
  points.sort((a, b) => a.t - b.t);
  return { values: points.map((p) => p.v), from: points[0].t, to: points.at(-1)!.t, source };
}

/** NIP-11 limitation flags worth a pill (`auth_required` → `auth required`). */
export function limitations(limitation: Record<string, unknown> | undefined): string[] {
  if (!limitation) return [];
  return Object.entries(limitation)
    .filter(([, v]) => v === true || (typeof v === 'number' && v > 0))
    .map(([k, v]) => (v === true ? k.replaceAll('_', ' ') : `${k.replaceAll('_', ' ')} ${v}`));
}

// Pure helpers: the equirectangular viewport, projection, each monitor's latest report per relay,
// and how long a ping takes.

import type { LonLat } from '../../kit/geo.ts';
import type { Observation } from '../../kit/nip66.ts';

/** The map shows latitudes 84°N to 58°S (no Antarctica), letterboxed into the stage at 2.2:1 or so. */
export const LAT_TOP = 84;
export const LAT_BOTTOM = -58;

/** The latitudes a map shows: `trimmed` (84°N–58°S, the default) or the whole world (90°N–90°S, 2:1). */
export interface Extent { top: number; bottom: number }
export const TRIMMED: Extent = { top: LAT_TOP, bottom: LAT_BOTTOM };
export const WORLD: Extent = { top: 90, bottom: -90 };

export interface View extends Extent { w: number; h: number; x0: number; y0: number; mw: number; mh: number }

export function viewport(w: number, h: number, extent: Extent = TRIMMED): View {
  const ratio = 360 / (extent.top - extent.bottom);
  let mw = w, mh = w / ratio;
  if (mh > h) { mh = h; mw = h * ratio }
  return { w, h, x0: (w - mw) / 2, y0: (h - mh) / 2, mw, mh, top: extent.top, bottom: extent.bottom };
}

export function project(v: View, [lon, lat]: LonLat): [number, number] {
  const x = v.x0 + ((lon + 180) / 360) * v.mw;
  const y = v.y0 + ((v.top - Math.max(v.bottom, Math.min(v.top, lat))) / (v.top - v.bottom)) * v.mh;
  return [x, y];
}

/** Liveness of a relay by its newest report's age (the nostr.watch rule): online ≤ 2 h, stale ≤ 24 h, else offline. */
export type Liveness = 'online' | 'stale' | 'offline';
export function liveness(seen: number, now: number): Liveness {
  const age = now - seen;
  return age <= 2 * 3600 ? 'online' : age <= 24 * 3600 ? 'stale' : 'offline';
}

export interface RelayPoint { url: string; geohash: string; state: Liveness }

/** Every relay that some monitor places (a geohash), once, at its newest report's place and age. */
export function relayPoints(observations: Iterable<Observation>, now: number): RelayPoint[] {
  const newest = new Map<string, Observation>();
  for (const o of observations) {
    if (!o.geohash) continue;
    const prev = newest.get(o.url);
    if (!prev || o.seen > prev.seen) newest.set(o.url, o);
  }
  return [...newest.values()].sort((a, b) => (a.url < b.url ? -1 : 1)).map((o) => ({ url: o.url, geohash: o.geohash!, state: liveness(o.seen, now) }));
}

/** Each monitor's latest report per relay, newest first. */
export function latestBy(observations: Iterable<Observation>): Map<string, Observation[]> {
  const latest = new Map<string, Map<string, Observation>>();
  for (const o of observations) {
    const byUrl = latest.get(o.monitor) ?? new Map<string, Observation>();
    const prev = byUrl.get(o.url);
    if (!prev || o.seen > prev.seen) byUrl.set(o.url, o);
    latest.set(o.monitor, byUrl);
  }
  return new Map([...latest].map(([m, byUrl]) => [m, [...byUrl.values()].sort((a, b) => b.seen - a.seen)]));
}

/** A ping takes the report's open RTT, clamped to 260–1400 ms so the far and the near both read. */
export function pingDuration(o: Pick<Observation, 'rtt'>): number {
  const rtt = o.rtt?.open;
  return typeof rtt === 'number' && rtt > 0 ? Math.max(260, Math.min(1400, rtt)) : 700;
}

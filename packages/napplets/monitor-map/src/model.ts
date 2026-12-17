// Pure helpers: the equirectangular viewport, projection, each monitor's latest report per relay,
// and how long a ping takes.

import type { LonLat } from '../../kit/geo.ts';
import type { Observation } from '../../kit/nip66.ts';

/** The map shows latitudes 84°N to 58°S (no Antarctica), letterboxed into the stage at 2.2:1 or so. */
export const LAT_TOP = 84;
export const LAT_BOTTOM = -58;

export interface View { w: number; h: number; x0: number; y0: number; mw: number; mh: number }

export function viewport(w: number, h: number): View {
  const ratio = 360 / (LAT_TOP - LAT_BOTTOM);
  let mw = w, mh = w / ratio;
  if (mh > h) { mh = h; mw = h * ratio }
  return { w, h, x0: (w - mw) / 2, y0: (h - mh) / 2, mw, mh };
}

export function project(v: View, [lon, lat]: LonLat): [number, number] {
  const x = v.x0 + ((lon + 180) / 360) * v.mw;
  const y = v.y0 + ((LAT_TOP - Math.max(LAT_BOTTOM, Math.min(LAT_TOP, lat))) / (LAT_TOP - LAT_BOTTOM)) * v.mh;
  return [x, y];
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

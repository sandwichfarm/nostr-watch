// Pure helpers: the equirectangular viewport, projection, each monitor's latest report per relay,
// and how long a ping takes.

import type { LonLat } from '../../kit/geo.ts';
import type { Observation } from '../../kit/nip66.ts';
import type { Extent } from '../../kit/places.ts';

export { fitExtent, hostMonitors, hostPlaces, liveness, relayPoints, sameRelay, WORLD, type Extent, type HostPlaces, type Liveness, type RelayPoint } from '../../kit/places.ts';

/** The map shows latitudes 84°N to 58°S (no Antarctica), letterboxed into the stage at 2.2:1 or so. */
export const LAT_TOP = 84;
export const LAT_BOTTOM = -58;

/** The map's own default: 84°N–58°S. */
export const TRIMMED: Extent = { top: LAT_TOP, bottom: LAT_BOTTOM };

export interface View extends Extent { w: number; h: number; x0: number; y0: number; mw: number; mh: number; left: number; right: number }

export function viewport(w: number, h: number, extent: Extent = TRIMMED): View {
  const left = extent.left ?? -180, right = extent.right ?? 180;
  const ratio = (right - left) / (extent.top - extent.bottom);
  let mw = w, mh = w / ratio;
  if (mh > h) { mh = h; mw = h * ratio }
  return { w, h, x0: (w - mw) / 2, y0: (h - mh) / 2, mw, mh, top: extent.top, bottom: extent.bottom, left, right };
}

/** Map a point into the view. `clamp` pins latitudes outside the view to its edge; without it they fall outside
 * (the canvas clips them), as the site's SVG maps do. */
export function project(v: View, [lon, lat]: LonLat, clamp = true): [number, number] {
  const x = v.x0 + ((lon - v.left) / (v.right - v.left)) * v.mw;
  const y = v.y0 + ((v.top - (clamp ? Math.max(v.bottom, Math.min(v.top, lat)) : lat)) / (v.top - v.bottom)) * v.mh;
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


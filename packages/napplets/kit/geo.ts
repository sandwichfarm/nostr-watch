// Geohash → longitude/latitude, and the bundled world outline (Natural Earth
// 1:110m country borders and coasts via world-atlas, public domain), as
// polylines of [lon, lat]. Bundled: a napplet fetches nothing.

import WORLD from './globe/world-lines.json';

export type LonLat = [number, number];

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/** Centre of a geohash cell as [lon, lat], or null when it isn't one. */
export function decodeGeohash(hash: string | null | undefined): LonLat | null {
  if (!hash || !/^[0-9b-hjkmnp-z]{1,12}$/.test(hash)) return null;
  let even = true;
  const lat: [number, number] = [-90, 90];
  const lon: [number, number] = [-180, 180];
  for (const char of hash) {
    const bits = BASE32.indexOf(char);
    for (let bit = 4; bit >= 0; bit--) {
      const range = even ? lon : lat;
      const mid = (range[0] + range[1]) / 2;
      if ((bits >> bit) & 1) range[0] = mid;
      else range[1] = mid;
      even = !even;
    }
  }
  return [(lon[0] + lon[1]) / 2, (lat[0] + lat[1]) / 2];
}

/** Country borders and coastlines, each a polyline of [lon, lat]. */
export const WORLD_LINES = WORLD as unknown as LonLat[][];

/** Great-circle distance in radians. */
export function angularDistance(a: LonLat, b: LonLat): number {
  const [l1, p1, l2, p2] = [a[0], a[1], b[0], b[1]].map((d) => (d * Math.PI) / 180);
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Continent-ish region of a point, for monitor-region × relay-region views. */
export type Region = 'NA' | 'SA' | 'EU' | 'AF' | 'AS' | 'OC';
export const REGIONS: Region[] = ['NA', 'SA', 'EU', 'AF', 'AS', 'OC'];
export function regionOf([lon, lat]: LonLat): Region {
  if (lon < -25) return lat > 12 ? 'NA' : 'SA';
  if (lon < 60 && lat > 35) return 'EU';
  if (lon < 60) return lat > 12 && lon > 34 ? 'AS' : 'AF';
  if (lat < -10 && lon > 110) return 'OC';
  return 'AS';
}

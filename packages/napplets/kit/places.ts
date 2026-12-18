// Places on a map of the whole network, shared by monitor-globe and monitor-map:
// every relay once where a monitor last placed it, how live it is, the places a
// host page gives from its own snapshot, and the box that fits some points.

import type { LonLat } from './geo.ts';
import type { Observation } from './nip66.ts';

/**
 * The part of the world a map shows: the whole world (90°N–90°S, 2:1), or a
 * box fitted to some points (`fitExtent`), which also narrows the longitudes (`left`/`right`, default ±180°).
 */
export interface Extent { top: number; bottom: number; left?: number; right?: number }
export const WORLD: Extent = { top: 90, bottom: -90 };

/**
 * A 2:1 box around some points (the nostr.watch relay page's location map): padded by 12° and 8°, at least
 * 60° by 30°, kept inside the world.
 */
export function fitExtent(points: LonLat[]): Extent {
  if (!points.length) return WORLD;
  const xs = points.map(([lon]) => lon + 180), ys = points.map(([, lat]) => 90 - lat);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let w = Math.max(60, x1 - x0 + 24), hh = Math.max(30, y1 - y0 + 16);
  if (w / hh > 2) hh = w / 2; else w = hh * 2;
  w = Math.min(360, w); hh = Math.min(180, hh);
  const vx = Math.max(0, Math.min(360 - w, (x0 + x1) / 2 - w / 2)), vy = Math.max(0, Math.min(180 - hh, (y0 + y1) / 2 - hh / 2));
  return { left: vx - 180, right: vx - 180 + w, top: 90 - vy, bottom: 90 - vy - hh };
}

/** The same relay url however a report spells it (case, a trailing slash). */
export const sameRelay = (a: string, b: string): boolean => a.toLowerCase().replace(/\/+$/, '') === b.toLowerCase().replace(/\/+$/, '');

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

/**
 * The places a host gives the reach layer from its own snapshot (NAP-CONFIG `places`), so the map plots what
 * the page says even when the napplet's events hold fewer reports. Space-separated entries:
 * `lat,lon,o|s|x,wss://relay` (online, stale, offline) and `lat,lon,m,<hex pubkey>` (a monitor).
 * Malformed entries are dropped; at most 2000 relays and 64 monitors.
 */
export interface HostPlaces { relays: { url: string; state: Liveness; at: LonLat }[]; monitors: Map<string, LonLat> }
const PLACE = /^(-?\d{1,2}(?:\.\d{1,6})?),(-?\d{1,3}(?:\.\d{1,6})?),([osxm]),(\S{1,512})$/;
const STATE: Record<string, Liveness> = { o: 'online', s: 'stale', x: 'offline' };
export function hostPlaces(v: unknown): HostPlaces {
  const out: HostPlaces = { relays: [], monitors: new Map() };
  if (typeof v !== 'string' || v.length > 400_000) return out;
  const seen = new Set<string>();
  for (const entry of v.split(/\s+/)) {
    const m = PLACE.exec(entry);
    if (!m) continue;
    const lat = Number(m[1]), lon = Number(m[2]), kind = m[3]!, id = m[4]!;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    if (kind === 'm') {
      if (/^[0-9a-f]{64}$/.test(id) && out.monitors.size < 64) out.monitors.set(id, [lon, lat]);
    } else if (/^wss?:\/\/[^\s]+$/i.test(id) && !seen.has(id) && out.relays.length < 2000) {
      seen.add(id);
      out.relays.push({ url: id, state: STATE[kind]!, at: [lon, lat] });
    }
  }
  return out;
}

/** The `monitors` setting: hex pubkeys, comma-separated; anything else is dropped (at most 64). */
export const hostMonitors = (v: unknown): string[] =>
  typeof v === 'string' ? [...new Set(v.split(',').map((x) => x.trim().toLowerCase()))].filter((x) => /^[0-9a-f]{64}$/.test(x)).slice(0, 64) : [];

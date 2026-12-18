// What the layers other than `monitor` plot: relays and monitors, all at once,
// nothing flying. monitor-map's layers, here on a globe or a flat map.

import { decodeGeohash, type LonLat } from '../../kit/geo.ts';
import type { Observation } from '../../kit/nip66.ts';
import { fitExtent, hostPlaces, relayPoints, sameRelay, type HostPlaces, type Liveness } from '../../kit/places.ts';
import { pubkeysOf } from './intent.ts';
import type { Layer, Settings } from './params.ts';

export interface Plot {
  relays: { url: string; state: Liveness; at: LonLat }[];
  monitors: Map<string, LonLat>;
  /** The view that fits them; null: the whole world. */
  fit: { lon: number; lat: number; zoom: number } | null;
  /** What to say when there is nothing to plot. */
  empty: string;
}

export interface Ask {
  layer: Layer;
  /** The relay layer's. */
  relay: string;
  /** The `monitors` setting, hex. */
  monitors: string[];
  /** The reach layer's places, from the host. */
  given: HostPlaces;
}

/** The layer the settings come to: `relay` without a relay, or `reach` with nothing to reach, is the reports layer. */
export function askOf(settings: Pick<Settings, 'layer' | 'relay' | 'monitors' | 'places'>): Ask {
  const monitors = pubkeysOf(settings.monitors).pubkeys;
  const given = hostPlaces(settings.layer === 'reach' ? settings.places : '');
  const relay = /^wss?:\/\/[^\s]{1,500}$/i.test(settings.relay) ? settings.relay : '';
  const empty = (settings.layer === 'relay' && !relay) || (settings.layer === 'reach' && !monitors.length && !given.relays.length);
  return { layer: empty ? 'monitor' : settings.layer, relay, monitors, given };
}

/** The reports a layer needs: all, some monitors' (hex), or none. */
export function reportsFor({ layer, monitors, given }: Ask): 'all' | string[] {
  if (layer === 'relays' || layer === 'relay') return 'all';
  return layer === 'reach' && !given.relays.length ? monitors : [];
}

export function fitView(points: LonLat[]): Plot['fit'] {
  const { left, right, top, bottom } = fitExtent(points);
  if (left === undefined || right === undefined) return null;
  return { lon: (left + right) / 2, lat: (top + bottom) / 2, zoom: 360 / (right - left) };
}

/**
 * `located`: every monitor with a place. `active`: those still reporting.
 * `now`: the time (seconds) relays are judged live at.
 */
export function plot(ask: Ask, located: ReadonlyMap<string, LonLat>, active: ReadonlySet<string>, observed: Observation[], now: number): Plot {
  const placed = (observations: Observation[]) => relayPoints(observations, now).flatMap((p) => {
    const at = decodeGeohash(p.geohash);
    return at ? [{ url: p.url, state: p.state, at }] : [];
  });
  const only = (pubkeys: Iterable<string>) => {
    const wanted = new Set(pubkeys);
    return new Map([...located].filter(([pubkey]) => wanted.has(pubkey)));
  };
  if (ask.layer === 'monitors') return { relays: [], monitors: ask.monitors.length ? only(ask.monitors) : new Map(located), fit: null, empty: 'no monitor publishes a location (g tag)' };
  if (ask.layer === 'relay') {
    const mine = observed.filter((o) => sameRelay(o.url, ask.relay));
    // the monitors that reported it here, and those the host says did
    const monitors = only([...mine.map((o) => o.monitor), ...ask.monitors]);
    const relays = placed(mine).slice(0, 1).map((p) => ({ ...p, url: ask.relay }));
    return { relays, monitors, fit: fitView([...relays.map((p) => p.at), ...monitors.values()]), empty: 'no monitor places this relay (g tag)' };
  }
  if (ask.layer === 'reach') {
    const monitors = only(ask.monitors);
    const hosted = ask.given.relays.length > 0;
    if (hosted) for (const [pubkey, at] of ask.given.monitors) if (ask.monitors.includes(pubkey)) monitors.set(pubkey, at);
    const relays = hosted ? ask.given.relays : placed(observed.filter((o) => ask.monitors.includes(o.monitor)));
    return { relays, monitors, fit: fitView([...relays.map((p) => p.at), ...monitors.values()]), empty: 'no relay here has a place (g tag)' };
  }
  return { relays: placed(observed), monitors: only(active), fit: null, empty: 'no monitor places a relay (g tag)' };
}

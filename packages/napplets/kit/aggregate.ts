// Group relays by one property (software, provider, country, …) for the
// group-by tables and charts. Pure: tested in node.

import { median, type Relay } from './nip66.ts';

export interface Group {
  key: string;
  relays: Relay[];
  count: number;
  /** count / all relays */
  share: number;
  /** relays whose open check got an RTT */
  online: number;
  medianOpen: number | null;
}

/** Group `relays` by `keyOf` (null keys go to `unknown`), largest first. */
export function aggregate(relays: Relay[], keyOf: (relay: Relay) => string | null, unknown = '—'): Group[] {
  const groups = new Map<string, Relay[]>();
  for (const relay of relays) {
    const key = keyOf(relay) ?? unknown;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(relay);
  }
  const total = relays.length;
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      relays: list,
      count: list.length,
      share: total ? list.length / total : 0,
      online: list.filter((r) => r.open !== null).length,
      medianOpen: median(list.map((r) => r.open)),
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** The most common value of `keyOf` in `relays`, with its share. */
export function top(relays: Relay[], keyOf: (relay: Relay) => string | null): { key: string; share: number } | null {
  const [first] = aggregate(relays.filter((r) => keyOf(r) !== null), keyOf);
  return first ? { key: first.key, share: relays.length ? first.count / relays.length : 0 } : null;
}

/** Herfindahl–Hirschman index over shares in percent (0–10000). */
export function hhi(groups: Pick<Group, 'share'>[]): number {
  return Math.round(groups.reduce((sum, g) => sum + (g.share * 100) ** 2, 0));
}

/** How many of the largest groups hold at least `fraction` of the whole. */
export function holding(groups: Pick<Group, 'share'>[], fraction = 0.5): number {
  let sum = 0;
  const sorted = [...groups].sort((a, b) => b.share - a.share);
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i].share;
    if (sum >= fraction - 1e-9) return i + 1;
  }
  return sorted.length;
}

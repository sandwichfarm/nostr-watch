// Pure logic: which relays several monitors watch, the latency grid by
// monitor region × relay region, and how often pairs of monitors agree.

import { decodeGeohash, regionOf, REGIONS, type Region } from '../../kit/geo.ts';
import { median, type Delta, type Monitor, type Observation } from '../../kit/nip66.ts';

/** One monitor's latest verdict on one relay. */
export interface Verdict {
  up: boolean;
  seen: number;
  open: number | null;
}

/** relay url → monitor pubkey → latest verdict (observation or delta, whichever is newer). */
export type Verdicts = Map<string, Map<string, Verdict>>;

export function verdicts(observations: Iterable<Observation>, deltas: Iterable<Delta> = []): Verdicts {
  const out: Verdicts = new Map();
  const put = (url: string, monitor: string, v: Verdict) => {
    const row = out.get(url) ?? out.set(url, new Map()).get(url)!;
    const known = row.get(monitor);
    if (!known || known.seen < v.seen) row.set(monitor, v);
  };
  for (const o of observations) put(o.url, o.monitor, { up: o.rtt.open !== null, seen: o.seen, open: o.rtt.open });
  for (const d of deltas) {
    const row = out.get(d.url);
    // Deltas only update relays a monitor already reports on.
    if (row?.has(d.monitor)) put(d.url, d.monitor, { up: d.up, seen: d.seen, open: d.open });
  }
  return out;
}

/** Only relays seen by at least `min` monitors. */
export function shared(all: Verdicts, min = 2): Verdicts {
  return new Map([...all].filter(([, row]) => row.size >= min));
}

export interface Grid {
  rows: Region[];
  cols: Region[];
  /** median open RTT, ms; null where there is no sample. */
  values: (number | null)[][];
  /** relay urls behind each cell. */
  relays: string[][][];
}

/** Median open RTT: monitor region (rows) × relay region (cols). Regions with no data are dropped. */
export function regionGrid(v: Verdicts, monitorRegion: Map<string, Region>, relayRegion: Map<string, Region>): Grid {
  const samples = new Map<string, { rtts: number[]; relays: Set<string> }>();
  for (const [url, row] of v) {
    const rr = relayRegion.get(url);
    if (!rr) continue;
    for (const [monitor, verdict] of row) {
      const mr = monitorRegion.get(monitor);
      if (!mr || verdict.open === null) continue;
      const key = `${mr} ${rr}`;
      const cell = samples.get(key) ?? samples.set(key, { rtts: [], relays: new Set() }).get(key)!;
      cell.rtts.push(verdict.open);
      cell.relays.add(url);
    }
  }
  const used = (i: 0 | 1) => REGIONS.filter((r) => [...samples.keys()].some((k) => k.split(' ')[i] === r));
  const rows = used(0);
  const cols = used(1);
  return {
    rows,
    cols,
    values: rows.map((a) => cols.map((b) => median(samples.get(`${a} ${b}`)?.rtts ?? []))),
    relays: rows.map((a) => cols.map((b) => [...(samples.get(`${a} ${b}`)?.relays ?? [])].sort())),
  };
}

export interface Agreement {
  monitors: string[];
  /** % of shared relays where both monitors give the same up/down verdict; null when they share none. */
  values: (number | null)[][];
  /** relays the pair disagrees on. */
  disputed: string[][][];
  /** relays the pair both watch. */
  common: number[][];
}

/** Pairwise agreement for the `limit` monitors that see the most shared relays. */
export function agreement(v: Verdicts, limit = 6): Agreement {
  const load = new Map<string, number>();
  for (const row of v.values()) for (const m of row.keys()) load.set(m, (load.get(m) ?? 0) + 1);
  const monitors = [...load].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([m]) => m);
  const n = monitors.length;
  const values: (number | null)[][] = [];
  const disputed: string[][][] = [];
  const common: number[][] = [];
  for (let i = 0; i < n; i++) {
    values.push([]);
    disputed.push([]);
    common.push([]);
    for (let j = 0; j < n; j++) {
      let both = 0;
      const differ: string[] = [];
      for (const [url, row] of v) {
        const a = row.get(monitors[i]);
        const b = row.get(monitors[j]);
        if (!a || !b) continue;
        both++;
        if (a.up !== b.up) differ.push(url);
      }
      values[i].push(both ? Math.round((100 * (both - differ.length)) / both) : null);
      disputed[i].push(differ.sort());
      common[i].push(both);
    }
  }
  return { monitors, values, disputed, common };
}

export function monitorRegions(monitors: Iterable<Monitor>): Map<string, Region> {
  const out = new Map<string, Region>();
  for (const m of monitors) {
    const at = decodeGeohash(m.geohash);
    if (at) out.set(m.pubkey, regionOf(at));
  }
  return out;
}

export function relayRegions(observations: Iterable<Observation>): Map<string, Region> {
  const best = new Map<string, Observation>();
  for (const o of observations) {
    if (!o.geohash) continue;
    const known = best.get(o.url);
    if (!known || known.seen < o.seen) best.set(o.url, o);
  }
  const out = new Map<string, Region>();
  for (const [url, o] of best) {
    const at = decodeGeohash(o.geohash);
    if (at) out.set(url, regionOf(at));
  }
  return out;
}

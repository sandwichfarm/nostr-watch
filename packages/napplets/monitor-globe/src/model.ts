// Pure helpers: group reports by monitor, pick the default monitor, keep what can
// land, and which monitors are shown in each mode.

import type { LonLat } from '../../kit/geo.ts';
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

export type Mode = 'one' | 'many' | 'cycle';

/** What the user picked. `monitor` is the one shown in one and cycle mode; `monitors` the set shown in many mode, kept while another mode is on. */
export interface Selection {
  monitor: string;
  monitors: string[];
}

const HEX = /^[0-9a-f]{64}$/;

/** A remembered selection, whatever was stored. */
export function cleanSelection(stored: Record<string, unknown> | null): Selection {
  const ok = (value: unknown): value is string => typeof value === 'string' && HEX.test(value);
  return { monitor: ok(stored?.monitor) ? stored.monitor : '', monitors: Array.isArray(stored?.monitors) ? [...new Set(stored.monitors.filter(ok))] : [] };
}

/** The monitors on the globe. Never empty once a monitor is picked. */
export function shown(selection: Selection, mode: Mode): string[] {
  if (mode === 'many' && selection.monitors.length) return selection.monitors;
  return selection.monitor ? [selection.monitor] : [];
}

/** Switch to `mode`: many mode opens on the set it had, with the current monitor in it. */
export function enter(selection: Selection, mode: Mode): Selection {
  const { monitor, monitors } = selection;
  if (mode !== 'many' || !monitor || monitors.includes(monitor)) return selection;
  return { monitor, monitors: [...monitors, monitor] };
}

/**
 * A click on a monitor. In many mode it adds or removes it, and the last one
 * stays (the same selection comes back); otherwise it becomes the one shown.
 */
export function press(selection: Selection, mode: Mode, pubkey: string): Selection {
  if (mode !== 'many') return pubkey === selection.monitor ? selection : { ...selection, monitor: pubkey };
  const set = shown(selection, mode);
  if (!set.includes(pubkey)) return { monitor: pubkey, monitors: [...set, pubkey] };
  if (set.length === 1) return selection;
  const monitors = set.filter((m) => m !== pubkey);
  return { monitor: selection.monitor === pubkey ? monitors.at(-1)! : selection.monitor, monitors };
}

/** Show exactly these (the first is the one for one and cycle mode); none changes nothing. */
export function replace(selection: Selection, mode: Mode, pubkeys: string[]): Selection {
  const set = [...new Set(pubkeys)];
  if (set.length === 0) return selection;
  return { monitor: set[0], monitors: mode === 'many' ? set : selection.monitors };
}

/** The order cycle mode goes round in: eastward, so each step is a short turn. */
export function cycleOrder(places: ReadonlyMap<string, LonLat>): string[] {
  return [...places].sort(([a, [x]], [b, [y]]) => x - y || (a < b ? -1 : 1)).map(([pubkey]) => pubkey);
}

/** The monitor after `current` (the first when `current` is not one of them). */
export function nextOf(order: string[], current: string): string {
  return order[(order.indexOf(current) + 1) % order.length] ?? '';
}

/** A colour slot for each monitor: the one it had, or the lowest free, so removing one recolours no other. */
export function slots(before: ReadonlyMap<string, number>, pubkeys: string[]): Map<string, number> {
  const out = new Map(pubkeys.filter((p) => before.has(p)).map((p) => [p, before.get(p)!]));
  const used = new Set(out.values());
  for (const p of pubkeys) {
    if (out.has(p)) continue;
    let slot = 0;
    while (used.has(slot)) slot++;
    used.add(slot);
    out.set(p, slot);
  }
  return out;
}

/** Reports of several monitors taken in turns, so each monitor fires from the start. */
export function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) for (const list of lists) if (i < list.length) out.push(list[i]);
  return out;
}

// Markers that would sit on each other at the zoom shown merge into one group
// with a count; zooming in splits them. Grouping is on a grid of longitude and
// latitude, not of the screen, so groups hold still while the globe turns and
// change only from one zoom level to the next. A level's cell is about GROUP_PX
// on screen. Markers at one place never split: clicked, they list.
// (The web app's map, apps/web/src/islands/map/model.ts, groups the same way.)

import type { LonLat } from '../../kit/geo.ts';
import { ZOOM_MAX, ZOOM_MIN } from '../../kit/globe/unroll.ts';

/** About this many CSS px between markers before they merge. */
export const GROUP_PX = 26;
/** Zoom levels: ZOOM_MIN, twice that, four times … up to ZOOM_MAX. */
export const MAX_LEVEL = levelOf(ZOOM_MAX);

export interface Mark {
  /** Unique: a relay URL or a monitor pubkey. */
  id: string;
  at: LonLat;
  /** Different kinds never group (relays and monitors). */
  kind: 'relay' | 'monitor';
}

export interface Group {
  /** The single member's id, or `kind@level:gx:gy`. */
  id: string;
  kind: Mark['kind'];
  /** Where it is drawn: its members' mean. */
  at: LonLat;
  members: Mark[];
  /** Zooming in separates them (false for one marker, or members at one place even at the deepest level). */
  splittable: boolean;
}

/** The grouping level for a zoom: whole steps, so groups change at levels and not on every wheel tick. */
export function levelOf(zoom: number): number {
  const level = Math.floor(Math.log2(Math.max(ZOOM_MIN, zoom) / ZOOM_MIN) + 0.25);
  return Math.max(0, Math.min(Math.floor(Math.log2(ZOOM_MAX / ZOOM_MIN) + 0.25), level));
}

/** The zoom that shows `level` (the inverse of levelOf). */
export function zoomOfLevel(level: number): number {
  return Math.min(ZOOM_MAX, ZOOM_MIN * 2 ** Math.max(0, level));
}

/**
 * A level-0 cell in degrees: GROUP_PX on screen at ZOOM_MIN, from how many CSS
 * px a degree is now (`pxPerDegree`) at `zoom`.
 */
export function baseCell(pxPerDegree: number, zoom: number): number {
  const atMin = (pxPerDegree / Math.max(1e-6, zoom)) * ZOOM_MIN;
  return GROUP_PX / Math.max(1e-6, atMin);
}

const cellOf = (at: LonLat, size: number) => `${Math.floor(at[0] / size)}:${Math.floor(at[1] / size)}`;
const samePlace = (a: LonLat, b: LonLat) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** The level that separates `members`, after `from`; null when none does (they are at one place). */
export function splitLevel(members: readonly Mark[], from: number, base: number): number | null {
  for (let level = from + 1; level <= MAX_LEVEL; level++) {
    const size = base / 2 ** level;
    if (new Set(members.map((m) => cellOf(m.at, size))).size > 1) return level;
  }
  return null;
}

/**
 * Group `marks` at `level` on cells `base` / 2^level degrees wide, then fold
 * groups whose centres are closer than 0.8 of a cell (so markers never overlap
 * where a cluster straddles a cell edge). Lone markers are their own group,
 * with their own id. Out in a stable order: relays before monitors, then by
 * latitude north to south, then longitude.
 */
export function groupMarks(marks: readonly Mark[], level: number, base: number): Group[] {
  const lv = Math.max(0, Math.min(MAX_LEVEL, Math.floor(level)));
  const size = base / 2 ** lv;
  const cells = new Map<string, Mark[]>();
  for (const m of marks) {
    const key = `${m.kind}@${lv}:${cellOf(m.at, size)}`;
    const list = cells.get(key);
    if (list) list.push(m);
    else cells.set(key, [m]);
  }
  type G = { key: string; kind: Mark['kind']; members: Mark[]; lon: number; lat: number };
  const mean = (g: G) => {
    g.lon = g.members.reduce((a, m) => a + m.at[0], 0) / g.members.length;
    g.lat = g.members.reduce((a, m) => a + m.at[1], 0) / g.members.length;
  };
  const groups: G[] = [...cells].map(([key, members]) => {
    const g: G = { key, kind: members[0].kind, members, lon: 0, lat: 0 };
    mean(g);
    return g;
  });
  groups.sort((a, b) => b.members.length - a.members.length || a.key.localeCompare(b.key));
  const gap = size * 0.8;
  const gone = new Set<G>();
  for (const g of groups) {
    if (gone.has(g)) continue;
    for (const o of groups) {
      if (o === g || gone.has(o) || o.kind !== g.kind) continue;
      if (Math.max(Math.abs(o.lon - g.lon), Math.abs(o.lat - g.lat)) >= gap) continue;
      g.members = [...g.members, ...o.members];
      gone.add(o);
      mean(g);
    }
  }
  const out: Group[] = [];
  for (const g of groups) {
    if (gone.has(g)) continue;
    if (g.members.length === 1) {
      const [m] = g.members;
      out.push({ id: m.id, kind: m.kind, at: m.at, members: g.members, splittable: false });
      continue;
    }
    const together = g.members.every((m) => samePlace(m.at, g.members[0].at));
    out.push({ id: g.key, kind: g.kind, at: [g.lon, g.lat], members: g.members, splittable: !together && splitLevel(g.members, lv, base) !== null });
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.at[1] - a.at[1] || a.at[0] - b.at[0] : a.kind === 'relay' ? -1 : 1));
}

/** Every marker on its own (the reports layer: its few beacons never group). */
export function ungrouped(marks: readonly Mark[]): Group[] {
  return marks.map((m) => ({ id: m.id, kind: m.kind, at: m.at, members: [m], splittable: false }));
}

/** The group a marker is in now. */
export function groupOf(groups: readonly Group[], id: string): Group | undefined {
  return groups.find((g) => g.id === id || g.members.some((m) => m.id === id));
}

// Hosting concentration: group relays by provider (ISP, ASN or country),
// measure how concentrated they are, and lay the groups out as a treemap.
// Pure: tested in node.

import { aggregate, hhi, holding, type Group } from '../../kit/aggregate.ts';
import type { Relay } from '../../kit/nip66.ts';

export type Grouping = 'isp' | 'asn' | 'country';
export const GROUPINGS: Grouping[] = ['isp', 'asn', 'country'];

export function keyOf(grouping: Grouping): (relay: Relay) => string | null {
  if (grouping === 'isp') return (r) => r.latest.isp?.trim() || null;
  if (grouping === 'asn') return (r) => r.latest.as?.trim() || null;
  return (r) => r.latest.countryCode;
}

export interface Hosting {
  /** Groups over the relays with a known key, largest first; shares are of those relays. */
  groups: Group[];
  /** Relays with a known key. */
  known: number;
  /** Relays without one (tor and i2p relays, relays the monitors could not place). */
  unknown: number;
  hhi: number;
  top1: number;
  top3: number;
  /** How many of the largest providers hold half the relays. */
  half: number;
}

export function hosting(relays: Relay[], grouping: Grouping): Hosting {
  const key = keyOf(grouping);
  const known = relays.filter((r) => key(r) !== null);
  const groups = aggregate(known, key);
  return {
    groups,
    known: known.length,
    unknown: relays.length - known.length,
    hhi: hhi(groups),
    top1: groups[0]?.share ?? 0,
    top3: groups.slice(0, 3).reduce((sum, g) => sum + g.share, 0),
    half: groups.length ? holding(groups, 0.5) : 0,
  };
}

/** The 2023 US merger guidelines' bands: below 1000, 1000–1800, above 1800. */
export function concentration(index: number): { label: string; level: 'low' | 'moderate' | 'high' } {
  if (index > 1800) return { label: 'highly concentrated', level: 'high' };
  if (index >= 1000) return { label: 'moderately concentrated', level: 'moderate' };
  return { label: 'unconcentrated', level: 'low' };
}

/**
 * The link target for a group: relay-list filters by `isp` and `country`.
 * It has no ASN filter, so an ASN links by ISP only when every relay in it
 * reports the same ISP (the two filters then select the same relays).
 */
export function linkParams(grouping: Grouping, group: Group): { isp: string } | { country: string } | null {
  if (grouping === 'isp') return { isp: group.key };
  if (grouping === 'country') return { country: group.key };
  const isps = new Set(group.relays.map((r) => r.latest.isp?.trim() || null));
  const [only] = isps;
  return isps.size === 1 && only ? { isp: only } : null;
}

/** The label a cell shows: an ISP or ASN as given, a country by name when known. */
export function labelOf(grouping: Grouping, group: Group): string {
  if (grouping !== 'country') return group.key;
  const name = group.relays.find((r) => r.latest.country)?.latest.country;
  return name ? `${name} (${group.key})` : group.key;
}

export interface Cell {
  index: number;
  /** Percent of the container. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A squarified treemap (Bruls, Huizing, van Wijk) of `values` (largest first)
 * in a box of the given aspect ratio (width / height). Cells come back in
 * percent of the box, in the order of `values`.
 */
export function treemap(values: number[], aspect = 1): Cell[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total || !(aspect > 0)) return [];
  // Work in a box of area 1 scaled to the aspect, then convert to percent.
  const W = Math.sqrt(aspect);
  const H = 1 / W;
  const areas = values.map((v) => v / total);
  const cells: Cell[] = [];
  let x = 0, y = 0, w = W, h = H;
  let i = 0;
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    const max = Math.max(...row), min = Math.min(...row);
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worst([...row, areas[j]], side) <= worst(row, side)) row.push(areas[j++]);
    const sum = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      // A column on the left.
      const cw = sum / h;
      let cy = y;
      row.forEach((a, k) => {
        const ch = a / cw;
        cells.push({ index: i + k, x, y: cy, w: cw, h: ch });
        cy += ch;
      });
      x += cw;
      w -= cw;
    } else {
      // A row on top.
      const rh = sum / w;
      let cx = x;
      row.forEach((a, k) => {
        const cw = a / rh;
        cells.push({ index: i + k, x: cx, y, w: cw, h: rh });
        cx += cw;
      });
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return cells.map((c) => ({ index: c.index, x: (c.x / W) * 100, y: (c.y / H) * 100, w: (c.w / W) * 100, h: (c.h / H) * 100 }));
}

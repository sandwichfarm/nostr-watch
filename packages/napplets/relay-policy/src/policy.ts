// Access policy per group: how many relays in a group require each flag
// (`R` tags), and how many require none. Pure: tested in node.

import { aggregate } from '../../kit/aggregate.ts';
import { softwareName, type Relay } from '../../kit/nip66.ts';

export const FLAGS = ['auth', 'payment', 'writes', 'pow'] as const;
export type Flag = (typeof FLAGS)[number];
export type Kind = Flag | 'open';
export type GroupBy = 'software' | 'network' | 'country';

/** The flags a relay requires, from its newest observation. `!x` and absent mean not required. */
export function flagsOf(relay: Pick<Relay, 'latest'>): Flag[] {
  const set = new Set(relay.latest.requires);
  return FLAGS.filter((f) => set.has(f) && !set.has(`!${f}`));
}

export function keyOf(relay: Relay, by: GroupBy): string | null {
  if (by === 'software') return softwareName(relay.latest.software);
  if (by === 'network') return relay.network || null;
  return relay.latest.countryCode;
}

export interface PolicyRow {
  key: string;
  /** Null when the group is the unknown bucket (no value to link with). */
  value: string | null;
  relays: number;
  counts: Record<Kind, number>;
}

export const UNKNOWN = '—';

/** Rows for `relays` grouped `by`, largest first. A relay with several flags counts in each. */
export function policyRows(relays: Relay[], by: GroupBy): PolicyRow[] {
  return aggregate(relays, (r) => keyOf(r, by), UNKNOWN).map((group) => {
    const counts: Record<Kind, number> = { open: 0, auth: 0, payment: 0, writes: 0, pow: 0 };
    for (const relay of group.relays) {
      const flags = flagsOf(relay);
      if (flags.length === 0) counts.open++;
      for (const f of flags) counts[f]++;
    }
    return { key: group.key, value: group.key === UNKNOWN ? null : group.key, relays: group.count, counts };
  });
}

/** Totals over every row. */
export function totals(rows: PolicyRow[]): Record<Kind, number> & { relays: number } {
  const out = { relays: 0, open: 0, auth: 0, payment: 0, writes: 0, pow: 0 };
  for (const row of rows) {
    out.relays += row.relays;
    for (const k of ['open', ...FLAGS] as Kind[]) out[k] += row.counts[k];
  }
  return out;
}

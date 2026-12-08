// NIP adoption: for each NIP, how many of a network's relays support it
// (the `N` tags of the newest observation of each relay, NIP-66 kind 30166).

import type { Relay } from '../../kit/nip66.ts';

export interface Adoption {
  /** The NIP as the monitors write it (`1`, `11`, `7D`). */
  nip: string;
  /** Relays that support it. */
  count: number;
  /** count / relays in the network (0–1). */
  share: number;
}

/** Relays on `network` ('' is every network). */
export function onNetwork(relays: Relay[], network: string): Relay[] {
  return network ? relays.filter((r) => r.network === network) : relays;
}

/** Every NIP the relays report, most supported first (ties by NIP number). */
export function adoption(relays: Relay[]): Adoption[] {
  const counts = new Map<string, number>();
  for (const relay of relays) for (const nip of new Set(relay.latest.nips.map(normalizeNip).filter(Boolean))) counts.set(nip, (counts.get(nip) ?? 0) + 1);
  const total = relays.length || 1;
  return [...counts.entries()]
    .map(([nip, count]) => ({ nip, count, share: count / total }))
    .sort((a, b) => b.count - a.count || compareNips(a.nip, b.nip));
}

/** `01` → `1`; non-numeric NIPs (`7D`) are kept, upper-cased. */
export function normalizeNip(nip: string): string {
  const text = nip.trim();
  return /^\d+$/.test(text) ? String(Number(text)) : text.toUpperCase();
}

/** `1` → `NIP-01`, `7D` → `NIP-7D`. */
export function nipLabel(nip: string): string {
  return `NIP-${/^\d$/.test(nip) ? `0${nip}` : nip}`;
}

function compareNips(a: string, b: string): number {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  return a.localeCompare(b);
}

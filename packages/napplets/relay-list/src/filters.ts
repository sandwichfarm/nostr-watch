// The filters relay-list answers to: its `open` intent's params, held as
// chips (network is the picker). Pure, so it is tested in node.
//
//   software  softwareName(), case-insensitive            relay-software, relay-isp's peers
//   isp       host.isp label, case-insensitive            relay-isp, relay-hosting
//   country   ISO-3166 code or country name               relay-geo
//   nip       a NIP the relay lists (N tags)              nip-adoption
//   monitor   hex pubkey of a monitor that reports it     monitor
//   requires  an R flag as published (auth, payment, !auth …)
//
// A value may be a comma list: the relay matches when it matches any of them.
// Different params all apply (AND).

import { listParam } from '../../kit/links.ts';
import { softwareName, type Relay } from '../../kit/nip66.ts';

export const CHIPS = ['software', 'isp', 'country', 'nip', 'monitor', 'requires'] as const;
export type ChipName = (typeof CHIPS)[number];
export type Chips = Partial<Record<ChipName, string>>;

export interface Filters {
  network: string;
  chips: Chips;
}

/** An open intent's params as filters: unknown names dropped, empty values dropped. */
export function fromParams(params: Record<string, string>): Filters {
  const chips: Chips = {};
  for (const name of CHIPS) {
    const value = params[name]?.trim();
    if (value) chips[name] = value;
  }
  return { network: params.network?.trim().toLowerCase() ?? '', chips };
}

const norm = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const nipOf = (value: string) => String(Number(value.replace(/^nip-?/i, '')));

function test(relay: Relay, name: ChipName, value: string): boolean {
  const latest = relay.latest;
  const wanted = norm(value);
  switch (name) {
    case 'software':
      return norm(softwareName(latest.software)) === wanted || norm(latest.software) === wanted;
    case 'isp':
      return norm(latest.isp) === wanted;
    case 'country':
      return norm(latest.countryCode) === wanted || norm(latest.country) === wanted;
    case 'nip':
      return latest.nips.some((n) => nipOf(n) === nipOf(value));
    case 'monitor':
      return relay.observations.some((o) => o.monitor.toLowerCase() === wanted);
    case 'requires':
      return relay.observations.some((o) => o.requires.some((r) => norm(r) === wanted));
  }
}

export function matches(relay: Relay, filters: Filters): boolean {
  if (filters.network && relay.network !== filters.network) return false;
  for (const name of CHIPS) {
    const value = filters.chips[name];
    if (!value) continue;
    const values = listParam(value);
    if (values.length && !values.some((v) => test(relay, name, v))) return false;
  }
  return true;
}

/** Requirement flags to show: the ones that are set (`auth`), not the ones explicitly unset (`!auth`). */
export function requirementFlags(relay: Relay): string[] {
  return [...new Set(relay.latest.requires.filter((r) => !r.startsWith('!')))];
}

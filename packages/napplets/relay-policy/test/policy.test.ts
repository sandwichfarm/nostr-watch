import { describe, expect, it } from 'vitest';
import type { Relay } from '../../kit/nip66.ts';
import { flagsOf, policyRows, totals } from '../src/policy.ts';

const relay = (url: string, requires: string[], extra: { software?: string; network?: string; countryCode?: string } = {}): Relay =>
  ({
    url,
    network: extra.network ?? 'clearnet',
    latest: { requires, software: extra.software ?? null, countryCode: extra.countryCode ?? null },
  }) as unknown as Relay;

describe('flagsOf', () => {
  it('reads set flags and ignores !x', () => {
    expect(flagsOf(relay('a', ['auth', '!payment', 'pow']))).toEqual(['auth', 'pow']);
    expect(flagsOf(relay('a', ['!auth', '!payment']))).toEqual([]);
    expect(flagsOf(relay('a', []))).toEqual([]);
  });
});

describe('policyRows', () => {
  const relays = [
    relay('a', ['auth'], { software: 'git+https://github.com/hoytech/strfry.git', countryCode: 'DE' }),
    relay('b', ['!auth'], { software: 'strfry', countryCode: 'DE' }),
    relay('c', ['payment', 'writes'], { software: 'nostream', network: 'tor' }),
    relay('d', [], { network: 'tor' }),
  ];
  it('groups by software with open = no flags', () => {
    const rows = policyRows(relays, 'software');
    expect(rows[0]).toMatchObject({ key: 'strfry', value: 'strfry', relays: 2, counts: { open: 1, auth: 1 } });
    const unknown = rows.find((r) => r.key === '—')!;
    expect(unknown.value).toBeNull();
    expect(rows.find((r) => r.key === 'nostream')!.counts).toMatchObject({ payment: 1, writes: 1, open: 0 });
  });
  it('groups by network and country', () => {
    expect(policyRows(relays, 'network').map((r) => [r.key, r.relays])).toEqual([['clearnet', 2], ['tor', 2]]);
    expect(policyRows(relays, 'country').find((r) => r.key === 'DE')).toMatchObject({ value: 'DE', relays: 2 });
  });
  it('totals', () => {
    expect(totals(policyRows(relays, 'software'))).toMatchObject({ relays: 4, open: 2, auth: 1, payment: 1, writes: 1, pow: 0 });
  });
});

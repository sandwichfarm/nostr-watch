import { describe, expect, it } from 'vitest';
import { foldRelays, type Observation } from '../../kit/nip66.ts';
import { fromParams, matches, requirementFlags } from '../src/filters.ts';

const obs = (over: Partial<Observation>): Observation => ({
  url: 'wss://a.example',
  monitor: 'aa'.repeat(32),
  seen: 100,
  network: 'clearnet',
  rtt: { open: 50, read: 60, write: null },
  nips: ['1', '11', '42'],
  requires: ['!auth', 'payment'],
  software: 'git+https://github.com/hoytech/strfry.git',
  version: '1.0',
  operator: null,
  isp: 'Hetzner Online GmbH',
  as: null,
  countryCode: 'DE',
  country: 'Germany',
  geohash: null,
  languages: [],
  info: null,
  ...over,
});

const [relay] = foldRelays([obs({}), obs({ monitor: 'bb'.repeat(32), seen: 90 })]);
const f = (params: Record<string, string>) => matches(relay, fromParams(params));

describe('fromParams', () => {
  it('keeps advertised chips, drops empty ones, and lifts network out', () => {
    expect(fromParams({ network: 'Tor', software: 'strfry', isp: ' ', nip: '11' })).toEqual({ network: 'tor', chips: { software: 'strfry', nip: '11' } });
  });
});

describe('matches', () => {
  it('matches with no filters', () => expect(f({})).toBe(true));
  it('network', () => {
    expect(f({ network: 'clearnet' })).toBe(true);
    expect(f({ network: 'tor' })).toBe(false);
  });
  it('software by short name or full url, any case', () => {
    expect(f({ software: 'STRFRY' })).toBe(true);
    expect(f({ software: 'git+https://github.com/hoytech/strfry.git' })).toBe(true);
    expect(f({ software: 'khatru' })).toBe(false);
  });
  it('isp', () => {
    expect(f({ isp: 'hetzner online gmbh' })).toBe(true);
    expect(f({ isp: 'Hetzner' })).toBe(false);
  });
  it('country by code or name', () => {
    expect(f({ country: 'de' })).toBe(true);
    expect(f({ country: 'Germany' })).toBe(true);
    expect(f({ country: 'US' })).toBe(false);
  });
  it('nip, with or without the nip- prefix or leading zeros', () => {
    expect(f({ nip: '42' })).toBe(true);
    expect(f({ nip: 'NIP-011' })).toBe(true);
    expect(f({ nip: '50' })).toBe(false);
  });
  it('monitor: any monitor that reports it', () => {
    expect(f({ monitor: 'BB'.repeat(32) })).toBe(true);
    expect(f({ monitor: 'cc'.repeat(32) })).toBe(false);
  });
  it('requires: the literal flag', () => {
    expect(f({ requires: 'payment' })).toBe(true);
    expect(f({ requires: '!auth' })).toBe(true);
    expect(f({ requires: 'auth' })).toBe(false);
  });
  it('a comma list is any-of; params together are all-of', () => {
    expect(f({ software: 'khatru, strfry' })).toBe(true);
    expect(f({ software: 'strfry', country: 'US' })).toBe(false);
  });
});

describe('requirementFlags', () => {
  it('shows set flags only', () => expect(requirementFlags(relay)).toEqual(['payment']));
});

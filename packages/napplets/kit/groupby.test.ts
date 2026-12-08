import { expect, test } from 'vitest';
import { groupRows, narrow, topText, UNKNOWN } from './groupby.ts';
import type { Observation, Relay } from './nip66.ts';

function relay(url: string, o: Partial<Observation>, open: number | null = 100, network = 'clearnet'): Relay {
  const latest = { url, monitor: 'm', seen: 1, network, rtt: { open, read: null, write: null }, nips: [], requires: [], software: null, version: null, operator: null, isp: null, as: null, countryCode: null, country: null, geohash: null, languages: [], info: null, ...o } as Observation;
  return { url, network, observations: [latest], latest, seen: 1, open, read: null, write: null };
}

const relays = [
  relay('wss://a', { software: 'strfry', countryCode: 'US', isp: 'Hetzner' }),
  relay('wss://b', { software: 'strfry', countryCode: 'DE', isp: 'Hetzner' }, null),
  relay('wss://c', { software: 'khatru', countryCode: 'US' }),
  relay('wss://d', {}, 50, 'tor'),
];

test('groups are labelled, largest first, with the largest count for the bars', () => {
  const rows = groupRows(relays, (r) => r.latest.software);
  expect(rows[0]).toMatchObject({ key: 'strfry', count: 2, online: 1, share: 0.5 });
  expect(rows.map((r) => r.key).sort()).toEqual(['khatru', 'strfry', UNKNOWN].sort());
  expect(rows.every((r) => r.max === 2)).toBe(true);
  const named = groupRows(relays, (r) => r.latest.countryCode, (g) => `${g.key}!`);
  expect(named.find((r) => r.key === 'US')?.label).toBe('US!');
  expect(named.find((r) => r.key === UNKNOWN)?.label).toBe(UNKNOWN);
});

test('narrowing by network and by a set param, case as normalised', () => {
  const country = { param: 'country', test: (r: Relay, v: string) => r.latest.countryCode === v };
  expect(narrow(relays, '', [country], {}).length).toBe(4);
  expect(narrow(relays, 'tor', [country], {}).map((r) => r.url)).toEqual(['wss://d']);
  expect(narrow(relays, 'clearnet', [country], { country: 'US' }).map((r) => r.url)).toEqual(['wss://a', 'wss://c']);
});

test('the top value of a group, with its share of the group', () => {
  expect(topText(relays.slice(0, 3), (r) => r.latest.countryCode)).toBe('US (67%)');
  expect(topText([relays[3]], (r) => r.latest.isp)).toBe(UNKNOWN);
});

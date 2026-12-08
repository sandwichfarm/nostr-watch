import { describe, expect, it } from 'vitest';
import type { Delta, Monitor, Observation, Relay } from '../../kit/nip66.ts';
import { asRelayUrl, limitations, pickable, rttPerMonitor, rttSeries } from '../src/vitals.ts';

const obs = (monitor: string, open: number | null, seen: number): Observation => ({
  url: 'wss://r.example', monitor, seen, network: 'clearnet', rtt: { open, read: null, write: null }, nips: [], requires: [],
  software: null, version: null, operator: null, isp: null, as: null, countryCode: null, country: null, geohash: null, languages: [], info: null,
});
const relay = (url: string, observations: Observation[]): Relay => ({ url, network: 'clearnet', observations, latest: observations[0], seen: 0, open: null, read: null, write: null });
const mon = (pubkey: string, geohash: string | null): Monitor => ({ pubkey, seen: 0, frequency: null, checks: [], networks: [], timeouts: {}, geohash, country: null, city: null, client: null });

describe('relay vitals', () => {
  it('reads a typed url', () => {
    expect(asRelayUrl(' relay.example.com ')).toBe('wss://relay.example.com');
    expect(asRelayUrl('wss://Relay.Example/')).toBe('wss://relay.example');
    expect(asRelayUrl('nonsense')).toBeNull();
    expect(asRelayUrl('')).toBeNull();
  });
  it('offers the most-watched relays first', () => {
    const a = relay('wss://a', [obs('m1', 1, 1)]);
    const b = relay('wss://b', [obs('m1', 1, 1), obs('m2', 1, 1)]);
    expect(pickable([a, b]).map((r) => r.url)).toEqual(['wss://b', 'wss://a']);
  });
  it('gives each monitor its rtt and region, slowest first', () => {
    const r = relay('wss://r.example', [obs('eu', 100, 1), obs('na', 300, 1), obs('none', null, 1)]);
    const rows = rttPerMonitor(r, [mon('eu', 'u33d'), mon('na', 'dr5r')]);
    expect(rows.map((x) => [x.monitor, x.region, x.open])).toEqual([['na', 'NA', 300], ['eu', 'EU', 100], ['none', null, null]]);
  });
  it('uses deltas for the series, else observations', () => {
    const d = (seen: number, open: number | null): Delta => ({ url: 'wss://r.example', monitor: 'm', seen, check: null, open, up: open !== null });
    expect(rttSeries('wss://r.example', [d(3, 30), d(1, 10), d(2, null)], null)).toEqual({ values: [10, 30], from: 1, to: 3, source: 'deltas' });
    const r = relay('wss://r.example', [obs('a', 5, 2), obs('b', 7, 1)]);
    expect(rttSeries('wss://r.example', [], r)).toMatchObject({ values: [7, 5], source: 'observations' });
    expect(rttSeries('wss://x', [], null).source).toBe('none');
  });
  it('summarises NIP-11 limitations', () => {
    expect(limitations({ auth_required: true, payment_required: false, max_message_length: 16384 })).toEqual(['auth required', 'max message length 16384']);
  });
});

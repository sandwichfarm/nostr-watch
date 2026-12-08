import { describe, expect, it } from 'vitest';
import type { Monitor, Observation, Relay } from '../../kit/nip66.ts';
import { foldRelays } from '../../kit/nip66.ts';
import { monitorsOn, onNetwork, perMinute, pulse } from '../src/pulse.ts';

const obs = (url: string, monitor: string, over: Partial<Observation> = {}): Observation => ({
  url, monitor, seen: 100, network: 'clearnet', rtt: { open: 100, read: 50, write: null }, nips: [], requires: [],
  software: null, version: null, operator: null, isp: null, as: null, countryCode: null, country: null, geohash: null,
  languages: [], info: null, ...over,
});
const mon = (pubkey: string, over: Partial<Monitor> = {}): Monitor => ({
  pubkey, seen: 1, frequency: 3600, checks: [], networks: [], timeouts: {}, geohash: null, country: null, city: null, client: null, ...over,
});

describe('pulse', () => {
  const relays: Relay[] = foldRelays([
    obs('wss://a', 'm1', { software: 'git+https://github.com/hoytech/strfry.git', isp: 'Cloudflare' }),
    obs('wss://a', 'm2', { rtt: { open: 300, read: 70, write: null } }),
    obs('wss://b', 'm1', { isp: 'Cloudflare', software: 'nostr-rs-relay' }),
    obs('wss://c', 'm1', { rtt: { open: null, read: null, write: null }, isp: 'Hetzner' }),
    obs('ws://x.onion', 'm1', { network: 'tor' }),
  ]);

  it('counts relays, networks, online, NIP-11 and the top host', () => {
    const p = pulse(relays, [mon('m1', { geohash: 'u0' }), mon('m2')]);
    expect(p.relays).toBe(4);
    expect(p.byNetwork).toEqual([['clearnet', 3], ['tor', 1]]);
    expect(p.online).toBe(3);
    expect(p.monitors).toBe(2);
    expect(p.geoMonitors).toBe(1);
    expect(p.nip11).toBe(2);
    expect(p.software).toBe(2);
    expect(p.topHost).toEqual({ key: 'Cloudflare', share: 0.5 });
    expect(p.open).toBe(100);
  });

  it('filters by network', () => {
    expect(onNetwork(relays, 'tor').map((r) => r.url)).toEqual(['ws://x.onion']);
    expect(onNetwork(relays, '')).toHaveLength(4);
    const ms = [mon('a', { networks: ['clearnet', 'tor'] }), mon('b'), mon('c', { networks: ['i2p'] })];
    expect(monitorsOn(ms, 'tor').map((m) => m.pubkey)).toEqual(['a']);
    expect(monitorsOn(ms, 'clearnet').map((m) => m.pubkey)).toEqual(['a', 'b']);
    expect(monitorsOn(ms, '')).toHaveLength(3);
  });

  it('empty input gives zeros, not NaN', () => {
    const p = pulse([], []);
    expect(p).toMatchObject({ relays: 0, online: 0, open: null, topHost: null, software: 0 });
  });
});

describe('perMinute', () => {
  it('buckets by minute, newest last, dropping what is outside the window', () => {
    const now = 60 * 100 + 30;
    expect(perMinute([now, now - 5, now - 60, now - 60 * 3, now - 60 * 10, now + 120], now, 4)).toEqual([1, 0, 1, 2]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Monitor, Observation } from '../../kit/nip66.ts';
import { buildRows, frequency } from '../src/rows.ts';

const monitor = (pubkey: string, over: Partial<Monitor> = {}): Monitor => ({
  pubkey, seen: 1000, frequency: 3600, checks: ['open'], networks: [], timeouts: {}, geohash: null, country: null, city: null, client: null, ...over,
});
const obs = (monitor: string, url: string, seen: number, network = 'clearnet') => ({ monitor, url, seen, network }) as Observation;

describe('buildRows', () => {
  const now = 10_000;
  const monitors = [monitor('a', { geohash: 'u0' }), monitor('b', { networks: ['tor'] }), monitor('c')];
  const observations = [obs('a', 'wss://x', 9000), obs('a', 'wss://x', 8000), obs('a', 'wss://y', 2000), obs('b', 'ws://z.onion', 9500, 'tor')];

  it('counts distinct relays and dates the newest report', () => {
    const [a, b, c] = buildRows(monitors, observations, '', now);
    expect(a).toMatchObject({ relays: 2, lastReport: 9000, seen: 9000, fresh: true, geo: true, networks: ['clearnet'] });
    expect(b).toMatchObject({ relays: 1, fresh: true, networks: ['tor'] });
    expect(c).toMatchObject({ relays: 0, lastReport: null, seen: 1000, fresh: false, geo: false });
  });

  it('is stale past twice the frequency', () => {
    expect(buildRows([monitor('a')], [obs('a', 'wss://x', now - 7201)], '', now)[0].fresh).toBe(false);
    expect(buildRows([monitor('a')], [obs('a', 'wss://x', now - 7200)], '', now)[0].fresh).toBe(true);
  });

  it('narrows to a network', () => {
    const rows = buildRows(monitors, observations, 'tor', now);
    expect(rows.map((r) => r.monitor.pubkey)).toEqual(['b']);
    expect(buildRows(monitors, observations, 'clearnet', now).map((r) => [r.monitor.pubkey, r.relays])).toEqual([['a', 2], ['c', 0]]);
  });
});

describe('frequency', () => {
  it('reads seconds compactly', () => {
    expect(frequency(3600)).toBe('1h');
    expect(frequency(900)).toBe('15m');
    expect(frequency(86400)).toBe('24h');
    expect(frequency(null)).toBe('—');
  });
});

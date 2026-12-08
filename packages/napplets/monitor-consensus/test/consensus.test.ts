import { describe, expect, it } from 'vitest';
import type { Delta, Observation } from '../../kit/nip66.ts';
import { agreement, regionGrid, shared, verdicts } from '../src/consensus.ts';

const obs = (url: string, monitor: string, open: number | null, seen = 100): Observation =>
  ({ url, monitor, seen, network: 'clearnet', rtt: { open, read: null, write: null } }) as Observation;
const delta = (url: string, monitor: string, up: boolean, seen: number): Delta => ({ url, monitor, seen, check: 'open', open: up ? 50 : null, up });

describe('consensus', () => {
  const o = [obs('wss://a', 'm1', 100), obs('wss://a', 'm2', 300), obs('wss://b', 'm1', 80), obs('wss://b', 'm2', 90), obs('wss://c', 'm1', 10)];

  it('keeps relays seen by two or more monitors', () => {
    expect([...shared(verdicts(o)).keys()].sort()).toEqual(['wss://a', 'wss://b']);
  });

  it('a newer delta overrides the observation; unknown pairs are ignored', () => {
    const v = verdicts(o, [delta('wss://b', 'm2', false, 200), delta('wss://b', 'm3', false, 200), delta('wss://a', 'm1', false, 50)]);
    expect(v.get('wss://b')!.get('m2')!.up).toBe(false);
    expect(v.get('wss://b')!.has('m3')).toBe(false);
    expect(v.get('wss://a')!.get('m1')!.up).toBe(true);
    const a = agreement(shared(v));
    expect(a.monitors).toEqual(['m1', 'm2']);
    expect(a.values[0][1]).toBe(50);
    expect(a.disputed[0][1]).toEqual(['wss://b']);
    expect(a.values[0][0]).toBe(100);
  });

  it('grids median open rtt by monitor region and relay region', () => {
    const v = shared(verdicts(o));
    const g = regionGrid(v, new Map([['m1', 'EU'], ['m2', 'NA']]), new Map([['wss://a', 'EU'], ['wss://b', 'EU']]));
    expect(g.rows).toEqual(['NA', 'EU']);
    expect(g.cols).toEqual(['EU']);
    expect(g.values).toEqual([[195], [90]]);
    expect(g.relays[1][0]).toEqual(['wss://a', 'wss://b']);
  });
});

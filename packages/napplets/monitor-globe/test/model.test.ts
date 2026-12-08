import { describe, expect, it } from 'vitest';
import type { Observation } from '../../kit/nip66.ts';
import { pickDefault, placed, reportsBy } from '../src/model.ts';

const o = (monitor: string, url: string, seen: number, geohash: string | null = 'u0'): Observation =>
  ({ monitor, url, seen, geohash }) as Observation;

describe('monitor-globe model', () => {
  it('keeps each monitor\'s latest report per relay, newest first', () => {
    const r = reportsBy([o('a', 'wss://x', 1), o('a', 'wss://x', 5), o('a', 'wss://y', 3), o('b', 'wss://x', 2)]);
    expect(r.get('a')!.map((x) => [x.url, x.seen])).toEqual([['wss://x', 5], ['wss://y', 3]]);
    expect(r.get('b')!.length).toBe(1);
  });
  it('defaults to the monitor with the most reports', () => {
    const r = reportsBy([o('a', 'wss://x', 1), o('b', 'wss://x', 1), o('b', 'wss://y', 1)]);
    expect(pickDefault(['a', 'b', 'c'], r)).toBe('b');
    expect(pickDefault([], r)).toBe('');
  });
  it('fires only reports with a geohash', () => {
    expect(placed([o('a', 'wss://x', 1, null), o('a', 'wss://y', 1)]).map((x) => x.url)).toEqual(['wss://y']);
  });
});

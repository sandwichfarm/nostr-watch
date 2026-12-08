import { describe, expect, it } from 'vitest';
import { duration, lastSeen, latestPerRelay, parsePubkey, place, rttBins } from '../src/logic.ts';

describe('monitor logic', () => {
  it('parses pubkeys', () => {
    expect(parsePubkey('A'.repeat(64))).toBe('a'.repeat(64));
    expect(parsePubkey('npub1xyz')).toBeNull();
    expect(parsePubkey(undefined)).toBeNull();
  });
  it('formats durations', () => {
    expect(duration(14400)).toBe('4h');
    expect(duration(5400)).toBe('1h30m');
    expect(duration(900)).toBe('15m');
    expect(duration(30)).toBe('30s');
    expect(duration(null)).toBe('—');
  });
  it('bins rtt with an open last bin', () => {
    const bins = rttBins([0, 124, 125, 5000, null], 4, 125);
    expect(bins).toEqual([2, 1, 0, 1]);
  });
  it('keeps the newest report per relay', () => {
    const o = (url: string, seen: number) => ({ url, seen }) as never;
    const out = latestPerRelay([o('a', 1), o('b', 5), o('a', 9)]);
    expect(out.map((x: { url: string; seen: number }) => `${x.url}${x.seen}`)).toEqual(['a9', 'b5']);
    expect(lastSeen([])).toBeNull();
    expect(lastSeen([3, 7])).toBe(7);
  });
  it('places a monitor', () => {
    expect(place({ city: 'Seoul', country: 'KR' })).toBe('Seoul KR');
    expect(place({ city: null, country: null })).toBe('');
  });
});

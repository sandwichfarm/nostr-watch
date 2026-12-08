import { describe, expect, it } from 'vitest';
import type { Delta } from '../../kit/nip66.ts';
import { bins, changes, networkOf, rttText } from '../src/churn.ts';

const d = (url: string, seen: number, open: number | null): Delta => ({ url, monitor: 'm', seen, check: null, open, up: open !== null });

describe('relay-churn', () => {
  it('derives the network from the URL', () => {
    expect(networkOf('wss://abc.onion')).toBe('tor');
    expect(networkOf('ws://x.i2p/')).toBe('i2p');
    expect(networkOf('wss://relay.damus.io')).toBe('clearnet');
  });

  it('marks RTT shifts against the previous delta of the same relay, newest first', () => {
    const list = changes([d('wss://a', 3, 300), d('wss://a', 1, 100), d('wss://a', 2, 110), d('wss://b', 2, null)]);
    expect(list.map((c) => c.delta.seen)).toEqual([3, 2, 2, 1]);
    const newest = list[0];
    expect(newest.before).toBe(110);
    expect(newest.shift).toBe(true);
    expect(rttText(newest)).toBe('110→300ms +173%');
    expect(list.find((c) => c.delta.url === 'wss://b')!.shift).toBe(false);
    expect(rttText(list.find((c) => c.delta.url === 'wss://b')!)).toBe('unreachable');
    expect(list.find((c) => c.delta.seen === 2 && c.delta.url === 'wss://a')!.shift).toBe(false);
  });

  it('bins changes per hour and drops what is outside the window', () => {
    const now = 100_000;
    const list = changes([d('wss://a', now - 10, 100), d('wss://b', now - 3700, null), d('wss://c', now - 7 * 3600, 50)]);
    const out = bins(list, 6, now);
    expect(out).toHaveLength(6);
    expect(out[5]).toMatchObject({ hoursAgo: 1, up: 1, down: 0 });
    expect(out[4]).toMatchObject({ up: 0, down: 1 });
    expect(out.reduce((n, b) => n + b.up + b.down, 0)).toBe(2);
  });
});

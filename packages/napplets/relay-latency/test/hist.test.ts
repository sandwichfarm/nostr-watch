import { describe, expect, it } from 'vitest';
import { binRange, bins, binWidth, cdf, histogram, samples } from '../src/hist.ts';
import type { Observation } from '../../kit/nip66.ts';

const obs = (open: number | null, read: number | null = null) => ({ rtt: { open, read, write: null } }) as Observation;

describe('relay-latency histogram', () => {
  it('keeps only positive finite samples of the metric', () => {
    expect(samples([obs(10), obs(null), obs(0), obs(-3), obs(250, 40)], 'open')).toEqual([10, 250]);
    expect(samples([obs(10, 5), obs(20, null)], 'read')).toEqual([5]);
  });

  it('picks round bin widths', () => {
    expect(binWidth(2000)).toBe(100);
    expect(binWidth(1000)).toBe(50);
    expect(binWidth(50)).toBe(10);
  });

  it('bins values and folds the tail into the last bin', () => {
    const values = Array.from({ length: 100 }, (_, i) => i * 10);
    values.push(99_999);
    const b = bins(values);
    const counts = histogram(values, b);
    expect(counts.reduce((a, c) => a + c, 0)).toBe(101);
    expect(counts.at(-1)).toBeGreaterThanOrEqual(1);
    expect(binRange(b, b.edges.length - 1)[1]).toBeNull();
    expect(binRange(b, 0)).toEqual([0, b.width]);
  });

  it('cdf rises to 1', () => {
    expect(cdf([1, 1, 2])).toEqual([0.25, 0.5, 1]);
    expect(cdf([0, 0])).toEqual([0, 0]);
  });
});

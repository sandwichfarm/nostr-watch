import { describe, expect, it } from 'vitest';
import { EDGE, placeTip } from '../src/tooltip.ts';

const tip = { width: 120, height: 40 };
const frame = { width: 600, height: 400 };
const inside = (p: { left: number; top: number }, t = tip, f = frame) => {
  expect(p.left).toBeGreaterThanOrEqual(EDGE);
  expect(p.top).toBeGreaterThanOrEqual(EDGE);
  expect(p.left + t.width).toBeLessThanOrEqual(f.width - EDGE);
  expect(p.top + t.height).toBeLessThanOrEqual(f.height - EDGE);
};

describe('tooltip placement', () => {
  it('goes above a marker, centred on it', () => {
    const p = placeTip({ x: 300, y: 200 }, tip, frame);
    expect(p).toEqual({ left: 240, top: 148, place: 'above' });
  });
  it('stays inside at all four edges', () => {
    const top = placeTip({ x: 300, y: 5 }, tip, frame);
    expect(top.place).toBe('below');
    inside(top);
    inside(placeTip({ x: 300, y: 398 }, tip, frame));
    const left = placeTip({ x: 2, y: 200 }, tip, frame);
    expect(left.left).toBe(EDGE);
    inside(left);
    const right = placeTip({ x: 598, y: 200 }, tip, frame);
    inside(right);
    for (const [x, y] of [[0, 0], [600, 0], [0, 400], [600, 400]]) inside(placeTip({ x, y }, tip, frame));
  });
  it('goes beside the marker in a frame too short for above or below', () => {
    const short = { width: 600, height: 60 };
    const p = placeTip({ x: 100, y: 30 }, tip, short);
    expect(p.place).toBe('right');
    inside(p, tip, short);
    expect(placeTip({ x: 500, y: 30 }, tip, short).place).toBe('left');
  });
  it('starts at the top left of a frame smaller than itself', () => {
    const tiny = { width: 80, height: 30 };
    const p = placeTip({ x: 40, y: 15 }, tip, tiny);
    expect([p.left, p.top]).toEqual([EDGE, EDGE]);
  });
});

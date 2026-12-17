import { describe, expect, it } from 'vitest';
import type { Observation } from '../../kit/nip66.ts';
import { LAT_BOTTOM, LAT_TOP, latestBy, pingDuration, project, viewport } from '../src/model.ts';

const o = (monitor: string, url: string, seen: number): Observation => ({ monitor, url, seen }) as Observation;

describe('monitor-map viewport', () => {
  const ratio = 360 / (LAT_TOP - LAT_BOTTOM);
  it('letterboxes a wide stage, keeping the map ratio', () => {
    const v = viewport(2000, 400);
    expect(v.mh).toBe(400);
    expect(v.mw).toBeCloseTo(400 * ratio);
    expect(v.x0).toBeCloseTo((2000 - v.mw) / 2);
    expect(v.y0).toBe(0);
  });
  it('letterboxes a tall stage', () => {
    const v = viewport(400, 2000);
    expect(v.mw).toBe(400);
    expect(v.mh).toBeCloseTo(400 / ratio);
    expect(v.x0).toBe(0);
  });
});

describe('monitor-map projection', () => {
  const v = viewport(720, 720 / (360 / (LAT_TOP - LAT_BOTTOM)));
  it('maps the corners and the centre', () => {
    expect(project(v, [-180, LAT_TOP])).toEqual([0, 0]);
    const [x, y] = project(v, [180, LAT_BOTTOM]);
    expect(x).toBeCloseTo(720);
    expect(y).toBeCloseTo(v.mh);
    expect(project(v, [0, LAT_TOP])[0]).toBeCloseTo(360);
  });
  it('clamps latitudes outside the shown band', () => {
    expect(project(v, [0, 89])[1]).toBe(project(v, [0, LAT_TOP])[1]);
    expect(project(v, [0, -89])[1]).toBeCloseTo(project(v, [0, LAT_BOTTOM])[1]);
  });
});

describe('monitor-map reports', () => {
  it("keeps each monitor's latest report per relay, newest first", () => {
    const r = latestBy([o('a', 'wss://x', 1), o('a', 'wss://x', 5), o('a', 'wss://y', 3), o('b', 'wss://x', 2)]);
    expect(r.get('a')!.map((x) => [x.url, x.seen])).toEqual([['wss://x', 5], ['wss://y', 3]]);
    expect(r.get('b')!.length).toBe(1);
  });
  it('is empty for no observations', () => {
    expect(latestBy([]).size).toBe(0);
  });
});

describe('monitor-map ping length', () => {
  const report = (open: number | null | undefined) => ({ rtt: open === undefined ? undefined : { open, read: null, write: null } }) as Pick<Observation, 'rtt'>;
  it('is the open RTT clamped to 260–1400 ms', () => {
    expect(pingDuration(report(500))).toBe(500);
    expect(pingDuration(report(20))).toBe(260);
    expect(pingDuration(report(9000))).toBe(1400);
  });
  it('falls back to 700 ms without a usable RTT', () => {
    expect(pingDuration(report(null))).toBe(700);
    expect(pingDuration(report(0))).toBe(700);
    expect(pingDuration(report(undefined))).toBe(700);
  });
});

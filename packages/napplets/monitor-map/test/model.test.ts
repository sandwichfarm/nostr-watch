import { describe, expect, it } from 'vitest';
import type { Observation } from '../../kit/nip66.ts';
import { LAT_BOTTOM, LAT_TOP, latestBy, liveness, pingDuration, project, relayPoints, viewport, WORLD, fitExtent, sameRelay, hostMonitors, hostPlaces } from '../src/model.ts';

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
    // unclamped, a latitude past the view falls outside it (the canvas clips it) instead of on its edge
    expect(project(v, [0, 89], false)[1]).toBeLessThan(project(v, [0, LAT_TOP])[1]);
    expect(project(v, [0, -89], false)[1]).toBeGreaterThan(project(v, [0, LAT_BOTTOM])[1]);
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

describe('monitor-map world extent (the relays layer)', () => {
  const v = viewport(720, 360, WORLD);
  it('is 2:1 and maps the poles to the edges', () => {
    expect([v.mw, v.mh]).toEqual([720, 360]);
    expect(project(v, [-180, 90])).toEqual([0, 0]);
    expect(project(v, [180, -90])).toEqual([720, 360]);
    expect(project(v, [0, 0])).toEqual([360, 180]);
  });
});

describe('monitor-map relay points', () => {
  const g = (monitor: string, url: string, seen: number, geohash: string | null) => ({ ...o(monitor, url, seen), geohash }) as Observation;
  it('keeps each placed relay once, at its newest report, with its liveness', () => {
    const now = 100_000;
    const points = relayPoints([g('m1', 'wss://b/', now - 60, 'u0'), g('m2', 'wss://b/', now - 50_000, 'dr'), g('m1', 'wss://a/', now - 30_000, 'gc'), g('m1', 'wss://c/', now, null)], now);
    expect(points).toEqual([
      { url: 'wss://a/', geohash: 'gc', state: 'stale' },
      { url: 'wss://b/', geohash: 'u0', state: 'online' },
    ]);
  });
  it('online within 2 h, stale within 24 h, else offline', () => {
    expect(liveness(0, 7200)).toBe('online');
    expect(liveness(0, 7201)).toBe('stale');
    expect(liveness(0, 86_400)).toBe('stale');
    expect(liveness(0, 86_401)).toBe('offline');
  });
});

describe('fitted relay map', () => {
  it('boxes the points 2:1, padded, at least 60° wide, inside the world', () => {
    const e = fitExtent([[-74, 40.7], [-74.2, 40.7]]);
    expect(e.right! - e.left!).toBe(60);
    expect(e.top - e.bottom).toBe(30);
    expect(e.left).toBeLessThan(-74.2);
    expect(e.right).toBeGreaterThan(-74);
    const wide = fitExtent([[-170, 60], [170, -50]]);
    expect(wide.left).toBe(-180);
    expect(wide.right).toBe(180);
    expect(fitExtent([])).toEqual(WORLD);
  });
  it('projects the fitted box onto the stage', () => {
    const v = viewport(400, 200, { left: -100, right: -40, top: 55, bottom: 25 });
    expect(project(v, [-100, 55])).toEqual([0, 0]);
    expect(project(v, [-40, 25])).toEqual([400, 200]);
  });
  it('matches relay urls however a report spells them', () => {
    expect(sameRelay('wss://A.example/', 'wss://a.example')).toBe(true);
    const pk = 'a'.repeat(64);
    expect(hostMonitors(`${pk.toUpperCase()}, ${pk},nope`)).toEqual([pk]);
    expect(hostMonitors(undefined)).toEqual([]);
    expect(sameRelay('wss://a.example/', 'wss://b.example/')).toBe(false);
  });
});

describe('hostPlaces', () => {
  const pk = 'a'.repeat(64);
  it('reads relays and monitors a host places, and drops anything else', () => {
    const got = hostPlaces(`52.37,4.9,o,wss://a.test/  -33.9,18.42,x,wss://b.test/ 1,2,s,wss://a.test/ -26.2,28.05,m,${pk} 91,0,o,wss://c.test/ 1,2,q,wss://d.test/ 1,2,o,https://e.test/ 1,2,m,nothex junk`);
    expect(got.relays).toEqual([
      { url: 'wss://a.test/', state: 'online', at: [4.9, 52.37] },
      { url: 'wss://b.test/', state: 'offline', at: [18.42, -33.9] },
    ]);
    expect([...got.monitors]).toEqual([[pk, [28.05, -26.2]]]);
    expect(hostPlaces(7)).toEqual({ relays: [], monitors: new Map() });
    expect(hostPlaces('x'.repeat(400_001)).relays).toEqual([]);
  });
});

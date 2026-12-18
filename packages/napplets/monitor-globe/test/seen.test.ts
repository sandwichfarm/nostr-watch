import { describe, expect, it } from 'vitest';
import type { Report } from '../../kit/data.ts';
import type { Observation } from '../../kit/nip66.ts';
import { reportsBy } from '../src/model.ts';
import { scheduleOf, Session } from '../src/seen.ts';

const START = 1_000_000;
const report = (url: string, seen: number, monitor = 'm1'): Report => ({ kind: 30166, observation: { url, monitor, seen, geohash: 'u0' } as Observation });

describe('seen live', () => {
  it('rings a relay only after a 30166 arrives in the session', () => {
    const session = new Session(START);
    // the history loaded at the start is never heard: no ring
    const history = [report('wss://a.example', START - 60).observation!];
    reportsBy(history);
    expect(session.seen('wss://a.example')).toBe(false);
    expect(session.hear(report('wss://A.example/', START + 5))).toEqual({ relay: 'wss://a.example', monitor: 'm1' });
    expect(session.seen('wss://a.example')).toBe(true);
    expect(session.seen('wss://a.example/')).toBe(true);
    expect(session.active('m1')).toBe(true);
    // the second report is not news
    expect(session.hear(report('wss://a.example', START + 9))).toEqual({});
  });
  it('ignores a late echo of history from the feed', () => {
    const session = new Session(START);
    expect(session.hear(report('wss://old.example', START - 3600))).toEqual({});
    expect(session.seen('wss://old.example')).toBe(false);
  });
  it('counts a 1066 toward the monitor being active, not toward the relay', () => {
    const session = new Session(START);
    session.hear({ kind: 1066, delta: { url: 'wss://b.example', monitor: 'm2', seen: START + 1, check: null, open: null, up: true } });
    expect(session.active('m2')).toBe(true);
    expect(session.seen('wss://b.example')).toBe(false);
  });
});

describe('monitor schedule', () => {
  it('buckets by announced frequency', () => {
    expect([60, 900, 901, 3600, 7200, null, 0].map((frequency) => scheduleOf({ frequency }))).toEqual(['frequent', 'frequent', 'hourly', 'hourly', 'slow', 'unknown', 'unknown']);
  });
});

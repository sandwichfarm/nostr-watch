import { npubEncode, nprofileEncode } from 'nostr-tools/nip19';
import { describe, expect, it } from 'vitest';
import { cleanSelection, cycleOrder, enter, interleave, nextOf, press, replace, shown, slots, type Selection } from '../src/model.ts';
import { commandOf, pubkeyOf } from '../src/intent.ts';
import { askOf, fitView, reportsFor } from '../src/layers.ts';
import { PARAMS } from '../src/params.ts';

const [A, B, C] = ['a', 'b', 'c'].map((c) => c.repeat(64));

describe('the selection', () => {
  it('in many mode adds and removes, and never ends up empty', () => {
    let s: Selection = enter({ monitor: A, monitors: [] }, 'many');
    expect(shown(s, 'many')).toEqual([A]);
    expect(press(s, 'many', A)).toBe(s);
    s = press(s, 'many', B);
    expect(shown(s, 'many')).toEqual([A, B]);
    s = press(s, 'many', B);
    expect(s).toEqual({ monitor: A, monitors: [A] });
    expect(replace(s, 'many', [])).toBe(s);
  });
  it('in the other modes is one monitor, and keeps the set for many mode', () => {
    const s = press({ monitor: A, monitors: [A, B] }, 'one', C);
    expect(shown(s, 'one')).toEqual([C]);
    expect(shown(s, 'cycle')).toEqual([C]);
    expect(shown(enter(s, 'many'), 'many')).toEqual([A, B, C]);
  });
  it('reads whatever was stored', () => {
    expect(cleanSelection(null)).toEqual({ monitor: '', monitors: [] });
    expect(cleanSelection({ monitor: 7, monitors: [A, 'x', A, null] })).toEqual({ monitor: '', monitors: [A] });
  });
  it('cycles eastward and round again', () => {
    const order = cycleOrder(new Map([[A, [100, 0]], [B, [-100, 0]], [C, [0, 0]]]));
    expect(order).toEqual([B, C, A]);
    expect([nextOf(order, B), nextOf(order, A), nextOf(order, 'gone'), nextOf([], A)]).toEqual([C, B, B, '']);
  });
  it('keeps each monitor\'s colour when another goes', () => {
    const first = slots(new Map(), [A, B, C]);
    const then = slots(first, [B, C]);
    expect([...then]).toEqual([[B, 1], [C, 2]]);
    expect(slots(then, [B, C, A]).get(A)).toBe(0);
  });
  it('takes reports in turns', () => {
    expect(interleave([[1, 2, 3], [10], []])).toEqual([1, 10, 2, 3]);
  });
});

describe('the open intent', () => {
  const command = (params: Record<string, string>, mode: 'one' | 'many' | 'cycle' = 'one') => commandOf(params, PARAMS, mode);
  it('reads hex, npub and nprofile, with or without nostr:', () => {
    for (const key of [A, A.toUpperCase(), npubEncode(A), `nostr:${npubEncode(A)}`, nprofileEncode({ pubkey: A, relays: [] })]) expect(pubkeyOf(key)).toBe(A);
    for (const bad of ['', 'npub1nope', 'a'.repeat(63), `note1${'q'.repeat(58)}`]) expect(pubkeyOf(bad)).toBeNull();
  });
  it('shows several monitors in many mode, one where it is, and stops a cycle for it', () => {
    expect(command({ monitors: `${A},${B}` })).toMatchObject({ monitors: [A, B], settings: { mode: 'many', layer: 'monitor' } });
    expect(command({ monitor: A, monitors: `${B},${A}` }).monitors).toEqual([A, B]);
    expect(command({ monitor: A }, 'many').settings.mode).toBeUndefined();
    expect(command({ monitor: A }, 'cycle').settings.mode).toBe('one');
    expect(command({ monitor: A, mode: 'cycle' }, 'cycle').settings.mode).toBe('cycle');
  });
  it('reads settings, clamps numbers, and names what it can\'t read', () => {
    expect(command({ projection: 'MAP', zoom: '99', cycle: '7' }).settings).toEqual({ projection: 'flat', zoom: 6, cycle: 7 });
    const bad = command({ mode: 'sideways', zoom: 'big', monitor: 'bob', relay: 'http://x' });
    expect(bad.settings).toEqual({});
    expect(bad.ignored).toEqual(['mode=sideways', 'zoom=big', 'monitor=bob', 'relay=http://x']);
  });
  it('asks for nothing when nothing is asked', () => {
    expect(command({})).toEqual({ monitor: null, monitors: [], settings: {}, ignored: [] });
  });
});

describe('layers', () => {
  const ask = (o: object) => askOf({ layer: 'monitor', relay: '', monitors: '', places: '', ...o } as never);
  it('fall back to reports when they lack what they show', () => {
    expect(ask({ layer: 'relay' }).layer).toBe('monitor');
    expect(ask({ layer: 'relay', relay: 'wss://x.example' }).layer).toBe('relay');
    expect(ask({ layer: 'reach' }).layer).toBe('monitor');
    expect(ask({ layer: 'reach', monitors: A }).layer).toBe('reach');
  });
  it('read only the reports they need', () => {
    expect(reportsFor(ask({ layer: 'relays' }))).toBe('all');
    expect(reportsFor(ask({ layer: 'reach', monitors: A }))).toEqual([A]);
    expect(reportsFor(ask({ layer: 'reach', monitors: A, places: '1,2,o,wss://x.example' }))).toEqual([]);
  });
  it('fit the view to their places', () => {
    expect(fitView([])).toBeNull();
    expect(fitView([[0, 0]])).toEqual({ lon: 0, lat: 0, zoom: 6 });
  });
});

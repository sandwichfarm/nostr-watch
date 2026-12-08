import { describe, expect, it } from 'vitest';
import { choose, cleanIncoming, effective, onIncoming, toggle } from '../src/selection.ts';

const k = (c: string) => c.repeat(64);
const geo = [k('a'), k('b'), k('c'), k('d')];

describe('selection', () => {
  it('defaults to every geo monitor', () => {
    expect(effective({ picked: false, monitors: [] }, geo)).toEqual(geo);
  });
  it('drops picked monitors that no longer have geo', () => {
    expect(effective({ picked: true, monitors: [k('a'), k('e')] }, geo)).toEqual([k('a')]);
  });
  it('cleans an incoming list', () => {
    expect(cleanIncoming([k('A'), k('a'), 'nope', k('e'), k('b')], geo)).toEqual([k('a'), k('b')]);
  });
  it('applies an incoming list when nothing is picked', () => {
    expect(onIncoming({ picked: false, monitors: [] }, [k('b')])).toEqual({ prompt: false, next: { picked: true, monitors: [k('b')] } });
  });
  it('asks when something is picked', () => {
    expect(onIncoming({ picked: true, monitors: [k('a')] }, [k('b')]).prompt).toBe(true);
  });
  it('replaces, adds or ignores', () => {
    const s = { picked: true, monitors: [k('a'), k('b')] };
    expect(choose(s, [k('b'), k('c')], 'replace').monitors).toEqual([k('b'), k('c')]);
    expect(choose(s, [k('b'), k('c')], 'add').monitors).toEqual([k('a'), k('b'), k('c')]);
    expect(choose(s, [k('c')], 'ignore')).toBe(s);
  });
  it('turns "all" into an explicit list on the first toggle', () => {
    expect(toggle({ picked: false, monitors: [] }, geo, k('b'), false)).toEqual({ picked: true, monitors: [k('a'), k('c'), k('d')] });
  });
});

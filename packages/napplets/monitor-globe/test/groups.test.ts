import { describe, expect, it } from 'vitest';
import { baseCell, groupMarks, groupOf, levelOf, MAX_LEVEL, splitLevel, ungrouped, zoomOfLevel, type Mark } from '../src/groups.ts';

const relay = (id: string, lon: number, lat: number): Mark => ({ id, at: [lon, lat], kind: 'relay' });
const base = 8; // degrees per level-0 cell

describe('grouping by zoom level', () => {
  it('has whole levels from the least zoom to the most', () => {
    expect([0.5, 1, 2, 4, 6].map(levelOf)).toEqual([0, 1, 2, 3, MAX_LEVEL]);
    expect(zoomOfLevel(levelOf(2))).toBe(2);
    // a cell is GROUP_PX on screen at the least zoom
    expect(baseCell(10, 1)).toBeCloseTo(26 / 5);
  });
  it('merges near markers and splits them as the zoom goes up', () => {
    const marks = [relay('a', 1, 1), relay('b', 3, 1), relay('c', 40, 1)];
    const far = groupMarks(marks, 0, base);
    expect(far.map((g) => g.members.length).sort()).toEqual([1, 2]);
    const pair = far.find((g) => g.members.length === 2)!;
    expect(pair.splittable).toBe(true);
    expect(pair.at).toEqual([2, 1]);
    const level = splitLevel(pair.members, 0, base)!;
    expect(groupMarks(marks, level, base).every((g) => g.members.length === 1)).toBe(true);
    expect(groupOf(far, 'b')).toBe(pair);
  });
  it('never splits markers at one place: they list', () => {
    const marks = [relay('a', 5, 5), relay('b', 5, 5), relay('c', 5, 5)];
    for (let level = 0; level <= MAX_LEVEL; level++) {
      const groups = groupMarks(marks, level, base);
      expect(groups).toHaveLength(1);
      expect(groups[0].splittable).toBe(false);
    }
    expect(splitLevel(marks, 0, base)).toBeNull();
  });
  it('keeps relays and monitors apart, and a lone marker its own id', () => {
    const groups = groupMarks([relay('wss://a', 1, 1), { id: 'pk', at: [1, 1], kind: 'monitor' }], 0, base);
    expect(groups.map((g) => g.id)).toEqual(['wss://a', 'pk']);
  });
  it('leaves the reports layer\'s beacons on their own', () => {
    expect(ungrouped([relay('a', 1, 1), relay('b', 1, 1)]).map((g) => g.members.length)).toEqual([1, 1]);
  });
});

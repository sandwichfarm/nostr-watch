import { expect, test } from 'vitest';
import { activeOf, isActive, newestBy, referenceTime, windowOf } from './activity.ts';

const NOW = 1_000_000;
const m = (pubkey: string, seen: number, frequency: number | null) => ({ pubkey, seen, frequency });

test('the window is twice the announced frequency, an hour when none', () => {
  expect(windowOf({ frequency: 900 })).toBe(1800);
  expect(windowOf({ frequency: null })).toBe(7200);
  expect(windowOf({ frequency: 0 })).toBe(7200);
});

test('active within twice its frequency, inclusive', () => {
  expect(isActive({ frequency: 3600 }, NOW - 7200, NOW)).toBe(true);
  expect(isActive({ frequency: 3600 }, NOW - 7201, NOW)).toBe(false);
  expect(isActive({ frequency: 3600 }, NOW - 5000, NOW)).toBe(true);
  expect(isActive({ frequency: 3600 }, null, NOW)).toBe(false);
});

test('the newest event of any kind counts: announcement, reports, deltas', () => {
  const monitors = [m('a', NOW - 100, 3600), m('b', NOW - 90_000, 3600), m('c', NOW - 90_000, 3600), m('d', NOW - 90_000, null)];
  const seen = [
    { monitor: 'b', seen: NOW - 600 },
    { monitor: 'c', seen: NOW - 8000 },
    { monitor: 'x', seen: NOW },
  ];
  expect(newestBy(monitors, seen).get('b')).toBe(NOW - 600);
  expect(newestBy(monitors, seen).has('x')).toBe(false);
  expect([...activeOf(monitors, seen, NOW)].sort()).toEqual(['a', 'b']);
});

test('activity is judged now while anything is live, else as of the newest event (a snapshot)', () => {
  const live = [m('a', NOW - 600, 3600), m('b', NOW - 50_000, 3600)];
  expect(referenceTime(live, [], NOW)).toBe(NOW);
  const snapshot = [m('a', NOW - 25_000, 3600), m('b', NOW - 50_000, 3600)];
  expect(referenceTime(snapshot, [{ monitor: 'b', seen: NOW - 20_000 }], NOW)).toBe(NOW - 20_000);
  expect(activeOf(snapshot, [{ monitor: 'b', seen: NOW - 20_000 }], NOW - 20_000)).toEqual(new Set(['a', 'b']));
  expect(referenceTime([], [], NOW)).toBe(NOW);
});

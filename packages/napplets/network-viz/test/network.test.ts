import { expect, test } from 'vitest';
import type { NostrEvent } from 'nostr-tools/pure';
import { Network } from '../src/network.ts';
import { Playback } from '../src/playback.ts';
import { defaults, sanitize } from '../src/settings.ts';

const now = 100000;
const monitor = 'a'.repeat(64);
const operator = 'b'.repeat(64);
function report(offset: number, url = 'wss://sample.test', version = '1.0', pubkey = monitor): NostrEvent {
  return {
    id: '0'.repeat(64), sig: '', kind: 30166, pubkey, created_at: now + offset,
    tags: [['d', url], ['rtt-open', '241'], ['g', 'u33db'], ['l', 'DE', 'countryCode']],
    content: JSON.stringify({ pubkey: operator, software: 'https://github.com/hoytech/strfry', version }),
  };
}

test('replays old checks without treating them as new and resolves monitor coordinates by author', () => {
  const older = report(-301);
  const event = { ...report(0), kind: 10166, tags: [['g', '9q8yy']] };
  const n = new Network([event, older, report(-302)], now, 5);
  expect(n.overview()).toMatchObject({ relays: 1, checks: 1, monitors: 1, median: 241 });
  expect(n.programme.director.count('checks')).toBe(0);
  const p = new Playback(n, defaults, () => {});
  p.tick(30);
  expect(p.kind).toBe('overview');
  p.go('sweep');
  expect(p.panel?.replay).toBe(true);
  expect(p.chosen?.geo?.[0]).toBeCloseTo(52.5, 0);
  expect(p.frame().monitor?.geo?.[1]).toBeCloseTo(-122.4, 0);
});

test('operator checks retain each monitor RTT, and unknown or private endpoints stay off the ground', () => {
  const second = report(-10, undefined, '1.0', 'c'.repeat(64));
  second.tags[1][1] = '515';
  const n = new Network([report(-12), second, report(-2, 'ws://unlocated.onion')], now, 5);
  const p = new Playback(n, defaults, () => {});
  p.tick(defaults.settleSeconds);
  expect(p.kind).toBe('checks');
  expect(p.panel?.key).toBe(operator);
  expect(p.panel?.rows[0].monitors.map(m => m.ms)).toEqual([241, 515]);
  expect(p.panel?.rows[0].ms).toBe(378);
  expect(p.panel?.rows[1].geo).toBeNull();
  p.go('sweep');
  expect(p.director.count('checks')).toBe(0);
  expect(p.groups.length).toBe(2);
  const first = p.panel?.key;
  p.page(1);
  expect(p.panel?.key).not.toBe(first);
  p.go('overview');
  expect(p.director.count('sweep')).toBe(0);
  expect(p.playing).toBe(false);
});

test('distinguishes cold-start versions, launches, changes and never-seen software', () => {
  const n = new Network([report(-1), report(-5, 'wss://old.test', '0.8')], now, 5);
  const d = n.programme.director;
  n.push(report(1, 'wss://new.test'));
  expect(d.count('version')).toBe(0);
  n.push({ ...report(2), kind: 1066, tags: [['r', 'ws://unknown.i2p'], ['O', 'init']] });
  n.push({ ...report(3), kind: 1066, tags: [['r', 'wss://sample.test'], ['C', 'version', '1.0', '1.1']] });
  expect(d.count('init')).toBe(1);
  expect(d.count('update')).toBe(1);
  expect(d.count('version')).toBe(1);
  const p = new Playback(n, defaults, () => {});
  p.go('init');
  expect(p.chosen?.network).toBe('i2p');
  p.go('update');
  expect(p.chosen?.event.changes?.[0]).toMatchObject({ field: 'version', from: '1.0', to: '1.1' });
  p.go('version');
  expect(p.panel?.version).toBe('1.1');
  n.push(report(4, 'wss://other.test', '1.1'));
  expect(d.count('version')).toBe(0);
});

test('visits entire groups before the scheduled overview and then resumes', () => {
  const n = new Network([report(-1), report(-2, 'wss://two.test')], now, 5);
  const p = new Playback(n, { ...defaults, overviewInterval: 5, overviewMinimum: 4 }, () => {});
  p.go('checks');
  p.tick(5);
  expect(p.chosen?.url).toContain('sample.test');
  p.tick(5);
  expect(p.kind).toBe('overview');
  p.tick(3);
  expect(p.kind).toBe('overview');
  p.tick(1);
  expect(p.kind).toBe('sweep');
});

test('bounds preferences and rejects malformed author filters and unsafe source settings', () => {
  expect(sanitize({ monitors: [monitor, monitor.toUpperCase()], sceneMultiplier: 45, volume: -10 }))
    .toEqual({ monitors: [monitor], sceneMultiplier: 3, volume: 0 });
  for (const indexer of ['https://localhost', 'ws://insecure', 'wss://user@host', 'wss://host?q=token'])
    expect(sanitize({ indexer, traces: 'off', monitors: ['bad'] })).toEqual({});
});

test('sparse changes keep old locations and software beyond the renderer’s default history', () => {
  const checks = Array.from({ length: 4097 }, (_, i) => report(-1, 'wss://r' + i + '.test'));
  const n = new Network(checks, now, 5);
  const event = n.push({ ...report(2), kind: 1066, tags: [['r', 'wss://r0.test'], ['C', 'version', '1.0', '1.1']] });
  expect(event?.relay.geo).not.toBeNull();
  expect(event?.relay.family).toMatch(/strfry/i);
  expect(n.programme.director.count('version')).toBe(1);
});

import { expect, test } from 'vitest';
import { httpsPicture, newer, parseProfile, profileFromCommon, readCache } from './profiles.ts';

const PK = '8bdd1aff3a5c90e1b7f4d2c6a9e8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0';
const event = (content: string, created_at = 100, extra: Record<string, unknown> = {}) => ({ kind: 0, pubkey: PK, created_at, content, ...extra });

test('a kind 0 is read as untrusted text', () => {
  expect(parseProfile(event(JSON.stringify({ name: 'argus', display_name: 'Argus', picture: 'https://x.example/a.png' })))).toEqual({ pubkey: PK, at: 100, name: 'Argus', picture: 'https://x.example/a.png' });
  expect(parseProfile(event(JSON.stringify({ name: '  monitorlizard‮ ' })))?.name).toBe('monitorlizard');
  expect([...(parseProfile(event(JSON.stringify({ name: 'x'.repeat(200) })))?.name ?? '')]).toHaveLength(64);
  expect(parseProfile(event(JSON.stringify({ name: '<img src=x onerror=alert(1)>' })))?.name).toBe('<img src=x onerror=alert(1)>');
  expect(parseProfile(event('not json'))).toBeNull();
  expect(parseProfile(event('[1,2]'))).toBeNull();
  expect(parseProfile(event('{}'))).toEqual({ pubkey: PK, at: 100, name: null, picture: null });
  expect(parseProfile({ ...event('{}'), kind: 1 })).toBeNull();
  expect(parseProfile({ ...event('{}'), pubkey: 'nope' })).toBeNull();
});

test('only https pictures', () => {
  expect(httpsPicture('https://a.example/p.webp')).toBe('https://a.example/p.webp');
  for (const bad of ['http://a.example/p.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', 'https://user:pw@a.example/p.png', '', 'nope', 42, null, `https://a.example/${'x'.repeat(3000)}`]) expect(httpsPicture(bad)).toBeNull();
});

test('the newest event per pubkey wins', () => {
  const old = parseProfile(event(JSON.stringify({ name: 'old' }), 100))!;
  const fresh = parseProfile(event(JSON.stringify({ name: 'new' }), 200))!;
  expect(newer(undefined, old)).toBe(old);
  expect(newer(old, fresh)).toBe(fresh);
  expect(newer(fresh, old)).toBe(fresh);
  expect(newer(old, { ...old, name: 'tie' })).toBe(old);
});

test('the cache is re-checked on load', () => {
  expect(readCache({ [PK]: [5, 'Argus', 'https://a.example/p.png'], bad: [1, 'x', ''], ['0'.repeat(64)]: ['x'], ['1'.repeat(64)]: [3, '', 'http://no'] })).toEqual([
    { pubkey: PK, at: 5, name: 'Argus', picture: 'https://a.example/p.png' },
    { pubkey: '1'.repeat(64), at: 3, name: null, picture: null },
  ]);
  expect(readCache(null)).toEqual([]);
  expect(readCache([1])).toEqual([]);
});

test('a NAP-COMMON getProfile result: the raw kind 0 first, else the profile data dated 0', () => {
  const raw = event(JSON.stringify({ display_name: 'Argus', picture: 'https://x.example/a.png' }), 300);
  expect(profileFromCommon(PK, { ok: true, pubkey: PK, profile: { name: 'other' }, result: { event: raw } })).toEqual({ pubkey: PK, at: 300, name: 'Argus', picture: 'https://x.example/a.png' });
  expect(profileFromCommon(PK, { ok: true, pubkey: PK, profile: { displayName: 'Argus', picture: 'http://x.example/a.png' } })).toEqual({ pubkey: PK, at: 0, name: 'Argus', picture: null });
  // a kind 0 of someone else is not this pubkey's profile
  expect(profileFromCommon(PK, { ok: true, pubkey: PK, profile: null, result: { event: { ...raw, pubkey: 'a'.repeat(64) } } })).toBeNull();
  expect(profileFromCommon(PK, { ok: true, pubkey: PK, profile: null })).toBeNull();
  expect(profileFromCommon(PK, { ok: true, pubkey: PK, profile: {} })).toBeNull();
  expect(profileFromCommon(PK, { ok: false, pubkey: PK, error: 'no' })).toBeNull();
  expect(profileFromCommon(PK, null)).toBeNull();
  // any indexer kind 0 replaces a dated-0 fallback
  expect(newer(profileFromCommon(PK, { ok: true, pubkey: PK, profile: { name: 'a' } })!, { pubkey: PK, at: 1, name: 'b', picture: null }).name).toBe('b');
});

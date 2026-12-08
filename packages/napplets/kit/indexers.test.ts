import { expect, test } from 'vitest';
import { cleanIndexers, DEFAULT_INDEXERS, INDEXERS_MAX, INDEXERS_PROPERTY, normalizeIndexer } from './indexers.ts';

test('only wss:// relay URLs, normalised', () => {
  expect(normalizeIndexer(' wss://Purplepag.es/ ')).toBe('wss://purplepag.es');
  expect(normalizeIndexer('wss://relay.example/inbox/')).toBe('wss://relay.example/inbox');
  expect(normalizeIndexer('wss://relay.example:4848')).toBe('wss://relay.example:4848');
  for (const bad of ['ws://relay.example', 'https://relay.example', 'relay.example', 'wss://', 'wss://u:p@relay.example', 'wss://relay.example/?x=1', 'wss://relay.example/#a', 'wss://bad host', 'javascript:alert(1)', 42, null, `wss://${'a'.repeat(300)}.example`]) {
    expect(normalizeIndexer(bad), String(bad)).toBeNull();
  }
});

test('a list keeps valid entries once, in order, up to the cap', () => {
  expect(cleanIndexers(['wss://a.example', 'http://b.example', 'wss://A.example/', 'wss://c.example'])).toEqual(['wss://a.example', 'wss://c.example']);
  expect(cleanIndexers(Array.from({ length: 20 }, (_, i) => `wss://r${i}.example`))).toHaveLength(INDEXERS_MAX);
  expect(cleanIndexers('wss://a.example')).toBeNull();
  expect(cleanIndexers([])).toEqual([]);
});

test('the defaults are valid, and the config property uses only the core subset', () => {
  expect(cleanIndexers(DEFAULT_INDEXERS)).toEqual(DEFAULT_INDEXERS);
  expect(JSON.stringify(INDEXERS_PROPERTY)).not.toMatch(/pattern|\$ref|oneOf|anyOf/);
  expect(INDEXERS_PROPERTY.items.type).toBe('string');
});

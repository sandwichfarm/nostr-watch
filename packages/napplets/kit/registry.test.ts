import { expect, test } from 'vitest';
import { addressOf, buildOrder, NAMES, PUBLISHER, PUBLISHER_NPUB, REGISTRY } from './registry.ts';
import { decode } from 'nostr-tools/nip19';

test('the publisher is the bunker npub', () => {
  expect(decode(PUBLISHER_NPUB)).toEqual({ type: 'npub', data: PUBLISHER });
});

test('every napplet is built after every napplet it links to', () => {
  const order = buildOrder().map(({ name }) => name);
  expect(order.sort()).toEqual([...NAMES].sort());
  const position = new Map(buildOrder().map(({ name }, index) => [name, index]));
  for (const name of NAMES) for (const link of REGISTRY[name].links) expect(position.get(link)!).toBeLessThan(position.get(name)!);
});

test('a cycle is refused', () => {
  expect(() => buildOrder({ a: { links: ['b'] }, b: { links: ['a'] } })).toThrow(/unidirectional/);
  expect(() => buildOrder({ a: { links: ['nope'] } })).toThrow(/not a napplet/);
});

test('layers', () => {
  const layers = Object.fromEntries(buildOrder().map(({ name, layer }) => [name, layer]));
  expect(layers.relay).toBe(0);
  expect(layers['relay-list']).toBe(1);
  expect(layers['network-pulse']).toBe(Math.max(...Object.values(layers)));
});

test('archetypes and params are well formed', () => {
  for (const name of NAMES) {
    expect(REGISTRY[name].archetype).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    for (const param of REGISTRY[name].params) expect(param).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(addressOf(name)).toBe(`35129:${PUBLISHER}:${name}`);
  }
});

// Every napplet is publishable as configured and declares only what it may:
// its .napplet/config.yaml names the nostr.watch bunker and keeps no secret,
// its archetype matches kit/registry.ts, its domains are on the NAP track,
// it has its icon, and nothing in it repeats on a timer.

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test } from 'vitest';
import { REGISTRY, PUBLISHER_NPUB } from '../kit/registry.ts';
import { napplets, root } from '../kit/scripts/each.ts';
import { configOf, SOURCE } from '../kit/vite.ts';

/** The NAP track's domains (merged and draft), napplet/naps@005a70f, read 2026-12-08. */
export const TRACK = [
  'ble', 'blossom', 'capture', 'catalog', 'common', 'config', 'count', 'cvm', 'display', 'dm', 'email', 'fs', 'gamepad',
  'git', 'hashtree', 'identity', 'inc', 'intent', 'keys', 'link', 'lists', 'location', 'media', 'motion', 'navigation',
  'neighbor', 'notify', 'nzb', 'outbox', 'pow', 'relay', 'resource', 'serial', 'shell', 'soulseek', 'storage', 'system',
  'theme', 'torrent', 'upload', 'value', 'webmcp', 'webrtc', 'worker',
];

const dirs = [...napplets(), join(root, 'template')];
const each = test.each(dirs.map((dir) => [basename(dir), dir]));

function domains(dir: string): { requires: string[]; optional: string[] } {
  const source = readFileSync(join(dir, 'vite.config.ts'), 'utf8');
  const list = (key: string) => {
    const found = source.match(new RegExp(`\\b${key}:\\s*\\[([^\\]]*)\\]`));
    if (!found) throw new Error(`${dir}/vite.config.ts declares no ${key}`);
    return [...found[1].matchAll(/['"]([^'"]+)['"]/g)].map(([, domain]) => domain);
  };
  return { requires: list('requires'), optional: list('optional') };
}

each('%s: its config is what `napplet deploy --all` publishes from', (name, dir) => {
  const { config } = configOf(dir);
  expect(config.version).toBe(1);
  expect(config.sourceDir).toBe('dist');
  expect(config.defaultTarget).toBe('named');
  expect(config.named).toEqual([name]);
  const { metadata } = config;
  expect(metadata.name).toBe(name);
  expect(metadata.title.trim()).not.toBe('');
  expect(metadata.description.trim().length).toBeGreaterThan(20);
  expect(metadata.source).toBe(SOURCE);
  expect(metadata.topics).toContain('nostr-watch');
  expect(metadata.topics.length).toBeGreaterThanOrEqual(3);
  for (const relay of config.relays) expect(new URL(relay).protocol).toBe('wss:');
  for (const server of config.blossomServers) expect(new URL(server).protocol).toBe('https:');
});

each('%s: it is signed by the nostr.watch bunker, and no secret is kept', (_name, dir) => {
  const { path, config } = configOf(dir);
  expect(config.bunkerPubkey).toBe(PUBLISHER_NPUB);
  expect(config.signing).toEqual({ mode: 'interactive', pubkey: PUBLISHER_NPUB });
  expect(readFileSync(path, 'utf8')).not.toMatch(/nsec1|bunker:\/\/|nbunksec|keyReference/);
});

test('every napplet here is in the registry', () => {
  for (const dir of napplets()) expect(Object.keys(REGISTRY)).toContain(basename(dir));
});

each('%s: it declares only domains on the NAP track, each once', (_name, dir) => {
  const { requires, optional } = domains(dir);
  for (const domain of [...requires, ...optional]) expect(TRACK).toContain(domain);
  expect(requires.filter((domain) => optional.includes(domain))).toEqual([]);
  expect(new Set([...requires, ...optional]).size).toBe(requires.length + optional.length);
});

each('%s: it has its icon, drawn and rendered', (_name, dir) => {
  expect(readFileSync(join(dir, 'icon.svg'), 'utf8')).toMatch(/^<svg[^>]*viewBox="0 0 512 512"/);
  const png = readFileSync(join(dir, 'icon.png'));
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
});

each('%s: nothing in it repeats itself on a timer, and nothing reaches the network', (_name, dir) => {
  const sources = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.ts$/.test(file) && !/(^|\/)(node_modules|dist|tests)\//.test(file) && !file.endsWith('.test.ts') && file !== 'vite.config.ts');
  for (const file of sources) {
    const text = readFileSync(join(dir, file), 'utf8');
    expect(text, file).not.toMatch(/\bsetInterval\s*\(/);
    expect(text, file).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b/);
    expect(text, file).not.toMatch(/window\.nostr/);
  }
});

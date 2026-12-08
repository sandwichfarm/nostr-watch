// The build every napplet shares: one self-contained index.html (a napplet
// runs from `srcdoc`, so nothing may be fetched) and its manifest template
// from @napplet/vite-plugin, with the napplet's domains, title, description,
// archetype (`z`/`i` from kit/registry.ts), topics and icon.
//
//   export default napplet(import.meta.dirname, { requires: ['outbox'], optional: ['theme', 'storage', 'intent'] });

import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { nip5aManifest } from '@napplet/vite-plugin';
import { defineConfig, type UserConfig } from 'vite';
import { parse } from 'yaml';
import { REGISTRY, type NappletName } from './registry.ts';

export const SOURCE = 'https://github.com/sandwichfarm/nostr-watch';

export interface NappletOptions {
  /** Domains it can't run without (`R` tags). */
  requires: string[];
  /** Domains it uses when the shell gives them (`O` tags). */
  optional: string[];
}

export function configOf(dir: string): { path: string; config: Record<string, any> } {
  const path = [join(dir, '.napplet', 'config.yaml'), join(dir, 'napplet.yaml')].find((file) => existsSync(file));
  if (!path) throw new Error(`${dir} has no .napplet/config.yaml`);
  return { path, config: parse(readFileSync(path, 'utf8')) };
}

export function napplet(dir: string, options: NappletOptions, extra: UserConfig = {}): UserConfig {
  const { config } = configOf(dir);
  const { name, title, description, topics = [] } = config.metadata ?? {};
  if (!name || !title || !description) throw new Error(`${dir}: metadata needs name, title and description`);
  const entry = REGISTRY[name as NappletName];
  const archetypes = entry ? [{ slug: entry.archetype, convention: `napplet:${entry.archetype}/open`, params: entry.params }] : [];
  const icon = join(dir, 'icon.png');
  if (!existsSync(icon)) throw new Error(`${name} has no icon.png: run \`pnpm icons ${basename(dir)}\``);
  return defineConfig({
    ...extra,
    root: dir,
    base: './',
    build: {
      outDir: join(dir, 'dist'),
      emptyOutDir: true,
      assetsInlineLimit: () => true,
      // the module-preload polyfill calls fetch; a napplet has no network
      modulePreload: { polyfill: false },
      chunkSizeWarningLimit: 2000,
      ...extra.build,
    },
    server: { fs: { allow: [join(dir, '..')] }, ...extra.server },
    plugins: [
      ...(extra.plugins ?? []),
      nip5aManifest({
        nappletType: name,
        title,
        description,
        requires: options.requires,
        optional: options.optional,
        archetypes,
        topics,
        source: SOURCE,
        artifactMode: 'single-file',
        icon: { data: new Uint8Array(readFileSync(icon)), mimeType: 'image/png' },
      }),
    ],
  });
}

#!/usr/bin/env node
// Copies the built monitor-globe napplet (monitor-map is deprecated, PR #1024) (packages/napplets/*/dist) into
// public/napplets/<name>/{index.html,manifest.json}, and writes public/napplets/nip66-events.json
// (kinds 30166, 10166 and 0) from the snapshot cache if present, else the committed fixture sample.
// Run after `pnpm --filter @nostrwatch/napplets build`; fails if a napplet hasn't been built.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const napplets = join(web, '..', '..', 'packages', 'napplets')
const out = join(web, 'public', 'napplets')
// a tree copied before PR #1024 still holds monitor-map: never ship (or hash) the deprecated napplet
rmSync(join(out, 'monitor-map'), { recursive: true, force: true })
for (const name of ['monitor-globe']) {
  const dist = join(napplets, name, 'dist')
  const html = join(dist, 'index.html')
  const manifest = join(dist, '.nip5a-manifest.json')
  if (!existsSync(html) || !existsSync(manifest)) {
    if (process.argv.includes('--optional')) {
      console.warn(`copy-napplets: ${name} is not built; napplet slots stay empty (run pnpm napplets:build)`)
      process.exit(0)
    }
    console.error(`copy-napplets: ${name} is not built (expected ${dist}); run the napplets build first`)
    process.exit(1)
  }
  mkdirSync(join(out, name), { recursive: true })
  copyFileSync(html, join(out, name, 'napplet.txt')) // served as text: never navigable as a same-origin page
  copyFileSync(manifest, join(out, name, 'manifest.json'))
}
const cached = join(web, '.cache', 'nip66-events.json')
const source = existsSync(cached) ? cached : join(web, 'fixtures', 'nip66.sample.json')
const raw = JSON.parse(readFileSync(source, 'utf8'))
const events = (Array.isArray(raw) ? raw : (raw.events ?? [])).filter(
  (e) => e && [0, 10166, 30166].includes(e.kind) && typeof e.sig === 'string' && e.sig.length === 128,
)
writeFileSync(join(out, 'nip66-events.json'), JSON.stringify(events))
console.log(`copy-napplets: 1 napplet, ${events.length} signed events from ${source.replace(web + '/', '')}`)

/**
 * Regenerates fixtures/snapshot.fixture.json from fixtures/nip66.sample.json (deterministic).
 * Run: node --experimental-strip-types scripts/fixtures-snapshot.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildFixtureSnapshot } from '../src/snapshot/fixture.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const sample = JSON.parse(readFileSync(`${root}fixtures/nip66.sample.json`, 'utf8'))
const snapshot = buildFixtureSnapshot(sample)
writeFileSync(`${root}fixtures/snapshot.fixture.json`, JSON.stringify(snapshot, null, 1) + '\n')
console.log(`fixture: ${snapshot.relays.length} relays, ${snapshot.monitors.length} monitors`)

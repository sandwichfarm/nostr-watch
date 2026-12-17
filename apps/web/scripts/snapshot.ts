/**
 * Build-time snapshot: `node --experimental-strip-types scripts/snapshot.ts` (or `tsx`).
 * Walks config.snapshot.order (default nip66 → last-good); NW_SNAPSHOT__OFFLINE=1 uses the fixture.
 */
import { fileURLToPath } from 'node:url'
import userConfig from '../nw.config.ts'
import { resolveConfig } from '../src/config/load.ts'
import { buildSnapshot, defaultPaths } from '../src/snapshot/build.ts'
import { NOSTRWATCH_MONITORS } from '../src/snapshot/monitors.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const config = resolveConfig(userConfig, process.env)

const result = await buildSnapshot({
  order: [...config.snapshot.order],
  offline: config.snapshot.offline,
  strict: config.snapshot.strict,
  paths: defaultPaths(root),
  nip66: {
    relays: [...config.sources.nip66.relays],
    indexers: [...config.sources.nip66.indexers],
    monitors: [...config.monitors.defaults],
    sinceDays: config.snapshot.sinceDays,
    timeoutMs: 90_000,
  },
  aggregate: {
    monitors: [...config.monitors.defaults],
    named: NOSTRWATCH_MONITORS,
    leniency: config.liveness.leniency,
    maxRelays: config.snapshot.maxRelayPages,
  },
  log: (m) => console.log(m),
})
console.log(`snapshot: wrote ${result.snapshot.relays.length} relays from ${result.source}`)
process.exit(0)

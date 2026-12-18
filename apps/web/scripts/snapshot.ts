/**
 * Build-time snapshot: `node --experimental-strip-types scripts/snapshot.ts` (`pnpm build` runs it first).
 * Mode: NW_SNAPSHOT__MODE=auto|api|nip66 (auto = the API, then NIP-66). NW_PROFILE=test uses the committed fixture.
 * Exits non-zero when every mode fails and no last-good snapshot exists: a build never ships the test fixture.
 */
import { fileURLToPath } from 'node:url'
import userConfig from '../nw.config.ts'
import { resolveConfig } from '../src/config/load.ts'
import { buildSnapshot, defaultPaths } from '../src/snapshot/build.ts'
import { durationS } from '../src/snapshot/aggregate.ts'
import { NOSTRWATCH_MONITORS } from '../src/snapshot/monitors.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const config = resolveConfig(userConfig, process.env)
const s = config.snapshot

try {
  const result = await buildSnapshot({
    mode: s.mode,
    lastGood: s.lastGood,
    strict: s.strict,
    paths: defaultPaths(root),
    nip66: {
      seeds: [...config.sources.nip66.relays],
      indexers: [...config.sources.nip66.indexers],
      multiplier: config.nip66.freshnessMultiplier,
      maxSyncRelays: s.maxSyncRelays,
      relayTimeoutMs: s.relayTimeoutMs,
      timeoutMs: s.timeoutMs,
      concurrency: s.concurrency,
      monitors: [...config.monitors.defaults],
      log: (m) => console.log(m),
    },
    api: { base: config.sources.rest.base, timeoutMs: config.sources.rest.timeoutMs },
    aggregate: {
      monitors: [...config.monitors.defaults],
      named: NOSTRWATCH_MONITORS,
      multiplier: config.nip66.freshnessMultiplier,
      deadThresholdS: durationS(config.liveness.deadThreshold, 30 * 86400),
    },
    log: (m) => console.log(m),
  })
  const n = result.snapshot.network
  console.log(
    `snapshot: ${result.source === 'fixture' ? 'using' : 'wrote'} ${result.snapshot.relays.length} relays (${n.online} online) from ${result.source}; by network ${JSON.stringify(n.byNetwork ?? {})}`,
  )
  process.exit(0)
} catch (err) {
  console.error(`snapshot: FAILED: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}

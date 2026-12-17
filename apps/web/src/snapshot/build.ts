import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { aggregate, type AggregateOptions } from './aggregate.ts'
import { fetchNip66, type FetchNip66Options } from './fetch-nip66.ts'
import { parseSnapshot, SnapshotError, type Snapshot } from './schema.ts'

export type SnapshotSourceId = 'nip66' | 'rest' | 'last-good'

export interface SnapshotPaths {
  /** Written on success; read by the Astro build. */
  out: string
  /** Previous good snapshot (gitignored cache). */
  lastGood: string
  /** Committed offline fixture. */
  fixture: string
}

export function defaultPaths(root: string): SnapshotPaths {
  return {
    out: resolve(root, '.cache/snapshot.json'),
    lastGood: resolve(root, '.cache/snapshot.last-good.json'),
    fixture: resolve(root, 'fixtures/snapshot.fixture.json'),
  }
}

export interface BuildSnapshotOptions {
  order: SnapshotSourceId[]
  offline: boolean
  strict: boolean
  paths: SnapshotPaths
  nip66: Omit<FetchNip66Options, 'since'> & { sinceDays: number }
  aggregate: Omit<AggregateOptions, 'source' | 'sources' | 'degraded' | 'fetchedAt'>
  /** Injected for tests. */
  fetch?: typeof fetchNip66
  now?: () => number
  log?: (msg: string) => void
}

export interface BuildSnapshotResult {
  snapshot: Snapshot
  source: SnapshotSourceId | 'fixture'
  attempts: { source: SnapshotSourceId | 'fixture'; ok: boolean; reason?: string }[]
}

export function readSnapshotFile(path: string): Snapshot {
  return parseSnapshot(JSON.parse(readFileSync(path, 'utf8')))
}

function write(path: string, s: Snapshot) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(s) + '\n')
}

/**
 * Resolves the build snapshot by walking `order`. Offline mode reads only the committed fixture.
 * Strict mode fails on any degraded (partial) live result instead of accepting it.
 */
export async function buildSnapshot(o: BuildSnapshotOptions): Promise<BuildSnapshotResult> {
  const log = o.log ?? (() => {})
  const attempts: BuildSnapshotResult['attempts'] = []

  if (o.offline) {
    const snapshot = readSnapshotFile(o.paths.fixture)
    write(o.paths.out, snapshot)
    attempts.push({ source: 'fixture', ok: true })
    log(`snapshot: offline, using fixture (${snapshot.relays.length} relays)`)
    return { snapshot, source: 'fixture', attempts }
  }

  for (const source of o.order) {
    try {
      let snapshot: Snapshot
      if (source === 'nip66') {
        const now = Math.floor((o.now ?? Date.now)() / 1000)
        const { sinceDays, ...fetchOpts } = o.nip66
        const { events, degraded } = await (o.fetch ?? fetchNip66)({
          ...fetchOpts,
          since: now - sinceDays * 86400,
        })
        if (o.strict && degraded.length) throw new SnapshotError(`strict: degraded (${degraded.join('; ')})`)
        if (!events.some((e) => e.kind === 30166)) throw new SnapshotError('no 30166 events received')
        snapshot = aggregate(events, {
          ...o.aggregate,
          source: 'nip66',
          sources: { relays: [...o.nip66.relays], indexers: [...o.nip66.indexers] },
          degraded,
          fetchedAt: new Date((o.now ?? Date.now)()).toISOString(),
        })
      } else if (source === 'last-good') {
        const path = existsSync(o.paths.lastGood) ? o.paths.lastGood : o.paths.fixture
        snapshot = readSnapshotFile(path)
        snapshot = { ...snapshot, meta: { ...snapshot.meta, source: 'last-good' } }
      } else {
        // REST stays off until the API is free (plan: data.md). The adapter lands with M5.
        throw new SnapshotError('rest snapshot source is not enabled for builds')
      }
      write(o.paths.out, snapshot)
      if (source !== 'last-good') {
        write(o.paths.lastGood, snapshot)
      }
      attempts.push({ source, ok: true })
      log(`snapshot: ${source} ok (${snapshot.relays.length} relays, ${snapshot.meta.degraded.length} notes)`)
      return { snapshot, source, attempts }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)
      attempts.push({ source, ok: false, reason })
      log(`snapshot: ${source} failed: ${reason}`)
    }
  }
  throw new SnapshotError(
    `no snapshot source succeeded: ${attempts.map((a) => `${a.source} (${a.reason})`).join(', ')}`,
  )
}

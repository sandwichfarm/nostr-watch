import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { aggregate, relayUrlKey, type AggregateOptions } from './aggregate.ts'
import { ApiError, apiSnapshot, fetchApiMonitors, fetchApiRelays, type ApiOptions } from './api.ts'
import { deriveChanges } from './changes.ts'
import { deriveHistory } from './history.ts'
import { parseFrequency } from '../domain/freshness.ts'
import { fetchNip66, RANGE, type FetchOptions, type FetchResult } from './nip66/fetch.ts'
import { parseSnapshot, SnapshotError, type Snapshot } from './schema.ts'

export type SnapshotMode = 'auto' | 'api' | 'nip66' | 'fixture'
export type SnapshotSourceId = 'api' | 'nip66' | 'last-good' | 'fixture'

export interface SnapshotPaths {
  /** Written on success; read by the Astro build. */
  out: string
  /** Previous good snapshot (gitignored cache). */
  lastGood: string
  /** Committed test fixture (NW_PROFILE=test only). */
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
  mode: SnapshotMode
  /** Fall back to the last good snapshot (labelled `last-good`) when every live mode fails. */
  lastGood: boolean
  /** Fail on any degraded (partial) NIP-66 result instead of accepting it. */
  strict: boolean
  paths: SnapshotPaths
  nip66: Omit<FetchOptions, 'now' | 'reports'>
  api: Omit<ApiOptions, 'now' | 'named'>
  aggregate: Pick<AggregateOptions, 'monitors' | 'named' | 'maxRelays' | 'multiplier' | 'deadThresholdS'>
  /** Injected for tests. */
  fetchNip66?: (o: FetchOptions) => Promise<FetchResult>
  fetchApi?: {
    relays: typeof fetchApiRelays
    monitors: typeof fetchApiMonitors
  }
  now?: () => number
  log?: (msg: string) => void
}

export interface BuildSnapshotResult {
  snapshot: Snapshot
  source: SnapshotSourceId
  attempts: { source: SnapshotSourceId; ok: boolean; reason?: string }[]
}

export function readSnapshotFile(path: string): Snapshot {
  return parseSnapshot(JSON.parse(readFileSync(path, 'utf8')))
}

function write(path: string, s: Snapshot) {
  mkdirSync(dirname(path), { recursive: true })
  // write-then-rename, so a failed build never leaves a half-written snapshot behind
  writeFileSync(`${path}.tmp`, JSON.stringify(s) + '\n')
  renameSync(`${path}.tmp`, path)
}

/** History chain slots rstate doesn't serve yet (owner: skip until defined, never probe guessed routes). */
const NOT_OFFERED = {
  historyApi: { source: 'none' as const, note: 'not offered by rstate', monitors: 0 },
  historyCvm: { source: 'none' as const, note: 'not offered by rstate', monitors: 0 },
}

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Resolves the build snapshot (findings §5.3):
 * - `fixture` (NW_PROFILE=test only): the committed fixture, labelled `fixture`.
 * - `auto`: the API, then NIP-66. `api` / `nip66`: that mode alone (forced).
 * - Every live mode failing: the last good snapshot, labelled `last-good` with the mode that made it, when allowed;
 *   otherwise the build fails loudly. The test fixture is never a fallback.
 */
export async function buildSnapshot(o: BuildSnapshotOptions): Promise<BuildSnapshotResult> {
  const log = o.log ?? (() => {})
  const clock = o.now ?? Date.now
  const attempts: BuildSnapshotResult['attempts'] = []

  if (o.mode === 'fixture') {
    const fx = readSnapshotFile(o.paths.fixture)
    const snapshot = parseSnapshot({ ...fx, meta: { ...fx.meta, source: 'fixture', mode: 'fixture' } })
    // nothing is written: the test profile reads the fixture directly (data/snapshot.ts), so a live snapshot in the
    // cache is never overwritten by a test build and a fixture can never be left behind for a production build
    attempts.push({ source: 'fixture', ok: true })
    log(
      `snapshot: test profile, using the committed fixture (${snapshot.relays.length} relays); cache untouched`,
    )
    return { snapshot, source: 'fixture', attempts }
  }

  const chain: ('api' | 'nip66')[] = o.mode === 'auto' ? ['api', 'nip66'] : [o.mode]
  const notes: string[] = []
  for (const source of chain) {
    const t0 = clock()
    const now = Math.floor(t0 / 1000)
    try {
      const snapshot = source === 'api' ? await viaApi(o, now, t0, notes) : await viaNip66(o, now, t0, notes)
      write(o.paths.out, snapshot)
      write(o.paths.lastGood, snapshot)
      attempts.push({ source, ok: true })
      log(
        `snapshot: ${source} ok in ${((clock() - t0) / 1000).toFixed(1)} s: ${snapshot.network.relays} relays, ${snapshot.network.online} online, ${snapshot.network.monitors} monitors, ${snapshot.meta.degraded.length} notes`,
      )
      return { snapshot, source, attempts }
    } catch (err) {
      const reason = reasonOf(err)
      attempts.push({ source, ok: false, reason })
      notes.push(`${source}: ${reason}`)
      log(`snapshot: ${source} failed: ${reason}`)
    }
  }

  if (o.lastGood && existsSync(o.paths.lastGood)) {
    const prev = readSnapshotFile(o.paths.lastGood)
    const label = (s: string) => ({ source: 'last-good' as const, note: s, monitors: 0 })
    const note = `every live mode failed; last good ${prev.meta.mode ?? prev.meta.source} snapshot from ${prev.meta.fetchedAt}`
    const snapshot = parseSnapshot({
      ...prev,
      meta: {
        ...prev.meta,
        source: 'last-good',
        provenance: Object.fromEntries(
          ['state', 'monitors', 'history', 'trends'].map((k) => [k, label(note)]),
        ),
        degraded: [...new Set([...prev.meta.degraded, ...notes, note])].sort(),
      },
    })
    write(o.paths.out, snapshot)
    attempts.push({ source: 'last-good', ok: true })
    log(`snapshot: WARNING ${note}`)
    return { snapshot, source: 'last-good', attempts }
  }
  throw new SnapshotError(
    `no snapshot source succeeded: ${attempts.map((a) => `${a.source} (${a.reason})`).join(', ')}${o.lastGood ? '; no last-good snapshot to fall back to' : ''}`,
  )
}

async function viaNip66(
  o: BuildSnapshotOptions,
  now: number,
  t0: number,
  notes: string[],
): Promise<Snapshot> {
  const r = await (o.fetchNip66 ?? fetchNip66)({ ...o.nip66, now })
  if (o.strict && r.degraded.length) throw new SnapshotError(`strict: degraded (${r.degraded.join('; ')})`)
  if (!r.events.some((e) => e.kind === 10166))
    throw new SnapshotError('no 10166 monitor announcements received')
  if (!r.events.some((e) => e.kind === 30166)) throw new SnapshotError('no 30166 reports received')
  const counts = r.counts
  const snapshot = aggregate(r.events, {
    ...o.aggregate,
    uncounted: r.uncounted,
    now,
    source: 'nip66',
    mode: 'nip66',
    sources: { relays: r.relays.map((s) => s.url), indexers: [...o.nip66.indexers] },
    degraded: [...notes, ...r.degraded],
    fetchedAt: new Date(t0).toISOString(),
    elapsedMs: Math.max(0, Date.now() - t0),
    counts,
    provenance: {
      ...NOT_OFFERED,
      state: { source: 'nip66', note: null, monitors: counts.monitorsValid ?? 0 },
      monitors: { source: 'nip66', note: null, monitors: counts.monitorsValid ?? 0 },
    },
  })
  if (!snapshot.relays.length) throw new SnapshotError('no relays within the dead threshold')
  return snapshot
}

async function viaApi(o: BuildSnapshotOptions, now: number, t0: number, notes: string[]): Promise<Snapshot> {
  const fa = o.fetchApi ?? { relays: fetchApiRelays, monitors: fetchApiMonitors }
  const opts = { ...o.api, now, named: o.aggregate.named }
  const [relays, monitors] = await Promise.all([fa.relays(opts), fa.monitors(opts)])
  const base = apiSnapshot(relays, monitors, { ...opts, fetchedAt: new Date(t0).toISOString() })
  // the API lists and judges relays, but has no per-monitor reports, NIP-11 details, operators or history: those come
  // over NIP-66. A failure there leaves them empty and labelled; it never fails the API snapshot.
  const provenance = { ...base.meta.provenance }
  const degraded = [...notes]
  Object.assign(provenance, NOT_OFFERED)
  try {
    const r = await (o.fetchNip66 ?? fetchNip66)({ ...o.nip66, now })
    degraded.push(...r.degraded)
    if (r.events.some((e) => e.kind === 10166) && r.events.some((e) => e.kind === 30166))
      return aggregate(r.events, {
        ...o.aggregate,
        judged: base.relays,
        uncounted: r.uncounted,
        now,
        source: 'rest',
        mode: 'api',
        sources: {
          relays: [...base.meta.sources.relays, ...r.relays.map((s) => s.url)],
          indexers: [...o.nip66.indexers],
        },
        degraded,
        fetchedAt: new Date(t0).toISOString(),
        elapsedMs: Math.max(0, Date.now() - t0),
        counts: r.counts,
        provenance: {
          ...provenance,
          monitors: { source: 'nip66', note: null, monitors: r.counts.monitorsValid ?? 0 },
        },
      })
    degraded.push('api: no monitor reports over nip66, so no per-monitor detail or operators')
    const frequency = new Map<string, number>()
    for (const e of r.events)
      if (e.kind === 10166) {
        const f = parseFrequency(e.tags.find((t) => t[0] === 'frequency')?.[1])
        if (f !== null && (!o.aggregate.monitors?.length || o.aggregate.monitors.includes(e.pubkey)))
          frequency.set(e.pubkey, f)
      }
    const h = deriveHistory({
      events: r.events,
      frequency,
      multiplier: o.aggregate.multiplier ?? 1.1,
      now,
      reportedAt: new Map(),
      key: relayUrlKey,
    })
    for (const rel of base.relays) {
      const x = h.relays.get(relayUrlKey(rel.url)!)
      if (x) Object.assign(rel, x)
    }
    provenance.history = { source: h.source, note: null, monitors: h.monitors.length }
    provenance.trends = { source: h.trendSource, note: null, monitors: h.trendMonitors.length }
    base.network.trends = h.trends
    const listed = new Map(base.relays.map((rel) => [relayUrlKey(rel.url)!, rel.url]))
    if (h.source !== 'none')
      base.changes = deriveChanges({
        events: r.events,
        monitors: frequency,
        since: now - RANGE.changeHours * 3600,
        now,
        url: (u) => listed.get(relayUrlKey(u) ?? '') ?? null,
      })
  } catch (err) {
    provenance.history = { source: 'none', note: `history unavailable: ${reasonOf(err)}`, monitors: 0 }
  }
  if (!(base.relays.length > 0)) throw new ApiError('api: no relays', 'empty')
  return parseSnapshot({
    ...base,
    meta: { ...base.meta, provenance, degraded: degraded.sort(), elapsedMs: Math.max(0, Date.now() - t0) },
  })
}

import { mkdtempSync, readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { buildSnapshot, defaultPaths, type BuildSnapshotOptions } from './build.ts'
import type { Nip66Sample } from './fixture.ts'
import { NOSTRWATCH_MONITORS } from './monitors.ts'
import { SnapshotError } from './schema.ts'
import { getSnapshot, resetSnapshotCache } from '../data/snapshot.ts'

const FIXTURE = new URL('../../fixtures/snapshot.fixture.json', import.meta.url)
const sample = JSON.parse(
  readFileSync(new URL('../../fixtures/nip66.sample.json', import.meta.url), 'utf8'),
) as Nip66Sample

function setup(over: Partial<BuildSnapshotOptions> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'nw-snap-'))
  mkdirSync(join(root, 'fixtures'))
  copyFileSync(FIXTURE, join(root, 'fixtures/snapshot.fixture.json'))
  const paths = defaultPaths(root)
  const log = vi.fn()
  const opts: BuildSnapshotOptions = {
    order: ['nip66', 'last-good'],
    offline: false,
    strict: false,
    paths,
    nip66: {
      relays: ['wss://a.example'],
      indexers: [],
      monitors: Object.keys(NOSTRWATCH_MONITORS),
      sinceDays: 7,
    },
    aggregate: { monitors: Object.keys(NOSTRWATCH_MONITORS), named: NOSTRWATCH_MONITORS },
    fetch: async () => ({ events: sample.events, degraded: [] }),
    now: () => 1_797_600_000_000,
    log,
    ...over,
  }
  return { root, paths, opts, log }
}

describe('buildSnapshot order', () => {
  it('offline uses only the committed fixture', async () => {
    const fetch = vi.fn()
    const { opts, paths } = setup({ offline: true, fetch })
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('fixture')
    expect(fetch).not.toHaveBeenCalled()
    expect(existsSync(paths.out)).toBe(true)
  })

  it('nip66 success writes the snapshot and the last-good copy', async () => {
    const { opts, paths } = setup()
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('nip66')
    expect(r.snapshot.meta.source).toBe('nip66')
    expect(r.snapshot.meta.fetchedAt).toBe(new Date(1_797_600_000_000).toISOString())
    expect(readFileSync(paths.lastGood, 'utf8')).toBe(readFileSync(paths.out, 'utf8'))
  })

  it('passes the since window derived from sinceDays', async () => {
    const fetch = vi.fn(async (_o: { since: number }) => ({
      events: sample.events,
      degraded: [] as string[],
    }))
    const { opts } = setup({ fetch: fetch as unknown as BuildSnapshotOptions['fetch'] })
    await buildSnapshot(opts)
    expect(fetch.mock.calls[0]![0]).toMatchObject({ since: 1_797_600_000 - 7 * 86400 })
  })

  it('falls back to last-good when nip66 fails, preferring the cache over the fixture', async () => {
    const { opts, paths } = setup({ fetch: async () => ({ events: [], degraded: [] }) })
    const cached = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    cached.meta.counts.marker = 7
    mkdirSync(join(paths.lastGood, '..'), { recursive: true })
    writeFileSync(paths.lastGood, JSON.stringify(cached))
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('last-good')
    expect(r.snapshot.meta.counts.marker).toBe(7)
    expect(r.attempts[0]).toMatchObject({ source: 'nip66', ok: false, reason: 'no 30166 events received' })
  })

  it('last-good without a cache uses the fixture', async () => {
    const { opts } = setup({ fetch: async () => Promise.reject(new Error('network down')) })
    const r = await buildSnapshot(opts)
    expect(r.source).toBe('last-good')
    expect(r.snapshot.meta.source).toBe('last-good')
  })

  it('accepts degraded results unless strict', async () => {
    const fetch = async () => ({ events: sample.events, degraded: ['timeout after 1 ms: partial results'] })
    const loose = await buildSnapshot(setup({ fetch }).opts)
    expect(loose.snapshot.meta.degraded).toHaveLength(1)
    await expect(buildSnapshot(setup({ fetch, strict: true, order: ['nip66'] }).opts)).rejects.toThrow(
      SnapshotError,
    )
  })

  it('rest is not enabled for builds and every failure is reported', async () => {
    const { opts } = setup({ order: ['rest'] })
    await expect(buildSnapshot(opts)).rejects.toThrow(/rest \(rest snapshot source is not enabled/)
  })
})

describe('data/snapshot', () => {
  it('memoises and falls back to the committed fixture', () => {
    const { root } = setup()
    resetSnapshotCache()
    const a = getSnapshot(root)
    expect(a.meta.source).toBe('fixture')
    expect(getSnapshot(root)).toBe(a)
    resetSnapshotCache()
  })
  it('prefers .cache/snapshot.json when present', async () => {
    const { root, opts } = setup()
    await buildSnapshot(opts)
    resetSnapshotCache()
    expect(getSnapshot(root).meta.source).toBe('nip66')
    resetSnapshotCache()
  })
})

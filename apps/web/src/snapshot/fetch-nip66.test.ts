import { readFileSync } from 'node:fs'
import { RelayPool } from 'applesauce-relay'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchNip66 } from './fetch-nip66.ts'
import type { Nip66Sample } from './fixture.ts'
import { startMockRelay } from './test/mock-relay.ts'

const sample = JSON.parse(
  readFileSync(new URL('../../fixtures/nip66.sample.json', import.meta.url), 'utf8'),
) as Nip66Sample
const reports = sample.events.filter((e) => e.kind === 30166).slice(0, 40)
const monitors = [...new Set(reports.map((e) => e.pubkey))]
const announcements = sample.events.filter((e) => e.kind === 10166).slice(0, 5)
const profiles = sample.events.filter((e) => e.kind === 0).slice(0, 5)
const since = Math.min(...reports.map((e) => e.created_at)) - 1
const until = Math.max(...reports.map((e) => e.created_at)) + 1

const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  while (closers.length) await closers.pop()!()
})

describe('fetchNip66 (mock relay)', () => {
  it('collects 30166 via the timeline loader, 10166 and kind 0, deduplicated and sorted', async () => {
    const data = await startMockRelay([...reports, ...announcements])
    const idx = await startMockRelay(profiles)
    closers.push(data.close, idx.close)
    const { events, degraded } = await fetchNip66({
      relays: [data.url],
      indexers: [idx.url],
      monitors,
      since,
      until,
      timeoutMs: 5000,
    })
    expect(degraded).toEqual([])
    const kinds = events.map((e) => e.kind)
    expect(kinds.filter((k) => k === 30166)).toHaveLength(reports.length)
    expect(kinds.filter((k) => k === 10166)).toHaveLength(announcements.length)
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length)
    expect([...kinds].sort((a, b) => a - b)).toEqual(kinds)
    // the 30166 request is scoped to the configured monitors and time window
    const req30166 = data.reqs.flat().find((f) => f.kinds?.includes(30166))!
    expect(req30166.authors).toEqual(monitors)
    // the loader pages backwards from `until` with a limit; it never asks for events past the window
    expect(req30166.until ?? Infinity).toBeLessThanOrEqual(until)
    expect(req30166.limit).toBe(500)
    // profile lookups go to the indexers only
    expect(idx.reqs.flat().every((f) => f.kinds?.[0] === 0)).toBe(true)
  })

  it('returns partial results and a note when the budget runs out', async () => {
    const silent = await startMockRelay([], { silent: true })
    closers.push(silent.close)
    const pool = new RelayPool()
    const { events, degraded } = await fetchNip66({
      relays: [silent.url],
      indexers: [],
      monitors: [],
      since: 0,
      until: 10,
      timeoutMs: 300,
      pool,
    })
    expect(events).toEqual([])
    expect(degraded.join(' ')).toMatch(/timeout after 300 ms/)
    for (const r of pool.relays.values()) r.close()
  })
})

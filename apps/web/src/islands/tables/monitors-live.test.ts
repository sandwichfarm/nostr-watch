import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'applesauce-core/helpers'
import {
  announcedOf,
  collectOnce,
  countLatest,
  countRelays,
  newestReports,
  watchAnnouncements,
  type LivePool,
} from './monitors-live'

const NOW = 1_800_000_000
const sk = generateSecretKey()
const sign = (kind: number, at: number, tags: string[][], key = sk) =>
  finalizeEvent({ kind, created_at: at, tags, content: '' }, key)
const report = (url: string, at: number, key = sk) => sign(30166, at, [['d', url]], key)

/** a pool that answers each request with the stored events matching any filter, then completes (or not) */
function pool(stored: NostrEvent[], { complete = true } = {}): LivePool & { reqs: unknown[] } {
  const reqs: unknown[] = []
  const match = (f: Record<string, unknown>, e: NostrEvent) =>
    (!f.kinds || (f.kinds as number[]).includes(e.kind)) &&
    (!f.authors || (f.authors as string[]).includes(e.pubkey)) &&
    (f.since === undefined || e.created_at >= (f.since as number))
  const stream = (filters: unknown) => ({
    subscribe(o: { next: (e: NostrEvent) => void; complete?: () => void }) {
      reqs.push(filters)
      const fs = (Array.isArray(filters) ? filters : [filters]) as Record<string, unknown>[]
      queueMicrotask(() => {
        for (const e of stored) if (fs.some((f) => match(f, e))) o.next(e)
        if (complete) o.complete?.()
      })
      return { unsubscribe() {} }
    },
  })
  return { reqs, request: (_r, f) => stream(f), subscription: (_r, f) => stream(f) }
}

describe('monitors live reads', () => {
  it('collects verified events until every relay answered, or times out', async () => {
    const good = report('wss://a.example', NOW)
    // a plain copy (no cached verification) with a bad signature
    const forged = { ...JSON.parse(JSON.stringify(report('wss://b.example', NOW))), sig: '0'.repeat(128) }
    expect(await collectOnce(pool([good, forged]), ['wss://r'], [{ kinds: [30166] }])).toEqual({
      events: [good],
      complete: true,
    })
    const slow = await collectOnce(pool([good], { complete: false }), ['wss://r'], [{ kinds: [30166] }], 20)
    expect(slow).toEqual({ events: [good], complete: false })
  })
  it('newest report per monitor, ten monitors per request', async () => {
    const other = generateSecretKey()
    const evs = [
      report('wss://a.example', NOW - 50),
      report('wss://b.example', NOW - 10),
      report('wss://c', NOW - 5, other),
    ]
    const p = pool(evs)
    const keys = [
      evs[0]!.pubkey,
      evs[2]!.pubkey,
      ...Array.from({ length: 10 }, (_, i) => String(i).repeat(64)),
    ]
    const out = await newestReports(p, ['wss://r'], keys)
    expect(out.get(evs[0]!.pubkey)).toBe(NOW - 10)
    expect(out.get(evs[2]!.pubkey)).toBe(NOW - 5)
    expect(p.reqs).toHaveLength(2)
  })
  it('counts the distinct relays reported within frequency × multiplier; unknown when nothing answered', async () => {
    const evs = [
      report('wss://a.example/', NOW - 100),
      report('wss://A.example', NOW - 50),
      report('wss://b.example', NOW - 200),
      report('wss://old.example', NOW - 5000),
    ]
    const pk = evs[0]!.pubkey
    expect(await countRelays(pool(evs), ['wss://r'], pk, 3600, 1.1, NOW)).toEqual({ n: 2, complete: true })
    expect(await countRelays(pool([], { complete: false }), ['wss://r'], pk, 3600, 1.1, NOW, 20)).toBeNull()
    expect(await countRelays(pool([]), ['wss://r'], pk, 3600, 1.1, NOW)).toEqual({ n: 0, complete: true })
    expect(await countRelays(pool(evs), ['wss://r'], pk, null, 1.1, NOW)).toBeNull()
  })
  it("counts an inactive monitor's last reports whatever their age, with the newest report time", async () => {
    const other = generateSecretKey()
    const evs = [
      report('wss://a.example/', NOW - 9 * 86400),
      report('wss://A.example', NOW - 8 * 86400),
      report('wss://b.example', NOW - 30 * 86400),
      report('wss://c.example', NOW - 5 * 86400),
      report('wss://x.example', NOW, other),
    ]
    const pk = evs[0]!.pubkey
    const p = pool(evs)
    expect(await countLatest(p, ['wss://r'], pk)).toEqual({ n: 3, complete: true, newest: NOW - 5 * 86400 })
    // one request, no time bound
    expect(p.reqs).toEqual([[{ kinds: [30166], authors: [pk] }]])
    expect(await countLatest(pool([], { complete: false }), ['wss://r'], pk, 20)).toBeNull()
    expect(await countLatest(pool([]), ['wss://r'], pk)).toEqual({ n: 0, complete: true, newest: null })
    expect(await countLatest(pool(evs), ['wss://r'], 'nope')).toBeNull()
  })
  it('reads an announcement and reports only monitors the page does not list', async () => {
    const a = sign(10166, NOW, [
      ['frequency', '3600'],
      ['c', 'open'],
      ['n', 'tor'],
      ['n', 'clearnet'],
    ])
    expect(announcedOf(a)).toMatchObject({
      pubkey: a.pubkey,
      frequency: 3600,
      checks: ['open'],
      networks: ['clearnet', 'tor'],
    })
    expect(announcedOf(sign(1, NOW, []))).toBeNull()
    const known = sign(10166, NOW, [['frequency', '60']], generateSecretKey())
    const seen: string[] = []
    const stop = watchAnnouncements(
      pool([a, known, a]),
      ['wss://r'],
      NOW - 10,
      (pk) => pk === known.pubkey,
      (m) => seen.push(m.pubkey),
    )
    await new Promise((r) => setTimeout(r, 0))
    stop()
    expect(seen).toEqual([a.pubkey])
  })
})

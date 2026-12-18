import { describe, expect, it } from 'vitest'
import { createHealthLog, p50, stateOf, STORAGE_KEY, WINDOW_MS, MAX_SAMPLES } from './health-log.ts'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('source health record', () => {
  it('keeps last ok and a rolling p50 over the last 10 minutes', () => {
    let t = 1_000_000
    const log = createHealthLog(null, () => t)
    log.ok('nip66', 100)
    log.ok('nip66', 300)
    log.ok('nip66', 200)
    const rec = log.get().sources.nip66
    expect(rec?.lastOk).toBe(t)
    expect(p50(rec, t)).toBe(200)
    log.ok('nip66', 400)
    expect(p50(log.get().sources.nip66, t)).toBe(250) // even count: the mean of the middle two
    // samples older than the window drop out of the median, then out of the record
    t += WINDOW_MS + 1
    expect(p50(log.get().sources.nip66, t)).toBeNull()
    log.ok('nip66', 50)
    expect(log.get().sources.nip66?.lat).toEqual([[t, 50]])
    expect(p50(undefined, t)).toBeNull()
  })
  it('caps the samples and ignores a negative or non-finite latency', () => {
    const log = createHealthLog(null, () => 5)
    for (let i = 0; i < MAX_SAMPLES + 10; i++) log.ok('rest', i)
    log.ok('rest', -1)
    log.ok('rest', NaN)
    expect(log.get().sources.rest?.lat).toHaveLength(MAX_SAMPLES)
  })
  it('logs failures, failovers and refreshed subscriptions, and trims the log to 10 minutes', () => {
    let t = 0
    const log = createHealthLog(null, () => t)
    log.fail('rest', '503 service unavailable')
    t = 1000
    log.failover('relays.list', 'rest', 'nip66')
    log.refreshed('nip66', 3, 3)
    log.refreshed('nip66', 1, 3)
    log.ok('cvm', 900, 'ok · tool call 900 ms')
    expect(log.recent(t).map((e) => [e.src, e.kind, e.msg])).toEqual([
      ['rest', 'bad', '503 service unavailable'],
      ['router', 'warn', 'relays.list: rest → nip66'],
      ['nip66', 'ok', 'subscription refreshed · 3/3 relays'],
      ['nip66', 'warn', 'subscription refreshed · 1/3 relays'],
      ['cvm', 'ok', 'ok · tool call 900 ms'],
    ])
    expect(stateOf(log.get().sources.rest, t)).toBe('down')
    expect(stateOf(log.get().sources.cvm, t)).toBe('live')
    // a failure older than the window says nothing about now
    expect(stateOf(log.get().sources.rest, WINDOW_MS + 1)).toBe('live')
    // no relay answered: a failure
    log.refreshed('nip66', 0, 3)
    expect(log.recent(t).at(-1)?.kind).toBe('bad')
    expect(stateOf(log.get().sources.nip66, t)).toBe('down')
    log.ok('nip66', 10)
    expect(stateOf(log.get().sources.nip66, t)).toBe('live')
    expect(stateOf(undefined, t)).toBe('live')
    t = 1000 + WINDOW_MS + 1
    expect(log.recent()).toEqual([])
    log.event('nip66')
    expect(log.get().log).toEqual([]) // trimmed on the next write
  })
  it('records the last data event, writing a burst once a second', () => {
    let t = 10_000
    const s = mem()
    let writes = 0
    const store = { getItem: s.getItem, setItem: (k: string, v: string) => (writes++, s.setItem(k, v)) }
    const log = createHealthLog(store, () => t)
    log.event('nip66')
    t += 200
    log.event('nip66')
    expect(writes).toBe(1)
    expect(log.get().sources.nip66?.lastEvent).toBe(t)
    t += 1000
    log.event('nip66')
    expect(writes).toBe(2)
  })
  it('notifies subscribers and survives a reload through storage, validating what it reads', () => {
    const s = mem()
    const a = createHealthLog(s, () => 42)
    const seen: number[] = []
    const off = a.subscribe((st) => seen.push(st.log.length))
    a.ok('nip66', 120, 'ok')
    off()
    a.ok('nip66', 80)
    expect(seen).toEqual([1])
    const b = createHealthLog(s, () => 42)
    expect(b.get().sources.nip66?.lat).toEqual([
      [42, 120],
      [42, 80],
    ])
    expect(b.recent()).toHaveLength(1)
    // junk in storage: dropped, never thrown
    s.setItem(
      STORAGE_KEY,
      JSON.stringify({
        sources: { nip66: { lastOk: 'x', lat: [[1, 2], ['a', 3], 'no'] }, evil: { lastOk: 1 }, cvm: null },
        log: [{ at: 1, src: 'nip66', msg: 'm', kind: 'ok' }, { at: 1, src: 'x', msg: 'm', kind: 'ok' }, null],
      }),
    )
    const c = createHealthLog(s, () => 1)
    expect(c.get().sources).toEqual({
      nip66: {
        lastOk: undefined,
        lastFail: undefined,
        reason: undefined,
        lastEvent: undefined,
        lat: [[1, 2]],
      },
    })
    expect(c.get().log).toHaveLength(1)
    s.setItem(STORAGE_KEY, '{not json')
    expect(createHealthLog(s).get()).toEqual({ sources: {}, log: [] })
    s.setItem(STORAGE_KEY, '7')
    expect(createHealthLog(s).get()).toEqual({ sources: {}, log: [] })
    // a storage that throws on write keeps the record in memory
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    }
    const d = createHealthLog(broken, () => 1)
    d.ok('rest', 5)
    expect(d.get().sources.rest?.lastOk).toBe(1)
  })
})

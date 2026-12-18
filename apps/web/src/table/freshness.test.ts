import { describe, expect, it } from 'vitest'
import { judgeReports, mergeReports, rejudge, toRow, type RelayRow, type Report } from './row.ts'
import { monitorFreqs, parseFreqs } from '../sources/monitors.ts'
import { mergePatch } from '../islands/relays/live.ts'

const NOW = 1_700_000_000
const A = 'a'.repeat(8)
const B = 'b'.repeat(8)
const row = (reports: Report[] | null, over: Partial<RelayRow> = {}): RelayRow => ({
  ...toRow({ url: 'wss://r.example/', state: 'online', seenBy: 1 })!,
  reports,
  ...over,
})

describe('browser NIP-66 freshness (re-judged with the visitor multiplier)', () => {
  it('keeps only well-formed reports from data.json', () => {
    const r = toRow({
      url: 'wss://r.example/',
      reports: [[3600, NOW, A], [0, NOW, A], [3600, NOW, 'XYZ'], [3600, 1.5, A], 'x', [99e6, NOW, B]],
    })!
    expect(r.reports).toEqual([[3600, NOW, A]])
    expect(toRow({ url: 'wss://r.example/' })!.reports).toBeNull()
  })

  it('judges at the window boundaries: at frequency, at frequency × multiplier, and just past', () => {
    const at = (age: number) => judgeReports([[3600, NOW - age, A]], 1.1, NOW)
    expect(at(3600)).toEqual({ state: 'online', seenBy: 1 })
    expect(at(3960)).toEqual({ state: 'online', seenBy: 1 })
    expect(at(3961)).toEqual({ state: 'stale', seenBy: 0 })
    expect(at(2 * 3960 + 1)).toEqual({ state: 'offline', seenBy: 0 })
  })

  it('a different multiplier changes the verdict; rows without reports (API) are left alone', () => {
    const late = row([[3600, NOW - 5000, A]])
    const api = row(null, { url: 'wss://api.example/', state: 'online', seenBy: 4 })
    const rows = [late, api]
    const strict = rejudge(rows, 1.1, NOW)
    expect(strict[0]).toMatchObject({ state: 'stale', seenBy: 0 })
    expect(strict[1]).toBe(api)
    const lenient = rejudge(rows, 1.5, NOW)
    expect(lenient[0]).toMatchObject({ state: 'online', seenBy: 1 })
    // nothing changes → the same array, so the table skips a repaint
    expect(rejudge(lenient, 1.5, NOW)).toBe(lenient)
  })

  it('judges snapshot-only rows at the snapshot time, so an old build does not age every row out', () => {
    const snapAt = NOW
    const r = row([[3600, snapAt - 60, A]], { state: 'online', seenBy: 1 })
    const rows = [r]
    const days = NOW + 3 * 86400
    expect(rejudge(rows, 1.1, () => snapAt)).toBe(rows)
    expect(rejudge(rows, 1.1, days)[0]).toMatchObject({ state: 'offline' })
  })

  it('limits the reports to the chosen monitors', () => {
    const r = row([
      [3600, NOW - 60, A],
      [3600, NOW - 9000, B],
    ])
    expect(rejudge([r], 1.1, NOW, new Set([B]))[0]).toMatchObject({ state: 'offline', seenBy: 0 })
    expect(rejudge([r], 1.1, NOW, new Set([A]))[0]).toBe(r)
  })

  // owner bug: "network is any of tor" (with the default "online") showed 0 rows for a visitor whose chosen monitors
  // don't check tor; every tor relay, reported only by a multi-network monitor, was judged on no reports: offline
  it('judges a relay none of the chosen monitors reports on all its reports', () => {
    const tor = row([[86400, NOW - 600, B]])
    expect(rejudge([tor], 1.1, NOW, new Set([A]))[0]).toMatchObject({ state: 'online', seenBy: 1 })
  })

  it('mixed frequencies: one current monitor keeps the relay online', () => {
    const r = row([
      [3600, NOW - 10_000, A],
      [21600, NOW - 10_000, B],
    ])
    expect(rejudge([r], 1.1, NOW)[0]).toMatchObject({ state: 'online', seenBy: 1 })
  })

  it('live reports replace a monitor entry only when newer, then re-judge', () => {
    expect(
      mergeReports(
        [
          [3600, NOW - 9000, A],
          [3600, NOW - 100, B],
        ],
        [
          [3600, NOW - 10, A],
          [3600, NOW - 500, B],
        ],
      ),
    ).toEqual([
      [3600, NOW - 10, A],
      [3600, NOW - 100, B],
    ])
    const stale = row([[3600, NOW - 5000, A]], { state: 'stale', seenBy: 0 })
    const { row: next, changed } = mergePatch(
      stale,
      { url: stale.url, reports: [[600, NOW - 30, B]] },
      { multiplier: 1.1, now: NOW },
    )
    expect(next).toMatchObject({ state: 'online', seenBy: 1 })
    expect(next.reports).toHaveLength(2)
    expect(changed).toEqual(['state', 'seenBy'])
  })

  it('publishes and parses the monitor frequencies, dropping bad entries', () => {
    const attr = monitorFreqs([
      { pubkey: 'a'.repeat(64), frequency: 3600 },
      { pubkey: 'b'.repeat(64), frequency: null },
      { pubkey: 'nope', frequency: 60 },
    ])
    expect(attr).toBe(`${A}:3600`)
    expect([...parseFreqs(`${attr},${B}:0,zz:5,${B}:99999999,${B}:600`)]).toEqual([
      [A, 3600],
      [B, 600],
    ])
    expect(parseFreqs(undefined).size).toBe(0)
  })
})

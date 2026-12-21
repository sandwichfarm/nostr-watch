import { describe, expect, it } from 'vitest'
import {
  fmtN,
  freqLabel,
  monitorState,
  monitorStats,
  monitorTitle,
  relaysSeenBy,
  scheduleCells,
  SCHED_TITLE,
  shortKey,
  isActiveMonitor,
} from './monitor-view'

describe('monitorState', () => {
  const now = 1_000_000
  it('is on schedule within frequency × the multiplier (default 1.1), behind for one more window, then overdue', () => {
    expect(monitorState({ lastReport: now - 3600, frequency: 3600 }, now).key).toBe('on')
    expect(monitorState({ lastReport: now - 3960, frequency: 3600 }, now)).toEqual({
      key: 'on',
      label: 'on schedule',
      cls: 'online',
    })
    expect(monitorState({ lastReport: now - 3961, frequency: 3600 }, now)).toEqual({
      key: 'behind',
      label: 'behind',
      cls: 'stale',
    })
    expect(monitorState({ lastReport: now - 7920, frequency: 3600 }, now).key).toBe('behind')
    expect(monitorState({ lastReport: now - 7921, frequency: 3600 }, now)).toEqual({
      key: 'overdue',
      label: 'overdue',
      cls: 'offline',
    })
  })
  it('follows the visitor’s multiplier', () => {
    expect(monitorState({ lastReport: now - 5000, frequency: 3600 }, now, 1.5).key).toBe('on')
    expect(isActiveMonitor({ lastReport: now - 5000, frequency: 3600 }, now, 1.5)).toBe(true)
    expect(isActiveMonitor({ lastReport: now - 5000, frequency: 3600 }, now)).toBe(false)
  })
  it('says plainly when no report was seen; without a frequency a monitor is never on schedule', () => {
    expect(monitorState({ lastReport: null, frequency: 60 }, now)).toEqual({
      key: 'silent',
      label: 'no reports seen',
      cls: 'dead',
    })
    expect(monitorState({ lastReport: now - 10, frequency: null }, now).key).toBe('overdue')
    expect(monitorState({ lastReport: now - 10, frequency: 0 }, now).key).toBe('overdue')
    // a report newer than the snapshot (read live) is fresh
    expect(monitorState({ lastReport: now + 900, frequency: 60 }, now).key).toBe('on')
  })
})

describe('labels', () => {
  it('formats frequencies like the mockup', () => {
    expect(freqLabel(14400)).toBe('4h')
    expect(freqLabel(86400)).toBe('1d')
    expect(freqLabel(5400)).toBe('1.5h')
    expect(freqLabel(900)).toBe('15m')
    expect(freqLabel(20)).toBe('1m')
    expect(freqLabel(null)).toBe('—')
    expect(freqLabel(-1)).toBe('—')
  })
  it('shortens keys and formats numbers', () => {
    expect(shortKey('npub1nwza2nxyhjyx6crc97qdvahyr0rr0mf7e3ea9w664wkufxwk5dqqt8x00m')).toBe(
      'npub1nwza2…x00m',
    )
    expect(shortKey('')).toBe('—')
    expect(fmtN(1294)).toBe('1,294')
    expect(fmtN(null)).toBe('—')
    expect(fmtN(Number.NaN)).toBe('—')
    const pk = 'a'.repeat(64)
    expect(monitorTitle({ name: 'seoul', pubkey: pk, path: '/monitors/npub1x/' })).toBe('seoul')
    expect(monitorTitle({ name: null, pubkey: pk, path: '/monitors/npub10xlxvaqqqqge6d/' })).toBe(
      'npub10xlxv…ge6d',
    )
    expect(monitorTitle({ name: null, pubkey: pk, path: '/elsewhere/' })).toBe('aaaaaaaaaaaa…')
  })
})

describe('monitorStats', () => {
  const pk = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  const relay = (url: string, net: number | null, mine: number | null | undefined) => ({
    url,
    geo: null,
    rtt: { open: net },
    observations: [...(mine === undefined ? [] : [{ monitor: pk, open: mine }]), { monitor: other, open: 1 }],
  })
  it('counts the relays it reported, their median open and how many open RTTs agree with the network', () => {
    const s = monitorStats(
      [
        relay('wss://a/', 100, 120), // agrees
        relay('wss://b/', 100, 300), // off by 200%
        relay('wss://c/', null, 90), // no network value: not compared
        relay('wss://d/', 100, null), // no own value: not compared
        relay('wss://e/', 100, undefined), // not reported by it
      ],
      pk,
    )
    expect(s.seen.map((r) => r.url)).toEqual(['wss://a/', 'wss://b/', 'wss://c/', 'wss://d/'])
    expect(s.opens).toEqual([90, 120, 300])
    expect(s.median).toBe(120)
    expect(s.openBins).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) // +20% and +200%
  })
  it('reads a monitor outside the build’s set from its own reports, not from the relays’ observations', () => {
    const relays = [
      relay('wss://a/', 100, undefined),
      relay('wss://b/', 100, undefined),
      relay('wss://c/', 100, undefined),
    ]
    const s = monitorStats(relays, pk, [
      ['wss://a/', 120], // agrees
      ['wss://b/', 300], // off by 200%
      ['wss://unlisted/', 50], // a relay the snapshot doesn't list
    ])
    expect(s.seen.map((r) => r.url)).toEqual(['wss://a/', 'wss://b/'])
    expect(s.opens).toEqual([120, 300])
    expect(s.openBins).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) // +20% and +200%
  })
  it('counts relays from the build’s tally when there is one; unknown is null, never 0', () => {
    expect(relaysSeenBy({ relaysSeen: 0, relaysReported: 1324 })).toBe(1324)
    expect(relaysSeenBy({ relaysSeen: 0, relaysReported: null })).toBeNull()
    expect(relaysSeenBy({ relaysSeen: 5 })).toBe(5)
    // no report was read (a snapshot from the API alone has a last report time, but no counts)
    expect(relaysSeenBy({ relaysSeen: 0 })).toBeNull()
  })
  it('has no median or agreement without relays', () => {
    expect(monitorStats([], pk)).toEqual({ seen: [], opens: [], median: null, openBins: null })
  })
})

describe('scheduleCells', () => {
  it('judges only the newest expected report and leaves the history unknown', () => {
    const on = scheduleCells('on')
    expect(on).toHaveLength(24)
    expect(on.slice(0, 22).every((c) => c === 'unk')).toBe(true)
    expect(on.slice(22)).toEqual(['', 'now'])
    expect(scheduleCells('behind').at(-2)).toBe('late')
    expect(scheduleCells('overdue').at(-2)).toBe('miss')
    expect(scheduleCells('silent', 3)).toEqual(['unk', 'miss', 'now'])
    expect(SCHED_TITLE.unk).toMatch(/no data yet/)
  })
})

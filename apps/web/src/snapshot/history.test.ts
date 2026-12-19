import { describe, expect, it } from 'vitest'
import { deriveHistory, RSTATE_CLIENT, transition, upIntervals, type HistoryInput } from './history.ts'
import { relayUrlKey } from './aggregate.ts'
import type { RawEvent } from './schema.ts'

const A = 'a'.repeat(64) // hourly monitor (relaymon-style 1066)
const R = 'e'.repeat(64) // rstate announcer
const DAY = 86400
const NOW = 1_800_000_000 - (1_800_000_000 % DAY) + 12 * 3600 // noon UTC
let n = 0
const ev = (pubkey: string, at: number, tags: string[][], kind = 1066): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey,
  created_at: at,
  kind,
  tags,
  content: '',
  sig: '',
})
const beat = (pk: string, url: string, at: number, rtt: number, extra: string[][] = []) =>
  ev(pk, at, [['r', url], ['T', '1h'], ['rtt-open', String(rtt)], ...extra])

const input = (events: RawEvent[], over: Partial<HistoryInput> = {}): HistoryInput => ({
  events,
  frequency: new Map([
    [A, 3600],
    [R, 3600],
  ]),
  multiplier: 1.1,
  now: NOW,
  reportedAt: new Map(),
  key: relayUrlKey,
  ...over,
})

describe('transition', () => {
  it('normalises relaymon (init/up/down) and rstate (online/offline) values', () => {
    expect(transition(ev(A, 1, [['O', 'init']]))).toBe('up')
    expect(transition(ev(A, 1, [['O', 'up']]))).toBe('up')
    expect(transition(ev(A, 1, [['O', 'online']]))).toBe('up')
    expect(transition(ev(A, 1, [['O', 'down']]))).toBe('down')
    expect(transition(ev(A, 1, [['O', 'offline']]))).toBe('down')
    expect(transition(ev(A, 1, [['rtt-open', '5']]))).toBeNull()
  })
})

describe('upIntervals (time-weighted, ends at the monitor window)', () => {
  const w = 3960
  it('a down transition means it was up before; an up ends when reports stop + window', () => {
    const iv = upIntervals(
      [
        { at: 1000, to: 'down' },
        { at: 2000, to: 'up' },
      ],
      0,
      10_000,
      5000,
      w,
    )
    expect(iv).toEqual([
      [0, 1000],
      [2000, 5000 + w],
    ])
  })
  it('ongoing up while the monitor still reports runs to now', () => {
    expect(upIntervals([{ at: 100, to: 'up' }], 0, 1000, 990, w)).toEqual([[100, 1000]])
  })
  it('no transitions: up only while its reports are fresh; nothing known without reports', () => {
    expect(upIntervals([], 0, 100_000, 50_000, w)).toEqual([[0, 50_000 + w]])
    expect(upIntervals([], 0, 100_000, null, w)).toEqual([])
  })
  it('ignores transitions before the range except to set the starting state', () => {
    expect(upIntervals([{ at: -5, to: 'down' }], 0, 100, 50, w)).toEqual([])
  })
})

describe('deriveHistory from raw 1066', () => {
  const url = 'wss://one.example/'
  // hourly heartbeats over the last 26 h; down from -10h to -8h (two transitions)
  const beats: RawEvent[] = []
  for (let h = 26; h >= 1; h--) {
    const at = NOW - h * 3600 + 30
    if (h <= 10 && h > 8) continue
    beats.push(beat(A, url, at, 100 + (26 - h) * 10))
  }
  const down = ev(A, NOW - 10 * 3600, [
    ['r', url],
    ['O', 'down'],
    ['retry', '1'],
  ])
  const up = ev(A, NOW - 8 * 3600, [
    ['r', url],
    ['O', 'up'],
    ['rtt-open', '150'],
  ])
  const events = [...beats, down, up]
  const h = deriveHistory(input(events))
  const one = h.relays.get('wss://one.example')!

  it('labels the source and the monitors used', () => {
    expect(h.source).toBe('nip66')
    expect(h.monitors).toEqual([A])
  })

  it('uptime: time-weighted over the monitor’s coverage, 2 h down', () => {
    const covered = NOW - Math.min(...events.map((e) => e.created_at))
    expect(one.uptime30d).toBeCloseTo(((covered - 2 * 3600) / covered) * 100, 1)
  })

  it('uptime days: unknown before the monitor’s history starts, today partially down', () => {
    expect(one.uptimeDays).toHaveLength(30)
    expect(one.uptimeDays!.slice(0, 28).every((d) => d === null)).toBe(true)
    const today = one.uptimeDays![29]!
    expect(today).toBeCloseTo(1 - 2 / 12, 2) // noon: 12 h elapsed, 2 h down
  })

  it('a relay first seen mid-range is unknown before its first event, not down (lost or no history)', () => {
    // the monitor's history reaches 20 days back (another relay), but this one's starts with an `up` 10 days ago
    const late = 'wss://late.example/'
    const h2 = deriveHistory(
      input([
        beat(A, url, NOW - 20 * DAY, 100),
        ev(A, NOW - 10 * DAY, [
          ['r', late],
          ['O', 'up'],
        ]),
        beat(A, late, NOW - 600, 90),
      ]),
    )
    const r = h2.relays.get('wss://late.example')!
    expect(r.uptime30d).toBe(100)
    expect(r.uptimeDays!.slice(0, 19).every((d) => d === null)).toBe(true)
    expect(r.uptimeDays!.slice(20).every((d) => d === 1)).toBe(true)
  })

  it('a relay that never changed state is up for the monitor’s whole coverage, not only its recent heartbeats', () => {
    const r = (first: RawEvent) =>
      deriveHistory(
        input([beat(A, url, NOW - 20 * DAY, 100), first, beat(A, 'wss://b.example/', NOW - 600, 90)]),
      ).relays.get('wss://b.example')!.uptimeDays!
    const b: string[] = ['r', 'wss://b.example/']
    // a heartbeat: no transition since the monitor's first event, so it was up all along
    const steady = r(beat(A, 'wss://b.example/', NOW - DAY, 90))
    expect(steady.slice(0, 9).every((d) => d === null)).toBe(true)
    expect(steady.slice(10).every((d) => d === 1)).toBe(true)
    // a `down` two days ago: up until then, down since
    const went = r(ev(A, NOW - 2 * DAY, [b, ['O', 'down']]))
    expect(went.slice(10, 27).every((d) => d === 1)).toBe(true)
    expect(went[28]).toBe(0)
    // first seen, or a failed heartbeat: nothing is known before it
    for (const e of [ev(A, NOW - DAY, [b, ['O', 'init']]), ev(A, NOW - DAY, [b, ['retry', '3']])])
      expect(
        r(e)
          .slice(0, 28)
          .every((d) => d === null),
      ).toBe(true)
  })

  it('rtt series on the monitor’s own hourly slots, the slot in progress left out', () => {
    const s = one.rttSeries[0]!
    expect(s).toMatchObject({ monitor: A, step: 3600 })
    expect(s.points).toHaveLength(24)
    expect(s.points.filter((p) => p === null)).toHaveLength(2) // the two hours it was down
    expect(one.rttDelta24h).toBeGreaterThan(0)
  })

  it('network trend from the busiest monitor’s heartbeats', () => {
    expect(h.trendSource).toBe('nip66')
    expect(h.trends!.step).toBe(3600)
    expect(h.trends!.online.filter((v) => v === 1).length).toBeGreaterThan(20)
    expect(h.trends!.medianOpen.some((v) => v !== null)).toBe(true)
  })

  it('a monitor that never announced (no frequency) contributes nothing', () => {
    const x = deriveHistory(input(events.map((e) => ({ ...e, pubkey: 'f'.repeat(64) }))))
    expect(x.relays.size).toBe(0)
    expect(x.source).toBe('none')
    expect(x.trends).toBeNull()
  })

  it('future-dated events beyond the skew tolerance are ignored', () => {
    const x = deriveHistory(input([beat(A, url, NOW + 3600, 5), beat(A, url, NOW + 7200, 5)]))
    expect(x.relays.size).toBe(0)
  })

  it('a slower monitor uses its own (wider) slots', () => {
    const slow = new Map([[A, 21600]])
    const x = deriveHistory(input(events, { frequency: slow }))
    expect(x.relays.get('wss://one.example')!.rttSeries[0]!.step).toBe(21600)
  })
})

describe('rstate aggregate events win over raw 1066', () => {
  const url = 'wss://two.example'
  const raw = [beat(A, url, NOW - 7200, 100), beat(A, url, NOW - 3600 * 3, 90)]
  const agg = [
    beat(R, url, NOW - 7200, 300, [['client', RSTATE_CLIENT]]),
    beat(R, url, NOW - 3600 * 3, 310, [['client', RSTATE_CLIENT]]),
  ]
  const snaps = [3, 2].map((h) =>
    ev(
      R,
      NOW - h * 3600 + 10,
      [
        ['status', 'online', String(1500 + h)],
        ['client', RSTATE_CLIENT],
      ],
      1166,
    ),
  )
  it('uses the rstate events and labels them', () => {
    const h = deriveHistory(input([...raw, ...agg, ...snaps]))
    expect(h.source).toBe('rstate-events')
    expect(h.monitors).toEqual([R])
    expect(h.relays.get('wss://two.example')!.rttSeries[0]!.monitor).toBe(R)
  })
  it('network trends from 1166 status/online', () => {
    const h = deriveHistory(input([...raw, ...agg, ...snaps]))
    expect(h.trendSource).toBe('rstate-events')
    expect(h.trends!.online.filter((v) => v !== null)).toEqual([1503, 1502])
  })
  it('an empty history is "none", with no trends', () => {
    const h = deriveHistory(input([]))
    expect(h).toMatchObject({ source: 'none', trendSource: 'none', trends: null })
  })
})

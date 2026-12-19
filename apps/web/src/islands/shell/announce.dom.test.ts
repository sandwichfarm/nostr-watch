import { beforeEach, describe, expect, it } from 'vitest'
import {
  appAnnouncer,
  createAnnouncer,
  detail,
  region,
  REGION_ID,
  summary,
  type AnnounceLevel,
} from './announce.ts'

const text = () => document.getElementById(REGION_ID)?.textContent ?? null

describe('live announcements', () => {
  let level: AnnounceLevel
  let t: number
  let timers: { fn: () => void; at: number }[]
  const make = () =>
    createAnnouncer({
      level: () => level,
      now: () => t,
      throttleMs: 5000,
      timer: (fn, ms) => timers.push({ fn, at: t + ms }),
    })
  const advance = (ms: number) => {
    t += ms
    for (const x of timers.splice(0))
      if (x.at <= t) x.fn()
      else timers.push(x)
  }
  beforeEach(() => {
    document.body.innerHTML = ''
    level = 'polite'
    t = 10_000
    timers = []
  })

  it('one visually hidden polite region per page, built without markup', () => {
    const a = region(document)
    expect(region(document)).toBe(a)
    expect(a.getAttribute('aria-live')).toBe('polite')
    expect(a.getAttribute('aria-atomic')).toBe('true')
    expect(a.className).toBe('sr-only')
    expect(document.querySelectorAll(`#${REGION_ID}`)).toHaveLength(1)
  })

  it('summarises a batch: relays updated, went offline, came online', () => {
    expect(
      summary([
        { host: 'a', state: 'online', was: 'online' },
        { host: 'b', state: 'offline', was: 'online' },
        { host: 'c', state: 'online', was: 'offline' },
        { host: 'a', state: 'online', was: 'online' },
      ]),
    ).toBe('3 relays updated · 1 went offline · 1 came online')
    expect(summary([{ host: 'a' }])).toBe('1 relay updated')
    expect(detail({ host: 'relay.damus.io', state: 'online', open: 120.4 })).toBe(
      'relay.damus.io: online, open 120 ms',
    )
    expect(detail({ host: 'x' })).toBe('x updated')
  })

  it('off says nothing', () => {
    level = 'off'
    make().report([{ host: 'a', state: 'online' }])
    advance(10_000)
    expect(text()).toBeNull()
  })

  it('summary: one announcement at most every 5 s, gathering what arrived meanwhile', () => {
    const a = make()
    a.report([{ host: 'a', state: 'online' }])
    expect(text()).toBe('1 relay updated')
    a.report([{ host: 'b', state: 'offline', was: 'online' }])
    a.report([{ host: 'c', state: 'online' }])
    expect(text()).toBe('1 relay updated')
    expect(timers).toHaveLength(1)
    advance(4999)
    expect(text()).toBe('1 relay updated')
    advance(1)
    expect(text()).toBe('2 relays updated · 1 went offline')
    a.report([])
    expect(timers).toHaveLength(0)
  })

  it('every change: each batch as it lands', () => {
    level = 'all'
    const a = make()
    a.report([{ host: 'a', state: 'online', open: 80 }])
    expect(text()).toBe('a: online, open 80 ms')
    a.report([
      { host: 'b', state: 'offline' },
      { host: 'c', state: 'online', open: 90 },
    ])
    expect(text()).toBe('b: offline; c: online, open 90 ms')
  })

  it('reads the level from the prefs store at each report', () => {
    let v: unknown = 'off'
    const a = appAnnouncer(() => v)
    a.report([{ host: 'a', state: 'online' }])
    expect(text()).toBeNull()
    v = 'all'
    a.report([{ host: 'a', state: 'online' }])
    expect(text()).toBe('a: online')
  })
})

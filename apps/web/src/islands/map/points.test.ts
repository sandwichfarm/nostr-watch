import { describe, expect, it } from 'vitest'
import { monitorPoints, relayPoints } from './points.ts'
import { relayKey } from '../../sources/contract.ts'

const relay = (url: string, geo: [number, number] | null, extra = {}) => ({
  url,
  host: url.replace(/^wss:\/\//, '').replace(/\/$/, ''),
  geo,
  state: 'online',
  seenBy: 1,
  lastSeen: 1_800_000_000,
  rtt: { open: 120.4 },
  cc: 'DE',
  ...extra,
})

describe('relayPoints', () => {
  it('places located relays, rings the ones seen live and links each to its page', () => {
    const rows = [
      relay('wss://a.example/', [52, 13]),
      relay('wss://b.example/', null),
      relay('wss://c.example/', [1, 2], {
        rtt: { open: null },
        cc: null,
        lastSeen: 0,
        seenBy: 3,
        state: 'offline',
      }),
    ]
    const pts = relayPoints(
      rows,
      new Set([relayKey('wss://a.example/')]),
      (u) => (u.includes('a.') ? '#fff' : null),
      1_800_000_060_000,
    )
    expect(pts.map((p) => p.id)).toEqual([relayKey('wss://a.example/'), relayKey('wss://c.example/')])
    const [a, c] = pts
    expect(a.seen).toBe(true)
    expect(a.xy).toEqual([193, 38])
    expect(a.data).toMatchObject({
      cls: 'online',
      color: '#fff',
      href: '/relays/wss/a.example/',
      title: 'a.example',
      shape: 'dot',
    })
    expect(a.data.lines).toEqual(['online · seen by 1 monitor', 'open 120 ms', 'DE', 'last report 1m ago'])
    expect(c.seen).toBe(false)
    expect(c.data.color).toBeNull()
    expect(c.data.lines).toEqual(['offline · seen by 3 monitors'])
  })
})

describe('monitorPoints', () => {
  it('judges schedules, rings active monitors and notes the ones in use', () => {
    const at = 1_800_000_000
    const m = (pubkey: string, extra = {}) => ({
      pubkey,
      name: null,
      path: `/monitors/npub1${pubkey.slice(0, 10)}/`,
      frequency: 3600,
      relaysSeen: 1,
      lastReport: at - 60,
      geo: [0, 0] as [number, number],
      ...extra,
    })
    const pts = monitorPoints(
      [
        m('a'.repeat(64)),
        m('b'.repeat(64), { frequency: null, lastReport: null, relaysSeen: 2 }),
        m('c'.repeat(64), { geo: null }),
      ],
      at,
      new Set(['a'.repeat(64)]),
    )
    expect(pts).toHaveLength(2)
    expect(pts[0].seen).toBe(true)
    expect(pts[0].kind).toBe('monitor')
    expect(pts[0].data.shape).toBe('square')
    expect(pts[0].data.lines).toEqual([
      'on schedule',
      'reports every 1h',
      '1 relay seen',
      'last report 1m ago',
      'in use for live data',
    ])
    expect(pts[1].seen).toBe(false)
    expect(pts[1].data.lines).toEqual(['no reports in window', '2 relays seen'])
    // a page's own judgement wins
    const own = monitorPoints([m('d'.repeat(64))], at, undefined, () => ({
      key: 'overdue',
      label: 'overdue',
      cls: 'offline',
    }))
    expect(own[0].data.cls).toBe('offline')
    expect(own[0].seen).toBe(false)
  })
})

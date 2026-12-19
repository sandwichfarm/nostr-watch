import { describe, expect, it } from 'vitest'
import {
  agoS,
  clock,
  homeCounts,
  hostOf,
  monitorNames,
  offlineRelays,
  recentReports,
  scheduleCounts,
  seenBy,
} from './home-view.ts'
import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts' // test data only

const pk = (c: string) => c.repeat(64)
const relay = (host: string, over: Partial<SnapshotRelay> = {}): SnapshotRelay =>
  ({
    url: `wss://${host}/`,
    host,
    state: 'online',
    cc: null,
    lastSeen: 1000,
    observations: [],
    ...over,
  }) as SnapshotRelay
const mon = (c: string, over: Record<string, unknown> = {}) =>
  ({
    pubkey: pk(c),
    name: null,
    nostrwatch: false,
    frequency: 3600,
    lastReport: null,
    ...over,
  }) as Snapshot['monitors'][number]

describe('home view', () => {
  it('formats the clock in UTC and ages as the mockup does', () => {
    expect(clock(1797503944)).toBe('10:39:04')
    expect(agoS(null)).toBe('—')
    expect(agoS(Number.NaN)).toBe('—')
    expect(agoS(-5)).toBe('0s ago')
    expect(agoS(59)).toBe('59s ago')
    expect(agoS(600)).toBe('10m ago')
    expect(agoS(7200)).toBe('2h ago')
    expect(agoS(3 * 86400)).toBe('3d ago')
  })

  it('takes a host from a relay URL', () => {
    expect(hostOf('wss://relay.example/')).toBe('relay.example')
    expect(hostOf('ws://a.example/inbox')).toBe('a.example/inbox')
  })

  it('names at most two monitors, the reporter first, skipping unnamed ones and repeats', () => {
    const names = new Map([
      [pk('a'), 'amsterdam'],
      [pk('b'), 'mumbai'],
      [pk('c'), 'seoul'],
    ])
    expect(seenBy(pk('b'), [pk('d'), pk('b'), pk('a'), pk('c')], names)).toEqual(['mumbai', 'amsterdam'])
    expect(seenBy(pk('d'), [], names)).toEqual([])
  })

  it('seeds the live strip with the newest report per relay, newest first', () => {
    const snap = {
      monitors: [mon('a', { name: 'amsterdam' }), mon('b', { name: 'mumbai' }), mon('c')],
      relays: [
        relay('one.example', {
          observations: [
            { monitor: pk('a'), open: 100, read: null, write: null, at: 50 },
            { monitor: pk('b'), open: 300, read: null, write: null, at: 90 },
          ],
        }),
        relay('two.example', {
          state: 'stale',
          observations: [{ monitor: pk('c'), open: null, read: null, write: null, at: 70 }],
        }),
        relay('three.example', { observations: [] }),
        relay('four.example', {
          observations: [{ monitor: pk('a'), open: 5, read: null, write: null, at: 70 }],
        }),
      ],
    }
    const feed = recentReports(snap, 6)
    expect(feed.map((e) => e.host)).toEqual(['one.example', 'four.example', 'two.example'])
    expect(feed[0]).toEqual({
      at: 90,
      url: 'wss://one.example/',
      host: 'one.example',
      state: 'online',
      open: 300,
      seenBy: ['mumbai', 'amsterdam'],
    })
    expect(feed[2]).toMatchObject({ state: 'stale', open: null, seenBy: [] })
    expect(recentReports(snap, 1)).toHaveLength(1)
    expect(monitorNames(snap).size).toBe(2)
  })

  it('lists the first offline relays with their age as of the snapshot', () => {
    const snap = {
      meta: { snapshotAt: 10_000 } as Snapshot['meta'],
      relays: [
        relay('a.example', { state: 'offline', lastSeen: 10_000 - 7200 }),
        relay('b.example'),
        ...['c', 'd', 'e', 'f'].map((h) => relay(`${h}.example`, { state: 'offline', lastSeen: 9_000 })),
      ],
    }
    const off = offlineRelays(snap)
    expect(off).toHaveLength(4)
    expect(off[0]).toEqual({ url: 'wss://a.example/', host: 'a.example', ago: '2h ago' })
  })

  it('counts countries and the nostr.watch monitors', () => {
    const c = homeCounts({
      relays: [relay('a', { cc: 'DE' }), relay('b', { cc: 'de' }), relay('c', { cc: 'us' }), relay('d')],
      monitors: [mon('a', { nostrwatch: true }), mon('b')],
    })
    expect(c).toEqual({ countries: 2, nostrwatch: 1, announced: 2 })
    // with the configured default set (which can hold monitors outside the fleet, e.g. Fisherman)
    expect(
      homeCounts(
        { relays: [], monitors: [mon('a', { nostrwatch: true }), mon('b')] },
        new Set([mon('a').pubkey, mon('b').pubkey]),
      ).nostrwatch,
    ).toBe(2)
  })

  it('judges the nostr.watch monitors’ schedule as of the snapshot', () => {
    const at = 100_000
    const s = scheduleCounts(
      {
        monitors: [
          mon('a', { nostrwatch: true, lastReport: at - 100 }),
          mon('b', { nostrwatch: true, lastReport: at - 3600 * 1.5 }),
          mon('c', { nostrwatch: true, lastReport: at - 3600 * 5 }),
          mon('d', { nostrwatch: true, lastReport: null }),
          mon('e', { nostrwatch: false, lastReport: at }),
        ],
      },
      at,
    )
    expect(s).toEqual({ on: 1, behind: 1, overdue: 2 })
    const d = scheduleCounts(
      { monitors: [mon('e', { nostrwatch: false, lastReport: at })] },
      at,
      new Set([mon('e').pubkey]),
    )
    expect(d).toEqual({ on: 1, behind: 0, overdue: 0 })
  })
})

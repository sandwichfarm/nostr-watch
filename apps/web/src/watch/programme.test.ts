import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import { watchSeed } from './seed.ts'
import { Programme } from './programme.ts'
import { placeRelay, type WatchEvent, type WatchSeed } from './model.ts'
import { diff, displayUrl, marker, networkName, present } from './presentation.ts'
import { trajectory } from './stars.ts'

const zero = '0'.repeat(64)
const owner = 'a'.repeat(64)
const london = { name: 'London', key: zero, geo: [51, 0] as [number, number] }
const unknown = { name: 'Unknown', key: '1'.repeat(64), geo: null }
const known = {
  url: 'wss://known.example',
  geo: [50, 10] as [number, number],
  network: 'clearnet',
  operator: owner,
  cc: 'DE',
  family: 'strfry',
  version: '1',
}
const hidden = placeRelay({ ...known, url: 'ws://example.onion', operator: null })
const change = { url: known.url, field: 'version' as const, monitor: zero, from: '0', to: '1', at: 10 }
const seed: WatchSeed = {
  at: 12,
  network: {
    relays: 2,
    online: 1,
    offline: 1,
    stale: 0,
    monitors: 2,
    operators: 1,
    software: 1,
    medianOpen: 10,
  },
  monitors: [london, unknown],
  operators: { [owner]: 'Alice' },
  relays: [known, hidden],
  software: [{ family: 'strfry', url: null, versions: { '1': 2 }, relays: 2 }],
  changes: [change, { ...change, field: 'name', from: null, to: 'Relay' }],
  observations: [
    [0, 0, 10, 40],
    [0, 1, 11, 101],
    [1, 1, 12, null],
  ],
}
const check: WatchEvent = { kind: 'check', at: 20, relay: known, monitor: london, ms: 99 }

describe('Watch replay and its relationship to the live queues', () => {
  it('serializes the build snapshot as normalized relay and monitor indices', () => {
    const snapshot = getSnapshot()
    const compact = watchSeed(snapshot)
    expect(compact.observations.length).toBeGreaterThan(0)
    for (const [i, j] of compact.observations) {
      expect(compact.relays[i].url).not.toMatch(/\/$/)
      expect(compact.monitors[j].key).toMatch(/^[a-f0-9]{64}$/)
    }
    expect(compact.software).toEqual(snapshot.software)
    expect(new Programme(compact, []).director.next()).toBeNull()
  })

  it('restricts every view, the overview, replay, and satellite picks to the enabled monitors', () => {
    const p = new Programme(seed, [zero])
    expect(p.overview).toMatchObject({ relays: 1, checks: 1, operators: 1, median: 40 })
    expect(p.stations).toEqual([london])
    expect(p.points).toEqual([known.geo])
    expect(p.groups('sweep')).toEqual([zero])
    expect(p.satellite(0)).toBeNull()
    expect(p.show('update').events[0].changes).toHaveLength(2)
    expect(p.show('init').events).toEqual([])
    expect(p.director.next()).toBeNull()
    const remote = new Programme(seed, [unknown.key])
    expect(remote.show('update').events).toEqual([])
    expect(remote.satellite(2)?.events[0].relay).toEqual(hidden)
    expect(remote.overview.networks).toContainEqual({ name: 'tor', seen: 1, total: 1 })
  })

  it('keeps monitor traces and median RTT together per URL, then replays the last real batch', () => {
    const p = new Programme(seed, [])
    const replay = present(seed, p.show('checks'))
    expect(replay).toMatchObject({ replay: true, monitors: 2, relays: 1, operator: 'Alice' })
    expect(replay.rows[0]).toMatchObject({
      ms: 71,
      place: 'Germany',
      monitors: [marker(london), marker(unknown)],
    })
    expect(marker(london).tone).toBe('#f25f5f')
    expect(marker(unknown).tone).not.toBe(marker(london).tone)
    p.enqueue(check)
    expect(p.show('checks', owner)).toMatchObject({ replay: false, events: [check] })
    expect(p.director.next('checks')).toBe('sweep')
    expect(p.show('checks')).toMatchObject({ replay: true, events: [check] })
    expect(p.show('sweep').events).toHaveLength(1)
    expect(p.director.next()).toBeNull()
  })

  it('samples a sweep across locations and orbit without reducing the aggregate', () => {
    const p = new Programme(seed, [])
    for (const cc of ['CA', 'GB', 'JP', 'FR', 'BR', 'US'])
      p.enqueue({
        ...check,
        monitor: unknown,
        relay: { ...known, cc, url: 'wss://' + cc.toLowerCase() + '.example' },
      })
    p.enqueue({ ...check, relay: hidden, monitor: unknown, ms: null })
    const sweep = present(seed, p.show('sweep'))
    expect(sweep).toMatchObject({ relays: 7, countries: 6, operators: 1, monitor: marker(unknown) })
    expect(sweep.rows).toHaveLength(5)
    expect(sweep.rows[4]).toMatchObject({ network: 'tor', geo: null, cc: null, place: 'Tor', ms: null })
  })

  it('counts unique deployments against the union of known family members and new URLs', () => {
    const p = new Programme(seed, [])
    for (const url of [known.url, 'wss://new.example'])
      p.enqueue({ ...check, relay: { ...known, url, version: '2' } })
    const version = present(seed, p.show('version'))
    expect(version).toMatchObject({ family: 'strfry', version: '2', total: 3, relays: 2 })
    expect(version.percent).toBeCloseTo(200 / 3)
    expect(version.versionPoints).toEqual([known.geo, known.geo])
  })

  it('represents missing deltas, unset fields and supported NIPs distinctly', () => {
    expect(diff({ ...change, from: undefined, to: undefined })).toEqual({ before: '', after: '' })
    expect(diff({ ...change, to: null })).toEqual({ before: '0', after: 'Unset' })
    expect(diff({ ...change, field: 'nips', added: [1, 42], removed: [77] })).toEqual({
      before: 'NIP-77',
      after: 'NIP-1, NIP-42',
    })
    expect(displayUrl('wss://' + zero + '.onion/')).toMatch(/^0+…0+\.onion$/)
    expect(networkName('i2p')).toBe('I2P')
    expect(networkName('fips')).toBe('FIPS')
  })

  it('derives distinct shooting stars from URLs and keeps the entire trajectory in view', () => {
    expect(trajectory(known.url)).toEqual(trajectory(known.url))
    expect(trajectory(known.url)).not.toEqual(trajectory(hidden.url))
    for (let i = 0; i < 100; i++) {
      const { x, y, dx, dy } = trajectory('wss://s' + i + '.example')
      for (const edge of [x, y, x + dx, y + dy]) expect(edge).toBeGreaterThan(0)
      expect(Math.max(x, y, x + dx, y + dy)).toBeLessThan(1)
    }
  })
})

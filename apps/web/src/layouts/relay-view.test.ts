import { describe, expect, it } from 'vitest'
import { getSnapshot } from '../data/snapshot.ts'
import type { Snapshot, SnapshotRelay } from '../snapshot/schema.ts'
import {
  checkStrip,
  checkSummary,
  distanceRows,
  fmtN,
  heroOf,
  km,
  monitorName,
  monRows,
  nipHref,
  outlier,
  peersOf,
  reportingMonitors,
  spread,
  upperMedian,
} from './relay-view.ts'

const snap = getSnapshot()
const located = snap.relays.find((r) => r.geo && r.observations.length > 1)!
const pk = (c: string) => c.repeat(64)

function bare(over: Partial<SnapshotRelay> = {}): SnapshotRelay {
  return {
    ...located,
    url: 'wss://bare.example/',
    host: 'bare.example',
    cc: null,
    isp: null,
    asn: null,
    operator: null,
    geo: null,
    software: { url: null, family: null, version: null },
    rtt: { open: null, read: null, write: null },
    observations: [],
    seenBy: 3,
    ...over,
  }
}

describe('relay view models', () => {
  it('formats and summarises numbers as the mockup does', () => {
    expect(fmtN(1234.4)).toBe('1,234')
    expect(fmtN(null)).toBe('—')
    expect(fmtN(Number.NaN)).toBe('—')
    expect(upperMedian([3, null, 1, 2, 4])).toBe(3)
    expect(upperMedian([null])).toBeNull()
    expect(spread([5, 1, null, 9])).toBe(8)
    expect(spread([5])).toBe(0)
    expect(outlier(100, 50)).toBe(true)
    expect(outlier(60, 50)).toBe(false)
    expect(outlier(60, null)).toBe(false)
    expect(monitorName(undefined, pk('a'))).toBe('aaaaaaaaaaaa')
    expect(monitorName({ pubkey: pk('a'), name: 'sydney' }, pk('a'))).toBe('sydney')
    expect(nipHref(11)).toMatch(/^\/relays\/\?f=/)
  })

  it('builds the hero line, with unknowns spelled out', () => {
    const h = heroOf(located, snap)
    expect(h.monitors).toBe(snap.monitors.length)
    expect(h.reported).toBeGreaterThan(0)
    const b = heroOf(bare(), snap)
    expect(b).toMatchObject({ place: 'location unknown', operator: null, software: null, reported: 3 })
    const op = heroOf(
      bare({
        operator: pk('b'),
        cc: 'DE',
        isp: 'Host',
        asn: 'AS1 Host',
        software: { url: null, family: 'strfry', version: null },
      }),
      snap,
    )
    expect(op.place).toBe('de · Host · AS1')
    expect(op.operator?.href).toMatch(/^\/operators\//)
    expect(op.software).toEqual({ href: expect.stringMatching(/strfry/), label: 'strfry' })
  })

  it('ranks monitors fastest first and keeps or drops the silent ones', () => {
    const obs = [
      { monitor: pk('1'), open: 200, read: null, write: null, at: 10 },
      { monitor: pk('2'), open: 50, read: 20, write: null, at: 11 },
      { monitor: pk('3'), open: null, read: 10, write: null, at: 12 },
    ]
    const r = bare({ observations: obs })
    const rows = monRows(r, snap, 'open')
    expect(rows.map((x) => x.value)).toEqual([50, 200, null])
    expect(rows[1]!.pct).toBe(100)
    expect(rows[2]!.pct).toBe(0)
    expect(monRows(r, snap, 'open', false)).toHaveLength(2)
    const sums = checkSummary(r)
    expect(sums[0]).toMatchObject({ k: 'open', tone: 'warn' })
    expect(sums[2]!.v).toBe('not tested by any monitor')
    expect(
      checkSummary(bare({ observations: obs.slice(0, 2), rtt: { open: 1, read: 1, write: 1200 } }))[2]!.v,
    ).toBe('1,200 ms')
    const strip = checkStrip(r)
    expect(strip.map((t) => t.state)).toEqual(['part', 'part', 'none', 'na', 'na', 'na', 'na'])
    expect(strip[2]!.note).toBe('no monitor ran it')
    expect(checkStrip(bare({ observations: obs.slice(1, 2) }))[0]!.state).toBe('ok')
  })

  it('finds peers by operator, software and network', () => {
    const r = snap.relays.find((x) => x.operator && x.software.family && x.asn)!
    const p = peersOf(r, snap, 2)
    for (const list of [p.operator, p.software, p.network]) {
      expect(list.length).toBeLessThanOrEqual(2)
      expect(list.every((x) => x.url !== r.url && x.href.startsWith('/relays/'))).toBe(true)
    }
    expect(peersOf(bare(), snap)).toEqual({ operator: [], software: [], network: [] })
  })

  it('measures distance and the light floor per located monitor', () => {
    expect(Math.round(km([0, 0], [0, 1]))).toBe(111)
    const rows = distanceRows(located, snap)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((x, i) => i === 0 || rows[i - 1]!.km <= x.km)).toBe(true)
    expect(rows[0]!.floor).toBeCloseTo((rows[0]!.km * 2) / 200)
    expect(distanceRows(bare(), snap)).toEqual([])
    expect(reportingMonitors(located, snap).every((m) => m.geo)).toBe(true)
    const noGeo = { ...snap, monitors: snap.monitors.map((m) => ({ ...m, geo: null })) } as Snapshot
    expect(distanceRows(located, noGeo)).toEqual([])
  })
})

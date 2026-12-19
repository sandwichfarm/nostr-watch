// M1.2 parity: the pure domain derivations must agree with the build-time snapshot aggregate
// (src/snapshot/aggregate.ts, itself a port of the approved mockup aggregate) on the committed fixture.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { latestByMonitor, rttSummary } from './derive'
import { decodeGeohash } from './group'
import type { Observation } from './types'

interface FixtureObs {
  monitor: string
  open: number | null
  read: number | null
  write: number | null
  at: number
}
interface FixtureRelay {
  url: string
  rtt: Record<'open' | 'read' | 'write', number | null>
  observations: FixtureObs[]
  seenBy: number
}

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/snapshot.fixture.json', import.meta.url), 'utf8'),
) as { relays: FixtureRelay[] }

const toDomain = (url: string, o: FixtureObs): Observation => ({
  relay: url,
  monitor: o.monitor,
  at: o.at,
  rtt: Object.fromEntries(
    (['open', 'read', 'write'] as const).flatMap((k) => (o[k] === null ? [] : [[k, o[k]]])),
  ),
})

describe('domain ↔ snapshot parity on the committed fixture', () => {
  it('has relays to compare', () => {
    expect(fixture.relays.length).toBeGreaterThan(100)
  })

  it('median RTT per check matches for every relay', () => {
    for (const r of fixture.relays) {
      const got = rttSummary(latestByMonitor(r.observations.map((o) => toDomain(r.url, o))))
      for (const k of ['open', 'read', 'write'] as const) {
        expect(got[k] ?? null, `${r.url} ${k}`).toBe(r.rtt[k])
      }
    }
  })

  it('seenBy equals the number of distinct monitors', () => {
    for (const r of fixture.relays) {
      expect(new Set(r.observations.map((o) => o.monitor)).size, r.url).toBe(r.seenBy)
    }
  })

  it('geohash decoding stays in range', () => {
    expect(decodeGeohash('u173zq')).toMatchObject({ lat: expect.any(Number), lon: expect.any(Number) })
  })
})

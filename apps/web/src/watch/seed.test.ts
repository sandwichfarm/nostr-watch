import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseSnapshot } from '../snapshot/schema.ts'
import { watchSeed } from './seed.ts'

const snap = parseSnapshot(
  JSON.parse(readFileSync(new URL('../../fixtures/snapshot.fixture.json', import.meta.url), 'utf8')),
)

describe('Watch profile seed', () => {
  it('carries monitor and operator Lightning addresses by public key', () => {
    const seed = watchSeed(snap)
    const profiles = [...snap.monitors, ...snap.operators].filter((p) => p.lud16)
    expect(seed.lud16).toBeDefined()
    expect(snap.monitors.some((p) => p.lud16)).toBe(true)
    expect(snap.operators.some((p) => p.lud16)).toBe(true)
    for (const p of profiles) expect(seed.lud16?.[p.pubkey]).toBe(p.lud16)
  })

  it('accepts earlier snapshots with no Lightning address data', () => {
    const old = parseSnapshot({
      ...snap,
      monitors: snap.monitors.map(({ lud16: _, ...m }) => m),
      operators: snap.operators.map(({ lud16: _, ...o }) => o),
    })
    expect(watchSeed(old).lud16).toBeUndefined()
  })
})

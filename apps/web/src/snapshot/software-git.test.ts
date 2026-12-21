import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readSoftwareGit } from './software-git'

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/software-git.fixture.json', import.meta.url), 'utf8'),
)

describe('readSoftwareGit', () => {
  it('reads the committed fixture whole', () => {
    const f = readSoftwareGit(fixture)
    expect(Object.keys(f.families).sort()).toEqual(Object.keys(fixture.families).sort())
    expect(f.families.strfry?.tags.length).toBeGreaterThan(0)
  })
  it('drops a family that fails validation, never the file', () => {
    const bad = structuredClone(fixture.families.strfry)
    bad.repo = 'javascript:alert(1)'
    const f = readSoftwareGit({ v: 1, families: { ...fixture.families, broken: bad } })
    expect(f.families.broken).toBeUndefined()
    expect(f.families.strfry).toBeDefined()
  })
  it('reads files with and without the nostr fields, and drops malformed ones', () => {
    const { ngit, ...older } = fixture.families['ditto-relay']
    expect(ngit.relays.length).toBeGreaterThan(0)
    const read = (g: unknown) => readSoftwareGit({ v: 1, families: { x: g } }).families.x
    expect(read(older)).toBeDefined()
    expect(read({ ...older, ngit })?.ngit).toEqual(ngit)
    const { state: _, known: __, ...least } = ngit
    expect(read({ ...older, ngit: least })?.ngit).toEqual(least)
    for (const bad of [
      { relays: ['ws://a.example'] },
      { relays: [] },
      { pubkey: 'x' },
      { state: { id: 'x' } },
    ])
      expect(read({ ...older, ngit: { ...ngit, ...bad } })).toBeUndefined()
  })
  it('treats anything unreadable as empty', () => {
    for (const raw of [null, 'x', { v: 2, families: {} }, { v: 1 }])
      expect(readSoftwareGit(raw).families).toEqual({})
  })
})

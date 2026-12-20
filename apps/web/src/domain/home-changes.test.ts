import { describe, expect, it } from 'vitest'
import { noChanges, recentChanges, type ChangeLike } from './home-view.ts'

const K1 = `${'1'.repeat(60)}abcd`
const K2 = '2'.repeat(64)
const family = (u: string) => u.split('/').pop() ?? null
const c = (over: Partial<ChangeLike>): ChangeLike => ({
  url: 'wss://a.example',
  field: 'version',
  at: 10,
  ...over,
})
const parts = (...cs: Partial<ChangeLike>[]) =>
  recentChanges(cs.map(c), family).flatMap((r) => r.parts.map((p) => `${p.label} ${p.text}`))

describe('recent changes', () => {
  it('one row per relay, the newest first, with everything that changed on it', () => {
    const rows = recentChanges(
      [
        c({ to: '2', at: 30 }),
        c({ url: 'wss://b.example', to: '9', at: 20 }),
        c({ field: 'pubkey', to: K2, at: 5 }),
      ],
      family,
    )
    expect(rows.map((r) => [r.host, r.at, r.parts.map((p) => p.label)])).toEqual([
      ['a.example', 30, ['owner key', 'version']],
      ['b.example', 20, ['version']],
    ])
    expect(recentChanges([c({ to: '2' })], family, 0)).toEqual([])
    expect(recentChanges(undefined, family)).toEqual([])
  })
  it('says what it was and is, as far as that is known', () => {
    expect(parts({ from: '1', to: '2' })).toEqual(['version 1 → 2'])
    expect(parts({ to: '2' })).toEqual(['version now 2'])
    expect(parts({ field: 'self', from: null, to: K1 })).toEqual(['self key 11111111…abcd added'])
    expect(parts({ field: 'pubkey', from: K1, to: null })).toEqual(['owner key 11111111…abcd removed'])
    expect(parts({ field: 'nips', added: [42, 50], removed: [4] })).toEqual(['nips +42 +50 −4'])
    expect(parts({ field: 'nips', added: [], removed: [] })).toEqual([])
  })
  it('a value the monitor did not publish is a change, never a removal', () => {
    expect(parts({ field: 'name' })).toEqual(['name changed'])
    expect(parts({ field: 'name', from: 'a' })).toEqual(['name changed'])
    expect(parts({ field: 'nips' })).toEqual(['nips changed'])
  })
  it('names software by its family, and by its url when only that changed', () => {
    expect(parts({ field: 'software', from: 'https://x/strfry', to: 'https://x/khatru' })).toEqual([
      'software strfry → khatru',
    ])
    expect(parts({ field: 'software', from: 'https://x/strfry', to: 'https://y/strfry' })).toEqual([
      'software https://x/strfry → https://y/strfry',
    ])
  })
  it('an empty list says nothing changed only when there was history to read', () => {
    expect(noChanges([])).toBe('no changes reported in the last 24 hours')
    expect(noChanges(undefined)).toBe('recent changes are not available right now')
  })
  it('the tooltip has the full values', () => {
    const [row] = recentChanges([c({ field: 'pubkey', from: K1, to: K2 })], family)
    expect(row!.parts[0]!.title).toBe(`owner key: ${K1} → ${K2}`)
  })
})

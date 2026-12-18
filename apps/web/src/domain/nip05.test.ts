import { describe, expect, it } from 'vitest'
import { NIP05_TIMEOUTS_MS, nip05Display, nip05Timeout } from './nip05'

describe('nip-05 display', () => {
  it('shows the base identifier _@domain as the domain', () => {
    expect(nip05Display('_@example.com')).toBe('example.com')
    expect(nip05Display('_@end.the.fed.wtf')).toBe('end.the.fed.wtf')
  })
  it('shows every other identifier as claimed', () => {
    expect(nip05Display('alice@example.com')).toBe('alice@example.com')
    expect(nip05Display('__@example.com')).toBe('__@example.com')
    expect(nip05Display('a_@example.com')).toBe('a_@example.com')
    expect(nip05Display('_a@example.com')).toBe('_a@example.com')
    expect(nip05Display('example.com')).toBe('example.com')
    expect(nip05Display('')).toBe('')
  })
})

describe('nip-05 check timeouts', () => {
  it('waits longer on each recheck, up to the broker cap', () => {
    const waits = [0, 1, 2, 3].map(nip05Timeout)
    expect(waits).toEqual([...NIP05_TIMEOUTS_MS])
    for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeGreaterThan(waits[i - 1]!)
    expect(nip05Timeout(9)).toBe(30_000)
  })
  it('treats nonsense attempts as the first', () => {
    expect(nip05Timeout(-1)).toBe(8_000)
    expect(nip05Timeout(Number.NaN)).toBe(8_000)
  })
})

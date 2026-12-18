import { describe, expect, it } from 'vitest'
import { liveAuthors, monitorFill, parseFill } from './monitors'

const pk = (c: string) => c.repeat(64)
const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(pk) as [string, string, string, string, string]
const NOW = 1_800_000_000
const mon = (pubkey: string, ago: number | null, frequency = 3600) => ({
  pubkey,
  frequency,
  lastReport: ago === null ? null : NOW - ago,
})

describe('automatic monitor selection (preference monitors.minActive)', () => {
  it('the visitor’s own choice wins; otherwise the build’s defaults', () => {
    expect(liveAuthors([c], [a, b])).toEqual([c])
    expect(liveAuthors([], [a, b, 'bad', a])).toEqual([a, b])
    expect(liveAuthors('x', [a])).toEqual([a])
  })
  it('records how many defaults were active and the other active monitors, best first', () => {
    // a active, b silent (default); c recent, d older, e stale beyond 3× its frequency
    const fill = monitorFill(
      [mon(a, 60), mon(b, null), mon(c, 30), mon(d, 600), mon(e, 4 * 3600)],
      [a, b],
      NOW,
    )
    expect(fill).toBe(`1:${c},${d}`)
    expect(parseFill(fill)).toEqual({ active: 1, ranked: [c, d] })
    expect(monitorFill([], [a], NOW)).toBe('0:')
  })
  it('tops the defaults up to the floor while too few of them were active', () => {
    const fill = { active: 1, ranked: [c, d] }
    expect(liveAuthors([], [a, b], fill, 3)).toEqual([a, b, c, d])
    expect(liveAuthors([], [a, b], fill, 2)).toEqual([a, b, c])
    expect(liveAuthors([], [a, b], fill, 1)).toEqual([a, b])
    expect(liveAuthors([], [a, b], fill, 'x')).toEqual([a, b])
    expect(liveAuthors([], [a, b], null, 3)).toEqual([a, b])
    expect(liveAuthors([e], [a, b], fill, 3)).toEqual([e]) // custom: no top-up
  })
  it('ignores a malformed fill', () => {
    expect(parseFill(undefined)).toBeNull()
    expect(parseFill('x:y')).toBeNull()
    expect(parseFill(`2:${a},nope`)).toEqual({ active: 2, ranked: [a] })
  })
})

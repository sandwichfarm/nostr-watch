import { describe, expect, it } from 'vitest'
import { countBy, fastest, fmtN, hbars, histogram, median, pct, softwareShare } from './relay-views.ts'
import { toRows } from './row.ts'
import { ruleText } from './query.ts'

const rows = toRows(
  Array.from({ length: 12 }, (_, i) => ({
    url: `wss://r${i}.example/`,
    state: 'online',
    rtt: { open: i ? i * 100 : null, read: null, write: null },
    nips: i % 2 ? [1, 42] : [1],
    software: { family: i < 9 ? `sw${i % 8}` : null },
    cc: i % 3 ? 'DE' : 'US',
  })),
)

describe('relay views (mockups js/charts.js)', () => {
  it('formats and summarises', () => {
    expect(fmtN(1234.4)).toBe('1,234')
    expect(fmtN(null)).toBe('—')
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(3)
    expect(pct(1, 4)).toBe('25.0%')
    expect(pct(0, 0)).toBe('0.0%')
  })
  it('bins a histogram over [0, max] and lights the highlight bin', () => {
    const h = histogram([10, 20, 990, 5000], { bins: 10, w: 100, hgt: 50, max: 1000, highlight: 15 })
    expect(h.bars).toHaveLength(10)
    expect(h.bars[0]!.h).toBe(50) // two values in the first bin: the tallest
    expect(h.bars[0]!.hi).toBe(true)
    expect(h.bars[9]!.h).toBe(50) // 990 and the clamped 5000
    expect(h.bars[5]!.h).toBe(0)
    expect(h.ticks.map((t) => t.label)).toEqual(['0', '250', '500', '750', '1,000+'])
    expect(h.ticks.at(-1)!.x).toBe(70)
    expect(histogram([]).bars.every((b) => b.h === 0)).toBe(true)
  })
  it('counts, shares and ranks', () => {
    expect(countBy(rows, (r) => r.cc?.toLowerCase())[0]).toEqual({ label: 'de', value: 8 })
    expect(countBy(rows, (r) => r.nips.map(String))[0]).toEqual({ label: '1', value: 12 })
    const share = softwareShare(rows)
    expect(share).toHaveLength(7)
    expect(share.at(-1)!.label).toBe('other')
    expect(share.reduce((a, p) => a + p.value, 0)).toBe(12)
    const f = fastest(rows, 3)
    expect(f.map((x) => x.row.rtt.open)).toEqual([100, 200, 300])
    expect(f.at(-1)!.width).toBe(100)
    expect(fastest([], 3)).toEqual([])
    expect(
      hbars([
        { label: 'a', value: 2 },
        { label: 'b', value: 1 },
      ]).map((b) => b.width),
    ).toEqual([100, 50])
    expect(hbars([])).toEqual([])
  })
  it('words rules like the mockup chips', () => {
    expect(ruleText({ f: 'state', op: 'in', v: ['online'] })).toBe('state is any of online')
    expect(ruleText({ f: 'open', op: 'between', v: [1, 9] }, 'open ms')).toBe('open ms between 1–9')
    expect(ruleText({ f: 'seen', op: 'gt', v: 2 }, 'seen by (monitors)')).toBe('seen by > 2')
    expect(ruleText({ f: 'x', op: 'zz', v: 1 })).toBe('x zz 1')
  })
})

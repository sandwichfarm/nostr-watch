import { describe, expect, it } from 'vitest'
import { historyNote, moverText, topMovers, trendOf } from './home-view.ts'

const s = (points: (number | null)[], monitor = 'm') => ({ monitor, start: 0, step: 3600, points })
const relay = (
  url: string,
  d: number | null,
  pts: (number | null)[],
  state: 'online' | 'offline' = 'online',
) => ({
  url,
  host: url.slice(6),
  state,
  rttSeries: [s(pts)],
  rttDelta24h: d,
})

describe('home history', () => {
  it('top movers: online relays with a series, by the largest relative change', () => {
    const m = topMovers([
      relay('wss://a', 0.1, [100, 110]),
      relay('wss://b', -0.5, [200, null, 100]),
      relay('wss://c', 2, [10, 30], 'offline'),
      relay('wss://d', null, [1, 2]),
      relay('wss://e', 0.9, [5]),
    ])
    expect(m.map((x) => [x.host, x.delta, x.spark])).toEqual([
      ['b', -0.5, [200, 100]],
      ['a', 0.1, [100, 110]],
    ])
    expect(topMovers([relay('wss://a', 0.1, [1, 2])], 0)).toEqual([])
  })
  it('mover text and tone: faster is good', () => {
    expect(moverText(-0.5)).toEqual({ text: 'rtt −50%', tone: 'ok' })
    expect(moverText(0.123)).toEqual({ text: 'rtt +12%', tone: 'bad' })
  })
  it('trends: last minus first, tone by direction, none under two points', () => {
    expect(trendOf([600, null, 612], 'good', 't')).toEqual({
      spark: [600, 612],
      delta: { text: '+12', tone: 'ok', title: 't' },
    })
    expect(trendOf([400, 380], 'bad', 't')!.delta).toMatchObject({ text: '−20', tone: 'ok' })
    expect(trendOf([5, 5], 'good', 't')!.delta).toMatchObject({ text: '±0', tone: 'muted' })
    expect(trendOf([5], 'good', 't')).toBeNull()
    expect(trendOf(undefined, 'good', 't')).toBeNull()
  })
  it('says where history came from, or plainly that there is none', () => {
    expect(historyNote({ source: 'nip66', note: null, monitors: 1 })).toBe("from 1 monitor's nip-66 history")
    expect(historyNote({ source: 'rstate-events', note: null, monitors: 3 })).toBe(
      "from 3 monitors' rstate aggregate events",
    )
    expect(historyNote({ source: 'none', note: 'not offered by rstate', monitors: 0 })).toBe(
      'no history: not offered by rstate',
    )
    expect(historyNote(undefined)).toMatch(/no monitor publishes history/)
  })
})

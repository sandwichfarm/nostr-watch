import { describe, expect, it } from 'vitest'
import { ago, clockOf, num, stamp } from './format'

describe('number and time styles (preferences › numbers, time)', () => {
  it('groups digits per style', () => {
    expect(num(1234567)).toBe('1,234,567')
    expect(num(1234567, 'space')).toBe('1\u202f234\u202f567')
    expect(num(1234567, 'dot')).toBe('1.234.567')
    expect(num(999, 'dot')).toBe('999')
    expect(num(-12345.6)).toBe('-12,346')
  })
  it('shows a timestamp: same day as the time, earlier as the date and time, utc suffixed', () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0)
    expect(stamp(Date.UTC(2026, 11, 18, 9, 5, 7), now, 'utc')).toBe('09:05:07 utc')
    expect(stamp(Date.UTC(2026, 11, 17, 9, 5, 7), now, 'utc')).toBe('2026-12-17 09:05 utc')
    expect(stamp(Date.UTC(2026, 11, 18, 9, 5, 7), now, 'utc', true)).toBe('09:05 utc')
    expect(stamp(Date.UTC(2026, 11, 17, 9, 5, 7), now, 'utc', true)).toBe('12-17 utc')
    const local = new Date(2026, 11, 18, 9, 5, 7).getTime()
    expect(stamp(local, new Date(2026, 11, 18, 12).getTime(), 'absolute')).toBe('09:05:07')
    expect(stamp(local, new Date(2026, 11, 20, 12).getTime(), 'absolute')).toBe('2026-12-18 09:05')
  })
  it('ago is relative by default and the timestamp itself in the other styles', () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0)
    expect(ago(now - 5 * 60_000, now)).toBe('5m ago')
    expect(ago(now - 5 * 60_000, now, 'utc')).toBe('11:55:00 utc')
    expect(ago(null, now, 'utc')).toBe('—')
  })
  it('clock: utc unless the style is absolute (local)', () => {
    const sec = Date.UTC(2026, 11, 18, 9, 5, 7) / 1000
    expect(clockOf(sec)).toBe('09:05:07')
    expect(clockOf(sec, 'utc')).toBe('09:05:07')
    const d = new Date(sec * 1000)
    expect(clockOf(sec, 'absolute')).toBe(
      [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'),
    )
  })
})

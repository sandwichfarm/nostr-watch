import { expect, it } from 'vitest'
import { formatEvery, parseEvery } from './every.ts'

it.each([
  ['1h', 60],
  ['24h', 1440],
  ['1d', 1440],
  ['90m', 90],
  [' 1D 12 hours ', 2160],
  ['1h30m', 90],
  ['1.5h', 90],
  ['2 weeks', 20160],
  ['10 min', 10],
  ['30 days', 43200],
])('reads %s', (text, minutes) => expect(parseEvery(text)).toBe(minutes))

it.each(['', '12', '9m', '31d', 'h', '5 months', '1h soon', '-2h', '0h'])('refuses %j', (text) =>
  expect(parseEvery(text)).toBeNull(),
)

it.each([60, 90, 240, 1440, 2160, 4320, 10, 43200])('writes %i so it reads back the same', (minutes) =>
  expect(parseEvery(formatEvery(minutes))).toBe(minutes),
)

it('keeps the presets short', () => {
  expect([60, 1440, 90, 4320].map(formatEvery)).toEqual(['1h', '24h', '1h 30m', '3d'])
})

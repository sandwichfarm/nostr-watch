import { describe, expect, it } from 'vitest'
import { toRow } from '../../table/row.ts'
import {
  accessOf,
  bestOf,
  compareHref,
  diffOf,
  parseCompare,
  readingsOf,
  splitNips,
  tracePath,
  typedRelay,
  withRelays,
} from './model.ts'

describe('the relays an address names', () => {
  it('are canonical, without duplicates, at most four', () => {
    const q =
      '?r=wss/Relay.Damus.io&r=wss/relay.damus.io:443/&r=wss%2Fnos.lol&r=wss/a.com/inbox&r=wss/b.com&r=wss/c.com'
    expect(parseCompare(q)).toEqual({
      urls: ['wss://relay.damus.io', 'wss://nos.lol', 'wss://a.com/inbox', 'wss://b.com'],
      invalid: 0,
      blocked: 0,
      over: 1,
    })
  })
  it('never include private hosts or anything the codec refuses', () => {
    const bad = [
      'ws/127.0.0.1:7777',
      'ws/192.168.1.4',
      'ws/localhost',
      '<img src=x>',
      'https/x.com',
      'wss/a@b.com',
      '',
    ]
    const got = parseCompare('?' + bad.map((r) => `r=${encodeURIComponent(r)}`).join('&'))
    expect(got).toEqual({ urls: [], invalid: 4, blocked: 3, over: 0 })
  })
  it('round-trip through the address, which keeps its other parameters', () => {
    const urls = ['wss://relay.damus.io/', 'ws://a.com:81/in/box']
    expect(compareHref(urls)).toBe('/compare/?r=wss/relay.damus.io&r=ws/a.com:81/in/box')
    expect(parseCompare(withRelays('?scheme=light&r=wss/x.com', urls)).urls).toEqual([
      'wss://relay.damus.io',
      'ws://a.com:81/in/box',
    ])
    expect(withRelays('?scheme=light&r=wss/x.com', urls)).toContain('scheme=light')
    expect(withRelays('?r=wss/x.com', [])).toBe('')
  })
  it('need two comparable relays for a link', () => {
    expect(compareHref(['wss://a.com'])).toBeNull()
    expect(compareHref(['wss://a.com', 'ws://127.0.0.1:1'])).toBeNull()
  })
})

it('a typed relay: a listed host, an address, or the first match', () => {
  const listed = [
    { url: 'ws://plain.example/', host: 'plain.example' },
    { url: 'wss://relay.damus.io/', host: 'relay.damus.io' },
  ]
  expect(typedRelay('plain.example', listed)).toEqual({ url: 'ws://plain.example' })
  expect(typedRelay(' Damus ', listed)).toEqual({ url: 'wss://relay.damus.io' })
  expect(typedRelay('other.example/x', listed)).toEqual({ url: 'wss://other.example/x' })
  expect(typedRelay('ws://10.0.0.1', listed)).toEqual({ error: 'blocked' })
  expect(typedRelay('not a relay', listed)).toEqual({ error: 'invalid' })
  expect(typedRelay('', listed)).toEqual({ error: 'empty' })
})

it('a missing value is not a difference', () => {
  expect(diffOf(['a', null])).toBeNull()
  expect(diffOf(['a', null, 'a'])).toBe('same')
  expect(diffOf(['a', 'b', null])).toBe('differs')
  expect(bestOf([30, null, 20], 'min')).toBe(2)
  expect(bestOf([20, 20], 'min')).toBe(-1)
  expect(bestOf([20, null], 'max')).toBe(-1)
})

it('nips: shared, has, lacks; no list says nothing about the others', () => {
  expect(splitNips([[1, 11, 50], [11, 1, 42], []])).toEqual([
    { shared: [1, 11], has: [50], lacks: [42] },
    { shared: [1, 11], has: [42], lacks: [50] },
    null,
  ])
  expect(splitNips([[1], null])).toEqual([{ shared: [], has: [1], lacks: [] }, null])
})

it('readings: the longest usable series, drawn on a given scale', () => {
  const raw = [
    { step: 3600, points: [1, 2] },
    { step: 3600, points: [100, null, 50, 'x', 75] },
    { step: 0, points: [1, 2, 3, 4] },
  ]
  expect(readingsOf(raw)).toEqual({ points: [100, 50, 75], hours: 5 })
  expect(readingsOf([{ step: 1, points: [5] }])).toBeNull()
  expect(readingsOf('nope')).toBeNull()
  expect(tracePath([0, 100], 100, 10, 12)).toBe('M0.0 11.0L10.0 1.0')
})

it('access is unknown when nothing was reported, never a guess', () => {
  const row = (o: object) => toRow({ url: 'wss://a.com/', ...o })!
  expect(accessOf(row({}))).toBeNull()
  expect(accessOf(row({ nips: [1, 42] }))).toBe('open')
  expect(accessOf(row({ requirements: { auth: true } }))).toBe('auth')
  expect(accessOf(row({ requirements: { payment: true, auth: true } }))).toBe('paid')
})

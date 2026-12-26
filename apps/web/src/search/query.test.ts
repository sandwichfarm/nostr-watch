import { describe, expect, it } from 'vitest'
import { FILTERS, SCOPES, hasFilters, isEmpty, parseQuery } from './query.ts'

describe('search query', () => {
  it('reads plain words as text', () => {
    expect(parseQuery('  strfry  relay ')).toEqual({ scope: null, nips: [], cc: [], text: 'strfry relay' })
    expect(isEmpty(parseQuery('   '))).toBe(true)
  })

  it('every scope name and shorthand means the same, with or without a space, in any case', () => {
    for (const s of SCOPES)
      for (const name of s.names)
        for (const q of [`${name}:strfry`, `${name}: strfry`, `${name.toUpperCase()} : strfry`])
          expect(parseQuery(q), q).toMatchObject({ scope: s.kind, text: 'strfry' })
    expect(parseQuery('o: strfry')).toEqual(parseQuery('operators: strfry'))
    expect(parseQuery('ops:strfry')).toEqual(parseQuery('operators: strfry'))
  })

  it('every scope and filter has a shorthand', () => {
    for (const m of [...SCOPES, ...FILTERS]) {
      expect(m.names.length).toBeGreaterThan(1)
      expect(Math.min(...m.names.map((n) => n.length))).toBeLessThanOrEqual(2)
    }
    const all = [...SCOPES, ...FILTERS].flatMap((m) => m.names)
    expect(new Set(all).size).toBe(all.length)
  })

  it('a scope alone lists that kind', () => {
    expect(parseQuery('o:')).toEqual({ scope: 'operator', nips: [], cc: [], text: '' })
    expect(isEmpty(parseQuery('o:'))).toBe(false)
  })

  it('filters work at the start with a space, and anywhere when written tight', () => {
    expect(parseQuery('nip: 42 cc: de strfry')).toEqual({
      scope: null,
      nips: [42],
      cc: ['DE'],
      text: 'strfry',
    })
    expect(parseQuery('strfry nip:42 c:us')).toEqual({ scope: null, nips: [42], cc: ['US'], text: 'strfry' })
    expect(parseQuery('ops: strfry cc:de')).toEqual({
      scope: 'operator',
      nips: [],
      cc: ['DE'],
      text: 'strfry',
    })
    expect(parseQuery('cc:de o: strfry')).toMatchObject({ scope: 'operator', cc: ['DE'], text: 'strfry' })
    expect(parseQuery('n:11,42,nip-50 country:de,fr')).toMatchObject({ nips: [11, 42, 50], cc: ['DE', 'FR'] })
    expect(hasFilters(parseQuery('nip:42'))).toBe(true)
  })

  it('ignores a filter value that means nothing', () => {
    expect(parseQuery('nip:abc cc:germany x')).toEqual({ scope: null, nips: [], cc: [], text: 'x' })
    expect(parseQuery('nip:')).toMatchObject({ nips: [], text: '' })
  })

  it('an address is never a modifier', () => {
    expect(parseQuery('wss://relay.example.com')).toMatchObject({
      scope: null,
      text: 'wss://relay.example.com',
    })
    expect(parseQuery('relay.example.com:7777')).toMatchObject({
      scope: null,
      text: 'relay.example.com:7777',
    })
    expect(parseQuery('s://x')).toMatchObject({ scope: null, text: 's://x' })
    expect(parseQuery('foo: bar')).toMatchObject({ scope: null, text: 'foo: bar' })
    expect(parseQuery('r: wss://relay.example.com')).toMatchObject({
      scope: 'relay',
      text: 'wss://relay.example.com',
    })
  })

  it('only the first scope counts', () => {
    expect(parseQuery('o: s: x')).toMatchObject({ scope: 'operator', text: 's: x' })
  })
})

import { describe, expect, it } from 'vitest'
import {
  docText,
  jsonLines,
  snapshotDoc,
  fitBounds,
  GEO_HOW,
  GEO_WHY,
  geoCoverage,
  geoSummary,
  isValidGeo,
  resolveFallback,
  toValidationView,
} from './relay-models'

describe('validation view', () => {
  it('pins errors and warnings to JSON pointers, deduped and capped', () => {
    const v = toValidationView({
      valid: false,
      errors: [
        { instancePath: '/limitation/max_limit', message: 'must be integer' },
        { instancePath: '/limitation/max_limit', message: 'must be integer' },
        {
          instancePath: '',
          keyword: 'additionalProperties',
          params: { additionalProperty: 'foo' },
          message: 'no extras',
        },
        { keyword: 'type' },
      ],
      warnings: [{ instancePath: '/name', message: 'long' }],
    })
    expect(v.valid).toBe(false)
    expect(v.issues).toEqual([
      { pointer: '/limitation/max_limit', message: 'must be integer', level: 'error' },
      { pointer: '/foo', message: 'no extras', level: 'error' },
      { pointer: '', message: 'type', level: 'error' },
      { pointer: '/name', message: 'long', level: 'warning' },
    ])
    expect(toValidationView({ valid: true, warnings: [{ instancePath: '/x', message: 'w' }] }).valid).toBe(
      true,
    )
    expect(toValidationView(undefined).valid).toBe(false)
    expect(
      toValidationView({ errors: Array.from({ length: 10 }, (_, i) => ({ instancePath: `/${i}` })) }, 3)
        .issues,
    ).toHaveLength(3)
  })
})

describe('geo coverage', () => {
  it('classifies none / some / all with neutral copy', () => {
    expect(isValidGeo({ lat: 91, lon: 0 })).toBe(false)
    expect(isValidGeo({ lat: NaN, lon: 0 })).toBe(false)
    expect(isValidGeo(null)).toBe(false)
    const none = geoCoverage([null, {}])
    expect(none).toEqual({ kind: 'none', total: 2 })
    expect(geoSummary(none)).toBe('location · none of these 2 relays could be geolocated')
    expect(geoSummary(geoCoverage([undefined]))).toBe('location · this relay could not be geolocated')
    const some = geoCoverage([{ lat: 1, lon: 2 }, null, { lat: 3, lon: 4 }])
    expect(geoSummary(some)).toBe('2 of 3 relays located · 1 without location')
    expect(geoSummary(geoCoverage([{ lat: 1, lon: 2 }]), 'monitors')).toBe('1 of 1 monitors located')
    expect(GEO_WHY.length).toBeGreaterThan(0)
    expect(GEO_HOW.length).toBeGreaterThan(0)
    for (const line of [...GEO_WHY, ...GEO_HOW, geoSummary(none)]) expect(line).not.toMatch(/error|fail|bug/i)
  })

  it('fits bounds with clamped padding', () => {
    expect(fitBounds([])).toBeNull()
    expect(
      fitBounds([
        { lat: 88, lon: 178 },
        { lat: -10, lon: -20 },
      ]),
    ).toEqual([
      [-15, -25],
      [90, 180],
    ])
  })
})

describe('fallback resolver', () => {
  it('canonicalises same-origin relay paths only', () => {
    const ok = resolveFallback('/relays/wss/Relay.Example.com/')
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.url).toMatch(/^wss:\/\/relay\.example\.com/)
      expect(ok.canonicalPath).toBe('/relays/wss/relay.example.com/')
    }
    expect(resolveFallback('/relays/_/')).toEqual({ ok: false, reason: 'missing' })
    expect(resolveFallback('/elsewhere')).toEqual({ ok: false, reason: 'missing' })
    expect(resolveFallback(42 as never)).toEqual({ ok: false, reason: 'missing' })
    expect(resolveFallback('/relays/https/x.com/')).toEqual({ ok: false, reason: 'invalid' })
    expect(resolveFallback('/relays/wss/127.0.0.1/')).toEqual({ ok: false, reason: 'blocked' })
    expect(resolveFallback('/relays/wss/192.168.1.2/info/')).toEqual({ ok: false, reason: 'blocked' })
  })
})

describe('nip-11 document view', () => {
  it('prints JSON two spaces deep with a pointer per line', () => {
    const lines = jsonLines({ a: [1, { 'b/c': 'x~' }], e: {}, f: [], g: null })
    expect(lines.map((l) => l.t)).toEqual([
      '{',
      '  "a": [',
      '    1,',
      '    {',
      '      "b/c": "x~"',
      '    }',
      '  ],',
      '  "e": {},',
      '  "f": [],',
      '  "g": null',
      '}',
    ])
    expect(lines[4]!.p).toBe('/a/1/b~1c')
    expect(jsonLines(undefined)).toEqual([{ t: 'null', p: '' }])
  })

  it("rebuilds the snapshot's fields in NIP-11 keys and prints values as text", () => {
    const k = { name: 'n', description: null, contact: 'c', software: 's', version: '1', nips: [1, 2] }
    expect(snapshotDoc(k)).toEqual({
      name: 'n',
      contact: 'c',
      software: 's',
      supported_nips: [1, 2],
      version: '1',
    })
    expect(snapshotDoc({ ...k, name: null, contact: null, software: null, version: null, nips: [] })).toEqual(
      {},
    )
    expect(docText('x')).toBe('x')
    expect(docText(3)).toBe('3')
    expect(docText(false)).toBe('false')
    expect(docText(['en', 2, {}])).toBe('en 2')
    expect(docText({})).toBe('')
  })
})

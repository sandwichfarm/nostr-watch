import { describe, expect, it } from 'vitest'
import {
  cancelAudit,
  initialAudit,
  isAuditableRelayUrl,
  LOG_LIMIT,
  reduceAudit,
  startAudit,
  summarize,
  toOutcome,
} from './audit-model'
import {
  fitBounds,
  GEO_HOW,
  GEO_WHY,
  geoCoverage,
  geoSummary,
  isValidGeo,
  resolveFallback,
  toValidationView,
} from './relay-models'

describe('audit model', () => {
  it('accepts only ws(s) relay urls without credentials', () => {
    expect(isAuditableRelayUrl('wss://relay.example.com')).toBe(true)
    expect(isAuditableRelayUrl('ws://relay.example.com:8080/x')).toBe(true)
    for (const bad of [
      'https://x.com',
      'javascript:alert(1)',
      'wss://u:p@x.com',
      '',
      'nope',
      42,
      'wss://' + 'a'.repeat(2100),
    ])
      expect(isAuditableRelayUrl(bad)).toBe(false)
  })

  it('normalises test outcomes', () => {
    expect(toOutcome({ key: 'a', pass: true })).toEqual({ key: 'a', outcome: 'pass' })
    expect(toOutcome({ name: 'b', passed: false, message: 'nope' })).toEqual({
      key: 'b',
      outcome: 'fail',
      message: 'nope',
    })
    expect(toOutcome({ test: 'c', status: 'skipped' }).outcome).toBe('skip')
    expect(toOutcome({ status: 'failed' }).outcome).toBe('fail')
    expect(toOutcome({ status: 'passed' }).outcome).toBe('pass')
    expect(toOutcome(null)).toEqual({ key: 'test', outcome: 'skip' })
    expect(toOutcome({ message: 'x'.repeat(900) }).message).toHaveLength(500)
  })

  it('runs idle → running → completed and ignores events when not running', () => {
    let s = initialAudit()
    expect(reduceAudit(s, { type: 'done' })).toBe(s)
    s = startAudit(s, 1)
    expect(startAudit(s)).toBe(s)
    s = reduceAudit(s, { type: 'suite:start', suite: 'nip01' })
    s = reduceAudit(s, { type: 'suite:start', suite: 'nip01' })
    s = reduceAudit(s, { type: 'test:start', suite: 'nip01', test: 'req' })
    s = reduceAudit(s, { type: 'test:start', suite: 'nip01' })
    s = reduceAudit(s, { type: 'test:finish', suite: 'nip01', result: { key: 'req', pass: true } })
    s = reduceAudit(s, { type: 'test:finish', suite: 'nip11', result: { key: 'doc', pass: false } })
    s = reduceAudit(s, { type: 'suite:finish', suite: 'nip01', result: {} })
    s = reduceAudit(s, { type: 'suite:finish', suite: 'nip42', result: {} })
    expect(s.suites.map((x) => x.key)).toEqual(['nip01', 'nip11', 'nip42'])
    expect(s.suites[0]!.state).toBe('done')
    expect(summarize(s)).toEqual({ pass: 1, fail: 1, skip: 0 })
    s = reduceAudit(s, { type: 'done' }, 9)
    expect(s.status).toBe('completed')
    expect(s.finishedAt).toBe(9)
    expect(cancelAudit(s)).toBe(s)
  })

  it('records errors and cancellation, and caps the log', () => {
    let s = startAudit(initialAudit())
    s = reduceAudit(s, { type: 'error', message: 'boom'.repeat(200) })
    expect(s.status).toBe('error')
    expect(s.error!.length).toBeLessThanOrEqual(500)
    let c = startAudit(initialAudit())
    c = cancelAudit(c, 5)
    expect(c.status).toBe('cancelled')
    let l = startAudit(initialAudit())
    for (let i = 0; i < LOG_LIMIT + 20; i++)
      l = reduceAudit(l, { type: 'test:start', suite: 's', test: String(i) })
    expect(l.log).toHaveLength(LOG_LIMIT)
  })
})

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

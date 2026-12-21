import { describe, expect, it } from 'vitest'
import { applyEnv, coerce, ConfigError, deepMerge, loadConfig, resolveConfig } from './load.ts'
import { DEFAULTS, FISHERMAN } from './defaults.ts'
import { defineConfig } from './schema.ts'
import { config } from './index.ts'

describe('config defaults', () => {
  it('validates and matches the plan defaults', () => {
    const c = resolveConfig()
    expect(c.sources.defaultOrder).toEqual(['rest', 'cvm', 'nip66'])
    expect(c.snapshot.mode).toBe('auto')
    expect(c.nip66.freshnessMultiplier).toBe(1.1)
    expect(c.ui.skin).toBe('refined-graphite')
    expect(c.ui.font).toBe('geist')
    expect(c.monitors.defaults).toHaveLength(9)
    expect(c.monitors.defaults).toContain(FISHERMAN)
  })

  it('is deeply frozen', () => {
    const c = resolveConfig()
    expect(Object.isFrozen(c)).toBe(true)
    expect(Object.isFrozen(c.sources.enabled)).toBe(true)
    expect(() => (c.sources.enabled as string[]).push('x')).toThrow()
  })

  it('exposes a module-level config and a node loader', () => {
    expect(config.site.name).toBe('nostr.watch')
    expect(loadConfig({}).site.url).toBe('https://nostr.watch')
  })

  it('defineConfig is an identity helper', () => {
    const input = { site: { name: 'x' } }
    expect(defineConfig(input)).toBe(input)
  })
})

describe('env overrides', () => {
  it('overrides arrays', () => {
    const c = resolveConfig({}, { NW_SOURCES__ENABLED: 'nip66', NW_SOURCES__DEFAULT_ORDER: 'nip66' })
    expect(c.sources.enabled).toEqual(['nip66'])
  })

  it('matches segments ignoring case and underscores', () => {
    const c = resolveConfig({}, { NW_SOURCES__DEFAULTORDER: 'rest,nip66,cvm' })
    expect(c.sources.defaultOrder).toEqual(['rest', 'nip66', 'cvm'])
  })

  it('coerces numbers and booleans', () => {
    const c = resolveConfig(
      {},
      { NW_SNAPSHOT__CONCURRENCY: '3', NW_SNAPSHOT__STRICT: 'true', NW_FEATURES__AUDIT: 'off' },
    )
    expect(c.snapshot.concurrency).toBe(3)
    expect(c.snapshot.strict).toBe(true)
    expect(c.features.audit).toBe(false)
  })

  it('ignores non-NW keys, NW_PROFILE and NW_CONTRACT_*', () => {
    const c = resolveConfig({}, { HOME: '/x', NW_CONTRACT_TARGET: 'local', NW_UNSET: undefined })
    expect(c.site.name).toBe('nostr.watch')
  })

  it('rejects unknown keys and bad values with readable errors', () => {
    expect(() => resolveConfig({}, { NW_NOPE: '1' })).toThrow(/unknown config key "nope"/)
    expect(() => resolveConfig({}, { NW_SNAPSHOT__CONCURRENCY: 'abc' })).toThrow(/expected a number/)
    expect(() => resolveConfig({}, { NW_FEATURES__AUDIT: 'maybe' })).toThrow(/expected a boolean/)
    expect(() => resolveConfig({}, { NW_SITE__NAME__X: 'a' })).toThrow(/is not an object/)
    expect(() => resolveConfig({}, { NW_SOURCES__ENABLED: 'ftp' })).toThrow(ConfigError)
  })

  it("leaves the build scripts' own switches alone", () => {
    const env = {
      NW_RELAY_MEDIA: 'off',
      NW_SOFTWARE_GIT: 'off',
      NW_SOFTWARE_GIT_DEBUG: '1',
      NW_SYNTHETIC_DNS: 'on',
    }
    expect(resolveConfig({}, env)).toEqual(resolveConfig({}, {}))
  })

  it('rejects a default order that uses a disabled source', () => {
    expect(() => resolveConfig({}, { NW_SOURCES__ENABLED: 'nip66' })).toThrow(/"rest" is not enabled/)
  })

  it('rejects invalid input from nw.config.ts', () => {
    expect(() => resolveConfig({ site: { url: 'ftp://x' } })).toThrow(/site\.url/)
  })
})

describe('snapshot mode and NIP-66 freshness', () => {
  it('accepts auto, api and nip66', () => {
    for (const m of ['auto', 'api', 'nip66'])
      expect(resolveConfig({}, { NW_SNAPSHOT__MODE: m }).snapshot.mode).toBe(m)
  })

  it('rejects unknown modes', () => {
    expect(() => resolveConfig({}, { NW_SNAPSHOT__MODE: 'rest' })).toThrow(/snapshot\.mode/)
  })

  it('only allows the fixture under the test profile', () => {
    expect(() => resolveConfig({}, { NW_SNAPSHOT__MODE: 'fixture' })).toThrow(
      /only allowed with NW_PROFILE=test/,
    )
    expect(resolveConfig({}, { NW_PROFILE: 'test' }).snapshot.mode).toBe('fixture')
    expect(() => resolveConfig({}, { NW_PROFILE: 'production', NW_SNAPSHOT__MODE: 'fixture' })).toThrow(
      ConfigError,
    )
  })

  it('validates the freshness multiplier range (1.0–2.0)', () => {
    expect(resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '1.05' }).nip66.freshnessMultiplier).toBe(1.05)
    expect(resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '1' }).nip66.freshnessMultiplier).toBe(1)
    expect(resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '2' }).nip66.freshnessMultiplier).toBe(2)
    expect(() => resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '0.9' })).toThrow(/freshnessMultiplier/)
    expect(() => resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '2.5' })).toThrow(/freshnessMultiplier/)
    expect(resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '1.15' }).nip66.freshnessMultiplier).toBe(1.15)
    expect(() => resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: '1.12' })).toThrow(/multiple of 0.05/)
    expect(() => resolveConfig({}, { NW_NIP66__FRESHNESS_MULTIPLIER: 'x' })).toThrow(/expected a number/)
  })
})

describe('profiles', () => {
  it('local points REST at loopback and widens connect-src', () => {
    const c = resolveConfig({}, { NW_PROFILE: 'local' })
    expect(c.sources.rest.base).toBe('http://127.0.0.1:3000')
    expect(c.security.extraConnectSrc).toContain('ws://127.0.0.1:*')
  })

  it('production adds no localhost', () => {
    const c = resolveConfig({}, { NW_PROFILE: 'production' })
    expect(JSON.stringify(c)).not.toMatch(/127\.0\.0\.1|localhost/)
  })

  it('rejects an unknown profile', () => {
    expect(() => resolveConfig({}, { NW_PROFILE: 'staging' })).toThrow(/unknown profile/)
  })
})

describe('helpers', () => {
  it('deepMerge replaces arrays and merges objects', () => {
    expect(deepMerge({ a: { b: 1, c: [1] } }, { a: { c: [2] } })).toEqual({ a: { b: 1, c: [2] } })
    expect(deepMerge(1, undefined)).toBe(1)
  })

  it('coerce passes strings through', () => {
    expect(coerce('x', 'y', 'K')).toBe('x')
    expect(coerce(' a , b ,', [], 'K')).toEqual(['a', 'b'])
  })

  it('applyEnv leaves the base untouched', () => {
    const base = structuredClone(DEFAULTS)
    applyEnv(base, { NW_SITE__NAME: 'y' })
    expect(base.site.name).toBe('nostr.watch')
  })
})

import { describe, expect, it } from 'vitest'
import {
  differs,
  exportFileName,
  importSummary,
  moveItem,
  NAPPLET_ROW,
  NO_ROW,
  optionLabel,
  PANEL,
  panelGroups,
  sourceLabel,
  toggleItem,
} from './logic.ts'
import { REGISTRY, coerce, type PrefDef } from '../../prefs/index.ts'
import { buildFreshness, buildOrder } from '../../prefs/registry.ts'
import { freshnessNote, stepValue } from './logic.ts'
import { cycle, healthBySource, relativeAge, sourceDots } from '../shell/statusbar-logic.ts'
import { invert, shouldMorph } from '../shell/morph-logic.ts'

describe('prefs UI logic', () => {
  it('lays out the registry in the mockup groups: every key once, a row or knowingly none', () => {
    expect(PANEL.map((g) => g.id)).toEqual(['appearance', 'motion', 'data', 'nip66', 'storage', 'a11y'])
    const keys = PANEL.flatMap((g) => g.rows.map((r) => r.key))
    expect(new Set(keys).size).toBe(keys.length)
    const regKeys = (REGISTRY as readonly PrefDef[]).map((d) => d.key)
    for (const k of keys) if (k !== NAPPLET_ROW) expect(regKeys).toContain(k)
    expect([...regKeys].sort()).toEqual([...keys.filter((k) => k !== NAPPLET_ROW), ...NO_ROW].sort())
    // every option a row offers is a value the registry accepts
    for (const r of PANEL.flatMap((g) => g.rows)) {
      const def = (REGISTRY as readonly PrefDef[]).find((d) => d.key === r.key)
      if (def?.type === 'enum') for (const [v] of r.options ?? []) expect(def.options).toContain(v)
      // and every value the registry accepts is offered (the mockup's full option sets)
      if (def?.type === 'enum' && r.kind === 'seg')
        expect((r.options ?? []).map(([v]) => v).sort()).toEqual([...def.options].sort())
    }
  })
  it('puts the requested group first and keeps the rest in order', () => {
    expect(panelGroups('data').map((g) => g.id)).toEqual([
      'data',
      'appearance',
      'motion',
      'nip66',
      'storage',
      'a11y',
    ])
    expect(panelGroups().map((g) => g.id)).toEqual(PANEL.map((g) => g.id))
    expect(panelGroups('nope').map((g) => g.id)).toEqual(PANEL.map((g) => g.id))
  })
  it('compares values with their defaults', () => {
    expect(differs(['a', 'b'], ['a', 'b'])).toBe(false)
    expect(differs(['b', 'a'], ['a', 'b'])).toBe(true)
    expect(differs('dark', 'system')).toBe(true)
  })
  it('moves and toggles list items', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 5, 1)).toEqual(['a', 'b'])
    const opts = ['nip66', 'rest', 'cvm']
    expect(toggleItem(['cvm'], 'nip66', opts)).toEqual(['nip66', 'cvm'])
    expect(toggleItem(['nip66', 'cvm'], 'cvm', opts)).toEqual(['nip66'])
    expect(toggleItem(['nip66'], 'nip66', opts, true)).toEqual(['nip66'])
    expect(toggleItem(['nip66'], 'nip66', opts)).toEqual([])
  })
  it('labels and summaries', () => {
    expect(sourceLabel('rest')).toBe('API')
    expect(sourceLabel('x')).toBe('x')
    expect(optionLabel('refined-graphite')).toBe('refined graphite')
    expect(exportFileName(new Date('2026-12-17T10:00:00Z'))).toBe('nostr-watch-preferences-2026-12-17.json')
    expect(importSummary({ applied: [], rejected: [] })).toBe('nothing to import')
    expect(importSummary({ applied: ['a'], rejected: [] })).toBe('applied 1')
    expect(importSummary({ applied: [], rejected: ['x', 'y'] })).toBe('applied none; ignored 2 (x, y)')
  })
})

describe('status bar logic', () => {
  it('formats relative ages', () => {
    const now = 1_000_000_000_000
    expect(relativeAge(now / 1000 - 5, now)).toBe('5s ago')
    expect(relativeAge(now / 1000 - 120, now)).toBe('2m ago')
    expect(relativeAge(now / 1000 - 7200, now)).toBe('2h ago')
    expect(relativeAge(now / 1000 - 3 * 86400, now)).toBe('3d ago')
    expect(relativeAge(now / 1000 + 50, now)).toBe('0s ago')
  })
  it('cycles options', () => {
    expect(cycle(['a', 'b', 'c'], 'c')).toBe('a')
    expect(cycle(['a', 'b'], 'zz')).toBe('a')
  })
  it('derives dots and worst health per source', () => {
    const h = healthBySource({
      'rest:relays': { source: 'rest', state: 'closed' },
      'rest:monitors': { source: 'rest', state: 'open' },
      'cvm:relays': { source: 'cvm', state: 'half-open' },
      'nip66:relays': { source: 'nip66', state: 'weird' },
    })
    expect(h).toEqual({ rest: 'open', cvm: 'half-open', nip66: 'weird' })
    expect(sourceDots(['nip66', 'rest', 'cvm'], ['nip66', 'rest'], h)).toEqual({
      nip66: 'live',
      rest: 'down',
      cvm: 'off',
    })
    expect(sourceDots(['nip66'], ['nip66'])).toEqual({ nip66: 'live' })
  })
})

describe('morph logic', () => {
  it('inverts rects and refuses degenerate ones', () => {
    expect(
      invert({ left: 10, top: 20, width: 100, height: 10 }, { left: 0, top: 0, width: 200, height: 20 }),
    ).toBe('translate(10.0px, 20.0px) scale(0.500, 0.500)')
    expect(
      invert({ left: 0, top: 0, width: 0, height: 1 }, { left: 0, top: 0, width: 1, height: 1 }),
    ).toBeNull()
    expect(
      invert({ left: Infinity, top: 0, width: 1, height: 1 }, { left: 0, top: 0, width: 1, height: 1 }),
    ).toBeNull()
  })
  it('morphs only with motion on and a safe key', () => {
    expect(shouldMorph('full', 'cascade', 'wss://relay.x')).toBe(true)
    expect(shouldMorph('system', undefined, 'relay.x')).toBe(true)
    expect(shouldMorph('reduced', 'cascade', 'k')).toBe(false)
    expect(shouldMorph('off', 'cascade', 'k')).toBe(false)
    expect(shouldMorph('full', 'off', 'k')).toBe(false)
    expect(shouldMorph('full', 'cascade', null)).toBe(false)
    expect(shouldMorph('full', 'cascade', '<x>')).toBe(false)
  })
})

describe('freshness multiplier preference', () => {
  const def = REGISTRY.find((d) => d.key === 'nip66.freshness') as PrefDef & { type: 'number' }
  it('is a number from 1.0 to 2.0 in 0.05 steps, defaulting to the build value', () => {
    expect(def).toMatchObject({ type: 'number', min: 1, max: 2, step: 0.05, default: 1.1 })
    expect(coerce(def, 1.234)).toBe(1.25)
    expect(coerce(def, '1.15')).toBe(1.15)
    expect(coerce(def, 9)).toBe(2)
    expect(coerce(def, 0)).toBe(1)
    expect(coerce(def, 'x')).toBeUndefined()
    expect(buildFreshness({ dataset: { freshness: '1.3' } })).toBe(1.3)
    expect(buildFreshness({ dataset: { freshness: '7' } })).toBe(1.1)
    expect(buildFreshness(null)).toBe(1.1)
  })
  it('the build’s source order is the default, completed and cleaned; nip-66 is last without one', () => {
    expect(buildOrder(null)).toEqual(['rest', 'cvm', 'nip66'])
    expect(buildOrder({ dataset: { sourceOrder: 'nip66,rest,cvm' } })).toEqual(['nip66', 'rest', 'cvm'])
    expect(buildOrder({ dataset: { sourceOrder: 'cvm,bogus,cvm' } })).toEqual(['cvm', 'rest', 'nip66'])
  })
  it('steps on the grid without float drift and stops at the bounds', () => {
    expect(stepValue(1.1, 1, 1, 2, 0.05)).toBe(1.15)
    expect(stepValue(1.1, -1, 1, 2, 0.05)).toBe(1.05)
    expect(stepValue(2, 1, 1, 2, 0.05)).toBe(2)
    expect(stepValue(1, -1, 1, 2, 0.05)).toBe(1)
  })
  it('explains when NIP-66 is not the active source', () => {
    expect(freshnessNote(['nip66', 'rest'], ['nip66', 'rest', 'cvm'])).toBeNull()
    expect(freshnessNote(['rest'], ['nip66', 'rest', 'cvm'])).toMatch(/inactive/)
    expect(freshnessNote(['nip66', 'rest'], ['rest', 'nip66', 'cvm'])).toMatch(/the api is ahead/)
  })
})

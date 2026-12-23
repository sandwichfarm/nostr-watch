import { describe, expect, it } from 'vitest'
import type { RelayChange } from '../snapshot/changes.ts'
import { WatchDirector } from './director.ts'
import type { WatchEvent, WatchRelay } from './model.ts'

const relay = (
  url: string,
  operator: string | null = 'alice',
  software: Partial<WatchRelay> = {},
): WatchRelay => ({
  url,
  operator,
  geo: null,
  network: 'clearnet',
  cc: null,
  family: null,
  version: null,
  ...software,
})
const event = (
  kind: WatchEvent['kind'],
  relay: WatchRelay,
  monitor: string,
  at: number,
  extra: Partial<WatchEvent> = {},
): WatchEvent => ({
  kind,
  relay,
  monitor: { key: monitor, name: monitor, geo: null },
  at,
  ms: null,
  ...extra,
})
const director = () => new WatchDirector({ software: [] })
const urls = (events: WatchEvent[]) => events.map((e) => e.relay.url)

function update(r: WatchRelay, monitor: string, at: number, fields: Partial<RelayChange>[]): WatchEvent {
  return event('update', r, monitor, at, {
    changes: fields.map((change) => ({ url: r.url, field: 'name', monitor, at, ...change })),
  })
}

describe('WatchDirector', () => {
  it('chooses the next nonempty scene, wrapping around and independently consuming its inbox', () => {
    const d = director()
    const r = relay('wss://a.example', 'alice', { family: 'strfry', version: '1.3.0' })
    expect(d.next()).toBeNull()
    d.enqueue(event('init', r, 'm1', 1))
    d.enqueue(update(r, 'm1', 2, [{ from: 'old', to: 'new' }]))
    d.enqueue(event('check', r, 'm1', 3))

    expect(d.next()).toBe('checks')
    expect(d.next('checks')).toBe('sweep')
    expect(d.next('sweep')).toBe('init')
    expect(d.next('init')).toBe('update')
    expect(d.next('update')).toBe('version')
    expect(d.next('version')).toBe('checks')
    d.take('checks')
    expect(d.count('checks')).toBe(0)
    expect(d.count('sweep')).toBe(1)
    expect(d.next('version')).toBe('sweep')
    d.take('init')
    d.take('update')
    expect(d.next('sweep')).toBe('version')
    d.take('version')
    expect(d.next('sweep')).toBe('sweep')
    d.take('sweep')
    expect(d.next()).toBeNull()
  })

  it('replaces check reports for one monitor and normalized relay, retaining distinct monitors and fresh reports', () => {
    const d = director()
    const a = relay('WSS://A.Example:443/')
    const b = relay('wss://a.example')
    d.enqueue(event('check', a, 'm1', 1, { ms: 10 }))
    d.enqueue(event('check', b, 'm1', 2, { ms: 12 }))
    d.enqueue(event('check', b, 'm1', 2, { ms: 13 }))
    d.enqueue(event('check', b, 'm1', 1, { ms: 11 }))
    d.enqueue(event('check', b, 'm2', 3, { ms: 20 }))
    d.enqueue(event('check', relay('http://bad.example'), 'm3', 4))
    expect(d.count('checks')).toBe(2)
    expect(d.take('checks')).toEqual({
      kind: 'checks',
      key: 'alice',
      events: [event('check', b, 'm1', 2, { ms: 12 }), event('check', b, 'm2', 3, { ms: 20 })],
    })
    expect(d.count('sweep')).toBe(2)
    d.enqueue(event('check', a, 'm1', 2))
    expect(d.count('checks')).toBe(0)
    d.enqueue(event('check', a, 'm1', 4))
    expect(d.count('checks')).toBe(1)
    expect(d.take('sweep', 'm1')?.events[0]?.at).toBe(4)
    expect(d.count('sweep')).toBe(1)
  })

  it('rotates operator groups fairly and keeps other operators pending on manual selection', () => {
    const d = director()
    const a = relay('wss://a.example', 'alice')
    const b = relay('wss://b.example', 'bob')
    const c = relay('wss://c.example', null)
    d.enqueue(event('check', a, 'm1', 1))
    d.enqueue(event('check', b, 'm1', 2))
    d.enqueue(event('check', c, 'm1', 3))
    expect(d.keys('checks')).toEqual(['alice', 'bob', ''])
    expect(d.take('checks', 'absent')).toBeNull()
    expect(d.take('checks', '')?.key).toBe('')
    expect(d.count('checks')).toBe(2)
    expect(d.take('checks')?.key).toBe('alice')
    d.enqueue(event('check', a, 'm1', 4))
    d.enqueue(event('check', a, 'm2', 5))
    expect(d.keys('checks')).toEqual(['bob', 'alice'])
    expect(d.take('checks')?.key).toBe('bob')
    expect(d.take('checks')?.events).toHaveLength(2)
  })

  it('groups a monitor sweep across operators and defers newly active monitors until waiting groups run', () => {
    const d = director()
    const a = relay('wss://a.example', 'alice')
    const b = relay('wss://b.example', 'bob')
    d.enqueue(event('check', a, 'm1', 1))
    d.enqueue(event('check', b, 'm2', 2))
    d.enqueue(event('check', b, 'm1', 3))
    expect(d.keys('sweep')).toEqual(['m1', 'm2'])
    const first = d.take('sweep')
    expect(first?.key).toBe('m1')
    expect(urls(first!.events)).toEqual([a.url, b.url])
    d.enqueue(event('check', a, 'm1', 4))
    expect(d.take('sweep')?.key).toBe('m2')
    expect(d.take('sweep')?.key).toBe('m1')
    expect(d.count('sweep')).toBe(0)
    expect(d.count('checks')).toBe(3)
  })

  it('lists complete pending groups with distinct normalized relays and prefers identified operators on ties', () => {
    const d = director()
    const unknown = relay('wss://unknown.example', null)
    const alice = relay('WSS://A.Example:443/', 'alice')
    const bob = relay('wss://b.example', 'bob')
    d.enqueue(event('check', unknown, 'm1', 1))
    d.enqueue(event('check', alice, 'm1', 2))
    d.enqueue(event('check', { ...alice, url: 'wss://a.example' }, 'm2', 3))
    d.enqueue(event('check', { ...alice, url: 'wss://other.example' }, 'm2', 4))
    d.enqueue(event('check', alice, 'm1', 5))
    d.enqueue(event('check', bob, 'm2', 6))
    expect(d.groups('checks')).toEqual([
      { key: 'alice', relays: 2 },
      { key: 'bob', relays: 1 },
      { key: '', relays: 1 },
    ])
    expect(d.groups('sweep')).toEqual([
      { key: 'm1', relays: 2 },
      { key: 'm2', relays: 3 },
    ])
    expect(d.count('checks')).toBe(5)
    expect(d.count('sweep')).toBe(5)
    // Reading the plan does not consume any events or change FIFO taking.
    expect(d.take('checks')?.key).toBe('')
    expect(d.take('checks', 'alice')?.events).toHaveLength(3)
    expect(d.groups('checks')).toEqual([{ key: 'bob', relays: 1 }])
    expect(d.count('sweep')).toBe(5)
  })

  it('remembers each group’s last successful appearance across flushes, separately per scene', () => {
    const d = director()
    const alice = relay('wss://a.example', 'alice')
    const bob = relay('wss://b.example', 'bob')
    const unknown = relay('wss://c.example', null)
    d.enqueue(event('check', alice, 'alice', 1))
    d.enqueue(event('check', bob, 'bob', 2))
    d.take('checks', 'alice')
    d.take('sweep', 'bob')
    expect(d.take('checks', 'missing')).toBeNull()
    d.flush('checks')
    d.flush('sweep')
    d.enqueue(event('check', relay('wss://missing.example', 'missing'), 'm4', 3))
    d.enqueue(event('check', bob, 'bob', 3))
    d.enqueue(event('check', alice, 'alice', 4))
    d.enqueue(event('check', unknown, 'm3', 5))
    expect(d.groups('checks').map((group) => group.key)).toEqual(['missing', 'bob', '', 'alice'])
    expect(d.groups('sweep').map((group) => group.key)).toEqual(['m4', 'alice', 'm3', 'bob'])
    d.take('checks', 'bob')
    d.flush('checks')
    d.enqueue(event('check', bob, 'bob', 6))
    d.enqueue(event('check', alice, 'alice', 7))
    d.enqueue(event('check', unknown, 'm3', 8))
    expect(d.groups('checks').map((group) => group.key)).toEqual(['', 'alice', 'bob'])
    d.take('checks', '')
    d.flush('checks')
    d.enqueue(event('check', unknown, 'm3', 9))
    d.enqueue(event('check', bob, 'bob', 10))
    d.enqueue(event('check', alice, 'alice', 11))
    expect(d.groups('checks').map((group) => group.key)).toEqual(['alice', 'bob', ''])
  })

  it('flushes the outgoing check or sweep scene independently while accepting new reports', () => {
    const d = director()
    const a = relay('wss://a.example', 'alice')
    const b = relay('wss://b.example', 'bob')
    d.enqueue(event('check', a, 'm1', 1))
    d.enqueue(event('check', b, 'm2', 2))
    expect(d.take('checks')?.key).toBe('alice')

    d.flush('checks')
    expect(d.keys('checks')).toEqual([])
    expect(d.keys('sweep')).toEqual(['m1', 'm2'])
    expect(d.next('checks')).toBe('sweep')
    d.enqueue(event('check', b, 'm2', 2))
    expect(d.count('checks')).toBe(0)
    d.enqueue(event('check', b, 'm2', 3))
    expect(d.count('checks')).toBe(1)

    d.flush('sweep')
    expect(d.keys('sweep')).toEqual([])
    expect(d.keys('checks')).toEqual(['bob'])
    expect(d.next('sweep')).toBe('checks')
    d.enqueue(event('check', b, 'm2', 3))
    expect(d.count('sweep')).toBe(0)
    d.flush('checks')
    expect(d.next('checks')).toBeNull()
    d.enqueue(event('check', a, 'm1', 4))
    expect(d.count('checks')).toBe(1)
    expect(d.count('sweep')).toBe(1)
  })

  it('flushes initializations and updates while retaining their observed outcomes', () => {
    const d = director()
    const a = relay('wss://a.example')
    const b = relay('wss://b.example')
    d.enqueue(event('init', a, 'm1', 1))
    d.enqueue(update(a, 'm1', 2, [{ from: 'A', to: 'B' }]))
    d.flush('init')
    expect(d.count('init')).toBe(0)
    expect(d.count('update')).toBe(1)
    d.enqueue(event('init', a, 'm2', 3))
    d.enqueue(event('init', b, 'm1', 4))
    expect(d.count('init')).toBe(1)
    d.flush('update')
    expect(d.count('update')).toBe(0)
    expect(d.count('init')).toBe(1)
    d.enqueue(update(a, 'm2', 5, [{ from: 'A', to: 'B' }]))
    expect(d.count('update')).toBe(0)
    d.enqueue(update(a, 'm2', 6, [{ from: 'B', to: 'C' }]))
    expect(d.take('update')?.events[0]?.changes?.[0]).toMatchObject({ from: 'B', to: 'C' })
  })

  it('queues distinct initialized relays and retains excess relays for the next batch', () => {
    const d = director()
    const relays = Array.from({ length: 7 }, (_, i) => relay(`wss://r${i}.example`))
    relays.forEach((r, i) => d.enqueue(event('init', r, 'm1', i + 1)))
    d.enqueue(event('init', relay('WSS://R0.EXAMPLE:443/'), 'm2', 20))
    expect(d.count('init')).toBe(7)
    expect(urls(d.take('init')!.events)).toEqual(relays.slice(0, 5).map((r) => r.url))
    expect(d.count('init')).toBe(2)
    d.enqueue(event('init', relays[0]!, 'm3', 21))
    expect(d.count('init')).toBe(2)
    expect(urls(d.take('init')!.events)).toEqual(relays.slice(5).map((r) => r.url))
    expect(d.next()).toBeNull()
  })

  it('takes the configured initialization and update batch size without consuming the remainder', () => {
    const d = director()
    const relays = Array.from({ length: 12 }, (_, i) => relay(`wss://r${i}.example`))
    for (const [i, r] of relays.entries()) {
      d.enqueue(event('init', r, 'm1', i + 1))
      d.enqueue(update(r, 'm1', i + 1, [{ from: 'old', to: 'new' }]))
    }
    expect(d.take('init', undefined, 1)?.events).toHaveLength(1)
    expect(d.count('init')).toBe(11)
    expect(d.take('init', undefined, 10)?.events).toHaveLength(10)
    expect(d.count('init')).toBe(1)
    expect(d.take('update', undefined, 8)?.events).toHaveLength(8)
    expect(d.count('update')).toBe(4)
    expect(d.take('update', undefined, 0)?.events).toHaveLength(1)
    expect(d.take('update', undefined, 99)?.events).toHaveLength(3)
  })

  it('retains the complete grouped check, sweep and version events for aggregate presentation', () => {
    const d = director()
    for (let i = 0; i < 12; i++)
      d.enqueue(
        event(
          'check',
          relay(`wss://r${i}.example`, 'alice', { family: 'strfry', version: '2' }),
          'm1',
          i + 1,
        ),
      )
    expect(d.take('checks', 'alice', 1)?.events).toHaveLength(12)
    expect(d.take('sweep', 'm1', 1)?.events).toHaveLength(12)
    expect(d.take('version', 'strfry 2', 1)?.events).toHaveLength(12)
  })

  it('merges continuing field outcomes, suppresses duplicate outcomes after consumption, and preserves unrelated fields', () => {
    const d = director()
    const r = relay('wss://a.example')
    d.enqueue(
      update(r, 'm1', 1, [
        { from: 'A', to: 'B' },
        { field: 'self', from: 'one', to: 'two' },
      ]),
    )
    d.enqueue(update(r, 'm2', 2, [{ from: 'A', to: 'B' }]))
    d.enqueue(update(r, 'm1', 3, [{ from: 'B', to: 'C' }]))
    d.enqueue(update(r, 'm3', 4, [{ from: 'A', to: 'B' }])) // lagging monitor
    expect(d.count('update')).toBe(1)
    expect(d.take('update')?.events[0]?.changes).toEqual([
      { url: r.url, field: 'name', from: 'A', to: 'C', at: 3, monitor: 'm1' },
      { url: r.url, field: 'self', from: 'one', to: 'two', at: 1, monitor: 'm1' },
    ])
    d.enqueue(update(r, 'm2', 5, [{ from: 'B', to: 'C' }]))
    expect(d.count('update')).toBe(0)
    d.enqueue(update(r, 'm2', 6, [{ from: 'C', to: null }]))
    expect(d.take('update')?.events[0]?.changes?.[0]).toMatchObject({ from: 'C', to: null })
  })

  it('cancels a pending field reversion, allows subsequent real changes, and ignores stale reports', () => {
    const d = director()
    const r = relay('wss://a.example')
    d.enqueue(update(r, 'm1', 1, [{ from: 'A', to: 'B' }]))
    d.enqueue(update(r, 'm1', 2, [{ from: 'B', to: 'A' }]))
    expect(d.count('update')).toBe(0)
    d.enqueue(update(r, 'm3', 1, [{ from: 'A', to: 'B' }]))
    expect(d.count('update')).toBe(0)
    d.enqueue(update(r, 'm2', 3, [{ from: 'A', to: 'B' }]))
    expect(d.count('update')).toBe(1)
    expect(d.take('update')?.events[0]?.changes?.[0]).toMatchObject({ from: 'A', to: 'B' })
    d.enqueue(update(r, 'm3', 4, [{ from: 'B', to: 'A' }]))
    expect(d.take('update')?.events[0]?.changes?.[0]).toMatchObject({ from: 'B', to: 'A' })
  })

  it('nets overlapping NIP changes without reinstating already-reported outcomes', () => {
    const d = director()
    const r = relay('wss://a.example')
    d.enqueue(update(r, 'm1', 1, [{ field: 'nips', added: [11, 42], removed: [2] }]))
    d.enqueue(update(r, 'm2', 2, [{ field: 'nips', added: [42, 66], removed: [2] }]))
    d.enqueue(update(r, 'm1', 3, [{ field: 'nips', added: [2], removed: [11] }]))
    expect(d.take('update')?.events[0]?.changes).toEqual([
      { url: r.url, field: 'nips', monitor: 'm1', at: 3, added: [42, 66], removed: [] },
    ])
    d.enqueue(update(r, 'm2', 4, [{ field: 'nips', added: [42, 66], removed: [] }]))
    expect(d.count('update')).toBe(0)
    d.enqueue(update(r, 'm1', 5, [{ field: 'nips', added: [], removed: [42] }]))
    d.enqueue(update(r, 'm2', 6, [{ field: 'nips', added: [42], removed: [] }]))
    expect(d.count('update')).toBe(0)
  })

  it('keeps value-less updates and does not invent a known value when the original change omitted it', () => {
    const d = director()
    const r = relay('wss://a.example')
    d.enqueue(update(r, 'm1', 1, [{ field: 'name' }]))
    d.enqueue(update(r, 'm2', 2, [{ field: 'name' }]))
    d.enqueue(update(r, 'm1', 3, [{ field: 'name', from: 'B', to: 'C' }]))
    const change = d.take('update')?.events[0]?.changes?.[0]
    expect(change?.from).toBeUndefined()
    expect(change?.to).toBe('C')
    d.enqueue(update(r, 'm2', 4, [{ field: 'name' }]))
    expect(d.take('update')?.events[0]?.changes?.[0]?.to).toBeUndefined()
  })

  it('groups update batches by relay and does not discard relays beyond five', () => {
    const d = director()
    const relays = Array.from({ length: 8 }, (_, i) => relay(`wss://r${i}.example`))
    relays.forEach((r, i) => d.enqueue(update(r, 'm1', i + 1, [{ from: 'A', to: 'B' }])))
    d.enqueue(update(relays[0]!, 'm1', 9, [{ field: 'version', from: '0.1.0', to: '0.2.0' }]))
    expect(d.count('update')).toBe(8)
    const first = d.take('update')!
    expect(first.events[0]?.changes).toHaveLength(2)
    expect(urls(first.events)).toEqual(relays.slice(0, 5).map((r) => r.url))
    expect(d.count('update')).toBe(3)
    expect(urls(d.take('update')!.events)).toEqual(relays.slice(5).map((r) => r.url))
  })

  it('uses the available software aggregate as the version baseline and ignores missing or placeholder values', () => {
    const d = new WatchDirector({
      software: [{ family: 'strfry', relays: 2, url: null, versions: { '1.0.0': 2 } }],
    })
    const versions = ['1.0.0', 'unknown', '', '  ', 'dev', '0.0.0-dev', 'n/a', null]
    versions.forEach((version, i) => {
      const r = relay(`wss://r${i}.example`, null, { family: 'STRFRY', version })
      d.enqueue(event('check', r, 'm1', i + 1))
    })
    d.enqueue(
      event('check', relay('wss://unknown.example', null, { family: null, version: '2.0.0' }), 'm1', 9),
    )
    expect(d.count('version')).toBe(0)
    d.enqueue(
      event('check', relay('wss://new.example', null, { family: 'khatru', version: '1.0.0' }), 'm1', 10),
    )
    expect(d.keys('version')).toEqual(['khatru 1.0.0'])
  })

  it('announces each newly observed family-version once, groups its relays, and preserves other pending versions', () => {
    const d = director()
    const a = relay('wss://a.example', null, { family: 'strfry', version: '2.0.0' })
    const b = relay('wss://b.example', null, { family: 'strfry', version: '2.0.0' })
    const c = relay('wss://c.example', null, { family: 'khatru', version: '2.0.0' })
    d.enqueue(event('check', a, 'm1', 1))
    d.enqueue(event('check', a, 'm2', 2))
    d.enqueue(event('check', b, 'm1', 3))
    d.enqueue(event('check', c, 'm1', 4))
    expect(d.count('version')).toBe(2)
    const selected = d.take('version', 'strfry 2.0.0')!
    expect(urls(selected.events)).toEqual([a.url, b.url])
    d.enqueue(event('check', b, 'm1', 5))
    expect(d.count('version')).toBe(1)
    expect(d.take('version')?.key).toBe('khatru 2.0.0')
    expect(d.count('version')).toBe(0)
  })

  it('requires an observed version change on 1066 before announcing an unknown version', () => {
    const d = director()
    const r = relay('wss://a.example', null, { family: 'khatru', version: '3.0.0-rc.1' })
    d.enqueue(event('init', r, 'm1', 1))
    d.enqueue(update(r, 'm1', 2, [{ field: 'name', from: 'A', to: 'B' }]))
    d.enqueue(update(r, 'm1', 3, [{ field: 'version', from: '1.0', to: '2.0' }]))
    expect(d.count('version')).toBe(0)
    d.enqueue(update(r, 'm1', 4, [{ field: 'version', from: '2.0', to: r.version }]))
    expect(d.take('version')?.key).toBe('khatru 3.0.0-rc.1')
    d.enqueue(event('check', r, 'm1', 5))
    expect(d.count('version')).toBe(0)
  })

  it('consumes every queued version on flush, preventing another report from reannouncing it', () => {
    const d = director()
    const a = relay('wss://a.example', null, { family: 'strfry', version: '2.0.0' })
    const b = relay('wss://b.example', null, { family: 'khatru', version: '3.0.0' })
    d.enqueue(event('check', a, 'm1', 1))
    d.enqueue(event('check', b, 'm1', 2))
    d.enqueue(event('check', { ...b, url: 'wss://c.example' }, 'm2', 3))
    expect(d.count('version')).toBe(2)
    d.flush('version')
    expect(d.count('version')).toBe(0)
    expect(d.count('checks')).toBe(3)
    expect(d.count('sweep')).toBe(3)
    d.enqueue(event('check', { ...a, url: 'wss://d.example' }, 'm3', 4))
    d.enqueue(event('check', b, 'm1', 5))
    d.enqueue(update(b, 'm2', 6, [{ field: 'version', from: '2.0.0', to: '3.0.0' }]))
    expect(d.count('version')).toBe(0)
    d.enqueue(event('check', { ...a, version: '2.1.0' }, 'm1', 7))
    expect(d.keys('version')).toEqual(['strfry 2.1.0'])
  })

  it('retains the version outcomes of a large flush within the pending queue limit', () => {
    const d = director()
    const r = relay('wss://a.example', null, { family: 'strfry' })
    for (let i = 0; i < 12_000; i++) {
      d.enqueue(event('check', { ...r, version: `1.0.${i}` }, 'm1', i + 1))
    }
    expect(d.count('version')).toBe(12_000)
    d.flush('version')
    d.enqueue(event('check', { ...r, version: '1.0.0' }, 'm1', 12_001))
    expect(d.count('version')).toBe(0)
  })

  it('keeps catch-up reports in their scenes but only announces versions observed after the software snapshot', () => {
    const d = new WatchDirector({ software: [], at: 100 })
    const r = relay('wss://a.example', null, { family: 'strfry', version: '2.0.0' })
    d.enqueue(event('check', r, 'm1', 90))
    d.enqueue(update(r, 'm1', 100, [{ field: 'version', from: '1.0.0', to: '2.0.0' }]))
    expect(d.count('checks')).toBe(1)
    expect(d.count('update')).toBe(1)
    expect(d.count('version')).toBe(0)
    d.enqueue(event('check', r, 'm1', 101))
    expect(d.take('version')?.key).toBe('strfry 2.0.0')
  })

  it('bounds queues over a prolonged pause while keeping recent pending data', () => {
    const d = director()
    for (let i = 0; i < 12_050; i++) d.enqueue(event('check', relay(`wss://r${i}.example`), 'm1', i))
    expect(d.count('checks')).toBe(12_000)
    expect(d.count('sweep')).toBe(12_000)
    const batch = d.take('sweep')!
    expect(batch.events[0]?.relay.url).toBe('wss://r50.example')
    expect(batch.events.at(-1)?.relay.url).toBe('wss://r12049.example')
    expect(d.count('checks')).toBe(12_000)
  })
})

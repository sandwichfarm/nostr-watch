import { describe, expect, it } from 'vitest'
import { observeRelayInfo } from '../../../relaymon/src/delta/change-index.ts'
import { relayUrlKey } from './aggregate.ts'
import { CHANGE_FIELDS, changesFilter, deriveChanges, type ChangesInput } from './changes.ts'
import type { RawEvent } from './schema.ts'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
const K1 = '1'.repeat(64)
const K2 = '2'.repeat(64)
const NOW = 1_800_000_000
const R = 'wss://relay.example'
let n = 0
/** A 1066, `h` hours before now */
const ev = (h: number, tags: string[][], pubkey = A, url = `${R}/`): RawEvent => ({
  id: (n++).toString(16).padStart(64, '0'),
  pubkey,
  created_at: NOW - h * 3600,
  kind: 1066,
  tags: [['r', url], ...tags],
  content: '',
  sig: '',
})
const run = (events: RawEvent[], over: Partial<ChangesInput> = {}) =>
  deriveChanges({
    events,
    monitors: new Set([A, B]),
    since: NOW - 86400,
    now: NOW,
    url: (u) => (relayUrlKey(u) === relayUrlKey(R) ? R : null),
    ...over,
  })
/** The changes without who and where */
const what = (events: RawEvent[]) => run(events).map(({ url: _u, monitor: _m, at: _a, ...c }) => c)
const C = (field: string, ...v: string[]) => ['C', field, ...v]

describe('one check', () => {
  it('reads every field: values, additions, removals and nip lists', () => {
    const tags = [
      C('software', 'relay-a', 'relay-b'),
      C('version', '1', '2'),
      C('pubkey', K1, ''),
      C('self', '', K2),
      C('nips', '[1,9,42]', '[7,9,50]'),
      C('name', 'Old', 'New'),
    ]
    expect(what([ev(1, tags)])).toEqual([
      { field: 'software', from: 'relay-a', to: 'relay-b' },
      { field: 'version', from: '1', to: '2' },
      { field: 'pubkey', from: K1, to: null },
      { field: 'self', from: null, to: K2 },
      { field: 'nips', added: [7, 50], removed: [1, 42] },
      { field: 'name', from: 'Old', to: 'New' },
    ])
  })
  it('a change too long to publish is one whose values are unknown', () => {
    expect(what([ev(1, [C('name'), C('nips')])])).toEqual([{ field: 'nips' }, { field: 'name' }])
  })
  it('unknown fields and values a field can’t have are dropped; long text is cut', () => {
    const bad = [
      C('rtt', '1', '2'),
      C('constructor', 'a', 'b'),
      C('pubkey', K1, '<b>x'),
      C('nips', '[1]', '[1,"x"]'),
      C('nips', '[1]', 'nope'),
      ['C'],
    ]
    expect(what([ev(1, bad)])).toEqual([])
    expect(what([ev(1, [C('name', 'a', 'x'.repeat(900))])])[0]!.to!.length).toBeLessThanOrEqual(200)
  })
  it('ordinary delta tags say nothing on their own', () => {
    const tags = [
      ['version', '2'],
      ['-pubkey', K1],
      ['+supported_nips', '50'],
      ['N+', '4'],
      ['rtt-open', '9'],
    ]
    expect(what([ev(1, tags)])).toEqual([])
  })
})

describe('over the range', () => {
  it('goes from the first value to the last; back where it started, nothing changed', () => {
    const up = ev(3, [C('version', '1', '2')])
    expect(what([ev(2, [C('version', '2', '3')]), up])).toEqual([{ field: 'version', from: '1', to: '3' }])
    expect(what([up, ev(2, [C('version', '2', '1')])])).toEqual([])
    const nips = [ev(3, [C('nips', '[1]', '[1,9]')]), ev(2, [C('nips', '[1,9]', '[1,9,42]')])]
    expect(what(nips)).toEqual([{ field: 'nips', added: [9, 42], removed: [] }])
    expect(what([...nips, ev(1, [C('nips', '[1,9,42]', '[1]')])])).toEqual([])
  })
  it('an unknown side stays unknown', () => {
    const [known, marker] = [C('name', 'a', 'b'), C('name')]
    expect(what([ev(2, [known]), ev(1, [marker])])).toEqual([{ field: 'name', from: 'a' }])
    expect(what([ev(2, [marker]), ev(1, [known])])).toEqual([{ field: 'name', to: 'b' }])
    expect(what([ev(2, [marker]), ev(1, [marker])])).toEqual([{ field: 'name' }])
  })
})

describe('which events count', () => {
  it('the range, the chosen monitors and the known relays', () => {
    const t = [C('version', '1', '2')]
    expect(
      run([ev(25, t), ev(-1, t), ev(1, t, 'c'.repeat(64)), ev(1, t, A, 'wss://other.example/')]),
    ).toEqual([])
    expect(run([{ ...ev(1, t), kind: 30166 }])).toEqual([])
    expect(run([ev(1, t)])).toMatchObject([{ url: R, monitor: A, at: NOW - 3600 }])
  })
  it('one change seen by two monitors is one, at the first sighting; the newest wins when they differ', () => {
    const to = (v: string) => [C('version', '1', v)]
    expect(run([ev(1, to('2'), B), ev(2, to('2'))])).toMatchObject([{ monitor: A, at: NOW - 7200 }])
    expect(run([ev(1, to('3'), B), ev(2, to('2'))])).toMatchObject([{ monitor: B, to: '3' }])
  })
})

describe('what relaymon publishes', () => {
  /** The documents a monitor fetched, an hour apart, through relaymon's own change index */
  const watch = (...docs: Record<string, unknown>[]) => {
    let last: never | undefined
    return docs.map((data, i) => {
      const { info, changeTags } = observeRelayInfo(last, { data, duration: 1 } as never)
      last = info as never
      return ev(docs.length - i, changeTags)
    })
  }
  const doc = { name: 'a relay', pubkey: K1, version: '1.0.0', supported_nips: [11, 1, 9] }
  it('a first sight, an outage, a new order and a value that goes back are no change', () => {
    expect(what(watch(doc))).toEqual([])
    expect(what(watch(doc, {}, doc))).toEqual([])
    expect(what(watch(doc, { ...doc, supported_nips: [1, 9, 11] }))).toEqual([])
    expect(what(watch(doc, { ...doc, version: '2' }, doc))).toEqual([])
  })
  it('what differs after an outage is one, with both values', () => {
    expect(what(watch(doc, {}, { name: 'a relay', version: '1.1.0', supported_nips: [1, 11, 42] }))).toEqual([
      { field: 'version', from: '1.0.0', to: '1.1.0' },
      { field: 'pubkey', from: K1, to: null },
      { field: 'nips', added: [42], removed: [9] },
    ])
  })
  it('a value past the tag’s size limit arrives as a marker', () => {
    expect(what(watch(doc, { ...doc, name: 'x'.repeat(2000) }))).toEqual([{ field: 'name' }])
  })
  it('the filter asks for every field relaymon marks', () => {
    const all = { software: 's', version: '2', pubkey: K2, self: K2, supported_nips: [1], name: 'b' }
    const marked = watch(doc, all)[1]!
      .tags.filter((t) => t[0] === 'C')
      .map((t) => t[1])
    expect(marked).toEqual([...CHANGE_FIELDS])
    expect(changesFilter(5)).toEqual({ kinds: [1066], '#C': marked, since: 5 })
  })
})

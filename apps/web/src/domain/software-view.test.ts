import { describe, expect, it } from 'vitest'
import {
  familyRelays,
  fastestOnline,
  segmentOf,
  segmentRows,
  softwareScope,
  median,
  shareParts,
  softwareHHI,
  softwareListFields,
  softwareRelaysHref,
  softwareSummary,
  spreadHeights,
  versionParts,
  type SoftwareRelay,
} from './software-view'
import { decodeState } from '../table/url-state'
import { relayFields } from '../table/fields'

const relay = (over: Partial<SoftwareRelay> = {}): SoftwareRelay => ({
  state: 'online',
  cc: 'US',
  isp: 'Hetzner',
  operator: 'a'.repeat(64),
  software: { family: 'strfry', version: '1.1.3', url: 'https://github.com/hoytech/strfry' },
  rtt: { open: 100 },
  ...over,
})

describe('software view', () => {
  it('summarises a family from its relays only, as the mockup aggregates it', () => {
    const s = softwareSummary([
      relay({
        rtt: { open: 300 },
        software: { family: 'strfry', version: '1.0.4', url: 'git+https://x.git' },
      }),
      relay({ state: 'offline', cc: 'de', isp: null, operator: null, rtt: { open: 50 } }),
      relay({ cc: 'de', operator: 'b'.repeat(64), software: { family: 'strfry', version: null, url: null } }),
      relay({ rtt: { open: null }, cc: null, isp: 'A very long internet provider name, Inc.' }),
      relay({ software: { family: 'strfry', version: '1.0.4', url: 'https://github.com/hoytech/strfry' } }),
    ])
    expect(s.online).toBe(4)
    expect(s.operators).toBe(2)
    expect(s.countries).toBe(2)
    // most first; ties keep first-seen order; no version reads "unknown"
    expect(s.versions).toEqual([
      ['1.0.4', 2],
      ['1.1.3', 2],
      ['unknown', 1],
    ])
    expect(s.hosting).toEqual([
      ['Hetzner', 3],
      ['unknown', 1],
      ['A very long internet provider ', 1],
    ])
    expect(s.cc).toEqual([
      ['us', 2],
      ['de', 2],
    ])
    // online relays only: 100, 100, 300 (the null open is skipped; the offline 50 is not counted)
    expect(s.medianOpen).toBe(100)
    // the most common http(s) URL; git+https is not a link
    expect(s.repo).toBe('https://github.com/hoytech/strfry')
    expect(softwareSummary([])).toMatchObject({ online: 0, versions: [], medianOpen: null, repo: null })
  })

  it('takes the median as Python does, truncated', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 4, 9])).toBe(3)
    expect(median([1, 4])).toBe(2)
  })

  it('picks a family’s relays and its list fields', () => {
    const rs = [
      relay(),
      relay({ software: { family: 'haven', version: 'v1', url: null } }),
      relay({ state: 'stale' }),
    ]
    expect(familyRelays(rs, 'haven')).toHaveLength(1)
    expect(softwareListFields(familyRelays(rs, 'strfry'))).toEqual({
      online: 1,
      operators: 1,
      top: '1.1.3',
      spread: [2],
    })
    expect(softwareListFields([])).toEqual({ online: 0, operators: 0, top: null, spread: [] })
  })

  it('computes the HHI, the spread and the share parts', () => {
    expect(softwareHHI([6, 2])).toBe(0.625)
    expect(softwareHHI([])).toBe(0)
    expect(spreadHeights([14, 7, 1, 1, 1, 1, 1])).toEqual([14, 7, 2, 2, 2, 2])
    expect(spreadHeights([])).toEqual([])
    expect(
      shareParts([
        { label: 'a', value: 3 },
        { label: 'b', value: 1 },
      ]),
    ).toEqual([
      { label: 'a', value: 3, pct: 75, text: 'a 75.0%' },
      { label: 'b', value: 1, pct: 25, text: 'b 25.0%' },
    ])
    expect(shareParts([{ label: 'a', value: 0 }])[0]!.pct).toBe(0)
  })

  it('keeps the top four versions, then the rest as older', () => {
    const v: [string, number][] = [
      ['a', 5],
      ['b', 4],
      ['c', 3],
      ['d', 2],
      ['e', 1],
      ['f', 1],
    ]
    expect(versionParts(v).map((p) => [p.label, p.value])).toEqual([
      ['a', 5],
      ['b', 4],
      ['c', 3],
      ['d', 2],
      ['older', 2],
    ])
    expect(versionParts(v.slice(0, 4))).toHaveLength(4)
  })

  it('links to the relays table filtered to the family, which the table decodes', () => {
    const href = softwareRelaysHref('strfry')
    expect(href.startsWith('/relays/?f=')).toBe(true)
    const fields = relayFields()
    const st = decodeState(new URL(href, 'https://x').searchParams, fields, [])
    expect(st.filter).toEqual({ mode: 'and', items: [{ f: 'software', op: 'in', v: ['strfry'] }] })
  })

  it('adds the version to that link only when a rule can match it exactly', () => {
    const items = (v: string) =>
      decodeState(new URL(softwareRelaysHref('strfry', v), 'https://x').searchParams, relayFields(), [])
        .filter.items
    expect(items('1.1.3')).toEqual([
      { f: 'software', op: 'in', v: ['strfry'] },
      { f: 'version', op: 'glob', v: '1.1.3' },
    ])
    for (const v of ['unknown', '1.*', 'v?', 'x'.repeat(65)]) expect(items(v)).toHaveLength(1)
  })

  it('puts each relay in its segment of the bar: the top four versions, then older', () => {
    const v = ['a', 'b', 'c', 'unknown', 'e', 'f'].map((l): [string, number] => [l, 1])
    const seg = segmentOf(v)
    const at = (version: string | null) => seg(relay({ software: { family: 'x', version, url: null } }))
    expect([at('a'), at('c'), at(null), at('e'), at('f')]).toEqual([0, 2, 3, 4, 4])
  })

  it('writes what the page shows for the whole family and for one version', () => {
    const geo = [1, 2]
    const rs = [
      { ...relay({ rtt: { open: 300 } }), geo },
      { ...relay({ cc: 'de', isp: null }), geo: null },
      { ...relay({ state: 'offline', isp: null }), geo },
      { ...relay({ isp: null }), geo },
    ]
    const all = softwareScope(rs, { family: 'strfry', total: 4, rows: 3 })
    expect(all).toMatchObject({
      shown: '4 relays',
      vitals: ['4', '75', '100', '1', '2'],
      of: '',
      located: '3 of 4 located',
      hosting: [
        ['unknown', 100, '3'],
        ['Hetzner', 33.3, '1'],
      ],
      listed: '3 online',
      href: softwareRelaysHref('strfry'),
    })
    const one = softwareScope(rs.slice(0, 1), { family: 'strfry', total: 4, rows: 1, version: '1.1.3' })
    expect(one).toMatchObject({ shown: '1 of 4 relays', of: ' of 4', located: '', listed: '1 online' })
    expect(one.href).toBe(softwareRelaysHref('strfry', '1.1.3'))
    expect(softwareScope(rs, { family: 'x', total: 4, rows: 2 }).listed).toBe('2 fastest of 3 online')
    expect(softwareScope([], { family: 'x', total: 0, rows: 0 }).vitals).toEqual(['0', '—', '—', '0', '0'])
  })

  it('lists the fastest rows, and past them enough for every segment', () => {
    expect(
      fastestOnline([
        relay({ rtt: { open: null } }),
        relay({ rtt: { open: 9 } }),
        relay({ state: 'stale', rtt: { open: 1 } }),
        relay({ rtt: { open: 3 } }),
      ]).map((r) => r.rtt.open),
    ).toEqual([3, 9, null])
    const rows = segmentRows(['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3'], 3, 2, (r) => (r[0] === 'a' ? 0 : 1))
    expect(rows.map((x) => [x.r, x.segment, x.extra])).toEqual([
      ['a1', 0, false],
      ['a2', 0, false],
      ['a3', 0, false],
      ['b1', 1, true],
      ['b2', 1, true],
    ])
  })
})

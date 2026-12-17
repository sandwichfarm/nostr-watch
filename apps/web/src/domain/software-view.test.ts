import { describe, expect, it } from 'vitest'
import {
  familyRelays,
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
})

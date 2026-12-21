import { describe, expect, it } from 'vitest'
import {
  breadcrumbLd,
  canonical,
  datasetLd,
  metaText,
  organizationLd,
  safeJsonLd,
  websiteLd,
} from './meta.ts'
import { njumpTarget, SIMPLE_REDIRECTS } from './redirects.ts'
import { isRelayAddress, notFoundTarget, relayGuess } from './not-found.ts'
import {
  monitorPath,
  npub,
  operatorPath,
  pagedRelays,
  relayParams,
  softwarePath,
  softwareSlug,
  twins,
} from './routes.ts'
import { getSnapshot } from '../data/snapshot.ts'

const snap = getSnapshot()
const HEX = 'a'.repeat(64)

describe('meta', () => {
  it('canonical joins site and path', () => {
    expect(canonical('https://x.test/', '/relays/')).toBe('https://x.test/relays/')
    expect(canonical('https://x.test', 'a/')).toBe('https://x.test/a/')
  })
  it('safeJsonLd cannot close a script tag', () => {
    const s = safeJsonLd({ a: '</script><script>alert(1)</script>&\u2028\u2029' })
    expect(s).not.toMatch(/<|>|&|\u2028|\u2029/)
    expect(JSON.parse(s).a).toContain('</script>')
  })
  it('metaText strips control chars and clamps', () => {
    expect(metaText('a\u0000b\n  c')).toBe('a b c')
    expect(metaText(5)).toBe('')
    expect(metaText('x'.repeat(200), 10)).toHaveLength(10)
  })
  it('json-ld builders', () => {
    const site = websiteLd('https://x.test', 'n')
    expect(site['@type']).toBe('WebSite')
    expect(site.publisher['@id']).toBe(organizationLd('https://x.test/', 'n')['@id'])
    const crumbs = breadcrumbLd('https://x.test', [
      ['relays', '/relays/'],
      ['a', '/relays/wss/a/'],
    ]).itemListElement
    expect(crumbs.map((c) => [c.position, c.name, c.item])).toEqual([
      [1, 'relays', 'https://x.test/relays/'],
      [2, 'a', 'https://x.test/relays/wss/a/'],
    ])
    const d = datasetLd('https://x.test', 'n', 'd', '/relays/', 0)
    expect(d.distribution[0]!.contentUrl).toBe('https://x.test/relays/data.json')
    expect(d.dateModified).toBe('1970-01-01T00:00:00.000Z')
  })
})

describe('redirects', () => {
  it('njump only for validated note ids', () => {
    expect(njumpTarget(HEX)).toBe(`https://njump.me/${HEX}`)
    expect(njumpTarget('note1qqqqqqqqqqqqqqqq')).toMatch(/^https:\/\/njump\.me\/note1/)
    for (const bad of [
      '//evil.com',
      'javascript:alert(1)',
      '/\\evil',
      'note1ABC',
      'npub1qqqq',
      'x'.repeat(600),
      5,
      HEX.toUpperCase(),
    ])
      expect(njumpTarget(bad)).toBeNull()
  })
  it('simple redirects are on-site paths', () => {
    for (const to of Object.values(SIMPLE_REDIRECTS)) expect(to).toMatch(/^\/(?![/\\])/)
  })
  it('404 targets', () => {
    expect(notFoundTarget(`/note/${HEX}/`)).toBe(`https://njump.me/${HEX}`)
    expect(notFoundTarget('/note/javascript:alert(1)')).toBe('/')
    expect(notFoundTarget('/note/%2F%2Fevil.com')).toBe('/')
    expect(notFoundTarget('/relays/wss/new.relay.example/')).toBeNull() // looked up in place
    expect(isRelayAddress('/relays/wss/new.relay.example/')).toBe(true)
    expect(isRelayAddress('/relays/wss/new.relay.example/checks/')).toBe(true)
    expect(isRelayAddress('/relays/wss/user@evil.com/')).toBe(false)
    expect(isRelayAddress('/nothing/')).toBe(false)
    expect(notFoundTarget('//evil.com')).toBeNull()
    expect(notFoundTarget('/nothing/')).toBeNull()
  })
  it('404 sends the old site’s addresses to the pages that replaced them', () => {
    expect(notFoundTarget(`/monitors/${HEX}`)).toBe(monitorPath(HEX))
    expect(notFoundTarget(`/operators/${HEX}/`)).toBe(operatorPath(HEX))
    expect(notFoundTarget('/relays/wss/nos.lol/audits')).toBe('/relays/wss/nos.lol/audit/')
    expect(notFoundTarget('/relays/wss/nos.lol/inbox/nip-11')).toBe('/relays/wss/nos.lol/inbox/info/')
    expect(notFoundTarget('/relays/wss/nos.lol/insights/')).toBe('/relays/wss/nos.lol/')
    expect(notFoundTarget('/relays/software/Z2l0K2h0dHBzOi8v')).toBe('/software/')
    expect(notFoundTarget('/relays/geography/DE')).toBe('/relays/')
    expect(notFoundTarget('/relays/isps/example')).toBe('/relays/?group=isp')
    expect(notFoundTarget('/relays/map')).toBe('/relays/')
    expect(notFoundTarget('/relays/find/anything')).toBe('/relays/')
    // the target never matches again, so a missing page cannot loop
    expect(notFoundTarget(monitorPath(HEX))).toBeNull()
    expect(notFoundTarget('/relays/wss/nos.lol/audit/')).toBeNull()
    for (const stay of [
      '/relays/wss/filter.example/feed',
      '/relays/wss/user@evil.com/audits',
      `/monitors/${HEX}0`,
    ])
      expect(notFoundTarget(stay)).toBeNull()
  })
  it('404 relay guess', () => {
    expect(relayGuess('/nos.lol/')).toBe('wss://nos.lol/')
    expect(relayGuess('/Relay.Example.com/x/')).toBe('wss://relay.example.com/')
    expect(relayGuess('/this-page-does-not-exist/')).toBeNull()
    expect(relayGuess('/')).toBeNull()
    expect(relayGuess('/user@evil.com/')).toBeNull()
    expect(relayGuess('/%E0%A4%A/')).toBeNull()
    expect(relayGuess('/127.0.0.1/')).toBeNull()
  })
})

describe('routes', () => {
  it('software slugs are url-safe and stable', () => {
    expect(softwareSlug('Nostr-RS Relay!')).toBe('nostr-rs-relay')
    expect(softwareSlug('***')).toBe('unknown')
    expect(softwarePath('strfry')).toBe('/software/strfry/')
  })
  it('npub paths', () => {
    expect(monitorPath(HEX)).toBe(`/monitors/${npub(HEX)}/`)
    expect(operatorPath(HEX)).toMatch(/^\/operators\/npub1/)
  })
  it('paged relays respect the cap and produce params', () => {
    expect(pagedRelays(snap, 3)).toHaveLength(3)
    const r = snap.relays[0]!
    const p = relayParams(r, 'checks')
    expect(p.proto).toBe(r.proto)
    expect(p.slug.endsWith('/checks')).toBe(true)
    expect(twins('/a/')).toEqual({ md: '/a/index.md', json: '/a/data.json' })
  })
})

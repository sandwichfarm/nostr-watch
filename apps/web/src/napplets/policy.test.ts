import { describe, expect, it } from 'vitest'
import {
  configFor,
  domainsOf,
  focusRelay,
  focusMonitors,
  focusPlaces,
  placeOf,
  overPage,
  isLook,
  grantedDomains,
  intentToPath,
  isNapplet,
  isProjection,
  projectionOf,
  pageSettings,
  isOwnPath,
  missingDomains,
  sameDomains,
  srcdocDomains,
  readSlot,
  placesIn,
  shellSrc,
  themeFor,
  toHex,
  writeSlot,
  type IntentRequest,
} from './policy.ts'

const manifest = {
  kind: 35129,
  tags: [
    ['d', 'monitor-map'],
    ['R', 'intent'],
    ['R', 'outbox'],
    ['R', 'storage'],
    ['O', 'theme'],
    ['O', 'resource'],
    ['O', 'intent'],
  ],
}
const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('napplet policy', () => {
  it('serves only monitor-globe (monitor-map is deprecated, PR #1024), as a flat or a globe view', () => {
    expect(isNapplet('monitor-map')).toBe(false)
    expect(isNapplet('monitor-globe')).toBe(true)
    expect(projectionOf('flat')).toBe('flat')
    expect(projectionOf('globe')).toBe('globe')
    // remembered choices and markup from before PR #1024 read as their view
    expect(projectionOf('monitor-map')).toBe('flat')
    expect(projectionOf('monitor-globe')).toBe('globe')
    expect(projectionOf('2d')).toBeNull()
    expect(isProjection('monitor-map')).toBe(false)
    expect(isNapplet('../x')).toBe(false)
    expect(isNapplet(3)).toBe(false)
  })
  it('grants declared domains except resource, deduplicated', () => {
    expect(domainsOf(manifest, 'R')).toEqual(['intent', 'outbox', 'storage'])
    expect(grantedDomains(manifest)).toEqual(['intent', 'outbox', 'storage', 'theme'])
    expect(missingDomains(manifest, ['intent', 'outbox'])).toEqual(['storage'])
    expect(missingDomains({ kind: 1, tags: [['R', 'shell']] }, [])).toEqual([])
  })
  it('themes only with #rrggbb colours, else brand', () => {
    const t = themeFor({ scheme: 'light', bg: '#ABCDEF', fg: 'red', primary: 'url(x)', skin: 'paper' })
    expect(t.scheme).toBe('light')
    expect(t.colors.background).toBe('#abcdef')
    expect(t.colors.text).toMatch(/^#[0-9a-f]{6}$/)
    expect(t.colors.primary).not.toContain('url')
    expect(t.title).toBe('nostr.watch paper light')
    expect(themeFor({ skin: 'BAD;x' }).title).toBe('nostr.watch dark')
  })
  it('converts computed colours to hex', () => {
    expect(toHex('rgb(11, 13, 14)')).toBe('#0b0d0e')
    expect(toHex('rgba(255,0,0,0.5)')).toBe('#ff0000')
    expect(toHex(' #A0B1C2 ')).toBe('#a0b1c2')
    expect(toHex('rgb(300,0,0)')).toBeUndefined()
    expect(toHex('hsl(1 2% 3%)')).toBeUndefined()
    expect(toHex('')).toBeUndefined()
    expect(toHex(null)).toBeUndefined()
  })
  it('maps a relay or monitor open to our own page: the relay is in the payload (NAP-INTENT)', () => {
    const open = (archetype: string, payload: unknown) =>
      intentToPath({
        archetype,
        action: 'open',
        convention: `napplet:${archetype}/open`,
        payload,
        // names the napplet suggested to handle it, not the relay
        handlerHint: { address: `35129:${'9b'.repeat(32)}:relay` },
      } as IntentRequest)
    expect(open('relay', { url: 'wss://relay.damus.io/' })).toBe('/relays/wss/relay.damus.io/')
    expect(open('relay', { url: 'wss://example.com/inbox' })).toBe('/relays/wss/example.com/inbox/')
    for (const junk of [undefined, null, 'wss://a.b', [], {}, { url: 7 }, { url: 'javascript:alert(1)' }])
      expect(open('relay', junk)).toBeNull()
    expect(open('monitor', { pubkey: 'a'.repeat(64) })).toMatch(/^\/monitors\/npub1[0-9a-z]+\/$/)
    expect(open('monitor', { pubkey: 'zz' })).toBeNull()
    expect(open('other', { url: 'wss://a.b' })).toBeNull()
  })
  it('answers only the open action, under its own convention', () => {
    const ok = {
      archetype: 'relay',
      action: 'open',
      convention: 'napplet:relay/open',
      payload: { url: 'wss://a.b' },
    }
    expect(intentToPath(ok)).toBe('/relays/wss/a.b/')
    expect(intentToPath({ ...ok, action: 'edit', convention: 'napplet:relay/edit' })).toBeNull()
    expect(intentToPath({ ...ok, convention: 'napplet:monitor/open' })).toBeNull()
    expect(intentToPath({})).toBeNull()
  })
  it('accepts only same-origin section paths', () => {
    expect(isOwnPath('/relays/wss/relay.damus.io/')).toBe(true)
    expect(isOwnPath('//evil.com/relays/x/')).toBe(false)
    expect(isOwnPath('/relays//evil/')).toBe(false)
    expect(isOwnPath('https://evil.com/')).toBe(false)
    expect(isOwnPath(null)).toBe(false)
  })
  it('builds the shell URL with validated colours', () => {
    const u = new URL(shellSrc('globe', { scheme: 'light', bg: '#010203', fg: 'nope' }), 'https://x')
    expect(u.pathname).toBe('/napplets/shell/')
    expect(u.searchParams.get('napplet')).toBe('monitor-globe')
    expect(u.searchParams.get('scheme')).toBe('light')
    expect(u.searchParams.get('bg')).toBe('#010203')
    expect(u.searchParams.has('fg')).toBe(false)
    expect(new URL(shellSrc('flat', { primary: '#00ff00' }), 'https://x').searchParams.get('primary')).toBe(
      '#00ff00',
    )
  })
  it('carries a slot look, and only a known one sets napplet settings', () => {
    const u = new URL(shellSrc('flat', {}, 'panel'), 'https://x')
    expect(u.searchParams.get('look')).toBe('panel')
    expect(new URL(shellSrc('flat'), 'https://x').searchParams.has('look')).toBe(false)
    expect(configFor('flat', 'panel')).toEqual({
      projection: 'flat',
      layer: 'relays',
      legend: false,
      texture: false,
    })
    expect(configFor('flat', 'default')).toEqual({ projection: 'flat' })
    expect(configFor('globe', 'default')).toEqual({ projection: 'globe' })
    // the slot names the napplet and its view; the shell reads the projection back
    const g = new URL(shellSrc('globe', {}, 'panel'), 'https://x').searchParams
    expect([g.get('napplet'), g.get('projection')]).toEqual(['monitor-globe', 'globe'])
    // preferences › relay colours off: the page asks for ?rc=0, the shell configures tint: false
    expect(new URL(shellSrc('flat', { tint: false }, 'panel'), 'https://x').searchParams.get('rc')).toBe('0')
    expect(new URL(shellSrc('flat', { tint: true }, 'panel'), 'https://x').searchParams.has('rc')).toBe(false)
    // monitor-globe has relay colours in both views
    expect(new URL(shellSrc('globe', { tint: false }), 'https://x').searchParams.get('rc')).toBe('0')
    expect(configFor('flat', 'panel', null, [], null, '', '0')).toMatchObject({
      layer: 'relays',
      tint: false,
    })
    expect(configFor('flat', 'default', null, [], null, '', '0')).toEqual({ projection: 'flat', tint: false })
    expect(configFor('flat', 'panel', null, [], null, '', '1')).not.toHaveProperty('tint')
    // a look's settings hold in either view: only the projection differs
    expect(configFor('globe', 'panel', null, [], null, '', '0')).toEqual({
      projection: 'globe',
      layer: 'relays',
      legend: false,
      texture: false,
      tint: false,
    })
    expect(isLook('panel')).toBe(true)
    expect(isLook('javascript:')).toBe(false)
  })
  it('remembers the slot choice and tolerates junk', () => {
    const s = mem()
    s.m.set('nw.slot.v1', JSON.stringify({ home: 'monitor-globe', x: 'monitor-map', y: 'nope' }))
    expect(readSlot(s, 'home', 'flat')).toBe('globe')
    expect(readSlot(s, 'x', 'globe')).toBe('flat')
    expect(readSlot(s, 'y', 'globe')).toBe('globe')
    s.m.clear()
    expect(readSlot(s, 'home', 'flat')).toBe('flat')
    writeSlot(s, 'home', 'globe')
    expect(readSlot(s, 'home', 'flat')).toBe('globe')
    s.m.set('nw.slot.v1', '{bad')
    expect(readSlot(s, 'home', 'flat')).toBe('flat')
    writeSlot(s, 'home', 'globe')
    expect(readSlot(s, 'home', 'flat')).toBe('globe')
    s.m.set('nw.slot.v1', '[1]')
    writeSlot(s, 'x', 'flat')
    expect(readSlot(s, 'x', 'globe')).toBe('flat')
    writeSlot(null, 'x', 'flat')
    writeSlot(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('quota')
        },
      },
      'x',
      'flat',
    )
    expect(readSlot(null, 'x', 'globe')).toBe('globe')
    expect(
      readSlot(
        {
          getItem: () => {
            throw new Error('denied')
          },
        },
        'x',
        'flat',
      ),
    ).toBe('flat')
  })
  it('bakes shell plus the granted domains, sorted, into the srcdoc', () => {
    expect(srcdocDomains(manifest)).toEqual(['intent', 'outbox', 'shell', 'storage', 'theme'])
  })
  it('compares domain lists as sets', () => {
    expect(sameDomains(['shell', 'theme', 'outbox'], ['outbox', 'shell', 'theme', 'theme'])).toBe(true)
    expect(sameDomains(['shell', 'theme'], ['shell', 'theme', 'relay'])).toBe(false)
    expect(sameDomains([], [])).toBe(true)
  })

  it('focuses the relay look on one canonical relay', () => {
    expect(isLook('relay')).toBe(true)
    expect(focusRelay('wss://r.example/')).toBe('wss://r.example/')
    for (const bad of [null, 'https://r.example/', 'wss://', `wss://${'a'.repeat(600)}.example/`])
      expect(focusRelay(bad)).toBeNull()
    expect(configFor('flat', 'relay', 'wss://r.example/')).toEqual({
      projection: 'flat',
      layer: 'relay',
      relay: 'wss://r.example/',
      monitors: '',
      toolbar: false,
      legend: false,
      texture: false,
    })
    expect(configFor('flat', 'relay', 'javascript:x')).toEqual({ projection: 'flat' })
    expect(configFor('globe', 'relay', 'wss://r.example/')).toMatchObject({
      projection: 'globe',
      layer: 'relay',
    })
    const src = new URL(shellSrc('flat', {}, 'relay', 'wss://r.example/'), 'https://x.example')
    expect(src.searchParams.get('look')).toBe('relay')
    expect(src.searchParams.get('relay')).toBe('wss://r.example/')
    expect(
      new URL(shellSrc('flat', {}, 'relay', 'nope'), 'https://x.example').searchParams.has('relay'),
    ).toBe(false)
    expect(
      new URL(shellSrc('flat', {}, 'panel', 'wss://r.example/'), 'https://x.example').searchParams.has(
        'relay',
      ),
    ).toBe(false)
  })

  it('composites a translucent slot colour over the page', () => {
    expect(overPage('rgba(255, 255, 255, 0.5)', '#000000')).toBe('#808080')
    expect(overPage('rgb(1 2 3 / 50%)', '#ffffff')).toBe('#808181')
    expect(overPage('rgb(10, 20, 30)', '#ffffff')).toBe('#0a141e')
    expect(overPage('#123456', '#ffffff')).toBe('#123456')
    expect(overPage('rgba(300, 0, 0, 1)', '#000000')).toBeUndefined()
    expect(overPage('rgba(0, 0, 0, 0.5)', 'nope')).toBe('#000000')
    expect(overPage(null, '#000000')).toBeUndefined()
  })

  it('passes the reporting monitors to the relay look, not the panel', () => {
    const a = 'a'.repeat(64)
    const b = 'b'.repeat(64)
    expect(focusMonitors(`${a.toUpperCase()},${a}, ${b},x`)).toEqual([a, b])
    expect(focusMonitors(42)).toEqual([])
    expect(focusMonitors('a'.repeat(5000))).toEqual([])
    expect(configFor('flat', 'relay', 'wss://r.example/', [a, 'bad'])).toMatchObject({ monitors: a })
    const src = new URL(shellSrc('flat', {}, 'relay', 'wss://r.example/', [a, b]), 'https://x.example')
    expect(src.searchParams.get('monitors')).toBe(`${a},${b}`)
    expect(
      new URL(shellSrc('flat', {}, 'panel', null, [a]), 'https://x.example').searchParams.has('monitors'),
    ).toBe(false)
  })

  it('gives the bare looks the page monitor colour as the marker', () => {
    expect(configFor('flat', 'panel', null, [], '#56C8E8')).toMatchObject({ marker: '#56c8e8' })
    expect(configFor('flat', 'panel', null, [], 'red')).not.toHaveProperty('marker')
    expect(configFor('flat', 'default', null, [], '#56c8e8')).toEqual({ projection: 'flat' })
    const bare = new URL(shellSrc('flat', { live: '#56C8E8' }, 'monitors'), 'https://x.example')
    expect(bare.searchParams.get('live')).toBe('#56c8e8')
    const framed = new URL(shellSrc('flat', { live: '#56c8e8' }), 'https://x.example')
    expect(framed.searchParams.has('live')).toBe(false)
    expect(
      new URL(shellSrc('flat', { live: 'url(x)' }, 'panel'), 'https://x.example').searchParams.has('live'),
    ).toBe(false)
  })

  it('maps the monitors and reach looks to their monitor-globe layers', () => {
    const a = 'a'.repeat(64)
    const b = 'b'.repeat(64)
    expect(isLook('monitors')).toBe(true)
    expect(isLook('reach')).toBe(true)
    expect(isLook('globe')).toBe(false)
    expect(configFor('flat', 'monitors', null, [a, 'bad', b])).toEqual({
      projection: 'flat',
      layer: 'monitors',
      monitors: `${a},${b}`,
      legend: false,
      texture: false,
    })
    expect(configFor('flat', 'monitors')).toMatchObject({ layer: 'monitors', monitors: '' })
    expect(configFor('flat', 'reach', null, [a])).toEqual({
      projection: 'flat',
      layer: 'reach',
      monitors: a,
      toolbar: false,
      legend: false,
      texture: false,
    })
    // no monitor to reach: the napplet's defaults
    expect(configFor('flat', 'reach', null, ['bad'])).toEqual({ projection: 'flat' })
    // the same layers on the globe
    expect(configFor('globe', 'reach', null, [a])).toMatchObject({
      projection: 'globe',
      layer: 'reach',
      monitors: a,
    })
    expect(configFor('globe', 'monitors', null, [a])).toMatchObject({
      projection: 'globe',
      layer: 'monitors',
    })
    const src = new URL(shellSrc('flat', {}, 'reach', null, [a]), 'https://x.example')
    expect(src.searchParams.get('look')).toBe('reach')
    expect(src.searchParams.get('monitors')).toBe(a)
    expect(src.searchParams.has('relay')).toBe(false)
    expect(
      new URL(shellSrc('flat', {}, 'monitors', null, [b]), 'https://x.example').searchParams.get('monitors'),
    ).toBe(b)
  })

  // the operator page's location map: the snapshot's places for its relays, with no monitor
  it('maps a reach look with places and no monitors to a places-only reach layer', () => {
    const places = '40.823,-74.459,o,wss://op.example/ 52.37,4.9,x,wss://two.example/'
    expect(configFor('flat', 'reach', null, [], null, places)).toEqual({
      projection: 'flat',
      layer: 'reach',
      places,
      toolbar: false,
      legend: false,
      texture: false,
    })
    // neither monitors nor valid places: still the napplet's defaults
    expect(configFor('flat', 'reach', null, [], null, 'junk')).toEqual({ projection: 'flat' })
    const src = new URL(shellSrc('flat', {}, 'reach', null, [], places), 'https://x.example')
    expect(placesIn(src.hash)).toBe(places)
    expect(src.searchParams.has('monitors')).toBe(false)
  })

  // the monitor page's coverage map plots the snapshot's places, not only the napplet's own reports
  it('passes a reach look the places the page snapshot holds, validated', () => {
    const a = 'a'.repeat(64)
    expect(placeOf([52.3701234, 4.9], 'wss://r.example/', 'online')).toBe('52.37,4.9,o,wss://r.example/')
    expect(placeOf([-26.2, 28.05], a, 'monitor')).toBe(`-26.2,28.05,m,${a}`)
    expect(placeOf([1, 2], 'wss://s.example/', 'stale')).toBe('1,2,s,wss://s.example/')
    expect(placeOf([1, 2], 'wss://x.example/', 'offline')).toBe('1,2,x,wss://x.example/')
    expect(placeOf(null, 'wss://r.example/', 'online')).toBeNull()
    expect(placeOf([1, 2], 'https://r.example/', 'online')).toBeNull()
    expect(placeOf([1, 2], 'nothex', 'monitor')).toBeNull()
    const places = `1,2,o,wss://r.example/ 91,0,o,wss://n.example/ 1,181,o,wss://e.example/ 1,2,q,x javascript:1 -3,4,m,${a}`
    expect(focusPlaces(places)).toBe(`1,2,o,wss://r.example/ -3,4,m,${a}`)
    expect(focusPlaces(7)).toBe('')
    expect(focusPlaces('1,2,o,wss://r.example/ '.repeat(20000))).toBe('')
    expect(configFor('flat', 'reach', null, [a], null, places)).toMatchObject({
      layer: 'reach',
      places: `1,2,o,wss://r.example/ -3,4,m,${a}`,
    })
    expect(configFor('flat', 'reach', null, [a], null, 'junk')).not.toHaveProperty('places')
    const src = new URL(shellSrc('flat', {}, 'reach', null, [a], places), 'https://x.example')
    expect(placesIn(src.hash)).toBe(`1,2,o,wss://r.example/ -3,4,m,${a}`)
    // a live relays map holds well over a thousand: they stay out of the request, which servers cap (HTTP 431, 414)
    const many = Array.from({ length: 1600 }, (_, i) => `52.37,4.9,o,wss://relay-number-${i}.example/`).join(
      ' ',
    )
    const big = new URL(shellSrc('flat', {}, 'reach', null, [a], many), 'https://x.example')
    expect((big.pathname + big.search).length).toBeLessThan(1000)
    expect(placesIn(big.hash)).toBe(many)
    // only the reach look carries places
    const other = new URL(shellSrc('flat', {}, 'monitors', null, [a], places), 'https://x.example')
    expect(other.hash).toBe('')
  })

  it('passes a page context through NAP-CONFIG, validated, without overriding the look', () => {
    expect(pageSettings({ filter: 'eu', n: 3, on: true, 'bad key': 1, o: { x: 1 }, nan: NaN })).toEqual({
      filter: 'eu',
      n: 3,
      on: true,
    })
    expect(pageSettings(null)).toEqual({})
    expect(pageSettings(['x'])).toEqual({})
    expect(pageSettings({ big: 'x'.repeat(70_000) })).toEqual({})
    expect(
      configFor('globe', 'panel', null, [], null, '', null, {
        layer: 'monitor',
        projection: 'flat',
        filter: 'eu',
      }),
    ).toEqual({
      projection: 'globe',
      layer: 'relays',
      legend: false,
      texture: false,
      filter: 'eu',
    })
    const u = new URL(shellSrc('flat', {}, 'panel', null, [], '', { filter: 'eu' }), 'https://x').searchParams
    expect(JSON.parse(u.get('cfg')!)).toEqual({ filter: 'eu' })
    expect(new URL(shellSrc('flat', {}, 'panel'), 'https://x').searchParams.has('cfg')).toBe(false)
  })
})

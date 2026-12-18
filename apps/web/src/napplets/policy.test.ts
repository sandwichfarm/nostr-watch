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
  isOwnPath,
  missingDomains,
  sameDomains,
  srcdocDomains,
  readSlot,
  shellSrc,
  themeFor,
  toHex,
  writeSlot,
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
  it('knows only the two monitor napplets', () => {
    expect(isNapplet('monitor-map')).toBe(true)
    expect(isNapplet('monitor-globe')).toBe(true)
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
  it('maps intents to our own paths only', () => {
    expect(
      intentToPath({ archetype: 'relay', uri: 'napplet:relay/open?url=wss%3A%2F%2Frelay.damus.io' }),
    ).toBe('/relays/wss/relay.damus.io/')
    expect(intentToPath({ archetype: 'relay', params: { url: 'javascript:alert(1)' } })).toBeNull()
    expect(intentToPath({ archetype: 'monitor', params: { monitor: 'a'.repeat(64) } })).toMatch(
      /^\/monitors\/npub1[0-9a-z]+\/$/,
    )
    expect(intentToPath({ archetype: 'monitor', params: { monitor: 'zz' } })).toBeNull()
    expect(intentToPath({ archetype: 'other', uri: 'x?url=wss://a.b' })).toBeNull()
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
    const u = new URL(shellSrc('monitor-globe', { scheme: 'light', bg: '#010203', fg: 'nope' }), 'https://x')
    expect(u.pathname).toBe('/napplets/shell/')
    expect(u.searchParams.get('napplet')).toBe('monitor-globe')
    expect(u.searchParams.get('scheme')).toBe('light')
    expect(u.searchParams.get('bg')).toBe('#010203')
    expect(u.searchParams.has('fg')).toBe(false)
    expect(
      new URL(shellSrc('monitor-map', { primary: '#00ff00' }), 'https://x').searchParams.get('primary'),
    ).toBe('#00ff00')
  })
  it('carries a slot look, and only a known one sets napplet settings', () => {
    const u = new URL(shellSrc('monitor-map', {}, 'panel'), 'https://x')
    expect(u.searchParams.get('look')).toBe('panel')
    expect(new URL(shellSrc('monitor-map'), 'https://x').searchParams.has('look')).toBe(false)
    expect(configFor('monitor-map', 'panel')).toEqual({
      layer: 'relays',
      toolbar: false,
      legend: false,
      texture: false,
    })
    expect(configFor('monitor-map', 'default')).toEqual({})
    // preferences › relay colours off: the page asks for ?rc=0, the shell configures tint: false
    expect(
      new URL(shellSrc('monitor-map', { tint: false }, 'panel'), 'https://x').searchParams.get('rc'),
    ).toBe('0')
    expect(
      new URL(shellSrc('monitor-map', { tint: true }, 'panel'), 'https://x').searchParams.has('rc'),
    ).toBe(false)
    expect(new URL(shellSrc('monitor-globe', { tint: false }), 'https://x').searchParams.has('rc')).toBe(
      false,
    )
    expect(configFor('monitor-map', 'panel', null, [], null, '', '0')).toMatchObject({
      layer: 'relays',
      tint: false,
    })
    expect(configFor('monitor-map', 'default', null, [], null, '', '0')).toEqual({ tint: false })
    expect(configFor('monitor-map', 'panel', null, [], null, '', '1')).not.toHaveProperty('tint')
    expect(configFor('monitor-globe', 'panel', null, [], null, '', '0')).toEqual({})
    expect(configFor('monitor-globe', 'panel')).toEqual({})
    expect(isLook('panel')).toBe(true)
    expect(isLook('javascript:')).toBe(false)
  })
  it('remembers the slot choice and tolerates junk', () => {
    const s = mem()
    expect(readSlot(s, 'home', 'monitor-map')).toBe('monitor-map')
    writeSlot(s, 'home', 'monitor-globe')
    expect(readSlot(s, 'home', 'monitor-map')).toBe('monitor-globe')
    s.m.set('nw.slot.v1', '{bad')
    expect(readSlot(s, 'home', 'monitor-map')).toBe('monitor-map')
    writeSlot(s, 'home', 'monitor-globe')
    expect(readSlot(s, 'home', 'monitor-map')).toBe('monitor-globe')
    s.m.set('nw.slot.v1', '[1]')
    writeSlot(s, 'x', 'monitor-map')
    expect(readSlot(s, 'x', 'monitor-globe')).toBe('monitor-map')
    writeSlot(null, 'x', 'monitor-map')
    writeSlot(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('quota')
        },
      },
      'x',
      'monitor-map',
    )
    expect(readSlot(null, 'x', 'monitor-globe')).toBe('monitor-globe')
    expect(
      readSlot(
        {
          getItem: () => {
            throw new Error('denied')
          },
        },
        'x',
        'monitor-map',
      ),
    ).toBe('monitor-map')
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
    expect(configFor('monitor-map', 'relay', 'wss://r.example/')).toEqual({
      layer: 'relay',
      relay: 'wss://r.example/',
      monitors: '',
      toolbar: false,
      legend: false,
      texture: false,
    })
    expect(configFor('monitor-map', 'relay', 'javascript:x')).toEqual({})
    expect(configFor('monitor-globe', 'relay', 'wss://r.example/')).toEqual({})
    const src = new URL(shellSrc('monitor-map', {}, 'relay', 'wss://r.example/'), 'https://x.example')
    expect(src.searchParams.get('look')).toBe('relay')
    expect(src.searchParams.get('relay')).toBe('wss://r.example/')
    expect(
      new URL(shellSrc('monitor-map', {}, 'relay', 'nope'), 'https://x.example').searchParams.has('relay'),
    ).toBe(false)
    expect(
      new URL(shellSrc('monitor-map', {}, 'panel', 'wss://r.example/'), 'https://x.example').searchParams.has(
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
    expect(configFor('monitor-map', 'relay', 'wss://r.example/', [a, 'bad'])).toMatchObject({ monitors: a })
    const src = new URL(shellSrc('monitor-map', {}, 'relay', 'wss://r.example/', [a, b]), 'https://x.example')
    expect(src.searchParams.get('monitors')).toBe(`${a},${b}`)
    expect(
      new URL(shellSrc('monitor-map', {}, 'panel', null, [a]), 'https://x.example').searchParams.has(
        'monitors',
      ),
    ).toBe(false)
  })

  it('gives the bare looks the page monitor colour as the marker', () => {
    expect(configFor('monitor-map', 'panel', null, [], '#56C8E8')).toMatchObject({ marker: '#56c8e8' })
    expect(configFor('monitor-map', 'panel', null, [], 'red')).not.toHaveProperty('marker')
    expect(configFor('monitor-map', 'default', null, [], '#56c8e8')).toEqual({})
    const bare = new URL(shellSrc('monitor-map', { live: '#56C8E8' }, 'monitors'), 'https://x.example')
    expect(bare.searchParams.get('live')).toBe('#56c8e8')
    const framed = new URL(shellSrc('monitor-map', { live: '#56c8e8' }), 'https://x.example')
    expect(framed.searchParams.has('live')).toBe(false)
    expect(
      new URL(shellSrc('monitor-map', { live: 'url(x)' }, 'panel'), 'https://x.example').searchParams.has(
        'live',
      ),
    ).toBe(false)
  })

  it('maps the monitors and reach looks to their monitor-map layers', () => {
    const a = 'a'.repeat(64)
    const b = 'b'.repeat(64)
    expect(isLook('monitors')).toBe(true)
    expect(isLook('reach')).toBe(true)
    expect(isLook('globe')).toBe(false)
    expect(configFor('monitor-map', 'monitors', null, [a, 'bad', b])).toEqual({
      layer: 'monitors',
      monitors: `${a},${b}`,
      toolbar: false,
      legend: false,
      texture: false,
    })
    expect(configFor('monitor-map', 'monitors')).toMatchObject({ layer: 'monitors', monitors: '' })
    expect(configFor('monitor-map', 'reach', null, [a])).toEqual({
      layer: 'reach',
      monitors: a,
      toolbar: false,
      legend: false,
      texture: false,
    })
    // no monitor to reach: the napplet's defaults
    expect(configFor('monitor-map', 'reach', null, ['bad'])).toEqual({})
    expect(configFor('monitor-globe', 'reach', null, [a])).toEqual({})
    expect(configFor('monitor-globe', 'monitors', null, [a])).toEqual({})
    const src = new URL(shellSrc('monitor-map', {}, 'reach', null, [a]), 'https://x.example')
    expect(src.searchParams.get('look')).toBe('reach')
    expect(src.searchParams.get('monitors')).toBe(a)
    expect(src.searchParams.has('relay')).toBe(false)
    expect(
      new URL(shellSrc('monitor-map', {}, 'monitors', null, [b]), 'https://x.example').searchParams.get(
        'monitors',
      ),
    ).toBe(b)
  })

  // the operator page's location map: the snapshot's places for its relays, with no monitor
  it('maps a reach look with places and no monitors to a places-only reach layer', () => {
    const places = '40.823,-74.459,o,wss://op.example/ 52.37,4.9,x,wss://two.example/'
    expect(configFor('monitor-map', 'reach', null, [], null, places)).toEqual({
      layer: 'reach',
      places,
      toolbar: false,
      legend: false,
      texture: false,
    })
    // neither monitors nor valid places: still the napplet's defaults
    expect(configFor('monitor-map', 'reach', null, [], null, 'junk')).toEqual({})
    const src = new URL(shellSrc('monitor-map', {}, 'reach', null, [], places), 'https://x.example')
    expect(src.searchParams.get('places')).toBe(places)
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
    expect(configFor('monitor-map', 'reach', null, [a], null, places)).toMatchObject({
      layer: 'reach',
      places: `1,2,o,wss://r.example/ -3,4,m,${a}`,
    })
    expect(configFor('monitor-map', 'reach', null, [a], null, 'junk')).not.toHaveProperty('places')
    const src = new URL(shellSrc('monitor-map', {}, 'reach', null, [a], places), 'https://x.example')
    expect(src.searchParams.get('places')).toBe(`1,2,o,wss://r.example/ -3,4,m,${a}`)
    // only the reach look carries places
    const other = new URL(shellSrc('monitor-map', {}, 'monitors', null, [a], places), 'https://x.example')
    expect(other.searchParams.has('places')).toBe(false)
  })
})

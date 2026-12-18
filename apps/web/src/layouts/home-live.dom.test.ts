import { afterEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'applesauce-core/helpers'
import { entryOf, installHomeLive, paintRow, parseNames, relaysOf, wireStrip } from './home-live.ts'
import type { Runtime } from '../runtime/store.ts'
import { prefs } from '../prefs/index.ts'

const sk = generateSecretKey()
const me = getPublicKey(sk)
const report = (relay: string, open: number, at: number, kind = 30166): NostrEvent =>
  finalizeEvent(
    {
      kind,
      created_at: at,
      content: '',
      tags: [
        ['d', relay],
        ['rtt-open', String(open)],
      ],
    },
    sk,
  )

const row = (url: string, at: number, host: string, open: string, seen: string) =>
  `<div class="ev" data-url="${url}" data-at="${at}"><span class="muted num">x</span><a class="ellipsis rc host" href="#">${host}</a><span class="state online">online</span><span class="num">${open}</span><span class="muted ellipsis hide-sm">${seen}</span></div>`

function page(live = 'wss://nip66.example/', monitors = '') {
  document.body.innerHTML = `<section data-home-live data-live="${live}" data-monitors="${monitors}" data-names='{"${me}":"amsterdam"}'>
    <button type="button" aria-pressed="false" data-live-pause>pause</button>
    <div class="livefeed">${row('wss://a.example/', 30, 'a.example', '100 ms', 'seen by x, y')}${row('wss://b.example/', 20, 'b.example', '—', '')}${row('wss://c.example/', 10, 'c.example', '3 ms', '')}</div>
  </section>`
  return document.querySelector<HTMLElement>('[data-home-live]')!
}

/** A runtime whose pool hands the test the subscription's `next` and records the filter. */
function fakeRuntime() {
  const seen: {
    relays: string[]
    filter: Record<string, unknown>
    next?: (e: NostrEvent) => void
    closed: boolean
  } = { relays: [], filter: {}, closed: false }
  const added: NostrEvent[] = []
  const rt = {
    pool: {
      subscription(relays: string[], filter: Record<string, unknown>) {
        seen.relays = relays
        seen.filter = filter
        return {
          subscribe(o: { next: (e: NostrEvent) => void }) {
            seen.next = o.next
            return { unsubscribe: () => (seen.closed = true) }
          },
        }
      },
    },
    eventStore: { add: (e: NostrEvent) => added.push(e) },
  } as unknown as Runtime
  return { rt, seen, added }
}
const hosts = () => [...document.querySelectorAll('.ev .host')].map((a) => a.textContent)
const flush = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => {
  prefs().set('table.live', true)
  delete document.documentElement.dataset.liveAt
})

describe('home live strip', () => {
  it('parses its attributes defensively', () => {
    expect(parseNames(`{"${me}":"amsterdam","nope":"x","${'b'.repeat(64)}":3}`)).toEqual(
      new Map([[me, 'amsterdam']]),
    )
    expect(parseNames('[1]').size).toBe(0)
    expect(parseNames('{').size).toBe(0)
    expect(parseNames(undefined).size).toBe(0)
    expect(relaysOf('wss://a.example, ws://b.example, wss://c.example/path,,wss://d.example/')).toEqual([
      'wss://a.example',
      'wss://d.example/',
    ])
  })

  it('turns a report into an entry, and refuses other kinds and bad relay URLs', () => {
    const names = new Map([[me, 'amsterdam']])
    expect(entryOf(report('wss://Relay.Example/', 42, 1000), names, 1000)).toEqual({
      at: 1000,
      url: 'wss://relay.example',
      host: 'relay.example',
      state: 'online',
      open: 42,
      seenBy: ['amsterdam'],
    })
    expect(entryOf(report('wss://relay.example/', 42, 1000, 1), names, 1000)).toBeNull()
    expect(entryOf(report('https://nope.example/', 42, 1000), names, 1000)).toBeNull()
    expect(entryOf(report('wss://relay.example/', 42, 1000), new Map(), 1000)?.seenBy).toEqual([])
  })

  it('paints a row’s cells (link, tint, state, open, seen by) and leaves a malformed row alone', () => {
    const el = page()
    const r = el.querySelector<HTMLElement>('.ev')!
    paintRow(r, {
      at: 1797503944,
      url: 'wss://z.example',
      host: 'z.example',
      state: 'stale',
      open: 1234,
      seenBy: ['a', 'b'],
    })
    const a = r.querySelector('a')!
    expect(r.textContent).toContain('10:39:04')
    expect(a.getAttribute('href')).toBe('/relays/wss/z.example/')
    expect(a.style.getPropertyValue('--rc-h')).not.toBe('')
    expect(r.querySelector('.state')!.className).toBe('state stale')
    expect(r.textContent).toContain('1,234 ms')
    expect(r.textContent).toContain('seen by a, b')
    paintRow(r, { at: 1, url: 'ws://[bad', host: 'bad', state: 'online', open: null, seenBy: [] })
    expect(a.getAttribute('href')).toBe(`/relays/_/?url=${encodeURIComponent('ws://[bad')}`)
    expect(r.querySelector('.num:not(.muted)')!.textContent).toBe('—')
    const broken = document.createElement('div')
    paintRow(broken, { at: 1, url: 'wss://y.example', host: 'y', state: 'online', open: 1, seenBy: [] })
    expect(broken.textContent).toBe('')
  })

  it('puts each new verified report on top, keeps the row count, and pauses', async () => {
    const el = page()
    const { rt, seen, added } = fakeRuntime()
    const stop = wireStrip(
      el,
      () => rt,
      () => 5000,
      0,
    ) // no pacing here
    expect(el.dataset.liveReady).toBe('on')
    expect(seen.relays).toEqual(['wss://nip66.example/'])
    expect(seen.filter).toMatchObject({ kinds: [30166], since: 5000 })
    // wiring twice is a no-op
    expect(wireStrip(el, () => rt)).toBeTypeOf('function')

    const e = report('wss://new.example/', 77, 5001)
    seen.next!(e)
    seen.next!(e) // the same event again is ignored
    await flush()
    expect(hosts()).toEqual(['new.example', 'a.example', 'b.example'])
    expect(document.querySelectorAll('.ev')).toHaveLength(3)
    expect(document.querySelector('.ev')!.textContent).toContain('77 ms')
    expect(document.querySelector('.ev')!.textContent).toContain('seen by amsterdam')
    expect(document.documentElement.dataset.liveAt).toBe('5001')
    expect(added).toHaveLength(1)
    // the moved rows keep what the build gave them
    expect(document.querySelectorAll('.ev')[1]!.textContent).toContain('seen by x, y')
    expect(document.querySelectorAll('.ev')[2]!.textContent).toContain('—')

    // a forged report is dropped
    // (fields copied by name: a spread would carry applesauce's cached "verified" mark along)
    const f = report('wss://forged.example/', 1, 5002)
    const { id, pubkey, created_at, kind, tags, content } = f
    seen.next!({ id, pubkey, created_at, kind, tags, content, sig: '0'.repeat(128) })
    expect(hosts()[0]).toBe('new.example')

    const btn = el.querySelector<HTMLButtonElement>('[data-live-pause]')!
    btn.click()
    expect(btn.getAttribute('aria-pressed')).toBe('true')
    expect(btn.textContent).toBe('resume')
    seen.next!(report('wss://paused.example/', 1, 5003))
    expect(hosts()[0]).toBe('new.example')
    btn.click()
    expect(btn.textContent).toBe('pause')
    seen.next!(report('wss://resumed.example/', 1, 5004))
    expect(hosts()).toEqual(['resumed.example', 'new.example', 'a.example'])
    // a report naming no valid relay changes nothing
    seen.next!(report('nope', 1, 5005))
    expect(hosts()[0]).toBe('resumed.example')

    stop()
    expect(seen.closed).toBe(true)
    expect(el.dataset.liveReady).toBeUndefined()
    btn.click()
    expect(btn.textContent).toBe('pause') // the listener is gone
  })

  it('lets one report in per tick, keeps only the newest pending ones, and drops them on pause', () => {
    vi.useFakeTimers()
    try {
      const el = page('wss://nip66.example/', 'a'.repeat(64))
      const { rt, seen } = fakeRuntime()
      // only the chosen monitors' reports are read: this key isn't one of them
      wireStrip(
        el,
        () => rt,
        () => 5000,
        1000,
      )
      seen.next!(report('wss://other-monitor.example/', 1, 5001))
      expect(hosts()[0]).toBe('a.example')
      document.body.innerHTML = ''
      const el2 = page('wss://nip66.example/', me)
      const f = fakeRuntime()
      const stop = wireStrip(
        el2,
        () => f.rt,
        () => 5000,
        1000,
      )
      f.seen.next!(report('wss://r1.example/', 1, 5001))
      expect(hosts()[0]).toBe('r1.example') // the first enters at once
      for (const [i, h] of ['r2', 'r3', 'r4', 'r5'].entries())
        f.seen.next!(report(`wss://${h}.example/`, 1, 5002 + i))
      expect(hosts()[0]).toBe('r1.example')
      vi.advanceTimersByTime(1000)
      // three rows: only the three newest pending reports are kept (r3, r4, r5), one per tick
      expect(hosts()[0]).toBe('r3.example')
      vi.advanceTimersByTime(1000)
      expect(hosts()[0]).toBe('r4.example')
      // pause drops what is pending
      el2.querySelector<HTMLButtonElement>('[data-live-pause]')!.click()
      vi.advanceTimersByTime(5000)
      expect(hosts()).toEqual(['r4.example', 'r3.example', 'r1.example'])
      el2.querySelector<HTMLButtonElement>('[data-live-pause]')!.click()
      f.seen.next!(report('wss://r6.example/', 1, 5010))
      expect(hosts()[0]).toBe('r6.example') // the last row entered over a tick ago: at once
      f.seen.next!(report('wss://r7.example/', 1, 5011))
      expect(hosts()[0]).toBe('r6.example') // within the tick: it waits
      vi.advanceTimersByTime(1000)
      expect(hosts()[0]).toBe('r7.example')
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('wires only the pause button when live data is off', () => {
    prefs().set('table.live', false)
    const el = page()
    const { rt, seen } = fakeRuntime()
    const stop = wireStrip(el, () => rt)
    expect(seen.next).toBeUndefined()
    expect(el.dataset.liveReady).toBeUndefined()
    el.querySelector<HTMLButtonElement>('[data-live-pause]')!.click()
    expect(el.querySelector('[data-live-pause]')!.textContent).toBe('resume')
    stop()
    expect(el.dataset.wired).toBeUndefined()
    // no relays: nothing to subscribe to either
    const none = page('')
    expect(wireStrip(none, () => rt)).toBeTypeOf('function')
    expect(seen.next).toBeUndefined()
  })

  it('installs once and rewires after a client-router swap', () => {
    prefs().set('table.live', false) // no real pool in jsdom
    page()
    installHomeLive()
    installHomeLive()
    const el = document.querySelector<HTMLElement>('[data-home-live]')!
    expect(el.dataset.wired).toBe('on')
    document.dispatchEvent(new Event('astro:before-swap'))
    expect(el.dataset.wired).toBeUndefined()
    document.dispatchEvent(new Event('astro:page-load'))
    expect(document.querySelector<HTMLElement>('[data-home-live]')!.dataset.wired).toBe('on')
    document.dispatchEvent(new Event('astro:before-swap'))
  })
})

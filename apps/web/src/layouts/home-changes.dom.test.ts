import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'applesauce-core/helpers'
import { SETTLE_MS, wireChanges } from './home-changes.ts'
import type { Runtime } from '../runtime/store.ts'

const sk = generateSecretKey()
const me = getPublicKey(sk)
const NOW = 1_800_000_000
const check = (url: string, hoursAgo: number, tags: string[][], key = sk): NostrEvent =>
  finalizeEvent(
    { kind: 1066, created_at: NOW - hoursAgo * 3600, content: '', tags: [['r', url], ...tags] },
    key,
  )
const version = (from: string, to: string) => [['C', 'version', from, to]]

/** the markup of layouts/ChangeRow.astro */
const line = (url = '', at = 0, what = '') =>
  `<div class="mover-line" data-url="${url}" data-at="${at}"><a class="mover change" href="/relays/"><span class="rc grow">${url}</span><span class="what">${what}</span><time data-ago></time></a><span class="relay-actions" data-relay-actions="${url}"><button data-add-relay="${url}"></button><button class="favorite" data-add-favorites="${url}"></button><button data-relay-lists="${url}" hidden></button></span></div>`
const page = (...built: string[]) => {
  document.body.innerHTML = `<div id="changes">${built.join('')}<div class="mover none" ${built.length ? 'hidden' : ''}><span class="grow">recent changes are not available right now</span></div><template>${line()}</template></div>`
  return document.getElementById('changes')!
}
function wire(panel: HTMLElement, authors = [me]) {
  const seen = { filter: {} as Record<string, unknown>, closed: false, next: (_: NostrEvent) => {} }
  const rt = {
    pool: {
      subscription: (_: string[], filter: Record<string, unknown>) => ({
        subscribe(o: { next: (e: NostrEvent) => void }) {
          seen.filter = filter
          seen.next = o.next
          return { unsubscribe: () => (seen.closed = true) }
        },
      }),
    },
  } as unknown as Runtime
  const stop = wireChanges(
    panel,
    { relays: ['wss://nip66.example/'], authors },
    () => rt,
    () => NOW,
  )
  const send = (...es: NostrEvent[]) => {
    es.forEach((e) => seen.next(e))
    vi.advanceTimersByTime(SETTLE_MS)
  }
  return { seen, send, stop }
}
const rows = () =>
  [...document.querySelectorAll('#changes > .mover-line')].map((r) => [
    r.querySelector('.rc')!.textContent,
    r.querySelector('.what')!.textContent,
  ])
const none = () => document.querySelector<HTMLElement>('.none')!

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('live recent changes', () => {
  it('asks for the checks with changes only, over the last day, from the chosen monitors', () => {
    const { seen, stop } = wire(page())
    expect(seen.filter).toEqual({
      kinds: [1066],
      '#C': ['software', 'version', 'pubkey', 'self', 'nips', 'name'],
      since: NOW - 86400,
      limit: 500,
      authors: [me],
    })
    stop()
    expect(seen.closed).toBe(true)
    expect(wire(page(), []).seen.filter).not.toHaveProperty('authors')
  })

  it('fills an empty panel, newest first, with links, ages and the list button', () => {
    const { send } = wire(page())
    send(
      check('wss://A.example/', 3, version('1', '2')),
      check('wss://b.example/', 1, [
        ['C', 'name', 'x', '<b>y</b>'],
        ['C', 'nips', '[1]', '[1,42]'],
      ]),
    )
    expect(rows()).toEqual([
      ['b.example', 'nips +42 · name x → <b>y</b>'],
      ['a.example', 'version 1 → 2'],
    ])
    expect(none().hidden).toBe(true)
    const b = document.querySelector('#changes > .mover-line')!
    expect(b.querySelector('a')!.getAttribute('href')).toBe('/relays/wss/b.example/')
    expect(b.querySelector('time')!.dateTime).toBe(new Date((NOW - 3600) * 1000).toISOString())
    expect(b.querySelector('time')!.textContent).not.toBe('')
    expect(b.querySelector<HTMLElement>('[data-add-relay]')!.dataset.addRelay).toBe('wss://b.example')
    expect(b.querySelector<HTMLElement>('[data-relay-actions]')!.dataset.relayActions).toBe('wss://b.example')
    expect(b.querySelector<HTMLElement>('[data-add-favorites]')!.dataset.addFavorites).toBe('wss://b.example')
    expect(b.querySelector('b')).toBeNull()
  })

  it('keeps the build’s rows inside the range, except for relays the live events speak for', () => {
    const { send } = wire(
      page(
        line('wss://kept.example/', NOW - 7200, 'kept'),
        line('wss://back.example/', NOW - 10800, 'version 1 → 2'),
        line('wss://old.example/', NOW - 90000, 'old'),
      ),
    )
    expect(rows()).toHaveLength(3) // nothing arrived: nothing is touched
    send(
      check('wss://back.example/', 3, version('1', '2')),
      check('wss://back.example/', 1, version('2', '1')),
    )
    expect(rows()).toEqual([['wss://kept.example/', 'kept']])
  })

  it('says nothing changed when the last row goes', () => {
    const { send } = wire(page(line('wss://a.example/', NOW - 7200, 'version 1 → 2')))
    send(check('wss://a.example/', 2, version('1', '2')), check('wss://a.example/', 1, version('2', '1')))
    expect(rows()).toEqual([])
    expect(none().hidden).toBe(false)
    expect(none().textContent).toBe('no changes reported in the last 24 hours')
  })

  it('drops forged events, other monitors, ordinary checks and repeats', () => {
    const { send } = wire(page())
    const e = check('wss://a.example/', 1, version('1', '2'))
    const { id, pubkey, created_at, kind, tags, content } = check('wss://f.example/', 1, version('1', '2'))
    send(
      { id, pubkey, created_at, kind, tags, content, sig: '0'.repeat(128) },
      check('wss://o.example/', 1, version('1', '2'), generateSecretKey()),
      check('wss://p.example/', 1, [['version', '2']]),
      e,
      e,
    )
    expect(rows()).toEqual([['a.example', 'version 1 → 2']])
  })

  it('a focused row keeps its focus when a newer one goes above it', () => {
    const { send } = wire(page())
    send(check('wss://a.example/', 2, version('1', '2')), check('wss://b.example/', 1, version('1', '2')))
    const a = document.querySelector<HTMLElement>('a[href="/relays/wss/a.example/"]')!
    a.focus()
    send(check('wss://a.example/', 0, version('2', '3')))
    expect(rows()[0]).toEqual(['a.example', 'version 1 → 3'])
    expect(document.activeElement).toBe(a)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { listsFrom, type List } from '../../personal/lists.ts'

const store = writable<{ network: { lists: List[] } | null }>({ network: null })
vi.mock('../../personal/session.ts', () => ({ personal: { subscribe: store.subscribe } }))

const { installRelayMarks, markActions, memberships } = await import('./relay-marks.ts')
const { listAction } = await import('./list-action.ts')
const { retargetActions } = await import('./relay-actions.ts')

const event = (kind: number, tags: string[][]) =>
  ({ kind, tags, content: '', created_at: 1, pubkey: 'p', id: String(kind) + tags[0]?.[1], sig: '' }) as never
const lists = listsFrom([
  event(30002, [
    ['d', 'favorites'],
    ['relay', 'wss://a.example'],
  ]),
  event(30002, [
    ['d', 'team'],
    ['title', 'Team'],
    ['relay', 'wss://a.example'],
    ['relay', 'wss://b.example'],
  ]),
])

function actions(url: string) {
  const span = document.createElement('span')
  span.className = 'relay-actions'
  span.dataset.relayActions = url
  span.innerHTML = `<button data-add-relay="${url}"></button><button class="favorite" data-add-favorites="${url}"></button><button data-relay-lists="${url}" hidden></button>`
  return span
}

afterEach(() => {
  document.body.replaceChildren()
  store.set({ network: null })
})

describe('relay marks', () => {
  it('maps each relay to the lists that include it', () => {
    const byUrl = memberships(lists)
    expect(byUrl.get('wss://a.example')?.map((l) => l.name)).toEqual(['favorites', 'Team'])
    expect(byUrl.get('wss://b.example')?.map((l) => l.name)).toEqual(['Team'])
  })

  it('marks a saved favorite and shows how many lists a relay is on', () => {
    const el = actions('wss://a.example')
    markActions(el, memberships(lists))
    const lists$ = el.querySelector<HTMLElement>('[data-relay-lists]')!
    expect(el.hasAttribute('data-on')).toBe(true)
    expect(el.querySelector('[data-add-favorites]')!.hasAttribute('data-on')).toBe(true)
    expect(lists$.hidden).toBe(false)
    expect(lists$.dataset.count).toBe('2')
    expect(lists$.getAttribute('aria-label')).toContain('on 2 of your lists: favorites, Team')

    const other = actions('wss://b.example')
    markActions(other, memberships(lists))
    expect(other.querySelector('[data-add-favorites]')!.hasAttribute('data-on')).toBe(false)
    expect(other.querySelector<HTMLElement>('[data-relay-lists]')!.dataset.count).toBe('1')
  })

  it('marks rows added or retargeted later, and clears marks on sign-out', async () => {
    const stop = installRelayMarks(document.body)
    const first = actions('wss://a.example')
    document.body.append(first)
    store.set({ network: { lists } })
    expect(first.hasAttribute('data-on')).toBe(true)

    const late = actions('wss://b.example')
    document.body.append(late)
    await Promise.resolve()
    expect(late.querySelector<HTMLElement>('[data-relay-lists]')!.hidden).toBe(false)

    retargetActions(late, 'wss://c.example')
    await Promise.resolve()
    expect(late.querySelector<HTMLElement>('[data-relay-lists]')!.hidden).toBe(true)
    expect(late.querySelector<HTMLElement>('[data-add-favorites]')!.dataset.addFavorites).toBe(
      'wss://c.example',
    )

    store.set({ network: null })
    expect(first.hasAttribute('data-on')).toBe(false)
    stop()
  })

  it('opens the lists review from the marker or a saved star, and adds from an unsaved one', () => {
    const el = actions('wss://a.example')
    markActions(el, memberships(lists))
    expect(listAction(el.querySelector<HTMLElement>('[data-relay-lists]'))).toMatchObject({
      urls: ['wss://a.example'],
      manage: true,
    })
    expect(listAction(el.querySelector<HTMLElement>('[data-add-favorites]'))?.manage).toBe(true)
    expect(listAction(el.querySelector<HTMLElement>('[data-add-relay]'))?.manage).toBe(false)
    const other = actions('wss://c.example')
    markActions(other, memberships(lists))
    expect(listAction(other.querySelector<HTMLElement>('[data-add-favorites]'))).toMatchObject({
      favorites: true,
      manage: false,
    })
  })
})

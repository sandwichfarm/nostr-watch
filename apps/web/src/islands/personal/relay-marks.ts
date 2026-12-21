import { FAVORITES, SET, listAddress, listKey, type List } from '../../personal/lists.ts'
import { personal } from '../../personal/session.ts'
import { text } from '../../domain/format.ts'

const FAVORITE_KEY = listKey(SET, FAVORITES)

/** The signed-in visitor's lists that include each relay. Encrypted lists only count while opened. */
export function memberships(lists: readonly List[]): Map<string, List[]> {
  const byUrl = new Map<string, List[]>()
  for (const list of lists)
    for (const { url } of list.entries) {
      const on = byUrl.get(url)
      if (on) on.push(list)
      else byUrl.set(url, [list])
    }
  return byUrl
}

export function markActions(actions: HTMLElement, byUrl: ReadonlyMap<string, List[]>) {
  const raw = actions.dataset.relayActions ?? ''
  const url = listAddress(raw)
  const on = (url && byUrl.get(url)) || []
  const favorite = actions.querySelector<HTMLElement>('[data-add-favorites]')
  const lists = actions.querySelector<HTMLElement>('[data-relay-lists]')
  const saved = on.some((l) => l.key === FAVORITE_KEY)
  actions.toggleAttribute('data-on', on.length > 0)
  if (favorite) {
    favorite.toggleAttribute('data-on', saved)
    favorite.title = saved ? 'in favorites · manage its lists' : 'add to favorites'
    // A labelled star keeps its visible word in its name.
    const word = actions.classList.contains('labeled') ? 'favorite, ' : ''
    favorite.setAttribute(
      'aria-label',
      saved
        ? `${word}${raw} is in favorites, manage its lists`
        : word
          ? `${word}${raw}`
          : `add ${raw} to favorites`,
    )
  }
  if (lists) {
    const names = on.map((l) => text(l.name)).join(', ')
    lists.hidden = !on.length
    lists.toggleAttribute('data-on', on.length > 0)
    lists.dataset.count = String(on.length)
    lists.title = on.length ? `on ${names}` : ''
    lists.setAttribute(
      'aria-label',
      on.length ? `${raw} is on ${on.length} of your lists: ${names}. manage` : `${raw} lists`,
    )
  }
}

/**
 * Mark every relay's actions with the lists it is on, in server-rendered pages and islands alike, and keep
 * marking rows as islands, virtual lists and live feeds add or reuse them.
 */
export function installRelayMarks(root: HTMLElement = document.documentElement) {
  let byUrl = new Map<string, List[]>()
  let lists: readonly List[] | undefined
  let marked = false
  const mark = (node: ParentNode) => {
    if (node instanceof HTMLElement && node.matches('[data-relay-actions]')) markActions(node, byUrl)
    for (const actions of node.querySelectorAll<HTMLElement>('[data-relay-actions]'))
      markActions(actions, byUrl)
  }
  const unsubscribe = personal.subscribe(({ network }) => {
    const next = network?.lists ?? []
    if (next === lists || (!next.length && !lists?.length)) return
    lists = next
    byUrl = memberships(next)
    marked = byUrl.size > 0
    mark(root)
  })
  const observer = new MutationObserver((records) => {
    if (!marked) return
    for (const record of records) {
      if (record.type === 'attributes') markActions(record.target as HTMLElement, byUrl)
      else for (const node of record.addedNodes) if (node instanceof HTMLElement) mark(node)
    }
  })
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-relay-actions'],
  })
  // Soft navigation swaps the whole body.
  const onPageLoad = () => marked && mark(root)
  document.addEventListener('astro:page-load', onPageLoad)
  return () => {
    document.removeEventListener('astro:page-load', onPageLoad)
    unsubscribe()
    observer.disconnect()
  }
}

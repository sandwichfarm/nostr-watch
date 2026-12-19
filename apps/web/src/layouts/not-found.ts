// Picks what an address without a page shows (layouts/LiveRelay.astro): the live relay lookup or the 404. A module script
// runs once per visit, while an in-app navigation can reach a missing page any number of times, so the choice is made
// again after every swap, before the new page is painted.
import { deferIslands } from './idle.ts'
import { isRelayAddress, notFoundTarget, relayGuess } from '../seo/not-found.ts'

export const NF_RELAY = 'relay'
export const NF_NONE = '404'

export function chooseView(
  doc: Document = document,
  pathname: string = location.pathname,
  go: (to: string) => void = (to) => location.replace(to),
): void {
  for (const root of doc.querySelectorAll<HTMLElement>('[data-nf]')) {
    if (root.dataset.nf || root.closest('.choreo-ghost')) continue // chosen already, or a leaving page's copy
    const to = notFoundTarget(pathname)
    if (to) {
      go(to)
      continue
    }
    // "try it as a relay": the path's first segment as a relay host
    const guess = relayGuess(pathname)
    const a = root.querySelector<HTMLAnchorElement>('[data-try-relay]')
    if (a && guess) a.href = `/relays/_/?url=${encodeURIComponent(guess)}`
    if ('nfLookup' in root.dataset || isRelayAddress(pathname)) {
      root.dataset.nf = NF_RELAY
      root.querySelector('[data-nf-live]')?.setAttribute('data-fallback-live', '')
    } else root.dataset.nf = NF_NONE
  }
}

let installed = false

export function installNotFound(): void {
  chooseView()
  if (installed) return
  installed = true
  const choose = () => chooseView()
  document.addEventListener('astro:after-swap', choose)
  document.addEventListener('astro:page-load', choose)
  deferIslands(
    '[data-fallback-live]',
    () => import('../islands/relay/mount').then((m) => m.installRelayIslands()),
    'now', // the lookup is this page's content
  )
}

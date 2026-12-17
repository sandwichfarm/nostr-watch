/**
 * Mounts the relay-section islands into their `data-*-island` placeholders.
 *
 * Why not Astro `client:*` directives: those inject inline hydration scripts,
 * which the static CSP (script-src 'self' + one hashed head script) blocks by
 * design. This module is bundled to a same-origin file, so it is allowed, and
 * it runs again after every ClientRouter swap.
 */
import { mount, unmount } from 'svelte'
import Audit from './Audit.svelte'
import Nip11Live from './Nip11Live.svelte'
import FallbackLive from './FallbackLive.svelte'
import { isAuditableRelayUrl } from './audit-model'

type Mounted = ReturnType<typeof mount>
const live = new Map<Element, Mounted>()

function parseNips(raw: string | undefined): number[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 10_000)
    .slice(0, 200)
}

export function mountRelayIslands(root: ParentNode = document): number {
  let count = 0
  const once = (el: Element, make: () => Mounted) => {
    if (live.has(el)) return
    el.replaceChildren()
    live.set(el, make())
    count++
  }
  root.querySelectorAll<HTMLElement>('[data-audit-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    once(el, () => mount(Audit, { target: el, props: { url, supportedNips: parseNips(el.dataset.nips) } }))
  })
  root.querySelectorAll<HTMLElement>('[data-nip11-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    once(el, () => mount(Nip11Live, { target: el, props: { url } }))
  })
  root.querySelectorAll<HTMLElement>('[data-fallback-live]').forEach((el) => {
    once(el, () => mount(FallbackLive, { target: el, props: {} }))
  })
  return count
}

export function unmountRelayIslands(): void {
  for (const [el, m] of live) {
    if (!el.isConnected) {
      void unmount(m)
      live.delete(el)
    }
  }
}

export function installRelayIslands(): void {
  mountRelayIslands()
  document.addEventListener('astro:before-swap', () => {
    for (const [, m] of live) void unmount(m)
    live.clear()
  })
  document.addEventListener('astro:page-load', () => mountRelayIslands())
}

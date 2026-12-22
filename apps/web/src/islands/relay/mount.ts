/**
 * Mounts the relay-section islands into their `data-*-island` placeholders.
 *
 * Why not Astro `client:*` directives: those inject inline hydration scripts,
 * which the static CSP (script-src 'self' + one hashed head script) blocks by
 * design. This module is bundled to a same-origin file, so it is allowed, and
 * it runs again after every ClientRouter swap.
 */
import { flushSync, mount, unmount } from 'svelte'
import Audit from './Audit.svelte'
import Nip11Live from './Nip11Live.svelte'
import FallbackLive from './FallbackLive.svelte'
import Checks from './Checks.svelte'
import Updates from './Updates.svelte'
import { parseChecks, relaysOf } from './checks-model'
import type { KnownNip11 } from './relay-models'
import { TEST_OVERRIDES, testRelayOverride } from './test-overrides'
import { isAuditableRelayUrl } from './audit-model'
import { toAuditView } from '../../prefs/audit-views'
import { prefs } from '../../prefs'
import { parseCvm } from '../../sources/browser-config.ts'
import { adoptLate } from '../../motion/router'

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

const str = (v: unknown, n: number): string | null => (typeof v === 'string' && v ? v.slice(0, n) : null)

/** The page's `data-known` (the snapshot's NIP-11 fields and monitor-reported requirements); malformed → empty. */
export function parseKnown(raw: string | undefined): {
  known: KnownNip11
  requirements: { auth: boolean; payment: boolean; pow: boolean } | null
} {
  let d: Record<string, unknown> = {}
  try {
    const v = JSON.parse(raw ?? '{}')
    if (v && typeof v === 'object' && !Array.isArray(v)) d = v
  } catch {
    /* empty */
  }
  const r = d.requirements as Record<string, unknown> | undefined
  return {
    known: {
      name: str(d.name, 200),
      description: str(d.description, 2000),
      contact: str(d.contact, 200),
      software: str(d.software, 300),
      version: str(d.version, 60),
      nips: parseNips(Array.isArray(d.nips) ? d.nips.join(',') : ''),
    },
    requirements:
      r && typeof r === 'object'
        ? { auth: r.auth === true, payment: r.payment === true, pow: r.pow === true }
        : null,
  }
}

/** The page's `data-names` (monitor pubkey → name); malformed → empty. */
export function parseNames(raw: string | undefined): Record<string, string> {
  try {
    const v: unknown = JSON.parse(raw ?? '{}')
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    return Object.fromEntries(
      Object.entries(v).flatMap(([k, n]) =>
        /^[0-9a-f]{64}$/.test(k) && typeof n === 'string' && n ? [[k, n.slice(0, 60)]] : [],
      ),
    )
  } catch {
    return {}
  }
}

export function mountRelayIslands(root: ParentNode = document): number {
  let count = 0
  const once = (el: Element, make: () => Mounted) => {
    if (live.has(el) || el.closest('.choreo-ghost')) return // never into a leaving page's inert copy
    el.replaceChildren()
    live.set(el, make())
    el.setAttribute('data-hydrated', '') // from here clicks reach the island (layouts/idle › deferIslands)
    flushSync() // onMount and its first render run now, so the enter adopts the island's real DOM
    adoptLate(el as HTMLElement) // joins a running enter instead of popping in
    count++
  }
  root.querySelectorAll<HTMLElement>('[data-audit-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    // a press of the static "run audit" before the island mounted (layouts/idle › deferIslands) starts it now
    const pressed = el.dataset.queuedClick
    const queued = pressed === '1'
    if (pressed && !queued) prefs().set('appearance.auditView', toAuditView(pressed)) // its layout switch
    delete el.dataset.queuedClick
    once(el, () =>
      mount(Audit, {
        target: el,
        props: { url, supportedNips: parseNips(el.dataset.nips), autostart: queued },
      }),
    )
  })
  root.querySelectorAll<HTMLElement>('[data-nip11-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    const { known, requirements } = parseKnown(el.dataset.known)
    once(el, () => mount(Nip11Live, { target: el, props: { url, known, requirements } }))
  })
  root.querySelectorAll<HTMLElement>('[data-checks-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    const initial = parseChecks(el.dataset.checks)
    const relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(el.dataset.live)
    el.dataset.checksLive = relays.length ? 'on' : 'off'
    const network = /^[a-z0-9_-]{1,20}$/.test(el.dataset.network ?? '') ? el.dataset.network : ''
    once(el, () => mount(Checks, { target: el, props: { url, network, initial, relays } }))
  })
  root.querySelectorAll<HTMLElement>('[data-updates-island]').forEach((el) => {
    const url = el.dataset.relay
    if (!isAuditableRelayUrl(url)) return
    const relays = (TEST_OVERRIDES && testRelayOverride(location.search)) || relaysOf(el.dataset.live)
    const monitors = (el.dataset.monitors ?? '').split(',').filter((m) => /^[0-9a-f]{64}$/.test(m))
    once(el, () =>
      mount(Updates, {
        target: el,
        props: {
          url,
          mode: el.dataset.mode === 'page' ? 'page' : 'panel',
          relays,
          monitors,
          names: parseNames(el.dataset.names),
          version: str(el.dataset.version, 60),
          nips: Math.max(0, Number(el.dataset.nips) || 0),
        },
      }),
    )
  })
  root.querySelectorAll<HTMLElement>('[data-fallback-live]').forEach((el) => {
    once(el, () =>
      mount(FallbackLive, {
        target: el,
        props: {
          live: el.dataset.live ?? '',
          restBase: el.dataset.rest,
          cvm: parseCvm(el.dataset.cvm),
          indexers: el.dataset.indexers ?? '',
          monitors: el.dataset.monitors ?? '',
          onnone: () => el.closest<HTMLElement>('[data-nf]')?.setAttribute('data-nf', '404'),
          onfound: () => el.closest<HTMLElement>('[data-nf]')?.setAttribute('data-nf', 'relay'),
        },
      }),
    )
  })
  if (root.querySelector('[data-history-part]'))
    void import('./history-live.ts').then((m) => m.fillHistory(root)).catch(() => {})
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

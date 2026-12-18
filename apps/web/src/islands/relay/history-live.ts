// A prerendered overview whose build had no history for the relay: read it live and, if a monitor has some, mount the
// open line, the uptime tile and the uptime panel over the static ones. Nothing found changes nothing.
import { mount } from 'svelte'
import { verifyEvent } from 'applesauce-core/helpers/event'
import HistoryPart from './HistoryPart.svelte'
import { relaysOf } from './checks-model'
import { isAuditableRelayUrl } from './audit-model'
import { prefs } from '../../prefs/store.ts'
import { getRuntime } from '../../runtime/store.ts'
import { historyNote } from '../../domain/home-view.ts'
import { historyView, monitorName } from '../../layouts/relay-view.ts'
import { liveAuthors } from '../../sources/monitors.ts'
import { lookupRelay, type LookupPool } from '../../sources/relay-lookup.ts'

const PARTS = ['open', 'uptime', 'panel'] as const

export async function fillHistory(
  root: ParentNode,
  look: typeof lookupRelay = lookupRelay,
): Promise<boolean> {
  const els = [...root.querySelectorAll<HTMLElement>('[data-history-part]:not([data-history])')].filter(
    (el) => !el.closest('.choreo-ghost, .relay-fallback'), // the live lookup page reads its own history
  )
  const url = els[0]?.dataset.relay
  const host = document.querySelector<HTMLElement>('[data-history-sources]')
  if (!url || !host || !isAuditableRelayUrl(url)) return false
  const p = prefs()
  if (!(p.get('sources.enabled') as string[]).includes('nip66')) return false
  for (const el of els) el.dataset.history = 'looking'
  const got = await look({
    pool: getRuntime().pool as unknown as LookupPool,
    relays: relaysOf(host.dataset.live),
    url,
    monitors: liveAuthors(
      p.get('monitors.selected'),
      (host.dataset.monitors ?? '').split(',').filter(Boolean),
    ),
    multiplier: p.get('nip66.freshness') as number,
    verify: verifyEvent,
  })
  if (!got || got.relay.uptime30d == null) {
    for (const el of els) el.dataset.history = 'none'
    return false
  }
  const byPk = new Map(got.snap.monitors.map((m) => [m.pubkey, m]))
  const history = historyView(got.relay, (pk) => monitorName(byPk.get(pk), pk))
  const note = historyNote(got.snap.meta.provenance?.history)
  for (const el of els) {
    const part = PARTS.find((x) => x === el.dataset.historyPart)
    if (!el.isConnected || !part) continue
    el.replaceChildren()
    mount(HistoryPart, {
      target: el,
      props: { part, history, note, monitors: Number(el.dataset.count) || 0 },
    })
    el.dataset.history = 'live'
  }
  return true
}

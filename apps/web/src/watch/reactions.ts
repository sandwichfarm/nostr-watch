import type { Event } from 'nostr-tools/pure'
import { getRuntime, type Runtime } from '../runtime/store.ts'
import { BLOCKED, RELAYS, relayEntries } from '../personal/lists.ts'
import { verified, newer } from '../personal/network.ts'
import type { Account } from '../personal/session.ts'
import { requestEvents } from '../personal/transport.ts'
import { probeTarget } from '../local/targets.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../islands/relay/test-overrides.ts'
import { liveRelaysOf } from '../sources/browser-config.ts'
import { EmojiLibrary, reactionTemplate, readReaction, type Reaction } from './reaction-events.ts'

// Shared general-purpose relays let viewers with disjoint outboxes see one another.
// The NIP-66 monitor relays are for telemetry, and many indexers only accept profile kinds.
const COMMON = ['wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.damus.io']
const now = () => Math.floor(Date.now() / 1000)
type Routes = { indexers: string[]; shared: string[]; loopback?: boolean }
type Pool = Pick<Runtime['pool'], 'req' | 'subscription' | 'publish'>

export function reactionRoutes(host: HTMLElement): Routes {
  const local = TEST_OVERRIDES && testRelayOverride(location.search)
  if (local) return { indexers: local, shared: local, loopback: true }
  return { indexers: liveRelaysOf(host.dataset.indexers), shared: COMMON }
}

export function reactionTargets(canonical: string) {
  // Share one identity across aliases, test parameters, fragments and viewer preferences.
  const url = new URL(canonical)
  url.hash = url.search = ''
  const bare = url.href.replace(/\/+$/, '')
  return [bare + '/', bare]
}

async function destinations(pool: Pool, routes: Routes, owner: string | undefined, signal: AbortSignal) {
  const { shared, indexers } = routes
  const sources = [...new Set([...indexers, ...shared])]
  if (!owner || routes.loopback) return { read: shared, write: shared, sources }
  const records = new Map<number, Event>()
  await requestEvents(pool, sources, [{ kinds: [RELAYS, BLOCKED], authors: [owner] }], signal, (event) => {
    if (newer(event, records.get(event.kind))) records.set(event.kind, event)
  })
  const blocked = new Set(relayEntries(BLOCKED, records.get(BLOCKED)?.tags ?? []).map((r) => r.url))
  const mine = relayEntries(RELAYS, records.get(RELAYS)?.tags ?? [])
  const safe = (urls: string[]) =>
    [...new Set(urls.flatMap((url) => probeTarget(url) ?? []))].filter((url) => !blocked.has(url)).slice(0, 9)
  const readOnly = new Set(mine.filter((r) => r.access === 'read').map((r) => r.url))
  const read = safe([...shared, ...mine.filter((r) => r.access !== 'write').map((r) => r.url)])
  const write = safe([...shared, ...mine.map((r) => r.url)].filter((url) => !readOnly.has(url)))
  return { read, write, sources: safe([...write, ...indexers]) }
}

type Options = {
  account: Pick<Account, 'type' | 'pubkey' | 'signEvent'> | null
  active: () => boolean
  canonical: string
  routes: Routes
  onReaction: (item: Reaction) => void
  pool?: Pool
}

/** Public viewing and signed publishing share the same URL and verified event IDs. */
export function reactionChannel({
  account,
  active,
  canonical,
  routes,
  onReaction,
  pool = getRuntime().pool,
}: Options) {
  const abort = new AbortController()
  const { signal } = abort
  const current = () => !signal.aborted && active()
  const targets = reactionTargets(canonical)
  const seen = new Set<string>()
  const ready = destinations(pool, routes, account?.pubkey, signal)
  let watching = false
  let stop = () => {}

  function show(id: string, item: Reaction) {
    if (!current() || seen.has(id)) return
    seen.add(id)
    if (seen.size > 512) seen.delete(seen.values().next().value!)
    if (watching) onReaction(item)
  }

  function watch(enabled: boolean) {
    if (enabled === watching) return
    watching = enabled
    stop()
    if (!enabled) return
    let stopped = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let subscription: { unsubscribe(): void } | undefined
    const joined = now()
    const receive = (event: Event) => {
      const time = now()
      if (
        stopped ||
        !event ||
        seen.has(event.id) ||
        event.kind !== 17 ||
        event.created_at < Math.max(joined, time - 20) ||
        event.created_at > time + 30 ||
        event.content?.length > 256 ||
        event.tags?.length > 32 ||
        !verified(event, new Set([event.pubkey]), [17])
      )
        return
      const item = readReaction(event, targets)
      if (item) show(event.id, item)
    }
    const listen = async () => {
      const { read } = await ready
      if (stopped || !current() || !read.length) return
      const again = () => {
        if (!stopped) retry = setTimeout(listen, 15_000)
      }
      const filter = {
        kinds: [17],
        '#k': ['web'],
        '#i': targets,
        since: Math.max(joined, now() - 20),
        limit: 32,
      }
      // Verify before deduplication, including echoes of a local publication.
      subscription = pool.subscription(read, filter, { eventStore: null }).subscribe({
        next: receive,
        error: again,
        complete: again,
      })
    }
    void listen()
    stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(retry)
      subscription?.unsubscribe()
    }
  }

  async function loadEmoji(update: (items: Reaction[]) => void) {
    if (!account || account.type === 'readonly') return
    const owner = account.pubkey
    const { sources } = await ready
    if (!current()) return
    const library = new EmojiLibrary(owner)
    const accept = (event: Event) => library.ingest(event)
    await requestEvents(
      pool,
      sources,
      [
        { kinds: [10030], authors: [owner], limit: 1 },
        { kinds: [30030], authors: [owner], limit: 256 },
      ],
      signal,
      accept,
    )
    if (!current()) return
    update(library.choices())
    // Resolve only exact public set addresses in the newest preferred emoji list.
    const referenced = library.references().map((address) => {
      const [, author, ...name] = address.split(':')
      return { kinds: [30030], authors: [author!], '#d': [name.join(':')], limit: 1 }
    })
    for (let i = 0; i < referenced.length && current(); i += 32) {
      await requestEvents(pool, sources, referenced.slice(i, i + 32), signal, accept)
      if (current()) update(library.choices())
    }
  }

  async function send(item: Reaction) {
    if (!account || account.type === 'readonly' || !current())
      throw new Error('Sign in with a signer to react.')
    const template = reactionTemplate(targets[0]!, item, now())
    // Signers may modify their argument in place. Compare against an independent template.
    const { id, sig, pubkey, kind, created_at, tags, content } = await account.signEvent(
      structuredClone(template),
    )
    const signed = { id, sig, pubkey, kind, created_at, tags, content }
    if (
      !verified(signed, new Set([account.pubkey]), [17]) ||
      created_at !== template.created_at ||
      content !== template.content ||
      JSON.stringify(tags) !== JSON.stringify(template.tags)
    )
      throw new Error('Unexpected signed reaction.')
    const { write } = await ready
    if (!current()) return
    // First acceptance is sufficient. A slow outbox must not stall the controls.
    await Promise.any(
      write.map(async (url) => {
        const replies = await pool.publish([url], signed, { retries: 0, timeout: 6000 })
        if (!replies.some((reply) => reply.ok)) throw new Error('Reaction declined.')
      }),
    )
    show(id, item)
  }

  return {
    watch,
    loadEmoji,
    send,
    close() {
      abort.abort()
      stop()
    },
  }
}

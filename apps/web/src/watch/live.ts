import { verifyEvent, type Filter, type NostrEvent } from 'applesauce-core/helpers'
import { getRuntime, type Runtime } from '../runtime/store.ts'
import { prefs } from '../prefs/index.ts'
import { liveRelaysOf } from '../sources/browser-config.ts'
import { liveAuthors, parseFill } from '../sources/monitors.ts'
import { watchNip66 } from '../sources/nip66-watch.ts'
import { TEST_OVERRIDES, testRelayOverride } from '../islands/relay/test-overrides.ts'
import { changesFilter } from '../snapshot/changes.ts'
import { eventDecoder } from './events.ts'
import { watchDefaults } from './preferences.ts'
import type { FeedStatus, WatchEvent, WatchSeed } from './model.ts'

const FUTURE_S = 300
const MAX_SEEN = 12000

export function selectedAuthors(host: HTMLElement): string[] {
  const p = prefs()
  return liveAuthors(
    p.get('monitors.selected'),
    (host.dataset.monitors ?? '').split(','),
    parseFill(host.dataset.monitorFill),
    p.get('monitors.minActive'),
  )
}

/** Each filter has a bounded initial answer and stays open for subsequent matching reports. */
export function watchFilters(
  now: number,
  authors: string[],
  lookbackMinutes: number = watchDefaults.lookbackMinutes,
): Filter[] {
  const by = authors.length ? { authors } : {}
  const since = now - lookbackMinutes * 60
  return [
    { kinds: [30166], since, limit: 1500, ...by },
    { kinds: [1066], '#O': ['init'], since, limit: 500, ...by },
    { ...changesFilter(now), since, limit: 500, ...by },
  ]
}

function verified(e: NostrEvent): boolean {
  try {
    return verifyEvent(e)
  } catch {
    return false
  }
}

type WatchStream = {
  rt: Runtime
  relays: string[]
  authors: string[]
  accept: (e: NostrEvent) => boolean
  status: (s: FeedStatus) => void
  now: () => number
  lookbackMinutes: number
  retryMs: number
  responseMs: number
}

/** A REQ per configured relay lets empty EOSE count as a successful answer, and retries a failed relay independently. */
function subscribeWatch({
  rt,
  relays,
  authors,
  accept,
  status,
  now,
  lookbackMinutes,
  retryMs,
  responseMs,
}: WatchStream): () => void {
  const state = new Map(relays.map((url) => [url, 'connecting' as FeedStatus]))
  let stopped = false
  const report = () => {
    const states = [...state.values()]
    status(states.includes('live') ? 'live' : states.includes('connecting') ? 'connecting' : 'offline')
  }
  report()
  const unwatch = watchNip66(rt.pool, relays, undefined, { timeoutMs: responseMs })
  const stops = relays.map((url) => {
    let cleanup = () => {}
    let retry: ReturnType<typeof setTimeout> | undefined
    const connect = () => {
      if (stopped) return
      state.set(url, 'connecting')
      report()
      let sub: { unsubscribe(): void } | undefined
      let done = false
      const answer = () => {
        clearTimeout(timeout)
        state.set(url, 'live')
        report()
      }
      const fail = () => {
        if (stopped || done) return
        cleanup()
        state.set(url, 'offline')
        report()
        retry = setTimeout(connect, retryMs)
      }
      const timeout = setTimeout(fail, responseMs)
      cleanup = () => {
        done = true
        clearTimeout(timeout)
        sub?.unsubscribe()
      }
      try {
        // Unlike the high-level subscription's default temporary event store, this stream lets us verify before deduplication.
        sub = rt.pool.req([url], watchFilters(now(), authors, lookbackMinutes)).subscribe({
          next: (m) => {
            if (stopped || done) return
            if (m.type === 'EOSE') answer()
            else if (m.type === 'EVENT' && accept(m.event)) answer()
            else if (m.type === 'CLOSED' || m.type === 'ERROR') fail()
          },
          error: fail,
          complete: fail,
        })
        if (done || stopped) sub.unsubscribe()
      } catch {
        fail()
      }
    }
    connect()
    return () => {
      clearTimeout(retry)
      cleanup()
    }
  })
  return () => {
    stopped = true
    stops.forEach((stop) => stop())
    unwatch()
  }
}

/** Verify and hand off only fresh, valid reports, before sharing them with the runtime store. */
export function watchReceiver(
  rt: Runtime,
  seed: WatchSeed,
  onEvent: (event: WatchEvent) => void,
  now: () => number = () => Math.floor(Date.now() / 1000),
  lookbackMinutes: number = watchDefaults.lookbackMinutes,
): (e: NostrEvent, authors: ReadonlySet<string>) => boolean {
  const range = lookbackMinutes * 60
  const decode = eventDecoder(seed)
  const seen = new Set<string>()
  return (e, authors) => {
    if (!e || (e.kind !== 30166 && e.kind !== 1066) || (authors.size && !authors.has(e.pubkey))) return false
    const at = now()
    if (!Number.isSafeInteger(e.created_at) || e.created_at < at - range || e.created_at > at + FUTURE_S)
      return false
    if (!verified(e)) return false
    if (seen.has(e.id)) return true // previously verified, perhaps delivered by another relay
    const record = decode(e)
    if (!record) return false
    seen.add(e.id)
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value!)
    // Delivery never waits for the persistent event store or depends on its availability.
    void Promise.resolve()
      .then(() => rt.eventStore.add(e))
      .catch(() => {})
    onEvent(record)
    return true
  }
}

export function watchLive(
  host: HTMLElement,
  seed: WatchSeed,
  onEvent: (event: WatchEvent) => void,
  onStatus: (status: FeedStatus) => void,
  onAuthors?: (authors: string[]) => void,
  lookbackMinutes: number = watchDefaults.lookbackMinutes,
  retrySeconds: number = watchDefaults.retrySeconds,
  responseSeconds: number = watchDefaults.responseSeconds,
): () => void {
  const p = prefs()
  const now = () => Math.floor(Date.now() / 1000)
  let stop = () => {}
  let status: FeedStatus | undefined
  const report = (value: FeedStatus) => {
    if (status === value) return
    status = value
    onStatus(value)
  }
  let authors = selectedAuthors(host)
  let listening: boolean | undefined
  let receive: ReturnType<typeof watchReceiver> | undefined
  const start = () => {
    const nextAuthors = selectedAuthors(host)
    const authorsChanged =
      nextAuthors.length !== authors.length || nextAuthors.some((key) => !authors.includes(key))
    const relays =
      (TEST_OVERRIDES && testRelayOverride(globalThis.location?.search ?? '')) ||
      liveRelaysOf(host.dataset.live)
    const enabled = p.get('sources.enabled') as string[]
    const shouldListen = relays.length > 0 && p.get('table.live') !== false && enabled.includes('nip66')
    if (!authorsChanged && listening === shouldListen) return
    stop()
    stop = () => {}
    listening = shouldListen
    if (authorsChanged) {
      authors = nextAuthors
      receive = undefined // old IDs and relay metadata belong to the previous monitor selection
      onAuthors?.([...authors])
    }
    if (!shouldListen) {
      report('disabled')
      return
    }
    const wanted = new Set(authors)
    const rt = getRuntime()
    const receiver = (receive ??= watchReceiver(rt, seed, onEvent, now, lookbackMinutes))
    stop = subscribeWatch({
      rt,
      relays,
      authors,
      accept: (e) => receiver(e, wanted),
      status: report,
      now,
      lookbackMinutes,
      retryMs: retrySeconds * 1000,
      responseMs: responseSeconds * 1000,
    })
  }
  const unsubscribe = p.subscribe((_values, changed) => {
    if (
      changed.some((key) =>
        ['sources.enabled', 'table.live', 'monitors.selected', 'monitors.minActive'].includes(key),
      )
    )
      start()
  })
  start()
  return () => {
    unsubscribe()
    stop()
    stop = () => {}
  }
}

import { RelayPool } from 'applesauce-relay'
import { createTimelineLoader, isTimelineWindowCovered } from 'applesauce-loaders/loaders'
import type { RawEvent } from './schema.ts'

export interface FetchNip66Options {
  /** NIP-66 relays carrying 30166/10166. */
  relays: string[]
  /** Relays queried for kind 0 profiles (monitors and operators). */
  indexers: string[]
  /** 30166 authors. Empty = every author (not recommended for builds). */
  monitors: string[]
  /** Unix seconds lower bound for 30166. */
  since: number
  /** Unix seconds upper bound; default now. */
  until?: number
  /** Global budget in ms; partial results are returned when it elapses. */
  timeoutMs?: number
  /** Injected for tests; one pool per fetch otherwise. */
  pool?: RelayPool
}

export interface FetchNip66Result {
  events: RawEvent[]
  /** Human-readable notes about partial results (timeouts, failed relays). */
  degraded: string[]
}

const toRaw = (e: RawEvent): RawEvent => ({
  id: e.id,
  pubkey: e.pubkey,
  created_at: e.created_at,
  kind: e.kind,
  tags: e.tags,
  content: e.content,
  sig: e.sig,
})

interface Subscribable {
  subscribe(o: { next: (v: unknown) => void; error: (e: unknown) => void; complete: () => void }): {
    unsubscribe(): void
  }
}

/**
 * Collects an observable until it completes, errors (noted in `degraded`) or the shared deadline passes.
 * Written against the minimal Subscribable shape so the build needs no direct rxjs dependency.
 */
function collect(
  src: Subscribable,
  deadline: Promise<void>,
  note: string,
  degraded: string[],
): Promise<RawEvent[]> {
  return new Promise((resolve) => {
    const out: RawEvent[] = []
    let done = false
    const finish = () => {
      if (done) return
      done = true
      sub.unsubscribe()
      resolve(out)
    }
    const sub = src.subscribe({
      next: (v) => out.push(v as RawEvent),
      error: (err) => {
        degraded.push(`${note}: ${err instanceof Error ? err.message : String(err)}`)
        finish()
      },
      complete: finish,
    })
    if (done) sub.unsubscribe()
    void deadline.then(finish)
  })
}

/**
 * Node-side NIP-66 fetch for the build snapshot, using applesauce:
 * - 30166 relay discovery via createTimelineLoader (windowed, paged, per-relay coverage);
 * - 10166 monitor announcements and kind 0 profiles via pool.request (EOSE-terminated).
 * Never throws for network trouble: failures are reported in `degraded`.
 */
export async function fetchNip66(opts: FetchNip66Options): Promise<FetchNip66Result> {
  const pool = opts.pool ?? new RelayPool()
  const own = !opts.pool
  const degraded: string[] = []
  const until = opts.until ?? Math.floor(Date.now() / 1000)
  const budget = opts.timeoutMs ?? 60_000
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((r) => {
    timer = setTimeout(() => {
      timedOut = true
      r()
    }, budget)
  })

  try {
    const filter30166 = opts.monitors.length ? { kinds: [30166], authors: opts.monitors } : { kinds: [30166] }
    const loader = createTimelineLoader(pool, opts.relays, filter30166, { limit: 500, prefetch: 0 })
    const window = { since: opts.since, until }
    // A window loader keeps following until unsubscribed; stop once every source has covered (or given up on) the window.
    const settled = new Promise<void>((resolve) => {
      const sub = loader.status$.subscribe((statuses) => {
        const finished = statuses.length > 0 && statuses.every((st) => st.state !== 'loading')
        if (finished || isTimelineWindowCovered(window, statuses)) {
          for (const st of statuses)
            if (st.state === 'incomplete')
              degraded.push(`30166 ${st.source}: incomplete (${st.reason ?? 'unknown'})`)
          queueMicrotask(() => sub.unsubscribe())
          resolve()
        }
      })
      void deadline.then(() => sub.unsubscribe())
    })
    const [reports, announcements] = await Promise.all([
      collect(loader(window), Promise.race([deadline, settled]), '30166', degraded),
      collect(pool.request(opts.relays, { kinds: [10166] }), deadline, '10166', degraded),
    ])

    const authors = new Set<string>(announcements.map((e) => e.pubkey))
    for (const e of reports) {
      authors.add(e.pubkey)
      for (const t of e.tags) if (t[0] === 'p' && /^[0-9a-f]{64}$/.test(t[1] ?? '')) authors.add(t[1]!)
    }
    const profiles =
      opts.indexers.length && authors.size
        ? await collect(
            pool.request(opts.indexers, { kinds: [0], authors: [...authors].sort() }),
            deadline,
            'kind0',
            degraded,
          )
        : []

    if (timedOut) degraded.push(`timeout after ${budget} ms: partial results`)
    const seen = new Set<string>()
    const events: RawEvent[] = []
    for (const e of [...reports, ...announcements, ...profiles]) {
      if (seen.has(e.id)) continue
      seen.add(e.id)
      events.push(toRaw(e))
    }
    events.sort((a, b) => a.kind - b.kind || b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
    return { events, degraded }
  } finally {
    clearTimeout(timer)
    if (own) for (const relay of pool.relays.values()) relay.close()
  }
}

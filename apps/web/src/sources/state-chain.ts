// The current-state chain in the browser (architecture/failover.md): the visitor's source order, each answer
// validated, every failure (402, 404, timeout, empty, schema mismatch) falling through, nothing ever paid for.
// NIP-66 answers with the reports published since the build snapshot, judged per monitor (domain/freshness.ts).
import type { NostrEvent } from 'applesauce-core/helpers'
import { SourceError, type DataSource, type RelayPatch, type SourceId } from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { restSource } from './rest.ts'
import { cvmSource, type CallTool } from './cvm.ts'
import { SourceRouter, NoSourceAvailable, type Routed } from './router.ts'
import type { HealthLog, HealthSource } from './health-log.ts'

export type StateChainOptions = {
  order: string[]
  enabled: string[]
  /** the API base this build allows (undefined when the build disables it) */
  restBase?: string
  /** NIP-66: the reports since the snapshot, as patches */
  nip66: (signal?: AbortSignal) => Promise<RelayPatch[]>
  /** the CVM transport; the browser build has none yet, so the slot reports itself unavailable */
  callTool?: CallTool
  log?: HealthLog
  fetch?: typeof fetch
  timeoutMs?: number
}

export type StateOutcome = {
  source: SourceId | 'snapshot'
  patches: RelayPatch[]
  skipped: { source: SourceId; reason: string }[]
  /** one line for the panel: where the rows come from and why the sources ahead of it were passed over */
  note: string
}

const NAME: Record<string, string> = {
  rest: 'api',
  cvm: 'cvm',
  nip66: 'nip-66',
  snapshot: 'the build snapshot',
}
const SOURCES: SourceId[] = ['nip66', 'rest', 'cvm']
const noCvm: CallTool = async () => {
  throw new SourceError('cvm: no transport in this build', 'unavailable')
}

/** "current state via nip-66 · api: payment required · cvm: no transport in this build" */
export function stateNote(source: string, skipped: { source: string; reason: string }[]): string {
  const why = skipped.map(
    (s) => `${NAME[s.source] ?? s.source}: ${s.reason.replace(/^(rest|cvm|nip66): /, '')}`,
  )
  return [`current state via ${NAME[source] ?? source}`, ...why].join(' · ')
}

export async function runStateChain(o: StateChainOptions): Promise<StateOutcome> {
  const enabled = SOURCES.filter((s) => o.enabled.includes(s) && (s !== 'rest' || o.restBase))
  const order = o.order.filter((s): s is SourceId => enabled.includes(s as SourceId))
  const sources: DataSource[] = [
    { id: 'nip66', capabilities: new Set(CAPABILITIES.nip66), listRelays: o.nip66 },
    ...(o.restBase
      ? [
          restSource({
            base: o.restBase,
            timeoutMs: o.timeoutMs ?? 8000,
            rps: 2,
            fetch: o.fetch,
            pageSize: 500,
          }),
        ]
      : []),
    cvmSource({ callTool: o.callTool ?? noCvm, timeoutMs: o.timeoutMs ?? 8000 }),
  ]
  const router = new SourceRouter({ sources, enabled, order })
  const t0 = Date.now()
  let r: Routed<RelayPatch[]>
  try {
    r = await router.listRelays()
  } catch (e) {
    const skipped = e instanceof NoSourceAvailable ? e.skipped : []
    for (const s of skipped) o.log?.fail(s.source as HealthSource, s.reason)
    if (skipped.length) o.log?.failover('relays.list', skipped[0]!.source as HealthSource, 'snapshot')
    return { source: 'snapshot', patches: [], skipped, note: stateNote('snapshot', skipped) }
  }
  for (const s of r.skipped) o.log?.fail(s.source as HealthSource, s.reason)
  o.log?.ok(r.source as HealthSource, Date.now() - t0, `${r.value.length} relays`)
  if (r.skipped.length)
    o.log?.failover('relays.list', r.skipped[0]!.source as HealthSource, r.source as HealthSource)
  return { source: r.source, patches: r.value, skipped: r.skipped, note: stateNote(r.source, r.skipped) }
}

/** The NIP-66 answer: verified 30166 reports from `authors` on `relays` since the snapshot, settled by EOSE or time. */
export function nip66Since(
  pool: {
    request: (relays: string[], filter: object) => { subscribe: (o: object) => { unsubscribe(): void } }
  },
  relays: string[],
  authors: string[],
  since: number,
  toPatches: (events: NostrEvent[]) => RelayPatch[],
  verify: (e: NostrEvent) => boolean,
  ms = 8000,
): (signal?: AbortSignal) => Promise<RelayPatch[]> {
  return (signal) =>
    new Promise((resolve, reject) => {
      if (!relays.length) return reject(new SourceError('nip66: no relays configured', 'unavailable'))
      const events = new Map<string, NostrEvent>()
      let done = false
      let sub: { unsubscribe(): void } | undefined
      const finish = (err?: string) => {
        if (done) return
        done = true
        clearTimeout(timer)
        sub?.unsubscribe()
        if (err && !events.size) reject(new SourceError(`nip66: ${err}`, 'unavailable'))
        else resolve(toPatches([...events.values()]))
      }
      const timer = setTimeout(() => finish(), ms)
      signal?.addEventListener('abort', () => finish('aborted'), { once: true })
      try {
        sub = pool
          .request(relays, { kinds: [30166], since, ...(authors.length ? { authors } : {}) })
          .subscribe({
            next: (e: NostrEvent) => {
              if (e?.kind === 30166 && !events.has(e.id) && verify(e)) events.set(e.id, e)
            },
            error: (e: unknown) => finish(String((e as Error)?.message ?? e)),
            complete: () => finish(),
          })
        if (done) sub.unsubscribe()
      } catch (e) {
        finish(String((e as Error)?.message ?? e))
      }
    })
}

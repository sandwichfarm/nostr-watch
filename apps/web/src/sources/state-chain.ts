// The current-state chain in the browser (architecture/failover.md): the visitor's source order, each answer
// validated, every failure (402, 404, timeout, empty, schema mismatch) falling through, nothing ever paid for.
// NIP-66 answers with the reports published since the build snapshot, judged per monitor (domain/freshness.ts).
import type { NostrEvent } from 'applesauce-core/helpers'
import { queryRelays, type RequestPool } from './relay-query.ts'
import { relayKey, SourceError, type DataSource, type RelayPatch, type SourceId } from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { restSource } from './rest.ts'
import { cvmSource, lazyCvmCallTool, type CallTool } from './cvm.ts'
import { SourceRouter, NoSourceAvailable, type Routed } from './router.ts'
import type { HealthLog, HealthSource } from './health-log.ts'

export type StateChainOptions = {
  order: string[]
  enabled: string[]
  /** Setting this to false keeps automatic lookups on the visitor's first enabled source. */
  failover?: boolean
  /** the API base this build allows (undefined when the build disables it) */
  restBase?: string
  /** NIP-66: the reports since the snapshot, as patches */
  nip66: (signal?: AbortSignal) => Promise<RelayPatch[]>
  /** The transport opens only when this lookup reaches CVM. Tests can supply an in-process tool. */
  cvm?: { pubkey: string; relays: string[] }
  callTool?: CallTool
  /** On a relay page, ask each source for this address only. */
  relay?: string
  /** A healthy empty delta leaves a prerendered relay's snapshot intact. */
  hasSnapshot?: boolean
  log?: HealthLog
  signal?: AbortSignal
  fetch?: typeof fetch
  timeoutMs?: number
}

export type StateOutcome = {
  source: SourceId | 'local'
  patches: RelayPatch[]
  skipped: { source: SourceId; reason: string }[]
  /** one line for the panel: where the rows come from and why the sources ahead of it were passed over */
  note: string
  /** Record a switch to local only after the visitor accepts. */
  confirmLocal?: () => void
}

const NAME: Record<string, string> = {
  rest: 'api',
  cvm: 'cvm',
  nip66: 'nip-66',
  snapshot: 'the build snapshot',
  local: 'local tests',
}
const SOURCES: SourceId[] = ['rest', 'cvm', 'nip66']

/** "current state via nip-66 · api: payment required · cvm: timeout relays/online" */
export function stateNote(source: string, skipped: { source: string; reason: string }[]): string {
  const why = skipped.map(
    (s) => `${NAME[s.source] ?? s.source}: ${s.reason.replace(/^(rest|cvm|nip66): /, '')}`,
  )
  return [`current state via ${NAME[source] ?? source}`, ...why].join(' · ')
}

const cancelled = (): StateOutcome => ({ source: 'snapshot', patches: [], skipped: [], note: '' })

export async function runStateChain(o: StateChainOptions): Promise<StateOutcome> {
  const { signal } = o
  if (signal?.aborted) return cancelled()
  const session = o.cvm && !o.callTool ? lazyCvmCallTool(o.cvm.pubkey, o.cvm.relays) : undefined
  const callTool = o.callTool ?? session
  const enabled = SOURCES.filter(
    (s) => o.enabled.includes(s) && (s !== 'rest' || o.restBase) && (s !== 'cvm' || callTool),
  )
  const order = o.order.filter((s): s is SourceId => enabled.includes(s as SourceId))
  const sources: DataSource[] = [
    { id: 'nip66', capabilities: new Set(CAPABILITIES.nip66), listRelays: o.nip66 },
    ...(o.restBase
      ? [
          restSource({
            base: o.restBase,
            timeoutMs: o.timeoutMs ?? 8000,
            rps: 8,
            fetch: o.fetch,
          }),
        ]
      : []),
    ...(callTool ? [cvmSource({ callTool, timeoutMs: o.timeoutMs ?? 8000 })] : []),
  ]
  const allowed = o.failover === false ? (order.length ? order : enabled).slice(0, 1) : enabled
  const router = new SourceRouter({ sources, enabled: allowed, order })
  const t0 = Date.now()
  let r: Routed<RelayPatch[]>
  const url = o.relay
  const capability = url ? 'relay.state' : 'relays.list'
  try {
    r = url
      ? await router.request<RelayPatch[]>(
          'relay.state',
          async (source) => {
            if (source.id === 'nip66') return o.nip66(signal)
            const patch = await source.relayState!(url, signal)
            return patch ? [patch] : []
          },
          (rows, source) => {
            if (!rows.length && source === 'nip66' && o.hasSnapshot) return null
            if (!rows.length) return { empty: 'no report for this relay' }
            return relayKey(rows[0]!.url) === relayKey(url) ? null : { invalid: 'wrong relay' }
          },
          signal,
        )
      : await router.listRelays(signal)
  } catch (e) {
    if (signal?.aborted) return cancelled()
    const skipped = e instanceof NoSourceAvailable ? e.skipped : []
    for (const s of skipped) o.log?.fail(s.source as HealthSource, s.reason)
    // The static rows stay visible. A worker result is a browser observation, never a signed patch.
    const source = o.failover === false ? 'snapshot' : 'local'
    const log = o.log
    const from = skipped[0]?.source as HealthSource | undefined
    const confirmLocal =
      source === 'local' && log && from
        ? () => {
            if (!signal?.aborted) log.failover(capability, from, 'local')
          }
        : undefined
    return { source, patches: [], skipped, note: stateNote(source, skipped), confirmLocal }
  } finally {
    session?.close()
  }
  if (signal?.aborted) return cancelled()
  for (const s of r.skipped) o.log?.fail(s.source as HealthSource, s.reason)
  o.log?.ok(r.source as HealthSource, Date.now() - t0, `${r.value.length} relays`)
  if (r.skipped.length)
    o.log?.failover(capability, r.skipped[0]!.source as HealthSource, r.source as HealthSource)
  return { source: r.source, patches: r.value, skipped: r.skipped, note: stateNote(r.source, r.skipped) }
}

/** The NIP-66 answer: verified 30166 reports from `authors` on `relays` since the snapshot, settled by EOSE or time. */
export function nip66Since(
  pool: RequestPool,
  relays: string[],
  authors: string[],
  since: number,
  toPatches: (events: NostrEvent[]) => RelayPatch[],
  verify: (e: NostrEvent) => boolean,
  ms = 8000,
  query?: { limit: number; '#d'?: string[] },
): (signal?: AbortSignal) => Promise<RelayPatch[]> {
  return async (signal) => {
    const events = new Map<string, NostrEvent>()
    const { answered, reason } = await queryRelays(
      pool,
      relays,
      [{ kinds: [30166], since, ...(authors.length ? { authors } : {}), ...query }],
      (e) => {
        if (
          e?.kind === 30166 &&
          e.created_at >= since &&
          (!query?.['#d'] || query['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')) &&
          (!authors.length || authors.includes(e.pubkey)) &&
          !events.has(e.id) &&
          verify(e)
        )
          events.set(e.id, e)
      },
      signal,
      ms,
    )
    if ((!answered && !events.size) || signal?.aborted)
      throw new SourceError(`nip66: ${reason}`, 'unavailable')
    return toPatches([...events.values()])
  }
}

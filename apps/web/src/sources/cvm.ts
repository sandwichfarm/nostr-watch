import {
  relayKey,
  SourceError,
  validPatch,
  type DataSource,
  type MonitorInfo,
  type RelayPatch,
} from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { MAX_PAGE, patchFromRest, serverState, type RestMonitor, type RestRelay } from './rest.ts'

/** The one call the adapter needs; the default implementation is ContextVM over Nostr. */
export type CallTool = (name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>

/** MCP tool results arrive as `structuredContent` or a JSON text block. */
export function toolPayload<T>(result: unknown): T {
  const r = result as {
    isError?: boolean
    structuredContent?: unknown
    content?: { type: string; text?: string }[]
  }
  if (r?.isError) {
    const text = r.content?.find((c) => c.type === 'text')?.text ?? 'tool error'
    if (/payment|402/i.test(text)) throw new SourceError(`cvm: ${text}`, 'payment', undefined, 402)
    throw new SourceError(`cvm: ${text}`, 'unavailable')
  }
  if (r?.structuredContent !== undefined) return r.structuredContent as T
  const text = r?.content?.find((c) => c.type === 'text')?.text
  if (text === undefined) throw new SourceError('cvm: empty result', 'invalid')
  try {
    return JSON.parse(text) as T
  } catch {
    throw new SourceError('cvm: invalid JSON', 'invalid')
  }
}

export type CvmOptions = { callTool: CallTool; timeoutMs: number; now?: () => number }

/** Tool names mirror the REST paths (architecture/data-sources.md). The sources page lists them. */
export const CVM_TOOLS = {
  online: 'relays/online',
  offline: 'relays/offline',
  state: 'relays/state',
  monitors: 'monitors/list',
} as const

/** URLs per page. Replies travel as one nostr event, which relays drop above a few tens of kB; 500 URLs are ~15 kB. */
const URL_PAGE = 500

export function cvmSource(opts: CvmOptions): DataSource {
  const nowSec = () => opts.now?.() ?? Math.floor(Date.now() / 1000)
  async function call<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new SourceError(`cvm: timeout ${name}`, 'unavailable')), opts.timeoutMs)
      if (signal) {
        abort = () => rej(signal.reason)
        signal.addEventListener('abort', abort, { once: true })
      }
    })
    try {
      const result = await Promise.race([opts.callTool(name, args, signal), timeout])
      signal?.throwIfAborted()
      return toolPayload<T>(result)
    } catch (e) {
      signal?.throwIfAborted()
      throw e instanceof SourceError ? e : new SourceError(`cvm: ${(e as Error).message}`, 'unavailable')
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener('abort', abort)
    }
  }
  /** Every URL a paged availability tool lists; a short answer is a failure, never a partial list. */
  async function urls(name: string, signal?: AbortSignal): Promise<string[]> {
    type Page = { relays?: unknown; total?: number }
    const page = (offset: number) => call<Page>(name, { limit: URL_PAGE, offset }, signal)
    const first = await page(0)
    if (!Array.isArray(first.relays)) throw new SourceError(`cvm: ${name}: not a list`, 'invalid')
    const offsets: number[] = []
    for (let o = first.relays.length; first.relays.length && o < (first.total ?? 0); o += first.relays.length)
      offsets.push(o)
    const more = await Promise.all(
      offsets.map(async (o) => {
        const { relays } = await page(o)
        if (!Array.isArray(relays) || !relays.length)
          throw new SourceError(`cvm: ${name}: partial list`, 'invalid')
        return relays
      }),
    )
    return [...first.relays, ...more.flat()].filter((u): u is string => typeof u === 'string')
  }
  return {
    id: 'cvm',
    capabilities: new Set(CAPABILITIES.cvm),
    async listRelays(signal) {
      // the server's own judgement, as URL lists: `relays/list/detailed` only fits about ten relays in a reply, so
      // the full list would take over a hundred calls. Detail (rtt, nips…) stays as the page already has it.
      const [online, offline] = await Promise.all([
        urls(CVM_TOOLS.online, signal),
        urls(CVM_TOOLS.offline, signal),
      ])
      const state = serverState(online, offline)
      return [...new Set([...online, ...offline].map(relayKey))]
        .map((url): RelayPatch => ({ url, state: state(url) }))
        .filter(validPatch)
    },
    async relayState(url, signal) {
      const body = await call<{ relay?: RestRelay }>(CVM_TOOLS.state, { relayUrl: url }, signal)
      if (!body.relay) return null
      const p: RelayPatch = patchFromRest(body.relay, nowSec())
      return validPatch(p) ? p : null
    },
    async listMonitors(signal) {
      const body = await call<{ monitors?: RestMonitor[] }>(CVM_TOOLS.monitors, { limit: MAX_PAGE }, signal)
      return (body.monitors ?? [])
        .filter((m) => typeof m?.pubkey === 'string' && /^[0-9a-f]{64}$/.test(m.pubkey))
        .map(
          (m): MonitorInfo => ({
            pubkey: m.pubkey,
            frequency: m.frequency ?? null,
            lastSeen: m.lastSeenAt ?? m.lastSeen ?? null,
            checks: m.checks ?? [],
            geo: null,
          }),
        )
    },
  }
}

/**
 * The real transport: an MCP client over ContextVM, on its **own** relay pool with an ephemeral
 * signer (never the user's keys, never the monitor pool). Loaded lazily so the SDK stays out of
 * the initial bundle.
 */
export async function contextVmCallTool(
  serverPubkey: string,
  relays: string[],
  signal?: AbortSignal,
): Promise<CallTool & { close(): Promise<void> }> {
  signal?.throwIfAborted()
  const [{ NostrClientTransport }, { PrivateKeySigner }, { ApplesauceRelayPool }, { Client }] =
    await Promise.all([
      import('@contextvm/sdk/transport'),
      import('@contextvm/sdk/signer'),
      import('@contextvm/sdk/relay'),
      import('@contextvm/mcp-sdk/client' as string) as Promise<{
        Client: new (info: { name: string; version: string }) => McpClient
      }>,
    ])
  signal?.throwIfAborted()
  const transport = new NostrClientTransport({
    serverPubkey,
    signer: new PrivateKeySigner(), // ephemeral: a fresh random key per session
    relayHandler: new ApplesauceRelayPool(relays),
  })
  const client = new Client({ name: 'nostr.watch-web', version: '0' })
  const abort = () => void client.close().catch(() => {})
  signal?.addEventListener('abort', abort, { once: true })
  try {
    await client.connect(transport)
    signal?.throwIfAborted()
  } finally {
    signal?.removeEventListener('abort', abort)
  }
  const fn = ((name, args) => client.callTool({ name, arguments: args })) as CallTool & {
    close(): Promise<void>
  }
  fn.close = () => client.close()
  return fn
}

/**
 * `contextVmCallTool`, connected on the first call only, so a visit the API serves never opens a CVM socket.
 * `close` ends the session (also one still connecting).
 */
export function lazyCvmCallTool(
  serverPubkey: string,
  relays: string[],
  connect: typeof contextVmCallTool = contextVmCallTool,
): CallTool & { close(): void } {
  let session: ReturnType<typeof contextVmCallTool> | undefined
  let closed = false
  const fn = (async (name, args, signal) => {
    signal?.throwIfAborted()
    if (closed) throw new SourceError('cvm: session closed', 'unavailable')
    const connected = await (session ??= connect(serverPubkey, relays, signal))
    signal?.throwIfAborted()
    if (closed) throw new SourceError('cvm: session closed', 'unavailable')
    return connected(name, args, signal)
  }) as CallTool & { close(): void }
  fn.close = () => {
    if (!session) return
    closed = true
    void session.then((s) => s.close()).catch(() => {})
    session = undefined
  }
  return fn
}

type McpClient = {
  connect(t: unknown): Promise<void>
  callTool(req: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
  close(): Promise<void>
}

import { SourceError, validPatch, type DataSource, type MonitorInfo, type RelayPatch } from './contract.ts'
import { CAPABILITIES } from './matrix.ts'
import { patchFromRest, type RestMonitor, type RestRelay } from './rest.ts'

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
  list: 'relays/list/detailed',
  state: 'relays/state',
  monitors: 'monitors/list',
} as const

export function cvmSource(opts: CvmOptions): DataSource {
  const nowSec = () => opts.now?.() ?? Math.floor(Date.now() / 1000)
  async function call<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new SourceError(`cvm: timeout ${name}`, 'unavailable')), opts.timeoutMs)
    })
    try {
      return toolPayload<T>(await Promise.race([opts.callTool(name, args, signal), timeout]))
    } catch (e) {
      throw e instanceof SourceError ? e : new SourceError(`cvm: ${(e as Error).message}`, 'unavailable')
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    id: 'cvm',
    capabilities: new Set(CAPABILITIES.cvm),
    async listRelays(signal) {
      const body = await call<{ relays?: RestRelay[] }>(CVM_TOOLS.list, { limit: 500 }, signal)
      return (body.relays ?? []).map((r) => patchFromRest(r, nowSec())).filter(validPatch)
    },
    async relayState(url, signal) {
      const body = await call<{ relay?: RestRelay }>(CVM_TOOLS.state, { relayUrl: url }, signal)
      if (!body.relay) return null
      const p: RelayPatch = patchFromRest(body.relay, nowSec())
      return validPatch(p) ? p : null
    },
    async listMonitors(signal) {
      const body = await call<{ monitors?: RestMonitor[] }>(CVM_TOOLS.monitors, { limit: 500 }, signal)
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
): Promise<CallTool & { close(): Promise<void> }> {
  const [{ NostrClientTransport }, { PrivateKeySigner }, { ApplesauceRelayPool }, { Client }] =
    await Promise.all([
      import('@contextvm/sdk/transport'),
      import('@contextvm/sdk/signer'),
      import('@contextvm/sdk/relay'),
      import('@contextvm/mcp-sdk/client' as string) as Promise<{
        Client: new (info: { name: string; version: string }) => McpClient
      }>,
    ])
  const transport = new NostrClientTransport({
    serverPubkey,
    signer: new PrivateKeySigner(), // ephemeral: a fresh random key per session
    relayHandler: new ApplesauceRelayPool(relays),
  })
  const client = new Client({ name: 'nostr.watch-web', version: '0' })
  await client.connect(transport)
  const fn = ((name, args) => client.callTool({ name, arguments: args })) as CallTool & {
    close(): Promise<void>
  }
  fn.close = () => client.close()
  return fn
}

type McpClient = {
  connect(t: unknown): Promise<void>
  callTool(req: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
  close(): Promise<void>
}

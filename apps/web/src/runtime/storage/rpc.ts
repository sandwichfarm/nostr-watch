import type { IAsyncEventDatabase } from 'applesauce-core/event-store'

/** The database methods that may cross a worker or tab boundary. Anything else is refused. */
export const RPC_METHODS = [
  'add',
  'remove',
  'removeByFilters',
  'hasEvent',
  'getEvent',
  'hasReplaceable',
  'getReplaceable',
  'getReplaceableHistory',
  'getByFilters',
  'getTimeline',
] as const
export type RpcMethod = (typeof RPC_METHODS)[number]

export type RpcRequest = { rpc: 'nw-db'; id: number; method: RpcMethod; args: unknown[] }
export type RpcResponse = { rpc: 'nw-db'; id: number; ok: boolean; result?: unknown; error?: string }

/** Anything with postMessage + message events: a Worker, MessagePort or BroadcastChannel. */
export interface Channel {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (e: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (e: MessageEvent) => void): void
}

const isRequest = (m: unknown): m is RpcRequest =>
  !!m &&
  typeof m === 'object' &&
  (m as RpcRequest).rpc === 'nw-db' &&
  typeof (m as RpcRequest).id === 'number' &&
  RPC_METHODS.includes((m as RpcRequest).method) &&
  Array.isArray((m as RpcRequest).args)

const isResponse = (m: unknown): m is RpcResponse =>
  !!m &&
  typeof m === 'object' &&
  (m as RpcResponse).rpc === 'nw-db' &&
  typeof (m as RpcResponse).ok === 'boolean' &&
  !('method' in m)

/** Serve `db` on a channel. Returns a function that stops serving. */
export function serveDatabase(channel: Channel, db: IAsyncEventDatabase): () => void {
  const onMessage = async (e: MessageEvent) => {
    const m = e.data
    if (!isRequest(m)) return
    const fn = (db as unknown as Record<RpcMethod, (...a: unknown[]) => Promise<unknown>>)[m.method]
    try {
      const result = await fn.apply(db, m.args)
      channel.postMessage({ rpc: 'nw-db', id: m.id, ok: true, result })
    } catch (err) {
      channel.postMessage({
        rpc: 'nw-db',
        id: m.id,
        ok: false,
        error: String((err as Error)?.message ?? err),
      })
    }
  }
  channel.addEventListener('message', onMessage)
  return () => channel.removeEventListener('message', onMessage)
}

/**
 * A client-side proxy that implements `IAsyncEventDatabase` by sending each call over a channel.
 * Calls time out so a vanished leader never hangs the UI.
 */
export class RpcEventDatabase implements IAsyncEventDatabase {
  private seq = 0
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >()
  private readonly onMessage = (e: MessageEvent) => {
    const m = e.data
    if (!isResponse(m)) return
    const p = this.pending.get(m.id)
    if (!p) return
    this.pending.delete(m.id)
    clearTimeout(p.timer)
    if (m.ok) p.resolve(m.result)
    else p.reject(new Error(m.error ?? 'rpc error'))
  }

  constructor(
    private readonly channel: Channel,
    private readonly opts: { timeoutMs?: number; idBase?: number } = {},
  ) {
    this.seq = opts.idBase ?? Math.floor(Math.random() * 1e9)
    channel.addEventListener('message', this.onMessage)
  }

  close(): void {
    this.channel.removeEventListener('message', this.onMessage)
    for (const [, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new Error('rpc closed'))
    }
    this.pending.clear()
  }

  private call<T>(method: RpcMethod, args: unknown[]): Promise<T> {
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`rpc timeout: ${method}`))
      }, this.opts.timeoutMs ?? 10_000)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      this.channel.postMessage({ rpc: 'nw-db', id, method, args } satisfies RpcRequest)
    })
  }

  add = (e: Parameters<IAsyncEventDatabase['add']>[0]) => this.call<typeof e>('add', [e])
  remove = (e: Parameters<IAsyncEventDatabase['remove']>[0]) => this.call<boolean>('remove', [e])
  removeByFilters = (f: Parameters<IAsyncEventDatabase['removeByFilters']>[0]) =>
    this.call<number>('removeByFilters', [f])
  hasEvent = (id: string) => this.call<boolean>('hasEvent', [id])
  getEvent = (id: string) => this.call<Awaited<ReturnType<IAsyncEventDatabase['getEvent']>>>('getEvent', [id])
  hasReplaceable = (k: number, p: string, d?: string) => this.call<boolean>('hasReplaceable', [k, p, d])
  getReplaceable = (k: number, p: string, d?: string) =>
    this.call<Awaited<ReturnType<IAsyncEventDatabase['getReplaceable']>>>('getReplaceable', [k, p, d])
  getReplaceableHistory = (k: number, p: string, d?: string) =>
    this.call<Awaited<ReturnType<IAsyncEventDatabase['getReplaceableHistory']>>>('getReplaceableHistory', [
      k,
      p,
      d,
    ])
  getByFilters = (f: Parameters<IAsyncEventDatabase['getByFilters']>[0]) =>
    this.call<Awaited<ReturnType<IAsyncEventDatabase['getByFilters']>>>('getByFilters', [f])
  getTimeline = (f: Parameters<IAsyncEventDatabase['getTimeline']>[0]) =>
    this.call<Awaited<ReturnType<IAsyncEventDatabase['getTimeline']>>>('getTimeline', [f])
}

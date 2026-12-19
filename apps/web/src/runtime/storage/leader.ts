import type { IAsyncEventDatabase } from 'applesauce-core/event-store'
import { RpcEventDatabase, serveDatabase, type Channel } from './rpc.ts'

export type LeaderEnv = {
  locks: { request(name: string, cb: () => Promise<void>): Promise<unknown> }
  channel: (name: string) => Channel & { close?(): void }
}

/**
 * One tab owns the OPFS database (sahpool allows a single owner). It holds a Web Lock for its
 * lifetime and serves the others over a BroadcastChannel. When the leader tab closes, the lock is
 * released and the next queued tab is promoted: it opens the database and starts serving, and the
 * delegating wrapper switches over transparently.
 */
export class SharedDatabase implements IAsyncEventDatabase {
  private current: IAsyncEventDatabase
  private proxy: RpcEventDatabase
  private stopServing?: () => void
  role: 'follower' | 'leader' = 'follower'
  readonly ready: Promise<void>

  constructor(
    private readonly env: LeaderEnv,
    private readonly open: () => Promise<IAsyncEventDatabase>,
    private readonly names = { lock: 'nw-db-v1', channel: 'nw-db-v1' },
    onPromote?: () => void,
  ) {
    const channel = env.channel(names.channel)
    this.proxy = new RpcEventDatabase(channel)
    this.current = this.proxy
    let resolveReady!: () => void
    this.ready = new Promise((r) => (resolveReady = r))
    // Followers are usable immediately through the proxy; leadership resolves `ready` too.
    queueMicrotask(resolveReady)
    void env.locks.request(names.lock, async () => {
      const db = await this.open()
      this.stopServing = serveDatabase(channel, db)
      this.current = db
      this.role = 'leader'
      onPromote?.()
      await new Promise<never>(() => {}) // hold the lock until the tab goes away
    })
  }

  close(): void {
    this.stopServing?.()
    this.proxy.close()
  }

  add: IAsyncEventDatabase['add'] = (e) => this.current.add(e)
  remove: IAsyncEventDatabase['remove'] = (e) => this.current.remove(e)
  removeByFilters: IAsyncEventDatabase['removeByFilters'] = (f) => this.current.removeByFilters(f)
  hasEvent: IAsyncEventDatabase['hasEvent'] = (id) => this.current.hasEvent(id)
  getEvent: IAsyncEventDatabase['getEvent'] = (id) => this.current.getEvent(id)
  hasReplaceable: IAsyncEventDatabase['hasReplaceable'] = (k, p, d) => this.current.hasReplaceable(k, p, d)
  getReplaceable: IAsyncEventDatabase['getReplaceable'] = (k, p, d) => this.current.getReplaceable(k, p, d)
  getReplaceableHistory: IAsyncEventDatabase['getReplaceableHistory'] = (k, p, d) =>
    this.current.getReplaceableHistory(k, p, d)
  getByFilters: IAsyncEventDatabase['getByFilters'] = (f) => this.current.getByFilters(f)
  getTimeline: IAsyncEventDatabase['getTimeline'] = (f) => this.current.getTimeline(f)
}

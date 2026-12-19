import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'applesauce-core/helpers'
import { SqliteEventDatabase, type SqlDriver } from './sql-core.ts'
import { RpcEventDatabase, serveDatabase, type Channel } from './rpc.ts'
import { SharedDatabase, type LeaderEnv } from './leader.ts'
import { NostrIdbEventDatabase, type NostrIdbLike } from './idb-db.ts'
import { DB_NAMES, detect, selectDatabase, type StorageEnv } from './select.ts'

const ev = (over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: 'a'.repeat(64),
  pubkey: 'b'.repeat(64),
  created_at: 100,
  kind: 30166,
  tags: [
    ['d', 'wss://relay.example/'],
    ['n', 'clearnet'],
    ['rtt-open', '120'],
  ],
  content: '',
  sig: 'c'.repeat(128),
  ...over,
})

function nodeDriver(): SqlDriver {
  const db = new DatabaseSync(':memory:')
  return {
    run: (sql, p = []) => void db.prepare(sql).run(...(p as never[])),
    all: (sql, p = []) => db.prepare(sql).all(...(p as never[])) as Record<string, unknown>[],
    transaction: (fn) => {
      db.exec('BEGIN')
      try {
        const r = fn()
        db.exec('COMMIT')
        return r
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}

describe('SqliteEventDatabase (applesauce-sqlite statements on real SQLite)', () => {
  it('adds, reads, filters, and removes events', async () => {
    const db = new SqliteEventDatabase(nodeDriver())
    const e1 = ev()
    const e2 = ev({ id: 'd'.repeat(64), created_at: 200, tags: [['d', 'wss://relay.example/']] })
    const e3 = ev({ id: 'e'.repeat(64), kind: 10166, tags: [['frequency', '3600']], created_at: 50 })
    await db.add(e1)
    await db.add(e1) // idempotent
    await db.add(e2)
    await db.add(e3)
    expect(await db.hasEvent(e1.id)).toBe(true)
    expect((await db.getEvent(e1.id))?.tags).toEqual(e1.tags)
    expect(await db.getEvent('f'.repeat(64))).toBeUndefined()
    expect(await db.hasReplaceable(30166, e1.pubkey, 'wss://relay.example/')).toBe(true)
    expect((await db.getReplaceable(30166, e1.pubkey, 'wss://relay.example/'))?.id).toBe(e2.id)
    expect(await db.getReplaceable(1, e1.pubkey)).toBeUndefined()
    expect(
      (await db.getReplaceableHistory(30166, e1.pubkey, 'wss://relay.example/')).map((e) => e.id),
    ).toContain(e1.id)
    expect((await db.getByFilters({ kinds: [30166], '#d': ['wss://relay.example/'] })).length).toBe(2)
    expect((await db.getTimeline([{ kinds: [30166] }, { kinds: [10166] }])).map((e) => e.created_at)).toEqual(
      [200, 100, 50],
    )
    expect(await db.removeByFilters({ kinds: [10166] })).toBe(1)
    expect(await db.remove(e1)).toBe(true)
    expect(await db.remove(e1.id)).toBe(false)
    expect((await db.getByFilters({ kinds: [30166] })).map((e) => e.id)).toEqual([e2.id])
  })

  it('rolls back a failed transaction', async () => {
    const d = nodeDriver()
    const db = new SqliteEventDatabase(d)
    expect(() => d.transaction(() => (d.run('INSERT INTO nope VALUES (1)'), 1))).toThrow()
    expect(await db.getByFilters({})).toEqual([])
  })
})

function pair(): [Channel, Channel] {
  const { port1, port2 } = new MessageChannel()
  port1.start()
  port2.start()
  return [port1 as unknown as Channel, port2 as unknown as Channel]
}

describe('RPC', () => {
  it('proxies every database method and surfaces errors', async () => {
    const [a, b] = pair()
    const db = new SqliteEventDatabase(nodeDriver())
    const stop = serveDatabase(a, db)
    const proxy = new RpcEventDatabase(b, { idBase: 1 })
    const e = ev()
    await proxy.add(e)
    expect(await proxy.hasEvent(e.id)).toBe(true)
    expect((await proxy.getEvent(e.id))?.id).toBe(e.id)
    expect(await proxy.hasReplaceable(30166, e.pubkey, 'wss://relay.example/')).toBe(true)
    expect((await proxy.getReplaceable(30166, e.pubkey, 'wss://relay.example/'))?.id).toBe(e.id)
    expect((await proxy.getReplaceableHistory(30166, e.pubkey, 'wss://relay.example/'))?.length).toBe(1)
    expect((await proxy.getByFilters({ kinds: [30166] })).length).toBe(1)
    expect((await proxy.getTimeline({ kinds: [30166] })).length).toBe(1)
    expect(await proxy.removeByFilters({ kinds: [1] })).toBe(0)
    expect(await proxy.remove(e.id)).toBe(true)
    vi.spyOn(db, 'getEvent').mockRejectedValueOnce(new Error('boom'))
    await expect(proxy.getEvent('x')).rejects.toThrow('boom')
    vi.spyOn(db, 'getEvent').mockRejectedValueOnce('plain')
    await expect(proxy.getEvent('x')).rejects.toThrow('plain')
    stop()
    proxy.close()
    ;(a as unknown as MessagePort).close()
  })

  it('ignores foreign messages and times out when nobody serves', async () => {
    const [a, b] = pair()
    const proxy = new RpcEventDatabase(b, { timeoutMs: 20 })
    a.postMessage({ hello: 1 })
    a.postMessage({ rpc: 'nw-db', id: -5, ok: true })
    await expect(proxy.hasEvent('x')).rejects.toThrow('rpc timeout')
    const pending = proxy.getEvent('y')
    proxy.close()
    await expect(pending).rejects.toThrow('rpc closed')
    serveDatabase(a, new SqliteEventDatabase(nodeDriver()))
    b.postMessage({ rpc: 'nw-db', id: 1, method: 'dropTables', args: [] }) // refused: not an RPC method
    ;(a as unknown as MessagePort).close()
  })
})

describe('SharedDatabase (leader tab)', () => {
  function env(): LeaderEnv & { release: () => void } {
    const queue: Array<() => Promise<void>> = []
    let held = false
    const next = () => {
      const cb = queue.shift()
      if (!cb) return
      held = true
      void cb()
    }
    return {
      locks: {
        request: async (_n, cb) => {
          queue.push(cb)
          if (!held) next()
        },
      },
      channel: (name) => new BroadcastChannel(name) as unknown as Channel,
      release: () => {
        held = false
        next()
      },
    }
  }

  it('the first tab leads and serves followers; a follower is promoted when the leader leaves', async () => {
    const e = env()
    const name = { lock: 'l-' + Math.random(), channel: 'c-' + Math.random() }
    const leaderDb = new SqliteEventDatabase(nodeDriver())
    const promoted = vi.fn()
    const leader = new SharedDatabase(e, async () => leaderDb, name, promoted)
    await leader.ready
    await vi.waitFor(() => expect(leader.role).toBe('leader'))
    const follower = new SharedDatabase(e, async () => new SqliteEventDatabase(nodeDriver()), name)
    await follower.ready
    expect(follower.role).toBe('follower')
    const x = ev()
    await follower.add(x)
    expect(await leader.hasEvent(x.id)).toBe(true)
    expect(await follower.hasReplaceable(30166, x.pubkey, 'wss://relay.example/')).toBe(true)
    expect((await follower.getReplaceable(30166, x.pubkey, 'wss://relay.example/'))?.id).toBe(x.id)
    expect((await follower.getReplaceableHistory(30166, x.pubkey, 'wss://relay.example/'))?.length).toBe(1)
    expect((await follower.getTimeline({})).length).toBe(1)
    expect((await follower.getByFilters({})).length).toBe(1)
    expect((await follower.getEvent(x.id))?.id).toBe(x.id)
    expect(await follower.removeByFilters({ kinds: [7] })).toBe(0)
    expect(await follower.remove(x.id)).toBe(true)
    expect(promoted).toHaveBeenCalledTimes(1)
    leader.close()
    e.release()
    await vi.waitFor(() => expect(follower.role).toBe('leader'))
    follower.close()
  })
})

describe('NostrIdbEventDatabase', () => {
  it('maps the async database interface onto nostr-idb', async () => {
    const store = new Map<string, NostrEvent>()
    const fake: NostrIdbLike = {
      add: async (e) => (store.set(e.id, e), true),
      event: async (id) => store.get(id),
      replaceable: async (k, a) => [...store.values()].find((e) => e.kind === k && e.pubkey === a),
      query: async () => [...store.values()],
      count: async () => store.size,
      deleteEvent: async (id) => store.delete(id),
      deleteByFilters: async () => (store.clear(), 0),
    }
    const db = new NostrIdbEventDatabase(fake)
    const a = ev()
    const b = ev({ id: 'd'.repeat(64), created_at: 300, kind: 0, tags: [] })
    expect(await db.add(a)).toBe(a)
    await db.add(b)
    expect(await db.hasEvent(a.id)).toBe(true)
    expect(await db.hasEvent('z')).toBe(false)
    expect((await db.getEvent(a.id))?.id).toBe(a.id)
    expect(await db.hasReplaceable(30166, a.pubkey, 'wss://relay.example/')).toBe(true)
    expect(await db.hasReplaceable(0, a.pubkey)).toBe(true)
    expect((await db.getReplaceable(0, a.pubkey))?.id).toBe(b.id)
    expect((await db.getReplaceableHistory(0, a.pubkey)).map((e) => e.created_at)).toEqual([300, 100])
    expect((await db.getByFilters({})).length).toBe(2)
    expect((await db.getTimeline({})).map((e) => e.created_at)).toEqual([300, 100])
    expect(await db.remove(a)).toBe(true)
    expect(await db.remove(b.id)).toBe(true)
    expect(await db.removeByFilters({})).toBe(0)
  })
})

describe('selectDatabase (ADR-10 matrix)', () => {
  const fakeIdb: NostrIdbLike = {
    add: async () => true,
    event: async () => undefined,
    replaceable: async () => undefined,
    query: async () => [],
    count: async () => 0,
    deleteEvent: async () => false,
    deleteByFilters: async () => 0,
  }
  const base = (over: Partial<StorageEnv> = {}): StorageEnv => ({
    hasOpfs: true,
    hasWorker: true,
    hasLocks: true,
    hasBroadcastChannel: true,
    hasIndexedDb: true,
    startOpfsWorker: async () => {
      const [a, b] = pair()
      serveDatabase(a, new SqliteEventDatabase(nodeDriver()))
      return b
    },
    openIdb: async () => fakeIdb,
    leader: {
      locks: { request: async (_n, cb) => void cb() },
      channel: (n) => new BroadcastChannel(n) as unknown as Channel,
    },
    ...over,
  })

  it('prefers OPFS when every capability is present', async () => {
    const s = await selectDatabase(base())
    expect(s.kind).toBe('opfs')
    expect(DB_NAMES.opfs).toMatch(/v1/)
    ;(s.database as SharedDatabase).close()
  })

  it('falls back to nostr-idb without OPFS, and to memory without IndexedDB', async () => {
    expect((await selectDatabase(base({ hasOpfs: false }))).kind).toBe('idb')
    expect((await selectDatabase(base({ leader: undefined }))).kind).toBe('idb')
    const mem = await selectDatabase(base({ hasOpfs: false, hasIndexedDb: false }))
    expect(mem).toMatchObject({ kind: 'memory', database: null })
    expect(mem.reason).toMatch(/opfs: unsupported; idb: unsupported/)
  })

  it('falls through on failures and honours the user preference', async () => {
    const broken = base({
      leader: {
        locks: { request: () => Promise.reject(new Error('x')) },
        channel: () => {
          throw new Error('no channel')
        },
      },
      openIdb: async () => {
        throw new Error('quota')
      },
    })
    const s = await selectDatabase(broken)
    expect(s.kind).toBe('memory')
    expect(s.reason).toMatch(/opfs: no channel; idb: quota/)
    expect((await selectDatabase(base(), 'memory')).kind).toBe('memory')
    expect((await selectDatabase(base(), 'idb')).kind).toBe('idb')
    expect((await selectDatabase(base({ hasOpfs: false }), 'opfs')).kind).toBe('memory')
  })

  it('detects capabilities from globals', () => {
    expect(detect({} as typeof globalThis)).toEqual({
      hasOpfs: false,
      hasWorker: false,
      hasLocks: false,
      hasBroadcastChannel: false,
      hasIndexedDb: false,
    })
    const g = {
      navigator: { storage: { getDirectory: () => 0 }, locks: { request: () => 0 } },
      Worker: function () {},
      BroadcastChannel: function () {},
      indexedDB: {},
    } as unknown as typeof globalThis
    expect(Object.values(detect(g)).every(Boolean)).toBe(true)
  })
})

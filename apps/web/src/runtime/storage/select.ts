import type { IAsyncEventDatabase } from 'applesauce-core/event-store'
import { NostrIdbEventDatabase, type NostrIdbLike } from './idb-db.ts'
import { SharedDatabase, type LeaderEnv } from './leader.ts'
import { RpcEventDatabase, type Channel } from './rpc.ts'

/** Versioned names (security parity item 17: versioned storage, so a schema change never reads stale rows). */
export const DB_VERSION = 'v1'
export const DB_NAMES = {
  opfs: `nw-events-${DB_VERSION}.sqlite3`,
  idb: `nw-events-${DB_VERSION}`,
  lock: `nw-db-${DB_VERSION}`,
}

export type StorageKind = 'opfs' | 'idb' | 'memory'
export type StoragePreference = 'auto' | StorageKind
export type Selected = { kind: StorageKind; database: IAsyncEventDatabase | null; reason?: string }

export type StorageEnv = {
  hasOpfs: boolean
  hasWorker: boolean
  hasLocks: boolean
  hasBroadcastChannel: boolean
  hasIndexedDb: boolean
  /** Starts the sqlite worker and returns a channel to it (resolves once it answers a ping). */
  startOpfsWorker: () => Promise<Channel>
  openIdb: (name: string) => Promise<NostrIdbLike>
  leader?: LeaderEnv
}

/** Feature detection for the real browser. Kept separate so `selectDatabase` stays pure. */
export function detect(
  g: typeof globalThis = globalThis,
): Pick<StorageEnv, 'hasOpfs' | 'hasWorker' | 'hasLocks' | 'hasBroadcastChannel' | 'hasIndexedDb'> {
  const nav = (g as { navigator?: Navigator }).navigator
  return {
    hasOpfs: typeof nav?.storage?.getDirectory === 'function',
    hasWorker: typeof (g as { Worker?: unknown }).Worker === 'function',
    hasLocks: typeof nav?.locks?.request === 'function',
    hasBroadcastChannel: typeof (g as { BroadcastChannel?: unknown }).BroadcastChannel === 'function',
    hasIndexedDb:
      typeof (g as { indexedDB?: unknown }).indexedDB === 'object' &&
      (g as { indexedDB?: unknown }).indexedDB !== null,
  }
}

/**
 * ADR-10 selection: OPFS SQLite (worker, leader tab) → nostr-idb → memory (`null`, meaning the
 * caller uses a plain in-memory `EventStore`). Each step falls through on any failure.
 */
export async function selectDatabase(env: StorageEnv, pref: StoragePreference = 'auto'): Promise<Selected> {
  const reasons: string[] = []
  if (pref === 'memory') return { kind: 'memory', database: null, reason: 'preference' }

  if (pref === 'auto' || pref === 'opfs') {
    if (env.hasOpfs && env.hasWorker && env.hasLocks && env.hasBroadcastChannel && env.leader) {
      try {
        const open = async () => new RpcEventDatabase(await env.startOpfsWorker(), { timeoutMs: 15_000 })
        const shared = new SharedDatabase(env.leader, open, { lock: DB_NAMES.lock, channel: DB_NAMES.lock })
        await shared.ready
        return { kind: 'opfs', database: shared }
      } catch (e) {
        reasons.push(`opfs: ${(e as Error).message}`)
      }
    } else reasons.push('opfs: unsupported')
  }

  if (pref !== 'opfs' && env.hasIndexedDb) {
    try {
      return { kind: 'idb', database: new NostrIdbEventDatabase(await env.openIdb(DB_NAMES.idb)) }
    } catch (e) {
      reasons.push(`idb: ${(e as Error).message}`)
    }
  } else if (pref !== 'opfs') reasons.push('idb: unsupported')

  return { kind: 'memory', database: null, reason: reasons.join('; ') }
}

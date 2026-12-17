import { AsyncEventStore, EventStore } from 'applesauce-core'
import type { IAsyncEventDatabase } from 'applesauce-core/event-store'
import type { Filter } from 'applesauce-core/helpers'
import { RelayPool } from 'applesauce-relay'

export type Runtime = {
  /** The single event store for the page lifetime (ADR-10). Never put its events in `$state`. */
  eventStore: AsyncEventStore | EventStore
  /** The one relay pool for monitor data. No liveness tracking is attached to it on purpose. */
  pool: RelayPool
  /** Cache lookups for loaders: the persistent database, or nothing in memory mode. */
  cacheRequest: (filters: Filter[]) => Promise<unknown[]>
  storage: 'opfs' | 'idb' | 'memory'
}

/** Build the runtime singletons from a selected database (see storage/select.ts). */
export function createRuntime(
  database: IAsyncEventDatabase | null,
  kind: Runtime['storage'] = database ? 'idb' : 'memory',
): Runtime {
  const eventStore = database ? new AsyncEventStore({ database }) : new EventStore()
  const pool = new RelayPool({ keepAlive: 30_000 })
  const cacheRequest = async (filters: Filter[]) => (database ? database.getByFilters(filters) : [])
  return { eventStore, pool, cacheRequest, storage: database ? kind : 'memory' }
}

let current: Runtime | null = null

/** Process-wide singleton accessor; `transition:persist` keeps it alive across navigations. */
export function getRuntime(): Runtime {
  if (!current) current = createRuntime(null)
  return current
}

export function setRuntime(r: Runtime): Runtime {
  current = r
  return r
}

import type { Filter, NostrEvent } from 'applesauce-core/helpers'
import type { IAsyncEventDatabase } from 'applesauce-core/event-store'

/** The subset of nostr-idb's `NostrIDB` this adapter uses (kept structural so tests can fake it). */
export interface NostrIdbLike {
  add(event: NostrEvent): Promise<boolean>
  event(id: string): Promise<NostrEvent | undefined>
  replaceable(kind: number, author: string, identifier?: string): Promise<NostrEvent | undefined>
  query(filters: Filter | Filter[]): Promise<NostrEvent[]>
  count(filters: Filter | Filter[]): Promise<number>
  deleteEvent(id: string): Promise<boolean>
  deleteByFilters(filters: Filter | Filter[]): Promise<number>
}

const isAddressable = (k: number) => k >= 30000 && k < 40000
const replaceableFilter = (kind: number, pubkey: string, identifier?: string): Filter =>
  isAddressable(kind)
    ? { kinds: [kind], authors: [pubkey], '#d': [identifier ?? ''] }
    : { kinds: [kind], authors: [pubkey] }

/** Fallback storage (ADR-10): applesauce's async database interface over nostr-idb. */
export class NostrIdbEventDatabase implements IAsyncEventDatabase {
  constructor(private readonly idb: NostrIdbLike) {}

  async add(event: NostrEvent) {
    await this.idb.add(event)
    return event
  }
  remove(event: string | NostrEvent) {
    return this.idb.deleteEvent(typeof event === 'string' ? event : event.id)
  }
  removeByFilters(filters: Filter | Filter[]) {
    return this.idb.deleteByFilters(filters)
  }
  async hasEvent(id: string) {
    return (await this.idb.event(id)) !== undefined
  }
  getEvent(id: string) {
    return this.idb.event(id)
  }
  async hasReplaceable(kind: number, pubkey: string, identifier?: string) {
    return (await this.idb.count(replaceableFilter(kind, pubkey, identifier))) > 0
  }
  getReplaceable(kind: number, pubkey: string, identifier?: string) {
    return this.idb.replaceable(kind, pubkey, identifier)
  }
  async getReplaceableHistory(kind: number, pubkey: string, identifier?: string) {
    const events = await this.idb.query(replaceableFilter(kind, pubkey, identifier))
    return events.sort((a, b) => b.created_at - a.created_at)
  }
  getByFilters(filters: Filter | Filter[]) {
    return this.idb.query(filters)
  }
  async getTimeline(filters: Filter | Filter[]) {
    return (await this.idb.query(filters)).sort((a, b) => b.created_at - a.created_at)
  }
}

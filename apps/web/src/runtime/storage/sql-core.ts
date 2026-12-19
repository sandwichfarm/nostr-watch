import type { Filter, NostrEvent } from 'applesauce-core/helpers'
import type { IAsyncEventDatabase } from 'applesauce-core/event-store'
import {
  CREATE_EVENTS_TABLE_STATEMENT,
  CREATE_EVENT_TAGS_TABLE_STATEMENT,
  CREATE_INDEXES_STATEMENTS,
  DELETE_EVENT_STATEMENT,
  DELETE_EVENT_TAGS_STATEMENT,
  GET_EVENT_STATEMENT,
  GET_REPLACEABLE_HISTORY_STATEMENT,
  GET_REPLACEABLE_STATEMENT,
  HAS_EVENT_STATEMENT,
  HAS_REPLACEABLE_STATEMENT,
  INSERT_EVENT_STATEMENT_WITH_IGNORE,
  INSERT_EVENT_TAG_STATEMENT_WITH_IGNORE,
  buildDeleteFiltersQuery,
  buildFiltersQuery,
  rowToEvent,
} from 'applesauce-sqlite/helpers'

type Row = Record<string, unknown>

/**
 * The minimal synchronous SQL surface the core needs. In the browser it is the sqlite-wasm
 * `OpfsSAHPoolDb` (inside the dedicated worker); in tests it is `node:sqlite`.
 */
export interface SqlDriver {
  run(sql: string, params?: unknown[]): void
  all(sql: string, params?: unknown[]): Row[]
  transaction<T>(fn: () => T): T
}

/** Single-letter tags are the only ones NIP-01 filters can address, so only those are indexed. */
const indexable = (tag: string[]) => tag.length >= 2 && /^[a-zA-Z]$/.test(tag[0] ?? '')

const identifierOf = (e: NostrEvent): string => e.tags.find((t) => t[0] === 'd')?.[1] ?? ''

/**
 * An applesauce `IAsyncEventDatabase` over SQLite, reusing the schema and statements from
 * `applesauce-sqlite/helpers` (ADR-10). Pure logic: no worker, no wasm, no globals.
 */
export class SqliteEventDatabase implements IAsyncEventDatabase {
  constructor(private readonly db: SqlDriver) {
    db.run(CREATE_EVENTS_TABLE_STATEMENT.sql)
    db.run(CREATE_EVENT_TAGS_TABLE_STATEMENT.sql)
    for (const s of CREATE_INDEXES_STATEMENTS) db.run(s.sql)
  }

  async add(event: NostrEvent): Promise<NostrEvent> {
    this.db.transaction(() => {
      this.db.run(INSERT_EVENT_STATEMENT_WITH_IGNORE.sql, [
        event.id,
        event.kind,
        event.pubkey,
        event.created_at,
        event.content,
        JSON.stringify(event.tags),
        event.sig,
        identifierOf(event),
      ])
      for (const t of event.tags)
        if (indexable(t)) this.db.run(INSERT_EVENT_TAG_STATEMENT_WITH_IGNORE.sql, [event.id, t[0], t[1]])
    })
    return event
  }

  async remove(event: string | NostrEvent): Promise<boolean> {
    const id = typeof event === 'string' ? event : event.id
    const had = await this.hasEvent(id)
    this.db.transaction(() => {
      this.db.run(DELETE_EVENT_TAGS_STATEMENT.sql, [id])
      this.db.run(DELETE_EVENT_STATEMENT.sql, [id])
    })
    return had
  }

  async removeByFilters(filters: Filter | Filter[]): Promise<number> {
    const ids = (await this.getByFilters(filters)).map((e) => e.id)
    const q = buildDeleteFiltersQuery(filters)
    if (!q) return 0
    this.db.transaction(() => {
      for (const id of ids) this.db.run(DELETE_EVENT_TAGS_STATEMENT.sql, [id])
      // buildDeleteFiltersQuery returns only the WHERE clause
      this.db.run(`DELETE FROM events ${q.sql}`, q.params as unknown[])
    })
    return ids.length
  }

  async hasEvent(id: string): Promise<boolean> {
    return Number(this.db.all(HAS_EVENT_STATEMENT.sql, [id])[0]?.count ?? 0) > 0
  }

  async getEvent(id: string): Promise<NostrEvent | undefined> {
    const row = this.db.all(GET_EVENT_STATEMENT.sql, [id])[0]
    return row ? rowToEvent(row as never) : undefined
  }

  async hasReplaceable(kind: number, pubkey: string, identifier = ''): Promise<boolean> {
    return Number(this.db.all(HAS_REPLACEABLE_STATEMENT.sql, [kind, pubkey, identifier])[0]?.count ?? 0) > 0
  }

  async getReplaceable(kind: number, pubkey: string, identifier = ''): Promise<NostrEvent | undefined> {
    const row = this.db.all(GET_REPLACEABLE_STATEMENT.sql, [kind, pubkey, identifier])[0]
    return row ? rowToEvent(row as never) : undefined
  }

  async getReplaceableHistory(kind: number, pubkey: string, identifier = ''): Promise<NostrEvent[]> {
    return this.db
      .all(GET_REPLACEABLE_HISTORY_STATEMENT.sql, [kind, pubkey, identifier])
      .map((r) => rowToEvent(r as never))
  }

  async getByFilters(filters: Filter | Filter[]): Promise<NostrEvent[]> {
    const q = buildFiltersQuery(filters)
    if (!q) return []
    return this.db.all(q.sql, q.params as unknown[]).map((r) => rowToEvent(r as never))
  }

  async getTimeline(filters: Filter | Filter[]): Promise<NostrEvent[]> {
    const events = await this.getByFilters(filters)
    return events.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
  }
}

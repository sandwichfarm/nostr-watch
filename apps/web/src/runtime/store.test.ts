import { DatabaseSync } from 'node:sqlite'
import { AsyncEventStore, EventStore } from 'applesauce-core'
import { describe, expect, it } from 'vitest'
import { createRuntime, getRuntime, setRuntime } from './store.ts'
import { SqliteEventDatabase } from './storage/sql-core.ts'

describe('runtime singletons', () => {
  it('uses an in-memory EventStore without a database', async () => {
    const r = createRuntime(null)
    expect(r.eventStore).toBeInstanceOf(EventStore)
    expect(r.storage).toBe('memory')
    expect(await r.cacheRequest([{ kinds: [1] }])).toEqual([])
  })
  it('uses an AsyncEventStore over the selected database', async () => {
    const db = new DatabaseSync(':memory:')
    const sql = new SqliteEventDatabase({
      run: (q, p = []) => void db.prepare(q).run(...(p as never[])),
      all: (q, p = []) => db.prepare(q).all(...(p as never[])) as Record<string, unknown>[],
      transaction: (fn) => fn(),
    })
    const r = createRuntime(sql, 'opfs')
    expect(r.eventStore).toBeInstanceOf(AsyncEventStore)
    expect(r.storage).toBe('opfs')
    expect(await r.cacheRequest([{ kinds: [1] }])).toEqual([])
    expect(createRuntime(sql).storage).toBe('idb')
  })
  it('keeps one runtime per page', () => {
    const a = getRuntime()
    expect(getRuntime()).toBe(a)
    const b = setRuntime(createRuntime(null))
    expect(getRuntime()).toBe(b)
  })
})

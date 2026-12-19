/// <reference lib="webworker" />
// Dedicated worker that owns the OPFS SQLite database (ADR-10). Uses the `opfs-sahpool` VFS, which
// needs no COOP/COEP headers, so it works on any static host. Only the leader tab starts it.
import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { SqliteEventDatabase, type SqlDriver } from '../runtime/storage/sql-core.ts'
import { serveDatabase } from '../runtime/storage/rpc.ts'
import { DB_NAMES } from '../runtime/storage/select.ts'

type Db = {
  exec(opts: { sql: string; bind?: unknown[]; rowMode?: 'object'; returnValue?: 'resultRows' }): unknown
  transaction<T>(fn: () => T): T
}

async function start() {
  const sqlite3 = await sqlite3InitModule()
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'nw-sahpool', directory: '/nostr-watch' })
  const db = new pool.OpfsSAHPoolDb(`/${DB_NAMES.opfs}`) as unknown as Db
  const driver: SqlDriver = {
    run: (sql, bind) => void db.exec({ sql, bind }),
    all: (sql, bind) =>
      db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' }) as Record<string, unknown>[],
    transaction: (fn) => db.transaction(fn),
  }
  serveDatabase(self as unknown as Parameters<typeof serveDatabase>[0], new SqliteEventDatabase(driver))
  self.postMessage({ rpc: 'nw-db', ready: true })
}

start().catch((e) => self.postMessage({ rpc: 'nw-db', ready: false, error: String(e?.message ?? e) }))

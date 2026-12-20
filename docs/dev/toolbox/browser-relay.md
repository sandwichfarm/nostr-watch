---
title: Run a relay in the browser (worker-relay)
description: Store and query Nostr events locally in a Web Worker backed by SQLite with @nostrwatch/worker-relay, and the bundler it needs.
---

# Run a relay in the browser

`worker-relay` runs a relay-shaped event store inside a Web Worker, with SQLite compiled to WebAssembly for storage. Your page sends it events and `REQ` filters, and gets back events, counts and `OK` responses, without a network relay.

```ts
import { WorkerRelayInterface } from '@nostrwatch/worker-relay'
import WorkerVite from '@nostrwatch/worker-relay/src/worker?worker'

// Vite: the dev server loads the built module, production builds bundle the worker
const worker = import.meta.env.DEV
  ? new URL('@nostrwatch/worker-relay/dist/esm/worker.mjs', import.meta.url)
  : new WorkerVite()

const relay = new WorkerRelayInterface(worker)
await relay.init({ databasePath: 'relay.db', insertBatchSize: 10 })

await relay.event(signedEvent) // resolves to { ok, id, relay, message?, event }
const notes = await relay.query(['REQ', '1', { kinds: [1], limit: 10 }])
const total = await relay.count(['REQ', '2', { kinds: [1] }])
```

This follows the package's own example, `libraries/worker-relay/example/basic.ts`, which is written for Vite.

```bash
npm install @nostrwatch/worker-relay@1.3.1
```

## Requirements

- **Browser only.** It needs Web Workers and WebAssembly. Importing it in Node fails.
- **Vite.** The package's example imports the worker with Vite's `?worker` suffix, and the 1.3.1 worker imports its WebAssembly file as `./sqlite3-….wasm?url`, another Vite convention. Bundled with esbuild and served as plain files, the worker failed to start.
- **The worker script.** With no argument, the constructor starts `@nostrwatch/worker-relay/dist/esm/worker.mjs` as a module worker. Pass a `URL`, a path, or an existing `Worker` or `SharedWorker` instead, as above.

The repository is at 1.3.5. This package isn't on JSR.

## Methods

Every method returns a promise, because each call is a message to the worker.

| Method | Does |
| --- | --- |
| `init({ databasePath, insertBatchSize? })` | Opens the database. Call it first. |
| `status()` | `{ kind: 'sqlite' \| 'memory' \| 'unknown', reason?, errorMessage? }` |
| `event(ev)` | Stores an event. Resolves to an `OK` response. |
| `query(req)` | Events matching a `['REQ', id, ...filters]` command |
| `count(req)` | Number of matching events |
| `delete(req)` | Deletes matching events. Resolves to their ids. |
| `summary()` | Event counts keyed by kind |
| `dump()` | The whole database as a `Uint8Array` |
| `wipe()` | Deletes everything |
| `abort()` | Stops the worker. Not a promise. |

For tests in Node, use the [in-memory relay](./memory-relay.md) instead.

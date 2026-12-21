---
title: Test against an in-memory relay (memory-relay)
description: Store events and query them with Nostr filters in memory, for tests and local state, with @nostrwatch/memory-relay.
---

# Test against an in-memory relay

`memory-relay` stores events in memory and answers Nostr filters, with no network and no disk. It follows relay rules for replaceable events, so an older profile doesn't overwrite a newer one.

```ts
import { AbstractMemoryRelay } from '@nostrwatch/memory-relay'

class TestRelay extends AbstractMemoryRelay {
  async init() {}
}

const relay = new TestRelay()
await relay.init()

const pubkey = 'a'.repeat(64)
relay.event({ id: '1'.repeat(64), pubkey, kind: 1, created_at: 1700000000, tags: [['t', 'nostr']], content: 'hello', sig: '' })
relay.event({ id: '2'.repeat(64), pubkey, kind: 1, created_at: 1700000100, tags: [], content: 'again', sig: '' })
relay.event({ id: '3'.repeat(64), pubkey, kind: 0, created_at: 1700000000, tags: [], content: '{}', sig: '' })
relay.event({ id: '4'.repeat(64), pubkey, kind: 0, created_at: 1690000000, tags: [], content: '{"old":1}', sig: '' }) // false: older

relay.count([{ kinds: [1] }])                                    // 2
relay.req('sub1', [{ kinds: [1], '#t': ['nostr'] }]).map((e) => e.content) // [ 'hello' ]
relay.req('sub2', [{ kinds: [0] }]).map((e) => e.content)        // [ '{}' ]
```

```bash
npm install @nostrwatch/memory-relay@2.0.0 nostr-tools@2.10.4 tseep svelte@5
```

It doesn't check signatures. That's useful for test fixtures, but don't feed it untrusted events.

## Pin `nostr-tools`

npm 2.0.0 imports `isParameterizedReplaceableKind` from `nostr-tools/kinds`. Newer `nostr-tools` releases, such as 2.26.1, no longer export it, and the import fails with `does not provide an export named 'isParameterizedReplaceableKind'`. Pin `nostr-tools` to 2.10.4. `tseep` and `svelte` are peer dependencies. Install them too.

The repository is at 4.0.2. It isn't on npm or JSR, so 2.0.0 is the version you can install.

## Methods

`AbstractMemoryRelay` is abstract: extend it and implement `init()`.

| Method | Does |
| --- | --- |
| `event(ev)` | Stores one event. Returns `true` if stored, `false` if rejected. |
| `eventBatch(evs)` | Stores several. Returns how many were stored. |
| `req(id, filters)` | Events matching any of the filters |
| `count(filters)` | Number of matching events |

It also has `delete`, `get`, `exists`, `summary`, `wipe`, `dump`, `on` and `off`.

`SvelteMemoryRelay`, also exported, is a version for Svelte apps.

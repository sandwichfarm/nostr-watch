---
title: Sync events with negentropy
description: Download only the events you're missing from a relay with negentropy sync, and why to use applesauce rather than @nostrwatch/negentropy for now.
---

# Sync events with negentropy

Negentropy (NIP-77) lets you and a relay compare the events you each hold and transfer only the difference, instead of downloading everything again. Use applesauce for it today:

```ts
import { EventStore } from 'applesauce-core'
import { Relay, SyncDirection } from 'applesauce-relay'

const store = new EventStore()
const relay = new Relay('wss://nostr.data.haus')
const filter = { kinds: [0], authors: ['82341f882b6eabcd2ba7f1ef90aad961cf074af15b9ef44a09f9d2a8fbfbe6a2'] }

relay.sync(store, filter, SyncDirection.RECEIVE).subscribe({
  next: (event) => store.add(event),
  complete: () => console.log('synced'),
  error: (e) => console.error('sync failed:', e.message),
})
```

```bash
npm install applesauce-core@7.2.0 applesauce-relay@7.3.0
```

`SyncDirection.RECEIVE` downloads the events you're missing. The enum also has `SEND` and `BOTH`. Tested against `wss://nostr.data.haus`, it downloaded one profile event.

## Find a relay that supports it

applesauce checks the relay's info document first and fails with `Relay does not support NIP-77` if `supported_nips` doesn't list 77. `relay.damus.io`, `relay.primal.net` and `nos.lol` all advertise a `negentropy` field in their info documents but don't list 77, so they fail this check.

To find relays that list it, ask nostr.watch monitors for relays reporting NIP-77:

```json
["REQ", "nip77", { "kinds": [30166], "#N": ["77"], "limit": 20 }]
```

Send that to `wss://relay.nostr.watch`. Each event's `d` tag is a relay URL.

## About `@nostrwatch/negentropy`

`@nostrwatch/negentropy` 0.0.1 is on npm and JSR, but it exports nothing. Its entry file is empty, and the npm package has no `main` field, so importing it fails. The source in `libraries/negentropy/src` contains `ClientHandler`, `ServerHandler` and WebSocket transports, but they aren't exported.

Its README's examples import `ClientHandler` and `BrowserWebSocketTransport`, which fail against 0.0.1 for the same reason.

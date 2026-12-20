---
title: One WebSocket for Node, browsers and Deno
description: Open a relay connection with the same code in every runtime using @nostrwatch/websocket, and wait for it to be ready.
---

# One WebSocket for Node, browsers and Deno

`UniversalWebSocket` picks the right WebSocket for the runtime (`ws` in Node, the built-in one in browsers and Deno) and gives you one event API on top. `create` resolves once the connection is open.

```ts
import { UniversalWebSocket } from '@nostrwatch/websocket'

const ws = await UniversalWebSocket.create('wss://nos.lol')

ws.on('message', (ev) => {
  const msg = JSON.parse(ev.data)
  console.log(msg[0], msg[0] === 'EVENT' ? msg[2].kind : '')
  if (msg[0] === 'EOSE') ws.close()
})
ws.on('close', () => console.log('closed'))

ws.send(JSON.stringify(['REQ', 'sub1', { kinds: [1], limit: 2 }]))
```

```text
EVENT 1
EVENT 1
EOSE
closed
```

```bash
npm install @nostrwatch/websocket@0.0.1
```

The repository is at 0.0.2, which is on [JSR](https://jsr.io/@nostrwatch/websocket). This page was tested with 0.0.1 in Node.

## Connecting

| Call | Does |
| --- | --- |
| `new UniversalWebSocket(url, protocols?, options?)` | Starts connecting right away, unless `autoConnect` is `false` |
| `UniversalWebSocket.create(url, protocols?, options?)` | Connects and resolves when the socket is open |
| `connect()` | Connects. Use it with `autoConnect: false`. |
| `ready()`, `closed()` | Promises for open and closed |

| Option | Does |
| --- | --- |
| `autoConnect` | Connect on construction |
| `connectTimeout` | Milliseconds before `connect()` rejects |
| `agent` | An HTTP agent for Node, such as a proxy agent |
| `wsOptions` | Passed to the `ws` constructor in Node |

## Events and state

`on`, `once` and `off` take the standard WebSocket event names: `open`, `message`, `error` and `close`. `addEventListener` and `removeEventListener` work too.

`send`, `close(code?, reason?)` and `terminate()` do what they say. `readyState` and `url` match the standard WebSocket. `isConnected()`, `isConnecting()`, `isClosing()` and `isClosed()` return booleans.

To check a relay rather than talk to it, use [nocap](./check-a-relay.md).

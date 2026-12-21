---
title: Connect a client to CVM
description: Connect to the nostr.watch ContextVM server from TypeScript, list its tools and call one, with the packages and versions that worked.
---

# Connect a client to CVM

```bash
npm install @contextvm/sdk@0.14.5 @contextvm/mcp-sdk@1.30.1
```

```ts
// cvm.mjs
import { NostrClientTransport } from '@contextvm/sdk/transport'
import { PrivateKeySigner } from '@contextvm/sdk/signer'
import { ApplesauceRelayPool } from '@contextvm/sdk/relay'
import { Client } from '@contextvm/mcp-sdk/client'

const transport = new NostrClientTransport({
  serverPubkey: '65a334b02f5913cf2c1f73376044df11254166676e7d499d0c34e2ca10cf3e16',
  signer: new PrivateKeySigner(), // a fresh random key: the server needs no account
  relayHandler: new ApplesauceRelayPool(['wss://relay.contextvm.org', 'wss://relay2.contextvm.org']),
})
const client = new Client({ name: 'my-app', version: '1.0.0' })
await client.connect(transport)

const { tools } = await client.listTools()
console.log(tools.length, 'tools:', tools.map((t) => t.name).join(', '))

const result = await client.callTool({ name: 'relays/state', arguments: { relayUrl: 'wss://nos.lol' } })
const text = result.content.find((c) => c.type === 'text')?.text
console.log(result.isError ? 'error' : 'ok', text?.slice(0, 300))

await client.close()
process.exit(0)
```

```bash
LOG_LEVEL=warn node cvm.mjs
```

Output on 20 December 2026 (shortened):

```text
34 tools: handshake/ping, health/ping, relays/list, relays/list/detailed, relays/list/full, relays/state, ...
ok {"relay":{"relayUrl":"wss://nos.lol","updated_at":1797800428044,"observationCount":12,"lastSeenAt":1797799924, ...
```

These are the versions nostr.watch's web app pins. `@contextvm/mcp-sdk` is ContextVM's build of the MCP TypeScript SDK; the `Client` API is MCP's. Tested with Node 26.14.

## What each part does

- **`NostrClientTransport`** turns MCP messages into Nostr events addressed to `serverPubkey`, and reads the replies.
- **`PrivateKeySigner()`** with no argument makes a random key. The server accepts any key, so you don't need one of your own; a fresh key per session is what the nostr.watch web app does too. Pass a private key (`new PrivateKeySigner(hexKey)`) if you want a stable identity.
- **`ApplesauceRelayPool`** is the relay connection, built on applesauce. Use the server's two relays: `wss://relay.contextvm.org` and `wss://relay2.contextvm.org`.
- **`client.connect`** runs the MCP handshake over those relays. It resolves once the server has answered.
- **`client.callTool`** returns `{ content: [{ type: 'text', text }], isError? }`. The `text` is JSON: parse it.

## Reading results

```ts
function payload(result) {
  const text = result.content?.find((c) => c.type === 'text')?.text
  if (result.isError) throw new Error(text ?? 'tool error')
  if (result.structuredContent !== undefined) return result.structuredContent
  return JSON.parse(text)
}
```

The server can also send `structuredContent`, when its operator enables it; the check above covers both.

## Logs

The SDK logs JSON lines at `info` level: relay connections, the client key, each discovery event. Set `LOG_LEVEL=warn` (environment variable, or `window.LOG_LEVEL` in a browser) to keep only problems.

## Failures

- **`connect` never resolves.** The relays are unreachable, or the server is down. Wrap calls in your own timeout: nostr.watch's web app gives each call 10 seconds and then falls back to raw NIP-66 events.
- **A URL with a trailing slash gets `{"relay":null}`**, not an error. `relays/state` with `wss://nos.lol/` returned null; `wss://nos.lol` returned the state. Strip the slash from bare hosts, as for the REST API.
- **Big answers.** A reply travels as one Nostr event, and relays reject large events. The server caps text replies at 100,000 characters by default. Ask for pages (`limit`, `offset`) instead of everything: nostr.watch asks for 500 URLs at a time.
- **Payment.** The server can require payment per tool. None of the calls on this page needed it on 20 December 2026. nostr.watch's web app treats a tool error whose message mentions payment or 402 as a paid call, and moves on to its next source.

Call `client.close()` when you're done; it ends the session and disconnects from the relays.

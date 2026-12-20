---
title: CVM
description: What the nostr.watch ContextVM server is, who it's for, and how its MCP tools for relay data, carried over Nostr, relate to the REST API.
---

# CVM

```text
server pubkey  65a334b02f5913cf2c1f73376044df11254166676e7d499d0c34e2ca10cf3e16
relays         wss://relay.contextvm.org
               wss://relay2.contextvm.org
name           RelayVM
```

nostr.watch runs an [MCP](https://modelcontextprotocol.io) server that you reach over Nostr instead of HTTP, using [ContextVM](https://contextvm.org) (CVM). An MCP client, such as an AI agent, sends tool calls as Nostr events to that pubkey on those relays, and gets the answers back the same way.

It's the same server as the [REST API](../api/index.md), rstate, with the same data and the same server-side combining. The tool names mirror the REST paths: `GET /relays/state` is the `relays/state` tool.

## Why use it

- **Your consumer speaks MCP.** An agent can list the tools, read their input schemas and call them, without you writing an HTTP client.
- **You'd rather not depend on a domain name.** You need the pubkey and a relay that carries its messages. No DNS, no TLS certificate for `api.nostr.watch`.
- **Your client is already a Nostr client.** nostr.watch's web app uses CVM as its second data source, after the REST API and before raw NIP-66 events.

If none of that applies, the REST API is simpler.

## What it's like

Verified on 20 December 2026 with `@contextvm/sdk` 0.14.5:

- The server answered `tools/list` with 34 tools. See [Tools](./tools.md).
- Tool calls took about 300 to 600 ms each, once connected.
- No account or key is needed: the client signs with a fresh random key for each session.
- Results arrive as MCP `content` with one `text` block holding JSON.

## Pages

- [Connect a client](./connect.md): a working TypeScript client, in about 20 lines.
- [Tools](./tools.md): every tool, its inputs and how it differs from REST.

---
title: Write a nocap adapter
description: Replace how nocap runs one kind of check, such as DNS, by writing a small adapter class, and the naming rule the npm version enforces.
---

# Write a nocap adapter

An adapter is a class that runs one kind of check for [nocap](./check-a-relay.md). This one resolves DNS with the operating system's resolver instead of the default DNS-over-HTTPS lookup:

```ts
import { resolve4, resolve6 } from 'node:dns/promises'
import { Nocap } from '@nostrwatch/nocap'
import adapters from '@nostrwatch/nocap-every-adapter-default'

// In nocap 0.9.2 the class name decides the check type: it must start with "Dns".
class DnsAdapterSystem {
  constructor(parent) {
    this.$ = parent // the Nocap instance
  }

  async check_dns() {
    const { hostname } = new URL(this.$.url)
    let result
    try {
      const ipv4 = await resolve4(hostname).catch(() => [])
      const ipv6 = await resolve6(hostname).catch(() => [])
      result = ipv4.length || ipv6.length
        ? { status: 'success', data: { ipv4, ipv6 } }
        : { status: 'error', message: 'No DNS answer' }
    } catch (e) {
      result = { status: 'error', message: e.message }
    }
    this.$.finish('dns', result)
  }
}

const nocap = new Nocap('wss://nos.lol')
await nocap.useAdapters([adapters.WebsocketAdapterDefault, DnsAdapterSystem])

const result = await nocap.check(['dns'])
console.log(result.adapters, result.dns)
process.exit(0)
```

```text
[ 'WebsocketAdapterDefault', 'DnsAdapterSystem' ] {
  status: 'success',
  data: { ipv4: [ '142.132.206.70' ], ipv6: [] },
  duration: 15.2
}
```

Tested with `@nostrwatch/nocap` 0.9.2 from npm, installed as on [Check whether a relay is up](./check-a-relay.md), including the `ws` override.

## The contract

- **Constructor.** nocap calls `new Adapter(nocap)`. Keep the instance: it has `url`, `config`, `logger` and `results`.
- **Check methods.** Name them `check_<key>`. They take no arguments and return nothing useful.
- **Report back.** Call `nocap.finish(key, result)` exactly once per check. `result` is `{ status: 'success', data }` or `{ status: 'error', message }`. nocap adds `duration` itself.
- **Timeouts.** You don't need to handle them. If `finish` isn't called in time, nocap fails the check with a timeout message.

| Type | Methods |
| --- | --- |
| `websocket` | `check_open`, `check_read`, `check_write` |
| `info` | `check_info` |
| `dns` | `check_dns` |
| `ssl` | `check_ssl` |
| `geo` | `check_geo` |

## Register it with a WebSocket adapter

nocap opens a connection before any other check, so every set of adapters needs a WebSocket adapter. Without one, the example fails with `Cannot read properties of undefined (reading 'constructor')`. Take it from `@nostrwatch/nocap-every-adapter-default`, as above.

You can register one adapter per type. In 0.9.2, registering a second one throws `type is not defined`, a bug in the code that builds the intended "already initialized" message.

## The naming rule, and what changes in 0.10

nocap 0.9.2 finds an adapter's type from the start of its class name: `DnsAdapterSystem` is a `dns` adapter, `MyDnsAdapter` throws `Adapter MyDnsAdapter is not a valid adapter`.

The repository version, 0.10.3 on [JSR](https://jsr.io/@nostrwatch/nocap), reads a `static type` property instead, and its README shows adapters that extend an exported `AbstractAdapter`. That class isn't exported by 0.9.2, so those examples don't run against the npm release.

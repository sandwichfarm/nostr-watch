---
title: Read relay reports
description: Every field of a kind 30166 report and a 10166 monitor announcement in applesauce, the tags with no getter, and the timeout tag-order gap.
---

# Read relay reports

```ts
// read-reports.mjs
import { EventStore, castEvent } from 'applesauce-core'
import { RelayPool } from 'applesauce-relay'
import { RelayDiscovery } from 'applesauce-common/casts'
import { lastValueFrom, toArray } from 'rxjs'

const store = new EventStore()
const pool = new RelayPool()
const MONITOR = '9bbbb845e5b6c831c29789900769843ab43bb5047abe697870cb50b6fc9bf923'

const events = await lastValueFrom(
  pool.request(['wss://relay.nostr.watch'], { kinds: [30166], authors: [MONITOR], '#d': ['wss://nos.lol/'] }).pipe(toArray()),
)
const report = castEvent(store.add(events[0]) ?? events[0], RelayDiscovery, store)

console.log({
  url: report.url,
  checkedAt: new Date(report.event.created_at * 1000).toISOString(),
  rttOpen: report.rttOpen,
  rttRead: report.rttRead,
  rttWrite: report.rttWrite,
  networkType: report.networkType,
  supportedNIPs: report.supportedNIPs,
  requirements: report.requirements,
  types: report.types,
  geohash: report.geohash,
})

// Tags with no getter: read them from the event.
const tag = (name) => report.event.tags.find((t) => t[0] === name)?.[1]
const labels = report.event.tags.filter((t) => t[0] === 'l').map((t) => `${t[2]}=${t[1]}`)
console.log({ software: tag('s'), labels })
process.exit(0)
```

Output on 20 December 2026 (labels shortened):

```text
{
  url: 'wss://nos.lol/',
  checkedAt: '2026-12-20T19:51:53.000Z',
  rttOpen: 99,
  rttRead: 13,
  rttWrite: undefined,
  networkType: 'clearnet',
  supportedNIPs: [ '1', '2', '4', '9', '11', '28', '40', '45', '70' ],
  requirements: [ '!auth', '!payment', '!pow' ],
  types: [],
  geohash: 'u2bz1m5vg'
}
{
  software: 'git+https://github.com/hoytech/strfry.git',
  labels: [ 'nip11.version=1.1.3-8-gf969e32', 'dns.ipv4=142.132.206.70', 'countryCode=DE', 'countryName=Germany', 'nip66.draft=draft7' ]
}
```

`authors` pins the query to one monitor, the nostr.watch monitor in Amsterdam, so you get one report. Without it you get one per monitor that checked the relay.

## Report fields (kind 30166)

Versions: `applesauce-common` 7.1.3. Every getter reads the event's tags; none of them fetch anything.

| Getter | Tag | Type | Notes |
|---|---|---|---|
| `url` | `d` | `string` | The relay URL, normalized. The cast throws if it's missing |
| `rttOpen`, `rttRead`, `rttWrite` | `rtt-open`, `rtt-read`, `rtt-write` | `number \| undefined` | Milliseconds, from the monitor's location. `undefined` when the check wasn't run or failed |
| `networkType` | `n` | `string \| undefined` | `clearnet`, `tor`, `i2p`, `loki`; nostr.watch monitors also publish `fips` |
| `supportedNIPs` | `N` | `string[]` | From the relay's NIP-11 document. Strings, not numbers |
| `requirements` | `R` | `string[]` | Raw values: `auth`, `payment`, `pow`, `writes`, with `!` for "not required". A difficulty goes in a third element, `["R","pow","16"]`, which this getter drops |
| `types` | `T` | `string[]` | Relay type in PascalCase; the NIP's example is `PrivateInbox` |
| `topics` | `t` | `string[]` | |
| `acceptedKinds` | `k` | `string[]` | `!` prefix means rejected |
| `geohash`, `geohashes` | `g` | `string \| undefined`, `string[]` | The relay's location as the monitor resolved it |
| `event` | | `NostrEvent` | The raw event. `created_at` is when the monitor published the report |
| `author` | | `User` | The monitor. `author.pubkey` is its hex key |

`requirements` gives you strings, so test them yourself:

```ts
const free = report.requirements.includes('!payment')
const needsAuth = report.requirements.includes('auth')
```

A report with neither `auth` nor `!auth` says nothing about AUTH: the monitor didn't look, or the relay didn't say.

## Tags with no getter

| Tag | What it holds | Read it with |
|---|---|---|
| `s` | The relay's NIP-11 `software` value, as published. Usually a repository URL like `git+https://github.com/hoytech/strfry.git`, not a short name | `event.tags.find((t) => t[0] === 's')?.[1]` |
| `l` with `L` | Labels in a namespace: `nip11.version`, `dns.ipv4`, `countryCode`, `countryName`, `ISO-639-1`, `host.asn` and others | `[ 'l', value, namespace ]` |
| `client` | The software that published the report | `event.tags.find((t) => t[0] === 'client')` |

Because `s` is the raw value, a `#s: ['strfry']` filter misses most strfry relays. On 20 December 2026 it matched 19 events on relay.nostr.watch, while `#s: ['git+https://github.com/hoytech/strfry.git']` filled a 50-event limit.

## Monitor announcements (kind 10166)

```ts
import { RelayMonitor } from 'applesauce-common/casts'

const monitor = castEvent(announcement, RelayMonitor, store)
monitor.frequency // seconds between checks, as a number
monitor.checks // ['open', 'read', 'nip11', ...] from the c tags
monitor.timeouts // see below: wrong for most monitors
monitor.geohash
```

A monitor publishes one `10166`, a replaceable event. `frequency` is the number you need for [freshness](./freshness.md). `checks` comes from the `c` tags; values seen live include `open`, `read`, `write`, `info`, `nip11`, `dns`, `geo`, `ssl`, `ws` and `http`.

### The timeout tag-order gap

NIP-66's text puts the timeout value first and the check name second, while its own example does the reverse. Monitors publish both orders. nostr.watch monitors publish `["timeout", "open", "30000"]`. `applesauce-common` 7.1.3 reads the value from position 1, so for those monitors you get:

```text
raw        ["timeout","open","30000"]
applesauce { timeout: NaN, test: '30000' }
direct     { test: 'open', ms: 30000 }
```

`NaN` prints as `null` once it goes through `JSON.stringify`. Of 29 announcements on relay.nostr.watch on 20 December 2026, 20 used the check-name-first order, 6 put the value first and 3 had no `timeout` tag.

Until that's handled upstream, read the tag yourself and accept both orders:

```ts
function readTimeouts(event) {
  return event.tags
    .filter((t) => t[0] === 'timeout')
    .map(([, a, b]) => {
      const isMs = (v) => typeof v === 'string' && /^\d+$/.test(v)
      if (isMs(a)) return { test: b ?? null, ms: Number(a) } // ["timeout", "30000", "open"]
      if (isMs(b)) return { test: a, ms: Number(b) } // ["timeout", "open", "30000"]
      return null
    })
    .filter(Boolean)
}
```

`test: null` means the timeout applies to every check. The protocol suite records the ambiguity on [Ambiguities and observed variation](https://docs.nostr.watch/protocol/implementing/ambiguities).

## Reference

- [Kind 30166](https://docs.nostr.watch/protocol/reference/30166), [kind 10166](https://docs.nostr.watch/protocol/reference/10166) and the [tag index](https://docs.nostr.watch/protocol/reference/tags)
- [applesauce docs](https://applesauce.build) for `EventStore`, `RelayPool` and casts in general

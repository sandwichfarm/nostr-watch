---
title: Networks and relay URLs
description: The n tag's network values, the fips extension, and how monitors write relay URLs in d, with live counts for each network.
---

# Networks and relay URLs

Two tags identify a relay in a `30166` report: `d` holds its URL and `n` its network. This page defines both and gives the forms seen in live events.

## Network types

`Specified` `n` is "the relay's network type. SHOULD be one of `clearnet`, `tor`, `i2p`, `loki`" ([NIP-66, relay discovery events](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)).

| Name | Value | Address form | Source | `#n` events, limit 1,000 | Example `d` |
|---|---|---|---|---|---|
| Clearnet | `clearnet` | DNS name or IP address | `Specified` | filled the limit | `wss://relay.damus.io/` |
| Tor | `tor` | `.onion` host | `Specified` | filled the limit on relaypag.es; 973 on monitorlizard.nostr1.com | `ws://icm4lw4rxe5wftf6f5gxjjzhemwywkxfotwnd22msp6hqvjo6p5627id.onion/` |
| I2P | `i2p` | `.i2p` or `.b32.i2p` host | `Specified` | 12 | `ws://nostr-not.i2p/` |
| Lokinet | `loki` | not described in the NIP | `Specified` | 0 | none observed |
| FIPS | `fips` | `npub1….fips` host, optional port | `Extension` | 5 | `ws://npub1qd7k9sdwxhpu69vkgaw6g3p3k98xwfzpzvzn5uvg0r72j5vjcz7skfjz4r.fips/` |

`Observed 2026-12-20` counts are for `{"kinds":[30166],"#n":["<value>"],"limit":1000}` on relay.nostr.watch unless stated. No sampled Tor, I2P or FIPS `d` value uses `wss://`. They use `ws://`, apart from one I2P report whose `d` starts with `http://`.

`Extension` `fips` is a nostr.watch value. The [NIP's wording](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events) ("SHOULD be one of") permits other values, so a reader that rejects unknown `n` values drops these reports. FIPS relays are addressed by a Nostr public key in the host name.

`Extension` relaymon also publishes `n` on kind `10166`, one tag per network it checks. The NIP does not define `n` there.

Live lists: [Tor relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsidG9yIl19XX0&preset=all), [I2P relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiaTJwIl19XX0&preset=all) and [FIPS relays](https://nostr.watch/relays/?f=eyJtb2RlIjoiYW5kIiwiaXRlbXMiOlt7ImYiOiJuZXR3b3JrIiwib3AiOiJpbiIsInYiOlsiZmlwcyJdfV19&preset=all) in the app.

## The `d` value

`Specified` The `d` tag "MUST be set to the relay's [normalized](https://datatracker.ietf.org/doc/html/rfc3986#section-6) URL. For relays not accessible via URL, a hex-encoded pubkey MAY be used instead" ([NIP-66](https://github.com/nostr-protocol/nips/blob/master/66.md#relay-discovery-events)). The NIP's example is `wss://some.relay/`.

RFC 3986 section 6.2.3 says that "a URI that uses the generic syntax for authority with an empty path should be normalized to a path of \"/\"", and that a default port "should be removed". It leaves case, scheme choice and other details to the general rules in section 6.2.2.

| Choice | Form in live data | Source |
|---|---|---|
| Scheme | `wss://` or `ws://`, lowercase | `Observed 2026-12-20`: 9 of 1,089 `30166` events use `ws://` on clearnet |
| Host | lowercase | `Observed 2026-12-20`: 0 of 1,089 contain uppercase |
| Empty path | `/` | `Specified` through RFC 3986 section 6.2.3. `Observed 2026-12-20`: 956 of 956 host-only values in the newest-500 sample end in `/`. In the Tor sample, 357 of 1,564 do not |
| Non-empty path | kept, with no trailing slash added | `Observed 2026-12-20`: 133 of 1,089, such as `wss://pyramid.aaro.cc/inbox` |
| Default port | removed | RFC 3986 section 6.2.3. `nostrings` turns `wss://relay.damus.io:443` into `wss://relay.damus.io/` |
| Pubkey instead of URL | hex | `Specified`. `Observed 2026-12-20`: 0 of 1,089 |

A `#d` filter is an exact string match. A consumer has to query the form the monitor used: see [Ambiguities: trailing slash in `d`](../implementing/ambiguities.md#trailing-slash-in-d).

`Extension` The `nostrings` package normalises URLs to the form most monitors publish: `normalizeRelayUrl('WSS://Relay.Damus.io')` returns `wss://relay.damus.io/`. See [Relay URLs](https://docs.nostr.watch/dev/toolbox/relay-urls).

## Related

- Build with this: [Monitor Tor, I2P and FIPS](https://docs.nostr.watch/dev/run/networks)
- For definitions in plain language: [Find Tor relays](https://docs.nostr.watch/guide/tor-relays)
- [Filters](./filters.md)

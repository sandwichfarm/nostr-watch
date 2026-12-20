# Tags Reference

Complete reference for all tags used in NIP-66 events.

## Kind 10166 Tags (Monitor Announcement)

| Tag | Values | Required | Description |
|-----|--------|----------|-------------|
| `frequency` | seconds (e.g. `3600`) | Yes | How often this monitor checks relays |
| `n` | `clearnet`, `tor`, `i2p`, `fips` | Yes | Networks this monitor covers (one tag per network) |
| `c` | `open`, `read`, `write`, `ssl`, `dns`, `geo`, `info` | Yes | Check types performed (one tag per check) |
| `timeout` | check name, ms (e.g. `open`, `5000`) | No | Timeout for the named check (multi-value tag) |
| `k` | kind number (e.g. `30166`) | No | Event kinds this monitor publishes |
| `g` | geohash (e.g. `u4pruyd`) | No | Geohash of the monitor's physical location |

## Kind 30166 Tags (Relay Status)

| Tag | Values | Required | Description |
|-----|--------|----------|-------------|
| `d` | relay URL | Yes | Addressable identifier (parameterized replaceable) |
| `r` | relay URL | Yes | Queryable relay URL tag |
| `n` | `clearnet`, `tor`, `i2p`, `fips` | Yes | Network type |
| `R` | see [R tag convention](./event-kinds#the-r-tag-convention) | No | Relay requirement/capability flags |
| `rtt-open` | milliseconds | No | Round-trip time for WebSocket open |
| `rtt-read` | milliseconds | No | Round-trip time for read check |
| `rtt-write` | milliseconds | No | Round-trip time for write check |
| `N` | NIP number | No | Supported NIP (one tag per NIP) |
| `k` | kind number | No | Supported event kind (one tag per kind, max 21) |
| `p` | hex pubkey | No | Relay operator pubkey (from NIP-11) |
| `s` | software name | No | Relay software (from NIP-11) |
| `L` | namespace (e.g. `ISO-639-1`) | No | Label namespace declaration |
| `l` | value, namespace | No | Label value in the declared namespace |

## Kind 1066 Tags (Relay Status Delta)

Kind 1066 carries check metadata and field differences. Relaymon keeps ordinary delta tags such as `version`, `-pubkey` and `+supported_nips` alongside the change index.

| Tag | Values | Description |
|-----|--------|-------------|
| `r` | relay URL | Which relay this delta applies to |
| `R` | capability flags | Changed requirement flags |
| `rtt-open` | milliseconds | Changed open latency |
| `rtt-read` | milliseconds | Changed read latency |
| `rtt-write` | milliseconds | Changed write latency |
| `N` | NIP number | Changed NIP support |
| `C` | field, optional before and after values | [Relaymon change index](#relaymon-change-index) |

### Relaymon change index

Relaymon adds one `["C", field, before, after]` tag per changed field. The six field names are `software`, `version`, `pubkey` (operator key), `self` (relay key), `nips` (supported NIPs) and `name`.

```json
[
  ["C", "version", "1.2", "1.3"],
  ["C", "nips", "[1,9]", "[1,42]"]
]
```

An empty string means a scalar was absent on that side. For `nips`, each value is a JSON string containing a sorted array of unique NIP numbers. A missing list counts as `[]`. The example removes NIP 9 and adds NIP 42.

Relaymon trims and collapses whitespace in text and lowercases valid 64-digit hex keys. It accepts NIP numbers and decimal strings from 0 to 99999. Identifiers such as `9a`, `EC` and `BUD-00` stay in ordinary deltas. A malformed field keeps its last valid value for comparison. An omitted field in an otherwise usable document counts as a removal.

If a complete tag exceeds 1,024 bytes in compact UTF-8 JSON, Relaymon sends `["C", field]` alone. Read the ordinary delta tags for available details and treat any missing value as unknown. Only the field name is [indexed for queries](./querying.md#recent-relay-changes).

## Tag Querying Patterns

NIP-01 REQ filters support tag matching with the `#<tag-letter>` syntax:

```javascript
// Filter by tag values
{
  kinds: [30166],
  '#n': ['clearnet'],        // network = clearnet
  '#R': ['!auth'],           // does not require auth
  '#N': ['42'],              // supports NIP-42
  '#s': ['strfry'],          // runs strfry software
}
```

Note that tag filters use **string** values, even for numeric tags like `N`. The values `['42']` match the tag `["N", "42"]`.

## Content Field

| Kind | Content | Format |
|------|---------|--------|
| 10166 | Empty string | -- |
| 30166 | NIP-11 info document | JSON string (parse with `JSON.parse()`) |
| 1066 | Empty or partial NIP-11 diff | JSON string |

The kind 30166 content field contains the relay's self-reported NIP-11 information document. This includes fields like `name`, `description`, `supported_nips`, `software`, `version`, `contact`, `limitation`, etc. Always validate and sanitize this data -- it comes from the relay operator, not the monitor.

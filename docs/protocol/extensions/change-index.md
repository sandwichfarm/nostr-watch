---
title: The C change index
description: "The C tag on kind 1066 that indexes six NIP-11 field changes for #C queries, its value encoding, size limit and current status."
---

# The `C` change index

`Extension` The `C` tag on kind [`1066`](./1066.md) records that one of six NIP-11 fields changed between two checks. It exists so a consumer can find changes with a `#C` filter, which ordinary diff tags such as `version` or `+supported_nips` cannot support: relays index only single-letter tag names.

Source: `apps/relaymon/src/delta/change-index.ts`.

`Observed 2026-12-20` No `C` tag was found live. A `#C` filter for all six field names returned 0 events from `wss://relay.nostr.watch`, `wss://relaypag.es`, `wss://monitorlizard.nostr1.com` and `wss://history.nostr.watch`, and 0 of 1,000 sampled `1066` events carried one. The code was added to the repository on 20 December 2026. Everything below is verified against that source, not against live events.

## Tag form

| Form | When |
|---|---|
| `["C", <field>, <before>, <after>]` | The complete tag fits in 1,024 bytes as compact UTF-8 JSON, and `before` and `after` together are at most 1,024 characters |
| `["C", <field>]` | The tag would be larger. The ordinary diff tags on the same event carry the detail, and a consumer treats the missing values as unknown |

Only index 1, the field name, is indexed by relays. Filter with `#C`, then read indexes 2 and 3 from the event.

## Fields

| Name | Value | Unit | Cardinality | Source | Example |
|---|---|---|---|---|---|
| `software` | NIP-11 `software`, trimmed, with runs of whitespace collapsed to one space | text | 0 or 1 per event | `Extension` | `["C","software","https://github.com/fiatjaf/khatru","https://github.com/fiatjaf/pyramid"]` |
| `version` | NIP-11 `version`, normalised as above | text | 0 or 1 | `Extension` | `["C","version","1.2","1.3"]` |
| `pubkey` | NIP-11 `pubkey` (operator key), lowercased; must be 64 hex characters | hex | 0 or 1 | `Extension` | `["C","pubkey","","32e18276…e245"]` |
| `self` | NIP-11 `self` (the relay's own key), lowercased; must be 64 hex characters | hex | 0 or 1 | `Extension` | `["C","self","<old hex>","<new hex>"]` |
| `nips` | NIP-11 `supported_nips` as a JSON array of unique integers, sorted ascending | JSON text | 0 or 1 | `Extension` | `["C","nips","[1,9]","[1,42]"]` |
| `name` | NIP-11 `name`, normalised as for `software` | text | 0 or 1 | `Extension` | `["C","name","Old name","New name"]` |

## Value rules

`Extension` From `change-index.ts`:

1. **Absent field.** In a usable document, a missing scalar counts as `""` and a missing `supported_nips` as `[]`. A field that disappears is a change to `""` or `[]`.
2. **Malformed field.** A value of the wrong type, a key that is not 64 hex characters, or a `supported_nips` entry outside 0 to 99,999 makes the field unknown. relaymon emits no `C` tag for it and keeps the previous good value as the baseline for the next check.
3. **NIP identifiers that are not numbers.** Entries such as `9a`, `EC` and `BUD-00` are left out of the `nips` set. They still appear in the ordinary diff tags.
4. **Decimal strings.** `"42"` in `supported_nips` counts as `42`.
5. **Unusable document.** A failed fetch, an `error` field, or a document with none of the known NIP-11 fields produces no `C` tags, and the previous document stays the baseline. This keeps a gateway error page from reading as "every field removed".
6. **First check.** No `C` tags are emitted when there is no earlier usable document, or when the event has `["O","init"]`.

## Query

```json
["REQ", "changes", { "kinds": [1066], "#C": ["software", "version"], "since": 1797700000 }]
```

Each result names the relay in its `r` tag. For `nips`, parse indexes 2 and 3 as JSON and compare the sets to see which NIPs were added and removed.

## Related

- [Kind 1066](./1066.md)
- Build with this: [relay-chronicle](https://docs.nostr.watch/dev/history/relay-chronicle)

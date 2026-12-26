---
title: Find a Nostr relay
description: Use the nostr.watch relay list, its search box, presets and filters to find Nostr relays that fit what you need.
---

# Find a Nostr relay

The relays table on nostr.watch is a live Nostr relay list. Here's how to find Nostr relays in it by name, by preset or by your own filter.

## Search by name

Type part of an address in the **search…** box above the table. The table narrows as you type.

## Search everything from the top bar

The search box in the top bar looks through relays, operators and software at once. Press `/` or **⌘K** to reach it from any page. Each result shows what it is: a relay, an operator or a software.

What you type decides what comes first:

- A software name, such as `strfry`, lists the software, then the relays that run it.
- An operator's name, npub or hex key lists the operator, then the relays they operate.
- Part of a relay's address or name lists matching relays.

Use the arrow keys to move through the results and **Enter** to open one. **Esc** closes the list.

Start with a modifier to get one kind of result. Every modifier has a short form:

| Modifier | Short forms | Example | Finds |
|---|---|---|---|
| `relays:` | `relay:` `r:` | `r: strfry` | relays that run strfry |
| `operators:` | `operator:` `ops:` `op:` `o:` | `o: strfry` | operators that run strfry |
| `software:` | `sw:` `s:` | `s: alice` | software an operator named alice runs |
| `nips:` | `nip:` `n:` | `nip:42` | relays that support NIP-42 |
| `country:` | `cc:` `c:` | `cc:de` | relays in Germany |

Modifiers combine. `o: strfry cc:de` lists operators that run strfry in Germany.

## Use a preset

The buttons next to the **relays** heading are presets, saved filters you can switch with one press:

| Preset | Shows |
|---|---|
| **online** | relays monitors can reach now (the default) |
| **all** | every relay, in any state |
| **fast** | online relays that open in under 400 ms |
| **community · nip-29** | relays that support groups |
| **paid** | relays that require payment |
| **auth · nip-42** | relays that support sign-in |
| **search · nip-50** | relays that support search |
| **tor** | online relays with a `.onion` address |
| **fips** | online relays with a `.fips` address |
| **i2p** | online relays with a `.i2p` address |

Press **⋯** to see every preset, including ones you've saved. Pinned presets show in the bar.

## Build your own filter

1. Press **edit** next to the current filter.
2. Each line is a rule: a field, such as **state**, **network**, **access**, **country** or **software**, a test and the values to match. Press **+ rule** to add another.
3. Choose **all** to match every rule or **any** to match at least one. The panel shows how many relays match.
4. Press **done**. To keep the filter, type a name and press **save as preset**.

![The filter panel open over the relays table, with one rule, state is any of online](/img/filters-light.png#light)
![The filter panel open over the relays table, with one rule, state is any of online](/img/filters-dark.png#dark)

Press a column heading, such as **open ms**, to sort by it. The address bar keeps your filter and sort, so you can bookmark or share the view.

**[Open relays →](https://nostr.watch/relays/)**

**Build with this:** [Find relays with the API](https://docs.nostr.watch/dev/api/find-relays)

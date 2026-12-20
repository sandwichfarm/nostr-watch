---
title: Is a Nostr relay down? Check its status
description: Check whether a Nostr relay is down, see its relay status from every monitor and read its uptime history on nostr.watch.
---

# Is a Nostr relay down? Check its status

To find out if a Nostr relay is down, open its page on nostr.watch. The relay status at the top comes from monitors that test it on a schedule.

## Find the relay

Press `/` or **⌘K** and type the address, or find it in the relays table. Press **all** first if you don't see it: the default **online** preset hides relays that are down.

## Read the state

nostr.watch uses four states:

| State | Means |
|---|---|
| **online** | a monitor you use reported it within that monitor's schedule |
| **stale** | the latest report is overdue by less than one more schedule window |
| **offline** | no report for longer than that |
| **dead** | offline for 30 days |

[How relays are checked](./how-relays-are-checked.md) explains the timing.

## Open the checks tab

The **checks** tab breaks the state down by test and by monitor.

![The checks tab for a relay, with open and read results from each monitor, marked agrees or outlier](/img/relay-checks-light.png#light)
![The checks tab for a relay, with open and read results from each monitor, marked agrees or outlier](/img/relay-checks-dark.png#dark)

- **OPEN** counts monitors whose WebSocket connected, for example **9/9**.
- **READ** counts monitors that got an answer to a request.
- Below, each monitor's time is marked **agrees** or **outlier**. If one monitor fails and the rest agree, the problem is probably near that monitor, not the relay.
- **REPORTS · ONE PER MONITOR** lists every monitor's latest report and its age.

## Look at the history

On **overview**, the **UPTIME** bar covers **24h**, **7d** or **30d** and says how many days had an outage. A relay that goes down often is a poor choice even when it's up right now.

## Still can't connect?

If monitors say **online** but your app can't connect, the problem may be your connection. Press **probe locally** to [test it from your browser](./test-relays.md).

**[Open a relay's checks →](https://nostr.watch/relays/wss/relay.snort.social/checks/)**

**Build with this:** [Read relay history with relay-chronicle](https://docs.nostr.watch/dev/history/relay-chronicle)

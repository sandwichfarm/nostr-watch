---
title: How Nostr relays are checked
description: How monitors measure Nostr relay uptime and latency, and how nostr.watch decides whether a relay is online, stale or offline.
---

# How Nostr relays are checked

Relays are checked by monitors: services that connect to relays on a schedule, measure uptime and latency, and publish a report for each relay. nostr.watch runs several monitors, and anyone can run one. The site collects the reports from the monitors you choose and shows the result.

![Three monitors each test a relay and send a report to nostr.watch, which shows the relay as online, stale or offline](/img/diagram-checks-light.svg#light)
![Three monitors each test a relay and send a report to nostr.watch, which shows the relay as online, stale or offline](/img/diagram-checks-dark.svg#dark)

## What a monitor tests

Each monitor runs some of these checks, listed in the **checks** column on the [monitors page](./monitors.md):

| Check | What it measures |
|---|---|
| **open** | whether a WebSocket connects, and how long it takes (**open ms**) |
| **read** | whether a request gets an answer, and how long the first one takes (**read ms**) |
| **write** | whether the relay accepts a test post. Few monitors run it, to avoid writing to relays they don't run |
| **info** / **nip11** | the relay's information document |
| **dns**, **geo** | the relay's address and location |
| **ssl** | the relay's certificate. Reports don't carry this result yet, so nostr.watch doesn't show it |

## Online, stale and offline

Every monitor says how often it reports, such as every hour. nostr.watch gives each report a window: the monitor's schedule times **1.10**, a setting under **freshness** in preferences.

- **online**: a monitor you use has a report inside its window.
- **stale**: the latest report has missed its window, by less than one more window.
- **offline**: it missed by more than that.
- **dead**: offline for 30 days.

So with a monitor that reports every hour, a relay stays online for 66 minutes after its last report. This rule applies when nostr.watch reads monitor reports directly. When its data comes from the nostr.watch API, the API judges freshness itself. A monitor that only reports once a day can't tell you about an outage until much later.

## Many monitors, one answer

Monitors sit in different cities and on different networks, so their numbers differ. The relay page shows each one. On the **checks** tab, each monitor's time is marked **agrees** or **outlier** next to the median. One failing monitor among many that agree usually points to a problem near that monitor, not at the relay.

## Uptime

**uptime 30d** is the share of the last 30 days the relay was up, built from the history monitors publish. The **UPTIME** bar on each relay page shows the same thing for **24h**, **7d** or **30d** and counts the days with an outage. If no monitor publishes history for a relay, the column stays empty.

## Your own checks

**local tests** run the same open and read checks from your browser. Those results stay with you and are never published. See [Test relays from your browser](./test-relays.md).

**[Open monitors →](https://nostr.watch/monitors/)**

**Read the specification:** [Liveness and freshness](https://docs.nostr.watch/protocol/concepts/liveness)

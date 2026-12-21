---
title: Choose which monitors you trust
description: Pick the monitors nostr.watch uses to decide whether a relay is online, and set how late their reports may be.
---

# Choose which monitors you trust

Everything nostr.watch says about a relay comes from monitors: services that test relays on a schedule and publish reports. Anyone can run one. You choose which monitors' reports count for you.

## See the monitors

Open **monitors**. Each row shows a monitor's **state** (**on schedule** or **behind**), how often it **reports every**, its **last report**, the **networks** it covers, the **checks** it runs and how many **relays** it reports on.

![The monitors table with ticked default monitors, their schedule, networks, checks and relay counts](/img/monitors-light.png#light)
![The monitors table with ticked default monitors, their schedule, networks, checks and relay counts](/img/monitors-dark.png#dark)

The ticked rows in the **use** column are the monitors in use. **hide inactive** hides monitors that have stopped reporting.

## Pick your own

By default you use nostr.watch's default monitors. Tick or untick rows in **use** to choose your own. Some things to weigh:

- **Location.** Monitors in cities near you give open times closer to what you'll see.
- **Networks.** For Tor, I2P or FIPS relays, include a monitor whose **networks** lists them.
- **Schedule.** A monitor that reports every 10 minutes notices outages sooner than one that reports once a day.
- **Checks.** Only some monitors test **write** or **ssl**.

## Preferences

Open **preferences** and find the **NIP-66** section.

![The NIP-66 preferences, with monitors set to auto or custom and freshness set to 1.10 times](/img/prefs-monitors-light.png#light)
![The NIP-66 preferences, with monitors set to auto or custom and freshness set to 1.10 times](/img/prefs-monitors-dark.png#dark)

- **monitors**: **auto** uses the default monitors. **custom** uses the ones you ticked.
- **freshness**: how late a report may be, as a multiple of the monitor's schedule. At **1.10×**, a monitor that reports every hour has 66 minutes before its report stops counting as current. This applies only while data comes from monitors directly.

Under **DATA SOURCES**, **source order** shows where nostr.watch gets its data. If every source fails, local tests ask your permission to test relays directly.

![The data sources preferences, listing api, cvm and nip-66 in order](/img/prefs-sources-light.png#light)
![The data sources preferences, listing api, cvm and nip-66 in order](/img/prefs-sources-dark.png#dark)

Settings are stored only in this browser.

**[Open monitors →](https://nostr.watch/monitors/)**

**Build with this:** [Run your own monitor](https://docs.nostr.watch/dev/run/monitor)

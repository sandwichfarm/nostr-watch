---
title: Test Nostr relays from your browser
description: Test a Nostr relay from your own connection with nostr.watch local tests, and read the open and read times you get back.
---

# Test Nostr relays from your browser

Monitors test relays from their own servers. To test a Nostr relay from your own connection, use **local tests**. Your browser connects to the relay directly and times it.

Relays see your IP address when you test them. Results stay in your browser and are never published.

## Test one relay

1. Open **local tests**.
2. Under **RUN A CHECK**, type the address, such as `wss://relay.example`, and press **probe locally**.
3. The first time, nostr.watch asks **Allow local probes?** Press **allow local probes**. Tick **Don't ask me again** to skip the question next time.
4. The result appears under **RECENT CHECKS**, with a **recheck** button to run it again.

A probe asks the relay for one note and a count of events in the past hour. It never signs in, signs anything or publishes.

You can also press **probe locally** on any relay's page.

![The local tests page with counters, the supplemental probe modes, the run a check box and an empty recent checks table](/img/local-tests-light.png#light)
![The local tests page with counters, the supplemental probe modes, the run a check box and an empty recent checks table](/img/local-tests-dark.png#dark)

## Test many

Press **check all** to test every public relay. The counters at the top show **CHECKED**, **REACHABLE**, **FAILED / TIMED OUT**, **IN PROGRESS** and **QUEUED** as it runs. **clear results** empties the table.

## Read the results

- **open ms**: the time for the WebSocket to connect.
- **read ms**: the time until the relay first replies.
- **events/h**: the relay's own count of events in the last hour, if it gives one.

A failed test describes your connection only. If monitors see the relay as online and your test fails, look at your network, firewall or VPN.

## Keep testing in the background

**SUPPLEMENTAL LOCAL PROBES** runs tests for you:

- **off**: only when you ask, or when live data isn't available.
- **opportunistic**: tests relays you visit.
- **passive**: works through relays gradually.
- **exhaustive**: tests many in parallel.
- **lists**: tests only the relay lists you choose.

**CHECK EACH RELAY EVERY** sets how long a result counts before that relay is tested again. Results are kept between visits.

**[Open local tests →](https://nostr.watch/monitors/local/)**

**Build with this:** [Check a relay with nocap](https://docs.nostr.watch/dev/toolbox/check-a-relay)

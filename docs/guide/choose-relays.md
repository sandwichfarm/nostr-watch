---
title: How to choose Nostr relays
description: How to choose Nostr relays for your app, how many to use, and how to check them on nostr.watch before you add them.
---

# How to choose Nostr relays

No single list of the best Nostr relays suits everyone. How to choose Nostr relays depends on who you want to reach, where you are, and whether you'll pay. This page gives you four checks to run on any relay before you add it, and tells you how many relays to keep.

## Start from relays that are up

Open the relays table on nostr.watch. The **online** preset is on by default, so you only see relays that monitors can reach right now. Press **fast** to narrow that to online relays with an open time under 400 ms.

![The relays table with the fast preset selected, showing online relays with open times under 400 ms](/img/fast-preset-light.png#light)
![The relays table with the fast preset selected, showing online relays with open times under 400 ms](/img/fast-preset-dark.png#dark)

## Check four things

1. **Uptime.** The **uptime 30d** column shows how often the relay was up over the last 30 days. While a relay is down, nobody can read your posts from it.
2. **Speed from where you are.** **open ms** is how long monitors took to connect. Open a relay and look at **OPEN RTT · PER MONITOR** to see the time from each monitor's city. Pick the city nearest you. [Find fast relays near you](./fast-relays.md) covers this.
3. **Access.** The **access** column says **open**, **auth** or **paid**. Paid relays charge before you can use them. Auth relays support signing in with your key, and some require it. See [Public, paid and private relays](./paid-private-relays.md).
4. **Who runs it.** The **operator** column, and the operator link on each relay page, show who runs the relay. Spreading your list across different operators means one outage doesn't take out all your relays.

## How many relays to use

Nostr's relay list rules suggest keeping your read and write lists small, 2 to 4 relays each. For direct messages the suggestion is 1 to 3. Your app sends each post to every one of your write relays, so a long list adds work to every post.

One way to mix them: one or two large public relays your friends also use, plus one relay you trust to keep your posts, such as a paid relay or one run by your community.

## Then add them

Press **+** next to a relay, or **add to list** on its page, to put it on one of your relay lists. [Manage your relay lists](./relay-lists.md) explains each list.

**[Open fast relays →](https://nostr.watch/relays/?preset=fast)**

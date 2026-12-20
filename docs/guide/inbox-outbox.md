---
title: Inbox and outbox relays
description: What inbox and outbox relays are, how the outbox model decides where your posts and replies go, and which list controls each.
---

# Inbox and outbox relays

Your relay list has two sides. Outbox relays are where you write. Inbox relays are where you read posts that mention you. Sending each post by these two lists, so it lands where the right people will look, is what the outbox model means. Nostr's relay list rule (NIP-65) calls them **write** and **read** relays.

![You write to your outbox relays, where followers read your posts. Someone who replies sends it to your inbox relays, where you read it](/img/diagram-inbox-outbox-light.svg#light)
![You write to your outbox relays, where followers read your posts. Someone who replies sends it to your inbox relays, where you read it](/img/diagram-inbox-outbox-dark.svg#dark)

## Outbox: where your posts live

When you post, your app sends the post to your **write** relays. When someone wants your posts, their app reads them from your write relays. If your write relays are down, your followers' apps find nothing new.

## Inbox: where replies reach you

When someone replies to you or mentions you, their app sends that post to your **read** relays, as well as to their own write relays. Your app reads your read relays to show you those replies. If your read relays are down, replies and mentions don't reach you.

## Direct messages have their own inbox

Private messages use a separate list. nostr.watch calls it **inbox relays**: "where you receive direct messages". Apps send your direct messages only to the relays on that list. If the list is missing, they shouldn't send you messages at all. Keep it to 1–3 relays. nostr.watch warns you when there are more.

So on nostr.watch's [relay lists](./relay-lists.md) page:

| You want to change | Use the list |
|---|---|
| where you write (outbox) | **read / write relays**, marked **write** or **both** |
| where you get replies (inbox) | **read / write relays**, marked **read** or **both** |
| where you get direct messages | **inbox relays** |

A relay with no mark counts as both.

## How many to keep

The relay list rules ask apps to guide you toward 2–4 relays of each kind. They also ask apps to spread your relay list to as many relays as they can, so other people can find out where you write.

## When it goes wrong

Missing replies point to your read relays. Missing posts point to your write relays. [Fix missing posts and replies](./missing-posts.md) walks you through it.

**[Open relay lists →](https://nostr.watch/lists/)**

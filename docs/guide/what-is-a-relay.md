---
title: What is a Nostr relay?
description: What a Nostr relay is, what it does with your posts, and why the relays your app uses decide who sees you.
---

# What is a Nostr relay?

A Nostr relay is a server that stores posts and hands them out. Your Nostr app connects to relays, sends your posts to them and asks them for other people's posts. There's no central Nostr server: there are thousands of relays, run by different people, and your app talks to a handful of them.

![Your app publishing a post to Relay A and Relay B. A follower's app reading Relay A finds it, and an app reading only Relay C finds nothing](/img/diagram-relay-light.svg#light)
![Your app publishing a post to Relay A and Relay B. A follower's app reading Relay A finds it, and an app reading only Relay C finds nothing](/img/diagram-relay-dark.svg#dark)

## What a relay does

- **Accepts posts.** Your app signs each post with your key and sends it to your relays. The signature proves the post is yours, so a relay can't change it without that showing.
- **Answers requests.** An app asks a relay for posts that match something, such as "notes from these people". The relay sends what it has, and keeps sending new matches while the connection stays open.
- **Sets its own rules.** Each relay decides what it accepts and for how long it keeps it. Some are open to anyone, some need payment and some ask you to sign in. See [Public, paid and private relays](./paid-private-relays.md).

## Why it matters which relays you use

A post is only certain to be on the relays it was sent to. So:

- If your relays are down, people can't read your new posts from them.
- If a friend's app never asks the relays you write to, your posts won't show up for them.

That's why apps publish relay lists, so others know where to find you. [Inbox and outbox relays](./inbox-outbox.md) explains how.

## Where nostr.watch fits

nostr.watch shows reports from monitors, services that test relays on a schedule: which relays are up, how fast they answer and what they support. You use it to choose relays and to work out what's wrong when posts go missing.

Each relay has an address, usually starting with `wss://`, such as `wss://relay.damus.io/`. That's the address you paste into your app or into [your relay lists](./relay-lists.md).

**[Open relays →](https://nostr.watch/relays/)**

---
title: Fix missing Nostr posts and replies
description: Find out why Nostr notes aren't showing or a relay isn't connecting, and fix your relay lists with nostr.watch.
---

# Fix missing Nostr posts and replies

When Nostr notes aren't showing, or your app says a relay isn't connecting, start with the relays on your lists. A post exists only on the relays it was sent to, and your app only sees what's on the relays it asks. Work through these steps in order.

## 1. Check each relay on your lists

Search for each relay in nostr.watch (press `/` or **⌘K**) and open its page. The header shows its state.

- **online**: monitors can reach it. Go to step 2.
- **stale**: the latest report is a little late. Check again later, or test it yourself in step 2.
- **offline**: no monitor has reached it for a while. Replace it (step 5).

Not sure what's on your lists? Sign in on **relay lists**, linked at the end of this page, to see them.

![A relay page showing its state, open time, uptime and the open time from each monitor](/img/relay-overview-light.png#light)
![A relay page showing its state, open time, uptime and the open time from each monitor](/img/relay-overview-dark.png#dark)

## 2. Test it from your own connection

If monitors say a relay is online but your app can't connect, press **probe locally** on the relay page and allow it when asked. This tests the relay from your browser. If it fails for you but works for monitors, the problem is between you and the relay: your network, a firewall or a VPN. See [Test relays from your browser](./test-relays.md).

## 3. Check access

Look at **access** in the relays table. A relay marked **paid** turns away accounts that haven't paid. One marked **auth** may ask your app to sign in first. Some relays also limit who can write, so reading works but your posts are turned away. The relay's **info** tab shows its rules.

## 4. Check the right list

Missing posts and missing replies point to different lists:

- **Your posts don't reach people:** check your write relays. Apps that follow the relay list rules read your posts from there.
- **Replies and mentions don't reach you:** check your read relays. That's where other apps send replies to you.
- **Direct messages don't arrive:** check your **inbox relays** list.

[Inbox and outbox relays](./inbox-outbox.md) explains the difference.

## 5. Replace the dead relays

Remove relays that are offline, then add one or two that are online. The **online** and **fast** presets in the relays table are a good place to start. [How to choose Nostr relays](./choose-relays.md) has four quick checks.

**[Open your relay lists →](https://nostr.watch/lists/)**

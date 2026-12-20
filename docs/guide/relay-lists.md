---
title: Manage your Nostr relay settings
description: Add a relay, remove dead ones and publish your Nostr relay lists from nostr.watch, so every app you use sees the same relay settings.
---

# Manage your Nostr relay settings

Your Nostr relay settings live in lists you publish to Nostr, not inside one app. Any app that reads those lists uses the same relays. On nostr.watch you can add a relay, check the ones you have and publish the result.

## Sign in

Open **relay lists** and press **sign in**. You can also explore with a read-only public key, which shows your lists but can't change them.

![The relay lists page before signing in, with a sign in button](/img/lists-light.png#light)
![The relay lists page before signing in, with a sign in button](/img/lists-dark.png#dark)

## The lists

| List | What it's for |
|---|---|
| **read / write relays** | where you publish and receive mentions |
| **inbox relays** | where you receive direct messages |
| **favorites** | your built-in relay set |
| **search relays** | where to search for notes |
| **relay feeds** | relays to browse in your feed |
| **blocked relays** | excluded from local tests and network discovery |
| **private relays** | encrypted to you, excluded from automatic checks |
| **wiki relays** | relays for wiki articles |

You can also make your own relay sets with **new set**.

## Add a relay

- In a list, type the address and press **add relay**.
- Or, anywhere in nostr.watch, press **+** next to a relay, or **add to list** on its page, and pick the list.

On **read / write relays**, each relay can be **read**, **write** or **both**. See [Inbox and outbox relays](./inbox-outbox.md) for what that changes.

## Publish your changes

Edits stay local until you publish. A list with edits shows **unpublished changes**. Press **publish changes** to send it, or **discard** to drop the edits. Changes are public after you publish. The one exception is **private relays**: only you can decrypt that list.

## Keep them short

Keep **inbox relays** to 1–3 relays. nostr.watch warns you when you add more. For read and write relays, Nostr's relay list rules suggest 2–4 of each.

Not sure which relays to keep? Each relay on your lists has a page with its state. [Check if a relay is down](./relay-down.md).

**[Open relay lists →](https://nostr.watch/lists/)**

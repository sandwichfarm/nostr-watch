---
title: Public, paid and private Nostr relays
description: How public, paid and private Nostr relays differ, and how to find paid relays and relays that ask you to sign in on nostr.watch.
---

# Public, paid and private Nostr relays

Relays set their own rules. Some take posts from anyone. Paid Nostr relays charge before you can use them. A private relay only lets in people it knows. nostr.watch shows which is which in the **access** column: **open**, **auth** or **paid**.

## Where the information comes from

A relay can publish an information document that lists its rules. nostr.watch shows it on each relay's **info** tab, under **FIELDS** and **LIMITS**, along with the raw document.

![A relay's info tab, with the schema validation result, limits, fields such as name and software, and the raw document](/img/relay-info-light.png#light)
![A relay's info tab, with the schema validation result, limits, fields such as name and software, and the raw document](/img/relay-info-dark.png#dark)

Three of its flags matter most:

- **payment required**: you must pay before the relay lets you do anything. The document can link to a page where you pay.
- **auth required**: your app must sign in to the relay with your key before it can use it.
- **restricted writes**: the relay only accepts posts that meet some condition, such as payment or proof of work.

The **access** column says **paid** when payment is required, **auth** when sign-in is required or supported, and **open** otherwise.

## Public relays

Open relays take no payment and don't ask you to sign in. Each one still decides what it accepts and how long it keeps posts.

## Paid relays

A relay can list an admission fee, a subscription or a fee per post. The **info** tab shows any **payments** details it publishes, and you can add **admission fee**, **subscription fee** and **publication fee** columns to the table with **columns**.

Press the **paid** preset to list them.

![The relays table with the paid preset, listing relays whose access column says paid](/img/paid-preset-light.png#light)
![The relays table with the paid preset, listing relays whose access column says paid](/img/paid-preset-dark.png#dark)

## Relays that ask you to sign in

Signing in uses your Nostr key. The relay sends a challenge, and your app signs it to prove who you are. Relays use this to keep direct messages to the people in the conversation, or to serve only members. The **auth · nip-42** preset lists relays that support signing in, whether or not they require it.

If a relay requires sign-in and your app doesn't sign in, the relay can refuse its requests.

## Private relays

A private relay serves only people it knows. Sign-in makes that possible: once your app proves which key it holds, the relay can check that key against its own list of members. Your own private relay list on nostr.watch is different: it's a list encrypted to you, and nostr.watch leaves it out of automatic checks.

**[Open paid relays →](https://nostr.watch/relays/?preset=paid)**

**Build with this:** [Suggest relays in your app](https://docs.nostr.watch/dev/data/suggest-relays)

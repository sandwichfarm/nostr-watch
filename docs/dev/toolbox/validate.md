---
title: Validate events and relay info (schemata-js-ajv)
description: Check Nostr events, relay info documents and protocol messages against JSON schemas with @nostrwatch/schemata-js-ajv.
---

# Validate events and relay info documents

Pass in an event, a relay info document or a protocol message. You get back `valid`, a list of `errors`, and a list of `warnings` for fields the schema doesn't know.

```ts
import { validateNip11 } from '@nostrwatch/schemata-js-ajv'

const res = await fetch('https://nos.lol', { headers: { Accept: 'application/nostr+json' } })
const result = validateNip11(await res.json())
console.log(result.valid, result.warnings.map((w) => w.message))
// true [ 'additional property "negentropy" exists', 'additional property "terms_of_service" exists' ]

const bad = validateNip11({ name: 42, supported_nips: 'all' })
console.log(bad.valid, bad.errors.map((e) => e.message))
// false [ 'Name must be a string.', … ]
```

```bash
npm install @nostrwatch/schemata-js-ajv@1.0.2 ajv
```

`ajv` is a peer dependency. The schemas come from `@nostrability/schemata`, which installs with the package. The repository is at 1.0.6, which is on [JSR](https://jsr.io/@nostrwatch/schemata-js-ajv).

## Functions

| Function | Validates |
| --- | --- |
| `validateNip11(doc)` | A relay info document (NIP-11) |
| `validateNote(event)` | An event, against the schema for its `kind` |
| `validateMessage(message, subject, slug)` | A protocol message. `subject` is `'relay'` or `'client'`. `slug` names the message type, such as `'notice'`. |

```ts
import { validateNote, validateMessage } from '@nostrwatch/schemata-js-ajv'

validateMessage(['NOTICE', 'hello'], 'relay', 'notice') // valid: true
validateMessage(['NOTICE'], 'relay', 'notice')          // valid: false, 'must NOT have fewer than 2 items'

const event = { id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1700000000, kind: 1, tags: [], content: 'hi', sig: 'c'.repeat(128) }
validateNote(event)                    // valid: true
validateNote({ ...event, kind: 7777 }) // valid: false, warning 'No schema found for kind 7777'
```

## What it doesn't check

The schemas check shape, not cryptography. The event above passes with a made-up `id` and `sig`. Verify signatures separately, for example with `verifyEvent` from `nostr-tools`.

A kind without a schema returns `valid: false` with no errors and one warning. Check `errors.length` if you only want to reject events that break a schema.

## Each problem

Errors and warnings are AJV error objects: `instancePath`, `keyword`, `message` and `params`. For unknown fields, `keyword` is `'additionalProperties'` and `params.additionalProperty` names the field.

# nostr.watch napplets

nostr.watch as [NIP-5D](https://github.com/nostr-protocol/nips/pull/2303) napplets. Each one is a small app that runs in any napplet shell, inside a sandboxed frame. They show NIP-66 monitor data (relay status, monitor announcements, deltas) as globes, tables and charts. A napplet has no network, keys or storage of its own. It asks the shell for what it needs through NAP domains ([napplet/naps](https://github.com/napplet/naps)):

| Domain | Used for |
| --- | --- |
| `outbox` | Reading kinds 10166, 30166 and 1066, with the nostr.watch NIP-66 relays passed as hints. No napplet opens a relay itself. |
| `storage` | Remembering sort order, filters, a globe's monitors and controls, the indexer relays, and cached profiles. |
| `intent` | Links between napplets (`napplet:<archetype>/open?…`), with a handler hint pointing at the nostr.watch napplet. |
| `config` | Globe controls, and the indexer relays for monitor profiles, that the shell's settings can set. The first push is what a napplet starts with and never undoes what the user set; a change while it runs does, and is remembered. |
| `relay` | Only for monitor profiles (kind 0), asked of each indexer relay the user picked with `options.relay` (default purplepag.es, relay.primal.net, relay.damus.io). Optional: without it a monitor shows its short npub and an identicon. Never used for NIP-66 data. |
| `resource` | Monitor profile photos, as bytes. Optional: without it, the identicon. |
| `theme` | The shell's colours over the whole surface. Without it, the house phosphor palette is used. |

`monitor-map` is deprecated: [`monitor-globe`](monitor-globe/README.md) has its flat projection and its settings.

See [IDEATION.md](IDEATION.md) for the suite and [mockups/](https://github.com/sandwichfarm/nostr-watch/tree/main/packages/napplets/mockups) for the approved mockups.

## Layout

```
kit/          shared code: data (nip66.ts, data.ts), table.ts, aggregate.ts, charts.ts, globe/, links.ts, prefs.ts,
              settings.ts, theme.ts, base.css, vite.ts, registry.ts (archetypes and the link graph), scripts/,
              monitor identity (profiles.ts, identity.ts, indexers.ts) and activity.ts (which monitors still report)
harness/      the test shell (Kehto + @kehto/mocks, seeded with real NIP-66 events), conformance, frame checks
template/     what `pnpm new` copies
<name>/       one napplet: .napplet/config.yaml, index.html, main.ts, vite.config.ts, icon.svg/png, tests/, screenshots/
```

A folder is a napplet when it has a `.napplet/config.yaml`. Every napplet is signed by the nostr.watch bunker, `npub1nwatch3k99ak7lg4m5smjrhctvh3ewqwzhphlnqv0akqtt8aqqvssjjdsq`. Its session is connected at publish time and never stored here.

## Build order

`kit/registry.ts` is the only place the link graph is written. `pnpm build` builds napplets in topological order, layer by layer, so every napplet is built after the napplets it links to. A cycle stops the build, which keeps navigation unidirectional. `pnpm order` prints the layers.

## Working on them

```sh
pnpm install --filter @nostrwatch/napplets
cd packages/napplets
pnpm new relay --title "Relay" --description "…" --topic stats   # the name must be in kit/registry.ts
pnpm icons relay
pnpm build            # every napplet, in link order
pnpm check            # types
pnpm test             # unit tests, registry, configs
pnpm e2e              # every napplet's tests in the test shell
pnpm frames           # every napplet at 200×160, 320×560, 900×600 and 1600×1000, dark and light → <name>/screenshots/
pnpm conformance      # NIP-5D / NAP conformance of every build
```

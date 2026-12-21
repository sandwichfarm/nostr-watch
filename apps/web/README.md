# @nostrwatch/web

The nostr.watch website.

## Overview

Astro builds a static site with Svelte 5 islands and a snapshot of public NIP-66 reports.
Any static host can serve it. For current relay state, the browser tries the REST API, then CVM,
then NIP-66 by default. Visitors can change the source order in Preferences. If no enabled remote
source can answer, the browser offers to check relays directly with the visitor's permission.

## Installation

Requires Node ≥ 24 (the napplets need it) and pnpm. From the repo root, install the site and the
napplets with their workspace dependencies, then build the packages the site imports and the
napplets it hosts:

```bash
pnpm install --filter "@nostrwatch/web..." --filter "@nostrwatch/napplets..."
pnpm --filter "@nostrwatch/web^..." build      # workspace dependencies
pnpm --filter @nostrwatch/web napplets:build   # napplets → public/napplets/
```

A plain `pnpm install` works too, but it also builds native modules other workspace packages need.

## Quick Start

```bash
pnpm --filter @nostrwatch/web dev     # 127.0.0.1:4321
pnpm --filter @nostrwatch/web build   # static files in dist/
```

| Command (`pnpm --filter @nostrwatch/web …`) | What it does |
|---|---|
| `dev` | Astro dev server on 127.0.0.1:4321 (copies napplets if they are built) |
| `build` | Production build: static files in `dist/` |
| `build:e2e` | Test build (`PUBLIC_NW_TEST_OVERRIDES=1`) in `dist-e2e/`, used by Playwright only |
| `preview` | Serve `dist/` on 127.0.0.1 |
| `dev:services` | Local rstate (REST + CVM) and a local relay in Docker, see below |

## Build parameters

`nw.config.ts` plus `NW_*` environment overrides read at build time. Path segments are joined with
`__` and matched case-insensitively against the config tree (`src/config/defaults.ts`). An unknown
`NW_*` key fails the build, so only export the keys below in the shell that runs Astro.

| Key | Example | Effect |
|---|---|---|
| `NW_PROFILE` | `local` \| `production` (default) | Preset from `src/config/profiles.ts`. `local` points REST at `http://127.0.0.1:3000` and adds it and `ws://127.0.0.1:*` to the CSP `connect-src` |
| `NW_SOURCES__ENABLED` | `nip66` | Which data sources exist at all |
| `NW_SOURCES__DEFAULT_ORDER` | `rest,nip66,cvm` | Source preference order |
| `NW_SOURCES__REST__BASE` | `http://127.0.0.1:3000` | REST API base |
| `NW_SOURCES__CVM__PUBKEY` | hex pubkey | CVM server identity |
| `NW_SOURCES__CVM__RELAYS` | `ws://127.0.0.1:6969` | CVM transport relays |
| `NW_SITE__URL` | `https://nostr.watch` | Canonical origin for links, sitemap and JSON-LD |

Any other leaf in the config tree can be overridden the same way. Values are coerced to the type of
the default (lists are comma-separated, booleans are `true`/`false`).

Two keys are not config overrides:

- `NW_CONTRACT_TARGET=fixtures|local|production` picks the contract-test target (default `fixtures`).
- `PUBLIC_NW_TEST_OVERRIDES=1` makes a test build. It turns on the `?e2e` choreography hook and the
  `?nw-test-relay=ws://127.0.0.1:PORT` live-relay override, and adds `ws://127.0.0.1:*` to the CSP.
  Never set it for a deployed build. `tests/dist/test-overrides.test.ts` and `tests/dist/csp.test.ts`
  prove that the production build has none of these.

## Developing against the API and CVM

The REST API and the CVM server are one service, `apps/rstate` (`@nostr-watch/rstate`). You don't
need the production service to work on any source adapter.

**rstate from source** (REST on 127.0.0.1:3000):

```bash
pnpm --filter @nostr-watch/rstate dev
```

**rstate in Docker**, built from the repo, with a local relay for the CVM transport (both bound to
127.0.0.1; payments stay off):

```bash
NW_RSTATE_NSEC=<throwaway hex key> pnpm --filter @nostrwatch/web dev:services
```

| Variable (compose only) | Meaning |
|---|---|
| `NW_RSTATE_NSEC` | Required. A throwaway hex secret key for the local server identity. Its pubkey goes in `NW_SOURCES__CVM__PUBKEY` |
| `NW_RSTATE_INGEST_RELAYS` | Optional. NIP-66 relays rstate ingests from (defaults to public NIP-66 relays) |

Set these for the `docker compose` command only. They aren't web config keys, and the web build
rejects unknown `NW_*` keys.

The compose file (`dev/rstate.compose.yml`) also sets `CVM_RELAYS=ws://relay:6969`,
`CVM_AUTH_ALLOW_ANY=true` (so the browser's ephemeral signer is accepted), `CVM_ENCRYPTION_MODE=OPTIONAL`
and no payment settings. See `apps/rstate/config.sample.yaml` for everything else.

Then point the site at it:

```bash
NW_PROFILE=local \
NW_SOURCES__CVM__PUBKEY=<pubkey of NW_RSTATE_NSEC> \
NW_SOURCES__CVM__RELAYS=ws://127.0.0.1:6969 \
  pnpm --filter @nostrwatch/web dev
```

Switch sources from the status-bar popover; stop the container to watch failover to NIP-66.

- `NW_CONTRACT_TARGET=local pnpm --filter @nostrwatch/web test:contract` runs the adapter contract suite
  against the running service. CI runs it against `fixtures/`.
- `pnpm --filter @nostrwatch/web fixtures:record -- --target local` re-records `fixtures/rest` and
  `fixtures/cvm`. They are always recorded, never hand-written.
- `pnpm --filter @nostrwatch/web fixtures:changes` synthesizes `fixtures/changes.synthetic.json`, the kind 1066 checks with
  `C` tags behind the home page's recent changes. The tags come from relaymon's own change index, run over recorded relay
  documents. Run `fixtures:snapshot` after it.
- `NW_PROFILE=production` / `NW_CONTRACT_TARGET=production` is an explicit opt-in against the public
  service. It is never part of CI. A 402 there reads as "unavailable", not as a failure.

## Local tests

The pinned **local tests** row on `/monitors/` opens `/monitors/local/`. A visitor can check a
public `wss://` address without signing in. If every remote source fails, the relay directory
keeps the snapshot visible and offers local probes with up to eight sockets. A successful NIP-66
request with no changes since the snapshot counts as a response. Turning off automatic failover
keeps current-state lookups on the first enabled source. Manual checks and explicitly enabled
supplemental checks remain available.

Before starting a worker, the browser asks for permission to connect directly to relays.
Approval covers the requested check, the current supplemental mode or the current outage.
Opening a single relay during an outage only asks to check that address. Cancelling keeps
the snapshot in place. Source retries will not ask again during the same outage.
To reconsider, open **Local tests** and choose **retry local fallback** or run a manual check.

**Don't ask me again** saves approval for all local checks in this browser only when you
choose **allow local probes**. Choose **ask before probing again** in Local tests to remove
that permission and stop running checks. Permission is excluded from preference exports and imports.

Open **probes** in the fixed bottom bar to change supplemental checks. Hover over a mode
to reveal its info button, then hover over or focus that button for an explanation.
On touchscreens, tap the info button. Preferences and Local tests share the same setting.
With supplemental checks off, the bar shows **fallback** during an approved outage or
**running** while a one-time check is in progress.

| Mode | When checks run |
|---|---|
| Off (default) | Manual checks and fallback when live sources are unavailable |
| Exhaustive | Sweep the directory with two workers, up to eight simultaneous handshakes and 64 sockets |
| Passive | Sweep the directory gradually, starting one check every two seconds with at most two sockets |
| Opportunistic | When visiting a relay, or pressing a probe button |
| Lists | Only the relays in the relay lists you choose, with at most eight sockets |

**Lists** needs an account. It offers the lists from `/lists/` except blocked and private relays,
and follows later edits to the chosen ones. Choosing another list asks for permission again unless
it is remembered. Visited relays outside the lists are not checked, and neither does an outage widen
the selection. Signing out clears the choice.

**Check each relay every** sets how long a result counts before an automatic check repeats:
1, 4, 12 or 24 hours (default), or a custom time such as `90m`, `6h` or `1d 12h`, from ten minutes
to 30 days. While local tests stand in for live sources, results are reused for ten minutes instead.

The directory combines network relays and
the site snapshot. It prioritizes the account's relays, canonicalizes addresses, skips blocked
and local-network targets, and collapses duplicate paths using available NIP-11 metadata.
Inbox, outbox and independent language endpoints stay separate.

Each destination sees the visitor's IP address. Workers measure the handshake and first reply
to a small NIP-01 read and request an optional one-hour count. They never authenticate, sign,
or publish events. Results are kept in local storage between visits for 24 hours, or until the next
check when that is further away. Anonymous visits and each account have separate results. An
account's results are removed on sign-out or account change.

## Relay directory

On `/relays/`, preset counts reflect the current search. Choosing a preset replaces the
filter and leaves the search in place. Tor, FIPS and I2P each show online relays on that
network. Presets with no matches are disabled. The build calculates the initial counts
for the home page and directory. The directory recalculates them as reports arrive.

The header checkbox selects all matching relays, including rows outside the viewport.
Clearing that checkbox leaves selections from other filters intact. Use **clear** to
discard the entire selection. Compare accepts two to four relays. List actions apply to
the whole selection and preserve the access settings of existing entries.

## Accounts and relay lists

The top-right Sigport control supports browser extensions, remote signers and read-only identities.
`/for-you/` uses verified profile, contact and relay-list events to show shared relays and
estimate how many more people a write relay could reach. The signed-in tab checks for updates
every five minutes while visible. Profile pictures can be disabled in Preferences.

Use the plus beside a relay to choose a list, including Favorites, or edit a draft on
`/lists/`. In the directory, the star opens the Favorites confirmation directly. A filled
star marks a saved favorite. Use the plus to remove it. Favorites is the built-in
`30002` set with identifier `favorites`. Custom sets keep their identifier when renamed.
Standard lists include NIP-65 read/write relays, DM inboxes, search, feeds, blocked, private
and wiki relays. Private lists require NIP-44 and stay encrypted on the wire.
Publishing is explicit. A batch uses one signed update for the selected list.
The editor checks the latest version, verifies the returned signature
and waits for a relay to accept the change. Removing a custom set sends a deletion request.

## Testing

| Command | What |
|---|---|
| `check` | `astro check`, `svelte-check`, module boundaries |
| `lint` | Prettier |
| `test` / `test:cov` | Unit and DOM tests (vitest). `test:cov` enforces the per-directory coverage thresholds in `vitest.config.ts` |
| `test:dist` | Reads `dist/`: twins, SEO, CSP, redirects, static-only, no test overrides, lazy boundary |
| `e2e` | Playwright. Needs both `build` (static-host project) and `build:e2e` (everything else) |
| `contrast` | WCAG AA contrast for every skin × scheme |
| `budget` | Gzipped HTML, JS-on-load and CSS per page against the performance budgets; prints a table, exits 1 on overrun |

The personal Playwright tests use disposable signing keys, intercepted relay traffic and
controlled sockets inside the built probe workers. Run them with `pnpm e2e tests/e2e/personal.spec.ts`
after both builds. The consent and status bar scenarios are in `tests/e2e/probe-consent.spec.ts`
and `tests/e2e/probe-menu.spec.ts`.

To benchmark the local scheduler and the production worker, run `pnpm build` and then
`node scripts/bench-local-probes.mjs` from `apps/web`. This requires Chromium from Playwright
and OpenSSL. The benchmark connects to loopback TLS endpoints, varies handshake and reply delays,
and checks deduplication, protocol outcomes and timeouts. It does not contact public relays.

Run `node scripts/bench-local-probes.mjs rendered` to include the Local tests page. The benchmark
selects Exhaustive from the bottom bar, checks that no worker or connection starts before approval,
and measures from approval to the first and last displayed counts. It feeds the directory 3,592
entries for 1,796 distinct URLs and adds 35 ms to each TLS endpoint's WebSocket upgrade.
Each URL must receive one check. The report also shows the largest gap between animation frames.
Both commands run three trials by default. Set `RUNS=1` for a quick check.

Playwright projects (all servers bind to 127.0.0.1):

- **chromium** runs every spec against `astro preview` of `dist-e2e/` on :4321.
- **firefox** runs a smoke and security pass (`smoke`, `no-js`, `pages` (CSP-clean), `relay-section`
  (including the `/relays/_/` private-host refusal)).
- **static-host** serves the production `dist/` from a plain file server on :4322, to prove the files
  work on any static host.

```bash
pnpm build && pnpm build:e2e
pnpm exec playwright install chromium firefox
pnpm exec playwright test --workers=1
```

`tests/e2e/a11y.spec.ts` runs axe on the key routes (dark, light, and a second skin) and fails on
serious or critical violations.

## Performance

`pnpm budget` gzips each budgeted page's HTML, its JS on load (entry scripts plus their static import graph;
lazy `import()` chunks are not counted) and its CSS, and fails on any overrun or if a lazy-only chunk (GSAP,
sqlite-wasm, workers, the napplet host) lands on the critical path. The runtime, the status bar and every island load
at idle or on visibility.

| Page | JS on load (gz) | Limit |
|---|---|---|
| Home | 9.0 KB | 35 KB |
| Relay section page | 9.0 KB | 25 KB |
| `/relays/` | 9.1 KB | 70 KB |
| Prose (`/about/`) | 8.6 KB | 9 KB |

The prose limit is the transition floor: Astro's ClientRouter (about 5.7 KB, needed for page transitions) plus about
2.9 KB of navigation glue that has to run synchronously. Going lower would mean dropping client-side transitions on
prose pages.

## Page metadata

Titles and descriptions for the sections and relays come from `src/seo/copy.ts`, JSON-LD from `src/seo/meta.ts`.

## Sitemap

`/sitemap.xml` is generated at build time from the snapshot (`src/seo/sitemap.ts`), so it lists the relays,
monitors, operators and software families of that build. Redirects and noindex pages are left out,
including each relay's audit tab, which is empty until a visitor runs an audit.

- **Order and priority:** home, section lists, then detail pages. Online relays rank by how many monitors see them,
  above stale and offline ones. A relay's sub-pages rank below its overview.
- **`lastmod`:** the time of the newest report behind the page. Pages the dataset can't date have none.
- **Size:** past 50,000 URLs, `/sitemap.xml` becomes an index of `/sitemap-1.xml`, `/sitemap-2.xml` and so on.

## Static only

`scripts/static-guard.mjs` (also run by `pnpm test:dist` and CI) fails if the build is
configured for a server, uses on-demand rendering, or emits server entries. Deploy `dist/` to any
static host. The CSP is a `<meta>` tag, so it needs no server headers.

## Napplet shell

`/napplets/shell/` (`src/napplets/host.ts`) hosts the sandboxed napplets. It has no signed-in user.

- **Profiles:** `common.getProfile` ([NAP-COMMON](https://github.com/napplet/naps/pull/67)) reads kind 0 from
  `sources.nip66.indexers` and `sources.nip66.relays`, checks signatures and returns the newest event. It never contacts the
  relays an `nprofile` names. With NIP-66 turned off in the visitor's preferences it opens no connection.
- **Connections:** the shell's CSP lists exactly those relays. The napplet's own document has `connect-src 'none'`.
- **Other `common` operations:** NIP-19 helpers work. `follows`, `follow`, `unfollow`, `react` and `report` answer
  `not-signed-in`.

## Static hosting

The host has to:

- answer unknown paths with `404.html` and status 404. That page looks up relays the build has no page for;
- cache pages briefly (a minute at most), and `_astro/` files for as long as it likes;
- send `Access-Control-Allow-Origin: *` for `/.well-known/nostr.json`, the NIP-05 names of nostr.watch and its monitors
  (`public/.well-known/nostr.json`);
- allow same-origin frames if it sends its own `Content-Security-Policy`, because the napplets run in them.

`edge/` holds an optional script that answers `/` with markdown when a client asks for it. The site works without it.

## Known Limitations

- The previous GUI's Firefox specs (branch `archive/gui`) `nip05-redirect-firefox`, `nip11-redirect-firefox` and
  `sanitized-html-firefox` aren't ported. They import source modules from a dev server, which a
  static build doesn't serve. They need a test-build hook or page-level fixtures instead.
- WebKit isn't run yet.

## License

[MIT](../../LICENSE)

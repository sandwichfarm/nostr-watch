# Release Process

This project uses [Changesets](https://github.com/changesets/changesets) to manage versioning and publishing.

## How it works

1. **Add a changeset** when you make a change that should be released:
   ```bash
   pnpm changeset
   ```
   Select affected packages and bump level (patch/minor/major).

2. **Push to `next`** — the CI workflow detects pending changesets and opens a "Version Packages" PR that bumps versions and updates CHANGELOGs.

3. **Merge the Version Packages PR** — CI publishes updated packages to npm and creates GitHub releases.

## Bump levels

| Level | When to use |
|-------|-------------|
| `patch` | Bug fixes, dependency updates, docs |
| `minor` | New features, non-breaking API additions |
| `major` | Breaking API changes |

## Publishable packages

These packages are published to npm:

- `@nostrwatch/nocap`
- `@nostrwatch/nostrings`
- `@nostrwatch/route66`
- `@nostrwatch/schemata`
- `@nostrwatch/schemata-js-ajv`
- `@nostrwatch/auditor`
- `@nostrwatch/memory-relay`
- `@nostrwatch/logger`
- `@nostrwatch/utils`
- `@nostrwatch/nocap-websocket-adapter-default`
- `@nostrwatch/nocap-info-adapter-default`
- `@nostrwatch/nocap-dns-adapter-default`
- `@nostrwatch/nocap-geo-adapter-default`
- `@nostrwatch/nocap-ssl-adapter-default`
- `@nostrwatch/nocap-every-adapter-default`
- `@nostrwatch/relay-charts`
- `@nostrwatch/relay-chronicle`
- `@nostrwatch/nocap-route66`
- `@nostrwatch/route66-cacheadapter-nostrsqlite`
- `@nostrwatch/route66-wsadapter-nostrtools`
- `@nostrwatch/publisher-nostrtools`

## Local commands

```bash
pnpm changeset              # Add a changeset
pnpm version-packages       # Apply version bumps locally
pnpm release                # Version bump + commit + push
pnpm release:publish        # Version bump + commit + push + publish to npm
```

## Website deployment

The website is `apps/web`. It is marked `private` and is not published to npm. Releasing packages does not deploy it.

| Trigger | Publisher | Site |
|---|---|---|
| Push to `main`, every six hours by default, or a queued refresh | [Coolify via Gogs](https://github.com/sandwichfarm/nostr-watch/blob/main/compose.web-deploy.yaml) | https://nostr.watch |
| Push to `next` that touches the site, or by hand | [GitHub Actions](https://github.com/sandwichfarm/nostr-watch/blob/main/.github/workflows/web-deploy-next.yml) | https://next.nostr.watch |

Production storage settings and the refresh interval live in Coolify. A hotfix on `main` supersedes a
pending build and waits for any active upload to finish. See [website deployment](https://github.com/sandwichfarm/nostr-watch/blob/main/apps/web/README.md#deployment)
for the manual refresh command. The `next.nostr.watch` GitHub environment holds the preview storage settings.

The previous GUI (`apps/gui`) is kept on the `archive/gui` branch.

## Docker images

Docker images for `relaymon` and `trawler` are built separately via docker compose and are independent of the npm release process.

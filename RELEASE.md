# Release Process

This project uses [Changesets](https://github.com/changesets/changesets) to manage versioning and publishing.

## How it works

1. **Add a changeset** when you make a change that should be released:
   ```bash
   pnpm changeset
   ```
   Select affected packages and bump level (patch/minor/major).

2. **Merge to `main`** — the Release workflow detects pending changesets and opens a "chore: version packages" PR that bumps versions and updates CHANGELOGs.

3. **Merge the version packages PR** — the Release workflow publishes the updated packages to npm and JSR, and Changesets creates one git tag and one GitHub release per package.

## Tags and releases

Every tag and GitHub release is named `@nostrwatch/<package>@<version>`, for example `@nostrwatch/auditor@0.1.1`. The release notes are that version's entry in the package's `CHANGELOG.md`.

Changesets is the only thing that creates tags and releases. Do not create them by hand, with `gh release create`, or from another workflow step. `scripts/ci/check-release-format.mjs` checks this on pull requests and after each publish.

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

## Website

The website package in `apps/web` is private and is excluded from npm releases.

The previous GUI (`apps/gui`) is kept on the `archive/gui` branch.

## Docker images

Images for `rstate`, `trawler` and `relaymon` are built by `.github/workflows/docker-images.yml`: rolling `:dev` images on every push to `main`, and a versioned image when the workflow is run manually in `tagged` mode or a `@nostrwatch/<app>@<version>` tag is pushed.

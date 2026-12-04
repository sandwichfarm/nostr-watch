# JSR publishing

The packages in `packages.json` are published to [JSR](https://jsr.io/@nostrwatch) under the
`@nostrwatch` scope, from TypeScript source, alongside the npm release.

- `node scripts/jsr/publish.mjs --sync` copies each `package.json` version into its `jsr.json`.
  The changesets `version` command runs it, so the "version packages" PR keeps both in step.
- `node scripts/jsr/publish.mjs --dry-run` validates everything locally (needs `pnpm install` and Deno 2).
- The `jsr` job in `.github/workflows/publish-package.yml` runs `node scripts/jsr/publish.mjs` on every
  push to `next`. Versions that are already on JSR are skipped. Auth is GitHub OIDC, so there's no token,
  but each package has to be linked to `sandwichfarm/nostr-watch` in its JSR settings.

The script writes a temporary root `deno.json` workspace and deletes it afterwards. Don't commit one,
because it would break the standalone Deno apps (`apps/relaymon`, `apps/trawler`).

## Known compromises

- `--allow-slow-types`: several public APIs (`utils`, `nocap`, `nostrawl`) lack explicit return types,
  so JSR ships no generated `.d.ts` for Node consumers of the JSR copies and the docs are weaker.
  Fixing the reported `missing-explicit-return-type` / `missing-explicit-type` errors lets the flag go.
- `--sloppy-imports`: sources use extensionless and `.js`-for-`.ts` specifiers. Deno rewrites them on publish.

## Not published to JSR (yet)

These depend on bundler-only features (Vite `?url`/`?worker` imports, `import.meta.env`, worker URLs
that point at compiled `.js`, the `webworker` lib), so their raw TS source wouldn't work for JSR
consumers: `route66`, `route66-cacheadapter-nostrsqlite`, `route66-wsadapter-nostrtools`,
`memory-relay` (depends on route66), `worker-relay` (Vite `?url` wasm import).
`schemata` publishes generated JSON-schema bundles rather than TS source and isn't covered either.

## Rollout

The first release publishes only `logger`, `utils` and `nostrings`. That checks that internal dependencies
come out as `jsr:` specifiers and are published in dependency order. After that, move the entries under
`pending` in `packages.json` into `packages`. All of them pass `deno publish --dry-run`.

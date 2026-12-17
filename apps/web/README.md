# @nostrwatch/web

The nostr.watch website: an Astro static build with Svelte 5 islands. It builds to plain
files that any static host can serve. There is no server and no server-side rendering.

```bash
pnpm --filter @nostrwatch/web dev       # 127.0.0.1:4321
pnpm --filter @nostrwatch/web build     # static files in apps/web/dist/
pnpm --filter @nostrwatch/web preview   # serve dist/ on 127.0.0.1
pnpm --filter @nostrwatch/web test      # unit + dom tests
pnpm --filter @nostrwatch/web e2e       # Playwright (builds must exist)
```

## Build parameters

`nw.config.ts` plus `NW_*` environment overrides (path segments joined with `__`), e.g.
`NW_SOURCES__ENABLED=nip66` or `NW_SOURCES__DEFAULT_ORDER=rest,nip66,cvm`. `NW_PROFILE=local`
points the REST/CVM sources at a locally running rstate.

## Static only

`scripts/static-guard.mjs` (also run by `pnpm test:dist` and CI) fails if the build is
configured for a server, uses on-demand rendering, or emits server entries.

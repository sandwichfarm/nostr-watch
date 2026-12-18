import type { NwConfigInput } from './schema.ts'

/**
 * NW_PROFILE presets. `local` points the REST/CVM adapters at an rstate running on the
 * developer's machine (see apps/web/README.md); `production` is the public service (the default); `test` builds
 * from the committed fixture.
 */
export const PROFILES: Record<string, NwConfigInput> = {
  production: {},
  // Tests and CI only: the build reads the committed fixture (labelled `fixture`) and never touches the network.
  // The fixture is reachable through this profile and nowhere else (see load.ts).
  test: { snapshot: { mode: 'fixture' } },
  local: {
    sources: {
      rest: { base: 'http://127.0.0.1:3000', timeoutMs: 8000, rps: 8 },
    },
    security: { extraConnectSrc: ['http://127.0.0.1:3000', 'ws://127.0.0.1:*'] },
  },
}

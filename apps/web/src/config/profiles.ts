import type { NwConfigInput } from './schema.ts'

/**
 * NW_PROFILE presets. `local` points the REST/CVM adapters at an rstate running on the
 * developer's machine (see apps/web/README.md); `production` is the public service (the default).
 */
export const PROFILES: Record<string, NwConfigInput> = {
  production: {},
  local: {
    sources: {
      rest: { base: 'http://127.0.0.1:3000/v2', timeoutMs: 8000, rps: 8 },
    },
    security: { extraConnectSrc: ['http://127.0.0.1:3000', 'ws://127.0.0.1:*'] },
  },
}

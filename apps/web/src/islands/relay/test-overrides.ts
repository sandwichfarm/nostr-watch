// Test-only overrides. Compiled out of production builds: the flag is a build-time constant, so
// `pnpm build` (no PUBLIC_NW_TEST_OVERRIDES) leaves neither the code nor the parameter names in dist/
// (tests/dist/test-overrides.test.ts proves it). Even in a test build, only loopback ws:// relays pass.
export const TEST_OVERRIDES: boolean = import.meta.env.DEV || import.meta.env.PUBLIC_NW_TEST_OVERRIDES === '1'

const LOOPBACK_WS = /^ws:\/\/127\.0\.0\.1:\d{2,5}\/?$/

/** `?nw-test-relay=ws://127.0.0.1:PORT` replaces the live NIP-66 relays (test builds only). */
export function testRelayOverride(search: string, enabled = TEST_OVERRIDES): string[] | null {
  // the constant on its own lets the bundler drop the body even where it keeps the (unused) export in a shared chunk
  if (!TEST_OVERRIDES) return null
  if (!enabled) return null
  const v = new URLSearchParams(search).get('nw-test-relay')
  return v && LOOPBACK_WS.test(v) ? [v] : null
}

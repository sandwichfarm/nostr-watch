import { defineConfig, devices } from '@playwright/test'

// Two servers, both loopback only:
// - 4321: `astro preview` of the TEST build (`pnpm build:e2e` → dist-e2e/, PUBLIC_NW_TEST_OVERRIDES=1), which
//   carries the ?e2e choreography hook, the ?nw-test-relay override and a ws://127.0.0.1:* CSP source;
// - 4322: a plain static file server (no Astro) over the PRODUCTION build (`pnpm build` → dist/), to prove
//   the shipped files work on any static host.
// Firefox runs a smoke and security pass: home, no-JS rendering, CSP-clean key pages and the /relays/_/ fallback that refuses
// private hosts. The ported apps/gui Firefox specs are follow-ups (see README).
// Ports are overridable so parallel checkouts (git worktrees) never share, or silently reuse, each other's
// preview servers: E2E_PORT (default 4321) and E2E_STATIC_PORT (default 4322).
const PORT = Number(process.env.E2E_PORT ?? 4321)
const STATIC_PORT = Number(process.env.E2E_STATIC_PORT ?? 4322)
process.env.E2E_STATIC_PORT = String(STATIC_PORT)
// The API and CVM come first in the default source order, so every relays page would call the public services: their
// hosts don't resolve in the tests. A spec that needs one routes it (page.route answers before any lookup).
const BLOCKED = ['api.nostr.watch', 'relay.contextvm.org', 'relay2.contextvm.org']
const chrome = {
  ...devices['Desktop Chrome'],
  launchOptions: { args: [`--host-resolver-rules=${BLOCKED.map((h) => `MAP ${h} ~NOTFOUND`).join(',')}`] },
}
const firefox = {
  ...devices['Desktop Firefox'],
  launchOptions: { firefoxUserPrefs: { 'network.dns.localDomains': BLOCKED.join(',') } },
}
const FIREFOX = /(smoke|no-js|pages|relay-section)\.spec\.ts/
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: /static-host\.spec\.ts/, use: chrome },
    { name: 'firefox', testMatch: FIREFOX, use: firefox },
    {
      name: 'static-host',
      testMatch: /static-host\.spec\.ts/,
      use: { ...chrome, baseURL: `http://127.0.0.1:${STATIC_PORT}` },
    },
  ],
  webServer: [
    {
      command: `pnpm preview --outDir dist-e2e --port ${PORT} --ignore-lock`,
      url: `http://127.0.0.1:${PORT}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node scripts/static-server.mjs dist ${STATIC_PORT}`,
      url: `http://127.0.0.1:${STATIC_PORT}/`,
      reuseExistingServer: !process.env.CI,
    },
  ],
})

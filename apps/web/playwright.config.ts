import { defineConfig, devices } from '@playwright/test'

// Two servers, both loopback only:
// - 4321: `astro preview` of the TEST build (`pnpm build:e2e` → dist-e2e/, PUBLIC_NW_TEST_OVERRIDES=1), which
//   carries the ?e2e choreography hook, the ?nw-test-relay override and a ws://127.0.0.1:* CSP source;
// - 4322: a plain static file server (no Astro) over the PRODUCTION build (`pnpm build` → dist/), to prove
//   the shipped files work on any static host.
// Firefox runs a smoke and security pass: home, no-JS rendering, CSP-clean key pages and the /relays/_/ fallback that refuses
// private hosts. The ported apps/gui Firefox specs are follow-ups (see README).
const FIREFOX = /(smoke|no-js|pages|relay-section)\.spec\.ts/
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://127.0.0.1:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: /static-host\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: FIREFOX, use: { ...devices['Desktop Firefox'] } },
    {
      name: 'static-host',
      testMatch: /static-host\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4322' },
    },
  ],
  webServer: [
    {
      command: 'pnpm preview --outDir dist-e2e --port 4321 --ignore-lock',
      url: 'http://127.0.0.1:4321/',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'node scripts/static-server.mjs dist 4322',
      url: 'http://127.0.0.1:4322/',
      reuseExistingServer: !process.env.CI,
    },
  ],
})

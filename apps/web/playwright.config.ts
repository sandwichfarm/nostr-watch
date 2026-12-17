import { defineConfig, devices } from '@playwright/test'

// Two servers, both loopback only:
// - 4321: `astro preview` for the full suite;
// - 4322: a plain static file server (no Astro) to prove dist/ works on any static host.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://127.0.0.1:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: /static-host\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'static-host',
      testMatch: /static-host\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4322' },
    },
  ],
  webServer: [
    {
      command: 'pnpm preview --port 4321 --ignore-lock',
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

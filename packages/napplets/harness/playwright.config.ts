// Every napplet's tests (<name>/tests/*.spec.ts), each in the test shell
// (shell.html): the built napplet in a sandboxed frame, given the domains
// the test names, @kehto/mocks behind them, NIP-66 fixtures on the mock relays.
// Build first (`pnpm build`): the tests run the artifacts that are published.

import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.HARNESS_PORT ?? 5194);

export default defineConfig({
  testDir: '..',
  testMatch: ['*/tests/*.spec.ts'],
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure', screenshot: 'only-on-failure', reducedMotion: 'reduce' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true, launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } }],
  webServer: {
    command: `pnpm exec vite --config harness/vite.config.ts --port ${port}`,
    url: `http://127.0.0.1:${port}/shell.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

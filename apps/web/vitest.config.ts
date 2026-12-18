import { existsSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'

// Coverage targets from the implementation plan (testing.md). A target is only enforced
// once its directory exists, so later milestones switch their gates on by landing code.
const TARGETS: Record<string, { lines: number; branches: number }> = {
  'src/domain/**/*.ts': { lines: 90, branches: 85 },
  'src/table/**/*.ts': { lines: 90, branches: 85 },
  'src/prefs/**/*.ts': { lines: 90, branches: 85 },
  'src/security/**/*.ts': { lines: 95, branches: 90 },
  'src/sources/**/*.ts': { lines: 90, branches: 85 },
  'src/runtime/storage/**/*.ts': { lines: 90, branches: 85 },
  'src/config/**/*.ts': { lines: 85, branches: 75 },
  'src/snapshot/**/*.ts': { lines: 85, branches: 75 },
  'src/agents/**/*.ts': { lines: 85, branches: 75 },
  'src/motion/**/*.ts': { lines: 85, branches: 75 },
  'src/ui/**': { lines: 80, branches: 70 },
}

const enforced = Object.fromEntries(
  Object.entries(TARGETS).filter(([glob]) => existsSync(glob.split('/**')[0]!)),
)

export default defineConfig({
  test: {
    passWithNoTests: true,
    // unit and dom tests run against the committed fixture (the only place it is allowed: the test profile)
    env: { NW_PROFILE: 'test' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.svelte'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.d.ts',
        'src/generated/**',
        'src/ui/fixtures/**',
        // browser-only: exercised by tests/e2e/storage.spec.ts in a real browser
        'src/runtime/browser-env.ts',
        'src/workers/**',
        // WebGL (three.js) loader scenes: exercised by tests/e2e/page-loader.spec.ts in a real browser
        'src/motion/loader/loader-gl.ts',
        'src/motion/loader/loader-hairlines.ts',
        'src/motion/loader/loader-fluid.ts',
      ],
      reporter: ['text-summary', 'json-summary', 'html'],
      thresholds: { lines: 80, branches: 70, ...enforced },
    },
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tests/structural/**/*.test.ts', 'scripts/**/*.test.ts'],
          exclude: ['src/**/*.dom.test.ts'],
        },
      },
      {
        plugins: [svelte(), svelteTesting()],
        test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.dom.test.ts'] },
      },
      {
        test: { name: 'dist', environment: 'node', include: ['tests/dist/**/*.test.ts'] },
      },
    ],
  },
})

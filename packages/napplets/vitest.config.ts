import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['kit/**/*.test.ts', 'harness/*.test.ts', '*/test/*.test.ts'] } });

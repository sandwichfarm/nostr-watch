// Static only: no adapter, no SSR, no on-demand rendering.
// tests/dist/static-only.test.ts fails the build if this changes.
import { defineConfig } from 'astro/config'
import svelte from '@astrojs/svelte'
import sitemap from '@astrojs/sitemap'
import { loadConfig } from './src/config/load.ts'
import { devTwins } from './scripts/dev-twins.mjs'

const config = loadConfig()

export default defineConfig({
  output: 'static',
  site: config.site.url,
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    svelte(),
    sitemap({
      filter: (page) =>
        !['/monitors/local/', '/for-you/', '/lists/', '/compare/'].includes(new URL(page).pathname),
    }),
    devTwins,
  ],
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
})

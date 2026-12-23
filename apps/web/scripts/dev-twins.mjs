// `astro dev` only (the hook never runs in a build). Every page's data.json and index.md twins are plain files in
// a build, but the dev server routes them through the [...twin] endpoint, where trailingSlash 'always' wants
// `/relays/data.json/`. The islands fetch `data.json` as any static host serves it, so serve it there in dev too.

/** `/relays/data.json?x` → `/relays/data.json/?x`; anything else unchanged. */
export const twinUrl = (url) =>
  url.replace(/\/(data\.json|index\.md)(\?.*)?$/, (_, f, q = '') => `/${f}/${q}`)

export const devTwins = {
  name: 'nw-dev-twins',
  hooks: {
    'astro:server:setup': ({ server }) => {
      // The static host serves /live from live/index.html. Normalize this short URL
      // before Astro's trailing-slash check, which runs ahead of all Vite middleware.
      server.httpServer?.prependListener('request', (req) => {
        if (req.url) req.url = req.url.replace(/^\/live(?=\?|$)/, '/live/')
      })
      server.middlewares.use((req, _res, next) => {
        if (req.url) req.url = twinUrl(req.url)
        next()
      })
    },
  },
}

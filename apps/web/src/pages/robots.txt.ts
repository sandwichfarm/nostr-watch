import type { APIRoute } from 'astro'
import { config } from '../config/index.ts'

export const GET: APIRoute = () =>
  new Response(
    `User-agent: *\nAllow: /\nDisallow: /relays/_/\n\nSitemap: ${config.site.url.replace(/\/+$/, '')}/sitemap-index.xml\n`,
    { headers: { 'content-type': 'text/plain; charset=utf-8' } },
  )

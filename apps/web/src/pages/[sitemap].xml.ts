import type { APIRoute, GetStaticPaths } from 'astro'
import { getSnapshot } from '../data/snapshot.ts'
import { config } from '../config/index.ts'
import { sitemapEntries, sitemapFiles } from '../seo/sitemap.ts'

/** Build-time static files: /sitemap.xml, plus /sitemap-N.xml when the dataset outgrows one file. */
export const getStaticPaths: GetStaticPaths = () =>
  sitemapFiles(sitemapEntries(getSnapshot(), config.snapshot.maxRelayPages), config.site.url).map((f) => ({
    params: { sitemap: f.name },
    props: { body: f.body },
  }))

export const GET: APIRoute = ({ props }) =>
  new Response((props as { body: string }).body, {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  })

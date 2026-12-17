import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { walk } from '../../scripts/static-guard.mjs'

export const DIST = 'dist'
export const htmlFiles = (): string[] => walk(DIST).filter((f: string) => f.endsWith('index.html'))
export const read = (f: string) => readFileSync(f.startsWith(DIST) ? f : join(DIST, f), 'utf8')
export const exists = (f: string) => existsSync(join(DIST, f))
/** "dist/relays/x/index.html" → "/relays/x/" */
export const routeOf = (f: string) => `/${f.replace(/^dist\/?/, '').replace(/index\.html$/, '')}`
// Frame documents (the napplet slot shell) aren't pages: noindex, own CSP with frame-src 'none', no SEO.
export const isFrameDoc = (f: string) => /(^|\/)napplets\//.test(f.replace(/^dist\/?/, ''))
export const isStub = (html: string) => /http-equiv="refresh"/.test(html)
export const isNoindex = (html: string) => /<meta name="robots" content="noindex"/.test(html)
export const metaContent = (html: string, re: RegExp) => re.exec(html)?.[1]

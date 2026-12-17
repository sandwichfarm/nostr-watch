// Build-time only (Node): prepares each napplet's srcdoc document and the CSP hashes for its inline scripts.
// A srcdoc frame inherits the CSP of the document that embeds it, so the slot shell's `script-src 'self'`
// also governs the napplet. Rather than loosen it with 'unsafe-inline', the srcdoc (Kehto's namespace
// prelude + the napplet bundle) is fixed at build time and the shell allows exactly those scripts by hash.
// The host fetches the prepared srcdoc as text and refuses it if the live environment's domains differ.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareNappletSrcdoc } from '@kehto/shell'
import { cspHash } from '../security/csp.ts'
import { NAPPLETS, srcdocDomains, type Manifest, type NappletName } from './policy.ts'

const PUBLIC_NAPPLETS = join(process.cwd(), 'public', 'napplets')

/** Options shared with the host: the realm lock Kehto adds to the prelude. */
export const SRCDOC_EXPERIMENTAL = { nestedContextLock: true } as const

export interface PreparedNapplet {
  name: NappletName
  srcdoc: string
  hashes: string[]
}

/** Every inline (no src) script body in an HTML document, exactly as the browser hashes it. */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!)
}

export function prepareNapplet(name: NappletName, dir = PUBLIC_NAPPLETS): PreparedNapplet | null {
  const htmlFile = join(dir, name, 'napplet.txt')
  const manifestFile = join(dir, name, 'manifest.json')
  if (!existsSync(htmlFile) || !existsSync(manifestFile)) return null
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest
  const prepared = prepareNappletSrcdoc(readFileSync(htmlFile, 'utf8'), {
    domains: srcdocDomains(manifest),
    experimental: SRCDOC_EXPERIMENTAL,
  })
  return { name, srcdoc: prepared, hashes: inlineScripts(prepared).map(cspHash) }
}

/** Prepared napplets that are present in public/napplets (none in a dev tree without a napplets build). */
export const preparedNapplets = (dir = PUBLIC_NAPPLETS): PreparedNapplet[] =>
  NAPPLETS.map((n) => prepareNapplet(n, dir)).filter((p): p is PreparedNapplet => p !== null)

import { createHash } from 'node:crypto'

/** sha256 CSP source for an inline script's exact text. */
export const cspHash = (text: string): string =>
  `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`

export interface CspInput {
  scriptHashes: string[]
  restBase?: string
  extraConnectSrc?: string[]
}

/**
 * The page CSP, delivered as a <meta http-equiv> tag (the floor on any static host).
 * Header-only directives (frame-ancestors, report-uri) are ignored in meta, so they are omitted.
 */
export function buildCsp({ scriptHashes, restBase, extraConnectSrc = [] }: CspInput): string {
  const origin = (u?: string) => {
    if (!u) return null
    try {
      const x = new URL(u)
      return /^https?:$/.test(x.protocol) ? x.origin : null
    } catch {
      return null
    }
  }
  // Extra sources (local services in dev) must be plain ws(s)/http(s) origins: nothing else reaches the policy.
  const extra = extraConnectSrc.filter((u) =>
    /^(?:wss?|https?):\/\/[a-z0-9.\-[\]]+(?::(?:\d{1,5}|\*))?$/i.test(u),
  )
  const connect = ["'self'", 'wss:', origin(restBase), ...extra].filter(Boolean)
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data:",
    `connect-src ${[...new Set(connect)].join(' ')}`,
    "font-src 'self'",
    "worker-src 'self'",
    "frame-src 'self' https://www.youtube.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ')
}

import { existsSync, readFileSync } from 'node:fs'
import { readBlurbs, type BlurbDoc } from '../seo/blurbs.ts'

// Generated summaries for relays without a NIP-11 description (scripts/relay-blurbs.ts), read once per build.
// Absent file: every relay page keeps the measured-facts description.
const ROOT = process.env.NW_APP_ROOT ?? process.cwd()
let cached: BlurbDoc | undefined

export function relayBlurb(url: string, root: string = ROOT): string | null {
  if (!cached) {
    const p = `${root}/.cache/relay-blurbs.json`
    try {
      cached = readBlurbs(existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null)
    } catch {
      cached = readBlurbs(null)
    }
  }
  return cached.blurbs[url]?.text ?? null
}

import { describe, expect, it } from 'vitest'
import { code, sources } from './scan'

// Parity items 10, 12, 14: CSS url() only via cssImageUrl/bannerStyleString; every
// target=_blank carries rel="noopener noreferrer"; NIP-11 is never fetched via nostr-tools.

export function rawCssUrl(file: string, text: string): boolean {
  if (/^src\/security\/(urls|style-helpers)\.ts$/.test(file) || /\.css$/.test(file)) return false
  return /(?<![\w.$])url\(\s*['"]?(\$\{|\{)/.test(code(text))
}

export function unsafeBlank(text: string): string[] {
  const bad: string[] = []
  for (const m of code(text).matchAll(/<a\b[^>]*target\s*=\s*["']?_blank["']?[^>]*>/gi)) {
    if (
      !/rel\s*=\s*["'][^"']*noopener[^"']*noreferrer|rel\s*=\s*["'][^"']*noreferrer[^"']*noopener/i.test(m[0])
    )
      bad.push(m[0])
  }
  return bad
}

describe('url sinks', () => {
  const all = sources()
  it('interpolates no raw CSS url()', () => {
    expect(all.filter((s) => rawCssUrl(s.file, s.text)).map((s) => s.file)).toEqual([])
  })
  it('every target=_blank has noopener noreferrer', () => {
    expect(all.flatMap((s) => unsafeBlank(s.text).map((t) => `${s.file}: ${t}`))).toEqual([])
  })
  it('never imports nostr-tools nip11', () => {
    expect(
      all
        .filter((s) => /nostr-tools\/nip11|fetchRelayInformation\s*\}\s*from\s*['"]nostr-tools/.test(s.text))
        .map((s) => s.file),
    ).toEqual([])
  })
  it('fetches NIP-11 and NIP-05 only through the policy modules', () => {
    const offenders = all.filter(
      (s) =>
        !/^src\/security\//.test(s.file) &&
        /application\/nostr\+json|\.well-known\/nostr\.json/.test(code(s.text)),
    )
    expect(offenders.map((s) => s.file)).toEqual([])
  })
  it('self-tests', () => {
    expect(rawCssUrl('x.svelte', 'style="background:url(\'${b}\')"')).toBe(true)
    expect(rawCssUrl('src/security/urls.ts', "url('${safe}')")).toBe(false)
    expect(rawCssUrl('x.ts', 'z.url({ protocol: /^https?$/ })')).toBe(false)
    expect(rawCssUrl('x.svelte', 'style="background: url({banner})"')).toBe(true)
    expect(unsafeBlank('<a href="x" target="_blank">')).toHaveLength(1)
    expect(unsafeBlank('<a href="x" target="_blank" rel="noopener noreferrer">')).toHaveLength(0)
  })
})

import { describe, expect, it } from 'vitest'
import { code, sources } from './scan'

// Parity item 5: the only HTML sink is the sanitizedHtml action (security/sanitize.ts).
const SINKS: [string, RegExp][] = [
  ['{@html}', /\{@html\b/],
  ['innerHTML =', /\.innerHTML\s*\+?=/],
  ['outerHTML =', /\.outerHTML\s*\+?=/],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\s*\(/],
  ['document.write', /\bdocument\.write(ln)?\s*\(/],
  ['setHTMLUnsafe', /\bsetHTMLUnsafe\s*\(/],
  ['set:html', /\bset:html\s*=/],
  ['createContextualFragment', /\bcreateContextualFragment\s*\(/],
  ['srcdoc', /\bsrcdoc\s*=/],
]
const ALLOWED = new Set(['src/security/sanitize.ts'])
// Exact, per-file exemptions. Base.astro may use set:html for exactly two build-time values: the
// CSP-hashed HEAD_SCRIPT and the safeJsonLd-escaped JSON-LD. Any other sink in that file still fails.
const EXEMPT_SNIPPETS: Record<string, string[]> = {
  'src/layouts/Base.astro': ['set:html={HEAD_SCRIPT}', 'set:html={safeJsonLd(ld)}'],
  // The napplet shell loads a built napplet (our own same-origin artifact) into a sandbox="allow-scripts"
  // frame (opaque origin, no same-origin access), after Kehto's assertNappletHasNoFrame, under a
  // frame-src 'none' navigation lock. The document was prepared at build time by Kehto's
  // prepareNappletSrcdoc (src/napplets/srcdoc-build.ts) and its inline scripts are CSP-hashed.
  'src/napplets/host.ts': ['frame.srcdoc = prepared'],
}

export function findSinks(file: string, text: string): string[] {
  if (ALLOWED.has(file)) return []
  let c = code(text)
  for (const snip of EXEMPT_SNIPPETS[file] ?? []) c = c.split(snip).join('')
  return SINKS.filter(([, re]) => re.test(c)).map(([name]) => `${file}: ${name}`)
}

describe('html sink audit', () => {
  it('has no raw HTML sinks outside the sanitizer', () => {
    expect(sources().flatMap((s) => findSinks(s.file, s.text))).toEqual([])
  })
  it('detects each sink (self-test)', () => {
    expect(findSinks('x.svelte', '{@html bad}')).toEqual(['x.svelte: {@html}'])
    expect(findSinks('x.ts', 'el.innerHTML = s')).toHaveLength(1)
    expect(findSinks('x.astro', '<div set:html={s} />')).toHaveLength(1)
    expect(findSinks('x.ts', '// el.innerHTML = s')).toEqual([])
    expect(findSinks('src/security/sanitize.ts', 'el.innerHTML = s')).toEqual([])
    expect(findSinks('src/layouts/Base.astro', '<script set:html={HEAD_SCRIPT} />')).toEqual([])
    expect(findSinks('src/layouts/Base.astro', '<div set:html={other} />')).toHaveLength(1)
  })
})

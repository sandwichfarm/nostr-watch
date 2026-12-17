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

export function findSinks(file: string, text: string): string[] {
  if (ALLOWED.has(file)) return []
  const c = code(text)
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
  })
})

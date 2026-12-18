import { describe, expect, it } from 'vitest'
import { code, sources } from './scan'

// Every dropdown is the shared rich one (src/ui/RichSelect.svelte). A native <select> is allowed only inside
// <noscript>, as the fallback for a page without JavaScript.
export function nativeSelects(file: string, text: string): string[] {
  const live = code(text).replace(/<noscript\b[\s\S]*?<\/noscript>/g, '')
  return /<select\b|createElement\(\s*['"`]select['"`]/.test(live) ? [file] : []
}

describe('native selects', () => {
  it('has none in the app source', () => {
    expect(sources().flatMap((s) => nativeSelects(s.file, s.text))).toEqual([])
  })
  it('detects one, and allows the no-JS fallback (self-test)', () => {
    expect(nativeSelects('x.svelte', '<select value={v}></select>')).toEqual(['x.svelte'])
    expect(nativeSelects('x.ts', "document.createElement('select')")).toEqual(['x.ts'])
    expect(nativeSelects('x.astro', '<noscript><select></select></noscript>')).toEqual([])
    expect(nativeSelects('x.svelte', '<!-- <select> --><RichSelect />')).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from './sanitize'

// Parity item 2: without a window, DOMPurify can't build a DOM sanitizer, so sanitizeHtml
// fails closed to entity escaping instead of passing markup through.
describe('sanitizeHtml without a DOM', () => {
  it('fails closed to escapeHtml', () => {
    expect(sanitizeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;')
  })
  it('returns empty for non-strings', () => {
    expect(sanitizeHtml(42)).toBe('')
  })
})

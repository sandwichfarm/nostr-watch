import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawGit, pageGit } from '../../src/layouts/software-git/git-live.ts'
import { exists, htmlFiles, read, routeOf } from './helpers'

// The browser redraws a software page's source views when a later state of its repository arrives. Redrawn from the
// page's own data they must come out as the build wrote them, or the page would change by more than what is new.
const pages = htmlFiles().filter(
  (f: string) => routeOf(f).startsWith('/software/') && read(f).includes('data-git-live='),
)

/** markup without the whitespace between tags or runs of it, and attributes in one order */
function plain(el: Element): string {
  const out: string[] = []
  const walk = (n: Node) => {
    if (n.nodeType === 3) {
      const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (t) out.push(t)
    } else if (n.nodeType === 1) {
      const e = n as Element
      const attrs = [...e.attributes].filter((a) => a.value || !['class', 'title'].includes(a.name))
      out.push(
        `<${e.tagName.toLowerCase()} ${attrs
          .map((a) => `${a.name}=${a.value}`)
          .sort()
          .join(' ')}>`,
      )
      e.childNodes.forEach(walk)
      out.push('</>')
    }
  }
  walk(el)
  return out.join('\n')
}

describe('software git pages', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('only the pages of repositories on nostr carry the data to catch up with', () => {
    if (!exists('software/ditto-relay/git/index.html')) return // a build with real data may lack this family
    expect(pages.map(routeOf)).toEqual(
      expect.arrayContaining(['/software/ditto-relay/', '/software/ditto-relay/git/']),
    )
    expect(read('software/strfry/git/index.html')).not.toContain('data-git-live=')
  })
  it('redrawn from their own data, they are the pages the build wrote', () => {
    if (exists('software/ditto-relay/git/index.html')) expect(pages.length).toBeGreaterThan(1)
    for (const f of pages) {
      const { document } = new JSDOM(read(f)).window
      vi.stubGlobal('document', document)
      const main = document.querySelector('main')!
      const page = pageGit(main.querySelector<HTMLElement>('[data-git-live]')!)!
      const before = plain(main)
      drawGit(main, page.git, page.versions)
      expect(plain(main), routeOf(f)).toBe(before)
    }
  })
})

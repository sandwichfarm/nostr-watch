/**
 * Markdown rules shared by the three suites. Pages stay plain Markdown (every page has a Markdown
 * twin), so the design's components come from patterns in the text:
 *
 * - `https://docs.nostr.watch/<suite>/<slug>` links get `.html` (the static host has no clean URLs),
 *   and open in the same tab.
 * - Inline code that is exactly `Specified` or `Extension`, or starts with `Observed`, is a source chip.
 * - A paragraph that is only `**[Open … →](url)**` is the app button.
 * - A paragraph that is only `**Label:** [Page](https://docs.nostr.watch/<suite>/…)` is a card that
 *   links to another suite. Consecutive cards share one "In the other suites" block.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type MarkdownIt from 'markdown-it'
import { ORIGIN, SUITES, type SuiteId } from './suites'

type Token = ReturnType<MarkdownIt['parse']>[number]

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const DOCS_URL = /^https:\/\/docs\.nostr\.watch(\/[^?#]*)?(\?[^#]*)?(#.*)?$/

/** Where a docs.nostr.watch link points in the build: extensionless slugs end in `.html`, folders in `/`. */
export function rewriteDocsUrl(href: string, docsDir: string): string {
  const m = DOCS_URL.exec(href)
  if (!m) return href
  let path = m[1] ?? '/'
  const rest = `${m[2] ?? ''}${m[3] ?? ''}`
  if (path === '' || path === '/' || path.endsWith('/')) return `${ORIGIN}${path || '/'}${rest}`
  if (/^\/(guide|dev|protocol)$/.test(path)) return `${ORIGIN}${path}/${rest}`
  if (/\.[a-z0-9]+$/i.test(path.split('/').pop() ?? '')) return href
  if (!existsSync(join(docsDir, `${path}.md`)) && existsSync(join(docsDir, path, 'index.md'))) path += '/'
  else path += '.html'
  return `${ORIGIN}${path}${rest}`
}

/** The suite and source file a docs.nostr.watch link points at, if it is a page. */
function targetOf(href: string, docsDir: string): { suite: SuiteId; file: string } | null {
  const m = /^https:\/\/docs\.nostr\.watch\/(guide|dev|protocol)(\/[^?#]*)?/.exec(href)
  if (!m) return null
  const slug = (m[2] ?? '/').replace(/\.(html|md)$/, '').replace(/^\//, '')
  const candidates = slug === '' || slug.endsWith('/') ? [`${slug}index.md`] : [`${slug}.md`, `${slug}/index.md`]
  const file = candidates.map((c) => join(docsDir, m[1], c)).find((f) => existsSync(f)) ?? ''
  return { suite: m[1] as SuiteId, file }
}

function descriptionOf(file: string): string {
  if (!file) return ''
  const fm = /^---\n([\s\S]*?)\n---/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
  return /^description:\s*(.+)$/m.exec(fm)?.[1].trim().replace(/^(["'])(.*)\1$/, '$2') ?? ''
}

/** Inline children without empty text tokens. */
const meaningful = (children: Token[]) => children.filter((t) => !(t.type === 'text' && t.content.trim() === '') && t.type !== 'softbreak')

export function markdownRules(md: MarkdownIt, { suite, docsDir }: { suite: SuiteId; docsDir: string }) {
  // ---------------------------------------------------------------- links into the docs
  const linkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const out = linkOpen(tokens, idx, options, env, self)
    const token = tokens[idx]
    const href = token.attrGet('href') ?? ''
    if (!DOCS_URL.test(href)) return out
    token.attrSet('href', rewriteDocsUrl(href, docsDir))
    token.attrSet('target', '_self')
    const rel = token.attrs?.findIndex(([k]) => k === 'rel') ?? -1
    if (rel >= 0) token.attrs!.splice(rel, 1)
    return self.renderToken(tokens, idx, options)
  }

  // ---------------------------------------------------------------- tables scroll sideways inside the prose column
  md.renderer.rules.table_open = (tokens, idx, options, _env, self) => `<div class="tbl">${self.renderToken(tokens, idx, options)}`
  md.renderer.rules.table_close = (tokens, idx, options, _env, self) => `${self.renderToken(tokens, idx, options)}</div>`

  // ---------------------------------------------------------------- source chips
  const codeInline = md.renderer.rules.code_inline!
  md.renderer.rules.code_inline = (tokens, idx, options, env, self) => {
    const text = tokens[idx].content
    if (text === 'Specified') return '<code class="chip spec">Specified</code>'
    if (text === 'Extension') return '<code class="chip ext">Extension</code>'
    const obs = /^Observed(?:\s+(.+))?$/.exec(text)
    if (obs) {
      const when = obs[1] ? ` ${/^\d{4}-\d{2}-\d{2}$/.test(obs[1]) ? `<time datetime="${obs[1]}">${obs[1]}</time>` : `<time>${esc(obs[1])}</time>`}` : ''
      return `<code class="chip obs">Observed${when}</code>`
    }
    return codeInline(tokens, idx, options, env, self)
  }

  // ---------------------------------------------------------------- app buttons and cross-suite cards
  md.core.ruler.push('nw_blocks', (state) => {
    const tokens = state.tokens
    const out: Token[] = []
    let related: Token | null = null
    for (let i = 0; i < tokens.length; i++) {
      const [open, inline, close] = [tokens[i], tokens[i + 1], tokens[i + 2]]
      if (open.type !== 'paragraph_open' || inline?.type !== 'inline' || close?.type !== 'paragraph_close' || !inline.children) {
        related = null
        out.push(open)
        continue
      }
      const kids = meaningful(inline.children)

      // **[Open … →](url)**
      if (kids.length >= 5 && kids[0].type === 'strong_open' && kids[1].type === 'link_open' && kids.at(-2)!.type === 'link_close' && kids.at(-1)!.type === 'strong_close') {
        const label = kids.slice(2, -2).map((t) => t.content).join('')
        if (/^Open\b/.test(label.trim()) && /→\s*$/.test(label)) {
          open.attrJoin('class', 'open-app')
          kids[1].attrJoin('class', 'open')
          let host = ''
          try { host = new URL(kids[1].attrGet('href') ?? '').hostname } catch { /* relative link */ }
          if (host) {
            const tag = new state.Token('html_inline', '', 0)
            tag.content = ` <span class="host">${esc(host)}</span>`
            const at = inline.children.indexOf(kids.at(-2)!)
            inline.children.splice(at, 0, tag)
          }
          related = null
          out.push(open)
          continue
        }
      }

      // **Label:** [Page](https://docs.nostr.watch/<suite>/…)
      if (kids.length >= 6 && kids[0].type === 'strong_open' && kids[1].type === 'text' && kids[2].type === 'strong_close' && kids[3].type === 'link_open') {
        const lbl = /^(.+?):?\s*$/.exec(kids[1].content)?.[1]?.replace(/:$/, '') ?? ''
        const closeAt = kids.findIndex((t, j) => j > 3 && t.type === 'link_close')
        const after = kids.slice(closeAt + 1).map((t) => (t.type === 'text' ? t.content : '?')).join('').trim()
        const href = kids[3].attrGet('href') ?? ''
        const target = targetOf(href, docsDir)
        if (target && closeAt > 0 && (after === '' || after === '.')) {
          const title = md.renderer.renderInline(kids.slice(4, closeAt), state.md.options, state.env)
          const desc = descriptionOf(target.file)
          const card = `<a class="xlink" data-k="${target.suite}" href="${esc(rewriteDocsUrl(href, docsDir))}" target="_self"><small><span class="dot" aria-hidden="true"></span><b>${esc(SUITES[target.suite].label)}</b> · ${esc(lbl)}</small><strong>${title}</strong>${desc ? `<span>${esc(desc)}</span>` : ''}</a>`
          if (related) {
            related.content = related.content.replace(/<\/section>\n$/, `${card}</section>\n`)
          } else {
            related = new state.Token('html_block', '', 0)
            related.content = `<section class="related" aria-label="In the other suites"><p>In the other suites</p>${card}</section>\n`
            out.push(related)
          }
          i += 2
          continue
        }
      }
      related = null
      out.push(open)
    }
    state.tokens = out
  })

  void suite
}

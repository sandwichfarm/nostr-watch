import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export const APP = resolve(import.meta.dirname, '../..')
export const SRC = join(APP, 'src')

/** Every source file under src/ (and public/sw/), excluding tests. */
export function sources(exts = /\.(ts|svelte|astro|js|mjs)$/): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = []
  const walk = (dir: string) => {
    let entries: string[] = []
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const name of entries) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (exts.test(name) && !/\.test\.ts$/.test(name))
        out.push({ file: relative(APP, p), text: readFileSync(p, 'utf8') })
    }
  }
  walk(SRC)
  walk(join(APP, 'public/sw'))
  return out
}

/** Drop HTML comments by scanning, not by regex. A comment ends at `-->` or `--!>`; an unterminated one runs to the end. */
function stripHtmlComments(text: string): string {
  let out = ''
  let i = 0
  for (;;) {
    const open = text.indexOf('<!--', i)
    if (open < 0) return out + text.slice(i)
    out += text.slice(i, open)
    const ends = [text.indexOf('-->', open + 4), text.indexOf('--!>', open + 4)].filter((n) => n >= 0)
    if (!ends.length) return out
    const end = Math.min(...ends)
    i = end + (text.startsWith('--!>', end) ? 4 : 3)
  }
}

/** Strip comments so documentation that names a sink doesn't trip the audit. */
export function code(text: string): string {
  let prev: string
  let out = text
  // Repeat until stable, so removing one comment can't assemble another from the pieces around it.
  do {
    prev = out
    out = stripHtmlComments(out.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1'))
  } while (out !== prev)
  return out
}

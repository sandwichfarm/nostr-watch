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

/** Strip comments so documentation that names a sink doesn't trip the audit. */
export function code(text: string): string {
  return (
    text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
      .replace(/<!--[\s\S]*?-->/g, '')
      // An unterminated `<!--` (or a stray `-->`) is dropped too, so no marker survives the strip.
      .replace(/<!--|-->/g, '')
  )
}

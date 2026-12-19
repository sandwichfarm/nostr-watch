import { describe, expect, it } from 'vitest'
import { checkFile, checkTree, moduleOf, targetOf } from './check-boundaries.mjs'

describe('check-boundaries', () => {
  it('resolves modules and targets', () => {
    expect(moduleOf('src/domain/x.ts')).toBe('domain')
    expect(moduleOf('scripts/x.mjs')).toBeNull()
    expect(targetOf('src/domain/a/b.ts', '../../runtime/store.ts')).toBe('runtime')
    expect(targetOf('src/domain/x.ts', './y.ts')).toBe('domain')
    expect(targetOf('src/ui/x.ts', '@/sources/rest')).toBe('sources')
    expect(targetOf('src/ui/x.ts', '@kehto/shell/x')).toBe('@kehto/shell')
    expect(targetOf('src/ui/x.ts', 'svelte/store')).toBe('svelte')
    expect(targetOf('nw.ts', '../outside.ts')).toBeNull()
  })

  it('fails on a deliberate bad import', () => {
    expect(checkFile('src/domain/x.ts', "import { pool } from '../runtime/store.ts'")).toHaveLength(1)
    expect(checkFile('src/ui/x.ts', "const m = await import('../sources/rest.ts')")).toHaveLength(1)
    expect(checkFile('src/domain/x.ts', "import 'svelte'")).toHaveLength(1)
    expect(checkFile('src/domain/x.ts', 'document.title = "x"')).toHaveLength(1)
  })

  it('allows permitted imports, tests and unknown modules', () => {
    expect(checkFile('src/table/x.ts', "import { a } from '../domain/types.ts'")).toEqual([])
    expect(checkFile('src/domain/x.test.ts', "import '../runtime/x.ts'")).toEqual([])
    expect(checkFile('src/pages/x.astro', "import '../runtime/x.ts'")).toEqual([])
  })

  it('passes on this package', () => {
    expect(checkTree(process.cwd())).toEqual([])
  })
})

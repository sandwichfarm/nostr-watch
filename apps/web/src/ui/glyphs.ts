// Brand glyphs from the approved grids (.rewrite/brand/final/brand-tokens.json, as the mockups' js/grids.js).
// Pure data + geometry: components render the runs as <rect>s at build time, coloured by CSS tokens
// (base.css › .glyph), so a theme or skin switch recolours them with no script.
export const GRIDS = {
  mark: [
    '####.uuuu.####',
    '####.uuuu.####',
    '####.uuuu.####',
    '####.uuuu.####',
    '..............',
    '####.####.HHHH',
    '####.####.HHHH',
    '####.####.HHHH',
    '####.####.HHHH',
    '..............',
    '####.####.uuuu',
    '####.####.uuuu',
    '####.####.uuuu',
    '####.####.uuuu',
  ],
  monitors: [
    '.....#####.....',
    '...##..d..##...',
    '..#...d.d...#..',
    '.#...H...d...#.',
    '.#...d...d...#.',
    '#...d.....d...#',
    '#...d.....d...#',
    '#ddd#dddddddHd#',
    '#...d.....d...#',
    '#...d.....d...#',
    '.#...d...d...#.',
    '.#...d...d...#.',
    '..#...d.d...#..',
    '...##..H..##...',
    '.....#####.....',
  ],
  operators: [
    '##.............',
    '##..........HHH',
    '..#.........HHH',
    '..#.......##HHH',
    '...#....##.....',
    '....####.......',
    '....###........',
    '....###........',
    '......#........',
    '.......#.......',
    '.......#.......',
    '........#......',
    '........#......',
    '.........##....',
    '.........##....',
  ],
  software: [
    '...............',
    '...............',
    '##.............',
    '.##............',
    '..##...........',
    '...##..........',
    '....##.........',
    '.....##........',
    '....##.........',
    '...##..........',
    '..##...........',
    '.##......HHHHHH',
    '##.......HHHHHH',
    '...............',
    '...............',
  ],
} as const

export const WORDMARK = [
  '...................f.........................f..........f....',
  '...................f.........................f..........f....',
  'f.ff...fff...ffff.fff...f.ff....f...f..fff..fff....fff..f.ff.',
  'ff..f.f...f.f......f....ff..f...f...f.....f..f....f.....ff..f',
  'f...f.f...f..fff...f....f.......f.f.f..ffff..f....f.....f...f',
  'f...f.f...f.....f..f..f.f.......f.f.f.f...f..f..f.f...f.f...f',
  'f...f..fff..ffff....ff..f.....H..f.f...ffff...ff...fff..f...f',
] as const

const CLS: Record<string, string> = { '#': 'l', H: 'h', d: 'd', u: 'u', f: 'f' }
export type Run = { x: number; y: number; w: number; cls: string; lit: boolean }

/** One rect per horizontal run of the same cell class. `lit` runs go in the glowing group. */
export function glyphRuns(rows: readonly string[]): { w: number; h: number; runs: Run[] } {
  const runs: Run[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const c = row[x]!
      const cls = CLS[c]
      if (!cls) {
        x++
        continue
      }
      let w = 1
      while (x + w < row.length && row[x + w] === c) w++
      runs.push({ x, y, w, cls, lit: c === '#' || c === 'H' || c === 'f' })
      x += w
    }
  })
  return { w: rows[0]!.length, h: rows.length, runs }
}

/** The mark as nine addressable 4×4 cells (the idle loop and the flash pulse switch cells). */
export const MARK_CELLS: readonly [number, number][] = [
  [0, 0],
  [5, 0],
  [10, 0],
  [0, 5],
  [5, 5],
  [10, 5],
  [0, 10],
  [5, 10],
  [10, 10],
]
export const markCells = () => MARK_CELLS.map(([x, y], i) => ({ x, y, i, cls: CLS[GRIDS.mark[y]![x]!]! }))

export type Section = 'relays' | 'monitors' | 'operators' | 'software'
export const sectionGrid = (s: Section) => GRIDS[s === 'relays' ? 'mark' : s]

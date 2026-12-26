// Pixel icons for the header: each is a few rows on a 7-wide grid, drawn as 1-unit squares in currentColor so they
// sit beside the pixel wordmark. 'X' is a lit pixel.
export const PIXEL_ICONS = {
  tv: ['.X...X.', '..X.X..', 'XXXXXXX', 'X.....X', 'X.....X', 'XXXXXXX'],
  search: ['.XXX...', 'X...X..', 'X...X..', 'X...X..', '.XXX...', '....XX.', '.....XX'],
  heart: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  wrench: ['....XX.', '...XX..', '...XX.X', '..XXXXX', '.XXX...', 'XXX....', 'XX.....'],
  sun: ['...X...', '.X...X.', '..XXX..', 'X.XXX.X', '..XXX..', '.X...X.', '...X...'],
  moon: ['..XXX..', '.XX....', 'XXX....', 'XXX....', 'XXX...X', '.XXXXX.', '..XXX..'],
  user: ['..XXX..', '..XXX..', '..XXX..', '.......', '.XXXXX.', 'XXXXXXX', 'XXXXXXX'],
} as const
export type PixelIconName = keyof typeof PIXEL_ICONS

/** The lit pixels of an icon as [x, y], and its height in rows. */
export function pixelIcon(name: PixelIconName): { rows: number; cells: [number, number][] } {
  const grid = PIXEL_ICONS[name]
  const cells: [number, number][] = []
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === 'X') cells.push([x, y])
  })
  return { rows: grid.length, cells }
}

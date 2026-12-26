import { describe, expect, it } from 'vitest'
import { PIXEL_ICONS, pixelIcon, type PixelIconName } from './pixel-icons.ts'

describe('pixel icons', () => {
  it('keeps every icon on the 7-wide grid, at most 7 rows, so 2 px per pixel fits a 14 px box', () => {
    for (const [name, rows] of Object.entries(PIXEL_ICONS)) {
      expect(rows.length, name).toBeLessThanOrEqual(7)
      for (const row of rows) expect(row, name).toMatch(/^[.X]{7}$/)
    }
  })
  it('lists the lit pixels of an icon', () => {
    const heart = pixelIcon('heart')
    expect(heart.rows).toBe(6)
    expect(heart.cells).toHaveLength(27)
    expect(heart.cells.at(-1)).toEqual([3, 5])
    for (const name of Object.keys(PIXEL_ICONS) as PixelIconName[])
      expect(pixelIcon(name).cells.length).toBeGreaterThan(8)
  })
})

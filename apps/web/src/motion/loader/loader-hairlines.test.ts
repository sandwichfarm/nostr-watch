import { describe, expect, it } from 'vitest'
import { layout, rng } from './loader-hairlines'

describe('hairlines layout', () => {
  it('is deterministic per seed and fills the screen with fibres pinned at relay nodes', () => {
    expect(layout(3, 1440, 900)).toEqual(layout(3, 1440, 900))
    expect(layout(3, 1440, 900)).not.toEqual(layout(4, 1440, 900))
    const L = layout(11, 1440, 900)
    expect(L.lines.length).toBeGreaterThanOrEqual(60)
    expect(L.lines.length).toBeLessThanOrEqual(220)
    for (const l of L.lines) {
      expect(l.pts.length).toBe(l.fan.length)
      // a fibre leaves the left edge and reaches past the right one
      expect(l.pts[0]![0]).toBeLessThan(0.1 * 1440)
      expect(l.pts.at(-1)![0]).toBeGreaterThan(0.9 * 1440)
      // pinned (fan 0) at every node it passes through
      const pins = l.pts.filter((_, i) => l.fan[i]! < 1e-9)
      for (const [x, y] of pins) expect(L.nodes.some((n) => Math.hypot(n.x - x, n.y - y) < 1e-6)).toBe(true)
    }
    // a phone gets fewer fibres, never fewer than the floor
    expect(layout(11, 390, 844).lines.length).toBe(60)
  })
  it('rng stays in 0…1', () => {
    const r = rng(-5)
    for (let i = 0; i < 100; i++) {
      const v = r()
      expect(v).toBeGreaterThan(0)
      expect(v).toBeLessThan(1)
    }
  })
})

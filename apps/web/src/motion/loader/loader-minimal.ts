// minimal: the 3×3 board mark alone, centred and muted, its nine cells lighting one after another (the mockups'
// idle loop); a still mark under reduced motion. Plain DOM and the Web Animations API: no three.js, no CSS file.
import type { SceneHandle, SceneOpts } from './index'

/** the mark's cells, reading order (ui/glyphs.ts › GRIDS.mark): lit, unlit ('u') and the highlight ('H') */
export const CELLS = ['#', 'u', '#', '#', '#', 'H', '#', '#', 'u'] as const

export function mount(host: HTMLElement, { alpha, still, speed }: SceneOpts): SceneHandle {
  const doc = host.ownerDocument
  const mark = doc.createElement('div')
  mark.className = 'nw-loader-mark'
  const cell = 10
  const gap = 3
  Object.assign(mark.style, {
    position: 'absolute',
    left: '50%',
    top: '46%',
    display: 'grid',
    gridTemplateColumns: `repeat(3, ${cell}px)`,
    gap: `${gap}px`,
    transform: 'translate(-50%, -50%)',
    opacity: String(0.55 * alpha),
  })
  const anims: Animation[] = []
  CELLS.forEach((c, i) => {
    const d = doc.createElement('span')
    d.dataset.cell = c
    Object.assign(d.style, {
      width: `${cell}px`,
      height: `${cell}px`,
      background: c === 'H' ? 'var(--live)' : c === 'u' ? 'var(--faint)' : 'var(--primary)',
      opacity: c === 'u' ? '0.5' : '0.8',
    })
    mark.append(d)
    if (still || typeof d.animate !== 'function') return
    // a sweep in reading order: each cell brightens as the sweep passes, then settles
    const lo = c === 'u' ? 0.35 : 0.45
    anims.push(
      d.animate(
        [{ opacity: lo }, { opacity: 1, offset: 0.12 }, { opacity: lo, offset: 0.5 }, { opacity: lo }],
        {
          duration: 1400 * speed,
          delay: i * 90 * speed,
          iterations: Infinity,
          easing: 'ease-out',
        },
      ),
    )
  })
  host.append(mark)
  return {
    destroy() {
      for (const a of anims) a.cancel()
      mark.remove()
    },
    probe: () => (mark.isConnected && mark.getBoundingClientRect().width > 0 ? 1 : 0),
  }
}

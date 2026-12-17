// FLIP maths for the row → detail shared-element morph (M7.4). Pure; tested.
export type Rect = { left: number; top: number; width: number; height: number }

/** Transform that makes the destination box look like the source box (to animate back to identity). */
export function invert(from: Rect, to: Rect): string | null {
  if (!to.width || !to.height || !from.width || !from.height) return null
  const dx = from.left - to.left
  const dy = from.top - to.top
  const sx = from.width / to.width
  const sy = from.height / to.height
  if (![dx, dy, sx, sy].every(Number.isFinite)) return null
  return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`
}

/** Morph only for full/system motion with transitions on, and only for keys we set ourselves. */
export const shouldMorph = (
  motion: string | undefined,
  transitions: string | undefined,
  key: string | null,
) =>
  motion !== 'off' && motion !== 'reduced' && transitions !== 'off' && !!key && /^[\w.:\-/]{1,200}$/.test(key)

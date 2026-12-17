// Live-update flash (#13): the old nostr.watch full-row flash, exactly (apps/gui tailwind.config.ts:31-48,
// DataTable.svelte:52-75: violet rgba(238,130,238,.05) peaking at 5%, `1s ease-out`, 1000 ms), plus a text
// flash on only the cells whose value changed, started in the same frame. CSS lives in flash.css.
// Batched per animation frame; nothing changes layout; a flashing row reports isFlashing() so the table
// can hold its sort position until the flash ends.
export const FLASH_MS = 1000
export const ROW_CLASS = 'nw-flash-row'
export const FIELD_CLASS = 'nw-flash-field'
export const STATIC_CLASS = 'nw-flash-static'

export type FlashMode = 'full' | 'reduced' | 'off'
type Deps = {
  mode: () => FlashMode
  enabled?: () => boolean
  frame?: (fn: () => void) => unknown
  later?: (fn: () => void, ms: number) => unknown
}

export function createFlasher(deps: Deps) {
  const frame = deps.frame ?? ((fn) => requestAnimationFrame(fn))
  const later = deps.later ?? ((fn, ms) => setTimeout(fn, ms))
  const queue = new Map<HTMLElement, Set<HTMLElement>>()
  const until = new WeakMap<HTMLElement, number>()
  const flashing = new Set<HTMLElement>()
  let scheduled = false
  let tick = 0

  const restart = (el: HTMLElement, cls: string) => {
    el.classList.remove(cls)
    void el.offsetWidth // restart the CSS animation on re-flash
    el.classList.add(cls)
  }
  const flushNow = () => {
    scheduled = false
    const m = deps.mode()
    const id = ++tick
    for (const [row, cells] of queue) {
      if (!row.isConnected) continue
      const cls = m === 'full' ? ROW_CLASS : STATIC_CLASS
      restart(row, cls)
      if (m === 'full') cells.forEach((c) => restart(c, FIELD_CLASS))
      flashing.add(row)
      until.set(row, id)
      later(
        () => {
          if (until.get(row) !== id) return // re-flashed since: the newer flash owns the cleanup
          row.classList.remove(ROW_CLASS, STATIC_CLASS)
          cells.forEach((c) => c.classList.remove(FIELD_CLASS))
          flashing.delete(row)
        },
        m === 'full' ? FLASH_MS : 300,
      )
    }
    queue.clear()
  }

  return {
    /** flash a row (and, in the same frame, the cells that changed) */
    flash(row: HTMLElement, changed: Iterable<HTMLElement> = []) {
      if (deps.mode() === 'off' || deps.enabled?.() === false) return
      const set = queue.get(row) ?? new Set<HTMLElement>()
      for (const c of changed) set.add(c)
      queue.set(row, set)
      if (!scheduled) {
        scheduled = true
        frame(flushNow)
      }
    },
    isFlashing: (row: HTMLElement) => flashing.has(row) || queue.has(row),
    /** test hook */
    _flush: flushNow,
  }
}

/** Old site's trigger rule: flash only when the watched value actually changed (DataTable.svelte:58-75). */
export function changedKeys<T extends Record<string, unknown>>(
  prev: T | undefined,
  next: T,
  keys: readonly (keyof T)[],
): (keyof T)[] {
  if (!prev) return []
  return keys.filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]))
}
